import { useQuery } from '@tanstack/react-query';
import { Banknote, CreditCard, Users, Wallet } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { formatCurrency } from '@/lib/mappers';

/** GET /v1/business/analytics/today — today so far, in the business's own timezone. */
export interface TodayFigures {
  customers: number;
  net_cents: number;
  cash_cents: number;
  card_cents: number;
  other_cents: number;
}
export interface TodayVenue extends TodayFigures {
  location_id: string | null;
  name: string;
}
export interface TodaySummary extends TodayFigures {
  date: string;
  timezone: string;
  venues: TodayVenue[];
}

const rand = (cents: number) => formatCurrency((cents ?? 0) / 100);

function Figures({ f }: { f: TodayFigures }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Stat icon={<Users className="w-4 h-4" />} label="Customers" value={String(f.customers)} />
      <Stat icon={<Wallet className="w-4 h-4" />} label="Total sales" value={rand(f.net_cents)} strong />
      <Stat icon={<Banknote className="w-4 h-4" />} label="Cash" value={rand(f.cash_cents)} />
      <Stat icon={<CreditCard className="w-4 h-4" />} label="Card" value={rand(f.card_cents)} />
    </div>
  );
}

function Stat({ icon, label, value, strong }: { icon: React.ReactNode; label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon}{label}</div>
      <div className={`mt-1 ${strong ? 'text-xl font-bold text-primary' : 'text-lg font-semibold text-foreground'}`}>{value}</div>
    </div>
  );
}

/**
 * Today at a glance: customers, total sales, cash and card — for the whole
 * business and under each venue. Renders nothing while loading or if the
 * backend does not offer the endpoint yet (older deploy), so the rest of the
 * dashboard is never blocked by it.
 */
export function TodaySalesCard() {
  const { data } = useQuery({
    queryKey: ['analytics-today'],
    queryFn: () => apiClient.get<TodaySummary>('/v1/business/analytics/today'),
    refetchInterval: 30000,
    retry: false,
  });
  if (!data) return null;
  const showVenues = data.venues.length > 1 || data.venues.some((v) => v.location_id === null);
  return (
    <div className="bg-card border border-border rounded-xl p-4 sm:p-6 space-y-4" data-testid="today-sales-card">
      <div className="flex items-baseline justify-between">
        <h3 className="font-semibold text-foreground">Today</h3>
        <span className="text-xs text-muted-foreground">{data.date}</span>
      </div>
      <Figures f={data} />
      {data.other_cents > 0 && <p className="text-xs text-muted-foreground">Other payment methods: {rand(data.other_cents)}</p>}
      {showVenues &&
        data.venues.map((v) => (
          <div key={v.location_id ?? 'none'} className="space-y-2 border-t border-border pt-3" data-testid="today-venue">
            <h4 className="text-sm font-semibold text-foreground">{v.name}</h4>
            <Figures f={v} />
          </div>
        ))}
    </div>
  );
}
