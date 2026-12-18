import { describe, expect, it } from 'vitest';
import { ASSUMPTIONS } from './assumptions.ts';
import { checkDisturbance, dates, replay, type Span, TUESDAY } from './disturbances.shared.ts';

const { earlyLeave } = ASSUMPTIONS.disturbances;

checkDisturbance('early-leave');

describe('most people leave early', () => {
  const runs = replay.disturbed('early-leave');

  it('lets nobody leave before 14:00 or after 15:30 because of it, and about 70% of those who are in', () => {
    let wereIn = 0, left = 0;
    for (const date of dates) {
      const before = replay.rows(date, []), after = runs.rows(date, []);
      const last = (rows: readonly Span[]) => new Map(rows.filter((r) => r.person_id).map((r) => [r.person_id, r.end_min])); // the last row wins: in time order per desk
      const was = last(before.presence), is = last(after.presence);
      expect([...is.keys()].sort()).toEqual([...was.keys()].sort()); // everybody still comes
      for (const [person, end] of was) {
        const now = is.get(person) ?? 0;
        if (end > earlyLeave.to + 30) wereIn++;
        if (now === end) continue;
        expect(now).toBeLessThan(end);
        expect(now).toBeGreaterThanOrEqual(earlyLeave.from);
        // Later only after a late lunch: back for ten minutes.
        if (now > earlyLeave.to) expect(after.presence.some((r) => r.person_id === person && r.end_min === now && r.end_min - r.start_min === earlyLeave.minutesAfterLunch)).toBe(true);
        if (end > earlyLeave.to + 30) left++;
      }
    }
    expect(left / wereIn).toBeGreaterThan(0.68);
    expect(left / wereIn).toBeLessThan(0.72);
  });

  it('ends their bookings with the half hour, and leaves the bookings of people who never came', () => {
    const before = replay.rows(TUESDAY, []), after = runs.rows(TUESDAY, []);
    const came = new Set(before.presence.map((r) => r.person_id));
    const blind = new Set(before.gaps.map((g) => g.place_id));
    let shorter = 0;
    before.bookings.forEach((b, i) => {
      const now = after.bookings[i] as typeof b;
      expect({ ...now, end_min: 0 }).toEqual({ ...b, end_min: 0 });
      if (now.end_min === b.end_min) return;
      shorter++;
      expect(came.has(b.person_id) || blind.has(b.place_id)).toBe(true);
      const end = after.presence.filter((r) => r.person_id === b.person_id).at(-1)?.end_min;
      if (end !== undefined) expect(now.end_min).toBe(Math.ceil(end / 30) * 30);
    });
    expect(shorter).toBeGreaterThan(300);
    expect(after.changes).toMatchObject({ moved: 0, withoutDesk: 0, moves: [] });
  });
});
