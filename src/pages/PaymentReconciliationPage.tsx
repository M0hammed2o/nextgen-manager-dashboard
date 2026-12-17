import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiClient } from '@/lib/api-client';
import { useLocationFilter } from '@/lib/locations';
import { formatCents } from '@/lib/mappers';
import {
  FLAG_REASON_TEXT, PROVIDER_OPTIONS, type Reconciliation,
} from '@/lib/onlinePayments';
import { AlertTriangle, CheckCircle2, Clock, Undo2, CreditCard } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, ErrorState, PageHeader, PageSkeleton, StatCard, TableScroll } from '@/components/shared/PageComponents';
import { LocationFilter } from '@/components/locations/LocationFilter';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86400000));

const STATUS_CLASS: Record<string, string> = {
  PAID: 'bg-success/10 text-[hsl(var(--success))]',
  PENDING: 'bg-warning/10 text-warning',
  FAILED: 'bg-destructive/10 text-destructive',
  CANCELLED: 'bg-muted text-muted-foreground',
  EXPIRED: 'bg-muted text-muted-foreground',
};

export default function PaymentReconciliationPage() {
  const { locationId } = useLocationFilter();
  const [from, setFrom] = useState(daysAgo(7));
  const [to, setTo] = useState(iso(new Date()));
  const [provider, setProvider] = useState('');

  const q = useQuery({
    queryKey: ['payment-reconciliation', from, to, provider, locationId],
    queryFn: () => {
      const p = new URLSearchParams({ date_from: from, date_to: to });
      if (provider) p.set('provider', provider);
      if (locationId) p.set('location_id', locationId);
      return apiClient.get<Reconciliation>(`/v1/business/online-ordering/payments/reconciliation?${p.toString()}`);
    },
    enabled: !!from && !!to && from <= to,
  });

  const d = q.data;
  const rangeBad = !!from && !!to && from > to;

  return (
    <div className="space-y-6">
      <PageHeader title="Payment reconciliation" description="Online payments received through your payment provider, and refunds made outside NextGen." />
      <p className="text-sm"><Link to="/online-ordering" className="underline">Back to Online Ordering</Link></p>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="rc-from">From</Label>
          <Input id="rc-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="rc-to">To</Label>
          <Input id="rc-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="rc-provider">Provider</Label>
          <select id="rc-provider" className="h-10 rounded-md border bg-background px-2 text-sm" value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="">All</option>
            {PROVIDER_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
        <LocationFilter />
      </div>
      {rangeBad && <p role="alert" className="text-sm text-destructive">The start date must be on or before the end date.</p>}

      {q.isLoading ? <PageSkeleton /> : q.isError ? (
        <ErrorState message="Could not load payment reconciliation." onRetry={() => q.refetch()} isRetrying={q.isFetching} />
      ) : d ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="rc-totals">
            <StatCard icon={<CheckCircle2 className="h-4 w-4" />} label="Paid" value={formatCents(d.totals.paid_cents)} subtitle={`${d.totals.paid_count} payments`} />
            <StatCard icon={<Clock className="h-4 w-4" />} label="Pending" value={formatCents(d.totals.pending_cents)} subtitle={`${d.totals.pending_count} payments`} />
            <StatCard icon={<AlertTriangle className="h-4 w-4" />} label="Flagged" value={String(d.totals.flagged_count)} subtitle="need a manual refund" />
            <StatCard icon={<Undo2 className="h-4 w-4" />} label="External refunds" value={formatCents(d.external_refunds.total_cents)} subtitle={`${d.external_refunds.count} recorded`} />
          </div>
          <p className="text-xs text-muted-foreground">
            Failed {d.totals.failed_count} · Cancelled {d.totals.cancelled_count} · Expired {d.totals.expired_count}
          </p>

          <Card data-testid="rc-flagged">
            <CardHeader>
              <CardTitle>Flagged payments</CardTitle>
              <CardDescription>
                Money arrived that should not stay with you. Refund it by hand in the provider's dashboard, then record it as an external refund on the order.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {d.flagged.length === 0 ? <p className="text-sm text-muted-foreground">No flagged payments in this period.</p> : (
                <TableScroll>
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">Order</th><th className="pr-3">Reference</th><th className="pr-3">Why</th><th className="pr-3 text-right">Amount</th><th>When</th></tr></thead>
                    <tbody>
                      {d.flagged.map((f) => (
                        <tr key={f.payment_id} className="border-t">
                          <td className="py-2 pr-3 font-medium">{f.order_number}</td>
                          <td className="pr-3 font-mono text-xs">{f.reference}</td>
                          <td className="pr-3">{FLAG_REASON_TEXT[f.reason] ?? f.reason}</td>
                          <td className="pr-3 text-right tabular-nums">{formatCents(f.amount_cents)}</td>
                          <td className="whitespace-nowrap">{new Date(f.created_at).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
            <CardContent>
              {d.payments.length === 0 ? (
                <EmptyState icon={<CreditCard className="h-8 w-8" />} title="No online payments" description="Nothing was paid, or started, online in this period." />
              ) : (
                <TableScroll>
                  <table className="w-full text-sm" data-testid="rc-payments">
                    <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">Order</th><th className="pr-3">Provider</th><th className="pr-3">Status</th><th className="pr-3 text-right">Amount</th><th className="pr-3">Matches order</th><th>Created</th></tr></thead>
                    <tbody>
                      {d.payments.map((p) => (
                        <tr key={p.id} className="border-t">
                          <td className="py-2 pr-3 font-medium">{p.order_number}</td>
                          <td className="pr-3">{p.provider}</td>
                          <td className="pr-3">
                            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_CLASS[p.status] ?? 'bg-muted text-muted-foreground'}`}>{p.status}</span>
                            {p.flag_reason && <span className="ml-1 text-xs text-destructive">flagged</span>}
                          </td>
                          <td className="pr-3 text-right tabular-nums">{formatCents(p.amount_cents)}</td>
                          <td className="pr-3">{p.matches_order_total ? 'Yes' : 'No'}</td>
                          <td className="whitespace-nowrap">{new Date(p.created_at).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </CardContent>
          </Card>

          <Card data-testid="rc-external">
            <CardHeader>
              <CardTitle>External refunds</CardTitle>
              <CardDescription>
                Refunds made outside NextGen and recorded for the books.
                {Object.keys(d.external_refunds.by_method).length > 0 && ' By method: '}
                {Object.entries(d.external_refunds.by_method).map(([m, c]) => `${m} ${formatCents(c)}`).join(' · ')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {d.external_refunds.items.length === 0 ? <p className="text-sm text-muted-foreground">No external refunds in this period.</p> : (
                <TableScroll>
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3">Order</th><th className="pr-3">Method</th><th className="pr-3">Reference</th><th className="pr-3">Reason</th><th className="pr-3 text-right">Amount</th><th>When</th></tr></thead>
                    <tbody>
                      {d.external_refunds.items.map((r) => (
                        <tr key={r.id} className="border-t">
                          <td className="py-2 pr-3 font-medium">{r.order_number}</td>
                          <td className="pr-3">{r.method}</td>
                          <td className="pr-3">{r.external_reference ?? '-'}</td>
                          <td className="pr-3">{r.reason ?? '-'}</td>
                          <td className="pr-3 text-right tabular-nums">{formatCents(r.amount_cents)}</td>
                          <td className="whitespace-nowrap">{new Date(r.created_at).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
