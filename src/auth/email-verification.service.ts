import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';

/** How long an email confirmation link stays valid. The email states this and the exact expiry time. */
export const EMAIL_VERIFICATION_TTL_HOURS = 24;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const ALREADY = { verified: true, message: 'Your email is already confirmed.' };

@Injectable()
export class EmailVerificationService {
  constructor(private readonly db: DataSource) {}

  /** Creates a link and queues the email in the caller's transaction, so registration and the email commit together. */
  async issue(tx: EntityManager, userId: string): Promise<void> {
    const token = randomBytes(32).toString('base64url');
    await tx.query(
      'INSERT INTO email_verifications(token_hash,user_id,expires_at) VALUES($1,$2,now()+make_interval(hours => $3))',
      [hash(token), userId, EMAIL_VERIFICATION_TTL_HOURS],
    );
    // The mail worker reads the expiry from email_verifications, so the email states the real deadline.
    await tx.query(
      "INSERT INTO email_outbox(kind,user_id,payload) VALUES('email_verification',$1,$2::jsonb)",
      [userId, JSON.stringify({ token })],
    );
  }

  async verify(token: string) {
    return this.db.transaction(async tx => {
      const [link] = await tx.query(
        `SELECT v.user_id, v.used_at, v.expires_at>now() AS active, u.email_verified_at
         FROM email_verifications v JOIN users u ON u.id=v.user_id
         WHERE v.token_hash=$1 FOR UPDATE OF v, u`,
        [hash(token)],
      );
      if (link?.email_verified_at) return ALREADY;
      if (!link || link.used_at || !link.active)
        throw new BadRequestException('This confirmation link is invalid or has expired. Request a new one.');
      await tx.query('UPDATE users SET email_verified_at=now(),updated_at=now() WHERE id=$1', [link.user_id]);
      await tx.query('UPDATE email_verifications SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [link.user_id]);
      await tx.query(
        "UPDATE email_outbox SET status='failed',payload='{}',last_error='Email confirmed' WHERE user_id=$1 AND kind='email_verification' AND status='pending'",
        [link.user_id],
      );
      return { verified: true, message: 'Your email is confirmed. Thank you!' };
    });
  }

  async resend(userId: string) {
    return this.db.transaction(async tx => {
      const [user] = await tx.query('SELECT email_verified_at FROM users WHERE id=$1 FOR UPDATE', [userId]);
      if (!user || user.email_verified_at) return ALREADY;
      const [recent] = await tx.query(
        "SELECT 1 FROM email_verifications WHERE user_id=$1 AND created_at>now()-interval '1 minute'",
        [userId],
      );
      if (recent)
        throw new HttpException('Please wait a minute before requesting another link.', HttpStatus.TOO_MANY_REQUESTS);
      await this.issue(tx, userId);
      return { verified: false, message: 'We sent a new confirmation link. Check your inbox.' };
    });
  }
}
