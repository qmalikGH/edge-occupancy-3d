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
 * Occupancy contract (see docs/DATA_CONTRACT.md).
 * For every day and place: one character per time slot.
 * '0' free · '1' booked and used · '2' booked, not used (no-show) · '3' used without booking · '-' no data
 */
export interface OccupancyDay {
  date: string; // ISO date
  label: string; // e.g. "Mon"
  states: Record<string, string>;
}

export interface Occupancy {
  synthetic: true;
  generated: string;
  slots: string[]; // start of each slot, e.g. "08:00"
  days: OccupancyDay[];
}
