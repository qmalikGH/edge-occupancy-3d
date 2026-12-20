import type { FloorInfo, Manifest, Place, Wing } from './types';

/**
 * The model pipeline (model/Skripte/layout.py) writes manifest.json with German keys.
 * This loader is the only place that knows them.
 */
interface RawFloor {
  ebene: number; nutzung: string; z_unten: number; z_oben: number; z_boden: number; tische: number; raeume: number;
  teile: ('West' | 'Sued' | 'Ost')[]; umrisse: [number, number][][];
}
interface RawPlace { id: string; art: 'tisch' | 'raum'; ebene: number; fluegel: 'W' | 'S' | 'O'; zone: string; mitte: [number, number]; umriss: [number, number][]; z: number; plaetze?: number }
interface RawManifest { gebaeude: string; hinweis: string; etagen: RawFloor[]; plaetze: RawPlace[]; kerne?: { ebene: number; umriss: [number, number][] }[] }

const USE: Record<string, string> = {
  'Empfang, Restaurant, Konferenz': 'Reception, restaurant, conference',
  'Konferenz und Schulung': 'Conference and training',
  Buero: 'Office',
};

const wing = (w: RawPlace['fluegel']): Wing => (w === 'O' ? 'E' : w);
const PART: Record<RawFloor['teile'][number], Wing> = { West: 'W', Sued: 'S', Ost: 'E' };

export async function loadManifest(url: string): Promise<Manifest> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  return parseManifest(await res.json());
}

/** Maps the raw catalogue (German keys) to the English types. Also used by the generator in tools/. */
export function parseManifest(json: unknown): Manifest {
  const raw = json as RawManifest;
  const floors: FloorInfo[] = raw.etagen.map((e) => ({
    level: e.ebene,
    name: e.ebene === 0 ? 'Ground floor' : `Level ${e.ebene}`,
    use: USE[e.nutzung] ?? e.nutzung,
    zBottom: e.z_unten,
    zTop: e.z_oben,
    zFloor: e.z_boden,
    desks: e.tische,
    rooms: e.raeume,
    wings: e.teile.map((part, i) => ({ wing: PART[part], outline: e.umrisse[i] ?? [] })),
  }));
  const places: Place[] = raw.plaetze.map((p) => ({
    id: p.id,
    kind: p.art === 'tisch' ? 'desk' : 'room',
    floor: p.ebene,
    wing: wing(p.fluegel),
    zone: p.zone.replace(/^O/, 'E'),
    center: p.mitte,
    outline: p.umriss,
    z: p.z,
    seats: p.plaetze,
  }));
  return { building: 'The Edge, Amsterdam (model)', note: raw.hinweis, floors, places, cores: (raw.kerne ?? []).map((k) => ({ floor: k.ebene, outline: k.umriss })) };
}
