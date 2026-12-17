import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import OnlineOrderingPage, { posterHtml, statusText, type OnlineOrderingSettings } from './OnlineOrderingPage';
import { apiClient } from '@/lib/api-client';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn(), patch: vi.fn(), getBlob: vi.fn() } };
});

const base: OnlineOrderingSettings = {
  enabled: false, paused: false, slug: 'ai-cha', business_name: 'Ai-CHA',
  public_url: 'https://order.example/ai-cha', hours: null, uses_business_hours: true,
  payment_methods: ['CASH', 'CARD'], prep_minutes: 15, status: { accepting_orders: true, reason: 'OPEN' },
};

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><OnlineOrderingPage /></QueryClientProvider></MemoryRouter>);
}

function mockGet(settings: OnlineOrderingSettings) {
  vi.mocked(apiClient.get).mockImplementation(async (path: string) => {
    if (path.startsWith('/v1/business/online-ordering/settings')) return settings as never;
    if (path.startsWith('/v1/business/online-ordering/summary')) {
      return { days: 30, online_orders: 2, online_sales_cents: 10200, in_person_orders: 3, in_person_sales_cents: 9000,
        total_orders: 5, total_sales_cents: 19200, online_open_orders: 1 } as never;
    }
    if (path.startsWith('/v1/business/orders')) {
      return { data: [{ id: 'o1', order_number: 'BO-000009', status: 'NEW', payment_status: 'UNPAID', payment_method: 'CASH',
        customer_name: 'Thandi', total_cents: 5100, created_at: '2026-12-14T10:00:00Z' }] } as never;
    }
    throw new Error(`unexpected GET ${path}`);
  });
}

describe('OnlineOrderingPage', () => {
  beforeEach(() => {
    vi.mocked(apiClient.getBlob).mockResolvedValue(new Blob(['<svg></svg>'], { type: 'image/svg+xml' }));
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:qr');
    globalThis.URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.clearAllMocks());

  it('shows off by default, the link, QR, sales split and online orders', async () => {
    mockGet(base);
    renderPage();
    expect(await screen.findByTestId('oo-status')).toHaveTextContent(/off/i);
    expect(screen.getByTestId('oo-link')).toHaveTextContent('https://order.example/ai-cha');
    await waitFor(() => expect(screen.getByTestId('oo-qr')).toHaveAttribute('src', 'blob:qr'));
    await waitFor(() => expect(screen.getByTestId('oo-summary')).toHaveTextContent('R102.00'));
    expect(screen.getByTestId('oo-summary')).toHaveTextContent('R90.00');
    expect(screen.getByTestId('oo-summary')).toHaveTextContent('R192.00');
    expect(await screen.findByTestId('oo-orders')).toHaveTextContent('BO-000009');
    expect(apiClient.get).toHaveBeenCalledWith('/v1/business/orders?source=WEB&limit=25');
  });

  it('enabling sends only enabled=true', async () => {
    mockGet(base);
    vi.mocked(apiClient.patch).mockResolvedValue({ ...base, enabled: true } as never);
    renderPage();
    fireEvent.click(await screen.findByTestId('oo-enabled'));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/v1/business/online-ordering/settings', { enabled: true }));
  });

  it('pause is disabled until ordering is enabled', async () => {
    mockGet(base);
    renderPage();
    expect(await screen.findByTestId('oo-paused')).toBeDisabled();
  });

  it('save validates prep time before calling the API', async () => {
    mockGet({ ...base, enabled: true });
    renderPage();
    const prep = await screen.findByLabelText(/preparation time/i);
    fireEvent.change(prep, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(apiClient.patch).not.toHaveBeenCalled();
    fireEvent.change(prep, { target: { value: '20' } });
    vi.mocked(apiClient.patch).mockResolvedValue({ ...base, enabled: true, prep_minutes: 20 } as never);
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/v1/business/online-ordering/settings',
      { prep_minutes: 20, payment_methods: ['CASH', 'CARD'], use_business_hours: true }));
  });
});

describe('helpers', () => {
  it('status text covers each state', () => {
    expect(statusText(base)).toMatch(/off/i);
    expect(statusText({ ...base, enabled: true })).toMatch(/live/i);
    expect(statusText({ ...base, enabled: true, paused: true, status: { accepting_orders: false, reason: 'PAUSED' } })).toMatch(/paused/i);
    expect(statusText({ ...base, enabled: true, status: { accepting_orders: false, reason: 'CLOSED' } })).toMatch(/closed/i);
  });
  it('poster has the business name, Scan to Order, QR and escapes HTML', () => {
    const html = posterHtml('Ai-CHA <Ice>', '<svg id="q"></svg>', 'https://x/ai-cha');
    expect(html).toContain('Ai-CHA &lt;Ice&gt;');
    expect(html).toContain('Scan to Order');
    expect(html).toContain('<svg id="q"></svg>');
    expect(html).toContain('https://x/ai-cha');
  });
});
