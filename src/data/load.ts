import { deriveOccupancy } from './derive';
import { loadTables } from './tables';
import type { Manifest, Occupancy } from './types';

/** Loads the tables from public/data/ and derives the per-slot view for the places of the catalogue. */
export async function loadOccupancy(base: string, manifest: Manifest): Promise<Occupancy> {
  const { meta, tables } = await loadTables(base);
  return deriveOccupancy(tables, manifest.places.map((p) => p.id), meta.slotMinutes);
}
