import { useLocationFilter } from '@/lib/locations';

/**
 * "All locations / <each location>" selector. Renders nothing for tenants
 * with no locations, so single-location businesses see no change.
 */
export function LocationFilter({ className }: { className?: string }) {
  const { locations, locationId, setLocationId } = useLocationFilter();
  if (locations.length === 0) return null;
  return (
    <select
      aria-label="Location"
      data-testid="location-filter"
      className={`rounded border bg-background px-2 py-1.5 text-sm ${className ?? ''}`}
      value={locationId ?? ''}
      onChange={(e) => setLocationId(e.target.value || null)}
    >
      <option value="">All locations</option>
      {locations.map((l) => (
        <option key={l.id} value={l.id}>{l.name}{l.is_active ? '' : ' (inactive)'}</option>
      ))}
    </select>
  );
}
