import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../dist/database/data-source.js';
import { PaymentsService, validSignature } from '../dist/payments/payments.service.js';
import { PaymentsController } from '../dist/payments/payments.controller.js';
import { Module, ValidationPipe } from '@nestjs/common';
import { CUSTOM_PACKAGE, customPriceCents, quoteCustomPackage, tiersFrom } from '../dist/payments/custom-package.js';
import { paymentRow } from '../dist/payments/payments.service.js';
import { NestFactory } from '@nestjs/core';
const schema = `payments_test_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
await control.connect();
await control.query(`CREATE SCHEMA "${schema}"`);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options', `-c search_path=${schema}`);
const db = new DataSource({ ...buildDataSourceOptions(url.toString()), schema });
const originalFetch = globalThis.fetch;
let app;
try {
  await db.initialize(); await db.runMigrations();
  const [user] = await db.query("INSERT INTO users(email,password_hash) VALUES('payments-test@example.invalid','not-a-login-hash') RETURNING id");
  const config = { get: name => ({ WEMOPAY_API_KEY: 'test-key', WEMOPAY_SIGNING_KEY: 'test-signing-key', WEMOPAY_API_URL: 'https://provider.invalid/api', FRONTEND_URL: 'https://intexa-ai.com' })[name] };
  const service = new PaymentsService(db, config);
  assert.equal(await service.profile(user.id), null);
  class TestModule {}
  Module({controllers:[PaymentsController],providers:[{provide:PaymentsService,useValue:service}]})(TestModule);
  app = await NestFactory.create(TestModule, {logger:false});
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  app.use((req,res,next) => { req.user={sub:user.id};next(); });
  await app.listen(0,'127.0.0.1');
  const profileUrl = (await app.getUrl())+'/payments/billing-profile';
  assert.deepEqual(await (await originalFetch(profileUrl)).json(), {details:null}, 'New accounts must receive valid JSON');
  let outgoing;
  const providerId = randomUUID();
  globalThis.fetch = async (_url, init) => { outgoing = JSON.parse(init.body); return Response.json({ result: { id: providerId, redirectUrl: 'https://provider.invalid/pay' } }); };
  const profile = { email:'payment@example.com',firstName:'Test',lastName:'Customer',addressLine1:'1 Test Street',city:'London',countryCode:'GB',postalCode:'SW1A 1AA' };
  // Every checkout carries the second checkbox: credits right away, withdrawal lost for credits used
  const details = { ...profile, waiveWithdrawal: true };
  await assert.rejects(service.checkout(user.id, 'creator', profile), /right of withdrawal/);
  await assert.rejects(service.checkout(user.id, 'creator', {...details,email:'account@test.local'}), /valid payment email/);
  assert.equal((await service.list(user.id)).length,0,'Invalid email or a missing waiver should not create a pending payment');
  const order = await service.checkout(user.id, 'creator', details);
  assert((await db.query('SELECT withdrawal_waiver_at FROM payments WHERE id=$1',[order.id]))[0].withdrawal_waiver_at, 'The waiver is recorded with the order');
  assert.equal(outgoing.amount, 19); assert.equal(outgoing.currency, 'USD');
  assert.equal(outgoing.referenceId, order.id);
  assert.deepEqual(outgoing.customer, { email: 'payment@example.com', firstName: 'Test', lastName: 'Customer' });
  assert.equal((await db.query('SELECT email FROM users WHERE id=$1',[user.id]))[0].email,'payments-test@example.invalid','Billing email must not change sign-in email');
  assert.equal(outgoing.billingAddress.postalCode, 'SW1A 1AA');
  assert.deepEqual(await new PaymentsService(db, config).profile(user.id), profile);
  assert.deepEqual(await (await originalFetch(profileUrl)).json(), {details:profile}, 'Saved profile must be returned over HTTP');
  assert.equal(await service.profile(randomUUID()), null, 'Another account must not see saved billing details');
  assert.equal(outgoing.webhookUrl, 'https://intexa-ai.com/api/payments/wemopay/webhook');
  await assert.rejects(service.checkout(user.id, 'explorer'), /paid credit package/);
  const deliver = (changes = {}, signature) => {
    const body = Buffer.from(JSON.stringify({ id: providerId, referenceId: order.id, paymentType: 'DEPOSIT', state: 'COMPLETED', amount: 19, currency: 'USD', ...changes }));
    return service.webhook(body, signature ?? createHmac('sha256', 'test-signing-key').update(body).digest('hex'));
  };
  const balance = async () => (await db.query('SELECT credit_balance AS credits,credit_value_usd::float8 AS value FROM users WHERE id=$1', [user.id]))[0];
  await assert.rejects(deliver({}, 'bad'), /signature/);
  await assert.rejects(deliver({ amount: 18 }), /amount mismatch/);
  await assert.rejects(deliver({ currency: 'EUR' }), /amount mismatch/);
  await assert.rejects(deliver({ id: 'wrong-provider-id' }), /ID mismatch/);
  await deliver({ state: 'AUTHORIZED' });
  assert.deepEqual(await balance(), { credits: 0, value: 0 });
  // Plans changing after checkout must never change the purchase already created.
  await db.query("UPDATE plans SET credits=5000,monthly_cents=5000 WHERE id='creator'");
  await Promise.all([deliver(), deliver(), deliver()]);
  assert.deepEqual(await balance(), { credits: 1000, value: 19 });
  assert.equal((await db.query('SELECT count(*)::int AS n FROM top_ups'))[0].n, 1);
  await deliver({ state: 'CANCELLED' });
  assert.equal((await service.list(user.id))[0].status, 'completed');
  const body = Buffer.from('{"test": true}');
  assert(validSignature(body, createHmac('sha256','k').update(body).digest('base64'), 'k'));
  assert(!validSignature(Buffer.from('modified'), createHmac('sha256','k').update(body).digest('hex'), 'k'));
  const edited = { ...details, firstName: ' Updated ', city: 'Oxford' };
  globalThis.fetch = async () => { throw new Error('Provider timeout'); };
  await assert.rejects(service.checkout(user.id, 'studio', edited), /Could not open/);
  assert.deepEqual(await service.profile(user.id), { ...profile, firstName: 'Updated', city: 'Oxford' }, 'Keep edited details even if provider is temporarily unavailable');
  await assert.rejects(service.checkout(user.id, 'studio', { ...edited, firstName: '   ' }), /Complete your billing/);
  assert.equal((await service.profile(user.id)).firstName, 'Updated');
  globalThis.fetch = async () => Response.json({errors:[{field:'customer.email',defaultMessage:'Invalid email address'}]}, {status:400});
  await assert.rejects(service.checkout(user.id,'studio',details), /Wemopay could not accept this payment email/);
  const rejected = (await service.list(user.id))[0];
  assert.equal(rejected.status,'failed','Provider validation failure must not stay pending');
  assert.equal(rejected.reason,'Billing details not accepted');
  assert.deepEqual(await balance(), {credits:1000,value:19});

  // Payment history: number, date and a reason for every payment that did not go through
  const history = await service.list(user.id);
  for (const row of history) assert.match(row.number, /^INX-\d{4}-[0-9A-F]{8}$/);
  assert.equal(history.find(row => row.id === order.id).reason, null, 'A completed payment has no reason');
  const t0 = Date.parse('2026-10-30T10:00:00Z');
  const base = { id: randomUUID(), planName: 'Creator', amountCents: 1900, credits: 1000, currency: 'USD', createdAt: new Date(t0).toISOString() };
  assert.equal(paymentRow({ ...base, status: 'failed', failureCode: 'declined' }, t0).reason, 'Declined by the bank');
  assert.equal(paymentRow({ ...base, status: 'failed', failureCode: null }, t0).reason, 'Declined by the bank');
  assert.equal(paymentRow({ ...base, status: 'cancelled', failureCode: 'cancelled' }, t0).reason, 'Cancelled on the payment page');
  assert.equal(paymentRow({ ...base, status: 'pending', failureCode: null }, t0 + 5 * 60_000).reason, null, 'A fresh payment page is still open');
  const abandoned = paymentRow({ ...base, status: 'pending', failureCode: null }, t0 + 2 * 3_600_000);
  assert.deepEqual([abandoned.status, abandoned.reason], ['not completed', 'Payment page closed']);

  // Declined by the bank: the webhook records the reason code
  const declinedId = randomUUID();
  globalThis.fetch = async () => Response.json({ result: { id: declinedId, redirectUrl: 'https://provider.invalid/declined' } });
  const declinedOrder = await service.checkout(user.id, 'creator', details);
  const declinedBody = Buffer.from(JSON.stringify({ id: declinedId, referenceId: declinedOrder.id, paymentType: 'DEPOSIT', state: 'DECLINED', amount: 19, currency: 'USD' }));
  await service.webhook(declinedBody, createHmac('sha256', 'test-signing-key').update(declinedBody).digest('hex'));
  const declinedRow = (await service.list(user.id)).find(row => row.id === declinedOrder.id);
  assert.deepEqual([declinedRow.status, declinedRow.reason], ['failed', 'Declined by the bank']);

  // Sanctioned billing countries are refused before anything is created or saved
  for (const countryCode of ['RU', 'BY', 'IR', 'KP', 'CU', 'SY', 'AF', 'MM', 'SD', 'SS', 'VE']) {
    await assert.rejects(service.checkout(user.id, 'creator', { ...details, countryCode }), /cannot accept payments/);
    assert.equal((await originalFetch(profileUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...profile, countryCode }) })).status, 400);
  }
  assert.equal((await service.profile(user.id)).countryCode, 'GB');
  // Billing details edited on the Account page
  const accountEdit = { ...profile, city: 'Manchester', email: 'billing@example.com' };
  const saved = await (await originalFetch(profileUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(accountEdit) })).json();
  assert.deepEqual(saved.details, accountEdit);
  assert.deepEqual(await service.profile(user.id), accountEdit);
  assert.equal((await db.query('SELECT email FROM users WHERE id=$1',[user.id]))[0].email,'payments-test@example.invalid','Billing email must not change sign-in email');
  assert.equal((await originalFetch(profileUrl, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...profile, countryCode: 'gb' }) })).status, 400);

  // Custom credits: the customer picks credits, the price follows the package discount steps
  const custom = await (await originalFetch((await app.getUrl())+'/payments/custom-package')).json();
  const tiers = tiersFrom(await db.query('SELECT id,name,credits,monthly_cents FROM plans'));
  assert.deepEqual(custom, { ...CUSTOM_PACKAGE, tiers });
  await db.query("UPDATE plans SET credits=1000,monthly_cents=1900 WHERE id='creator'");
  const steps = tiersFrom(await db.query('SELECT id,name,credits,monthly_cents FROM plans'));
  for (const [credits, cents] of [[250, 500], [950, 1900], [1000, 1900], [2000, 3800], [3000, 4900], [5000, 8167], [25000, 40833]])
    assert.equal(customPriceCents(credits, steps), cents, `${credits} credits`);
  assert.equal(quoteCustomPackage(1000, steps).monthly_cents, 1900, 'Same price as Creator');
  assert.equal(quoteCustomPackage(3000, steps).monthly_cents, 4900, 'Same price as Studio');
  for (const credits of [undefined, null, '1000', 0, 200, 1010, 1000.5, 25050, NaN, Infinity]) {
    assert.throws(() => quoteCustomPackage(credits, steps), /steps of 50/);
    await assert.rejects(service.checkout(user.id, 'custom', { ...details, customCredits: credits }), /steps of 50/);
  }
  const checkoutUrl = (await app.getUrl())+'/payments/checkout';
  for (const body of [{...details,planId:'custom'}, {...details,planId:'custom',customCredits:1010}, {...details,planId:'custom',customCredits:1000,credits:999999}, {...details,planId:'custom',customAmountCents:1900}, {...profile,planId:'creator'}]) {
    const response=await originalFetch(checkoutUrl,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal(response.status,400,'Reject missing credits, invalid steps, injected fields, old amount field and a missing waiver over HTTP');
  }
  const customProviderId=randomUUID();
  globalThis.fetch=async(_url,init)=>{outgoing=JSON.parse(init.body);return Response.json({result:{id:customProviderId,redirectUrl:'https://provider.invalid/custom'}});};
  const response=await originalFetch(checkoutUrl,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...details,planId:'custom',customCredits:5000})});
  assert.equal(response.status,201);
  const customOrder=await response.json();
  assert.equal(outgoing.amount,81.67);
  const [snapshot]=await db.query('SELECT amount_cents,credits,plan_id FROM payments WHERE id=$1',[customOrder.id]);
  assert.deepEqual(snapshot,{amount_cents:8167,credits:5000,plan_id:'custom'});
  const customPayload=Buffer.from(JSON.stringify({id:customProviderId,referenceId:customOrder.id,paymentType:'DEPOSIT',state:'COMPLETED',amount:81.67,currency:'USD'}));
  const customSignature=createHmac('sha256','test-signing-key').update(customPayload).digest('hex');
  await Promise.all([service.webhook(customPayload,customSignature),service.webhook(customPayload,customSignature)]);
  assert.deepEqual(await balance(),{credits:6000,value:100.67});
  assert.equal((await db.query('SELECT count(*)::int AS n FROM top_ups WHERE request_id=$1',[customOrder.id]))[0].n,1);
  console.log('PASS: custom credits priced by package steps, bounds, HTTP validation, tampered credits, exact provider amount and once-only custom settlement');
  console.log('PASS: payment history numbers and reasons (declined, cancelled, page closed, billing details), withdrawal waiver required and recorded, billing details saved from the Account page');
  console.log('PASS: saved profiles, account isolation, edits, retry persistence, signature, amount, currency, provider ID, authorization, frozen package, concurrent retries and terminal status');
} finally {
  globalThis.fetch = originalFetch;
  if (app) await app.close();
  if (db.isInitialized) await db.destroy();
  await control.query(`DROP SCHEMA "${schema}" CASCADE`); await control.end();
}
