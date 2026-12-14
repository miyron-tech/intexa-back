import type { MigrationInterface, QueryRunner } from 'typeorm';

const KINDS_BEFORE = `'welcome','order_confirmation','password_reset','password_changed','email_verification','email_change_confirm','email_change_notice','payment_failed','credits_refunded','account_closed'`;
const KINDS_AFTER = `${KINDS_BEFORE},'contact_copy','contact_received','email_changed'`;
const PAYMENT_NOTICE = `CREATE OR REPLACE FUNCTION enqueue_payment_notice() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        -- Admin inserts the top-up before crediting the user in the same transaction.
        -- A card purchase carries its payment, so the team sees the number the customer sees.
        INSERT INTO telegram_outbox(event,payload)
        SELECT 'payment', jsonb_build_object(
          'topUpId',NEW.id,'at',NEW.created_at,'email',u.email,'actorEmail',a.email,
          'paymentId',pay.id,'paymentAt',pay.created_at,
          'amountCents',NEW.amount_cents,'credits',NEW.credits,'balanceAfter',u.credit_balance+NEW.credits,
          'plan',coalesce(pay.plan_name,(SELECT p.name FROM plans p WHERE p.credits=NEW.credits AND p.monthly_cents=NEW.amount_cents LIMIT 1)))
        FROM users u JOIN users a ON a.id=NEW.actor_id LEFT JOIN payments pay ON pay.id=NEW.request_id WHERE u.id=NEW.user_id;
        RETURN NEW;
      END $$`;
const PAYMENT_NOTICE_BEFORE = `CREATE OR REPLACE FUNCTION enqueue_payment_notice() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        -- Admin inserts the top-up before crediting the user in the same transaction
        INSERT INTO telegram_outbox(event,payload)
        SELECT 'payment', jsonb_build_object(
          'topUpId',NEW.id,'at',NEW.created_at,'email',u.email,'actorEmail',a.email,
          'amountCents',NEW.amount_cents,'credits',NEW.credits,'balanceAfter',u.credit_balance+NEW.credits,
          'plan',(SELECT p.name FROM plans p WHERE p.credits=NEW.credits AND p.monthly_cents=NEW.amount_cents LIMIT 1))
        FROM users u, users a WHERE u.id=NEW.user_id AND a.id=NEW.actor_id;
        RETURN NEW;
      END $$`;
const EVENTS_BEFORE = `'registration','payment','order_email_failed','account_closed','payment_after_closure'`;

/**
 * Fixes before payment boarding:
 * - 100 starter credits: enough for 10 images or one short Standard video;
 * - payments keep why they did not complete and when the customer waived the right of withdrawal at checkout;
 * - messages from the contact form, with a copy to the customer and a notice to the support mailbox.
 */
export class BoardingFixes1793200000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`UPDATE plans SET credits=100, version=version+1, updated_at=now() WHERE id='explorer' AND monthly_cents=0`);

    // declined | cancelled | checkout_rejected; pending payments without an answer are shown as "Payment page closed"
    await q.query(`ALTER TABLE payments ADD COLUMN failure_code varchar(20) CHECK (failure_code IN ('declined','cancelled','checkout_rejected'))`);
    await q.query(`UPDATE payments SET failure_code=CASE status WHEN 'failed' THEN 'declined' ELSE 'cancelled' END WHERE status IN ('failed','cancelled')`);
    // "I ask you to add the credits right away and understand that I lose the right of withdrawal for the credits I use"
    await q.query('ALTER TABLE payments ADD COLUMN withdrawal_waiver_at timestamptz');

    await q.query(`CREATE TABLE contact_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id),
      name varchar(100) NOT NULL,
      email varchar(320) NOT NULL,
      topic varchar(30) NOT NULL CHECK (topic IN ('payments','refund','account','generation','report','other')),
      message varchar(5000) NOT NULL CHECK (length(btrim(message)) >= 20),
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query('CREATE INDEX contact_messages_date ON contact_messages(created_at DESC)');

    // Contact emails can be for a guest: no account row behind them
    await q.query('ALTER TABLE email_outbox ALTER COLUMN user_id DROP NOT NULL');
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_user_check CHECK (user_id IS NOT NULL OR kind IN ('contact_copy','contact_received'))`);
    await q.query(`ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check`);
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (${KINDS_AFTER}))`);
    await q.query(`ALTER TABLE telegram_outbox DROP CONSTRAINT telegram_outbox_event_check`);
    await q.query(`ALTER TABLE telegram_outbox ADD CONSTRAINT telegram_outbox_event_check CHECK(event IN (${EVENTS_BEFORE},'contact_message'))`);
    await q.query(PAYMENT_NOTICE);
  }

  async down(q: QueryRunner) {
    await q.query(PAYMENT_NOTICE_BEFORE);
    await q.query(`DELETE FROM telegram_outbox WHERE event='contact_message'`);
    await q.query(`ALTER TABLE telegram_outbox DROP CONSTRAINT telegram_outbox_event_check`);
    await q.query(`ALTER TABLE telegram_outbox ADD CONSTRAINT telegram_outbox_event_check CHECK(event IN (${EVENTS_BEFORE}))`);
    await q.query(`DELETE FROM email_outbox WHERE kind IN ('contact_copy','contact_received','email_changed')`);
    await q.query(`ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check`);
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (${KINDS_BEFORE}))`);
    await q.query('ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_user_check');
    await q.query('ALTER TABLE email_outbox ALTER COLUMN user_id SET NOT NULL');
    await q.query('DROP TABLE contact_messages');
    await q.query('ALTER TABLE payments DROP COLUMN withdrawal_waiver_at');
    await q.query('ALTER TABLE payments DROP COLUMN failure_code');
    await q.query(`UPDATE plans SET credits=30, version=version+1, updated_at=now() WHERE id='explorer' AND monthly_cents=0 AND credits=100`);
  }
}
