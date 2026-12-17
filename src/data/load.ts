import { type DayDeriver, deriveOccupancy, makeDayDeriver } from './derive';
import { loadTables } from './tables';
import type { Manifest, Occupancy } from './types';

/**
 * Loads the tables from public/data/ and derives the per-slot view for the places of the catalogue. Also returns a
 * deriver for single days, to swap in a day recalculated with actions (see whatIf.ts).
 */
export async function loadOccupancy(base: string, manifest: Manifest): Promise<{ occupancy: Occupancy; deriveDay: DayDeriver }> {
  const { meta, tables } = await loadTables(base);
  const ids = manifest.places.map((p) => p.id);
  return {
    occupancy: deriveOccupancy(tables, ids, meta.slotMinutes),
    deriveDay: makeDayDeriver(tables.dim_slot, tables.dim_place, ids, meta.slotMinutes),
  };
}
