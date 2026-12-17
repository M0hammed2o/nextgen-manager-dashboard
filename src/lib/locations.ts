import { useCallback, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';

/** Opening hours, same shape as the business hours JSON. */
export type LocationDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type LocationHours = Partial<Record<LocationDay, { open: string; close: string } | null>>;

export type OnlineMode = 'open' | 'paused' | 'closed';

export interface PrinterDrawer {
  enabled: boolean;
  pin: 2 | 5;
  on_ms: number;
  off_ms: number;
}

export interface PrinterProfile {
  protocol?: 'browser' | 'escpos';
  paper_width_mm?: 58 | 80;
  cutter?: boolean;
  /** Name of a profile in the print bridge config. */
  bridge_printer?: string;
  drawer?: PrinterDrawer;
  // Older keys: still accepted by the API and preserved untouched on save.
  printer_name?: string;
  connection?: 'network' | 'usb' | 'bluetooth' | 'browser';
  ip_address?: string;
  auto_print_kitchen?: boolean;
  [k: string]: unknown;
}

export interface BusinessLocation {
  id: string;
  slug: string;
  name: string;
  address_label: string | null;
  is_active: boolean;
  online_enabled: boolean;
  online_paused: boolean;
  /** Derived by the API: closed | paused | open. */
  online_mode?: OnlineMode;
  hours: LocationHours | null;
  prep_minutes: number | null;
  sort_order: number;
  printer_profile: PrinterProfile | null;
  qr_asset_url: string | null;
  public_url: string | null;
  /** null = follow the business setting (docs/AICHA_MANAGER_API.md section 6). */
  online_payment_enabled?: boolean | null;
  online_payment_provider?: string | null;
  support_phone?: string | null;
  support_whatsapp?: string | null;
  support_email?: string | null;
}

export interface LocationSalesRow {
  location_id: string | null;
  location_name: string;
  online_orders: number;
  online_revenue_cents: number;
  in_person_orders: number;
  in_person_revenue_cents: number;
  total_orders: number;
  total_revenue_cents: number;
}

/** Append `location_id` to a path only when a location is selected. */
export function withLocation(path: string, locationId: string | null | undefined): string {
  if (!locationId) return path;
  return `${path}${path.includes('?') ? '&' : '?'}location_id=${encodeURIComponent(locationId)}`;
}

// ── Selected-location store (localStorage-backed, shared by every page) ──
const STORAGE_KEY = 'nextgen.manager.location_filter';
const listeners = new Set<() => void>();

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

let current: string | null = readStored();

export function setStoredLocation(id: string | null) {
  current = id;
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable: keep in memory only */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useLocations() {
  return useQuery({
    queryKey: ['locations'],
    queryFn: async () => {
      const res = await apiClient.get<BusinessLocation[]>('/v1/business/locations');
      return Array.isArray(res) ? res : [];
    },
  });
}

/**
 * The shared location filter. `locations` is empty for single-location
 * tenants, in which case `locationId` is always null and no page changes.
 * A stored id that no longer exists is ignored.
 */
export function useLocationFilter() {
  const q = useLocations();
  const stored = useSyncExternalStore(subscribe, () => current, () => null);
  const locations = q.data ?? [];
  const locationId = stored && locations.some((l) => l.id === stored) ? stored : null;
  const setLocationId = useCallback((id: string | null) => setStoredLocation(id), []);
  return { locations, locationId, setLocationId, hasLocations: locations.length > 0 };
}

export interface CashMovementRow {
  id: string;
  till_session_id: string;
  register_name: string | null;
  location_id: string | null;
  location_name: string | null;
  kind: 'CASH_IN' | 'CASH_OUT' | 'DRAWER_OPEN';
  amount_cents: number;
  reason: string | null;
  created_by_user_id: string | null;
  created_by_name: string | null;
  created_at: string;
}
