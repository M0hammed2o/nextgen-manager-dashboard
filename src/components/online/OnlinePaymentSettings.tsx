import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Loader2, Phone } from 'lucide-react';
import { apiClient, ApiError } from '@/lib/api-client';
import {
  PROVIDER_OPTIONS, SUPPORT_HELP, supportPatch, validateExpiry, validateSupport,
  type OnlinePaymentProvider, type OnlinePaymentSettingsFields,
} from '@/lib/onlinePayments';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';

const SAVE_ERRORS: Record<string, string> = {
  PAYMENT_CREDENTIALS_NOT_VERIFIED: 'Online payment cannot be switched on yet: the payment provider credentials have not been verified by NextGen.',
  PAYMENT_PROVIDER_REQUIRED: 'Choose a payment provider before switching online payment on.',
  PAYMENT_PROVIDER_NOT_ALLOWED: 'That provider is not allowed in this environment.',
};

function useSaveSettings(okTitle: string) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => apiClient.patch<OnlinePaymentSettingsFields>('/v1/business/online-ordering/settings', body),
    onSuccess: (data) => {
      qc.setQueryData(['online-ordering-settings'], (old: unknown) => (old ? { ...(old as object), ...data } : old));
      qc.invalidateQueries({ queryKey: ['online-ordering-settings'] });
      toast({ title: okTitle });
    },
    onError: (e: Error) => {
      const code = e instanceof ApiError ? e.code : undefined;
      toast({ title: 'Could not save', description: (code && SAVE_ERRORS[code]) || e.message, variant: 'destructive' });
    },
  });
}

/** Business-level online payment settings. Credentials and provider refunds are read-only here by design. */
export function OnlinePaymentCard({ s }: { s: OnlinePaymentSettingsFields }) {
  const save = useSaveSettings('Online payment settings saved');
  const { toast } = useToast();
  const [provider, setProvider] = useState<string>(s.online_payment_provider ?? '');
  const [expiry, setExpiry] = useState(String(s.online_payment_expiry_minutes ?? 15));
  useEffect(() => {
    setProvider(s.online_payment_provider ?? '');
    setExpiry(String(s.online_payment_expiry_minutes ?? 15));
  }, [s.online_payment_provider, s.online_payment_expiry_minutes]);

  const verified = !!s.online_payment_credentials_verified;
  const saveDetails = () => {
    const e = validateExpiry(expiry);
    if ('error' in e) return toast({ title: e.error, variant: 'destructive' });
    save.mutate({ online_payment_provider: provider || null, online_payment_expiry_minutes: e.value });
  };

  return (
    <Card data-testid="op-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5" /> Pay Online</CardTitle>
        <CardDescription>
          Let customers pay for online orders by card on the payment provider's page. Off by default.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p data-testid="op-verified" className="text-sm">
          {verified
            ? 'Credentials verified: yes'
            : 'Credentials verified: no — Pay Online stays unavailable'}
        </p>
        <p className="text-xs text-muted-foreground">
          Credential verification is done by NextGen. You cannot change it from here.
        </p>
        <label className="flex items-center gap-3">
          <Switch data-testid="op-enabled" checked={!!s.online_payment_enabled} disabled={save.isPending}
            onCheckedChange={(v) => save.mutate({ online_payment_enabled: v })} />
          <span className="text-sm font-medium">Pay Online {s.online_payment_enabled ? 'on' : 'off'}</span>
        </label>
        <p data-testid="op-available" className="text-xs text-muted-foreground">
          {s.online_payment_available
            ? 'Customers can pay online right now.'
            : 'Customers are not being offered Pay Online right now.'}
        </p>
        <div className="grid max-w-md gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="op-provider">Provider</Label>
            <select id="op-provider" className="h-10 w-full rounded-md border bg-background px-2 text-sm"
              value={provider} onChange={(e) => setProvider(e.target.value as OnlinePaymentProvider | '')}>
              <option value="">Not chosen</option>
              {PROVIDER_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="op-expiry">Payment expires after (minutes)</Label>
            <Input id="op-expiry" inputMode="numeric" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
            <p className="text-xs text-muted-foreground">5 to 120.</p>
          </div>
        </div>
        <Button onClick={saveDetails} disabled={save.isPending}>
          {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save payment settings
        </Button>
        <p data-testid="op-refunds" className="text-xs text-muted-foreground">
          Refunds through the provider from NextGen: {s.provider_refunds_enabled ? 'enabled' : 'off'}. This is set by NextGen, not here.
          {s.provider_refunds_enabled ? '' : ' Refund in the provider dashboard and record it as an external refund on the order.'}
        </p>
      </CardContent>
    </Card>
  );
}

export function SupportContactFields({
  idPrefix, phone, whatsapp, email, onChange, optional,
}: {
  idPrefix: string; phone: string; whatsapp: string; email: string; optional?: boolean;
  onChange: (v: { phone: string; whatsapp: string; email: string }) => void;
}) {
  const set = (k: 'phone' | 'whatsapp' | 'email', v: string) => onChange({ phone, whatsapp, email, [k]: v });
  return (
    <div className="grid max-w-xl gap-3 sm:grid-cols-3">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-phone`}>Support phone</Label>
        <Input id={`${idPrefix}-phone`} inputMode="tel" value={phone} onChange={(e) => set('phone', e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-whatsapp`}>Support WhatsApp</Label>
        <Input id={`${idPrefix}-whatsapp`} inputMode="tel" value={whatsapp} onChange={(e) => set('whatsapp', e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-email`}>Support email</Label>
        <Input id={`${idPrefix}-email`} type="email" value={email} onChange={(e) => set('email', e.target.value)} />
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-3">
        {SUPPORT_HELP}{optional ? ' Leave a field empty to use the business value.' : ' Leave a field empty to show nothing.'}
      </p>
    </div>
  );
}

export function SupportContactCard({ s }: { s: OnlinePaymentSettingsFields }) {
  const save = useSaveSettings('Support contact saved');
  const { toast } = useToast();
  const [v, setV] = useState({ phone: s.support_phone ?? '', whatsapp: s.support_whatsapp ?? '', email: s.support_email ?? '' });
  useEffect(() => {
    setV({ phone: s.support_phone ?? '', whatsapp: s.support_whatsapp ?? '', email: s.support_email ?? '' });
  }, [s.support_phone, s.support_whatsapp, s.support_email]);
  const submit = () => {
    const err = validateSupport(v.phone, v.whatsapp, v.email);
    if (err) return toast({ title: err, variant: 'destructive' });
    save.mutate(supportPatch(v.phone, v.whatsapp, v.email));
  };
  return (
    <Card data-testid="support-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Phone className="h-5 w-5" /> Customer support contact</CardTitle>
        <CardDescription>Shown to customers on the ordering page for help with payments, refunds and cancellations.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <SupportContactFields idPrefix="support" {...v} onChange={setV} />
        <Button onClick={submit} disabled={save.isPending}>
          {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save support contact
        </Button>
      </CardContent>
    </Card>
  );
}
