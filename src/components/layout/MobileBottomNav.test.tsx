import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

let settings: Record<string, unknown> = {};
vi.mock('@/hooks/use-business-settings', () => ({ useBusinessSettings: () => ({ data: settings }) }));

import { MobileBottomNav } from './MobileBottomNav';

const renderNav = () => render(<MemoryRouter><MobileBottomNav onOpenMore={() => {}} /></MemoryRouter>);

describe('MobileBottomNav fifth slot', () => {
  it('shows Stock for an inventory tenant', () => {
    settings = { inventory_enabled: true, business_code: 'MOCHACHOS' };
    renderNav();
    expect(screen.getByText('Stock')).toBeTruthy();
    expect(screen.queryByText('Menu', { selector: 'span' })).toBeNull();
  });

  it('shows Menu instead of Stock for AI-CHA even with inventory on', () => {
    settings = { inventory_enabled: true, business_code: 'AI-CHA' };
    renderNav();
    expect(screen.queryByText('Stock')).toBeNull();
    expect(screen.getAllByText('Menu').length).toBeGreaterThan(0);
  });
});
