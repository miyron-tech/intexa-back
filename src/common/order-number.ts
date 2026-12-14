/** Human-facing order number, stable for a top-up: INX-2026-1A2B3C4D */
export function orderNumber(topUpId: string, createdAt: Date): string {
  return `INX-${createdAt.getUTCFullYear()}-${topUpId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

/** Reference of a contact-form message, quoted in both emails: MSG-1A2B3C4D */
export function contactReference(messageId: string): string {
  return `MSG-${messageId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}
