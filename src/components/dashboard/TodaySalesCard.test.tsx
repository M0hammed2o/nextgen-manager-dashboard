import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TodaySalesCard, type TodaySummary } from './TodaySalesCard';
import { apiClient } from '@/lib/api-client';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn() } };
});

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TodaySalesCard />
    </QueryClientProvider>
  );
}

const today: TodaySummary = {
  date: '2026-12-25', timezone: 'Africa/Johannesburg',
  customers: 3, net_cents: 9900, cash_cents: 6300, card_cents: 3600, other_cents: 0,
  venues: [
    { location_id: 'd', name: 'Dubai Souk', customers: 2, net_cents: 8400, cash_cents: 4800, card_cents: 3600, other_cents: 0 },
    { location_id: 's', name: 'Summer Souk', customers: 1, net_cents: 1500, cash_cents: 1500, card_cents: 0, other_cents: 0 },
  ],
};
// Intl output uses a non-breaking space between R and the amount.
const r = (s: string) => new RegExp(s.replace('R', 'R\\s?').replace('.', '[.,]'));

describe('TodaySalesCard', () => {
  afterEach(() => vi.clearAllMocks());

  it('shows customers, total, cash and card for today, then the same under each venue', async () => {
    vi.mocked(apiClient.get).mockResolvedValue(today as never);
    renderCard();
    const card = await screen.findByTestId('today-sales-card');
    expect(apiClient.get).toHaveBeenCalledWith('/v1/business/analytics/today');
    expect(within(card).getAllByText('Customers')[0].nextSibling?.textContent).toBe('3');
    expect(card.textContent).toMatch(r('R99.00'));
    expect(card.textContent).toMatch(r('R63.00'));
    const venues = screen.getAllByTestId('today-venue');
    expect(venues.map((v) => within(v).getByRole('heading').textContent)).toEqual(['Dubai Souk', 'Summer Souk']);
    expect(within(venues[0]).getByText('Customers').nextSibling?.textContent).toBe('2');
    expect(venues[0].textContent).toMatch(r('R84.00'));
    expect(venues[0].textContent).toMatch(r('R48.00'));
    expect(venues[0].textContent).toMatch(r('R36.00'));
    expect(within(venues[1]).getByText('Customers').nextSibling?.textContent).toBe('1');
    expect(venues[1].textContent).toMatch(r('R15.00'));
  });

  it('a single-venue business sees only the totals, no repeated venue block', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ ...today, venues: [today.venues[0]] } as never);
    renderCard();
    await screen.findByTestId('today-sales-card');
    expect(screen.queryAllByTestId('today-venue')).toHaveLength(0);
  });

  it('renders nothing when the backend does not offer the endpoint yet', async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error('Not Found'));
    const { container } = renderCard();
    await waitFor(() => expect(apiClient.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
