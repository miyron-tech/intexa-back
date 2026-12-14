import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import { DataSource } from 'typeorm';
import { contactReference, orderNumber } from '../common/order-number.js';
import { getService } from '../generation/services.catalog.js';
import type { Env } from '../config/env.js';
import { enqueueTelegram } from '../notifications/telegram-outbox.service.js';
import { REFUND_DAYS } from '../account/account-closure.service.js';
import { EMAIL_CHANGE_TTL_HOURS } from '../auth/email-change.service.js';
import { EMAIL_VERIFICATION_TTL_HOURS } from '../auth/email-verification.service.js';
import { PASSWORD_RESET_TTL_MINUTES } from '../auth/password-reset.service.js';
import {
  accountClosedEmail,
  company,
  contactCopyEmail,
  contactReceivedEmail,
  emailChangedEmail,
  emailChangeConfirmEmail,
  emailChangeNoticeEmail,
  LEGAL_VERSION,
  creditsRefundedEmail,
  orderEmail,
  passwordChangedEmail,
  paymentFailedEmail,
  passwordResetEmail,
  type RenderedEmail,
  verificationEmail,
  welcomeEmail,
} from './templates.js';

const POLL_MS = 10_000;
const BATCH = 10;
const MAX_ATTEMPTS = 8;
/** A claimed row is not picked up again for this long, so a crash mid-send cannot double-send within minutes. */
const LEASE = '10 minutes';
const TIME_ZONE = 'Europe/Vilnius';

interface OutboxRow {
  id: string;
  kind:
    | 'welcome'
    | 'order_confirmation'
    | 'password_reset'
    | 'password_changed'
    | 'email_verification'
    | 'email_change_confirm'
    | 'email_change_notice'
    | 'payment_failed'
    | 'credits_refunded'
    | 'account_closed'
    | 'email_changed'
    | 'contact_copy'
    | 'contact_received';
  /** Null only for contact-form emails sent by a guest */
  user_id: string | null;
  top_up_id: string | null;
  attempts: number;
  created_at: Date;
  payload: {
    token?: string;
    creditBalance?: number;
    balanceAfter?: number;
    changedAt?: string;
    /** Email change: recipient fixed at request time */
    to?: string;
    oldEmail?: string;
    newEmail?: string;
    requestedAt?: string;
    paymentId?: string;
    jobId?: string;
    credits?: number;
    closureId?: string;
    messageId?: string;
  };
}

/**
 * Emails that carry a one-time link. Before sending, the link must still be usable; the query
 * returns its real expiry, which the email states. The token is wiped from the payload once sent.
 */
const LINK_CHECKS: Partial<Record<OutboxRow['kind'], string>> = {
  password_reset:
    'SELECT expires_at FROM password_resets WHERE token_hash=$1 AND user_id=$2 AND used_at IS NULL AND expires_at>now()',
  email_verification: `SELECT v.expires_at FROM email_verifications v JOIN users u ON u.id=v.user_id
    WHERE v.token_hash=$1 AND v.user_id=$2 AND v.used_at IS NULL AND v.expires_at>now() AND u.email_verified_at IS NULL`,
  email_change_confirm:
    'SELECT expires_at FROM email_changes WHERE token_hash=$1 AND user_id=$2 AND used_at IS NULL AND expires_at>now()',
};

const legalPdf = (name: string) =>
  fileURLToPath(new URL(`./legal/${name}-${LEGAL_VERSION}.pdf`, import.meta.url));

/**
 * Sends rows from email_outbox (filled by DB triggers on users / top_ups).
 * Without SMTP_HOST: development saves .eml files to STORAGE_DIR/mail-outbox,
 * production leaves rows pending until SMTP is configured.
 */
@Injectable()
export class MailOutboxService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(MailOutboxService.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  private transport?: Transporter;
  private fileDir?: string;

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    const host = this.config.get('SMTP_HOST', { infer: true });
    if (host) {
      const user = this.config.get('SMTP_USER', { infer: true });
      this.transport = nodemailer.createTransport({
        host,
        port: this.config.get('SMTP_PORT', { infer: true }),
        secure: this.config.get('SMTP_SECURE', { infer: true }),
        auth: user
          ? { user, pass: this.config.get('SMTP_PASS', { infer: true }) }
          : undefined,
      });
    } else if (this.config.get('NODE_ENV', { infer: true }) !== 'production') {
      this.transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
      this.fileDir = join(this.config.get('STORAGE_DIR', { infer: true }), 'mail-outbox');
      this.logger.warn(`SMTP_HOST is not set: emails are saved to ${this.fileDir}`);
    } else {
      this.logger.error('SMTP_HOST is not set: transactional emails stay queued in email_outbox');
      return;
    }
    this.timer = setInterval(() => void this.tick(), POLL_MS);
    void this.tick();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      // For UPDATE … RETURNING the postgres driver resolves to [rows, affectedCount]
      const [rows]: [OutboxRow[], number] = await this.db.query(
        `UPDATE email_outbox SET attempts=attempts+1, next_attempt_at=now()+interval '${LEASE}'
         WHERE id IN (SELECT id FROM email_outbox WHERE status='pending' AND next_attempt_at<=now()
                      ORDER BY created_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
         RETURNING id, kind, user_id, top_up_id, attempts, created_at, payload`,
      );
      for (const row of rows) await this.deliver(row);
    } catch (error) {
      this.logger.error(`Outbox poll failed: ${String(error)}`);
    } finally {
      this.busy = false;
    }
  }

  private async deliver(row: OutboxRow): Promise<void> {
    try {
      let expiresAt: Date | undefined;
      const linkCheck = LINK_CHECKS[row.kind];
      if (linkCheck) {
        const digest = createHash('sha256').update(row.payload.token ?? '').digest('hex');
        const [link] = await this.db.query(linkCheck, [digest, row.user_id]);
        if (!link) {
          await this.db.query("UPDATE email_outbox SET status='failed',payload='{}',last_error='Link expired or used' WHERE id=$1", [row.id]);
          return;
        }
        expiresAt = new Date(link.expires_at);
      }
      const { to, email, attachments } = await this.compose(row, expiresAt);
      if (to.endsWith('@deleted.invalid')) {
        await this.db.query("UPDATE email_outbox SET status='failed',payload='{}',last_error='Account closed' WHERE id=$1", [row.id]);
        return;
      }
      const info = await this.transport!.sendMail({
        from: this.config.get('MAIL_FROM', { infer: true }),
        replyTo: company.email,
        to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        attachments,
      });
      if (this.fileDir) {
        await mkdir(this.fileDir, { recursive: true });
        await writeFile(join(this.fileDir, `${row.kind}-${row.id}.eml`), info.message as Buffer);
      }
      await this.db.query(
        `UPDATE email_outbox SET status='sent', sent_at=now(), message_id=$2, last_error=NULL, payload=CASE WHEN kind='account_closed' THEN payload - 'token' - 'to' ELSE payload - 'token' END WHERE id=$1`,
        [row.id, String(info.messageId ?? '').slice(0, 300)],
      );
    } catch (error) {
      const failed = row.attempts >= MAX_ATTEMPTS;
      // Backoff: 1, 2, 4 … 64 minutes between attempts
      const delayMinutes = 2 ** (row.attempts - 1);
      await this.db.query(
        // A link that will never be sent must not stay in the database
        `UPDATE email_outbox SET status=$2, last_error=$3, next_attempt_at=now()+make_interval(mins => $4),
           payload=CASE WHEN $2='failed' THEN payload - 'token' - CASE WHEN kind='account_closed' THEN 'to' ELSE '' END ELSE payload END WHERE id=$1`,
        [row.id, failed ? 'failed' : 'pending', String(error).slice(0, 2000), delayMinutes],
      );
      this.logger.error(
        `Email ${row.kind} ${row.id} attempt ${row.attempts} failed${failed ? ', giving up' : ''}: ${String(error)}`,
      );
      // The order confirmation is legally required: tell the team on the first failure and when we give up
      if (row.kind === 'order_confirmation' && (row.attempts === 1 || failed))
        await this.alertTeam(row, error, failed).catch((alertError: unknown) =>
          this.logger.error(`Telegram alert for ${row.id} failed: ${String(alertError)}`),
        );
    }
  }

  private async alertTeam(row: OutboxRow, error: unknown, final: boolean): Promise<void> {
    const [order] = await this.db.query(
      `SELECT t.id, t.created_at, u.email, pay.id AS payment_id, pay.created_at AS payment_created_at
       FROM top_ups t JOIN users u ON u.id=t.user_id LEFT JOIN payments pay ON pay.id=t.request_id WHERE t.id=$1`,
      [row.top_up_id],
    );
    await enqueueTelegram(this.db, 'order_email_failed', {
      orderId: order.payment_id ? orderNumber(order.payment_id, new Date(order.payment_created_at)) : orderNumber(order.id, new Date(order.created_at)),
      email: order.email,
      error: String(error),
      attempts: row.attempts,
      final,
    });
  }

  private async compose(
    row: OutboxRow,
    expiresAt?: Date,
  ): Promise<{ to: string; email: RenderedEmail; attachments: { filename: string; path: string }[] }> {
    const site = this.config.get('FRONTEND_URL', { infer: true }).replace(/\/+$/, '');
    const link = (path: string) => {
      if (!row.payload.token || !expiresAt) throw new Error('Link no longer available');
      return { url: `${site}${path}#token=${encodeURIComponent(row.payload.token)}`, expiresAt: formatDateTime(expiresAt) };
    };
    const p = row.payload;
    if (row.kind === 'email_change_confirm' || row.kind === 'email_change_notice') {
      if (!p.to || !p.oldEmail || !p.newEmail) throw new Error('Email change payload is incomplete');
      const email =
        row.kind === 'email_change_confirm'
          ? emailChangeConfirmEmail({ site, email: p.newEmail, oldEmail: p.oldEmail, ttlHours: EMAIL_CHANGE_TTL_HOURS, ...link('/confirm-email-change') })
          : emailChangeNoticeEmail({
              site, oldEmail: p.oldEmail, newEmail: p.newEmail,
              requestedAt: formatDateTime(new Date(p.requestedAt ?? row.created_at)),
            });
      return { to: p.to, email, attachments: [] };
    }
    if (row.kind === 'email_changed') {
      if (!p.to || !p.oldEmail || !p.newEmail) throw new Error('Email change payload is incomplete');
      return {
        to: p.to,
        attachments: [],
        email: emailChangedEmail({ site, oldEmail: p.oldEmail, newEmail: p.newEmail, changedAt: formatDateTime(new Date(p.changedAt ?? row.created_at)) }),
      };
    }
    if (row.kind === 'contact_copy' || row.kind === 'contact_received') {
      const [m] = await this.db.query('SELECT * FROM contact_messages WHERE id=$1', [p.messageId]);
      if (!m) throw new Error('Contact message not found');
      const data = {
        site,
        reference: contactReference(m.id),
        name: m.name,
        email: m.email,
        topic: m.topic,
        message: m.message,
        receivedAt: formatDateTime(new Date(m.created_at)),
      };
      return row.kind === 'contact_copy'
        ? { to: m.email as string, attachments: [], email: contactCopyEmail(data) }
        : { to: company.email, attachments: [], email: contactReceivedEmail(data) };
    }
    if (row.kind === 'account_closed') {
      const [c] = await this.db.query('SELECT * FROM account_closures WHERE id=$1', [p.closureId]);
      if (!c || !p.to) throw new Error('Closure email payload is incomplete');
      return {
        to: p.to,
        attachments: [],
        email: accountClosedEmail({
          site,
          email: p.to,
          reference: String(c.id).slice(0, 8).toUpperCase(),
          closedAt: formatDateTime(new Date(c.created_at)),
          closedBy: c.closed_by,
          reason: c.reason,
          unusedCredits: c.unused_credits,
          refund: c.refund_cents > 0 ? money(c.refund_cents, c.currency) : null,
          refundDays: REFUND_DAYS,
          refundBy: formatDate(new Date(c.refund_due_by)),
        }),
      };
    }
    if (row.kind === 'payment_failed') {
      const [payment] = await this.db.query(
        `SELECT p.id, p.plan_id, p.plan_name, p.amount_cents, p.credits, p.currency, p.status, p.failure_reason, p.created_at, u.email
         FROM payments p JOIN users u ON u.id=p.user_id WHERE p.id=$1`,
        [p.paymentId],
      );
      if (!payment) throw new Error('Payment not found');
      const createdAt = new Date(payment.created_at);
      return {
        to: payment.email as string,
        attachments: [],
        email: paymentFailedEmail({
          site,
          reference: orderNumber(payment.id, createdAt),
          plan: payment.plan_name,
          credits: payment.credits,
          amount: money(payment.amount_cents, payment.currency),
          date: formatDateTime(createdAt),
          reason: payment.failure_reason,
          status: payment.status === 'cancelled' ? 'cancelled' : 'failed',
          retryUrl: `${site}/dashboard/billing?plan=${encodeURIComponent(payment.plan_id)}`,
        }),
      };
    }
    if (row.kind === 'credits_refunded') {
      const [job] = await this.db.query(
        `SELECT j.id, j.service, j.preset, j.created_at, u.email FROM generation_jobs j JOIN users u ON u.id=j.user_id WHERE j.id=$1`,
        [p.jobId],
      );
      if (!job) throw new Error('Generation not found');
      return {
        to: job.email as string,
        attachments: [],
        email: creditsRefundedEmail({
          site,
          credits: p.credits ?? 0,
          balance: p.balanceAfter ?? 0,
          generation: generationTitle(job.service, job.preset),
          reference: String(job.id).slice(0, 8).toUpperCase(),
          startedAt: formatDateTime(new Date(job.created_at)),
          jobUrl: `${site}/dashboard/jobs/${job.id}`,
        }),
      };
    }
    if (row.kind !== 'order_confirmation') {
      const [user] = await this.db.query('SELECT email FROM users WHERE id=$1', [row.user_id]);
      const to = user.email as string;
      const email =
        row.kind === 'password_reset'
          ? passwordResetEmail({ site, email: to, ttlMinutes: PASSWORD_RESET_TTL_MINUTES, ...link('/reset-password') })
          : row.kind === 'email_verification'
            ? verificationEmail({ site, email: to, ttlHours: EMAIL_VERIFICATION_TTL_HOURS, ...link('/verify-email') })
            : row.kind === 'password_changed'
              ? passwordChangedEmail({ site, email: to, changedAt: formatDateTime(new Date(p.changedAt ?? row.created_at)) })
              : welcomeEmail({ site, email: to, creditBalance: p.creditBalance ?? 0 });
      return { to, email, attachments: [] };
    }

    const [order] = await this.db.query(
      `SELECT t.id, t.amount_cents, t.credits, t.created_at, u.email,
              pay.id AS payment_id, pay.created_at AS payment_created_at, pay.withdrawal_waiver_at,
              coalesce(pay.plan_name, (SELECT p.name FROM plans p WHERE p.credits=t.credits AND p.monthly_cents=t.amount_cents LIMIT 1)) AS plan
       FROM top_ups t JOIN users u ON u.id=t.user_id LEFT JOIN payments pay ON pay.id=t.request_id WHERE t.id=$1`,
      [row.top_up_id],
    );
    const createdAt = new Date(order.created_at);
    const email: RenderedEmail = orderEmail({
      site,
      email: order.email,
      // Card purchases carry the payment number shown in the payment history and in a decline email
      orderId: order.payment_id ? orderNumber(order.payment_id, new Date(order.payment_created_at)) : orderNumber(order.id, createdAt),
      date: formatDateTime(createdAt),
      withdrawUntil: formatDate(new Date(createdAt.getTime() + 14 * 86_400_000)),
      plan: order.plan ?? 'Credit top-up',
      credits: order.credits,
      price: money(order.amount_cents, 'USD'),
      balance: row.payload.balanceAfter ?? order.credits,
      method: order.payment_id ? 'Card, processed by Wemopay' : 'Credits added by intexa-ai.com',
      waived: Boolean(order.withdrawal_waiver_at),
    });
    return {
      to: order.email as string,
      email,
      attachments: [
        { filename: `Terms-of-Service-${LEGAL_VERSION}.pdf`, path: legalPdf('terms-of-service') },
        {
          filename: `Refund-and-Withdrawal-Policy-${LEGAL_VERSION}.pdf`,
          path: legalPdf('refund-and-withdrawal-policy'),
        },
      ],
    };
  }
}

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

/** "Product photography · Studio" — the service and preset the customer picked */
function generationTitle(serviceId: string, presetId: string): string {
  if (serviceId === 'character_swap') return 'Character replacement';
  const service = getService(serviceId);
  const preset = service?.presets.find(item => item.id === presetId);
  const name = service?.title ?? serviceId.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
  return preset ? `${name} · ${preset.title}` : name;
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: TIME_ZONE }).format(date);
}

function formatDateTime(date: Date): string {
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TIME_ZONE,
    timeZoneName: 'short',
  }).format(date);
  return `${formatDate(date)}, ${time}`;
}
