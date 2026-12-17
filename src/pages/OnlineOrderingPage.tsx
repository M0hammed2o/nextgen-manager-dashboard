import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Globe, Loader2, Printer, ShoppingBag, Store, Wallet } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState, PageHeader, PageSkeleton, StatCard, TableScroll } from '@/components/shared/PageComponents';
import { useToast } from '@/hooks/use-toast';
import { Link } from 'react-router-dom';
import { OnlinePaymentCard, SupportContactCard } from '@/components/online/OnlinePaymentSettings';
import { onlinePaymentBadge, type OnlinePaymentSettingsFields } from '@/lib/onlinePayments';
import type { OnlinePayment } from '@/types/api';

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const DAY_LABEL: Record<string, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
type Day = (typeof DAYS)[number];
type Hours = Partial<Record<Day, { open: string; close: string } | null>>;

export interface OnlineOrderingSettings extends OnlinePaymentSettingsFields {
  enabled: boolean;
  paused: boolean;
  slug: string;
  business_name: string;
  public_url: string;
  hours: Hours | null;
  uses_business_hours: boolean;
  payment_methods: ('CASH' | 'CARD')[];
  prep_minutes: number;
  status: { accepting_orders: boolean; reason: 'OPEN' | 'PAUSED' | 'CLOSED' };
}

interface Summary {
  days: number;
  online_orders: number;
  online_sales_cents: number;
  in_person_orders: number;
  in_person_sales_cents: number;
  total_orders: number;
  total_sales_cents: number;
  online_open_orders: number;
}

interface WebOrder {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  payment_method: string | null;
  online_payment?: OnlinePayment | null;
  customer_name: string | null;
  total_cents: number;
  created_at: string;
}

const money = (c: number) => `R${(c / 100).toFixed(2)}`;

export function statusText(s: OnlineOrderingSettings): string {
  if (!s.enabled) return 'Off: the link shows "store not available"';
  if (s.status.reason === 'PAUSED') return 'Paused: customers can browse but not order';
  if (s.status.reason === 'CLOSED') return 'Closed now (outside trading hours)';
  return 'Live: taking orders';
}

/** Printable A5-ish poster: business name, QR, "Scan to Order", link. */
export function posterHtml(businessName: string, svg: string, url: string): string {
  const esc = (v: string) => v.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(businessName)} - Scan to Order</title>
<style>@page{size:A5;margin:12mm}body{font-family:system-ui,Segoe UI,Roboto,sans-serif;text-align:center;margin:0;color:#111}
h1{font-size:28pt;margin:8mm 0 2mm}h2{font-size:22pt;margin:4mm 0}.qr svg{width:110mm;height:110mm}
p{font-size:11pt;color:#444;word-break:break-all}.small{font-size:9pt;color:#777}</style></head>
<body><h1>${esc(businessName)}</h1><h2>Scan to Order</h2><div class="qr">${svg}</div>
<p>${esc(url)}</p><p class="small">Order on your phone, pay when you collect.</p>
<script>window.onload=function(){window.print()}</script></body></html>`;
}

export function HoursEditor({ value, onChange }: { value: Hours; onChange: (h: Hours) => void }) {
  return (
    <div className="space-y-2">
      {DAYS.map((d) => {
        const v = value[d] ?? null;
        return (
          <div key={d} className="flex flex-wrap items-center gap-2">
            <span className="w-10 text-sm font-medium">{DAY_LABEL[d]}</span>
            <Switch
              aria-label={`${DAY_LABEL[d]} open`}
              checked={!!v}
              onCheckedChange={(on) => onChange({ ...value, [d]: on ? { open: '08:00', close: '17:00' } : null })}
            />
            {v ? (
              <>
                <Input type="time" className="w-28" aria-label={`${DAY_LABEL[d]} opens`} value={v.open}
                  onChange={(e) => onChange({ ...value, [d]: { ...v, open: e.target.value } })} />
                <span className="text-sm text-muted-foreground">to</span>
                <Input type="time" className="w-28" aria-label={`${DAY_LABEL[d]} closes`} value={v.close}
                  onChange={(e) => onChange({ ...value, [d]: { ...v, close: e.target.value } })} />
              </>
            ) : (
              <span className="text-sm text-muted-foreground">Closed</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function OnlineOrderingPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [days, setDays] = useState(30);

  const settingsQ = useQuery({
    queryKey: ['online-ordering-settings'],
    queryFn: () => apiClient.get<OnlineOrderingSettings>('/v1/business/online-ordering/settings'),
  });
  const summaryQ = useQuery({
    queryKey: ['online-ordering-summary', days],
    queryFn: () => apiClient.get<Summary>(`/v1/business/online-ordering/summary?days=${days}`),
  });
  const ordersQ = useQuery({
    queryKey: ['online-orders'],
    queryFn: () => apiClient.get<{ data: WebOrder[] }>('/v1/business/orders?source=WEB&limit=25'),
    refetchInterval: 30000,
  });

  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [form, setForm] = useState<{ hours: Hours; useBusinessHours: boolean; payment: ('CASH' | 'CARD')[]; prep: string; slug: string } | null>(null);

  const s = settingsQ.data;
  useEffect(() => {
    if (!s) return;
    setForm({
      hours: s.hours ?? {},
      useBusinessHours: s.uses_business_hours,
      payment: s.payment_methods,
      prep: String(s.prep_minutes),
      slug: s.slug,
    });
  }, [s]);

  // QR preview: fetched with the manager's token (the endpoint is authenticated).
  useEffect(() => {
    if (!s) return;
    let url: string | null = null;
    apiClient.getBlob('/v1/business/online-ordering/qr.svg').then((b) => {
      url = URL.createObjectURL(b);
      setQrUrl(url);
    }).catch(() => setQrUrl(null));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [s?.public_url]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiClient.patch<OnlineOrderingSettings>('/v1/business/online-ordering/settings', body),
    onSuccess: (data) => {
      qc.setQueryData(['online-ordering-settings'], data);
      toast({ title: 'Online ordering saved' });
    },
    onError: (e: Error) => toast({ title: 'Could not save', description: e.message, variant: 'destructive' }),
  });

  const download = async (kind: 'png' | 'svg') => {
    try {
      const blob = await apiClient.getBlob(`/v1/business/online-ordering/qr.${kind}`);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${s?.slug ?? 'store'}-order-qr.${kind}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      toast({ title: 'Download failed', description: (e as Error).message, variant: 'destructive' });
    }
  };

  const printPoster = async () => {
    if (!s) return;
    const w = window.open('', '_blank');
    if (!w) {
      toast({ title: 'Allow pop-ups to print the poster', variant: 'destructive' });
      return;
    }
    const svg = await (await apiClient.getBlob('/v1/business/online-ordering/qr.svg')).text();
    w.document.write(posterHtml(s.business_name, svg, s.public_url));
    w.document.close();
  };

  const copy = async () => {
    if (!s) return;
    try {
      await navigator.clipboard.writeText(s.public_url);
      toast({ title: 'Link copied' });
    } catch {
      toast({ title: 'Copy failed: select the link and copy it manually', variant: 'destructive' });
    }
  };

  if (settingsQ.isLoading) return <PageSkeleton />;
  if (settingsQ.isError || !s || !form) {
    return <ErrorState message="Could not load online ordering settings." onRetry={() => settingsQ.refetch()} />;
  }

  const saveDetails = () => {
    const prep = Number(form.prep);
    if (!Number.isInteger(prep) || prep < 1 || prep > 240) {
      toast({ title: 'Preparation time must be 1 to 240 minutes', variant: 'destructive' });
      return;
    }
    if (form.payment.length === 0) {
      toast({ title: 'Choose at least one payment method', variant: 'destructive' });
      return;
    }
    const body: Record<string, unknown> = { prep_minutes: prep, payment_methods: form.payment };
    if (form.useBusinessHours) body.use_business_hours = true;
    else body.hours = Object.fromEntries(DAYS.map((d) => [d, form.hours[d] ?? null]));
    save.mutate(body);
  };

  const sum = summaryQ.data;

  return (
    <div className="space-y-6">
      <PageHeader title="Online Ordering" description="Customers order from their phone and pay when they collect." />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Globe className="h-5 w-5" /> Storefront</CardTitle>
          <CardDescription data-testid="oo-status">{statusText(s)}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-3">
              <Switch data-testid="oo-enabled" checked={s.enabled} disabled={save.isPending}
                onCheckedChange={(v) => save.mutate({ enabled: v })} />
              <span className="text-sm font-medium">Online ordering {s.enabled ? 'on' : 'off'}</span>
            </label>
            <label className="flex items-center gap-3">
              <Switch data-testid="oo-paused" checked={s.paused} disabled={save.isPending || !s.enabled}
                onCheckedChange={(v) => save.mutate({ paused: v })} />
              <span className="text-sm font-medium">Pause new orders</span>
            </label>
          </div>
          <div className="space-y-1">
            <Label>Your ordering link</Label>
            <div className="flex flex-wrap items-center gap-2">
              <code data-testid="oo-link" className="rounded bg-muted px-2 py-1 text-sm break-all">{s.public_url}</code>
              <Button size="sm" variant="outline" onClick={copy}><Copy className="mr-1 h-4 w-4" />Copy</Button>
              <Button size="sm" variant="outline" asChild>
                <a href={s.public_url} target="_blank" rel="noreferrer"><ExternalLink className="mr-1 h-4 w-4" />Open</a>
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-start gap-4">
            <div className="rounded-lg border bg-white p-2">
              {qrUrl ? <img data-testid="oo-qr" src={qrUrl} alt={`QR code for ${s.public_url}`} className="h-40 w-40" />
                : <div className="flex h-40 w-40 items-center justify-center text-xs text-muted-foreground">QR loading…</div>}
            </div>
            <div className="flex flex-col gap-2">
              <Button size="sm" variant="outline" onClick={() => download('png')}><Download className="mr-1 h-4 w-4" />QR (PNG)</Button>
              <Button size="sm" variant="outline" onClick={() => download('svg')}><Download className="mr-1 h-4 w-4" />QR (SVG)</Button>
              <Button size="sm" variant="outline" onClick={printPoster}><Printer className="mr-1 h-4 w-4" />Print "Scan to Order" poster</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hours, payment and preparation</CardTitle>
          <CardDescription>Card means the customer pays on your card machine at collection. Nothing is charged online.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <label className="flex items-center gap-3">
              <Switch checked={form.useBusinessHours} onCheckedChange={(v) => setForm({ ...form, useBusinessHours: v })} />
              <span className="text-sm font-medium">Use my normal business hours</span>
            </label>
            {!form.useBusinessHours && <HoursEditor value={form.hours} onChange={(h) => setForm({ ...form, hours: h })} />}
          </div>
          <div className="flex flex-wrap gap-6">
            {(['CASH', 'CARD'] as const).map((m) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.payment.includes(m)}
                  onChange={(e) => setForm({ ...form, payment: e.target.checked ? [...form.payment, m] : form.payment.filter((x) => x !== m) })} />
                {m === 'CASH' ? 'Cash at collection' : 'Card at collection'}
              </label>
            ))}
          </div>
          <div className="grid max-w-md gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="oo-prep">Preparation time (minutes)</Label>
              <Input id="oo-prep" inputMode="numeric" value={form.prep} onChange={(e) => setForm({ ...form, prep: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="oo-slug">Link name</Label>
              <Input id="oo-slug" value={form.slug} readOnly aria-describedby="oo-slug-help" />
              <p id="oo-slug-help" className="text-xs text-muted-foreground">Ask NextGen support to change it (printed QR codes use it).</p>
            </div>
          </div>
          <Button onClick={saveDetails} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
          </Button>
        </CardContent>
      </Card>

      <OnlinePaymentCard s={s} />
      <SupportContactCard s={s} />

      <p className="text-sm">
        <Link to="/online-ordering/payments" className="underline" data-testid="oo-reconciliation-link">Payment reconciliation</Link>
        {' '}(paid, pending and flagged online payments, and external refunds)
      </p>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold">Sales</h2>
          <select aria-label="Period" className="rounded border bg-background px-2 py-1 text-sm" value={days}
            onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </div>
        <p className="text-xs text-muted-foreground">
          Every order placed in the period except cancelled, voided or refunded ones. Open online orders count before
          they are paid at collection.
        </p>
        {summaryQ.isError ? <ErrorState message="Could not load sales." onRetry={() => summaryQ.refetch()} /> : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="oo-summary">
            <StatCard label="Online" icon={<Globe className="h-4 w-4" />} value={sum ? money(sum.online_sales_cents) : '…'}
              subtitle={sum ? `${sum.online_orders} orders · ${sum.online_open_orders} open now` : undefined} />
            <StatCard label="In person" icon={<Store className="h-4 w-4" />} value={sum ? money(sum.in_person_sales_cents) : '…'}
              subtitle={sum ? `${sum.in_person_orders} orders` : undefined} />
            <StatCard label="Total" icon={<Wallet className="h-4 w-4" />} value={sum ? money(sum.total_sales_cents) : '…'}
              subtitle={sum ? `${sum.total_orders} orders, excluding cancelled and marketplace` : undefined} />
          </div>
        )}
      </div>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShoppingBag className="h-5 w-5" /> Recent online orders</CardTitle></CardHeader>
        <CardContent>
          {ordersQ.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
            : ordersQ.isError ? <ErrorState message="Could not load online orders." onRetry={() => ordersQ.refetch()} />
            : (ordersQ.data?.data.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">No online orders yet.</p>
            : (
              <TableScroll>
                <table className="w-full text-sm" data-testid="oo-orders">
                  <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">Order</th><th className="pr-3">Customer</th><th className="pr-3">Status</th><th className="pr-3">Payment</th><th className="pr-3 text-right">Total</th><th>Time</th></tr></thead>
                  <tbody>
                    {ordersQ.data!.data.map((o) => (
                      <tr key={o.id} className="border-t">
                        <td className="py-2 pr-3 font-medium">{o.order_number}</td>
                        <td className="pr-3">{o.customer_name ?? '-'}</td>
                        <td className="pr-3">{o.status}</td>
                        <td className="pr-3">
                          {(() => {
                            const b = onlinePaymentBadge(o);
                            return b ? <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${b.className}`}>{b.label}</span>
                              : <>{o.payment_status}{o.payment_method ? ` · ${o.payment_method}` : ''}</>;
                          })()}
                        </td>
                        <td className="pr-3 text-right tabular-nums">{money(o.total_cents)}</td>
                        <td className="whitespace-nowrap">{new Date(o.created_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
        </CardContent>
      </Card>
    </div>
  );
}
