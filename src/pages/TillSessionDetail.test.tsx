import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { SessionDetail } from './TillPage';
import type { TillSessionHistoryEntry } from '@/types/api';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn() } };
});

const row: TillSessionHistoryEntry = {
  id: 'S1', status: 'CLOSED', opening_float_cents: 10000, expected_cash_cents: 25000, counted_cash_cents: 24500,
  variance_cents: -500, opened_at: '2026-12-15T08:00:00Z', closed_at: '2026-12-15T18:00:00Z',
  opened_by_name: 'Ann', closed_by_name: 'Bo', location_id: 'L1', location_name: 'Sandton', register_name: 'Till 1', notes: null,
  closing_summary: { cash_sales_cents: 20000, card_sales_cents: 30000, other_sales_cents: 0, cash_refunds_cents: 1000,
    cash_in_cents: 2000, cash_out_cents: 6000, drawer_opens: 3, order_count: 12, custom_line_count: 2 },
};

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><SessionDetail row={row} /></QueryClientProvider>);
}

afterEach(() => vi.clearAllMocks());

describe('Till SessionDetail', () => {
  it('shows reconciliation with short amount and the cash movements', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([
      { id: 'm1', kind: 'CASH_OUT', amount_cents: 6000, reason: 'Supplier', created_by_name: 'Ann', created_at: '2026-12-15T10:00:00Z' },
      { id: 'm2', kind: 'DRAWER_OPEN', amount_cents: 0, reason: null, created_by_name: 'Bo', created_at: '2026-12-15T11:00:00Z' },
    ] as never);
    wrap();
    const t = await screen.findByTestId('till-movements');
    expect(t).toHaveTextContent('Cash out');
    expect(t).toHaveTextContent('Supplier');
    expect(t).toHaveTextContent('Drawer opened');
    expect(screen.getByTestId('till-session-detail')).toHaveTextContent('Short');
    expect(screen.getByTestId('till-session-detail')).toHaveTextContent('12 (2 custom lines)');
    expect(apiClient.get).toHaveBeenCalledWith('/v1/business/pos/till/S1/cash-movements');
  });

  it('shows empty and error states for movements', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce([] as never);
    const { unmount } = wrap();
    expect(await screen.findByText('No cash movements in this session.')).toBeInTheDocument();
    unmount();
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error('x'));
    wrap();
    expect(await screen.findByText(/Could not load cash movements/)).toBeInTheDocument();
  });
});
