import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import OnlineOrderingPage, { type OnlineOrderingSettings } from './OnlineOrderingPage';
import PaymentReconciliationPage from './PaymentReconciliationPage';
import ExternalRefundPanel from '@/components/orders/ExternalRefundPanel';
import OrderReversalPanel from '@/components/orders/OrderReversalPanel';
import { apiClient, ApiError } from '@/lib/api-client';
import { onlinePaymentBadge, isProviderPaymentOrder, validateSupport, validateExpiry, supportPatch } from '@/lib/onlinePayments';
import type { Order } from '@/types/api';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return { ...actual, apiClient: { ...actual.apiClient, get: vi.fn(), post: vi.fn(), patch: vi.fn(), getBlob: vi.fn() } };
});
vi.mock('@/components/locations/LocationFilter', () => ({ LocationFilter: () => null }));

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui: React.ReactElement) => render(<MemoryRouter><QueryClientProvider client={qc()}>{ui}<Toaster /></QueryClientProvider></MemoryRouter>);

const settings: OnlineOrderingSettings = {
  enabled: true, paused: false, slug: 'ai-cha', business_name: 'Ai-CHA', public_url: 'https://o/ai-cha', hours: null,
  uses_business_hours: true, payment_methods: ['CASH'], prep_minutes: 15, status: { accepting_orders: true, reason: 'OPEN' },
  online_payment_enabled: false, online_payment_provider: null, online_payment_expiry_minutes: 15,
  online_payment_credentials_verified: false, online_payment_available: false, provider_refunds_enabled: false,
  support_phone: null, support_whatsapp: null, support_email: null,
};

function order(over: Partial<Order> = {}): Order {
  return {
    id: 'o1', order_number: 'BO-000012', status: 'NEW', payment_status: 'PAID', payment_method: null, payment_reference: null,
    payment_link_url: null, payment_required: false, paid_at: null, order_mode: 'PICKUP', source: 'WEB', subtotal_cents: 4100,
    delivery_fee_cents: 0, total_cents: 4100, currency: 'ZAR', refund_amount_cents: null, refund_reference: null, refunded_at: null,
    customer_name: 'T', phone_number: null, delivery_address: null, estimated_ready_at: null, confirmed_at: null, accepted_at: null,
    ready_at: null, completed_at: null, cancelled_reason: null, items: [], created_at: '2026-12-14T10:00:00Z', updated_at: '2026-12-14T10:00:00Z',
    ...over,
  };
}
const op = (o: Record<string, unknown> = {}) => ({ provider: 'YOCO', status: 'PAID', reference: 'NG-1', provider_reference: 'P', amount_cents: 4100, flag_reason: null, expires_at: null, paid_at: null, ...o });

function mockSettingsGet(s: OnlineOrderingSettings) {
  vi.mocked(apiClient.get).mockImplementation(async (path: string) => {
    if (path.startsWith('/v1/business/online-ordering/settings')) return s as never;
    if (path.startsWith('/v1/business/online-ordering/summary')) return { days: 30, online_orders: 0, online_sales_cents: 0, in_person_orders: 0, in_person_sales_cents: 0, total_orders: 0, total_sales_cents: 0, online_open_orders: 0 } as never;
    if (path.startsWith('/v1/business/orders')) return { data: [] } as never;
    throw new Error(`unexpected GET ${path}`);
  });
}

beforeEach(() => {
  vi.mocked(apiClient.getBlob).mockResolvedValue(new Blob(['<svg></svg>']));
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:qr');
  globalThis.URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.clearAllMocks());

describe('online payment helpers', () => {
  it('badges: paid, flagged, unknown never paid, none for plain orders', () => {
    expect(onlinePaymentBadge(order({ online_payment: op() }))?.label).toBe('Paid online');
    expect(onlinePaymentBadge(order({ online_payment: op({ flag_reason: 'DUPLICATE_PAYMENT' }) }))?.needsManager).toBe(true);
    expect(onlinePaymentBadge(order({ online_payment: op({ status: 'ODD' }) }))?.label).toMatch(/flagged/);
    expect(onlinePaymentBadge(order())).toBeNull();
  });
  it('provider-paid and PENDING_PAYMENT orders are never hand-markable', () => {
    expect(isProviderPaymentOrder(order({ online_payment: op({ status: 'PENDING' }) }))).toBe(true);
    expect(isProviderPaymentOrder(order({ status: 'PENDING_PAYMENT' }))).toBe(true);
    expect(isProviderPaymentOrder(order())).toBe(false);
  });
  it('validates support contacts and expiry; empty clears to null', () => {
    expect(validateSupport('abc', '', '')).toMatch(/phone/i);
    expect(validateSupport('+27 21 555 0100', '', 'a@b.co')).toBeNull();
    expect(validateSupport('', '', 'nope')).toMatch(/email/i);
    expect(supportPatch(' ', '', ' a@b.co ')).toEqual({ support_phone: null, support_whatsapp: null, support_email: 'a@b.co' });
    expect(validateExpiry('4')).toHaveProperty('error');
    expect(validateExpiry('121')).toHaveProperty('error');
    expect(validateExpiry('15')).toEqual({ value: 15 });
  });
});

describe('Online payment settings UI', () => {
  it('shows credentials-not-verified read-only text and sends only writable fields', async () => {
    mockSettingsGet(settings);
    vi.mocked(apiClient.patch).mockResolvedValue(settings as never);
    wrap(<OnlineOrderingPage />);
    expect(await screen.findByTestId('op-verified')).toHaveTextContent('Credentials verified: no — Pay Online stays unavailable');
    expect(screen.getByTestId('op-refunds')).toHaveTextContent(/off/);
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'YOCO' } });
    fireEvent.change(screen.getByLabelText(/payment expires/i), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: /save payment settings/i }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalled());
    const body = vi.mocked(apiClient.patch).mock.calls[0][1] as Record<string, unknown>;
    expect(body).toEqual({ online_payment_provider: 'YOCO', online_payment_expiry_minutes: 30 });
    expect(body).not.toHaveProperty('online_payment_credentials_verified');
    expect(body).not.toHaveProperty('provider_refunds_enabled');
  });

  it('rejects an out-of-range expiry without calling the backend', async () => {
    mockSettingsGet(settings);
    wrap(<OnlineOrderingPage />);
    await screen.findByTestId('op-card');
    fireEvent.change(screen.getByLabelText(/payment expires/i), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /save payment settings/i }));
    expect(apiClient.patch).not.toHaveBeenCalled();
  });

  it('shows the real backend reason when enabling is refused', async () => {
    mockSettingsGet(settings);
    vi.mocked(apiClient.patch).mockRejectedValue(new ApiError('x', 422, 'PAYMENT_CREDENTIALS_NOT_VERIFIED'));
    wrap(<OnlineOrderingPage />);
    await screen.findByTestId('op-card');
    fireEvent.click(screen.getByTestId('op-enabled'));
    expect(await screen.findByText(/credentials have not been verified/i)).toBeInTheDocument();
  });

  it('support contact: help text, clears empty fields to null, blocks a bad email', async () => {
    mockSettingsGet({ ...settings, support_phone: '+27215550100' });
    vi.mocked(apiClient.patch).mockResolvedValue(settings as never);
    wrap(<OnlineOrderingPage />);
    const card = await screen.findByTestId('support-card');
    expect(card).toHaveTextContent(/only enter details you have confirmed are right to show to the public/i);
    fireEvent.change(screen.getByLabelText('Support email', { selector: '#support-email' }), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: /save support contact/i }));
    expect(apiClient.patch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Support email', { selector: '#support-email' }), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Support phone', { selector: '#support-phone' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /save support contact/i }));
    await waitFor(() => expect(apiClient.patch).toHaveBeenCalled());
    expect(vi.mocked(apiClient.patch).mock.calls[0][1]).toEqual({ support_phone: null, support_whatsapp: null, support_email: null });
  });
});

describe('PaymentReconciliationPage', () => {
  const data = {
    payments: [{ id: 'p1', order_id: 'o1', order_number: 'BO-000012', reference: 'NG-1', provider: 'YOCO', provider_reference: null, status: 'PAID', amount_cents: 4100, currency: 'ZAR', order_status: 'NEW', order_payment_status: 'PAID', matches_order_total: true, flag_reason: null, location_id: null, created_at: '2026-12-14T10:00:00Z', paid_at: null, expires_at: null }],
    totals: { paid_count: 1, paid_cents: 4100, pending_count: 0, pending_cents: 0, failed_count: 0, cancelled_count: 0, expired_count: 0, flagged_count: 1 },
    flagged: [{ payment_id: 'p2', order_number: 'BO-000013', reference: 'NG-2', reason: 'DUPLICATE_PAYMENT', outcome: 'FLAGGED_DUPLICATE_PAYMENT', amount_cents: 4100, created_at: '2026-12-14T11:00:00Z' }],
    external_refunds: { count: 1, total_cents: 700, by_method: { EFT: 700 }, items: [{ id: 'r1', order_id: 'o1', order_number: 'BO-000012', amount_cents: 700, method: 'EFT', external_reference: 'DASH-8', reason: 'item unavailable', location_id: null, created_at: '2026-12-14T12:00:00Z' }] },
  };

  const route = (rc: () => unknown) =>
    vi.mocked(apiClient.get).mockImplementation(async (path: string) => {
      if (path.includes('/payments/reconciliation')) return rc() as never;
      if (path.startsWith('/v1/business/locations')) return [] as never;
      throw new Error(`unexpected GET ${path}`);
    });
  const reconCalls = () => vi.mocked(apiClient.get).mock.calls.map((c) => c[0] as string).filter((p) => p.includes('/payments/reconciliation'));

  it('shows totals, flagged rows with guidance, payments and external refunds', async () => {
    route(() => data);
    wrap(<PaymentReconciliationPage />);
    expect(await screen.findByTestId('rc-totals')).toHaveTextContent(/41,00/);
    expect(screen.getByTestId('rc-flagged')).toHaveTextContent(/paid twice/i);
    expect(screen.getByTestId('rc-payments')).toHaveTextContent('BO-000012');
    expect(screen.getByTestId('rc-external')).toHaveTextContent('DASH-8');
    expect(reconCalls()[0]).toMatch(/^\/v1\/business\/online-ordering\/payments\/reconciliation\?date_from=\d{4}-\d{2}-\d{2}&date_to=\d{4}-\d{2}-\d{2}/);
  });

  it('shows an error with retry, and an empty state', async () => {
    let fail = true;
    route(() => {
      if (fail) throw new Error('boom');
      return { ...data, payments: [], flagged: [], totals: { ...data.totals, flagged_count: 0 }, external_refunds: { count: 0, total_cents: 0, by_method: {}, items: [] } };
    });
    wrap(<PaymentReconciliationPage />);
    expect(await screen.findByText(/could not load payment reconciliation/i)).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no online payments/i)).toBeInTheDocument();
  });
});

describe('ExternalRefundPanel (manager)', () => {
  it('is hidden for staff, POS sales and unpaid orders', () => {
    wrap(<ExternalRefundPanel order={order()} role="STAFF" onDone={vi.fn()} />);
    wrap(<ExternalRefundPanel order={order({ source: 'POS' })} role="OWNER" onDone={vi.fn()} />);
    wrap(<ExternalRefundPanel order={order({ payment_status: 'UNPAID' })} role="OWNER" onDone={vi.fn()} />);
    expect(screen.queryByTestId('external-refund-panel')).toBeNull();
  });

  async function fill(method?: string) {
    fireEvent.click(screen.getByRole('button', { name: 'Record external refund' }));
    fireEvent.change(await screen.findByLabelText(/amount/i), { target: { value: '7.00' } });
    if (method) fireEvent.change(screen.getByLabelText('Method'), { target: { value: method } });
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'item unavailable' } });
    fireEvent.change(screen.getByLabelText(/external reference/i), { target: { value: 'DASH-1' } });
  }

  it('posts to external-refund with an idempotency key, never to the provider refund endpoint', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({} as never);
    wrap(<ExternalRefundPanel order={order()} role="MANAGER" onDone={vi.fn()} />);
    await fill();
    fireEvent.click(screen.getByRole('button', { name: 'Record refund' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalledTimes(1));
    const [url, body] = vi.mocked(apiClient.post).mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe('/v1/business/orders/o1/external-refund');
    expect(body).toMatchObject({ amount_cents: 700, method: 'EFT', reason: 'item unavailable', external_reference: 'DASH-1' });
    expect(String(body.idempotency_key).length).toBeGreaterThanOrEqual(8);
    expect(body).not.toHaveProperty('till_session_id');
  });

  it('cash needs an open register and sends till_session_id', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({} as never);
    vi.mocked(apiClient.get).mockResolvedValue([{ id: 'till-1', status: 'OPEN', register_name: 'Front', location_id: null, location_name: null, opened_by_name: 'Sam' }] as never);
    wrap(<ExternalRefundPanel order={order()} role="OWNER" onDone={vi.fn()} />);
    await fill('CASH');
    fireEvent.click(screen.getByRole('button', { name: 'Record refund' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/open register/i);
    expect(apiClient.post).not.toHaveBeenCalled();
    fireEvent.change(await screen.findByLabelText('Open register'), { target: { value: 'till-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record refund' }));
    await waitFor(() => expect(apiClient.post).toHaveBeenCalled());
    expect((vi.mocked(apiClient.post).mock.calls[0][1] as Record<string, unknown>).till_session_id).toBe('till-1');
  });

  it('says plainly when no register is open', async () => {
    vi.mocked(apiClient.get).mockResolvedValue([] as never);
    wrap(<ExternalRefundPanel order={order()} role="OWNER" onDone={vi.fn()} />);
    await fill('CASH');
    expect(await screen.findByTestId('ext-no-till')).toBeInTheDocument();
  });
});

describe('Provider refund gating', () => {
  it('hides the provider Refund button when provider refunds are disabled, and points at external refunds', () => {
    wrap(<OrderReversalPanel order={order({ online_payment: op() })} role="OWNER" onDone={vi.fn()} providerRefundsEnabled={false} />);
    expect(screen.queryByRole('button', { name: /^refund$/i })).toBeNull();
    expect(screen.getByTestId('provider-refunds-disabled')).toHaveTextContent(/external refund/i);
  });

  it('offers it when enabled and sends a reason plus an idempotency key', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ success: true, status: 'COMPLETED', order: order() } as never);
    wrap(<OrderReversalPanel order={order({ online_payment: op() })} role="OWNER" onDone={vi.fn()} providerRefundsEnabled />);
    fireEvent.click(screen.getByRole('button', { name: /^refund$/i }));
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'Customer unhappy' } });
    fireEvent.click(screen.getAllByRole('button', { name: /^refund$/i }).pop()!);
    await waitFor(() => expect(apiClient.post).toHaveBeenCalled());
    const [url, body] = vi.mocked(apiClient.post).mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe('/v1/business/orders/o1/refund');
    expect(body.reason).toBe('Customer unhappy');
    expect(String(body.idempotency_key).length).toBeGreaterThanOrEqual(8);
  });

  it('turns a 403 PROVIDER_REFUNDS_DISABLED into plain guidance', async () => {
    vi.mocked(apiClient.post).mockRejectedValue(new ApiError('Forbidden', 403, 'PROVIDER_REFUNDS_DISABLED'));
    wrap(<OrderReversalPanel order={order({ online_payment: op() })} role="OWNER" onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^refund$/i }));
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'Customer unhappy' } });
    fireEvent.click(screen.getAllByRole('button', { name: /^refund$/i }).pop()!);
    expect(await screen.findByText(/switched off for this business/i)).toBeInTheDocument();
  });
});
