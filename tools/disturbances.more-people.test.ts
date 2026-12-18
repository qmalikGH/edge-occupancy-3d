import { describe, expect, it } from 'vitest';
import type { FloorAction } from '../src/data/actions.ts';
import { ASSUMPTIONS } from './assumptions.ts';
import { checkDisturbance, dates, H, replay, TUESDAY } from './disturbances.shared.ts';

const { morePeople } = ASSUMPTIONS.disturbances;
const isAdditional = (r: { person_id: string | null }) => r.person_id?.startsWith('X') ?? false;

checkDisturbance('more-people');

describe('150 more people', () => {
  const runs = replay.disturbed('more-people');

  it('arrive when announced, and each of them gets a free desk or is counted as without one', () => {
    for (const date of dates) {
      const nobodyReacts = replay.rule(date).actions;
      for (const actions of [[], nobodyReacts, runs.rule(date).actions]) {
        const { changes, presence } = runs.rows(date, actions);
        const first = changes?.firstDesks ?? [];
        expect(first).toHaveLength(morePeople.people);
        expect(new Set(first.map((d) => d.person_id)).size).toBe(morePeople.people);
        expect(first.every((d) => d.minute >= morePeople.from && d.minute <= morePeople.to)).toBe(true);
        const blind = new Set(replay.rows(date, []).gaps.map((g) => g.place_id));
        const seated = new Set(presence.filter(isAdditional).map((r) => r.person_id));
        for (const d of first) {
          if (d.to === null) expect(seated.has(d.person_id)).toBe(false);
          else if (!blind.has(d.to)) expect(seated.has(d.person_id)).toBe(true);
        }
        // Counted once: without a first desk, or sent home later on.
        const sentHome = new Map((changes?.moves ?? []).map((m) => [m.person_id, m.to]));
        expect(changes?.withoutDesk).toBe(first.filter((d) => d.to === null).length + [...sentHome.values()].filter((to) => to === null).length);
      }
    }
  });

  it('take nobody’s desk: with all floors open, everybody else has exactly the day they would have had', () => {
    for (const date of dates) {
      const { bookings, presence, changes } = runs.rows(date, []);
      const before = replay.rows(date, []);
      expect(bookings).toEqual(before.bookings);
      expect(presence.filter((r) => !isAdditional(r))).toEqual(before.presence);
      expect(changes).toMatchObject({ moved: 0, withoutDesk: 0, moves: [] });
      // Never at a desk that is booked.
      const bookedAt = new Map(bookings.filter((b) => b.person_id).map((b) => [b.place_id, b]));
      for (const r of presence.filter(isAdditional)) {
        const b = bookedAt.get(r.place_id);
        expect(!b || b.end_min <= r.start_min).toBe(true);
      }
    }
  });

  it('do not count as moved when they find their first desk, but when their floor closes later', () => {
    const closing: FloorAction = { kind: 'close', floor: 5, minute: 14 * H };
    const { changes } = runs.rows(TUESDAY, [closing]);
    const moves = changes?.moves ?? [];
    expect(moves.some((m) => m.person_id.startsWith('X'))).toBe(true);
    expect(changes?.firstDesks?.every((d) => d.to !== null)).toBe(true);
    expect((changes?.moved ?? 0) + (changes?.withoutDesk ?? 0)).toBe(new Set(moves.map((m) => m.person_id)).size);
    expect(runs.snapshot(TUESDAY, [closing], 15 * H)).toMatchObject({ moved: changes?.moved, withoutDesk: changes?.withoutDesk });
  });
});
