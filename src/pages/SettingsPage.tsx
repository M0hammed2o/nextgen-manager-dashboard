import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, API_BASE_URL } from '@/lib/api-client';
import type { BusinessSettings, UploadUrlResponse } from '@/types/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { PageHeader, PageSkeleton } from '@/components/shared/PageComponents';
import MenuImagesManager from '@/components/settings/MenuImagesManager';
import { Loader2, Save } from 'lucide-react';
import { useState, useEffect } from 'react';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/lib/auth';
import { settingsPayloadForRole } from '@/lib/settings-payload';

// Keys MUST be 3-letter lowercase — backend reads "mon","tue",... in is_business_open()
// and hours_response(). Using full day names was the root cause of every day showing "Closed".
const DAYS = [
  { key: 'mon', label: 'Monday' },
  { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday' },
];

// Only the fields the user can actually edit in the form.
// Read-only server fields (id, slug, plan limits, etc.) are not tracked locally.
type EditableSettings = Pick<BusinessSettings,
  | 'name' | 'timezone' | 'business_hours'
  | 'greeting_text' | 'fallback_text' | 'closed_text' | 'busy_text'
  | 'order_in_only' | 'delivery_enabled' | 'delivery_fee_cents'
  | 'require_customer_name' | 'require_phone_number' | 'require_delivery_address'
  | 'address' | 'phone' | 'menu_image_url'
  | 'payment_methods_enabled' | 'online_payment_required' | 'payment_provider'
  | 'payment_timeout_minutes' | 'eft_bank_name' | 'eft_account_name'
  | 'eft_account_number' | 'eft_branch_code' | 'eft_reference_prefix'
  | 'pos_cash_enabled' | 'pos_card_enabled' | 'pos_payfast_enabled' | 'pos_yoco_enabled'
  | 'pos_ikhoka_enabled' | 'pos_direct_eft_enabled' | 'pos_other_payment_enabled'
  | 'pos_table_number_required' | 'staff_cash_out_limit_cents'
  | 'staff_live_orders_tab_enabled' | 'staff_wastage_tab_enabled'
  | 'staff_stocktake_tab_enabled'
> & {
  // Credential write-only fields — not in BusinessSettings (which has hints only)
  payment_api_key: string;
  payment_api_secret: string;
  payment_webhook_secret: string;
};

const PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'PAY_ON_COLLECTION', label: 'Pay on Collection' },
  { value: 'DIRECT_EFT', label: 'Direct EFT' },
  { value: 'PAYMENT_LINK', label: 'Payment Link' },
];

const PAYMENT_PROVIDERS = [
  { value: 'DIRECT_EFT', label: 'Direct EFT (no API)' },
  { value: 'MOCK', label: 'Mock (testing only)' },
  { value: 'IKHOKA', label: 'iKhoka (card, Apple Pay, Google Pay, EFT)' },
  { value: 'YOCO', label: 'Yoco (card, Apple Pay, Google Pay)' },
  { value: 'PAYFAST', label: 'PayFast (card, EFT, SnapScan)' },
  { value: 'STITCH', label: 'Stitch (instant EFT)' },
];

const EMPTY_FORM: EditableSettings = {
  name: '',
  timezone: 'Africa/Johannesburg',
  business_hours: {},
  greeting_text: '',
  fallback_text: '',
  closed_text: '',
  busy_text: '',
  order_in_only: false,
  delivery_enabled: false,
  delivery_fee_cents: 0,
  require_customer_name: false,
  require_phone_number: false,
  require_delivery_address: false,
  address: '',
  phone: '',
  menu_image_url: null,
  payment_methods_enabled: null,
  online_payment_required: false,
  payment_provider: null,
  payment_timeout_minutes: 30,
  eft_bank_name: null,
  eft_account_name: null,
  eft_account_number: null,
  eft_branch_code: null,
  eft_reference_prefix: null,
  pos_cash_enabled: true,
  pos_card_enabled: true,
  pos_payfast_enabled: false,
  pos_yoco_enabled: false,
  pos_ikhoka_enabled: false,
  pos_direct_eft_enabled: false,
  pos_other_payment_enabled: false,
  pos_table_number_required: false,
  staff_cash_out_limit_cents: null,
  staff_live_orders_tab_enabled: true,
  staff_wastage_tab_enabled: true,
  staff_stocktake_tab_enabled: false,
  // Credentials — always start blank; only send when user types a new value
  payment_api_key: '',
  payment_api_secret: '',
  payment_webhook_secret: '',
};

export default function SettingsPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: settings, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiClient.get<BusinessSettings>('/v1/business/settings'),
  });

  const [form, setForm] = useState<EditableSettings>(EMPTY_FORM);
  const [isUploadingMenuImage, setIsUploadingMenuImage] = useState(false);

  const [cashOutText, setCashOutText] = useState('');
  useEffect(() => {
    if (settings) {
      setCashOutText(settings.staff_cash_out_limit_cents != null ? String(settings.staff_cash_out_limit_cents / 100) : '');
      setForm({
        name: settings.name ?? '',
        timezone: settings.timezone ?? 'Africa/Johannesburg',
        business_hours: settings.business_hours ?? {},
        greeting_text: settings.greeting_text ?? '',
        fallback_text: settings.fallback_text ?? '',
        closed_text: settings.closed_text ?? '',
        busy_text: settings.busy_text ?? '',
        order_in_only: settings.order_in_only ?? false,
        delivery_enabled: settings.delivery_enabled ?? false,
        delivery_fee_cents: settings.delivery_fee_cents ?? 0,
        require_customer_name: settings.require_customer_name ?? false,
        require_phone_number: settings.require_phone_number ?? false,
        require_delivery_address: settings.require_delivery_address ?? false,
        address: settings.address ?? '',
        phone: settings.phone ?? '',
        menu_image_url: settings.menu_image_url ?? null,
        payment_methods_enabled: settings.payment_methods_enabled ?? null,
        online_payment_required: settings.online_payment_required ?? false,
        payment_provider: settings.payment_provider ?? null,
        payment_timeout_minutes: settings.payment_timeout_minutes ?? 30,
        eft_bank_name: settings.eft_bank_name ?? null,
        eft_account_name: settings.eft_account_name ?? null,
        eft_account_number: settings.eft_account_number ?? null,
        eft_branch_code: settings.eft_branch_code ?? null,
        eft_reference_prefix: settings.eft_reference_prefix ?? null,
        pos_cash_enabled: settings.pos_cash_enabled ?? true,
        pos_card_enabled: settings.pos_card_enabled ?? true,
        pos_payfast_enabled: settings.pos_payfast_enabled ?? false,
        pos_yoco_enabled: settings.pos_yoco_enabled ?? false,
        pos_ikhoka_enabled: settings.pos_ikhoka_enabled ?? false,
        pos_direct_eft_enabled: settings.pos_direct_eft_enabled ?? false,
        pos_other_payment_enabled: settings.pos_other_payment_enabled ?? false,
        pos_table_number_required: settings.pos_table_number_required ?? false,
        staff_cash_out_limit_cents: settings.staff_cash_out_limit_cents ?? null,
        staff_live_orders_tab_enabled: settings.staff_live_orders_tab_enabled ?? true,
        staff_wastage_tab_enabled: settings.staff_wastage_tab_enabled ?? true,
        staff_stocktake_tab_enabled: settings.staff_stocktake_tab_enabled ?? false,
        // Credentials never come back from the server — always blank on load
        payment_api_key: '',
        payment_api_secret: '',
        payment_webhook_secret: '',
      });
    }
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => apiClient.put('/v1/business/settings', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      toast({ title: 'Settings saved' });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  if (isLoading) return <PageSkeleton />;

  const updateField = <K extends keyof EditableSettings>(key: K, value: EditableSettings[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  // day.key is already the 3-letter key ("mon","tue",...) — this is what gets saved to DB
  const updateHour = (dayKey: string, field: 'open' | 'close', value: string) => {
    const hours = { ...(form.business_hours ?? {}) };
    const existing = hours[dayKey];
    hours[dayKey] = { open: '', close: '', ...(existing ?? {}), [field]: value };
    updateField('business_hours', hours);
  };

  const MENU_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  const MENU_IMAGE_MAX_MB = 5;

  const handleMenuImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file again later
    if (!file) return;

    if (!MENU_IMAGE_TYPES.includes(file.type)) {
      toast({
        title: 'Unsupported file type',
        description: 'Please choose a PNG, JPEG, WebP or GIF image.',
        variant: 'destructive',
      });
      return;
    }
    if (file.size > MENU_IMAGE_MAX_MB * 1024 * 1024) {
      toast({
        title: 'File too large',
        description: `Please choose an image under ${MENU_IMAGE_MAX_MB}MB.`,
        variant: 'destructive',
      });
      return;
    }

    setIsUploadingMenuImage(true);
    try {
      const { upload_url, public_url } = await apiClient.post<UploadUrlResponse>(
        '/v1/business/assets/upload-url',
        { kind: 'BUSINESS_MENU_IMAGE', content_type: file.type },
      );
      await apiClient.uploadFile(upload_url, file);
      updateField('menu_image_url', public_url);
      toast({ title: 'Image uploaded', description: 'Click Save below to apply it.' });
    } catch (err) {
      toast({
        title: 'Upload failed',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsUploadingMenuImage(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between">
        <PageHeader title="Settings" description="Business configuration" />
        <Button
          onClick={() => saveMutation.mutate(settingsPayloadForRole({
            name: form.name,
            timezone: form.timezone,
            business_hours: form.business_hours,
            greeting_text: form.greeting_text || null,
            fallback_text: form.fallback_text || null,
            closed_text: form.closed_text || null,
            busy_text: form.busy_text || null,
            order_in_only: form.order_in_only,
            delivery_enabled: form.delivery_enabled,
            delivery_fee_cents: form.delivery_fee_cents,
            require_customer_name: form.require_customer_name,
            require_phone_number: form.require_phone_number,
            require_delivery_address: form.require_delivery_address,
            address: form.address || null,
            phone: form.phone || null,
            menu_image_url: form.menu_image_url || null,
            payment_methods_enabled: form.payment_methods_enabled,
            online_payment_required: form.online_payment_required,
            payment_provider: form.payment_provider || null,
            payment_timeout_minutes: form.payment_timeout_minutes,
            eft_bank_name: form.eft_bank_name || null,
            eft_account_name: form.eft_account_name || null,
            eft_account_number: form.eft_account_number || null,
            eft_branch_code: form.eft_branch_code || null,
            eft_reference_prefix: form.eft_reference_prefix || null,
            pos_cash_enabled: form.pos_cash_enabled,
            pos_card_enabled: form.pos_card_enabled,
            pos_payfast_enabled: form.pos_payfast_enabled,
            pos_yoco_enabled: form.pos_yoco_enabled,
            pos_ikhoka_enabled: form.pos_ikhoka_enabled,
            pos_direct_eft_enabled: form.pos_direct_eft_enabled,
            pos_other_payment_enabled: form.pos_other_payment_enabled,
            pos_table_number_required: form.pos_table_number_required,
            staff_cash_out_limit_cents: form.staff_cash_out_limit_cents ?? null,
            // Only send credentials if the user typed something new
            ...(form.payment_api_key ? { payment_api_key: form.payment_api_key } : {}),
            ...(form.payment_api_secret ? { payment_api_secret: form.payment_api_secret } : {}),
            ...(form.payment_webhook_secret ? { payment_webhook_secret: form.payment_webhook_secret } : {}),
          }, user?.role))}
          disabled={saveMutation.isPending}
          className="gap-1.5"
        >
          {saveMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save
        </Button>
      </div>

      {/* General */}
      <section className="bg-card border border-border rounded-xl p-6 space-y-4">
        <h3 className="font-semibold text-foreground">General</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Business Name</Label>
            <Input value={form.name} onChange={e => updateField('name', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Timezone</Label>
            <Input value={form.timezone ?? ''} onChange={e => updateField('timezone', e.target.value)} placeholder="e.g. Africa/Johannesburg" />
          </div>
          <div className="space-y-2">
            <Label>Address</Label>
            <Input value={form.address ?? ''} onChange={e => updateField('address', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Phone</Label>
            <Input value={form.phone ?? ''} onChange={e => updateField('phone', e.target.value)} />
          </div>
        </div>
      </section>

      {/* Business Hours */}
      <section className="bg-card border border-border rounded-xl p-6 space-y-4">
        <h3 className="font-semibold text-foreground">Business Hours</h3>
        <p className="text-xs text-muted-foreground">Leave both fields blank to mark a day as closed.</p>
        <div className="space-y-3">
          {DAYS.map(({ key, label }) => {
            const dayHours = form.business_hours?.[key];
            const openVal = dayHours?.open ?? '';
            const closeVal = dayHours?.close ?? '';
            return (
              <div key={key} className="flex items-center gap-3">
                <span className="w-24 text-sm text-foreground">{label}</span>
                <Input
                  type="time"
                  value={openVal}
                  onChange={e => updateHour(key, 'open', e.target.value)}
                  className="w-32"
                />
                <span className="text-muted-foreground">to</span>
                <Input
                  type="time"
                  value={closeVal}
                  onChange={e => updateHour(key, 'close', e.target.value)}
                  className="w-32"
                />
                {!openVal && !closeVal && (
                  <span className="text-xs text-muted-foreground">Closed</span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* WhatsApp-only settings — Chatbot Messages through Payment Settings
          below all configure the WhatsApp/online ordering channel (verified
          against backend usage: order_in_only, delivery/requirement flags,
          payment_methods_enabled/online_payment_required/payment_provider
          and the EFT banking details are only read by backend/app/bot/*
          and order_creator.py — never by routes_pos.py). Hidden for a
          POS-only tenant (`is_whatsapp_enabled === false`), same
          hide-not-disable pattern as `requiresInventory` nav items — see
          KNOWN_BUGS.md. Staff App Navigation below stays visible
          regardless: none of its three tabs (Live Orders, Wastage,
          Stocktake) is actually till/cashier-specific — Live Orders is
          about WhatsApp orders (see its own description below), and
          Wastage/Stocktake are inventory-module features, not POS ones —
          so a WhatsApp-only tenant still needs this section. Till (POS)
          Settings, immediately below, is the one section that IS
          genuinely till-specific and is gated separately on
          `pos_enabled`. */}
      {(settings?.is_whatsapp_enabled ?? true) && (
      <>
      {/* Chatbot */}
      <section className="bg-card border border-border rounded-xl p-6 space-y-4">
        <h3 className="font-semibold text-foreground">Chatbot Messages</h3>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Greeting Text</Label>
            <Textarea value={form.greeting_text ?? ''} onChange={e => updateField('greeting_text', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Fallback Text</Label>
            <Textarea value={form.fallback_text ?? ''} onChange={e => updateField('fallback_text', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Closed Text</Label>
            <Textarea value={form.closed_text ?? ''} onChange={e => updateField('closed_text', e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Busy Text</Label>
            <Textarea
              value={form.busy_text ?? ''}
              onChange={e => updateField('busy_text', e.target.value)}
              placeholder="e.g. We're currently too busy to attend WhatsApp orders. Please place your order in store."
            />
            <p className="text-xs text-muted-foreground">
              Shown to customers while a staff member has paused WhatsApp ordering from the till.
            </p>
          </div>
        </div>
      </section>

      {/* Media */}
      <section className="bg-card border border-border rounded-xl p-6 space-y-4">
        <h3 className="font-semibold text-foreground">Media</h3>
        <p className="text-sm text-muted-foreground">Sent automatically when a customer requests your menu via WhatsApp.</p>
        <div className="space-y-2">
          <Label>Menu Image</Label>
          <input
            type="file"
            accept={MENU_IMAGE_TYPES.join(',')}
            onChange={handleMenuImageSelect}
            disabled={isUploadingMenuImage}
            className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary-foreground file:cursor-pointer hover:file:bg-primary/90 disabled:opacity-60"
          />
          {isUploadingMenuImage && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin" /> Uploading…
            </p>
          )}
          <p className="text-xs text-muted-foreground">PNG, JPEG, WebP or GIF — up to {MENU_IMAGE_MAX_MB}MB.</p>
        </div>
        {form.menu_image_url && (
          <div className="space-y-2">
            <img src={form.menu_image_url} alt="Menu preview" className="rounded-lg max-h-48 object-contain border border-border" />
            <Button type="button" variant="outline" size="sm" onClick={() => updateField('menu_image_url', null)}>
              Remove Image
            </Button>
          </div>
        )}
      </section>

      <MenuImagesManager />

      {/* Order & Delivery */}
      <section className="bg-card border border-border rounded-xl p-6 space-y-4">
        <h3 className="font-semibold text-foreground">Order & Delivery</h3>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Label>Dine-in Only</Label>
            <Switch checked={form.order_in_only ?? false} onCheckedChange={v => updateField('order_in_only', v)} />
          </div>
          <div className="flex items-center justify-between">
            <Label>Delivery Enabled</Label>
            <Switch checked={form.delivery_enabled ?? false} onCheckedChange={v => updateField('delivery_enabled', v)} />
          </div>
          {form.delivery_enabled && (
            <p className="text-xs text-muted-foreground">
              Delivery fee is set per order by staff via the staff app. The customer approves before the order is confirmed.
            </p>
          )}
          <div className="flex items-center justify-between">
            <Label>Require Customer Name</Label>
            <Switch checked={form.require_customer_name ?? false} onCheckedChange={v => updateField('require_customer_name', v)} />
          </div>
          <div className="flex items-center justify-between">
            <Label>Require Phone Number</Label>
            <Switch checked={form.require_phone_number ?? false} onCheckedChange={v => updateField('require_phone_number', v)} />
          </div>
          <div className="flex items-center justify-between">
            <Label>Require Delivery Address</Label>
            <Switch checked={form.require_delivery_address ?? false} onCheckedChange={v => updateField('require_delivery_address', v)} />
          </div>
        </div>
      </section>

      {/* Payment Settings */}
      <section className="bg-card border border-border rounded-xl p-6 space-y-4">
        <h3 className="font-semibold text-foreground">Payment Settings</h3>

        <div className="space-y-3">
          <Label className="text-sm text-muted-foreground">Accepted Payment Methods</Label>
          <div className="grid grid-cols-2 gap-2">
            {PAYMENT_METHODS.map(({ value, label }) => {
              const enabled = (form.payment_methods_enabled ?? []).includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    const current = form.payment_methods_enabled ?? [];
                    updateField(
                      'payment_methods_enabled',
                      enabled ? current.filter(v => v !== value) : [...current, value],
                    );
                  }}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                    enabled
                      ? 'border-primary bg-primary/10 text-primary font-medium'
                      : 'border-border text-muted-foreground hover:border-foreground/30'
                  }`}
                >
                  <span className={`h-4 w-4 rounded border flex items-center justify-center text-xs ${
                    enabled ? 'bg-primary border-primary text-primary-foreground' : 'border-border'
                  }`}>
                    {enabled ? '✓' : ''}
                  </span>
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-border">
          <div>
            <Label>Require Online Payment</Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              Block order preparation until payment is confirmed. Orders auto-cancel if unpaid within the timeout.
            </p>
          </div>
          <Switch
            checked={form.online_payment_required ?? false}
            onCheckedChange={v => updateField('online_payment_required', v)}
          />
        </div>

        {form.online_payment_required && (
          <div className="space-y-2">
            <Label>Payment Timeout (minutes)</Label>
            <Input
              type="number"
              value={form.payment_timeout_minutes ?? 30}
              onChange={e => updateField('payment_timeout_minutes', parseInt(e.target.value, 10) || 30)}
              className="w-32"
              min={5}
              max={1440}
            />
            <p className="text-xs text-muted-foreground">Unpaid orders are automatically cancelled after this many minutes.</p>
          </div>
        )}

        {(form.payment_methods_enabled ?? []).includes('PAYMENT_LINK') && (
          <div className="space-y-4 pt-2 border-t border-border">
            <div className="space-y-2">
              <Label>Payment Link Provider</Label>
              <select
                value={form.payment_provider ?? ''}
                onChange={e => updateField('payment_provider', e.target.value || null)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Select provider…</option>
                {PAYMENT_PROVIDERS.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>

            {form.payment_provider && form.payment_provider !== 'MOCK' && (
              <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
                <p className="text-xs font-medium text-foreground">Provider Credentials</p>
                <p className="text-xs text-muted-foreground">
                  {form.payment_provider === 'IKHOKA' && 'Enter your iKhoka Application ID and Application Secret from iK Dashboard → Integrations → Payment API.'}
                  {form.payment_provider === 'YOCO' && 'Enter your Yoco Secret Key and Webhook Secret from your Yoco dashboard.'}
                  {form.payment_provider === 'PAYFAST' && 'Enter your PayFast Merchant Key, Merchant ID, and Passphrase from your PayFast settings.'}
                  {form.payment_provider === 'STITCH' && 'Enter your Stitch Client Secret and Client ID from your Stitch dashboard. Also fill in your bank details in the EFT section below.'}
                </p>

                <div className="space-y-2">
                  <Label>
                    {form.payment_provider === 'IKHOKA' && 'Application ID'}
                    {form.payment_provider === 'YOCO' && 'Secret Key (sk_live_...)'}
                    {form.payment_provider === 'PAYFAST' && 'Merchant Key'}
                    {form.payment_provider === 'STITCH' && 'Client Secret'}
                  </Label>
                  <Input
                    type="password"
                    value={form.payment_api_key}
                    onChange={e => updateField('payment_api_key', e.target.value)}
                    placeholder={settings?.payment_api_key_hint ?? 'Enter new value to update…'}
                    autoComplete="off"
                  />
                  {settings?.payment_api_key_hint && !form.payment_api_key && (
                    <p className="text-xs text-muted-foreground">Currently configured: {settings.payment_api_key_hint}</p>
                  )}
                </div>

                {(form.payment_provider === 'IKHOKA' || form.payment_provider === 'PAYFAST' || form.payment_provider === 'STITCH') && (
                  <div className="space-y-2">
                    <Label>
                      {form.payment_provider === 'IKHOKA' && 'Application Secret'}
                      {form.payment_provider === 'PAYFAST' && 'Merchant ID'}
                      {form.payment_provider === 'STITCH' && 'Client ID'}
                    </Label>
                    <Input
                      type="password"
                      value={form.payment_api_secret}
                      onChange={e => updateField('payment_api_secret', e.target.value)}
                      placeholder={settings?.payment_api_secret_hint ?? 'Enter new value to update…'}
                      autoComplete="off"
                    />
                    {settings?.payment_api_secret_hint && !form.payment_api_secret && (
                      <p className="text-xs text-muted-foreground">Currently configured: {settings.payment_api_secret_hint}</p>
                    )}
                  </div>
                )}

                {(form.payment_provider === 'YOCO' || form.payment_provider === 'PAYFAST') && (
                  <div className="space-y-2">
                    <Label>
                      {form.payment_provider === 'YOCO' && 'Webhook Secret'}
                      {form.payment_provider === 'PAYFAST' && 'Passphrase'}
                    </Label>
                    <Input
                      type="password"
                      value={form.payment_webhook_secret}
                      onChange={e => updateField('payment_webhook_secret', e.target.value)}
                      placeholder={settings?.payment_webhook_secret_configured ? 'Configured — enter new value to replace' : 'Enter webhook secret…'}
                      autoComplete="off"
                    />
                  </div>
                )}

                {form.payment_provider && form.payment_provider !== 'MOCK' && settings?.id && (
                  <div className="rounded-md bg-muted p-3 text-xs space-y-1">
                    <p className="font-medium text-foreground">
                      {form.payment_provider === 'IKHOKA' ? 'Callback URL (auto-configured)' : 'Your Webhook URL'}
                    </p>
                    <p className="text-muted-foreground">
                      {form.payment_provider === 'IKHOKA'
                        ? 'This URL is automatically sent with every payment link — no dashboard configuration needed:'
                        : `Paste this into your ${form.payment_provider} dashboard under Webhooks:`}
                    </p>
                    <code className="block break-all text-foreground">
                      {`${API_BASE_URL}/v1/payments/webhooks/${form.payment_provider.toLowerCase()}/${settings.id}`}
                    </code>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {(form.payment_methods_enabled ?? []).includes('DIRECT_EFT') && (
          <div className="space-y-3 pt-2 border-t border-border">
            <Label className="text-sm text-muted-foreground">Direct EFT Banking Details</Label>
            <p className="text-xs text-muted-foreground">These details are sent to the customer via WhatsApp when they place an order.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Bank Name</Label>
                <Input
                  value={form.eft_bank_name ?? ''}
                  onChange={e => updateField('eft_bank_name', e.target.value || null)}
                  placeholder="e.g. FNB"
                />
              </div>
              <div className="space-y-1">
                <Label>Account Name</Label>
                <Input
                  value={form.eft_account_name ?? ''}
                  onChange={e => updateField('eft_account_name', e.target.value || null)}
                  placeholder="e.g. My Restaurant (Pty) Ltd"
                />
              </div>
              <div className="space-y-1">
                <Label>Account Number</Label>
                <Input
                  value={form.eft_account_number ?? ''}
                  onChange={e => updateField('eft_account_number', e.target.value || null)}
                  placeholder="e.g. 62812345678"
                />
              </div>
              <div className="space-y-1">
                <Label>Branch Code</Label>
                <Input
                  value={form.eft_branch_code ?? ''}
                  onChange={e => updateField('eft_branch_code', e.target.value || null)}
                  placeholder="e.g. 250655"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>EFT Reference Prefix</Label>
                <Input
                  value={form.eft_reference_prefix ?? ''}
                  onChange={e => updateField('eft_reference_prefix', e.target.value || null)}
                  placeholder="e.g. BAR (reference will be BAR-000123)"
                />
                <p className="text-xs text-muted-foreground">
                  Leave blank to use the default order number as reference (e.g. BO-000123).
                </p>
              </div>
            </div>
          </div>
        )}
      </section>
      </>
      )}

      {/* Till (POS) Settings — distinct from the WhatsApp/online Payment
          Settings above: these control what a cashier sees at the till.
          WhatsApp-only subscription support (2026-10): hidden for a tenant
          whose POS module is switched off (`pos_enabled === false`) — a
          WhatsApp-only restaurant has no cashier and no till to configure.
          `!== false` (not `?? true`) is deliberate: treats a missing field
          (older cached response, or a backend that hasn't shipped this yet)
          the same as `true`, same default-safety direction as `requiresPos`
          in nav-items.ts, so no existing POS tenant loses this section as a
          side effect of this rollout. */}
      {(settings?.pos_enabled !== false) && (
      <section className="bg-card border border-border rounded-xl p-6 space-y-4">
        <h3 className="font-semibold text-foreground">Till (POS) Settings</h3>
        <p className="text-sm text-muted-foreground">
          Which payment buttons the Staff PWA's till shows to a cashier.
        </p>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
            <Label>Cash</Label>
            <Switch checked={form.pos_cash_enabled} onCheckedChange={v => updateField('pos_cash_enabled', v)} />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
            <Label>Card</Label>
            <Switch checked={form.pos_card_enabled} onCheckedChange={v => updateField('pos_card_enabled', v)} />
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-border">
          <Label className="text-sm text-muted-foreground">Other till payment methods</Label>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
              <Label>PayFast</Label>
              <Switch checked={form.pos_payfast_enabled} onCheckedChange={v => updateField('pos_payfast_enabled', v)} />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
              <Label>Yoco</Label>
              <Switch checked={form.pos_yoco_enabled} onCheckedChange={v => updateField('pos_yoco_enabled', v)} />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
              <Label>iKhokha</Label>
              <Switch checked={form.pos_ikhoka_enabled} onCheckedChange={v => updateField('pos_ikhoka_enabled', v)} />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
              <Label>Direct EFT</Label>
              <Switch checked={form.pos_direct_eft_enabled} onCheckedChange={v => updateField('pos_direct_eft_enabled', v)} />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2 col-span-2">
              <Label>Other</Label>
              <Switch checked={form.pos_other_payment_enabled} onCheckedChange={v => updateField('pos_other_payment_enabled', v)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Any of these being on shows a single generic "Other" button at the till (v1 doesn't distinguish which
            specific provider a cashier tapped — reporting on Card vs. Other by processor is a future improvement).
          </p>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-border">
          <div>
            <Label>Require Table Number</Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cashiers must enter a table number for dine-in orders before checkout.
            </p>
          </div>
          <Switch
            checked={form.pos_table_number_required}
            onCheckedChange={v => updateField('pos_table_number_required', v)}
          />
        </div>

        <div className="space-y-1 pt-2 border-t border-border max-w-xs">
          <Label htmlFor="staff-cash-out-limit">Staff cash-out limit</Label>
          <Input
            id="staff-cash-out-limit"
            inputMode="decimal"
            placeholder="No limit"
            value={cashOutText}
            onChange={e => {
              const t = e.target.value;
              setCashOutText(t);
              if (t.trim() === '') return updateField('staff_cash_out_limit_cents', null);
              const n = Number(t);
              if (Number.isFinite(n) && n >= 0) updateField('staff_cash_out_limit_cents', Math.round(n * 100));
            }}
          />
          <p className="text-xs text-muted-foreground">
            The most a staff member can take out of the till in one cash-out. Leave empty for no limit. Owners and
            managers, and cash-in, are never limited.
          </p>
        </div>
      </section>
      )}

      {/* Staff app navigation — which tabs the Staff PWA's bottom bar shows.
          A phone bar holds five, so a restaurant should spend them on what it
          actually uses. Turning a tab off hides it for this restaurant only;
          the feature, its history and its reporting all keep working. */}
      <section className="bg-card border border-border rounded-xl p-6 space-y-4">
        <h3 className="font-semibold text-foreground">Staff App Navigation</h3>
        <p className="text-sm text-muted-foreground">
          Which tabs your staff see at the bottom of the Staff app. Turning one off
          hides the tab for your restaurant — it does not switch the feature off, and
          nothing already recorded is lost.
        </p>

        <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
          <div>
            <Label>Live Orders</Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              Incoming WhatsApp orders. A till sale is already paid and completed when
              it is rung up, so a till-only restaurant has nothing to watch here.
            </p>
          </div>
          <Switch
            checked={form.staff_live_orders_tab_enabled}
            onCheckedChange={v => updateField('staff_live_orders_tab_enabled', v)}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
          <div>
            <Label>Wastage</Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              Quick capture of anything thrown away. Staff can still reach it directly
              while the tab is hidden, and your wastage reports are unaffected.
            </p>
          </div>
          <Switch
            checked={form.staff_wastage_tab_enabled}
            onCheckedChange={v => updateField('staff_wastage_tab_enabled', v)}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
          <div>
            <Label>Stocktake</Label>
            <p className="text-xs text-muted-foreground mt-0.5">
              Lets staff start and enter a count from their phone. Needs stock tracking
              to be switched on for your restaurant.
            </p>
          </div>
          <Switch
            checked={form.staff_stocktake_tab_enabled}
            onCheckedChange={v => updateField('staff_stocktake_tab_enabled', v)}
          />
        </div>
      </section>
    </div>
  );
}
