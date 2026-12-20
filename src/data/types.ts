/** Shared types. Coordinates are metres in the model frame: x = east, y = north, z = up. */
import type { DayChanges } from './actions';

/** 'closed': the place's floor is closed by an action (see actions.ts); it counts as free, with data. */
export type DeskState = 'free' | 'used' | 'noshow' | 'walkin' | 'closed' | 'unknown';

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
  /** The parts of the floor and their outlines. */
  wings: { wing: Wing; outline: [number, number][] }[];
}

export interface Manifest {
  building: string;
  note: string;
  floors: FloorInfo[];
  places: Place[];
  /** Lifts, stairs and toilets: closed blocks inside a floor. */
  cores?: { floor: number; outline: [number, number][] }[];
}

export type View = { mode: 'building' } | { mode: 'exploded' } | { mode: 'floor'; level: number };

/**
 * The per-slot view of the data, derived in the app from the fact tables (src/data/derive.ts).
 * For every open day and place: one character per time slot.
 * '0' free · '1' booked and used · '2' booked, not used (no-show) · '3' used without booking · '-' no data
 * 'x' closed (only in a day recalculated with actions)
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
  /**
   * Desk counts per floor for the whole day, lowest floor first (open days only). On a day with `changes` a moved
   * booking covers two desks, so the app takes whole-day figures from the unchanged day.
   */
  floorCounts?: FloorDayCounts[];
  /** Set when the day was recalculated with actions: what they did. */
  changes?: DayChanges;
}

/**
 * Desks of one floor over a whole day, counted from the events, not from the half-hour states: a desk whose sensor
 * delivered nothing has state "no data" all day, but its booking still counts.
 */
export interface FloorDayCounts {
  floor: number;
  /** Desks with a booking. */
  booked: number;
  /** Desks the sensor saw somebody at. */
  used: number;
  /** Booked desks nobody used all day (whole-day no-shows); desks without sensor data are not counted here. */
  bookedUnused: number;
  /** Booked desks whose sensor had a gap that day: nobody knows whether they were used. */
  bookedNoData: number;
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
