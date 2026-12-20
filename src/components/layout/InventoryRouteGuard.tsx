import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useBusinessSettings } from '@/hooks/use-business-settings';
import { isInventoryUiHidden } from './nav-items';

/**
 * Redirects to the dashboard home when this business's Inventory/Stocktake UI
 * is hidden (see INVENTORY_UI_HIDDEN_BUSINESS_CODES in nav-items.ts -- tech
 * debt). Visibility only: no backend behaviour changes. Renders nothing while
 * settings load for a hidden business could flash, so it waits; on a settings
 * error it fails open (the backend remains the real enforcement).
 */
export function InventoryRouteGuard({ children }: { children: ReactNode }) {
  const { data: settings, isLoading } = useBusinessSettings();
  if (isLoading) return null;
  if (isInventoryUiHidden(settings?.business_code)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
