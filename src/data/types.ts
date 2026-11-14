/** Shared types. Coordinates are metres in the model frame: x = east, y = north, z = up. */

export type DeskState = 'free' | 'used' | 'noshow' | 'walkin' | 'unknown';

export type Wing = 'W' | 'S' | 'E';

export interface Place {
  id: string;
  kind: 'desk' | 'room';
  floor: number;
  wing: Wing;
  /** Neighbourhood along the wing, e.g. "W2". Used later to simulate teams. */
  zone: string;
  center: [number, number];
  /** Four corners; p0→p1 runs along the wing, p0→p3 across it. */
  outline: [number, number][];
  /** Top of the finished floor. */
  z: number;
  seats?: number;
}

export interface FloorInfo {
  level: number;
  name: string;
  use: string;
  zBottom: number;
  zTop: number;
  zFloor: number;
  desks: number;
  rooms: number;
}

export interface Manifest {
  building: string;
  note: string;
  floors: FloorInfo[];
  places: Place[];
}

export type View = { mode: 'building' } | { mode: 'exploded' } | { mode: 'floor'; level: number };

/**
 * The per-slot view of the data, derived in the app from the fact tables (src/data/derive.ts).
 * For every open day and place: one character per time slot.
 * '0' free · '1' booked and used · '2' booked, not used (no-show) · '3' used without booking · '-' no data
 */
export interface OccupancyDay {
  date: string; // ISO date
  label: string; // "Mon" … "Fri"
  /** Set when the building is closed (public holiday). Such a day has no states. */
  closed?: string;
  /** Something special about an open day, e.g. "School holiday". */
  note?: string;
  /** One string per place, in the order of `places`. */
  states?: string[];
}

export interface TeamInfo {
  id: string; // "<floor>-<zone>", e.g. "5-W2"
  floor: number;
  zone: string;
  people: number;
  desks: number;
  anchorDays: string[]; // e.g. ["Tue", "Thu"]
}

export interface Occupancy {
  synthetic: true;
  slots: string[]; // label of each slot, e.g. "08:00"
  slotStarts: number[]; // minutes after midnight
  slotMinutes: number;
  places: string[];
  /** Place id → position in `places` (and in each day's `states`). */
  index: Map<string, number>;
  teams: TeamInfo[];
  days: OccupancyDay[];
  /** Cleaning rounds per day (same order as `days`). */
  cleaning: { floor: number; crew: number; start_min: number; end_min: number }[][];
}
