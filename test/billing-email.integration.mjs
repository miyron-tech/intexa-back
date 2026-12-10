// Declined/cancelled payment email and credits-returned email after a failed generation.
// Run after `npm run build`: node test/billing-email.integration.mjs
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { buildDataSourceOptions } from '../dist/database/data-source.js';
import { PaymentsService, providerReason } from '../dist/payments/payments.service.js';
import { BillingService } from '../dist/generation/billing.service.js';
import { MailOutboxService } from '../dist/mail/mail-outbox.service.js';

const schema = 'billing_email_test_' + randomUUID().replaceAll('-', '');
const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
await control.connect();
await control.query(`CREATE SCHEMA "${schema}"`);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options', `-c search_path=${schema}`);
const db = new DataSource({ ...buildDataSourceOptions(url.toString()), schema });
const dir = process.env.KEEP_EML_DIR ?? (await mkdtemp('/tmp/intexa-billing-email-test-'));
const decode = eml => Buffer.from(eml.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');

try {
  await db.initialize();
  await db.runMigrations();
  const settings = { WEMOPAY_SIGNING_KEY: 'test-signing-key', FRONTEND_URL: 'https://intexa-ai.com', MAIL_FROM: 'Intexa <support@intexa-ai.com>' };
  const payments = new PaymentsService(db, { get: name => settings[name] });
  const mail = new MailOutboxService(db, new ConfigService(settings));
  mail.transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  mail.fileDir = dir;
  const send = async row => {
    await mail.deliver({ ...row, attempts: 1 });
    const [status] = await db.query('SELECT status,last_error FROM email_outbox WHERE id=$1', [row.id]);
    assert.equal(status.status, 'sent', status.last_error);
    const file = (await readdir(dir)).find(name => name.includes(row.id));
    return decode(await readFile(`${dir}/${file}`, 'utf8'));
  };
  const [user] = await db.query("INSERT INTO users(email,password_hash,credit_balance) VALUES('buyer@example.invalid','x',100) RETURNING id");
  const webhook = async (order, changes) => {
    const body = Buffer.from(JSON.stringify({ id: order.providerId, referenceId: order.id, paymentType: 'DEPOSIT', amount: 19, currency: 'USD', ...changes }));
    return payments.webhook(body, createHmac('sha256', settings.WEMOPAY_SIGNING_KEY).update(body).digest('hex'));
  };
  const newOrder = async () => {
    const order = { id: randomUUID(), providerId: randomUUID() };
    await db.query("INSERT INTO payments(id,user_id,plan_id,plan_name,amount_cents,credits,provider_id) VALUES($1,$2,'creator','Creator',1900,1000,$3)", [order.id, user.id, order.providerId]);
    return order;
  };

  // ── Declined payment: package, amount, provider reason, retry link ──
  assert.equal(providerReason({ declineReason: '  Insufficient\u0000 funds \n' }), 'Insufficient funds');
  assert.equal(providerReason({ reason: 42 }), null);
  const declined = await newOrder();
  await webhook(declined, { state: 'DECLINED', declineReason: 'Insufficient funds' });
  await webhook(declined, { state: 'DECLINED', declineReason: 'Insufficient funds' });
  let rows = await db.query("SELECT * FROM email_outbox WHERE kind='payment_failed'");
  assert.equal(rows.length, 1, 'one email per payment, even when the webhook repeats');
  let eml = await send(rows[0]);
  assert(eml.includes('To: buyer@example.invalid') && eml.includes('Subject: Payment not completed: Creator, $19.00'));
  assert(eml.includes('Creator') && eml.includes('1,000') && eml.includes('$19.00') && eml.includes('Insufficient funds'));
  assert(eml.includes('https://intexa-ai.com/dashboard/billing?plan=creator'));
  assert(eml.includes('#eaff82') && eml.includes('Intexa Group UAB'));

  // Cancelled without a reason from the provider: generic reason
  const cancelled = await newOrder();
  await webhook(cancelled, { state: 'CANCELLED' });
  [rows] = [await db.query("SELECT * FROM email_outbox WHERE kind='payment_failed' AND payload->>'paymentId'=$1", [cancelled.id])];
  eml = await send(rows[0]);
  assert(eml.includes('The payment was cancelled before it was completed.'));

  // Completed payment: no failure email
  const paid = await newOrder();
  await webhook(paid, { state: 'COMPLETED' });
  assert.equal((await db.query("SELECT count(*)::int AS n FROM email_outbox WHERE kind='payment_failed' AND payload->>'paymentId'=$1", [paid.id]))[0].n, 0);

  // ── Failed generation: credits returned, which generation ──
  const billing = new BillingService(db);
  const before = (await db.query('SELECT credit_balance FROM users WHERE id=$1', [user.id]))[0].credit_balance;
  const { job } = await billing.reserve(user.id, randomUUID(), 'hash', 20, { service: 'product_shot', preset: 'studio', status: 'running', params: {}, outputs: [] });
  await billing.finish(job.id, false, [], 'provider exploded: secret-model-name');
  await billing.finish(job.id, false, [], 'again');
  rows = await db.query("SELECT * FROM email_outbox WHERE kind='credits_refunded'");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].payload, { jobId: job.id, credits: 20, balanceAfter: before });
  eml = await send(rows[0]);
  assert(eml.includes('Subject: 20 credits returned to your balance'));
  assert(eml.includes('Product photography · Studio') && eml.includes('+20') && eml.includes(`${before.toLocaleString('en-US')} credits`));
  assert(eml.includes(`https://intexa-ai.com/dashboard/jobs/${job.id}`));
  assert(!eml.includes('secret-model-name'), 'raw provider errors stay internal');

  // Successful generation: no email
  const ok = await billing.reserve(user.id, randomUUID(), 'hash2', 10, { service: 'product_shot', preset: 'studio', status: 'running', params: {}, outputs: [] });
  await billing.finish(ok.job.id, true);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM email_outbox WHERE kind='credits_refunded'"))[0].n, 1);

  console.log('PASS billing email: declined/cancelled payment (package, amount, reason, retry link, once per payment), credits returned for a failed generation (amount, which generation, once per job)');
} finally {
  if (db.isInitialized) await db.destroy();
  await control.query(`DROP SCHEMA "${schema}" CASCADE`);
  await control.end();
  if (!process.env.KEEP_EML_DIR) await rm(dir, { recursive: true, force: true });
}
