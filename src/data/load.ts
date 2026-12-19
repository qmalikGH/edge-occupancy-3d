import type { FiguresFile } from './allDays';
import { type DayDeriver, deriveOccupancy, makeDayDeriver } from './derive';
import { type EnergyFile, parseEnergy } from './energyFile';
import { DISTURBANCE_IDS, type DisturbanceId, disturbanceOn } from './disturbances';
import { floorDemand, officeFloors } from './floorsNeeded';
import { type DisturbedRecordings, parseDisturbed, parseRecordings, type Recordings } from './recordings';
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

async function json(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, signal && { signal });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

export interface RunFiles {
  /** Null when the file is missing or damaged: the app then has no "AI" column and says so. */
  recordings: Recordings | null;
  /** Null when the file is missing: no view over all days. */
  figures: FiguresFile | null;
  /** Null when the file is missing, damaged or outdated: no spread of the AI's electricity and none over all days. */
  energy: EnergyFile | null;
}

const openDays = (occupancy: Occupancy) => occupancy.days.filter((d) => !d.closed).map((d) => d.date);

/** The recorded runs of the AI operator and the figures of the other runs on all days. Never fails: the app works without. */
export async function loadRunFiles(base: string, occupancy: Occupancy): Promise<RunFiles> {
  const open = openDays(occupancy);
  const [recordings, figures, energy] = await Promise.all([
    json(`${base}ai-runs.json`).then((x) => parseRecordings(x, officeFloors(occupancy), open)).catch((e: Error) => {
      console.warn(`No AI recordings. ${e.message}`);
      return null;
    }),
    json(`${base}data/run-figures.json`).then((x) => {
      const file = x as FiguresFile;
      for (const days of [file.days, ...DISTURBANCE_IDS.map((id) => file.disturbances?.[id])]) {
        if (!open.every((date) => days?.[date]?.open && days[date]?.rule)) throw new Error('not complete');
      }
      return file;
    }).catch((e: Error) => {
      console.warn(`No figures over all days. ${e.message}`);
      return null;
    }),
    json(`${base}energy.json`).then((x) => parseEnergy(x, open)).catch((e: Error) => {
      console.warn(`No electricity of all runs. ${e.message}`);
      return null;
    }),
  ]);
  return { recordings, figures, energy };
}

/** The app waits for these recordings before it shows the disturbance, so not for ever. */
const LONGEST_WAIT_MS = 10_000;

/**
 * The AI's recordings of the days with a disturbance, loaded when the visitor picks it. They go on from `recordings`.
 * Null when the file is missing, damaged or does not come: the disturbance then works without the "AI" column.
 */
export async function loadDisturbed(base: string, id: DisturbanceId, recordings: Recordings, occupancy: Occupancy): Promise<DisturbedRecordings | null> {
  const office = officeFloors(occupancy);
  try {
    return parseDisturbed(await json(`${base}ai-runs-${id}.json`, AbortSignal.timeout(LONGEST_WAIT_MS)), id, recordings, (date) => disturbanceOn(id, floorDemand(occupancy, date, office)), office, openDays(occupancy));
  } catch (e) {
    console.warn(`No AI recordings with a disturbance. ${(e as Error).message}`);
    return null;
  }
}
