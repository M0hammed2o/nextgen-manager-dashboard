import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import LocationsSettingsPage, { buildLocationPatch } from './LocationsSettingsPage';
import type { BusinessLocation } from '@/lib/locations';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn(), patch: vi.fn() } };
});

const L1: BusinessLocation = {
  id: 'L1', slug: 'sandton', name: 'Sandton', address_label: '1 Main Rd', is_active: true, online_enabled: false,
  online_paused: false, hours: null, prep_minutes: 20, sort_order: 0,
  printer_profile: { printer_name: 'Epson', connection: 'network', ip_address: '10.0.0.5', paper_width_mm: 80, auto_print_kitchen: true },
  qr_asset_url: 'https://cdn.example/qr.png', public_url: 'https://order.example/sandton',
};

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><LocationsSettingsPage /></QueryClientProvider>);
}

afterEach(() => vi.clearAllMocks());

describe('LocationsSettingsPage', () => {
  it('says there is nothing to configure when there are no locations', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([] as never);
    renderPage();
    expect(await screen.findByTestId('no-locations')).toBeInTheDocument();
  });

  it('shows the error state when loading fails', async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error('x'));
    renderPage();
    expect(await screen.findByText(/Could not load locations/)).toBeInTheDocument();
  });

  it('shows link, QR link and stored printer fields', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    renderPage();
    expect(await screen.findByTestId('loc-link-L1')).toHaveTextContent('https://order.example/sandton');
    expect(screen.getByTestId('loc-qr-L1')).toHaveAttribute('href', 'https://cdn.example/qr.png');
    expect(screen.getByLabelText('Printer name')).toHaveValue('Epson');
    expect(screen.getByLabelText('IP address')).toHaveValue('10.0.0.5');
  });

  it('toggling online ordering PATCHes only online_enabled', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    vi.mocked(apiClient.patch).mockResolvedValue(L1 as never);
    renderPage();
    fireEvent.click(await screen.findByLabelText('Sandton online ordering'));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/v1/business/locations/L1', { online_enabled: true }));
  });

  it('Save sends hours (null = business hours), prep and the printer profile', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    vi.mocked(apiClient.patch).mockResolvedValue(L1 as never);
    renderPage();
    fireEvent.change(await screen.findByLabelText('Preparation time (minutes)'), { target: { value: '35' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/v1/business/locations/L1', {
      prep_minutes: 35, hours: null,
      printer_profile: { printer_name: 'Epson', connection: 'network', ip_address: '10.0.0.5', paper_width_mm: 80, auto_print_kitchen: true },
    }));
  });

  it('rejects an out-of-range prep time without calling the API', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    renderPage();
    fireEvent.change(await screen.findByLabelText('Preparation time (minutes)'), { target: { value: '999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(apiClient.patch).not.toHaveBeenCalled();
  });
});

describe('buildLocationPatch', () => {
  const printer = { printer_name: '', connection: '' as const, ip_address: '', paper_width_mm: '' as const, auto_print_kitchen: false };
  it('empty prep clears it; no connection omits ip', () => {
    const r = buildLocationPatch({ useBusinessHours: true, hours: {}, prep: ' ', printer });
    expect(r).toEqual({ body: { prep_minutes: null, hours: null, printer_profile: { auto_print_kitchen: false } } });
  });
  it('custom hours include all seven days', () => {
    const r = buildLocationPatch({ useBusinessHours: false, hours: { mon: { open: '08:00', close: '17:00' } }, prep: '10', printer });
    if ('error' in r) throw new Error(r.error);
    expect(Object.keys(r.body.hours as object)).toHaveLength(7);
    expect((r.body.hours as Record<string, unknown>).tue).toBeNull();
  });
});
