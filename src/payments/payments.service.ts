import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CUSTOM_PACKAGE, quoteCustomPackage, tiersFrom } from './custom-package.js';
import { BLOCKED_COUNTRIES, BLOCKED_COUNTRY_MESSAGE } from './blocked-countries.js';
import { enqueueTelegram } from '../notifications/telegram-outbox.service.js';
import { orderNumber } from '../common/order-number.js';

export type BillingDetails = { email?: string; firstName: string; lastName: string; addressLine1: string; city: string; countryCode: string; postalCode: string };

/** A payment page left without an answer from the provider for this long is shown as closed */
const ABANDONED_AFTER_MS = 60 * 60 * 1000;
const FAILURE_TEXT: Record<string, string> = {
  declined: 'Declined by the bank',
  cancelled: 'Cancelled on the payment page',
  checkout_rejected: 'Billing details not accepted',
  abandoned: 'Payment page closed',
};

/** What the customer sees in the payment history: number, status and, if it did not go through, why */
export function paymentRow(row: { id: string; planName: string; amountCents: number; credits: number; currency: string; status: string; failureCode: string | null; createdAt: Date | string }, now = Date.now()) {
  const createdAt = new Date(row.createdAt);
  const abandoned = row.status === 'pending' && now - createdAt.getTime() > ABANDONED_AFTER_MS;
  const code = abandoned ? 'abandoned' : row.status === 'failed' ? row.failureCode ?? 'declined' : row.status === 'cancelled' ? row.failureCode ?? 'cancelled' : null;
  return {
    id: row.id,
    number: orderNumber(row.id, createdAt),
    planName: row.planName,
    amountCents: row.amountCents,
    credits: row.credits,
    currency: row.currency,
    status: abandoned ? 'not completed' : row.status,
    reason: code ? FAILURE_TEXT[code] : null,
    createdAt: createdAt.toISOString(),
  };
}

export function validSignature(body: Buffer, signature: string | undefined, key: string): boolean {
  if (!signature) return false;
  const value = signature.trim();
  const expected = createHmac('sha256', key).update(body).digest();
  const received = /^[a-f0-9]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
  return received.length === expected.length && timingSafeEqual(received, expected);
}
/**
 * Decline reason for the customer email. The webhook field name is not fixed in our integration,
 * so the common ones are checked; only short printable text is kept. Null → the email uses a generic reason.
 */
export function providerReason(p: Record<string, unknown>): string | null {
  for (const key of ['declineReason', 'failureReason', 'reason', 'errorMessage', 'message']) {
    const value = p[key];
    if (typeof value !== 'string') continue;
    // eslint-disable-next-line no-control-regex -- strip control characters from provider text
    const text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (text) return text.slice(0, 300);
  }
  return null;
}
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  constructor(private readonly db: DataSource, private readonly config: ConfigService) {}
  async profile(userId: string) {
    const [profile] = await this.db.query('SELECT details FROM billing_profiles WHERE user_id=$1', [userId]);
    return profile?.details ?? null;
  }
  async list(userId: string) {
    const rows = await this.db.query(`SELECT id,plan_name AS "planName",amount_cents AS "amountCents",credits,currency,status,failure_code AS "failureCode",created_at AS "createdAt" FROM payments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30`, [userId]);
    return rows.map((row: Parameters<typeof paymentRow>[0]) => paymentRow(row));
  }
  /** Custom credits: limits and the package discount steps, so the browser shows the price the server charges */
  async customPackage() {
    return { ...CUSTOM_PACKAGE, tiers: tiersFrom(await this.db.query('SELECT id,name,credits,monthly_cents FROM plans')) };
  }
  /** Billing details edited on the Account page; checkout saves them the same way */
  async saveProfile(userId: string, details: BillingDetails) {
    const [user] = await this.db.query('SELECT email FROM users WHERE id=$1', [userId]);
    if (!user) throw new NotFoundException('Account not found');
    const billing = this.cleanDetails(details, details.email ?? user.email);
    await this.db.query(`INSERT INTO billing_profiles(user_id,details) VALUES($1,$2::jsonb)
      ON CONFLICT(user_id) DO UPDATE SET details=EXCLUDED.details,updated_at=now()`, [userId, JSON.stringify(billing)]);
    return { details: billing };
  }
  private cleanDetails(details: BillingDetails, email: string) {
    email = email.trim();
    if (!isEmail(email) || /\.(local|localhost|test|invalid|example|internal|lan)$/i.test(email)) {
      throw new BadRequestException('Enter a valid payment email address. Addresses ending in .local or other test-only domains cannot be used for payment. Your sign-in email will stay the same.');
    }
    const billing = {
      email,
      firstName: details.firstName.trim(), lastName: details.lastName.trim(),
      addressLine1: details.addressLine1.trim(), city: details.city.trim(),
      countryCode: details.countryCode.trim().toUpperCase(), postalCode: details.postalCode.trim(),
    };
    if (Object.values(billing).some(value => !value)) throw new BadRequestException('Complete your billing details');
    if (BLOCKED_COUNTRIES.includes(billing.countryCode)) throw new BadRequestException(BLOCKED_COUNTRY_MESSAGE);
    return billing;
  }
  async checkout(userId: string, planId: string, details: BillingDetails & { customCredits?: number; waiveWithdrawal?: boolean }) {
    const key = this.config.get<string>('WEMOPAY_API_KEY');
    const apiUrl = this.config.get<string>('WEMOPAY_API_URL');
    if (!key || !apiUrl || !this.config.get('WEMOPAY_SIGNING_KEY')) throw new ServiceUnavailableException('Online payments are temporarily unavailable. Please try again later.');
    const plans = await this.db.query('SELECT * FROM plans');
    const plan = planId === 'custom'
      ? quoteCustomPackage(details?.customCredits, tiersFrom(plans))
      : plans.find((item: { id: string }) => item.id === planId);
    if (!plan || plan.monthly_cents <= 0 || plan.credits <= 0) throw new BadRequestException('Choose a paid credit package');
    if (details.waiveWithdrawal !== true) throw new BadRequestException('Confirm that the credits are added right away and that you lose the right of withdrawal for the credits you use.');
    const [user] = await this.db.query('SELECT email FROM users WHERE id=$1', [userId]);
    if (!user) throw new NotFoundException('Account not found');
    const billing = this.cleanDetails(details, details.email ?? user.email);
    const { email } = billing;
    await this.db.query(`INSERT INTO billing_profiles(user_id,details) VALUES($1,$2::jsonb)
      ON CONFLICT(user_id) DO UPDATE SET details=EXCLUDED.details,updated_at=now()`, [userId, JSON.stringify(billing)]);
    details = billing;
    const id = randomUUID();
    // The waiver is recorded with the order and confirmed in the purchase email (a durable medium)
    await this.db.query(`INSERT INTO payments(id,user_id,plan_id,plan_name,amount_cents,credits,withdrawal_waiver_at) VALUES($1,$2,$3,$4,$5,$6,now())`, [id,userId,plan.id,plan.name,plan.monthly_cents,plan.credits]);
    const origin = this.config.get<string>('FRONTEND_URL')!.replace(/\/$/, '');
    let result: { id: string; redirectUrl: string };
    try {
      const response = await fetch(`${apiUrl.replace(/\/$/, '')}/v1/payments`, {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ paymentType: 'DEPOSIT', paymentMethod: 'BASIC_CARD', amount: plan.monthly_cents / 100, currency: 'USD', referenceId: id,
          returnUrl: `${origin}/dashboard/billing?payment=${id}`, webhookUrl: `${origin}/api/payments/wemopay/webhook`, customer: { email, firstName: details.firstName, lastName: details.lastName },
          billingAddress: { addressLine1: details.addressLine1, city: details.city, countryCode: details.countryCode, postalCode: details.postalCode } }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        const fields: string[] = Array.isArray(error.errors) ? error.errors.map((item: { field?: unknown }) => typeof item.field === 'string' ? item.field : '').filter(Boolean) : [];
        this.logger.warn(`Checkout ${id}: provider HTTP ${response.status}; invalid fields: ${fields.filter(field => /^[a-zA-Z.]{1,80}$/.test(field)).join(', ') || 'unspecified'}`);
        if ((response.status === 400 || response.status === 422) && fields.length) {
          await this.db.query("UPDATE payments SET status='failed',failure_code='checkout_rejected',updated_at=now() WHERE id=$1 AND status='pending'", [id]);
          if (fields.includes('customer.email')) throw new BadRequestException('Wemopay could not accept this payment email. Edit your billing details and enter a valid email address, then try again.');
          const labels: Record<string,string> = { 'customer.firstName':'first name', 'customer.lastName':'last name', 'billingAddress.addressLine1':'billing address', 'billingAddress.city':'city', 'billingAddress.countryCode':'country code', 'billingAddress.postalCode':'postal code' };
          const names = fields.map(field => labels[field]).filter(Boolean);
          throw new BadRequestException(`Please check your ${names.length ? names.join(', ') : 'billing details'} and try again.`);
        }
        throw new Error('Provider rejected checkout');
      }
      ({ result } = await response.json());
      if (!result?.id || new URL(result.redirectUrl).protocol !== 'https:') throw new Error('Invalid provider response');
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      // Keep pending: a timeout can happen after the provider creates the payment.
      throw new BadGatewayException('Could not open the payment page. Please try again.');
    }
    await this.db.query('UPDATE payments SET provider_id=$2,redirect_url=$3,updated_at=now() WHERE id=$1', [id,result.id,result.redirectUrl]);
    return { id, redirectUrl: result.redirectUrl };
  }
  async webhook(raw: Buffer | undefined, signature?: string) {
    const key = this.config.get<string>('WEMOPAY_SIGNING_KEY');
    if (!key) throw new ServiceUnavailableException('Webhook is not configured');
    if (!raw || !validSignature(raw, signature, key)) throw new UnauthorizedException('Invalid signature');
    let p: Record<string, unknown>;
    try { p = JSON.parse(raw.toString('utf8')); } catch { throw new BadRequestException('Invalid payload'); }
    if (!p || typeof p.id !== 'string' || typeof p.referenceId !== 'string' || !/^[0-9a-f-]{36}$/i.test(p.referenceId) || typeof p.state !== 'string') throw new BadRequestException('Invalid payload');
    if (p.paymentType !== 'DEPOSIT') return { received: true };
    return this.db.transaction(async tx => {
      const [order] = await tx.query('SELECT * FROM payments WHERE id=$1 FOR UPDATE', [p.referenceId]);
      if (!order) throw new NotFoundException('Payment not found');
      if (order.provider_id && order.provider_id !== p.id) throw new BadRequestException('Payment ID mismatch');
      if (order.status !== 'pending') return { received: true };
      const status = { COMPLETED: 'completed', DECLINED: 'failed', CANCELLED: 'cancelled' }[p.state as string];
      if (!status) return { received: true };
      if (status === 'completed') {
        if (typeof p.amount !== 'number' || !Number.isFinite(p.amount) || Math.abs(p.amount * 100 - order.amount_cents) > 0.001 || p.currency !== order.currency) throw new BadRequestException('Payment amount mismatch');
        const [owner] = await tx.query('SELECT closed_at FROM users WHERE id=$1', [order.user_id]);
        if (owner?.closed_at) {
          // Money arrived for a closed account: no credits, the team refunds it
          await tx.query("UPDATE payments SET status='completed',provider_id=$2,updated_at=now() WHERE id=$1", [order.id, p.id]);
          await enqueueTelegram(tx, 'payment_after_closure', { providerId: p.id, plan: order.plan_name, amountCents: order.amount_cents, at: new Date().toISOString() });
          return { received: true };
        }
        await tx.query(`INSERT INTO top_ups(request_id,user_id,actor_id,amount_cents,credits,note) VALUES($1,$2,$2,$3,$4,$5)`, [order.id,order.user_id,order.amount_cents,order.credits,`Wemopay ${p.id} · ${order.plan_name}`]);
        await tx.query('UPDATE users SET credit_balance=credit_balance+$2,credit_value_usd=credit_value_usd+$3::numeric/100 WHERE id=$1', [order.user_id,order.credits,order.amount_cents]);
      }
      const reason = status === 'completed' ? null : providerReason(p);
      const code = status === 'failed' ? 'declined' : status === 'cancelled' ? 'cancelled' : null;
      await tx.query('UPDATE payments SET status=$2,provider_id=$3,failure_reason=$4,failure_code=$5,updated_at=now() WHERE id=$1', [order.id,status,p.id,reason,code]);
      if (status !== 'completed')
        await tx.query(`INSERT INTO email_outbox(kind,user_id,payload) VALUES('payment_failed',$1,$2::jsonb) ON CONFLICT DO NOTHING`, [order.user_id, JSON.stringify({ paymentId: order.id })]);
      return { received: true };
    });
  }
}
