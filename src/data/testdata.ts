import type { Manifest, Occupancy } from './types';

/**
 * PLACEHOLDER data so the viewer has something to show.
 * It follows the occupancy contract exactly, but the patterns are crude.
 * The real generator (roadmap step 2) replaces this with public/occupancy.json.
 */

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SLOTS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
const DAYS = [
  { date: '2026-11-09', label: 'Mon', booked: 0.55 },
  { date: '2026-11-10', label: 'Tue', booked: 0.78 },
  { date: '2026-11-11', label: 'Wed', booked: 0.82 },
  { date: '2026-11-12', label: 'Thu', booked: 0.7 },
  { date: '2026-11-13', label: 'Fri', booked: 0.3 },
];

export function makeTestOccupancy(manifest: Manifest): Occupancy {
  const days = DAYS.map((day, di) => {
    const states: Record<string, string> = {};
    for (const p of manifest.places) {
      const r = rng(hash(p.id) + di * 7919);
      const zoneBias = (hash(p.zone + p.floor + di) % 100) / 100 - 0.5; // whole neighbourhoods are busier or quieter
      const cells = new Array<string>(SLOTS.length).fill('0');
      if (p.kind === 'desk') {
        if (r() < day.booked + zoneBias * 0.35) {
          const from = 1 + Math.floor(r() * 2), to = 7 + Math.floor(r() * 3);
          const show = r() < 0.83;
          const arrive = from + (r() < 0.3 ? 1 : 0), leave = to - (r() < 0.35 ? 1 : 0);
          for (let s = from; s <= to; s++) cells[s] = show && s >= arrive && s <= leave ? '1' : '2';
        } else if (r() < 0.09) {
          const from = 1 + Math.floor(r() * 6), len = 2 + Math.floor(r() * 3);
          for (let s = from; s < Math.min(SLOTS.length, from + len); s++) cells[s] = '3';
        }
      } else {
        for (let s = 1; s < SLOTS.length - 1; s++) {
          if (r() < 0.42 * (day.booked + 0.25)) {
            const code = r() < 0.8 ? '1' : '2';
            cells[s] = code;
            if (r() < 0.4 && s + 1 < SLOTS.length - 1) cells[++s] = code;
          } else if (r() < 0.05) cells[s] = '3';
        }
      }
      states[p.id] = cells.join('');
    }
    return { date: day.date, label: day.label, states };
  });
  return { synthetic: true, generated: 'in-browser placeholder', slots: SLOTS, days };
}
