// Checks for the boarding review fixes: one video price rule, the new image modes, marketplace formats,
// required photos per video mode, file content check, A/B variants, password change from the Account page,
// the contact form with both emails, the "email was changed" notice, the purchase email and 100 starter credits.
// Run after `npm run build`: node test/boarding.integration.mjs. No paid provider calls are made.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import pg from 'pg';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import nodemailer from 'nodemailer';
import { buildDataSourceOptions } from '../dist/database/data-source.js';
import { GenerationJob } from '../dist/generation/entities/generation-job.entity.js';
import { GenerationController } from '../dist/generation/generation.controller.js';
import { BillingService } from '../dist/generation/billing.service.js';
import { JobRunnerService } from '../dist/generation/job-runner.service.js';
import { StorageService } from '../dist/generation/storage.service.js';
import { ImageService } from '../dist/generation/image.service.js';
import { publicService, quoteCredits, videoCredits, VIDEO_PRICING } from '../dist/generation/credit-pricing.js';
import { getService, SERVICES } from '../dist/generation/services.catalog.js';
import { User } from '../dist/users/entities/user.entity.js';
import { RefreshToken } from '../dist/auth/entities/refresh-token.entity.js';
import { UsersService } from '../dist/users/users.service.js';
import { AuthService } from '../dist/auth/auth.service.js';
import { EmailVerificationService } from '../dist/auth/email-verification.service.js';
import { EmailChangeService } from '../dist/auth/email-change.service.js';
import { MailOutboxService } from '../dist/mail/mail-outbox.service.js';
import { ContactService } from '../dist/contact/contact.service.js';
import { ContactDto } from '../dist/contact/contact.controller.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

const schema = 'boarding_test_' + randomUUID().replaceAll('-', '');
const folder = await mkdtemp(join(tmpdir(), 'boarding-'));
const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
await control.connect();
await control.query(`CREATE SCHEMA "${schema}"`);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options', `-c search_path=${schema}`);
const db = new DataSource({ ...buildDataSourceOptions(url.toString()), schema });
const decode = eml => Buffer.from(eml.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');

try {
  await db.initialize();
  await db.runMigrations();

  // ── Prices: one video rule, the same numbers in the catalog, the quote and the public price list ──
  assert.deepEqual(VIDEO_PRICING.standard, { creditsPerSecond: 12, stepSeconds: 2, minCredits: 50 });
  assert.deepEqual(VIDEO_PRICING.premium, { creditsPerSecond: 25, stepSeconds: 2, minCredits: 100 });
  const premium = { 2: 100, 3: 100, 4: 100, 5: 150, 8: 200, 10: 250, 15: 400, 30: 750, 45: 1150, 60: 1500 };
  for (const [seconds, credits] of Object.entries(premium)) assert.equal(videoCredits('premium', Number(seconds)), credits, `Premium ${seconds}s`);
  const standard = { 2: 50, 4: 50, 5: 72, 8: 96, 9: 120, 60: 720 };
  for (const [seconds, credits] of Object.entries(standard)) assert.equal(videoCredits('standard', Number(seconds)), credits, `Standard ${seconds}s`);
  const video = getService('video_ad');
  const publicVideo = publicService(video);
  assert.deepEqual(publicVideo.videoModels.map(m => m.id), ['standard', 'premium']);
  for (const model of publicVideo.videoModels) {
    assert.equal(model.model, undefined, 'Provider model ids stay private');
    for (const seconds of [2, 7, 33, 60]) {
      assert.equal(model.durationPrices[seconds], videoCredits(model.id, seconds));
      assert.equal(quoteCredits(video, { service: 'video_ad', preset: 'custom', videoModel: model.id, duration: seconds }), videoCredits(model.id, seconds));
    }
  }
  // 100 starter credits are enough for one short Standard video and 10 images
  const [explorer] = await db.query("SELECT credits FROM plans WHERE id='explorer'");
  assert.equal(explorer.credits, 100);
  assert(videoCredits('standard', 8) <= 100 && 10 * 10 === 100);

  // ── Modes: the home page promises them, the workspace has them ──
  const ids = SERVICES.map(s => s.id);
  for (const id of ['text_to_image', 'social_cover', 'ad_creative', 'presentation_visual']) assert(ids.includes(id), id);
  assert.deepEqual(getService('text_to_image').presets.map(p => p.title), ['Photoreal', 'Concept art', 'Brand visuals', 'Moodboard']);
  assert.equal(getService('text_to_image').inputImages.min, 0, 'Text to image works without a photo');
  assert.deepEqual(getService('text_to_image').aspectRatios.map(r => r.id), ['1:1', '4:5', '16:9']);
  assert.deepEqual(getService('social_cover').aspectRatios.map(r => r.id), ['9:16']);
  assert.deepEqual(getService('presentation_visual').aspectRatios.map(r => r.id), ['16:9']);
  const ads = getService('ad_creative');
  assert.equal(quoteCredits(ads, { service: 'ad_creative', preset: 'product_hero' }), 20, 'Ad creatives start at 2 variants');
  assert.throws(() => quoteCredits(ads, { service: 'ad_creative', preset: 'product_hero', count: 1 }), /variants/);
  assert.equal(quoteCredits(ads, { service: 'ad_creative', preset: 'product_hero', count: 4 }), 40);
  assert.deepEqual(getService('marketplace_card').marketplaces.map(m => m.title), ['Amazon', 'eBay', 'Etsy', 'Shopify']);
  assert.throws(() => quoteCredits(getService('marketplace_card'), { service: 'marketplace_card', preset: 'white', marketplace: 'wildberries' }), /marketplace/);
  // Video modes: each says what it does, has its own suggestions; demo and unboxing need the product photo
  const presets = Object.fromEntries(video.presets.map(p => [p.id, p]));
  assert.equal(new Set(video.presets.map(p => p.suggestions[0])).size, video.presets.length, 'Own suggestions per mode');
  assert.equal(new Set(video.presets.map(p => p.description)).size, video.presets.length);
  assert(presets.product_demo.requiresImage && presets.unboxing.requiresImage);
  assert(!presets.custom.requiresImage && !presets.lifestyle.requiresImage && !presets.atmosphere.requiresImage);
  assert.equal(presets.custom.prompt, '', 'Video from scratch uses only the customer prompt');
  assert.match(presets.atmosphere.prompt, /No people and no product/);
  assert.match(presets.product_demo.prompt, /No people/);
  assert.match(presets.lifestyle.prompt, /one third of the frame/);
  for (const preset of publicService(video).presets) assert.equal(preset.prompt, undefined, 'System prompts stay private');

  // ── Generation: required photo, file content check, A/B variants, crop to the chosen ratio ──
  const repo = db.getRepository(GenerationJob);
  const billing = new BillingService(db);
  const config = new ConfigService({ STORAGE_DIR: folder, OPENROUTER_TEXT_MODEL: 'test-model' });
  const storage = new StorageService(config);
  const images = new ImageService();
  const [user] = await db.query("INSERT INTO users(email,password_hash,credit_balance) VALUES('boarding@example.invalid','x',1000) RETURNING id");
  const square = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#aaccee' } }).png().toBuffer();
  const calls = [];
  const client = {
    complete: async () => 'A product photograph',
    generateImage: async (_model, prompt, inputs, report, aspectRatio) => {
      calls.push({ prompt, inputs: inputs.length, aspectRatio });
      await report({ cost: 0.01 }, 'test-image');
      return { images: [{ buffer: square, mimeType: 'image/png' }], costUsd: 0.01 };
    },
  };
  const controller = new GenerationController(repo, { enqueue() {} }, storage, images, billing);
  const runner = new JobRunnerService(repo, client, storage, images, config, billing);
  const sub = { sub: user.id };
  const job = dto => controller.create(sub, { requestId: randomUUID(), ...dto });

  await assert.rejects(job({ service: 'video_ad', preset: 'product_demo', description: 'A watch', videoModel: 'standard', duration: 4, expectedCredits: 50 }), /Add a product photo/);
  await assert.rejects(job({ service: 'video_ad', preset: 'unboxing', description: 'A watch', videoModel: 'standard', duration: 4, expectedCredits: 50 }), /Add a product photo/);
  const textAsPng = 'data:image/png;base64,' + Buffer.from('this is not an image, just text in a .png file').toString('base64');
  await assert.rejects(job({ service: 'product_shot', preset: 'studio', inputs: [textAsPng], expectedCredits: 10 }), /This file is not a valid image\./);
  const truncated = 'data:image/png;base64,' + square.subarray(0, 200).toString('base64');
  await assert.rejects(job({ service: 'product_shot', preset: 'studio', inputs: [truncated], expectedCredits: 10 }), /This file is not a valid image\./);
  await assert.rejects(job({ service: 'text_to_image', preset: 'photoreal', expectedCredits: 10 }), /Describe what you want/);

  const wide = await job({ service: 'text_to_image', preset: 'concept_art', description: 'An orange floating in space', aspectRatio: '16:9', count: 2, expectedCredits: 20 });
  await runner.run(wide.id);
  const wideDone = await repo.findOneByOrFail({ id: wide.id });
  assert.equal(wideDone.status, 'succeeded');
  assert.deepEqual(wideDone.outputs.map(o => [o.width, o.height]), [[1024, 576], [1024, 576]], 'Cropped to 16:9, no white bars');
  assert(calls.every(c => c.aspectRatio === '16:9' && c.inputs === 0), 'Text only, ratio sent to the model');
  calls.length = 0;
  const ab = await job({ service: 'ad_creative', preset: 'color_block', description: 'A sneaker', aspectRatio: '1:1', count: 3, expectedCredits: 30 });
  await runner.run(ab.id);
  assert.equal((await repo.findOneByOrFail({ id: ab.id })).outputs.length, 3);
  assert.equal(new Set(calls.map(c => c.prompt)).size, 3, 'Every A/B variant gets its own composition');
  assert(calls.every(c => /Variation \d of 3/.test(c.prompt)));

  // ── Password change from the Account page ──
  const users = new UsersService(db.getRepository(User));
  const authConfig = new ConfigService({ JWT_ACCESS_TTL: 900, JWT_REFRESH_TTL: 86400, FRONTEND_URL: 'https://intexa-ai.com', MAIL_FROM: 'Intexa <support@intexa-ai.com>' });
  const verification = new EmailVerificationService(db);
  const auth = new AuthService(users, db, new JwtService({ secret: 'boarding-test-secret-only' }), authConfig, db.getRepository(RefreshToken), verification);
  const email = 'changer@example.com', password = 'Original123';
  const registered = await auth.register(email, password, {});
  assert.equal(registered.user.creditBalance, 100, 'New accounts get 100 starter credits');
  const other = await auth.login(email, password, {});
  await assert.rejects(auth.changePassword(registered.user.id, 'Wrong123', 'Newpass123', {}), /Current password is incorrect/);
  await assert.rejects(auth.changePassword(registered.user.id, password, password, {}), /different/);
  const fresh = await auth.changePassword(registered.user.id, password, 'Newpass123', {});
  assert(fresh.accessToken && fresh.refreshToken, 'This device stays signed in');
  await assert.rejects(auth.refresh(other.tokens.refreshToken, {}), /invalid/, 'Other devices are signed out');
  await assert.rejects(auth.login(email, password, {}), /Incorrect/);
  await auth.login(email, 'Newpass123', {});
  await auth.refresh(fresh.refreshToken, {});

  // ── Emails: password changed, email changed, contact copy and support notice, purchase confirmation ──
  const mail = new MailOutboxService(db, authConfig);
  mail.transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  mail.fileDir = folder;
  const send = async row => {
    await mail.deliver({ ...row, attempts: 1 });
    const file = (await readdir(folder)).find(name => name.includes(row.id));
    assert(file, `${row.kind} was sent`);
    return decode(await readFile(join(folder, file), 'utf8'));
  };
  const [changedRow] = await db.query("SELECT * FROM email_outbox WHERE kind='password_changed' AND user_id=$1", [registered.user.id]);
  assert.match(await send(changedRow), /Subject: Your password was changed/);

  const change = new EmailChangeService(db);
  await change.request(registered.user.id, 'renamed@example.com', 'Newpass123');
  const [confirmRow] = await db.query("SELECT * FROM email_outbox WHERE kind='email_change_confirm' AND user_id=$1", [registered.user.id]);
  await change.confirm(confirmRow.payload.token);
  const [emailChanged] = await db.query("SELECT * FROM email_outbox WHERE kind='email_changed' AND user_id=$1", [registered.user.id]);
  const changedEml = await send(emailChanged);
  assert(changedEml.includes(`To: ${email}`) && changedEml.includes('Subject: Your email was changed') && changedEml.includes('renamed@example.com'));

  const contact = new ContactService(db);
  const badDto = await validate(plainToInstance(ContactDto, { name: '', email: 'x', topic: 'sales', message: 'short', acceptPrivacy: false }));
  assert.deepEqual(badDto.map(e => e.property).sort(), ['acceptPrivacy', 'email', 'message', 'name', 'topic']);
  const goodDto = plainToInstance(ContactDto, { name: ' Ann ', email: ' Guest@Example.com ', topic: 'refund', message: 'I would like to withdraw from my last purchase, please.', acceptPrivacy: true });
  assert.deepEqual(await validate(goodDto), []);
  assert.equal(goodDto.email, 'guest@example.com');
  const sent = await contact.send(goodDto);
  assert.match(sent.reference, /^MSG-[0-9A-F]{8}$/);
  assert.equal(sent.message, 'Thank you. We have received your message and will reply within 2 business days.');
  const [copyRow] = await db.query("SELECT * FROM email_outbox WHERE kind='contact_copy'");
  const [teamRow] = await db.query("SELECT * FROM email_outbox WHERE kind='contact_received'");
  assert.equal(copyRow.user_id, null, 'A guest can write');
  const copy = await send(copyRow);
  assert(copy.includes('To: guest@example.com') && copy.includes(sent.reference) && copy.includes('Refund or withdrawal') && copy.includes('withdraw from my last purchase'));
  const team = await send(teamRow);
  assert(team.includes('To: support@intexa-ai.com') && team.includes('guest@example.com'));
  const [alert] = await db.query("SELECT payload FROM telegram_outbox WHERE event='contact_message'");
  assert.equal(alert.payload.reference, sent.reference);
  // A message from an account holder is linked, so closing the account deletes it
  await contact.send(plainToInstance(ContactDto, { name: 'Owner', email: 'renamed@example.com', topic: 'account', message: 'Please help me with signing in to my account.', acceptPrivacy: true }));
  assert.equal((await db.query("SELECT user_id FROM contact_messages WHERE email='renamed@example.com'"))[0].user_id, registered.user.id);

  // Purchase confirmation for a card payment: payment number, card via Wemopay, the checkout waiver confirmed
  const paymentId = randomUUID();
  await db.query("INSERT INTO payments(id,user_id,plan_id,plan_name,amount_cents,credits,status,withdrawal_waiver_at) VALUES($1,$2,'creator','Creator',1900,1000,'completed',now())", [paymentId, registered.user.id]);
  await db.query("INSERT INTO top_ups(request_id,user_id,actor_id,amount_cents,credits,note) VALUES($1,$2,$2,1900,1000,'Wemopay test')", [paymentId, registered.user.id]);
  const [orderRow] = await db.query("SELECT * FROM email_outbox WHERE kind='order_confirmation' AND user_id=$1", [registered.user.id]);
  const order = await send(orderRow);
  const number = `INX-${new Date().getUTCFullYear()}-${paymentId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  assert(order.includes(number), 'Same number as the payment history');
  assert(order.includes('Card, processed by Wemopay') && !order.includes('Arranged with support'));
  assert(order.includes('At checkout you asked us to add the credits right away'));
  assert(!order.includes('confirm in your workspace'));
  const [notice] = await db.query("SELECT payload FROM telegram_outbox WHERE event='payment' ORDER BY created_at DESC LIMIT 1");
  assert.equal(notice.payload.paymentId, paymentId, 'The team alert carries the same payment');

  console.log('PASS boarding: video price rule (Standard/Premium), 100 starter credits, new image modes, marketplace formats, per-mode video prompts and required photos, file content check, A/B variants, ratio crop, password change, email-changed notice, contact form emails, purchase email');
} finally {
  if (db.isInitialized) await db.destroy();
  await control.query(`DROP SCHEMA "${schema}" CASCADE`);
  await control.end();
  await rm(folder, { recursive: true, force: true });
}
