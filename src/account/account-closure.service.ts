import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import argon2 from 'argon2';
import { DataSource, type EntityManager } from 'typeorm';
import { StorageService } from '../generation/storage.service.js';
import { enqueueTelegram } from '../notifications/telegram-outbox.service.js';

/** The refund reaches the card within `max` days (Refund Policy: 14); the email states it and the latest date. */
export const REFUND_DAYS = { min: 3, max: 14 };

type Closer = { by: 'customer'; password: string } | { by: 'admin'; adminId: string; reason: string };

/**
 * Closes an account: works out the refund for unused paid credits, emails the customer,
 * alerts the team to send the refund, then deletes personal data. Payment, top-up and
 * generation accounting rows stay, anonymized, because bookkeeping requires them.
 */
@Injectable()
export class AccountClosureService {
  private readonly logger = new Logger(AccountClosureService.name);
  constructor(
    private readonly db: DataSource,
    private readonly storage: StorageService,
  ) {}

  /** What the customer gets back if they close now. */
  async quote(userId: string) {
    const [row] = await this.db.query(
      `SELECT credit_balance AS "unusedCredits", ${REFUND_SQL} AS "refundCents",
        (SELECT count(*)::int FROM generation_jobs WHERE user_id=$1 AND status IN ('queued','running')) AS "activeGenerations"
       FROM users WHERE id=$1 AND closed_at IS NULL`,
      [userId],
    );
    if (!row) throw new NotFoundException('Account not found');
    return { ...row, currency: 'USD', refundDays: REFUND_DAYS };
  }

  async close(userId: string, closer: Closer) {
    if (closer.by === 'admin' && closer.reason.trim().length < 5)
      throw new BadRequestException('Write the reason for closing this account');
    // An unusable password: argon2 of random bytes nobody knows (a malformed hash would make login throw)
    const lockedPassword = await argon2.hash(randomBytes(32).toString('hex'));
    const closure = await this.db.transaction(async tx => {
      const [user] = await tx.query(
        `SELECT id, email, password_hash, role, closed_at, credit_balance, ${REFUND_SQL} AS refund_cents
         FROM users WHERE id=$1 FOR UPDATE`,
        [userId],
      );
      if (!user) throw new NotFoundException('Account not found');
      if (user.closed_at) throw new ConflictException('This account is already closed');
      if (user.role === 'admin')
        throw new ForbiddenException('Administrator accounts cannot be closed. Remove the administrator role first.');
      if (closer.by === 'customer' && !(await argon2.verify(user.password_hash, closer.password)))
        throw new BadRequestException('Incorrect password');
      const [active] = await tx.query(
        "SELECT 1 FROM generation_jobs WHERE user_id=$1 AND status IN ('queued','running') LIMIT 1",
        [userId],
      );
      if (active)
        throw new ConflictException('A generation is still in progress. Wait until it finishes, then close the account.');

      const refundCents = Number(user.refund_cents);
      const [closure] = await tx.query(
        `INSERT INTO account_closures(user_id,closed_by,admin_id,reason,unused_credits,refund_cents,refund_status,refund_due_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,now()+make_interval(days => $8)) RETURNING id, created_at, refund_due_by`,
        [
          userId,
          closer.by,
          closer.by === 'admin' ? closer.adminId : null,
          closer.by === 'admin' ? closer.reason.trim() : null,
          user.credit_balance,
          refundCents,
          refundCents > 0 ? 'pending' : 'not_due',
          REFUND_DAYS.max,
        ],
      );
      if (closer.by === 'admin')
        await tx.query(
          `INSERT INTO admin_audit(actor_id,action,target_id,after_data) VALUES($1,'account.close',$2,$3::jsonb)`,
          [closer.adminId, userId, JSON.stringify({ closureId: closure.id, reason: closer.reason.trim(), refundCents, unusedCredits: user.credit_balance })],
        );
      const payments = await tx.query(
        "SELECT provider_id FROM payments WHERE user_id=$1 AND status='completed' AND provider_id IS NOT NULL ORDER BY created_at DESC LIMIT 10",
        [userId],
      );
      await this.deletePersonalData(tx, userId, user.email, lockedPassword);
      // The closure email goes to the address the account had; the worker wipes it after sending
      await tx.query(
        "INSERT INTO email_outbox(kind,user_id,payload) VALUES('account_closed',$1,$2::jsonb)",
        [userId, JSON.stringify({ to: user.email, closureId: closure.id })],
      );
      await enqueueTelegram(tx, 'account_closed', {
        closureId: closure.id,
        closedBy: closer.by,
        adminId: closer.by === 'admin' ? closer.adminId : null,
        adminEmail: closer.by === 'admin' ? (await tx.query('SELECT email FROM users WHERE id=$1', [closer.adminId]))[0]?.email : null,
        reason: closer.by === 'admin' ? closer.reason.trim() : null,
        unusedCredits: user.credit_balance,
        refundCents,
        refundDueBy: new Date(closure.refund_due_by).toISOString(),
        providerPaymentIds: payments.map((p: { provider_id: string }) => p.provider_id),
        at: new Date(closure.created_at).toISOString(),
      });
      return { id: closure.id as string, refundCents };
    });
    // Files go after commit: a rolled-back closure must not lose the customer's creations
    await this.storage.removeUser(userId).catch((error: unknown) =>
      this.logger.error(`Files of closed account ${userId} were not deleted: ${String(error)}`),
    );
    return { closed: true, closureId: closure.id, refundCents: closure.refundCents, refundDays: REFUND_DAYS };
  }

  private async deletePersonalData(tx: EntityManager, userId: string, email: string, lockedPassword: string) {
    await tx.query(
      `UPDATE users SET email=$2, password_hash=$3, email_verified_at=NULL, credit_balance=0, credit_value_usd=0,
         closed_at=now(), password_changed_at=clock_timestamp(), updated_at=now() WHERE id=$1`,
      [userId, `deleted-${userId}@deleted.invalid`, lockedPassword],
    );
    for (const table of ['refresh_tokens', 'password_resets', 'email_verifications', 'email_changes', 'billing_profiles', 'contact_messages'])
      await tx.query(`DELETE FROM ${table} WHERE user_id=$1`, [userId]);
    // Keep the accounting of each generation (credits, revenue, provider cost), drop what the customer wrote and made
    await tx.query(`UPDATE generation_jobs SET prompt=NULL, params='{}', outputs='[]', error=NULL WHERE user_id=$1`, [userId]);
    await tx.query(`UPDATE generation_usage SET prompt='' WHERE job_id IN (SELECT id FROM generation_jobs WHERE user_id=$1)`, [userId]);
    // Unsent emails would go to the deleted address; sent ones keep no personal facts
    await tx.query(
      `UPDATE email_outbox SET payload='{}', status=CASE WHEN status='pending' THEN 'failed' ELSE status END,
         last_error=CASE WHEN status='pending' THEN 'Account closed' ELSE last_error END WHERE user_id=$1`,
      [userId],
    );
    await tx.query(`UPDATE telegram_outbox SET payload=payload - 'email' WHERE payload->>'email'=$1 AND status<>'pending'`, [email]);
  }
}

/** Paid value of the unused credits in cents (users.credit_value_usd tracks exactly that) */
const REFUND_SQL = 'greatest(round(credit_value_usd*100),0)::int';
