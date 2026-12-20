import { describe, it, expect } from 'vitest';
import { isNavItemVisible, navItems, visibleChildren, hasDeliveryAccess, type NavItem } from './nav-items';

const plainItem: NavItem = { to: '/orders', icon: navItems[0].icon, label: 'Orders' };
const whatsappItem: NavItem = { to: '/whatsapp-thing', icon: navItems[0].icon, label: 'WhatsApp thing', requiresWhatsapp: true };
const inventoryItem: NavItem = { to: '/stock', icon: navItems[0].icon, label: 'Stock', requiresInventory: true };
const bothItem: NavItem = {
  to: '/both', icon: navItems[0].icon, label: 'Both', requiresInventory: true, requiresWhatsapp: true,
};

describe('isNavItemVisible — WhatsApp/inventory nav gating predicate', () => {
  it('an ungated item is always visible, settings loaded or not', () => {
    expect(isNavItemVisible(plainItem, undefined)).toBe(true);
    expect(isNavItemVisible(plainItem, { inventory_enabled: false, is_whatsapp_enabled: false })).toBe(true);
  });

  it('a requiresWhatsapp item is hidden while settings have not loaded yet', () => {
    expect(isNavItemVisible(whatsappItem, undefined)).toBe(false);
  });

  it('a requiresWhatsapp item is hidden for a POS-only tenant (is_whatsapp_enabled === false)', () => {
    expect(isNavItemVisible(whatsappItem, { is_whatsapp_enabled: false })).toBe(false);
  });

  it('a requiresWhatsapp item is visible once is_whatsapp_enabled is true', () => {
    expect(isNavItemVisible(whatsappItem, { is_whatsapp_enabled: true })).toBe(true);
  });

  it('requiresInventory gating still behaves exactly as before (regression guard)', () => {
    expect(isNavItemVisible(inventoryItem, undefined)).toBe(false);
    expect(isNavItemVisible(inventoryItem, { inventory_enabled: false })).toBe(false);
    expect(isNavItemVisible(inventoryItem, { inventory_enabled: true })).toBe(true);
  });

  it('an item requiring both flags needs both to be true', () => {
    expect(isNavItemVisible(bothItem, { inventory_enabled: true, is_whatsapp_enabled: false })).toBe(false);
    expect(isNavItemVisible(bothItem, { inventory_enabled: false, is_whatsapp_enabled: true })).toBe(false);
    expect(isNavItemVisible(bothItem, { inventory_enabled: true, is_whatsapp_enabled: true })).toBe(true);
  });

  // UI V2.1 (A6) moved WhatsApp from a top-level item to a child of the
  // Settings group, so these two flatten one level to find it.
  const allItems = navItems.flatMap((item) => [item, ...(item.children ?? [])]);

  it('the WhatsApp Connect nav item is gated on requiresWhatsapp (added for the Embedded Signup UI)', () => {
    const whatsappConnect = allItems.find((item) => item.to === '/settings/whatsapp');
    expect(whatsappConnect?.requiresWhatsapp).toBe(true);
  });

  it('no nav item other than WhatsApp Connect requires WhatsApp today (documents current state, not a design constraint)', () => {
    const gated = allItems.filter((item) => item.requiresWhatsapp);
    expect(gated.map((item) => item.to)).toEqual(['/settings/whatsapp']);
  });

  // Loyalty entitlement (migration 0051, Business.loyalty_enabled,
  // KNOWN_BUGS.md BUG-0107) — closes the gap where a POS-only plan could
  // previously self-enable Loyalty via LoyaltyProgram.is_enabled alone.
  it('a requiresLoyalty item is hidden until loyalty_enabled is true', () => {
    const loyaltyItem: NavItem = {
      to: '/loyalty', icon: navItems[0].icon, label: 'Loyalty', requiresLoyalty: true,
    };
    expect(isNavItemVisible(loyaltyItem, undefined)).toBe(false);
    expect(isNavItemVisible(loyaltyItem, { loyalty_enabled: false })).toBe(false);
    expect(isNavItemVisible(loyaltyItem, { loyalty_enabled: true })).toBe(true);
  });

  it('the Loyalty nav item is gated on requiresLoyalty', () => {
    const loyalty = navItems.find((item) => item.to === '/loyalty');
    expect(loyalty?.requiresLoyalty).toBe(true);
  });
});

describe('UI V2.1 consolidation (A2-A6)', () => {
  it('no nav item appears twice at the top level', () => {
    const tos = navItems.map((item) => item.to);
    expect(new Set(tos).size).toBe(tos.length);
  });

  it('Delivery Orders is ONE top-level item (not two), and the old separate "Delivery Platforms" entry no longer exists at the top level', () => {
    // UI V2.1 follow-up (Part C4) superseded this item's original A4
    // "always visible" design -- it is now gated on requiresDeliveryAccess
    // (see the dedicated "Delivery Orders visibility" describe block below
    // for the full OR-combined entitlement behaviour).
    const deliveryOrders = navItems.find((item) => item.label === 'Delivery Orders');
    expect(deliveryOrders?.to).toBe('/delivery-orders');

    expect(navItems.find((item) => item.label === 'Delivery Platforms')).toBeUndefined();
    expect(navItems.find((item) => item.to === '/settings/delivery')).toBeUndefined();
  });

  it('Inventory is consolidated into one hub item (plus Stocktake, which stays top-level) — the other 6 former standalone inventory routes are gone from the top level', () => {
    const inventory = navItems.find((item) => item.label === 'Inventory');
    expect(inventory?.to).toBe('/stock');
    expect(inventory?.requiresInventory).toBe(true);

    const stocktake = navItems.find((item) => item.label === 'Stocktake');
    expect(stocktake?.to).toBe('/stocktake');
    expect(stocktake?.requiresInventory).toBe(true);

    for (const removedLabel of ['Ingredients', 'Suppliers', 'Opening Stock', 'Recipes', 'Variance', 'Wastage']) {
      expect(navItems.find((item) => item.label === removedLabel)).toBeUndefined();
    }
  });

  it('Inventory and Stocktake are both hidden together when inventory is off or unknown, and both appear once it is on', () => {
    const inventory = navItems.find((item) => item.label === 'Inventory')!;
    const stocktake = navItems.find((item) => item.label === 'Stocktake')!;
    expect(isNavItemVisible(inventory, undefined)).toBe(false);
    expect(isNavItemVisible(stocktake, undefined)).toBe(false);
    expect(isNavItemVisible(inventory, { inventory_enabled: false })).toBe(false);
    expect(isNavItemVisible(stocktake, { inventory_enabled: false })).toBe(false);
    expect(isNavItemVisible(inventory, { inventory_enabled: true })).toBe(true);
    expect(isNavItemVisible(stocktake, { inventory_enabled: true })).toBe(true);
  });

  it('Settings is a single expandable group, not 8 flat top-level items, and Billing is removed from the nav entirely', () => {
    const settings = navItems.find((item) => item.to === '/settings');
    expect(settings?.children).toBeDefined();
    expect(settings!.children!.length).toBe(8);

    expect(navItems.find((item) => item.label === 'Billing')).toBeUndefined();
    const allLabels = navItems.flatMap((item) => [item.label, ...(item.children ?? []).map((c) => c.label)]);
    expect(allLabels).not.toContain('Billing');
  });

  it('the Settings group\'s children are General/Setup/Import/Branding/Receipts/WhatsApp/Exports, in that order', () => {
    const settings = navItems.find((item) => item.to === '/settings')!;
    expect(settings.children!.map((c) => c.label)).toEqual([
      'General', 'Setup', 'Import', 'Locations', 'Branding', 'Receipts', 'WhatsApp', 'Exports',
    ]);
  });

  it('Locations (multi-location POS) is hidden unless the tenant has locations, so single-location tenants see no change', () => {
    const settings = navItems.find((item) => item.to === '/settings')!;
    const loc = settings.children!.find((c) => c.to === '/settings/locations')!;
    expect(isNavItemVisible(loc, undefined)).toBe(false);
    expect(isNavItemVisible(loc, { has_locations: false })).toBe(false);
    expect(isNavItemVisible(loc, { has_locations: true })).toBe(true);
  });

  it('Setup is permanently reachable under Settings regardless of ready_to_trade — only the top-level shortcut is conditional', () => {
    const settings = navItems.find((item) => item.to === '/settings')!;
    const setupChild = settings.children!.find((c) => c.to === '/setup')!;
    expect(isNavItemVisible(setupChild, { ready_to_trade: true })).toBe(true);
    expect(isNavItemVisible(setupChild, { ready_to_trade: false })).toBe(true);
    expect(isNavItemVisible(setupChild, undefined)).toBe(true);
  });

  it('the top-level Setup shortcut is visible only while ready_to_trade is positively known to be false — hidden once true, and hidden while unknown (no flash)', () => {
    const setupShortcut = navItems.find((item) => item.to === '/setup' && !item.children)!;
    expect(setupShortcut.requiresSetupIncomplete).toBe(true);
    expect(isNavItemVisible(setupShortcut, undefined)).toBe(false);
    expect(isNavItemVisible(setupShortcut, { ready_to_trade: true })).toBe(false);
    expect(isNavItemVisible(setupShortcut, { ready_to_trade: false })).toBe(true);
  });

  it('visibleChildren hides only the entitlement-gated WhatsApp child when WhatsApp is off, keeping the rest of the Settings group', () => {
    const settings = navItems.find((item) => item.to === '/settings')!;
    const kids = visibleChildren(settings, { is_whatsapp_enabled: false });
    expect(kids.map((c) => c.label)).toEqual(['General', 'Setup', 'Import', 'Branding', 'Receipts', 'Exports']);
  });

  it('visibleChildren shows every Settings child once WhatsApp is on', () => {
    const settings = navItems.find((item) => item.to === '/settings')!;
    const kids = visibleChildren(settings, { is_whatsapp_enabled: true });
    expect(kids.map((c) => c.label)).toEqual([
      'General', 'Setup', 'Import', 'Branding', 'Receipts', 'WhatsApp', 'Exports',
    ]);
  });

  // 2026-12: 'Online Ordering' added deliberately right after Orders (public storefront module).
  it('the final top-level nav order matches the brief: Dashboard, (Setup), Orders, Online Ordering, Menu, Specials, (Loyalty), Customers, Staff, Till, Delivery Orders, (Inventory), (Stocktake), Analytics, Settings', () => {
    expect(navItems.map((item) => item.label)).toEqual([
      'Dashboard', 'Setup', 'Orders', 'Online Ordering', 'Menu', 'Specials', 'Loyalty', 'Customers', 'Staff', 'Till',
      'Delivery Orders', 'Inventory', 'Stocktake', 'Analytics', 'Settings',
    ]);
  });
});

describe('Customers nav item (WhatsApp-only subscription support, 2026-10) — closes a gap for every tenant', () => {
  it('Customers is a top-level item at /customers, deliberately ungated (no requires* flag — visible to every tenant)', () => {
    const customers = navItems.find((item) => item.label === 'Customers')!;
    expect(customers.to).toBe('/customers');
    expect(customers.requiresInventory).toBeUndefined();
    expect(customers.requiresWhatsapp).toBeUndefined();
    expect(customers.requiresLoyalty).toBeUndefined();
    expect(customers.requiresDeliveryAccess).toBeUndefined();
    expect(customers.requiresPos).toBeUndefined();
    expect(isNavItemVisible(customers, undefined)).toBe(true);
    expect(isNavItemVisible(customers, { pos_enabled: false, is_whatsapp_enabled: false })).toBe(true);
  });
});

describe('Till visibility — requiresPos (WhatsApp-only subscription support, 2026-10)', () => {
  const till = navItems.find((item) => item.label === 'Till')!;

  it('requiresPos is set on the Till item', () => {
    expect(till.requiresPos).toBe(true);
  });

  it('is visible while pos_enabled is unknown (settings not loaded yet) — opposite default from every other gate', () => {
    expect(isNavItemVisible(till, undefined)).toBe(true);
  });

  it('is visible while pos_enabled is true', () => {
    expect(isNavItemVisible(till, { pos_enabled: true })).toBe(true);
  });

  it('is hidden only once pos_enabled is positively known to be false', () => {
    expect(isNavItemVisible(till, { pos_enabled: false })).toBe(false);
  });

  it('a plain requiresPos item behaves the same way as Till (regression guard, independent of the real nav item)', () => {
    const posItem: NavItem = { to: '/pos-thing', icon: navItems[0].icon, label: 'POS thing', requiresPos: true };
    expect(isNavItemVisible(posItem, undefined)).toBe(true);
    expect(isNavItemVisible(posItem, { pos_enabled: true })).toBe(true);
    expect(isNavItemVisible(posItem, { pos_enabled: false })).toBe(false);
  });
});

describe('Delivery Orders visibility — two independent entitlements, OR-combined (follow-up Part C4)', () => {
  const deliveryOrders = navItems.find((item) => item.label === 'Delivery Orders')!;

  it('requiresDeliveryAccess is set on the Delivery Orders item', () => {
    expect(deliveryOrders.requiresDeliveryAccess).toBe(true);
  });

  it('hasDeliveryAccess is false when both entitlements are off or unknown', () => {
    expect(hasDeliveryAccess(undefined)).toBe(false);
    expect(hasDeliveryAccess({ delivery_platforms_enabled: false, delivery_reconciliation_enabled: false })).toBe(false);
  });

  it('hasDeliveryAccess is true when reconciliation only is on', () => {
    expect(hasDeliveryAccess({ delivery_platforms_enabled: false, delivery_reconciliation_enabled: true })).toBe(true);
  });

  it('hasDeliveryAccess is true when platforms only is on', () => {
    expect(hasDeliveryAccess({ delivery_platforms_enabled: true, delivery_reconciliation_enabled: false })).toBe(true);
  });

  it('hasDeliveryAccess is true when both are on', () => {
    expect(hasDeliveryAccess({ delivery_platforms_enabled: true, delivery_reconciliation_enabled: true })).toBe(true);
  });

  it('both off or unknown: Delivery Orders is hidden', () => {
    expect(isNavItemVisible(deliveryOrders, undefined)).toBe(false);
    expect(isNavItemVisible(deliveryOrders, { has_delivery_access: false })).toBe(false);
  });

  it('reconciliation=true, platforms=false: Delivery Orders is visible', () => {
    expect(isNavItemVisible(deliveryOrders, { has_delivery_access: hasDeliveryAccess({ delivery_reconciliation_enabled: true, delivery_platforms_enabled: false }) })).toBe(true);
  });

  it('reconciliation=false, platforms=true: Delivery Orders is visible', () => {
    expect(isNavItemVisible(deliveryOrders, { has_delivery_access: hasDeliveryAccess({ delivery_reconciliation_enabled: false, delivery_platforms_enabled: true }) })).toBe(true);
  });

  it('both=true: Delivery Orders is visible', () => {
    expect(isNavItemVisible(deliveryOrders, { has_delivery_access: hasDeliveryAccess({ delivery_reconciliation_enabled: true, delivery_platforms_enabled: true }) })).toBe(true);
  });
});

describe('Ai-CHA inventory UI hiding (business-code keyed, visibility only)', () => {
  const inv = navItems.find((i) => i.to === '/stock')!;
  const st = navItems.find((i) => i.to === '/stocktake')!;
  it('hides Inventory and Stocktake for AI-CHA even with inventory enabled', () => {
    expect(isNavItemVisible(inv, { inventory_enabled: true, business_code: 'AI-CHA' })).toBe(false);
    expect(isNavItemVisible(st, { inventory_enabled: true, business_code: 'AI-CHA' })).toBe(false);
  });
  it('leaves other businesses unchanged', () => {
    expect(isNavItemVisible(inv, { inventory_enabled: true, business_code: 'ABC123' })).toBe(true);
    expect(isNavItemVisible(st, { inventory_enabled: true })).toBe(true);
  });
});
