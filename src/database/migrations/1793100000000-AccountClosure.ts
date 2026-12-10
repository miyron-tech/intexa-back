import type { MigrationInterface, QueryRunner } from 'typeorm';

const KINDS_BEFORE = `'welcome','order_confirmation','password_reset','password_changed','email_verification','email_change_confirm','email_change_notice','payment_failed','credits_refunded'`;
const EVENTS_BEFORE = `'registration','payment','order_email_failed'`;

/**
 * Account closure by the customer or by an administrator (with a reason, audited).
 * Personal data is deleted; the anonymized user row stays so that payments, top-ups and
 * generation accounting keep their references, as bookkeeping requires.
 */
export class AccountClosure1793100000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query('ALTER TABLE users ADD COLUMN closed_at timestamptz');
    await q.query(`CREATE TABLE account_closures (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL UNIQUE REFERENCES users(id),
      closed_by varchar(10) NOT NULL CHECK (closed_by IN ('customer','admin')),
      admin_id uuid REFERENCES users(id),
      reason varchar(1000),
      unused_credits integer NOT NULL CHECK (unused_credits >= 0),
      -- Paid value of the unused credits; free starter credits are worth nothing
      refund_cents integer NOT NULL CHECK (refund_cents >= 0),
      currency varchar(3) NOT NULL DEFAULT 'USD',
      refund_status varchar(10) NOT NULL CHECK (refund_status IN ('pending','refunded','not_due')),
      refund_due_by timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((closed_by = 'admin') = (admin_id IS NOT NULL)),
      CHECK (closed_by = 'customer' OR length(btrim(reason)) >= 5),
      CHECK ((refund_cents = 0) = (refund_status = 'not_due'))
    )`);
    await q.query(`ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check`);
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (${KINDS_BEFORE},'account_closed'))`);
    await q.query(`ALTER TABLE telegram_outbox DROP CONSTRAINT telegram_outbox_event_check`);
    await q.query(`ALTER TABLE telegram_outbox ADD CONSTRAINT telegram_outbox_event_check CHECK(event IN (${EVENTS_BEFORE},'account_closed','payment_after_closure'))`);
  }
  async down(q: QueryRunner) {
    await q.query(`DELETE FROM telegram_outbox WHERE event IN ('account_closed','payment_after_closure')`);
    await q.query(`ALTER TABLE telegram_outbox DROP CONSTRAINT telegram_outbox_event_check`);
    await q.query(`ALTER TABLE telegram_outbox ADD CONSTRAINT telegram_outbox_event_check CHECK(event IN (${EVENTS_BEFORE}))`);
    await q.query(`DELETE FROM email_outbox WHERE kind='account_closed'`);
    await q.query(`ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check`);
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (${KINDS_BEFORE}))`);
    await q.query('DROP TABLE account_closures');
    await q.query('ALTER TABLE users DROP COLUMN closed_at');
  }
}
