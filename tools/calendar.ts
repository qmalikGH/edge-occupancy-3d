import { type Assumptions, WEEKDAYS, type Weekday } from './assumptions.ts';

export interface CalendarDay {
  date: string;
  label: Weekday;
  week: number; // 0-based week of the period
  closed?: string;
  note?: string;
  /** Scales everybody's chance to come (1 on ordinary days). */
  factor: number;
  schoolHoliday: boolean;
}

const DAY_MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** All weekdays of the period, Monday to Friday, with holidays and special days marked. */
export function buildCalendar(c: Assumptions['calendar']): CalendarDay[] {
  const start = Date.parse(`${c.firstMonday}T00:00:00Z`);
  if (new Date(start).getUTCDay() !== 1) throw new Error(`firstMonday ${c.firstMonday} is not a Monday`);
  const days: CalendarDay[] = [];
  for (let week = 0; week < c.weeks; week++) {
    WEEKDAYS.forEach((label, i) => {
      const date = iso(start + (week * 7 + i) * DAY_MS);
      const schoolHoliday = date >= c.schoolHoliday.from && date <= c.schoolHoliday.to;
      const closed = c.closed[date];
      const special = c.special[date];
      const day: CalendarDay = { date, label, week, factor: special?.factor ?? 1, schoolHoliday };
      if (closed) day.closed = closed;
      else if (special) day.note = special.note;
      else if (schoolHoliday) day.note = c.schoolHoliday.note;
      days.push(day);
    });
  }
  return days;
}
