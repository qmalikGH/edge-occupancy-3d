/**
 * The data model: a small star schema stored as Parquet files in public/data/ (see docs/DATA_CONTRACT.md).
 * This file is the single source of truth for table names, columns and types. The generator (tools/) writes
 * with it, the app reads with it.
 */
import { parquetReadObjects } from 'hyparquet';

export type ColumnType = 'string' | 'int' | 'bool' | 'date';
export interface ColumnSpec {
  name: string;
  type: ColumnType;
  nullable?: boolean;
}

const col = (name: string, type: ColumnType, nullable = false): ColumnSpec => ({ name, type, nullable });

export const SCHEMA = {
  dim_date: [
    col('date', 'date'), col('weekday', 'string'), col('week', 'int'), col('is_open', 'bool'),
    col('holiday', 'string', true), col('note', 'string', true), col('school_holiday', 'bool'),
  ],
  dim_slot: [col('slot', 'int'), col('start_min', 'int'), col('label', 'string'), col('part_of_day', 'string')],
  dim_floor: [col('floor', 'int'), col('name', 'string'), col('use', 'string'), col('desks', 'int'), col('rooms', 'int')],
  dim_place: [
    col('place_id', 'string'), col('kind', 'string'), col('floor', 'int'), col('wing', 'string'), col('zone', 'string'),
    col('seats', 'int', true), col('team_id', 'string', true),
  ],
  dim_team: [col('team_id', 'string'), col('floor', 'int'), col('zone', 'string'), col('people', 'int'), col('desks', 'int'), col('team_days', 'string')],
  dim_person: [
    col('person_id', 'string'), col('team_id', 'string'), col('booking_habit', 'string'), col('favourite_days', 'string'),
    col('usual_arrival_min', 'int'), col('usual_departure_min', 'int'),
  ],
  fact_booking: [
    col('booking_id', 'int'), col('date', 'date'), col('place_id', 'string'), col('person_id', 'string', true),
    col('start_min', 'int'), col('end_min', 'int'),
  ],
  fact_presence: [col('date', 'date'), col('place_id', 'string'), col('person_id', 'string', true), col('start_min', 'int'), col('end_min', 'int')],
  fact_sensor_gap: [col('date', 'date'), col('place_id', 'string'), col('start_min', 'int'), col('end_min', 'int')],
  fact_cleaning: [col('date', 'date'), col('floor', 'int'), col('crew', 'int'), col('start_min', 'int'), col('end_min', 'int')],
} satisfies Record<string, ColumnSpec[]>;

export type TableName = keyof typeof SCHEMA;
export const TABLE_NAMES = Object.keys(SCHEMA) as TableName[];

// Row types. Dates are ISO strings ("2026-04-07") in memory; times are minutes after midnight.
export interface DateRow { date: string; weekday: string; week: number; is_open: boolean; holiday: string | null; note: string | null; school_holiday: boolean }
export interface SlotRow { slot: number; start_min: number; label: string; part_of_day: string }
export interface FloorRow { floor: number; name: string; use: string; desks: number; rooms: number }
export interface PlaceRow { place_id: string; kind: string; floor: number; wing: string; zone: string; seats: number | null; team_id: string | null }
export interface TeamRow { team_id: string; floor: number; zone: string; people: number; desks: number; team_days: string }
export interface PersonRow { person_id: string; team_id: string; booking_habit: string; favourite_days: string; usual_arrival_min: number; usual_departure_min: number }
export interface BookingRow { booking_id: number; date: string; place_id: string; person_id: string | null; start_min: number; end_min: number }
export interface PresenceRow { date: string; place_id: string; person_id: string | null; start_min: number; end_min: number }
export interface GapRow { date: string; place_id: string; start_min: number; end_min: number }
export interface CleaningRow { date: string; floor: number; crew: number; start_min: number; end_min: number }

export interface Tables {
  dim_date: DateRow[];
  dim_slot: SlotRow[];
  dim_floor: FloorRow[];
  dim_place: PlaceRow[];
  dim_team: TeamRow[];
  dim_person: PersonRow[];
  fact_booking: BookingRow[];
  fact_presence: PresenceRow[];
  fact_sensor_gap: GapRow[];
  fact_cleaning: CleaningRow[];
}

/** meta.json next to the tables. */
export interface DataMeta {
  synthetic: true;
  version: 3;
  seed: number;
  source: string;
  slotMinutes: number;
  /** Rule that turns sensor minutes into a "used" slot. */
  usedRule: string;
  rows: Record<TableName, number>;
}

export const DATA_VERSION = 3;

/** Tables the app needs; the others are for analysis outside the app. */
export const APP_TABLES = ['dim_date', 'dim_slot', 'dim_team', 'dim_place', 'fact_booking', 'fact_presence', 'fact_sensor_gap', 'fact_cleaning'] as const;
export type AppTables = Pick<Tables, (typeof APP_TABLES)[number]>;

const MISSING = 'No occupancy data found (public/data is missing or incomplete). Run "npm run generate" to create it.';

/** Reads one Parquet table from bytes and checks its columns against the schema. */
export async function readTable<T>(name: TableName, bytes: ArrayBuffer): Promise<T[]> {
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  if (String.fromCharCode(...head) !== 'PAR1') throw new Error(MISSING);
  const rows = (await parquetReadObjects({ file: bytes })) as Record<string, unknown>[];
  const spec = SCHEMA[name];
  const first = rows[0];
  if (first) {
    for (const c of spec) if (!(c.name in first)) throw new Error(`Table ${name} has no column "${c.name}". Run "npm run generate".`);
  }
  const dates = spec.filter((c) => c.type === 'date').map((c) => c.name);
  if (dates.length) {
    for (const r of rows) for (const d of dates) if (r[d] instanceof Date) r[d] = (r[d] as Date).toISOString().slice(0, 10);
  }
  return rows as T[];
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error(`Could not reach ${url}.`);
  }
  if (res.status === 404) throw new Error(MISSING);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status}).`);
  return res.arrayBuffer();
}

/** Loads meta.json and the tables the app needs from a folder URL (ending in "/"). */
export async function loadTables(base: string): Promise<{ meta: DataMeta; tables: AppTables }> {
  const metaBytes = await fetchBytes(`${base}meta.json`);
  let meta: DataMeta;
  try {
    meta = JSON.parse(new TextDecoder().decode(metaBytes)) as DataMeta;
  } catch {
    throw new Error(MISSING); // dev servers answer a missing file with index.html
  }
  if (meta.synthetic !== true) throw new Error('The data must be marked as synthetic.');
  if (meta.version !== DATA_VERSION) throw new Error(`Expected data version ${DATA_VERSION}, found ${String(meta.version)}. Run "npm run generate".`);
  const entries = await Promise.all(
    APP_TABLES.map(async (name) => [name, await readTable(name, await fetchBytes(`${base}${name}.parquet`))] as const),
  );
  return { meta, tables: Object.fromEntries(entries) as unknown as AppTables };
}
