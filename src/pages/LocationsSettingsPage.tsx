import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Loader2, MapPin } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import {
  useLocations,
  type BusinessLocation,
  type LocationDay,
  type LocationHours,
  type OnlineMode,
  type PrinterProfile,
} from '@/lib/locations';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState, PageHeader, PageSkeleton } from '@/components/shared/PageComponents';
import { useToast } from '@/hooks/use-toast';
import { PROVIDER_OPTIONS, supportPatch, validateSupport } from '@/lib/onlinePayments';
import { SupportContactFields } from '@/components/online/OnlinePaymentSettings';

export const DAYS: LocationDay[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABEL: Record<LocationDay, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

type Result<T> = { error: string } | { body: T };

// ── Pure builders (validation lives here so it is unit-testable) ──────────

export function buildPrepPatch(prep: string): Result<Record<string, unknown>> {
  const t = prep.trim();
  if (t === '') return { body: { clear_prep_minutes: true } };
  const n = Number(t);
  if (!Number.isInteger(n) || n < 1 || n > 240) return { error: 'Preparation time must be a whole number from 1 to 240 minutes' };
  return { body: { prep_minutes: n } };
}

/** `hours` keeps only what the manager typed: an open day with a blank time is an error, never a guess. */
export function buildHoursPatch(useBusinessHours: boolean, hours: LocationHours): Result<Record<string, unknown>> {
  if (useBusinessHours) return { body: { use_business_hours: true } };
  const out: Record<string, { open: string; close: string } | null> = {};
  for (const d of DAYS) {
    const v = hours[d];
    if (!v) {
      out[d] = null;
      continue;
    }
    if (!/^\d{2}:\d{2}$/.test(v.open) || !/^\d{2}:\d{2}$/.test(v.close)) {
      return { error: `${DAY_LABEL[d]}: enter both an opening and a closing time, or mark the day closed` };
    }
    if (v.close <= v.open) return { error: `${DAY_LABEL[d]}: closing time must be after opening time` };
    out[d] = { open: v.open, close: v.close };
  }
  return { body: { hours: out } };
}

export interface PrinterForm {
  protocol: 'browser' | 'escpos';
  paper: '58' | '80';
  cutter: boolean;
  bridgePrinter: string;
  drawerEnabled: boolean;
  drawerPin: '2' | '5';
  onMs: string;
  offMs: string;
  autoPrintKitchen: boolean;
}

export function printerFormFrom(p: PrinterProfile | null): PrinterForm {
  const d = p?.drawer;
  return {
    protocol: p?.protocol ?? 'browser',
    paper: p?.paper_width_mm === 58 ? '58' : '80',
    cutter: !!p?.cutter,
    bridgePrinter: p?.bridge_printer ?? '',
    drawerEnabled: !!d?.enabled,
    drawerPin: d?.pin === 5 ? '5' : '2',
    onMs: String(d?.on_ms ?? 50),
    offMs: String(d?.off_ms ?? 500),
    autoPrintKitchen: !!p?.auto_print_kitchen,
  };
}

const MS_ERR = 'Drawer pulse times must be whole numbers from 1 to 510 milliseconds';

/** The API REPLACES the whole profile, so keys this form does not manage are carried over untouched. */
export function buildPrinterPatch(f: PrinterForm, existing: PrinterProfile | null): Result<Record<string, unknown>> {
  const bridge = f.bridgePrinter.trim();
  if (f.protocol === 'escpos' && !bridge) return { error: 'Enter the bridge printer name for direct (ESC/POS) printing' };
  if (bridge.length > 120) return { error: 'Bridge printer name must be 120 characters or fewer' };
  const { protocol: _p, paper_width_mm: _w, cutter: _c, bridge_printer: _b, drawer: _d, ...legacy } = existing ?? {};
  void _p; void _w; void _c; void _b; void _d;
  const profile: PrinterProfile = {
    ...legacy,
    protocol: f.protocol,
    paper_width_mm: Number(f.paper) as 58 | 80,
    cutter: f.cutter,
  };
  if (bridge) profile.bridge_printer = bridge;
  if (f.autoPrintKitchen || 'auto_print_kitchen' in legacy) profile.auto_print_kitchen = f.autoPrintKitchen;
  if (f.drawerEnabled && f.protocol === 'escpos') {
    const on = Number(f.onMs);
    const off = Number(f.offMs);
    const ok = (n: number) => Number.isInteger(n) && n >= 1 && n <= 510;
    if (!ok(on) || !ok(off)) return { error: MS_ERR };
    profile.drawer = { enabled: true, pin: Number(f.drawerPin) as 2 | 5, on_ms: on, off_ms: off };
  } else if (f.drawerEnabled) {
    return { error: 'The cash drawer can only be opened with direct (ESC/POS) printing' };
  }
  return { body: { printer_profile: profile } };
}

export function validateQrUrl(v: string): string | null {
  const t = v.trim();
  if (t === '') return null;
  return t.startsWith('https://') || t.startsWith('/') ? null : 'QR image address must start with https:// or /';
}

export function modeOf(loc: BusinessLocation): OnlineMode {
  if (loc.online_mode) return loc.online_mode;
  if (!loc.online_enabled) return 'closed';
  return loc.online_paused ? 'paused' : 'open';
}

// ── UI ────────────────────────────────────────────────────────────────────

function usePatchLocation(loc: BusinessLocation, okTitle: string) {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => apiClient.patch<BusinessLocation>(`/v1/business/locations/${loc.id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['locations'] });
      toast({ title: `${loc.name}: ${okTitle}` });
    },
    onError: (e: Error) => toast({ title: 'Could not save', description: e.message, variant: 'destructive' }),
  });
}

const MODE_TEXT: Record<OnlineMode, string> = {
  open: 'Taking online orders.',
  paused: 'Paused: customers can see the menu but cannot place orders until you reopen.',
  closed: 'Closed: not taking online orders.',
};

function OnlineSection({ loc }: { loc: BusinessLocation }) {
  const save = usePatchLocation(loc, 'online ordering updated');
  const [prep, setPrep] = useState(loc.prep_minutes != null ? String(loc.prep_minutes) : '');
  const prepSave = usePatchLocation(loc, 'preparation time saved');
  const { toast } = useToast();
  const mode = modeOf(loc);

  const savePrep = () => {
    const r = buildPrepPatch(prep);
    if ('error' in r) return toast({ title: r.error, variant: 'destructive' });
    prepSave.mutate(r.body);
  };

  return (
    <div className="space-y-3">
      <h4 className="text-sm font-semibold">Online ordering</h4>
      <p className="text-xs text-muted-foreground">These settings apply to {loc.name} only. Your other locations are not affected.</p>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`${loc.name} online ordering status`}>
        {(['open', 'paused', 'closed'] as OnlineMode[]).map((m) => (
          <Button key={m} size="sm" variant={mode === m ? 'default' : 'outline'} aria-pressed={mode === m}
            disabled={save.isPending || mode === m} onClick={() => save.mutate({ online_mode: m })}>
            {m === 'open' ? (mode === 'open' ? 'Open' : 'Reopen') : m === 'paused' ? 'Pause' : 'Close'}
          </Button>
        ))}
      </div>
      <p className="text-sm" data-testid={`mode-text-${loc.id}`}>{MODE_TEXT[mode]}</p>
      <div className="max-w-xs space-y-1">
        <Label htmlFor={`prep-${loc.id}`}>Preparation time (minutes)</Label>
        <div className="flex gap-2">
          <Input id={`prep-${loc.id}`} inputMode="numeric" placeholder="Business default" value={prep} onChange={(e) => setPrep(e.target.value)} />
          <Button size="sm" variant="outline" onClick={savePrep} disabled={prepSave.isPending} aria-label={`Save ${loc.name} preparation time`}>Save</Button>
        </div>
        <p className="text-xs text-muted-foreground">1 to 240. Leave empty to use the business preparation time.</p>
      </div>
    </div>
  );
}

type Tri = 'follow' | 'on' | 'off';

/** Per-location Pay Online override and support contact. `null` always means "follow the business". */
function PaymentSection({ loc }: { loc: BusinessLocation }) {
  const save = usePatchLocation(loc, 'payment settings saved');
  const { toast } = useToast();
  const [enabled, setEnabled] = useState<Tri>(loc.online_payment_enabled == null ? 'follow' : loc.online_payment_enabled ? 'on' : 'off');
  const [provider, setProvider] = useState<string>(loc.online_payment_provider ?? '');
  const [contact, setContact] = useState({ phone: loc.support_phone ?? '', whatsapp: loc.support_whatsapp ?? '', email: loc.support_email ?? '' });

  const submit = () => {
    const err = validateSupport(contact.phone, contact.whatsapp, contact.email);
    if (err) return toast({ title: err, variant: 'destructive' });
    save.mutate({
      online_payment_enabled: enabled === 'follow' ? null : enabled === 'on',
      online_payment_provider: provider || null,
      ...supportPatch(contact.phone, contact.whatsapp, contact.email),
    });
  };

  return (
    <div className="space-y-3" data-testid={`payment-section-${loc.id}`}>
      <h4 className="text-sm font-semibold">Pay Online and support contact</h4>
      <p className="text-xs text-muted-foreground">
        A location can switch Pay Online off for itself. It can only switch it on if the business-level rules pass
        (provider chosen and credentials verified by NextGen).
      </p>
      <div className="grid max-w-md gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`pay-en-${loc.id}`}>Pay Online</Label>
          <select id={`pay-en-${loc.id}`} className="h-10 w-full rounded-md border bg-background px-2 text-sm"
            value={enabled} onChange={(e) => setEnabled(e.target.value as Tri)}>
            <option value="follow">Follow the business</option>
            <option value="on">On for this location</option>
            <option value="off">Off for this location</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`pay-prov-${loc.id}`}>Provider</Label>
          <select id={`pay-prov-${loc.id}`} className="h-10 w-full rounded-md border bg-background px-2 text-sm"
            value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="">Follow the business</option>
            {PROVIDER_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
      </div>
      <SupportContactFields idPrefix={`loc-${loc.id}`} {...contact} onChange={setContact} optional />
      <Button size="sm" variant="outline" onClick={submit} disabled={save.isPending} aria-label={`Save ${loc.name} payment settings`}>
        {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
      </Button>
    </div>
  );
}

function HoursSection({ loc }: { loc: BusinessLocation }) {
  const save = usePatchLocation(loc, 'trading hours saved');
  const { toast } = useToast();
  const [useBiz, setUseBiz] = useState(loc.hours == null);
  const [hours, setHours] = useState<LocationHours>(loc.hours ?? {});

  const setDay = (d: LocationDay, v: { open: string; close: string } | null) => setHours({ ...hours, [d]: v });
  const submit = () => {
    const r = buildHoursPatch(useBiz, hours);
    if ('error' in r) return toast({ title: r.error, variant: 'destructive' });
    save.mutate(r.body);
  };

  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">Trading hours</h4>
      <label className="flex items-center gap-3">
        <Switch aria-label={`${loc.name} use business hours`} checked={useBiz} onCheckedChange={setUseBiz} />
        <span className="text-sm">Follow my normal business hours (no separate hours for this location)</span>
      </label>
      {!useBiz && (
        <div className="space-y-2">
          {DAYS.map((d) => {
            const v = hours[d] ?? null;
            return (
              <div key={d} className="flex flex-wrap items-center gap-2">
                <span className="w-10 text-sm font-medium">{DAY_LABEL[d]}</span>
                <Switch aria-label={`${loc.name} ${DAY_LABEL[d]} open`} checked={!!v}
                  onCheckedChange={(on) => setDay(d, on ? { open: '', close: '' } : null)} />
                {v ? (
                  <>
                    <Input type="time" className="w-28" aria-label={`${loc.name} ${DAY_LABEL[d]} opens`} value={v.open}
                      onChange={(e) => setDay(d, { ...v, open: e.target.value })} />
                    <span className="text-sm text-muted-foreground">to</span>
                    <Input type="time" className="w-28" aria-label={`${loc.name} ${DAY_LABEL[d]} closes`} value={v.close}
                      onChange={(e) => setDay(d, { ...v, close: e.target.value })} />
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">Closed</span>
                )}
              </div>
            );
          })}
          <p className="text-xs text-muted-foreground">Switch a day on and enter its times. A day left off is closed all day. Times are 24-hour.</p>
        </div>
      )}
      <Button size="sm" onClick={submit} disabled={save.isPending} aria-label={`Save ${loc.name} hours`}>
        {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save hours
      </Button>
    </div>
  );
}

function PrinterSection({ loc }: { loc: BusinessLocation }) {
  const save = usePatchLocation(loc, 'printer settings saved');
  const { toast } = useToast();
  const [f, setF] = useState<PrinterForm>(() => printerFormFrom(loc.printer_profile));
  const set = (patch: Partial<PrinterForm>) => setF({ ...f, ...patch });
  const escpos = f.protocol === 'escpos';

  const submit = () => {
    const r = buildPrinterPatch(f, loc.printer_profile);
    if ('error' in r) return toast({ title: r.error, variant: 'destructive' });
    save.mutate(r.body);
  };

  const sel = 'w-full rounded border bg-background px-2 py-2 text-sm';
  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-sm font-semibold">Printer and cash drawer</h4>
        <p className="text-xs text-muted-foreground">
          Saved for {loc.name} only. {loc.printer_profile ? '' : 'No printer is configured yet; the till prints through the browser until you save one.'}
        </p>
      </div>
      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`proto-${loc.id}`}>Printing method</Label>
          <select id={`proto-${loc.id}`} className={sel} value={f.protocol} onChange={(e) => set({ protocol: e.target.value as PrinterForm['protocol'] })}>
            <option value="browser">Browser print dialog</option>
            <option value="escpos">Direct thermal printer (ESC/POS via print bridge)</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`paper-${loc.id}`}>Paper width</Label>
          <select id={`paper-${loc.id}`} className={sel} value={f.paper} onChange={(e) => set({ paper: e.target.value as '58' | '80' })}>
            <option value="58">58 mm</option>
            <option value="80">80 mm</option>
          </select>
        </div>
        {escpos && (
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor={`bridge-${loc.id}`}>Bridge printer name</Label>
            <Input id={`bridge-${loc.id}`} maxLength={120} placeholder="e.g. CUSTOMER_RECEIPT" value={f.bridgePrinter}
              onChange={(e) => set({ bridgePrinter: e.target.value })} />
            <p className="text-xs text-muted-foreground">Must match a printer profile name in the print bridge configuration on the till computer, exactly.</p>
          </div>
        )}
      </div>
      <label className="flex items-center gap-3">
        <Switch aria-label={`${loc.name} cutter`} checked={f.cutter} onCheckedChange={(v) => set({ cutter: v })} />
        <span className="text-sm">Printer has an auto-cutter</span>
      </label>
      <label className="flex items-center gap-3">
        <Switch aria-label={`${loc.name} auto print kitchen`} checked={f.autoPrintKitchen} onCheckedChange={(v) => set({ autoPrintKitchen: v })} />
        <span className="text-sm">Print kitchen tickets automatically</span>
      </label>
      <label className="flex items-center gap-3">
        <Switch aria-label={`${loc.name} cash drawer`} checked={f.drawerEnabled && escpos} disabled={!escpos}
          onCheckedChange={(v) => set({ drawerEnabled: v })} />
        <span className="text-sm">Cash drawer connected to the printer{escpos ? '' : ' (needs direct printing)'}</span>
      </label>
      {escpos && f.drawerEnabled && (
        <div className="grid max-w-xl gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor={`pin-${loc.id}`}>Drawer pin</Label>
            <select id={`pin-${loc.id}`} className={sel} value={f.drawerPin} onChange={(e) => set({ drawerPin: e.target.value as '2' | '5' })}>
              <option value="2">Pin 2 (most drawers)</option>
              <option value="5">Pin 5</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`on-${loc.id}`}>Pulse on (ms)</Label>
            <Input id={`on-${loc.id}`} inputMode="numeric" value={f.onMs} onChange={(e) => set({ onMs: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`off-${loc.id}`}>Pulse off (ms)</Label>
            <Input id={`off-${loc.id}`} inputMode="numeric" value={f.offMs} onChange={(e) => set({ offMs: e.target.value })} />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-3">Pulse times are 1 to 510 ms. If the drawer does not open, try the other pin first.</p>
        </div>
      )}
      <Button size="sm" onClick={submit} disabled={save.isPending} aria-label={`Save ${loc.name} printer`}>
        {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save printer
      </Button>
    </div>
  );
}

function QrSection({ loc }: { loc: BusinessLocation }) {
  const { toast } = useToast();
  const save = usePatchLocation(loc, 'QR image saved');
  const [qr, setQr] = useState(loc.qr_asset_url ?? '');

  const copy = async () => {
    if (!loc.public_url) return;
    try {
      await navigator.clipboard.writeText(loc.public_url);
      toast({ title: 'Link copied' });
    } catch {
      toast({ title: 'Copy failed: select the link and copy it manually', variant: 'destructive' });
    }
  };
  const saveQr = () => {
    const err = validateQrUrl(qr);
    if (err) return toast({ title: err, variant: 'destructive' });
    save.mutate({ qr_asset_url: qr.trim() });
  };

  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">Ordering link and QR</h4>
      {loc.public_url ? (
        <div className="flex flex-wrap items-center gap-2">
          <code data-testid={`loc-link-${loc.id}`} className="rounded bg-muted px-2 py-1 text-sm break-all">{loc.public_url}</code>
          <Button size="sm" variant="outline" onClick={copy}><Copy className="mr-1 h-4 w-4" />Copy</Button>
          <Button size="sm" variant="outline" asChild>
            <a href={loc.public_url} target="_blank" rel="noreferrer"><ExternalLink className="mr-1 h-4 w-4" />Open</a>
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No public link for this location yet.</p>
      )}
      {loc.qr_asset_url ? (
        <div className="flex flex-wrap items-start gap-3">
          <img src={loc.qr_asset_url} alt={`QR code for ${loc.name}`} className="h-32 w-32 rounded border bg-white p-1" />
          <Button size="sm" variant="outline" asChild>
            <a data-testid={`loc-qr-${loc.id}`} href={loc.qr_asset_url} target="_blank" rel="noreferrer" download>
              <Download className="mr-1 h-4 w-4" />Download QR
            </a>
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No QR image is linked for this location yet.</p>
      )}
      <div className="max-w-xl space-y-1">
        <Label htmlFor={`qr-${loc.id}`}>QR image address</Label>
        <div className="flex gap-2">
          <Input id={`qr-${loc.id}`} placeholder="https://... or /qr/your-location.png" value={qr} onChange={(e) => setQr(e.target.value)} />
          <Button size="sm" variant="outline" onClick={saveQr} disabled={save.isPending} aria-label={`Save ${loc.name} QR address`}>Save</Button>
        </div>
        <p className="text-xs text-muted-foreground">
          The QR image is a static file you host yourself (for example in the customer web app's public folder). Paste its address here, starting with https:// or /.
          The QR should encode the ordering link above.
        </p>
      </div>
    </div>
  );
}

function LocationCard({ loc }: { loc: BusinessLocation }) {
  return (
    <Card data-testid={`location-card-${loc.id}`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><MapPin className="h-5 w-5" /> {loc.name}{!loc.is_active && <span className="text-xs font-normal text-muted-foreground">(inactive)</span>}</CardTitle>
        {loc.address_label && <CardDescription>{loc.address_label}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-6">
        <OnlineSection loc={loc} />
        <PaymentSection loc={loc} />
        <HoursSection loc={loc} />
        <PrinterSection loc={loc} />
        <QrSection loc={loc} />
      </CardContent>
    </Card>
  );
}

export default function LocationsSettingsPage() {
  const q = useLocations();
  if (q.isLoading) return <PageSkeleton />;
  if (q.isError) return <ErrorState message="Could not load locations." onRetry={() => q.refetch()} isRetrying={q.isFetching} />;
  const locations = q.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Locations" description="Online ordering, trading hours, preparation time, printer, cash drawer and QR for each location." />
      {locations.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="no-locations">
          This business has a single location, so there is nothing to configure here.
        </p>
      ) : (
        locations.map((l) => <LocationCard key={l.id} loc={l} />)
      )}
    </div>
  );
}
