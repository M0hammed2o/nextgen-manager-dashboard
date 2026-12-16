import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { LocationSalesTable, dateRangeForDays } from './LocationSalesTable';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn() } };
});

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><LocationSalesTable days={7} /></QueryClientProvider>);
}

describe('dateRangeForDays', () => {
  it('is inclusive of today', () => {
    expect(dateRangeForDays(1, new Date(2026, 11, 16))).toEqual({ start: '2026-12-16', end: '2026-12-16' });
    expect(dateRangeForDays(7, new Date(2026, 11, 16))).toEqual({ start: '2026-12-10', end: '2026-12-16' });
  });
});

describe('LocationSalesTable', () => {
  afterEach(() => vi.clearAllMocks());

  it('renders online vs in-person per location, including unassigned', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([
      { location_id: 'L1', location_name: 'Sandton', online_orders: 2, online_revenue_cents: 10200, in_person_orders: 3, in_person_revenue_cents: 9000, total_orders: 5, total_revenue_cents: 19200 },
      { location_id: null, location_name: 'Default', online_orders: 0, online_revenue_cents: 0, in_person_orders: 1, in_person_revenue_cents: 500, total_orders: 1, total_revenue_cents: 500 },
    ] as never);
    wrap();
    const rows = await screen.findAllByTestId('location-sales-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Sandton');
    expect(rows[0]).toHaveTextContent('102,00');
    expect(rows[0]).toHaveTextContent('90,00');
    expect(rows[0]).toHaveTextContent('192,00');
    expect(rows[1]).toHaveTextContent('unassigned');
    const url = vi.mocked(apiClient.get).mock.calls[0][0] as string;
    expect(url).toMatch(/^\/v1\/business\/analytics\/locations\?start_date=\d{4}-\d{2}-\d{2}&end_date=\d{4}-\d{2}-\d{2}$/);
  });

  it('shows an empty state and an error state', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce([] as never);
    const { unmount } = wrap();
    expect(await screen.findByText('No sales in this period.')).toBeInTheDocument();
    unmount();
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error('x'));
    wrap();
    expect(await screen.findByText(/Could not load sales by location/)).toBeInTheDocument();
  });
});
