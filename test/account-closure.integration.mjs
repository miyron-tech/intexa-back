// Account closure by the customer and by an admin: refund of unused paid credits, closure email,
// team alert, personal data deletion. Run after `npm run build`: node test/account-closure.integration.mjs
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import nodemailer from 'nodemailer';
import { buildDataSourceOptions } from '../dist/database/data-source.js';
import { User } from '../dist/users/entities/user.entity.js';
import { RefreshToken } from '../dist/auth/entities/refresh-token.entity.js';
import { UsersService } from '../dist/users/users.service.js';
import { AuthService } from '../dist/auth/auth.service.js';
import { EmailVerificationService } from '../dist/auth/email-verification.service.js';
import { JwtAuthGuard } from '../dist/auth/guards/jwt-auth.guard.js';
import { AccountClosureService } from '../dist/account/account-closure.service.js';
import { StorageService } from '../dist/generation/storage.service.js';
import { PaymentsService } from '../dist/payments/payments.service.js';
import { MailOutboxService } from '../dist/mail/mail-outbox.service.js';

const schema = 'closure_test_' + randomUUID().replaceAll('-', '');
const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
await control.connect();
await control.query(`CREATE SCHEMA "${schema}"`);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options', `-c search_path=${schema}`);
const db = new DataSource({ ...buildDataSourceOptions(url.toString()), schema });
const storageDir = await mkdtemp('/tmp/intexa-closure-storage-');
const dir = process.env.KEEP_EML_DIR ?? (await mkdtemp('/tmp/intexa-closure-mail-'));
const decode = eml => Buffer.from(eml.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
const exists = path => access(path).then(() => true, () => false);

try {
  await db.initialize();
  await db.runMigrations();
  const settings = { JWT_ACCESS_TTL: 900, JWT_REFRESH_TTL: 86400, FRONTEND_URL: 'https://intexa-ai.com', MAIL_FROM: 'Intexa <support@intexa-ai.com>', STORAGE_DIR: storageDir, WEMOPAY_SIGNING_KEY: 'test-signing-key' };
  const config = new ConfigService(settings);
  const jwt = new JwtService({ secret: 'test-account-closure-secret-only' });
  const users = new UsersService(db.getRepository(User));
  const auth = new AuthService(users, db, jwt, config, db.getRepository(RefreshToken), new EmailVerificationService(db));
  const guard = new JwtAuthGuard(jwt, db, new Reflector());
  const closure = new AccountClosureService(db, new StorageService(config));
  const mail = new MailOutboxService(db, config);
  mail.transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  mail.fileDir = dir;
  const send = async row => {
    await mail.deliver({ ...row, attempts: 1 });
    const [state] = await db.query('SELECT status,last_error,payload FROM email_outbox WHERE id=$1', [row.id]);
    assert.equal(state.status, 'sent', state.last_error);
    const file = (await readdir(dir)).find(name => name.includes(row.id));
    return { eml: decode(await readFile(`${dir}/${file}`, 'utf8')), payload: state.payload };
  };
  const context = token => ({ getHandler: () => () => {}, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: `Bearer ${token}` } }) }) });

  // ── A customer with paid credits, files, sessions and history ──
  const email = 'leaving@example.invalid', password = 'Leaving123!';
  const { user, tokens } = await auth.register(email, password, {});
  await db.query("UPDATE users SET credit_balance=1030, credit_value_usd=19 WHERE id=$1", [user.id]);
  await db.query(`INSERT INTO billing_profiles(user_id,details) VALUES($1,'{"firstName":"Ann","lastName":"Leaving"}')`, [user.id]);
  const providerId = randomUUID();
  await db.query("INSERT INTO payments(id,user_id,plan_id,plan_name,amount_cents,credits,provider_id,status) VALUES($1,$2,'creator','Creator',1900,1000,$3,'completed')", [randomUUID(), user.id, providerId]);
  const [job] = await db.query(`INSERT INTO generation_jobs(user_id,service,preset,status,params,prompt,outputs,credits_charged,billing_status)
    VALUES($1,'product_shot','studio','succeeded','{"description":"my secret product"}','secret prompt','[{"path":"x"}]',10,'charged') RETURNING id`, [user.id]);
  await db.query("INSERT INTO generation_usage(job_id,kind,model,prompt) VALUES($1,'image','m','secret prompt')", [job.id]);
  await mkdir(`${storageDir}/${user.id}/${job.id}`, { recursive: true });
  await writeFile(`${storageDir}/${user.id}/${job.id}/0.png`, 'image');
  assert(await guard.canActivate(context(tokens.accessToken)));

  const quote = await closure.quote(user.id);
  assert.deepEqual({ ...quote, refundDays: undefined }, { unusedCredits: 1030, refundCents: 1900, activeGenerations: 0, currency: 'USD', refundDays: undefined });

  await assert.rejects(closure.close(user.id, { by: 'customer', password: 'Wrong123!' }), /Incorrect password/);
  const [running] = await db.query("INSERT INTO generation_jobs(user_id,service,preset,status) VALUES($1,'product_shot','studio','running') RETURNING id", [user.id]);
  await assert.rejects(closure.close(user.id, { by: 'customer', password }), /still in progress/);
  await db.query("UPDATE generation_jobs SET status='failed' WHERE id=$1", [running.id]);

  const result = await closure.close(user.id, { by: 'customer', password });
  assert.equal(result.refundCents, 1900);
  await assert.rejects(closure.close(user.id, { by: 'customer', password }), /already closed/);

  // Personal data is gone, accounting stays
  const [after] = await db.query('SELECT email,credit_balance,credit_value_usd,closed_at,email_verified_at FROM users WHERE id=$1', [user.id]);
  assert.equal(after.email, `deleted-${user.id}@deleted.invalid`);
  assert.equal(after.credit_balance, 0);
  assert.equal(Number(after.credit_value_usd), 0);
  assert(after.closed_at);
  for (const table of ['refresh_tokens', 'password_resets', 'email_verifications', 'email_changes', 'billing_profiles'])
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id=$1`, [user.id]))[0].n, 0, table);
  const [kept] = await db.query('SELECT prompt,params,outputs,credits_charged FROM generation_jobs WHERE id=$1', [job.id]);
  assert.deepEqual(kept, { prompt: null, params: {}, outputs: [], credits_charged: 10 });
  assert.equal((await db.query('SELECT prompt FROM generation_usage WHERE job_id=$1', [job.id]))[0].prompt, '');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM payments WHERE user_id=$1", [user.id]))[0].n, 1, 'payment records stay');
  assert.equal(await exists(`${storageDir}/${user.id}`), false, 'files deleted');
  const stale = await db.query("SELECT payload,status FROM email_outbox WHERE user_id=$1 AND kind<>'account_closed'", [user.id]);
  assert(stale.every(r => JSON.stringify(r.payload) === '{}' && r.status !== 'pending'), 'older emails cancelled and emptied');
  await assert.rejects(guard.canActivate(context(tokens.accessToken)), /invalid/);
  await assert.rejects(auth.refresh(tokens.refreshToken, {}), /invalid/);
  await assert.rejects(auth.login(email, password, {}), /Incorrect/);
  await auth.register(email, 'Again123!', {}); // the address is free again

  // Closure email: refund amount, card, within 14 days and the latest date
  const [closedRow] = await db.query("SELECT * FROM email_outbox WHERE kind='account_closed' AND user_id=$1", [user.id]);
  const { eml, payload } = await send(closedRow);
  assert(eml.includes(`To: ${email}`) && eml.includes('Subject: Your intexa-ai.com account is closed: $19.00 refund'));
  assert(eml.includes('$19.00') && eml.includes('1,030') && eml.includes('Within 14 days') && eml.includes('The card you paid with'));
  assert(/by \d{1,2} \w+ \d{4}/.test(eml), 'latest refund date');
  assert(!eml.includes('Reason for closure'));
  assert.equal(payload.to, undefined, 'address wiped after sending');

  // Team alert to send the refund, with the Wemopay payment to refund
  const [alert] = await db.query("SELECT payload FROM telegram_outbox WHERE event='account_closed'");
  assert.equal(alert.payload.refundCents, 1900);
  assert.deepEqual(alert.payload.providerPaymentIds, [providerId]);
  assert.equal(alert.payload.closedBy, 'customer');

  // A payment completing after closure: no credits, the team is told to refund
  const late = { id: randomUUID(), providerId: randomUUID() };
  await db.query("INSERT INTO payments(id,user_id,plan_id,plan_name,amount_cents,credits,provider_id) VALUES($1,$2,'creator','Creator',1900,1000,$3)", [late.id, user.id, late.providerId]);
  const payments = new PaymentsService(db, { get: name => settings[name] });
  const body = Buffer.from(JSON.stringify({ id: late.providerId, referenceId: late.id, paymentType: 'DEPOSIT', state: 'COMPLETED', amount: 19, currency: 'USD' }));
  await payments.webhook(body, createHmac('sha256', settings.WEMOPAY_SIGNING_KEY).update(body).digest('hex'));
  assert.equal((await db.query('SELECT credit_balance FROM users WHERE id=$1', [user.id]))[0].credit_balance, 0);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM telegram_outbox WHERE event='payment_after_closure'"))[0].n, 1);

  // ── Admin closure: reason required, admin recorded, no refund due ──
  const [admin] = await db.query("INSERT INTO users(email,password_hash,role) VALUES('admin@example.invalid','x','admin') RETURNING id");
  const { user: other } = await auth.register('rule-breaker@example.invalid', password, {});
  await assert.rejects(closure.close(other.id, { by: 'admin', adminId: admin.id, reason: ' ' }), /reason/);
  await assert.rejects(closure.close(admin.id, { by: 'admin', adminId: admin.id, reason: 'Testing self closure' }), /Administrator accounts/);
  await closure.close(other.id, { by: 'admin', adminId: admin.id, reason: 'Repeated violations of the acceptable use policy' });
  const [audit] = await db.query("SELECT actor_id,target_id,after_data FROM admin_audit WHERE action='account.close'");
  assert.equal(audit.actor_id, admin.id);
  assert.equal(audit.target_id, other.id);
  assert.equal(audit.after_data.reason, 'Repeated violations of the acceptable use policy');
  const [c] = await db.query('SELECT closed_by,admin_id,refund_status FROM account_closures WHERE user_id=$1', [other.id]);
  assert.deepEqual(c, { closed_by: 'admin', admin_id: admin.id, refund_status: 'not_due' });
  const [adminRow] = await db.query("SELECT * FROM email_outbox WHERE kind='account_closed' AND user_id=$1", [other.id]);
  const adminMail = (await send(adminRow)).eml;
  assert(adminMail.includes('To: rule-breaker@example.invalid') && adminMail.includes('Reason for closure'));
  assert(adminMail.includes('Repeated violations of the acceptable use policy') && adminMail.includes('None due'));
  const [adminAlert] = await db.query("SELECT payload FROM telegram_outbox WHERE event='account_closed' AND payload->>'closedBy'='admin'");
  assert.equal(adminAlert.payload.adminEmail, 'admin@example.invalid');

  console.log('PASS account closure: refund quote, password + active-job checks, data deletion with accounting kept, files removed, sessions dead, email freed, closure email (refund, within 14 days, date), team alert, late payment, admin reason + audit + email');
} finally {
  if (db.isInitialized) await db.destroy();
  await control.query(`DROP SCHEMA "${schema}" CASCADE`);
  await control.end();
  await rm(storageDir, { recursive: true, force: true });
  if (!process.env.KEEP_EML_DIR) await rm(dir, { recursive: true, force: true });
}
