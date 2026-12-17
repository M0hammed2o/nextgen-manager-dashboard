/**
 * Money-routing settings the backend lets only the OWNER change
 * (routes_business._OWNER_ONLY_MONEY_FIELDS). Sending any of them as a
 * MANAGER - even unchanged - is refused with 403 OWNER_ONLY_FIELD and the
 * whole save fails, so they are left out of a non-owner's payload.
 */
export const OWNER_ONLY_SETTINGS_FIELDS = [
  'payment_provider', 'payment_api_key', 'payment_api_secret', 'payment_webhook_secret',
  'eft_bank_name', 'eft_account_name', 'eft_account_number', 'eft_branch_code',
] as const;

export function settingsPayloadForRole<T extends Record<string, unknown>>(payload: T, role: string | null | undefined): Partial<T> {
  if (role === 'OWNER') return payload;
  const out: Record<string, unknown> = { ...payload };
  for (const f of OWNER_ONLY_SETTINGS_FIELDS) delete out[f];
  return out as Partial<T>;
}
