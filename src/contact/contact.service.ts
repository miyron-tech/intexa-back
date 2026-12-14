import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { contactReference } from '../common/order-number.js';
import { enqueueTelegram } from '../notifications/telegram-outbox.service.js';

/**
 * Contact form: the message is stored, a copy goes to the customer, the message goes to the
 * support mailbox and the team gets an alert. All in one transaction, so nothing is half-sent.
 */
@Injectable()
export class ContactService {
  constructor(private readonly db: DataSource) {}

  async send(d: { name: string; email: string; topic: string; message: string }) {
    const reference = await this.db.transaction(async tx => {
      // Linked to the account with this email, so closing the account deletes the message too
      const [message] = await tx.query(
        `INSERT INTO contact_messages(user_id,name,email,topic,message)
         VALUES((SELECT id FROM users WHERE email=$2 AND closed_at IS NULL),$1,$2,$3,$4) RETURNING id,user_id,created_at`,
        [d.name, d.email, d.topic, d.message],
      );
      const payload = JSON.stringify({ messageId: message.id });
      await tx.query(
        `INSERT INTO email_outbox(kind,user_id,payload) VALUES('contact_copy',$1,$2::jsonb),('contact_received',$1,$2::jsonb)`,
        [message.user_id, payload],
      );
      await enqueueTelegram(tx, 'contact_message', {
        reference: contactReference(message.id),
        topic: d.topic,
        name: d.name,
        email: d.email,
        hasAccount: Boolean(message.user_id),
        at: new Date(message.created_at).toISOString(),
      });
      return contactReference(message.id);
    });
    return {
      reference,
      message: 'Thank you. We have received your message and will reply within 2 business days.',
    };
  }
}
