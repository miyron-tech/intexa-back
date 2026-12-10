import type { MigrationInterface, QueryRunner } from 'typeorm';

const KINDS_BEFORE = `'welcome','order_confirmation','password_reset','password_changed','email_verification','email_change_confirm','email_change_notice'`;
const KINDS_AFTER = `${KINDS_BEFORE},'payment_failed','credits_refunded'`;

/** Customer emails for a declined/cancelled card payment and for credits returned after a failed generation. */
export class BillingEmails1793000000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    // Reason reported by the payment provider, shown to the customer in the email
    await q.query('ALTER TABLE payments ADD COLUMN failure_reason varchar(300)');
    await q.query(`ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check`);
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (${KINDS_AFTER}))`);
    // At most one email per payment and per refunded job, even if a webhook or a finish is replayed
    await q.query(`CREATE UNIQUE INDEX email_outbox_payment_failed ON email_outbox((payload->>'paymentId')) WHERE kind='payment_failed'`);
    await q.query(`CREATE UNIQUE INDEX email_outbox_credits_refunded ON email_outbox((payload->>'jobId')) WHERE kind='credits_refunded'`);
  }
  async down(q: QueryRunner) {
    await q.query('DROP INDEX email_outbox_credits_refunded');
    await q.query('DROP INDEX email_outbox_payment_failed');
    await q.query(`DELETE FROM email_outbox WHERE kind IN ('payment_failed','credits_refunded')`);
    await q.query(`ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check`);
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (${KINDS_BEFORE}))`);
    await q.query('ALTER TABLE payments DROP COLUMN failure_reason');
  }
}
