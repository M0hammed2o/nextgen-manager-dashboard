import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Loader2, MapPin } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useLocations, type BusinessLocation, type LocationHours, type PrinterProfile } from '@/lib/locations';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState, PageHeader, PageSkeleton } from '@/components/shared/PageComponents';
import { HoursEditor, DAYS } from '@/pages/OnlineOrderingPage';
import { useToast } from '@/hooks/use-toast';

type Connection = NonNullable<PrinterProfile['connection']>;

export function buildLocationPatch(form: {
  useBusinessHours: boolean;
  hours: LocationHours;
  prep: string;
  printer: { printer_name: string; connection: Connection | ''; ip_address: string; paper_width_mm: '58' | '80' | ''; auto_print_kitchen: boolean };
}): { error: string } | { body: Record<string, unknown> } {
  const body: Record<string, unknown> = {};
  const prepTxt = form.prep.trim();
  if (prepTxt === '') body.prep_minutes = null;
  else {
    const prep = Number(prepTxt);
    if (!Number.isInteger(prep) || prep < 1 || prep > 240) return { error: 'Preparation time must be 1 to 240 minutes' };
    body.prep_minutes = prep;
  }
  body.hours = form.useBusinessHours ? null : Object.fromEntries(DAYS.map((d) => [d, form.hours[d] ?? null]));
  const p = form.printer;
  if (p.connection === 'network' && p.ip_address.trim() && !/^[0-9a-zA-Z.:\-]+$/.test(p.ip_address.trim())) {
    return { error: 'Printer address looks invalid' };
  }
  const profile: PrinterProfile = {};
  if (p.printer_name.trim()) profile.printer_name = p.printer_name.trim();
  if (p.connection) profile.connection = p.connection;
  if (p.connection === 'network' && p.ip_address.trim()) profile.ip_address = p.ip_address.trim();
  if (p.paper_width_mm) profile.paper_width_mm = Number(p.paper_width_mm) as 58 | 80;
  profile.auto_print_kitchen = p.auto_print_kitchen;
  body.printer_profile = profile;
  return { body };
}

function LocationCard({ loc }: { loc: BusinessLocation }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const pp = loc.printer_profile ?? {};
  const [form, setForm] = useState({
    useBusinessHours: loc.hours == null,
    hours: (loc.hours ?? {}) as LocationHours,
    prep: loc.prep_minutes != null ? String(loc.prep_minutes) : '',
    printer: {
      printer_name: pp.printer_name ?? '',
      connection: (pp.connection ?? '') as Connection | '',
      ip_address: pp.ip_address ?? '',
      paper_width_mm: pp.paper_width_mm ? (String(pp.paper_width_mm) as '58' | '80') : ('' as const),
      auto_print_kitchen: !!pp.auto_print_kitchen,
    },
  });

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiClient.patch<BusinessLocation>(`/v1/business/locations/${loc.id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['locations'] });
      toast({ title: `${loc.name} saved` });
    },
    onError: (e: Error) => toast({ title: 'Could not save', description: e.message, variant: 'destructive' }),
  });

  const copy = async () => {
    if (!loc.public_url) return;
    try {
      await navigator.clipboard.writeText(loc.public_url);
      toast({ title: 'Link copied' });
    } catch {
      toast({ title: 'Copy failed: select the link and copy it manually', variant: 'destructive' });
    }
  };

  const submit = () => {
    const r = buildLocationPatch(form);
    if ('error' in r) {
      toast({ title: r.error, variant: 'destructive' });
      return;
    }
    save.mutate(r.body);
  };

  const setPrinter = (patch: Partial<typeof form.printer>) => setForm({ ...form, printer: { ...form.printer, ...patch } });

  return (
    <Card data-testid={`location-card-${loc.id}`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><MapPin className="h-5 w-5" /> {loc.name}{!loc.is_active && <span className="text-xs font-normal text-muted-foreground">(inactive)</span>}</CardTitle>
        {loc.address_label && <CardDescription>{loc.address_label}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-3">
            <Switch aria-label={`${loc.name} online ordering`} checked={loc.online_enabled} disabled={save.isPending}
              onCheckedChange={(v) => save.mutate({ online_enabled: v })} />
            <span className="text-sm font-medium">Online ordering {loc.online_enabled ? 'on' : 'off'}</span>
          </label>
          <label className="flex items-center gap-3">
            <Switch aria-label={`${loc.name} pause`} checked={loc.online_paused} disabled={save.isPending || !loc.online_enabled}
              onCheckedChange={(v) => save.mutate({ online_paused: v })} />
            <span className="text-sm font-medium">Pause new online orders</span>
          </label>
        </div>

        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Trading hours</h4>
          <label className="flex items-center gap-3">
            <Switch aria-label={`${loc.name} use business hours`} checked={form.useBusinessHours}
              onCheckedChange={(v) => setForm({ ...form, useBusinessHours: v })} />
            <span className="text-sm">Use my normal business hours</span>
          </label>
          {!form.useBusinessHours && <HoursEditor value={form.hours} onChange={(h) => setForm({ ...form, hours: h })} />}
        </div>

        <div className="max-w-xs space-y-1">
          <Label htmlFor={`prep-${loc.id}`}>Preparation time (minutes)</Label>
          <Input id={`prep-${loc.id}`} inputMode="numeric" placeholder="Business default" value={form.prep}
            onChange={(e) => setForm({ ...form, prep: e.target.value })} />
        </div>

        <div className="space-y-3">
          <div>
            <h4 className="text-sm font-semibold">Printer</h4>
            <p className="text-xs text-muted-foreground">Saved for this location. Printing itself is set up separately.</p>
          </div>
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`pn-${loc.id}`}>Printer name</Label>
              <Input id={`pn-${loc.id}`} value={form.printer.printer_name} onChange={(e) => setPrinter({ printer_name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`pc-${loc.id}`}>Connection</Label>
              <select id={`pc-${loc.id}`} className="w-full rounded border bg-background px-2 py-2 text-sm" value={form.printer.connection}
                onChange={(e) => setPrinter({ connection: e.target.value as Connection | '' })}>
                <option value="">Not set</option>
                <option value="network">Network</option>
                <option value="usb">USB</option>
                <option value="bluetooth">Bluetooth</option>
              </select>
            </div>
            {form.printer.connection === 'network' && (
              <div className="space-y-1">
                <Label htmlFor={`pi-${loc.id}`}>IP address</Label>
                <Input id={`pi-${loc.id}`} value={form.printer.ip_address} onChange={(e) => setPrinter({ ip_address: e.target.value })} />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor={`pw-${loc.id}`}>Paper width</Label>
              <select id={`pw-${loc.id}`} className="w-full rounded border bg-background px-2 py-2 text-sm" value={form.printer.paper_width_mm}
                onChange={(e) => setPrinter({ paper_width_mm: e.target.value as '58' | '80' | '' })}>
                <option value="">Not set</option>
                <option value="58">58 mm</option>
                <option value="80">80 mm</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-3">
            <Switch aria-label={`${loc.name} auto print kitchen`} checked={form.printer.auto_print_kitchen}
              onCheckedChange={(v) => setPrinter({ auto_print_kitchen: v })} />
            <span className="text-sm">Print kitchen tickets automatically</span>
          </label>
        </div>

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
            <p className="text-sm text-muted-foreground">No QR image has been uploaded for this location.</p>
          )}
        </div>

        <Button onClick={submit} disabled={save.isPending}>
          {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
        </Button>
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
      <PageHeader title="Locations" description="Hours, online ordering, preparation time and printer for each location." />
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
