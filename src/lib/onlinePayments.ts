import type { Order } from '@/types/api';

/**
 * Online-payment helpers for the manager dashboard (backend
 * docs/AICHA_MANAGER_API.md sections 6-8). Display and validation only:
 * the backend decides every money state.
 */

export type OnlinePaymentProvider = 'SIMULATED' | 'YOCO' | 'PAYFAST' | 'IKHOKA' | 'STITCH' | 'CAPITEC';

export const PROVIDER_OPTIONS: { value: OnlinePaymentProvider; label: string }[] = [
  { value: 'YOCO', label: 'Yoco' },
  { value: 'PAYFAST', label: 'PayFast' },
  { value: 'IKHOKA', label: 'iKhokha' },
  { value: 'STITCH', label: 'Stitch' },
  { value: 'CAPITEC', label: 'Capitec Pay (not yet available)' },
  { value: 'SIMULATED', label: 'Simulated (testing only)' },
];

export interface OnlinePaymentSettingsFields {
  online_payment_enabled?: boolean;
  online_payment_provider?: OnlinePaymentProvider | null;
  online_payment_expiry_minutes?: number;
  online_payment_credentials_verified?: boolean;
  online_payment_available?: boolean;
  provider_refunds_enabled?: boolean;
  support_phone?: string | null;
  support_whatsapp?: string | null;
  support_email?: string | null;
}

export const SUPPORT_HELP =
  'Only enter details you have confirmed are right to show to the public. They appear on your online ordering page.';

const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Empty string clears (null). Returns an error message or null. */
export function validateSupport(phone: string, whatsapp: string, email: string): string | null {
  if (phone.trim() && !PHONE_RE.test(phone.trim())) return 'Support phone must be 7 to 20 digits (spaces, brackets and dashes allowed).';
  if (whatsapp.trim() && !PHONE_RE.test(whatsapp.trim())) return 'Support WhatsApp must be 7 to 20 digits (spaces, brackets and dashes allowed).';
  if (email.trim() && !EMAIL_RE.test(email.trim())) return 'Support email does not look valid.';
  return null;
}

export function supportPatch(phone: string, whatsapp: string, email: string) {
  return {
    support_phone: phone.trim() || null,
    support_whatsapp: whatsapp.trim() || null,
    support_email: email.trim() || null,
  };
}

export function validateExpiry(v: string): { value: number } | { error: string } {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 5 || n > 120) return { error: 'Payment expiry must be a whole number from 5 to 120 minutes.' };
  return { value: n };
}

export interface OnlinePaymentBadge {
  label: string;
  className: string;
  needsManager: boolean;
}

const GOOD = 'bg-success/10 text-[hsl(var(--success))] border border-success/30';
const WARN = 'bg-warning/10 text-warning border border-warning/30';
const BAD = 'bg-destructive/10 text-destructive border border-destructive/30';
const MUTED = 'bg-muted text-muted-foreground border border-border';

/** Badge for an online-provider payment; null when the order has none. Unknown statuses never read as paid. */
export function onlinePaymentBadge(order: Pick<Order, 'online_payment'>): OnlinePaymentBadge | null {
  const op = order.online_payment;
  if (!op) return null;
  if (op.flag_reason) return { label: 'Payment flagged: refund needed', className: BAD, needsManager: true };
  switch (op.status) {
    case 'PAID': return { label: 'Paid online', className: GOOD, needsManager: false };
    case 'PENDING': return { label: 'Awaiting payment', className: WARN, needsManager: false };
    case 'FAILED': return { label: 'Payment failed', className: BAD, needsManager: false };
    case 'EXPIRED': return { label: 'Payment expired', className: MUTED, needsManager: false };
    case 'CANCELLED': return { label: 'Payment cancelled', className: MUTED, needsManager: false };
    default: return { label: 'Payment flagged: refund needed', className: BAD, needsManager: true };
  }
}

/** An online order whose payment the provider (not a person) must settle: never hand-marked paid. */
export function isProviderPaymentOrder(order: Pick<Order, 'online_payment' | 'status'>): boolean {
  return !!order.online_payment || order.status === 'PENDING_PAYMENT';
}

export type ExternalRefundMethod = 'CASH' | 'CARD' | 'EFT' | 'OTHER';

export function refundErrorMessage(code: string | undefined, fallback: string, details?: Record<string, unknown>): string {
  switch (code) {
    case 'PROVIDER_REFUNDS_DISABLED':
      return 'Refunds through the payment provider are switched off for this business. Refund in the provider dashboard, then record it here as an external refund.';
    case 'REFUND_REASON_REQUIRED': return 'Give a reason for the refund.';
    case 'IDEMPOTENCY_KEY_REQUIRED': return 'The refund could not be tracked safely. Close this window and try again.';
    case 'REFUND_EXCEEDS_REMAINING': {
      const r = details?.remaining_cents;
      return typeof r === 'number' ? `That is more than what is left to refund (R${(r / 100).toFixed(2)}).` : 'That is more than what is left to refund.';
    }
    case 'IDEMPOTENCY_KEY_REUSED': return 'This refund was already submitted with different details. Close this window and start again.';
    case 'REFUND_IN_FLIGHT': return 'A refund for this order is already being processed. Wait a moment and check the order before trying again.';
    case 'NO_PAYMENT_PROVIDER': return 'This order has no payment provider to refund through.';
    case 'PAYMENT_PROVIDER_NOT_CONFIGURED': return 'The payment provider is not configured for refunds.';
    case 'REFUND_OUTCOME_UNKNOWN': return 'The provider did not confirm the refund. Check the provider dashboard before trying again; do not retry blindly.';
    case 'TILL_NOT_OPEN': return 'That register is not open.';
    case 'REGISTER_REQUIRED_FOR_CASH_REFUND': return 'A cash refund needs an open register.';
    case 'REGISTER_LOCATION_MISMATCH': return 'This order belongs to a different location than that register.';
    default: return fallback;
  }
}

export function newIdempotencyKey(prefix: string): string {
  const c = globalThis.crypto;
  return `${prefix}-${c && 'randomUUID' in c ? c.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

// Reconciliation (GET /v1/business/online-ordering/payments/reconciliation)
export interface ReconciliationPayment {
  id: string; order_id: string; order_number: string; reference: string; provider: string;
  provider_reference: string | null; status: string; amount_cents: number; currency: string;
  order_status: string; order_payment_status: string; matches_order_total: boolean;
  flag_reason: string | null; location_id: string | null; created_at: string; paid_at: string | null; expires_at: string | null;
}
export interface ReconciliationFlag {
  payment_id: string; order_number: string; reference: string; reason: string; outcome: string; amount_cents: number; created_at: string;
}
export interface ReconciliationExternalRefund {
  id: string; order_id: string; order_number: string; amount_cents: number; method: string;
  external_reference: string | null; reason: string | null; location_id: string | null; created_at: string;
}
export interface Reconciliation {
  payments: ReconciliationPayment[];
  totals: {
    paid_count: number; paid_cents: number; pending_count: number; pending_cents: number;
    failed_count: number; cancelled_count: number; expired_count: number; flagged_count: number;
  };
  flagged: ReconciliationFlag[];
  external_refunds: {
    count: number; total_cents: number; by_method: Record<string, number>; items: ReconciliationExternalRefund[];
  };
}

export const FLAG_REASON_TEXT: Record<string, string> = {
  DUPLICATE_PAYMENT: 'Paid twice. Refund the extra payment in the provider dashboard.',
  AMOUNT_MISMATCH: 'Amount paid does not match the order total.',
  CURRENCY_MISMATCH: 'Paid in a different currency than the order.',
  PAID_AFTER_CLOSE: 'Paid after the order was cancelled or expired.',
};
