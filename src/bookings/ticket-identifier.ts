import { isPositiveBigintId } from '../db/postgres.js';

const REFERENCE_PREFIX = 'RR-';
const QR_PREFIX = 'rangarang:ticket:v1:';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type TicketIdentifier = { kind: 'reference' | 'qr'; value: string };

export function bookingReference(id: string): string {
  return `${REFERENCE_PREFIX}${id}`;
}

export function ticketQrPayload(qrId: string): string {
  return `${QR_PREFIX}${qrId}`;
}

export function bookingIdFromReference(reference: string): string | null {
  if (!reference.toUpperCase().startsWith(REFERENCE_PREFIX)) return null;
  const id = reference.slice(REFERENCE_PREFIX.length);
  return isPositiveBigintId(id) ? id : null;
}

export function parseTicketIdentifier(input: string): TicketIdentifier | null {
  const id = bookingIdFromReference(input);
  if (id) return { kind: 'reference', value: id };
  if (!input.startsWith(QR_PREFIX)) return null;
  const qrId = input.slice(QR_PREFIX.length);
  return UUID_V4.test(qrId) ? { kind: 'qr', value: qrId } : null;
}
