import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { formatCents } from '@/lib/mappers';
import type { LocationSalesRow } from '@/lib/locations';
import { ErrorState } from '@/components/shared/PageComponents';

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Inclusive date range covering the last `days` days (1 = today only). */
export function dateRangeForDays(days: number, now: Date = new Date()): { start: string; end: string } {
  const start = new Date(now);
  start.setDate(start.getDate() - (days - 1));
  return { start: iso(start), end: iso(now) };
}

/** Online vs in-person sales per location. Only rendered when locations exist. */
export function LocationSalesTable({ days }: { days: number }) {
  const { start, end } = dateRangeForDays(days);
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['analytics-locations', start, end],
    queryFn: () =>
      apiClient.get<LocationSalesRow[]>(`/v1/business/analytics/locations?start_date=${start}&end_date=${end}`),
  });

  return (
    <div className="bg-card border border-border rounded-xl p-6" data-testid="location-sales">
      <h3 className="font-semibold text-foreground mb-1">Sales by location</h3>
      <p className="mb-4 text-xs text-muted-foreground">Online versus in-person, per location. Orders not tied to a location are listed as unassigned.</p>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : isError ? (
        <ErrorState message="Could not load sales by location." onRetry={() => refetch()} isRetrying={isFetching} />
      ) : !data || data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sales in this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-muted-foreground">
                <th className="py-2 pr-3">Location</th>
                <th className="pr-3 text-right">Online orders</th>
                <th className="pr-3 text-right">Online</th>
                <th className="pr-3 text-right">In-person orders</th>
                <th className="pr-3 text-right">In person</th>
                <th className="pr-3 text-right">Total orders</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.location_id ?? 'unassigned'} className="border-t" data-testid="location-sales-row">
                  <td className="py-2 pr-3 font-medium">{r.location_id ? r.location_name : `${r.location_name || 'Default'} (unassigned)`}</td>
                  <td className="pr-3 text-right tabular-nums">{r.online_orders}</td>
                  <td className="pr-3 text-right tabular-nums">{formatCents(r.online_revenue_cents)}</td>
                  <td className="pr-3 text-right tabular-nums">{r.in_person_orders}</td>
                  <td className="pr-3 text-right tabular-nums">{formatCents(r.in_person_revenue_cents)}</td>
                  <td className="pr-3 text-right tabular-nums">{r.total_orders}</td>
                  <td className="text-right tabular-nums font-medium">{formatCents(r.total_revenue_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
