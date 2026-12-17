import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '@/lib/api-client';
import CashMovementsPage, { cashMovementsPath } from './CashMovementsPage';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn() } };
});

const ROW = { id: 'M1', till_session_id: 'S1', register_name: 'Main', location_id: 'L1', location_name: 'Summer Souk',
  kind: 'CASH_OUT', amount_cents: 700, reason: 'Gas', created_by_user_id: 'U1', created_by_name: 'Ziyaad', created_at: '2026-12-17T09:30:00Z' };

function mockGet(movements: unknown | Error) {
  vi.mocked(apiClient.get).mockImplementation((async (url: string) => {
    if (url.includes('/pos/cash-movements')) {
      if (movements instanceof Error) throw movements;
      return movements;
    }
    return [{ id: 'L1', name: 'Summer Souk' }];
  }) as never);
}
function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><CashMovementsPage /></MemoryRouter></QueryClientProvider>);
}
afterEach(() => vi.clearAllMocks());

describe('CashMovementsPage', () => {
  it('shows staff, register, location, reason and signed amount', async () => {
    mockGet([ROW]);
    renderPage();
    const row = await screen.findByTestId('cm-row-M1');
    for (const t of ['Ziyaad', 'Main', 'Summer Souk', 'Gas', 'Cash out']) expect(row).toHaveTextContent(t);
    expect(row.textContent).toMatch(/-.*7/);
  });
  it('empty state', async () => {
    mockGet([]);
    renderPage();
    expect(await screen.findByText('No cash movements')).toBeInTheDocument();
  });
  it('error state with retry, not the empty state', async () => {
    mockGet(new Error('boom'));
    renderPage();
    expect(await screen.findByText(/Could not load cash movements/)).toBeInTheDocument();
    expect(screen.queryByText('No cash movements')).toBeNull();
  });
  it('filters become query params; an inverted date range is not sent', async () => {
    mockGet([ROW]);
    renderPage();
    await screen.findByTestId('cm-row-M1');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'CASH_OUT' } });
    await waitFor(() => expect(vi.mocked(apiClient.get)).toHaveBeenCalledWith(expect.stringContaining('kind=CASH_OUT')));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-10' } });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(vi.mocked(apiClient.get)).not.toHaveBeenCalledWith(expect.stringContaining('date_to=2026-12-10'));
  });
  it('path builder', () => {
    expect(cashMovementsPath({ locationId: 'L1', kind: '', from: '2026-12-01', to: '' }))
      .toBe('/v1/business/pos/cash-movements?location_id=L1&date_from=2026-12-01&limit=200');
  });
});
