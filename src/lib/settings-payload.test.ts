import { describe, expect, it } from 'vitest';
import { OWNER_ONLY_SETTINGS_FIELDS, settingsPayloadForRole } from '@/lib/settings-payload';

const payload = {
  name: 'Ai-CHA', staff_cash_out_limit_cents: 5000,
  payment_provider: null, eft_bank_name: null, eft_account_name: null, eft_account_number: null, eft_branch_code: null,
  payment_api_key: 'typed',
};

describe('settingsPayloadForRole', () => {
  it('drops owner-only money fields for a MANAGER so the save is not refused with 403 OWNER_ONLY_FIELD', () => {
    const out = settingsPayloadForRole(payload, 'MANAGER');
    for (const f of OWNER_ONLY_SETTINGS_FIELDS) expect(out).not.toHaveProperty(f);
    expect(out).toMatchObject({ name: 'Ai-CHA', staff_cash_out_limit_cents: 5000 });
  });
  it('keeps every field for the OWNER', () => {
    expect(settingsPayloadForRole(payload, 'OWNER')).toEqual(payload);
  });
});
