import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { withLocation, setStoredLocation, useLocationFilter, type BusinessLocation } from './locations';
import { LocationFilter } from '@/components/locations/LocationFilter';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn() } };
});

const loc = (id: string, name: string): BusinessLocation => ({
  id, slug: id, name, address_label: null, is_active: true, online_enabled: true, online_paused: false,
  hours: null, prep_minutes: null, sort_order: 0, printer_profile: null, qr_asset_url: null, public_url: null,
});

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

function Probe() {
  const { locationId } = useLocationFilter();
  return <span data-testid="probe">{locationId ?? 'all'}</span>;
}

describe('withLocation', () => {
  it('leaves the path untouched without a location', () => {
    expect(withLocation('/v1/x?days=7', null)).toBe('/v1/x?days=7');
  });
  it('appends with ? or & as appropriate', () => {
    expect(withLocation('/v1/x', 'a b')).toBe('/v1/x?location_id=a%20b');
    expect(withLocation('/v1/x?days=7', 'L1')).toBe('/v1/x?days=7&location_id=L1');
  });
});

describe('LocationFilter', () => {
  beforeEach(() => setStoredLocation(null));
  afterEach(() => vi.clearAllMocks());

  it('renders nothing for a single-location tenant (empty list)', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([] as never);
    wrap(<><LocationFilter /><Probe /></>);
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/v1/business/locations'));
    expect(screen.queryByTestId('location-filter')).toBeNull();
    expect(screen.getByTestId('probe')).toHaveTextContent('all');
  });

  it('lists All locations plus each location and shares the selection', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([loc('L1', 'Sandton'), loc('L2', 'Cape Town')] as never);
    wrap(<><LocationFilter /><Probe /></>);
    const sel = (await screen.findByTestId('location-filter')) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.text)).toEqual(['All locations', 'Sandton', 'Cape Town']);
    fireEvent.change(sel, { target: { value: 'L2' } });
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('L2'));
    expect(localStorage.getItem('nextgen.manager.location_filter')).toBe('L2');
    fireEvent.change(sel, { target: { value: '' } });
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('all'));
  });

  it('ignores a stored location that no longer exists', async () => {
    setStoredLocation('gone');
    vi.mocked(apiClient.get).mockResolvedValue([loc('L1', 'Sandton')] as never);
    wrap(<><LocationFilter /><Probe /></>);
    await screen.findByTestId('location-filter');
    expect(screen.getByTestId('probe')).toHaveTextContent('all');
  });

  it('treats a non-array/failed response as no locations', async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error('boom'));
    wrap(<LocationFilter />);
    await waitFor(() => expect(apiClient.get).toHaveBeenCalled());
    expect(screen.queryByTestId('location-filter')).toBeNull();
  });
});
