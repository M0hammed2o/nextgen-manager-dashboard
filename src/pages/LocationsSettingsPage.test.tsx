import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import LocationsSettingsPage, {
  buildPrepPatch, buildHoursPatch, buildPrinterPatch, printerFormFrom, validateQrUrl,
} from './LocationsSettingsPage';
import type { BusinessLocation } from '@/lib/locations';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn(), patch: vi.fn() } };
});

const L1: BusinessLocation = {
  id: 'L1', slug: 'sandton', name: 'Sandton', address_label: '1 Main Rd', is_active: true, online_enabled: true,
  online_paused: false, online_mode: 'open', hours: null, prep_minutes: 20, sort_order: 0,
  printer_profile: { protocol: 'escpos', paper_width_mm: 80, cutter: true, bridge_printer: 'CUSTOMER_RECEIPT',
    drawer: { enabled: true, pin: 2, on_ms: 50, off_ms: 500 } },
  qr_asset_url: 'https://cdn.example/qr.png', public_url: 'https://order.example/sandton',
};
const L2: BusinessLocation = { ...L1, id: 'L2', name: 'Rosebank', slug: 'rosebank', online_mode: 'paused', online_paused: true,
  prep_minutes: null, printer_profile: null, qr_asset_url: null, public_url: null };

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

  it('shows link, QR and the stored printer profile', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    renderPage();
    expect(await screen.findByTestId('loc-link-L1')).toHaveTextContent('https://order.example/sandton');
    expect(screen.getByTestId('loc-qr-L1')).toHaveAttribute('href', 'https://cdn.example/qr.png');
    expect(screen.getByLabelText('Bridge printer name')).toHaveValue('CUSTOMER_RECEIPT');
    expect(screen.getByLabelText('Pulse on (ms)')).toHaveValue('50');
  });

  it('each location shows its own mode; pausing one patches only that location', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1, L2] as never);
    vi.mocked(apiClient.patch).mockResolvedValue(L1 as never);
    renderPage();
    expect(await screen.findByTestId('mode-text-L1')).toHaveTextContent('Taking online orders');
    expect(screen.getByTestId('mode-text-L2')).toHaveTextContent('Paused');
    fireEvent.click(screen.getAllByRole('button', { name: 'Pause' })[0]);
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledTimes(1));
    expect(apiClient.patch).toHaveBeenCalledWith('/v1/business/locations/L1', { online_mode: 'paused' });
  });

  it('a paused location offers Reopen which sends online_mode open', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L2] as never);
    vi.mocked(apiClient.patch).mockResolvedValue(L2 as never);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/v1/business/locations/L2', { online_mode: 'open' }));
  });

  it('saving hours with "follow business hours" sends use_business_hours', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    vi.mocked(apiClient.patch).mockResolvedValue(L1 as never);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Save Sandton hours' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/v1/business/locations/L1', { use_business_hours: true }));
  });

  it('turning a day on does not invent times and saving is refused until they are entered', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    renderPage();
    fireEvent.click(await screen.findByLabelText('Sandton use business hours'));
    fireEvent.click(screen.getByLabelText('Sandton Mon open'));
    expect(screen.getByLabelText('Sandton Mon opens')).toHaveValue('');
    expect(screen.getByLabelText('Sandton Mon closes')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Save Sandton hours' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(apiClient.patch).not.toHaveBeenCalled();
  });

  it('saving the printer replaces the profile with the new shape', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    vi.mocked(apiClient.patch).mockResolvedValue(L1 as never);
    renderPage();
    fireEvent.change(await screen.findByLabelText('Drawer pin'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Sandton printer' }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/v1/business/locations/L1', {
      printer_profile: { protocol: 'escpos', paper_width_mm: 80, cutter: true, bridge_printer: 'CUSTOMER_RECEIPT',
        drawer: { enabled: true, pin: 5, on_ms: 50, off_ms: 500 } },
    }));
  });

  it('rejects an out-of-range prep time without calling the API', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L1] as never);
    renderPage();
    fireEvent.change(await screen.findByLabelText('Preparation time (minutes)'), { target: { value: '999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Sandton preparation time' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(apiClient.patch).not.toHaveBeenCalled();
  });

  it('shows the no-printer notice and no QR for an unconfigured location', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([L2] as never);
    renderPage();
    expect(await screen.findByText(/No printer is configured yet/)).toBeInTheDocument();
    expect(screen.getByText(/No QR image is linked/)).toBeInTheDocument();
  });
});

describe('builders', () => {
  it('prep: empty clears, range enforced', () => {
    expect(buildPrepPatch(' ')).toEqual({ body: { clear_prep_minutes: true } });
    expect(buildPrepPatch('15')).toEqual({ body: { prep_minutes: 15 } });
    for (const bad of ['0', '241', '1.5', 'abc']) expect('error' in buildPrepPatch(bad)).toBe(true);
  });

  it('hours: closed days are null, blank or inverted times are errors', () => {
    const r = buildHoursPatch(false, { mon: { open: '09:00', close: '17:00' } });
    if ('error' in r) throw new Error(r.error);
    const h = r.body.hours as Record<string, unknown>;
    expect(Object.keys(h)).toHaveLength(7);
    expect(h.tue).toBeNull();
    expect('error' in buildHoursPatch(false, { mon: { open: '', close: '' } })).toBe(true);
    expect('error' in buildHoursPatch(false, { mon: { open: '17:00', close: '09:00' } })).toBe(true);
  });

  it('printer: escpos needs a bridge name; drawer ms range; legacy keys are preserved', () => {
    const f = printerFormFrom(null);
    expect(f.protocol).toBe('browser');
    expect('error' in buildPrinterPatch({ ...f, protocol: 'escpos' }, null)).toBe(true);
    const ok = buildPrinterPatch({ ...f, protocol: 'escpos', bridgePrinter: 'KITCHEN', drawerEnabled: true, onMs: '511' }, null);
    expect('error' in ok).toBe(true);
    const keep = buildPrinterPatch({ ...f, protocol: 'escpos', bridgePrinter: 'KITCHEN' }, { printer_name: 'Old', ip_address: '10.0.0.5', connection: 'network' });
    if ('error' in keep) throw new Error(keep.error);
    expect(keep.body.printer_profile).toMatchObject({ printer_name: 'Old', ip_address: '10.0.0.5', connection: 'network', bridge_printer: 'KITCHEN' });
    expect('error' in buildPrinterPatch({ ...f, drawerEnabled: true }, null)).toBe(true);
  });

  it('qr address must be https or root-relative', () => {
    expect(validateQrUrl('')).toBeNull();
    expect(validateQrUrl('https://a/b.png')).toBeNull();
    expect(validateQrUrl('/qr/a.png')).toBeNull();
    expect(validateQrUrl('http://a/b.png')).not.toBeNull();
  });
});
