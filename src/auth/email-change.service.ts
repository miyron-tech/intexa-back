import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { DataSource } from 'typeorm';

/** How long the link sent to the new address stays valid. */
export const EMAIL_CHANGE_TTL_HOURS = 24;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const taken = () => new ConflictException('This email is already registered');

/**
 * Email change: a confirmation link goes to the new address and a security notice to the
 * current one. The account email changes only after the new address confirms.
 */
@Injectable()
export class EmailChangeService {
  constructor(private readonly db: DataSource) {}

  async request(userId: string, newEmail: string, password: string) {
    await this.db.transaction(async tx => {
      const [user] = await tx.query('SELECT email,password_hash FROM users WHERE id=$1 FOR UPDATE', [userId]);
      if (!user || !(await argon2.verify(user.password_hash, password)))
        throw new BadRequestException('Incorrect password');
      if (user.email === newEmail) throw new BadRequestException('This is already your account email');
      const [other] = await tx.query('SELECT 1 FROM users WHERE email=$1', [newEmail]);
      if (other) throw taken();
      const [recent] = await tx.query(
        "SELECT 1 FROM email_changes WHERE user_id=$1 AND created_at>now()-interval '1 minute'",
        [userId],
      );
      if (recent)
        throw new HttpException('Please wait a minute before requesting another change.', HttpStatus.TOO_MANY_REQUESTS);

      // Only the latest request can be confirmed
      await tx.query('UPDATE email_changes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [userId]);
      await tx.query(
        "UPDATE email_outbox SET status='failed',payload='{}',last_error='Superseded by a newer email change' WHERE user_id=$1 AND kind='email_change_confirm' AND status='pending'",
        [userId],
      );
      const token = randomBytes(32).toString('base64url');
      const [change] = await tx.query(
        `INSERT INTO email_changes(token_hash,user_id,old_email,new_email,expires_at)
         VALUES($1,$2,$3,$4,now()+make_interval(hours => $5)) RETURNING created_at`,
        [hash(token), userId, user.email, newEmail, EMAIL_CHANGE_TTL_HOURS],
      );
      const facts = { oldEmail: user.email, newEmail, requestedAt: new Date(change.created_at).toISOString() };
      // Recipients are fixed now: by the time the worker sends, users.email may already be the new one
      await tx.query(
        `INSERT INTO email_outbox(kind,user_id,payload) VALUES
         ('email_change_confirm',$1,$2::jsonb),('email_change_notice',$1,$3::jsonb)`,
        [userId, JSON.stringify({ ...facts, token, to: newEmail }), JSON.stringify({ ...facts, to: user.email })],
      );
    });
    return {
      message: `We sent a confirmation link to ${newEmail}. It is valid for ${EMAIL_CHANGE_TTL_HOURS} hours. Your email changes after you open it.`,
    };
  }

  async confirm(token: string) {
    const invalid = () =>
      new BadRequestException('This confirmation link is invalid or has expired. Request the change again.');
    const email = await this.db
      .transaction(async tx => {
        const [change] = await tx.query(
          `SELECT c.user_id, c.old_email, c.new_email, u.email
           FROM email_changes c JOIN users u ON u.id=c.user_id
           WHERE c.token_hash=$1 AND c.used_at IS NULL AND c.expires_at>now() FOR UPDATE OF c, u`,
          [hash(token)],
        );
        // The account email changed another way since the request: the link no longer applies
        if (!change || change.email !== change.old_email) throw invalid();
        await tx.query(
          'UPDATE users SET email=$2,email_verified_at=now(),updated_at=now() WHERE id=$1',
          [change.user_id, change.new_email],
        );
        await tx.query('UPDATE email_changes SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [change.user_id]);
        // Links that confirm the old address are pointless now
        await tx.query('UPDATE email_verifications SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [change.user_id]);
        await tx.query(
          "UPDATE email_outbox SET status='failed',payload='{}',last_error='Email changed' WHERE user_id=$1 AND kind IN ('email_verification','email_change_confirm') AND status='pending'",
          [change.user_id],
        );
        // The previous address learns that the change happened, not only that it was requested
        await tx.query(
          `INSERT INTO email_outbox(kind,user_id,payload) VALUES('email_changed',$1,
             jsonb_build_object('to',$2::text,'oldEmail',$2::text,'newEmail',$3::text,'changedAt',now()))`,
          [change.user_id, change.old_email, change.new_email],
        );
        return change.new_email as string;
      })
      .catch((error: unknown) => {
        // Someone registered the new address after the request
        if ((error as { code?: string }).code === '23505') throw taken();
        throw error;
      });
    return { message: `Your account email is now ${email}.` };
  }
}
