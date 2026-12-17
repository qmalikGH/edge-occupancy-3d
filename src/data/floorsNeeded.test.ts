import { describe, expect, it } from 'vitest';
import { FLOOR_BUFFER, floorsNeeded } from './floorsNeeded';

const floor = (level: number, desks: number, booked: number) => ({ level, desks, booked });

describe('floorsNeeded', () => {
  it('adds the buffer and rounds up', () => {
    expect(FLOOR_BUFFER).toBe(0.2);
    expect(floorsNeeded([floor(2, 500, 327)]).needed).toBe(393); // 392.4
    expect(floorsNeeded([floor(2, 500, 5)]).needed).toBe(6); // exactly 6, not 7
    expect(floorsNeeded([floor(2, 500, 100)], 0.1).needed).toBe(110);
  });

  it('needs no floor when nothing is booked', () => {
    expect(floorsNeeded([floor(2, 100, 0), floor(3, 100, 0)])).toEqual({
      booked: 0, needed: 0, open: [], openDesks: 0, moved: 0, floors: 2, desks: 200,
    });
  });

  it('opens every floor when more desks are needed than there are', () => {
    const plan = floorsNeeded([floor(2, 10, 9), floor(3, 10, 9)]);
    expect(plan.needed).toBe(20); // 18 × 1.2 = 21.6, capped at the 20 desks there are
    expect(plan.open).toEqual([2, 3]);
    expect(plan.moved).toBe(0);
  });

  it('takes the fewest floors, even if more bookings would have to move', () => {
    // 70 booked → 84 needed. Level 2 alone holds them; levels 3 + 4 have more bookings but are two floors.
    const plan = floorsNeeded([floor(2, 100, 10), floor(3, 50, 40), floor(4, 60, 20)]);
    expect(plan.open).toEqual([2]);
    expect(plan.openDesks).toBe(100);
    expect(plan.moved).toBe(60);
  });

  it('then the floors with the most bookings', () => {
    expect(floorsNeeded([floor(2, 100, 10), floor(3, 100, 40), floor(4, 100, 20)]).open).toEqual([3]);
  });

  it('then the floors with more desks', () => {
    expect(floorsNeeded([floor(2, 100, 30), floor(3, 120, 30), floor(4, 90, 10)]).open).toEqual([3]);
  });

  it('then the lower floors, whatever the order of the input', () => {
    expect(floorsNeeded([floor(4, 100, 10), floor(3, 100, 30), floor(2, 100, 30)]).open).toEqual([2]);
    // 60 booked → 72 needed. Levels 2 + 5 and 3 + 4 tie on floors, bookings (30) and desks (72); 3 + 4 is tried first.
    expect(floorsNeeded([floor(5, 42, 10), floor(4, 36, 15), floor(3, 36, 15), floor(2, 30, 20)]).open).toEqual([2, 5]);
  });

  it('refuses more floors than it can try one by one', () => {
    expect(() => floorsNeeded(Array.from({ length: 21 }, (_, i) => floor(i, 10, 1)))).toThrow();
  });
});
