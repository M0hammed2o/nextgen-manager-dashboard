import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '@/lib/api-client';
import SettingsPage from './SettingsPage';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn(), put: vi.fn() } };
});

// The page reads the signed-in role: a MANAGER (as at Ai-CHA) must not send owner-only money fields.
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { role: 'MANAGER' } }) }));

function renderPage(limit: number | null) {
  vi.mocked(apiClient.get).mockImplementation((async (u: string) =>
    u === '/v1/business/settings' ? { name: 'Ai-CHA', staff_cash_out_limit_cents: limit } : []) as never);
  vi.mocked(apiClient.put).mockResolvedValue({} as never);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><SettingsPage /></MemoryRouter></QueryClientProvider>);
}
afterEach(() => vi.clearAllMocks());

describe('staff cash-out limit setting', () => {
  it('empty means no limit and is saved as an explicit null', async () => {
    renderPage(null);
    expect(await screen.findByLabelText('Staff cash-out limit')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() => expect(apiClient.put).toHaveBeenCalled());
    expect(vi.mocked(apiClient.put).mock.calls[0][1]).toMatchObject({ staff_cash_out_limit_cents: null });
  });
  it('shows an existing limit in rands and saves a typed one as cents', async () => {
    renderPage(25000);
    const input = await screen.findByLabelText('Staff cash-out limit');
    expect(input).toHaveValue('250');
    fireEvent.change(input, { target: { value: '12.5' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() => expect(apiClient.put).toHaveBeenCalled());
    expect(vi.mocked(apiClient.put).mock.calls[0][1]).toMatchObject({ staff_cash_out_limit_cents: 1250 });
    expect(vi.mocked(apiClient.put).mock.calls[0][1]).not.toHaveProperty('payment_provider');
  });
});
