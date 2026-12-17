import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiClient } from '@/lib/api-client';
import { formatCurrency } from '@/lib/mappers';
import { useLocations, type CashMovementRow } from '@/lib/locations';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState, ErrorState, PageHeader, PageSkeleton, TableScroll } from '@/components/shared/PageComponents';
import { Banknote } from 'lucide-react';

const KIND_LABEL: Record<CashMovementRow['kind'], string> = {
  CASH_IN: 'Cash in',
  CASH_OUT: 'Cash out',
  DRAWER_OPEN: 'Drawer opened',
};

export function cashMovementsPath(f: { locationId: string; kind: string; from: string; to: string }): string {
  const p = new URLSearchParams();
  if (f.locationId) p.set('location_id', f.locationId);
  if (f.kind) p.set('kind', f.kind);
  if (f.from) p.set('date_from', f.from);
  if (f.to) p.set('date_to', f.to);
  p.set('limit', '200');
  return `/v1/business/pos/cash-movements?${p.toString()}`;
}

export default function CashMovementsPage() {
  const [locationId, setLocationId] = useState('');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const locs = useLocations();
  const badRange = !!from && !!to && from > to;

  const q = useQuery({
    queryKey: ['cash-movements', locationId, kind, from, to],
    queryFn: () => apiClient.get<CashMovementRow[]>(cashMovementsPath({ locationId, kind, from, to })),
    enabled: !badRange,
  });

  const sel = 'rounded border bg-background px-2 py-1.5 text-sm';
  const rows = q.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Cash movements" description="Every cash in, cash out and drawer opening at the tills, with who did it and why." />
      <p className="text-sm"><Link className="underline" to="/till">Back to Till / Cash-up</Link></p>
      <div className="flex flex-wrap items-end gap-3">
        {(locs.data?.length ?? 0) > 0 && (
          <div className="space-y-1">
            <Label htmlFor="cm-loc">Location</Label>
            <select id="cm-loc" className={sel} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">All locations</option>
              {(locs.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="cm-kind">Type</Label>
          <select id="cm-kind" className={sel} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All types</option>
            <option value="CASH_IN">Cash in</option>
            <option value="CASH_OUT">Cash out</option>
            <option value="DRAWER_OPEN">Drawer opened</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="cm-from">From</Label>
          <Input id="cm-from" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cm-to">To</Label>
          <Input id="cm-to" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      {badRange && <p role="alert" className="text-sm text-destructive">The From date must not be after the To date.</p>}

      {badRange ? null : q.isLoading ? (
        <PageSkeleton />
      ) : q.isError ? (
        <ErrorState message="Could not load cash movements." onRetry={() => q.refetch()} isRetrying={q.isFetching} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Banknote className="h-8 w-8" />} title="No cash movements" description="Nothing matches these filters." />
      ) : (
        <TableScroll>
          <table className="w-full text-sm" data-testid="cash-movements-table">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-2 pr-3">When</th><th className="pr-3">Location</th><th className="pr-3">Register</th>
                <th className="pr-3">Type</th><th className="pr-3">Staff</th><th className="pr-3">Reason</th><th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b" data-testid={`cm-row-${r.id}`}>
                  <td className="py-2 pr-3 whitespace-nowrap">{new Date(r.created_at).toLocaleString()}</td>
                  <td className="pr-3">{r.location_name ?? '-'}</td>
                  <td className="pr-3">{r.register_name ?? '-'}</td>
                  <td className="pr-3">{KIND_LABEL[r.kind] ?? r.kind}</td>
                  <td className="pr-3">{r.created_by_name ?? '-'}</td>
                  <td className="pr-3">{r.reason ?? '-'}</td>
                  <td className="text-right">{r.kind === 'DRAWER_OPEN' ? '-' : `${r.kind === 'CASH_OUT' ? '-' : '+'}${formatCurrency(r.amount_cents / 100)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {!badRange && !q.isLoading && !q.isError && rows.length >= 200 && (
        <p className="text-xs text-muted-foreground">Showing the newest 200. Narrow the dates to see older movements.</p>
      )}
    </div>
  );
}
