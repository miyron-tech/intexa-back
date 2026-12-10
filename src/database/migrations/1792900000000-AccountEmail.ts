import type { MigrationInterface, QueryRunner } from 'typeorm';

const KINDS_BEFORE = `'welcome','order_confirmation','password_reset','password_changed'`;
const KINDS_AFTER = `${KINDS_BEFORE},'email_verification','email_change_confirm','email_change_notice'`;

/**
 * Email confirmation after registration and email change with a link to the new address.
 * Existing accounts stay unconfirmed (NULL) until they confirm.
 */
export class AccountEmail1792900000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE users ADD COLUMN email_verified_at timestamptz`);
    await q.query(`CREATE TABLE email_verifications (
      token_hash varchar(64) PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, used_at timestamptz
    )`);
    await q.query(`CREATE INDEX email_verifications_user ON email_verifications(user_id, created_at)`);
    await q.query(`CREATE TABLE email_changes (
      token_hash varchar(64) PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      old_email varchar(320) NOT NULL, new_email varchar(320) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, used_at timestamptz
    )`);
    await q.query(`CREATE INDEX email_changes_user ON email_changes(user_id, created_at)`);
    await q.query(`ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check`);
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (${KINDS_AFTER}))`);
  }
  async down(q: QueryRunner) {
    await q.query(`DELETE FROM email_outbox WHERE kind NOT IN (${KINDS_BEFORE})`);
    await q.query(`ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_kind_check`);
    await q.query(`ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_kind_check CHECK(kind IN (${KINDS_BEFORE}))`);
    await q.query('DROP TABLE email_changes');
    await q.query('DROP TABLE email_verifications');
    await q.query('ALTER TABLE users DROP COLUMN email_verified_at');
  }
}
