import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { createOrderStream } from '@/lib/sse';
import type { Order, PaymentStatus, CreateOrderRequest, PaginatedResponse } from '@/types/api';
import { formatCents, formatDate, formatDateTime } from '@/lib/mappers';
import { providerLabel } from '@/lib/providerRefund';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader, PageSkeleton, EmptyState, ErrorState, InlineErrorBanner } from '@/components/shared/PageComponents';
import { StatusBadge } from '@/components/shared/StatusBadge';
import OrderReversalPanel from '@/components/orders/OrderReversalPanel';
import ExternalRefundPanel from '@/components/orders/ExternalRefundPanel';
import ResendReceiptButton from '@/components/orders/ResendReceiptButton';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select';
import { ShoppingCart, Plus, Eye, Loader2, Trash2, Bell } from 'lucide-react';
import { useState, useCallback, useEffect, useRef } from 'react';
import { useToast } from '@/hooks/use-toast';
import { useLocationFilter } from '@/lib/locations';
import { isProviderPaymentOrder, onlinePaymentBadge } from '@/lib/onlinePayments';

/** Payment pill: the online-provider badge when there is one, else the legacy status pill. */
function PaymentPill({ order }: { order: Order }) {
  const b = onlinePaymentBadge(order);
  if (b) return <span data-testid="online-payment-badge" className={`text-xs font-medium px-2 py-0.5 rounded-full ${b.className}`}>{b.label}</span>;
  return (
    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${paymentColors[order.payment_status ?? 'PENDING']}`}>
      {paymentLabels[order.payment_status ?? 'PENDING']}
    </span>
  );
}
import { LocationFilter } from '@/components/locations/LocationFilter';

// ── Status colour maps ───────────────────────────────────────────────────────

export const statusColors: Record<string, string> = {
  PENDING_PAYMENT: 'bg-warning/10 text-warning',
  NEW: 'bg-warning/10 text-warning',
  ACCEPTED: 'bg-primary/10 text-primary',
  IN_PROGRESS: 'bg-accent text-accent-foreground',
  READY: 'bg-success/10 text-[hsl(var(--success))]',
  COLLECTED: 'bg-muted text-muted-foreground',
  DELIVERED: 'bg-muted text-muted-foreground',
  CANCELLED: 'bg-destructive/10 text-destructive',
};

const paymentColors: Record<PaymentStatus, string> = {
  UNPAID: 'bg-destructive/10 text-destructive border border-destructive/30',
  PENDING: 'bg-warning/10 text-warning border border-warning/30',
  PAID: 'bg-success/10 text-[hsl(var(--success))] border border-success/30',
  FAILED: 'bg-destructive/10 text-destructive border border-destructive/30',
  CANCELLED: 'bg-muted text-muted-foreground border border-border',
  EXPIRED: 'bg-muted text-muted-foreground border border-border',
  REFUNDED: 'bg-muted text-muted-foreground border border-border',
  PARTIALLY_REFUNDED: 'bg-warning/10 text-warning border border-warning/30',
  VOIDED: 'bg-destructive/10 text-destructive border border-destructive/30',
  CASH_ON_COLLECTION: 'bg-muted text-muted-foreground border border-border',
};

const paymentLabels: Record<PaymentStatus, string> = {
  UNPAID: 'Payment Required',
  PENDING: 'Awaiting Payment',
  PAID: 'Paid',
  FAILED: 'Payment Failed',
  CANCELLED: 'Payment Cancelled',
  EXPIRED: 'Payment Expired',
  REFUNDED: 'Refunded',
  PARTIALLY_REFUNDED: 'Partially Refunded',
  VOIDED: 'Voided',
  CASH_ON_COLLECTION: 'Cash',
};

// ── Order source (POS / WhatsApp / delivery marketplace) ────────────────────
// Values match the backend's `OrderSource` enum (shared/enums.py) exactly —
// POS/WHATSAPP/MANUAL/ADMIN are in-store channels, UBER_EATS/MR_D/
// OTHER_EXTERNAL are marketplace channels imported via the existing CSV
// reconciliation flow (see ExternalOrdersPage.tsx, which this page does not
// duplicate or replace).
const SOURCE_VALUES = ['POS', 'WHATSAPP', 'UBER_EATS', 'MR_D', 'MANUAL', 'ADMIN', 'OTHER_EXTERNAL'] as const;

const sourceLabels: Record<string, string> = {
  POS: 'POS',
  WHATSAPP: 'WhatsApp',
  MANUAL: 'Manual',
  ADMIN: 'Admin',
  UBER_EATS: 'Uber Eats',
  MR_D: 'Mr D',
  OTHER_EXTERNAL: 'Other External',
};

const sourceBadgeClassName: Record<string, string> = {
  POS: 'bg-muted text-muted-foreground border-border',
  WHATSAPP: 'bg-success/10 text-[hsl(var(--success))] border-success/30',
  MANUAL: 'bg-muted text-muted-foreground border-border',
  ADMIN: 'bg-muted text-muted-foreground border-border',
  UBER_EATS: 'bg-primary/10 text-primary border-primary/30',
  MR_D: 'bg-warning/10 text-warning border-warning/30',
  OTHER_EXTERNAL: 'bg-muted text-muted-foreground border-border',
};

export function OrderSourceBadge({ source }: { source: string }) {
  return (
    <StatusBadge
      variant="outline"
      label={sourceLabels[source] ?? source}
      className={sourceBadgeClassName[source] ?? 'bg-muted text-muted-foreground border-border'}
    />
  );
}

/**
 * One row of an order-history list — reused by CustomersPage.tsx's customer
 * detail view so a customer's past orders render with exactly the same
 * status/payment colours, source badge and currency/date formatting as this
 * page's own order list, instead of a second, independently-maintained
 * summary row shape.
 */
export function OrderHistoryRow({ order }: { order: Order }) {
  return (
    <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-muted/30">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">#{order.order_number}</p>
        <div className="flex items-center gap-1.5 mt-0.5 text-xs text-muted-foreground">
          <span>{formatDateTime(order.created_at)}</span>
          <OrderSourceBadge source={order.source} />
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${statusColors[order.status] ?? 'bg-muted text-muted-foreground'}`}>
          {order.status}
        </span>
        <PaymentPill order={order} />
        <span className="text-sm font-medium text-foreground">{formatCents(order.total_cents)}</span>
      </div>
    </div>
  );
}

// ── Audio alert (plays a short beep for new orders) ──────────────────────────

function playNewOrderSound() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.4, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.5);
  } catch {
    // AudioContext not available (e.g. in tests)
  }
}

// ── Main page ────────────────────────────────────────────────────────────────

export default function OrdersPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('live');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newOrderCount, setNewOrderCount] = useState(0);
  const { locationId } = useLocationFilter();
  const isManagerRole = user?.role === 'OWNER' || user?.role === 'MANAGER';
  // Tenant flag deciding whether provider refunds may be offered at all.
  const refundSettingsQ = useQuery({
    queryKey: ['online-ordering-settings'],
    queryFn: () => apiClient.get<{ provider_refunds_enabled?: boolean }>('/v1/business/online-ordering/settings'),
    enabled: isManagerRole,
    staleTime: 60000,
    retry: 0,
  });
  const refundFlag = refundSettingsQ.data?.provider_refunds_enabled;

  // ── Data fetching (5 s poll as fallback) ──────────────────────────────────
  const { data: ordersRes, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['orders', statusFilter, locationId],
    queryFn: () => {
      const params = new URLSearchParams();
      if (statusFilter === 'live') params.set('live', 'true');
      else if (statusFilter !== 'all') params.set('status', statusFilter);
      if (locationId) params.set('location_id', locationId);
      const qs = params.toString();
      return apiClient.get<PaginatedResponse<Order>>(`/v1/business/orders${qs ? `?${qs}` : ''}`);
    },
    refetchInterval: 5000,
  });

  const allOrders = ordersRes?.data ?? [];
  // Source filtering is client-side over the currently loaded page: the
  // business-plane GET /v1/business/orders endpoint (backend/app/api/v1/
  // routes_orders.py::list_orders) supports `status`/`live`/`cursor` query
  // params but no `source` param, so there is no server-side filter to call.
  // This still correctly badges/filters every order actually on screen.
  const orders = sourceFilter === 'all' ? allOrders : allOrders.filter(o => o.source === sourceFilter);

  // ── SSE subscription for real-time push (falls back to the 5 s poll above
  // if the stream can't connect — see src/lib/sse.ts and KNOWN_BUGS.md
  // BUG-0002/BUG-0027) ────────────────────────────────────────────────────
  useEffect(() => {
    const handle = createOrderStream((data: any) => {
      if (data?.type === 'order_created' || data?.type === 'new_order') {
        playNewOrderSound();
        setNewOrderCount(n => n + 1);
        toast({
          title: `🛎 New Order #${data.order_number}`,
          description: data.items_summary ?? '',
        });
      }
      // Invalidate to pick up the new/updated order
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    });

    return () => handle.close();
  }, []);

  // ── Mutations ─────────────────────────────────────────────────────────────
  const updateStatusMutation = useMutation({
    mutationFn: ({ orderId, status, reason }: { orderId: string; status: string; reason?: string }) =>
      apiClient.post(`/v1/business/orders/${orderId}/status`, { status, reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast({ title: 'Order status updated' });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const updatePaymentMutation = useMutation({
    mutationFn: ({ orderId, payment_status }: { orderId: string; payment_status: PaymentStatus }) =>
      apiClient.patch(`/v1/business/orders/${orderId}/payment`, { payment_status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast({ title: 'Payment status updated' });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  if (isLoading) return <PageSkeleton />;

  if (isError && orders.length === 0) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : undefined}
        onRetry={() => refetch()}
        isRetrying={isFetching}
      />
    );
  }

  return (
    <div className="space-y-6">
      {isError && orders.length > 0 && (
        <InlineErrorBanner
          message={error instanceof Error ? error.message : undefined}
          onRetry={() => refetch()}
        />
      )}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <PageHeader
          title={
            <span className="flex items-center gap-2">
              Orders
              {newOrderCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-destructive-foreground animate-pulse">
                  <Bell className="w-3 h-3" /> {newOrderCount} new
                </span>
              )}
            </span>
          }
          description={<>{orders.length} orders</>}
        />
        <div className="flex items-center gap-2">
          {newOrderCount > 0 && (
            <Button variant="outline" size="sm" onClick={() => setNewOrderCount(0)}>
              Clear alerts
            </Button>
          )}
          <LocationFilter />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Filter status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="live">Live Orders</SelectItem>
              <SelectItem value="all">All Orders</SelectItem>
              <SelectItem value="PENDING_PAYMENT">Awaiting payment</SelectItem>
              <SelectItem value="NEW">New</SelectItem>
              <SelectItem value="ACCEPTED">Accepted</SelectItem>
              <SelectItem value="IN_PROGRESS">In Progress</SelectItem>
              <SelectItem value="READY">Ready</SelectItem>
              <SelectItem value="COLLECTED">Collected</SelectItem>
              <SelectItem value="DELIVERED">Delivered</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Filter source" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Sources</SelectItem>
              {SOURCE_VALUES.map(s => (
                <SelectItem key={s} value={s}>{sourceLabels[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Dialog open={showCreate} onOpenChange={setShowCreate}>
            <DialogTrigger asChild>
              <Button className="gap-1.5"><Plus className="w-4 h-4" /> New Order</Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
              <DialogHeader><DialogTitle>Create Manual Order</DialogTitle></DialogHeader>
              <CreateOrderForm onClose={() => setShowCreate(false)} />
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {orders.length === 0 ? (
        allOrders.length > 0 ? (
          <EmptyState
            icon={<ShoppingCart className="w-12 h-12" />}
            title="No orders match this source"
            description={`No ${sourceLabels[sourceFilter] ?? sourceFilter} orders in the current view. Try a different source or clear the filter.`}
            action={<Button variant="outline" size="sm" onClick={() => setSourceFilter('all')}>Clear source filter</Button>}
          />
        ) : (
          <EmptyState
            icon={<ShoppingCart className="w-12 h-12" />}
            title="No orders found"
            description="Orders will appear here when customers place them"
          />
        )
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="text-left p-4 font-medium text-muted-foreground">Order</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Source</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Customer</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Status</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Payment</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Total</th>
                  <th className="text-left p-4 font-medium text-muted-foreground">Date</th>
                  <th className="text-right p-4 font-medium text-muted-foreground">Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    className={`border-b border-border/50 hover:bg-muted/20 transition-colors ${order.status === 'NEW' ? 'bg-warning/5' : ''}`}
                  >
                    <td className="p-4 font-medium text-foreground">#{order.order_number}</td>
                    <td className="p-4"><OrderSourceBadge source={order.source} /></td>
                    <td className="p-4 text-foreground">{order.customer_name ?? 'Walk-in'}{order.location_name && <span className="block text-xs text-muted-foreground">{order.location_name}</span>}</td>
                    <td className="p-4">
                      <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${statusColors[order.status] ?? 'bg-muted text-muted-foreground'}`}>
                        {order.status}
                      </span>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-1.5">
                        <PaymentPill order={order} />
                        {(order.payment_status === 'PENDING' && !isProviderPaymentOrder(order)) && (
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs text-success hover:text-success"
                              onClick={() => updatePaymentMutation.mutate({ orderId: order.id, payment_status: 'PAID' })}
                            >
                              Mark Paid
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs"
                              onClick={() => updatePaymentMutation.mutate({ orderId: order.id, payment_status: 'CASH_ON_COLLECTION' })}
                            >
                              Cash
                            </Button>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="p-4 text-foreground font-medium">{formatCents(order.total_cents)}</td>
                    <td className="p-4 text-muted-foreground">{formatDateTime(order.created_at)}</td>
                    <td className="p-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => setSelectedOrder(order)}>
                          <Eye className="w-4 h-4" />
                        </Button>
                        {!['COLLECTED', 'DELIVERED', 'CANCELLED', 'PENDING_PAYMENT'].includes(order.status) && (
                          <Select
                            onValueChange={(val) => updateStatusMutation.mutate({ orderId: order.id, status: val })}
                          >
                            <SelectTrigger className="w-28 h-8 text-xs">
                              <SelectValue placeholder="Update" />
                            </SelectTrigger>
                            <SelectContent>
                              {order.status === 'NEW' && <SelectItem value="ACCEPTED">Accept</SelectItem>}
                              {order.status === 'ACCEPTED' && <SelectItem value="IN_PROGRESS">Preparing</SelectItem>}
                              {order.status === 'IN_PROGRESS' && <SelectItem value="READY">Ready</SelectItem>}
                              {order.status === 'READY' && <SelectItem value="COLLECTED">Collected</SelectItem>}
                              {order.status === 'READY' && <SelectItem value="DELIVERED">Delivered</SelectItem>}
                              <SelectItem value="CANCELLED">Cancel</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Order Detail Dialog */}
      <Dialog open={!!selectedOrder} onOpenChange={() => setSelectedOrder(null)}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Order #{selectedOrder?.order_number}</DialogTitle>
          </DialogHeader>
          {selectedOrder && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-muted-foreground">Customer:</span> <span className="text-foreground font-medium">{selectedOrder.customer_name ?? 'Walk-in'}</span></div>
                <div><span className="text-muted-foreground">Phone:</span> <span className="text-foreground">{selectedOrder.phone_number ?? '—'}</span></div>
                <div><span className="text-muted-foreground">Mode:</span> <span className="text-foreground">{selectedOrder.order_mode}</span></div>
                <div><span className="text-muted-foreground">Source:</span> <OrderSourceBadge source={selectedOrder.source} /></div>
                <div>
                  <span className="text-muted-foreground">Status:</span>{' '}
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${statusColors[selectedOrder.status] ?? ''}`}>{selectedOrder.status}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Payment:</span>{' '}
                  <PaymentPill order={selectedOrder} />
                </div>
              </div>
              {selectedOrder.payment_method === 'SPLIT' && (selectedOrder.payment_allocations?.length ?? 0) > 0 && (
                <div className="p-3 rounded-lg bg-muted/50 text-sm space-y-1.5">
                  <h4 className="font-medium text-foreground mb-1">Payment Breakdown</h4>
                  {selectedOrder.payment_allocations!.map((a, i) => (
                    <div key={i} className="space-y-0.5">
                      <div className="flex justify-between">
                        <span className="text-foreground">
                          {a.payment_method === 'PAY_BY_LINK'
                            ? `Pay by Link${a.provider ? ` (${a.provider})` : ''}`
                            : a.payment_method === 'CASH' ? 'Cash'
                            : a.payment_method === 'CARD' ? 'Card' : 'Other'}
                        </span>
                        <span className="text-foreground font-medium">{formatCents(a.amount_cents)}</span>
                      </div>
                      {a.payment_method === 'CASH' && a.cash_tendered_cents != null && (
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>Cash received / change</span>
                          <span>{formatCents(a.cash_tendered_cents)} / {formatCents(a.change_due_cents ?? 0)}</span>
                        </div>
                      )}
                      {a.payment_method === 'PAY_BY_LINK' && a.provider_refund_status === 'PENDING_MANUAL' && (
                        <p className="text-xs font-medium text-amber-600">
                          Refund still required via {providerLabel(a.provider)} — NextGen has not returned this money.
                        </p>
                      )}
                      {a.payment_method === 'PAY_BY_LINK' && a.provider_refund_status === 'CONFIRMED' && (
                        <p className="text-xs text-muted-foreground">
                          Refund confirmed via {providerLabel(a.provider)}
                          {a.provider_refund_confirmed_at ? ` on ${formatDate(a.provider_refund_confirmed_at)}` : ''}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {selectedOrder.location_name && (
                <div className="p-3 rounded-lg bg-muted/50 text-sm">
                  <span className="text-xs text-muted-foreground">Location:</span>{' '}
                  <span className="text-foreground">{selectedOrder.location_name}</span>
                </div>
              )}
              {selectedOrder.delivery_address && (
                <div className="p-3 rounded-lg bg-muted/50 text-sm">
                  <span className="text-xs text-muted-foreground">Delivery Address:</span>{' '}
                  <span className="text-foreground">{selectedOrder.delivery_address}</span>
                </div>
              )}
              <div>
                <h4 className="font-medium text-foreground mb-2">Items</h4>
                <div className="space-y-2">
                  {(selectedOrder.items ?? []).map((item, i) => (
                    <div key={item.id || i} className="flex justify-between items-start text-sm p-2 rounded bg-muted/30">
                      <div>
                        <span className="text-foreground">{item.quantity}× {item.name_snapshot}</span>
                        {item.is_custom && (
                          <span data-testid="custom-line-badge" className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-800">Custom</span>
                        )}
                        {item.is_custom && item.custom_description && (
                          <p className="text-xs text-muted-foreground mt-0.5">{item.custom_description}</p>
                        )}
                        {item.add_ons_snapshot?.map((ao) => (
                          <p key={ao.name} className="text-xs text-muted-foreground mt-0.5">
                            ✦ {ao.name} +{formatCents(ao.price_cents * (ao.quantity ?? 1))}
                          </p>
                        ))}
                        {item.selected_options_snapshot?.filter(o => o.price_delta_cents !== 0).map((o) => (
                          <p key={o.option_name} className="text-xs text-muted-foreground mt-0.5">
                            ✦ {o.option_name} {o.price_delta_cents > 0 ? "+" : ""}{formatCents(o.price_delta_cents)}
                          </p>
                        ))}
                        {item.special_instructions && (
                          <p className="text-xs text-muted-foreground italic mt-0.5">{item.special_instructions}</p>
                        )}
                      </div>
                      <span className="text-foreground font-medium">{formatCents(item.line_total_cents)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="border-t border-border pt-3 space-y-1 text-sm">
                <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>{formatCents(selectedOrder.subtotal_cents)}</span></div>
                {(selectedOrder.delivery_fee_cents ?? 0) > 0 && (
                  <div className="flex justify-between text-muted-foreground"><span>Delivery</span><span>{formatCents(selectedOrder.delivery_fee_cents)}</span></div>
                )}
                <div className="flex justify-between font-semibold text-foreground text-base"><span>Total</span><span>{formatCents(selectedOrder.total_cents)}</span></div>
              </div>
              {selectedOrder.payment_status === 'PENDING' && !isProviderPaymentOrder(selectedOrder) && (
                <div className="flex gap-2 pt-2">
                  <Button
                    className="flex-1"
                    onClick={() => {
                      updatePaymentMutation.mutate({ orderId: selectedOrder.id, payment_status: 'PAID' });
                      setSelectedOrder(null);
                    }}
                  >
                    Mark as Paid
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => {
                      updatePaymentMutation.mutate({ orderId: selectedOrder.id, payment_status: 'CASH_ON_COLLECTION' });
                      setSelectedOrder(null);
                    }}
                  >
                    Cash on Collection
                  </Button>
                </div>
              )}

              <ResendReceiptButton order={selectedOrder} role={user?.role ?? ''} />

              <OrderReversalPanel
                order={selectedOrder}
                role={user?.role ?? ''}
                providerRefundsEnabled={refundFlag}
                onDone={() => {
                  // Same pattern as the Mark as Paid / Cash on Collection
                  // actions above: close the drawer rather than try to patch
                  // its stale copy of `selectedOrder` in place. A void also
                  // moves the order out of the "Live Orders" filter (status
                  // becomes CANCELLED), so the freshly invalidated list may
                  // not even still contain this order under the current
                  // filter — closing avoids showing a drawer whose contents
                  // no longer match any row on screen.
                  queryClient.invalidateQueries({ queryKey: ['orders'] });
                  setSelectedOrder(null);
                }}
                onOrderUpdated={(updated) => {
                  // A reversal that still needs a Pay-by-Link refund done at
                  // the provider (or the confirmation of one) keeps the drawer
                  // open on the server's fresh copy, so the manager sees what
                  // is left to do instead of a closed drawer.
                  queryClient.invalidateQueries({ queryKey: ['orders'] });
                  setSelectedOrder(updated);
                }}
              />

              <ExternalRefundPanel
                order={selectedOrder}
                role={user?.role ?? ''}
                onDone={() => {
                  queryClient.invalidateQueries({ queryKey: ['orders'] });
                  setSelectedOrder(null);
                }}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Create Order Form ────────────────────────────────────────────────────────

interface LineItem { name: string; qty: number; priceRand: string; }

function CreateOrderForm({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderMode, setOrderMode] = useState('PICKUP');
  const [items, setItems] = useState<LineItem[]>([{ name: '', qty: 1, priceRand: '' }]);

  const addItem = useCallback(() => setItems(prev => [...prev, { name: '', qty: 1, priceRand: '' }]), []);
  const removeItem = useCallback((idx: number) => setItems(prev => prev.filter((_, i) => i !== idx)), []);
  const updateItem = useCallback((idx: number, field: keyof LineItem, value: string | number) => {
    setItems(prev => prev.map((item, i) => i === idx ? { ...item, [field]: value } : item));
  }, []);

  const createMutation = useMutation({
    mutationFn: (data: CreateOrderRequest) => apiClient.post('/v1/business/orders', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast({ title: 'Order created' });
      onClose();
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter(i => i.name.trim());
    if (validItems.length === 0) {
      toast({ title: 'At least one item is required', variant: 'destructive' });
      return;
    }
    createMutation.mutate({
      customer_name: customerName || undefined,
      customer_phone: customerPhone || undefined,
      order_mode: orderMode,
      source: 'MANUAL',
      items: validItems.map(i => ({ name: i.name, qty: i.qty, price_cents: Math.round(parseFloat(i.priceRand || '0') * 100) })),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Customer Name</Label>
          <Input value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Optional" />
        </div>
        <div className="space-y-1.5">
          <Label>Phone</Label>
          <Input value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder="Optional" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Order Mode</Label>
        <Select value={orderMode} onValueChange={setOrderMode}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="PICKUP">Pickup</SelectItem>
            <SelectItem value="DELIVERY">Delivery</SelectItem>
            <SelectItem value="DINE_IN">Dine In</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>Items</Label>
        {items.map((item, idx) => (
          <div key={idx} className="flex gap-2 items-end">
            <div className="flex-1 space-y-1">
              <Input placeholder="Item name" value={item.name} onChange={e => updateItem(idx, 'name', e.target.value)} />
            </div>
            <div className="w-16 space-y-1">
              <Input type="number" min={1} value={item.qty} onChange={e => updateItem(idx, 'qty', parseInt(e.target.value) || 1)} />
            </div>
            <div className="w-28 space-y-1">
              <Input type="number" step="0.01" min={0} placeholder="Price (R)" value={item.priceRand} onChange={e => updateItem(idx, 'priceRand', e.target.value)} />
            </div>
            {items.length > 1 && (
              <Button type="button" variant="ghost" size="icon" className="h-9 w-9" onClick={() => removeItem(idx)}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={addItem} className="gap-1">
          <Plus className="w-3.5 h-3.5" /> Add Item
        </Button>
      </div>
      <div className="flex gap-2 justify-end pt-2">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={createMutation.isPending}>
          {createMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create Order'}
        </Button>
      </div>
    </form>
  );
}
