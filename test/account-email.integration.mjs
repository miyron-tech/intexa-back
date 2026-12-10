// Email confirmation after sign-up, email change (link to the new address + notice to the old one)
// and the password-changed notice. Run after `npm run build`: node test/account-email.integration.mjs
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import nodemailer from 'nodemailer';
import { buildDataSourceOptions } from '../dist/database/data-source.js';
import { User } from '../dist/users/entities/user.entity.js';
import { RefreshToken } from '../dist/auth/entities/refresh-token.entity.js';
import { UsersService } from '../dist/users/users.service.js';
import { AuthService } from '../dist/auth/auth.service.js';
import { EmailVerificationService } from '../dist/auth/email-verification.service.js';
import { EmailChangeService } from '../dist/auth/email-change.service.js';
import { PasswordResetService } from '../dist/auth/password-reset.service.js';
import { MailOutboxService } from '../dist/mail/mail-outbox.service.js';
import { toUserResponse } from '../dist/users/user.response.js';

const schema = 'account_email_test_' + randomUUID().replaceAll('-', '');
const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
await control.connect();
await control.query(`CREATE SCHEMA "${schema}"`);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options', `-c search_path=${schema}`);
const db = new DataSource({ ...buildDataSourceOptions(url.toString()), schema });
const dir = process.env.KEEP_EML_DIR ?? (await mkdtemp('/tmp/intexa-account-email-test-'));

/** Decoded .eml text (quoted-printable soft breaks and =XX escapes removed) */
const decode = eml => Buffer.from(eml.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
const outbox = (kind, extra = '') => db.query(`SELECT * FROM email_outbox WHERE kind=$1 ${extra} ORDER BY created_at`, [kind]);

try {
  await db.initialize();
  await db.runMigrations();
  const config = new ConfigService({ JWT_ACCESS_TTL: 900, JWT_REFRESH_TTL: 86400, FRONTEND_URL: 'http://localhost:3100', MAIL_FROM: 'Intexa <support@intexa-ai.com>' });
  const verification = new EmailVerificationService(db);
  const change = new EmailChangeService(db);
  const users = new UsersService(db.getRepository(User));
  const auth = new AuthService(users, db, new JwtService({ secret: 'test-account-email-secret-only' }), config, db.getRepository(RefreshToken), verification);
  const mail = new MailOutboxService(db, config);
  mail.transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  mail.fileDir = dir;
  const send = async row => {
    await mail.deliver({ ...row, attempts: 1 });
    const file = (await readdir(dir)).find(name => name.includes(row.id));
    return file ? decode(await readFile(`${dir}/${file}`, 'utf8')) : null;
  };

  // ── Registration queues a confirmation link in the same transaction ──
  const email = 'owner@example.invalid', password = 'Owner123!';
  const { user } = await auth.register(email, password, {});
  assert.equal(toUserResponse(await users.findById(user.id)).emailVerified, false);
  let [row] = await outbox('email_verification');
  assert(row && /^[A-Za-z0-9_-]{43}$/.test(row.payload.token));
  const [link] = await db.query('SELECT token_hash, extract(epoch FROM expires_at - created_at)::int AS ttl FROM email_verifications');
  assert.notEqual(link.token_hash, row.payload.token);
  assert.equal(link.ttl, 24 * 3600);

  let eml = await send(row);
  assert(eml.includes('Subject: Confirm your email for intexa-ai.com'));
  assert(eml.includes(`To: ${email}`));
  assert(eml.includes(`http://localhost:3100/verify-email#token=${row.payload.token}`));
  assert(eml.includes('24 hours') && eml.includes('Expires'));
  assert(/\d{1,2} \w+ \d{4}, \d{2}:\d{2}/.test(eml), 'states the exact expiry date and time');
  assert(eml.includes('#eaff82') && eml.includes('Intexa Group UAB'), 'shared design and footer');
  assert.deepEqual((await db.query('SELECT payload FROM email_outbox WHERE id=$1', [row.id]))[0].payload, {}, 'token wiped after send');

  await assert.rejects(verification.resend(user.id), /wait a minute/);
  await assert.rejects(verification.verify('x'.repeat(43)), /invalid or has expired/);
  const token = row.payload.token;
  const outcomes = await Promise.all([verification.verify(token), verification.verify(token)]);
  assert(outcomes.every(o => o.verified));
  assert.equal(toUserResponse(await users.findById(user.id)).emailVerified, true);
  assert.deepEqual(await verification.resend(user.id), { verified: true, message: 'Your email is already confirmed.' });

  // Expired link: not sent, and cannot confirm
  const { user: late } = await auth.register('late@example.invalid', password, {});
  [row] = await outbox('email_verification', `AND user_id='${late.id}'`);
  await db.query("UPDATE email_verifications SET expires_at=now()-interval '1 second' WHERE user_id=$1", [late.id]);
  assert.equal(await send(row), null);
  assert.equal((await db.query('SELECT status FROM email_outbox WHERE id=$1', [row.id]))[0].status, 'failed');
  await assert.rejects(verification.verify(row.payload.token), /expired/);
  await db.query("UPDATE email_verifications SET created_at=now()-interval '2 minutes' WHERE user_id=$1", [late.id]);
  assert.equal((await verification.resend(late.id)).verified, false);
  assert.equal((await outbox('email_verification', `AND user_id='${late.id}' AND status='pending'`)).length, 1);

  // ── Email change: link to the new address, notice to the old one ──
  const newEmail = 'new-owner@example.invalid';
  await assert.rejects(change.request(user.id, newEmail, 'Wrong123!'), /Incorrect password/);
  await assert.rejects(change.request(user.id, 'late@example.invalid', password), /already registered/);
  await assert.rejects(change.request(user.id, email, password), /already your account email/);
  await change.request(user.id, newEmail, password);
  await assert.rejects(change.request(user.id, 'other@example.invalid', password), /wait a minute/);

  const [confirmRow] = await outbox('email_change_confirm');
  const [noticeRow] = await outbox('email_change_notice');
  assert.equal(confirmRow.payload.to, newEmail);
  assert.equal(noticeRow.payload.to, email);
  assert.equal(noticeRow.payload.token, undefined, 'the old address never receives the link');

  eml = await send(confirmRow);
  assert(eml.includes(`To: ${newEmail}`) && eml.includes('Subject: Confirm your new email'));
  assert(eml.includes(`http://localhost:3100/confirm-email-change#token=${confirmRow.payload.token}`));
  assert(eml.includes('24 hours') && eml.includes('Expires') && eml.includes(email));
  eml = await send(noticeRow);
  assert(eml.includes(`To: ${email}`) && eml.includes('Subject: Email change requested'));
  assert(eml.includes(newEmail) && eml.includes('Requested at') && eml.includes('support@intexa-ai.com'));
  assert(!eml.includes('confirm-email-change'), 'no confirmation link in the notice');

  // Still the old email until the link is opened
  assert.equal((await users.findById(user.id)).email, email);
  // A newer request supersedes the older link
  await db.query("UPDATE email_changes SET created_at=now()-interval '2 minutes'");
  await change.request(user.id, 'newest@example.invalid', password);
  await assert.rejects(change.confirm(confirmRow.payload.token), /invalid or has expired/);
  const [newest] = await outbox('email_change_confirm', "AND status='pending'");
  assert.equal(newest.payload.to, 'newest@example.invalid');
  const results = await Promise.allSettled([change.confirm(newest.payload.token), change.confirm(newest.payload.token)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const changed = await users.findById(user.id);
  assert.equal(changed.email, 'newest@example.invalid');
  assert(changed.emailVerifiedAt);
  await auth.login('newest@example.invalid', password, {});
  await assert.rejects(auth.login(email, password, {}), /Incorrect/);

  // The new address was taken between request and confirmation
  await db.query("UPDATE email_changes SET created_at=now()-interval '2 minutes'");
  await change.request(late.id, 'race@example.invalid', password);
  await auth.register('race@example.invalid', password, {});
  const [raceRow] = await outbox('email_change_confirm', `AND user_id='${late.id}'`);
  await assert.rejects(change.confirm(raceRow.payload.token), /already registered/);

  // ── Password changed notice states the time of change and support contact ──
  const reset = new PasswordResetService(db);
  await reset.request('newest@example.invalid');
  const [resetRow] = await outbox('password_reset');
  eml = await send(resetRow);
  assert(eml.includes('30 minutes') && eml.includes('Expires') && eml.includes('/reset-password#token='));
  await reset.reset(resetRow.payload.token, 'Newpass123!');
  const [changedRow] = await outbox('password_changed');
  assert(changedRow.payload.changedAt);
  eml = await send(changedRow);
  assert(eml.includes('Changed at') && eml.includes('support@intexa-ai.com') && eml.includes('Didn’t change your password?'));

  console.log('PASS account email: verification link + expiry, resend cooldown, one-time/expired links, email change to new + notice to old, supersede, race, password reset expiry, password changed time + support');
} finally {
  if (db.isInitialized) await db.destroy();
  await control.query(`DROP SCHEMA "${schema}" CASCADE`);
  await control.end();
  if (!process.env.KEEP_EML_DIR) await rm(dir, { recursive: true, force: true });
}
