import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '@/lib/api-client';
import type { Order, TillSessionHistoryEntry } from '@/types/api';
import { centsToRandsInput, formatCents, parseRandsToCents } from '@/lib/mappers';
import { newIdempotencyKey, refundErrorMessage, type ExternalRefundMethod } from '@/lib/onlinePayments';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

const METHODS: { value: ExternalRefundMethod; label: string }[] = [
  { value: 'EFT', label: 'EFT' },
  { value: 'CARD', label: 'Card (provider dashboard or card machine)' },
  { value: 'CASH', label: 'Cash from a register' },
  { value: 'OTHER', label: 'Other' },
];

/**
 * Record a refund made OUTSIDE NextGen (provider dashboard, EFT, cash back).
 * Accounting only: POST /v1/business/orders/{id}/external-refund never calls a
 * payment provider, so it works whether or not provider refunds are enabled.
 * Not offered for POS sales (those use the till-native refund).
 */
export default function ExternalRefundPanel({ order, role, onDone }: { order: Order; role: string; onDone: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [method, setMethod] = useState<ExternalRefundMethod>('EFT');
  const [tillId, setTillId] = useState('');
  // One key per opened dialog: a retry after a dropped response replays the
  // same refund rather than recording it twice.
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  const isManager = role === 'OWNER' || role === 'MANAGER';
  const refundable = order.payment_status === 'PAID' || order.payment_status === 'PARTIALLY_REFUNDED';
  const remaining = order.total_cents - (order.refund_amount_cents ?? 0);

  const tills = useQuery({
    queryKey: ['till-sessions', null, 'open-for-refund'],
    queryFn: () => apiClient.get<TillSessionHistoryEntry[]>('/v1/business/pos/till/sessions'),
    enabled: open && method === 'CASH',
  });
  const openTills = (tills.data ?? []).filter(
    (t) => t.status === 'OPEN' && (!order.location_id || !t.location_id || t.location_id === order.location_id)
  );

  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiClient.post(`/v1/business/orders/${order.id}/external-refund`, body),
  });

  if (!isManager || order.source === 'POS' || !refundable) return null;

  function start() {
    setAmount(centsToRandsInput(Math.max(0, remaining)));
    setReason('');
    setReference('');
    setMethod('EFT');
    setTillId('');
    setKey(newIdempotencyKey('ext'));
    setError(null);
    setOpen(true);
  }

  async function submit() {
    const cents = parseRandsToCents(amount);
    if (cents === null || cents <= 0) return setError('Enter a valid refund amount in rands (e.g. 150.00).');
    if (cents > remaining) return setError(`Refund amount cannot exceed ${formatCents(remaining)}.`);
    if (reason.trim().length < 3) return setError('Give a reason (at least 3 characters).');
    if (!reference.trim()) return setError('Enter the external reference (for example the provider dashboard reference).');
    if (method === 'CASH' && !tillId) return setError('A cash refund must come out of an open register. Choose one.');
    setError(null);
    try {
      await mutation.mutateAsync({
        amount_cents: cents,
        reason: reason.trim(),
        external_reference: reference.trim(),
        method,
        idempotency_key: key,
        ...(method === 'CASH' ? { till_session_id: tillId } : {}),
      });
      toast({ title: 'External refund recorded', description: `${formatCents(cents)} via ${method}. Nothing was sent to the payment provider.` });
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['payment-reconciliation'] });
      onDone();
    } catch (err) {
      const e = err instanceof ApiError ? err : null;
      setError(refundErrorMessage(e?.code, err instanceof Error ? err.message : 'Could not record that refund. Try again.'));
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card p-3" data-testid="external-refund-panel">
      <p className="text-sm font-semibold text-foreground">Record external refund</p>
      <p className="mt-1 text-xs text-muted-foreground">
        For money already returned outside NextGen. This is for the books only; nothing is sent to the payment provider.
      </p>
      <Button type="button" variant="outline" size="sm" className="mt-2" onClick={start}>Record external refund</Button>

      {open && (
        <AlertDialog open onOpenChange={(o) => !o && !mutation.isPending && setOpen(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Record external refund</AlertDialogTitle>
              <AlertDialogDescription>Up to {formatCents(remaining)} can still be recorded for order #{order.order_number}.</AlertDialogDescription>
            </AlertDialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ext-amount">Amount (R)</Label>
                <Input id="ext-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ext-method">Method</Label>
                <select id="ext-method" className="h-10 w-full rounded-md border bg-background px-2 text-sm" value={method}
                  onChange={(e) => setMethod(e.target.value as ExternalRefundMethod)}>
                  {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              {method === 'CASH' && (
                <div className="space-y-1.5">
                  <Label htmlFor="ext-till">Open register</Label>
                  {tills.isLoading ? <p className="text-xs text-muted-foreground">Loading registers...</p>
                    : tills.isError ? <p className="text-xs text-destructive">Could not load registers. Close this window and try again.</p>
                    : openTills.length === 0 ? <p className="text-xs text-muted-foreground" data-testid="ext-no-till">No register is open{order.location_id ? ' at this order\'s location' : ''}. A cash refund cannot be recorded until one is open.</p>
                    : (
                      <select id="ext-till" className="h-10 w-full rounded-md border bg-background px-2 text-sm" value={tillId} onChange={(e) => setTillId(e.target.value)}>
                        <option value="">Choose a register</option>
                        {openTills.map((t) => (
                          <option key={t.id} value={t.id}>{t.register_name ?? 'Register'}{t.location_name ? ` at ${t.location_name}` : ''}{t.opened_by_name ? ` (opened by ${t.opened_by_name})` : ''}</option>
                        ))}
                      </select>
                    )}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="ext-reason">Reason (required)</Label>
                <Textarea id="ext-reason" value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ext-ref">External reference (required)</Label>
                <Input id="ext-ref" value={reference} maxLength={128} onChange={(e) => setReference(e.target.value)} placeholder="e.g. the provider dashboard refund reference" />
              </div>
              {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={mutation.isPending}>Cancel</AlertDialogCancel>
              <AlertDialogAction disabled={mutation.isPending} onClick={(e) => { e.preventDefault(); submit(); }}>
                {mutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Record refund
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
