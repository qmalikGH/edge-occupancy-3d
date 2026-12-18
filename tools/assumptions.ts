/**
 * Every invented number of the simulation, in one place. All values are round, made-up assumptions for a
 * fictional hybrid office – none comes from a real organisation. The README explains them in plain words.
 * Only the time-of-day pattern comes from data (tools/calibration.json, an open dataset of a real office).
 */

export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';
export const WEEKDAYS: Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export const ASSUMPTIONS = {
  seed: 20260406,

  calendar: {
    firstMonday: '2026-04-06',
    weeks: 8,
    /** Dutch public holidays in the period: the building is closed. */
    closed: {
      '2026-04-06': 'Easter Monday',
      '2026-04-27': "King's Day",
      '2026-05-14': 'Ascension Day',
      '2026-05-25': 'Whit Monday',
    } as Record<string, string>,
    /** Open days on which fewer people come. factor scales everybody's chance to come. */
    special: {
      '2026-05-05': { note: 'Liberation Day – many take the day off', factor: 0.85 },
      '2026-05-15': { note: 'Bridge day after Ascension', factor: 0.5 },
    } as Record<string, { note: string; factor: number }>,
    /** May school holiday (all regions of the Netherlands). Parents often take leave. */
    schoolHoliday: { from: '2026-04-25', to: '2026-05-03', note: 'School holiday' },
  },

  slots: { start: 0, minutes: 30, count: 48 }, // the whole day: 00:00 … 23:30

  /** Nobody arrives before 06:00 or stays after 21:00. */
  earliestArrival: 6 * 60,
  latestDeparture: 21 * 60,

  /** Share of a team's desks wanted on an ordinary day, before team and personal habits. */
  demand: { Mon: 0.55, Tue: 0.8, Wed: 0.7, Thu: 0.75, Fri: 0.3 } as Record<Weekday, number>,
  /** Day-to-day ups and downs of a whole team (standard deviation of a factor around 1). */
  teamDayNoise: 0.1,

  /** People per desk in a team (desk sharing). Drawn per team. */
  peoplePerDesk: { min: 1.2, max: 1.5 },

  /** Team days: every team has one or two days on which it meets in the office. */
  anchor: {
    twoDaysShare: 0.5,
    dayWeights: [['Mon', 0.1], ['Tue', 0.35], ['Wed', 0.25], ['Thu', 0.3]] as [Weekday, number][],
    boost: 1.3, // chance to come on a team day …
    otherDays: 0.9, // … and on the other days
  },

  person: {
    /** How often somebody comes compared with their team (factor, share of people). */
    frequency: [[0.4, 0.15], [0.7, 0.2], [1.0, 0.3], [1.3, 0.2], [1.6, 0.15]] as [number, number][],
    favouriteDays: 2,
    favouriteBoost: 1.25,
    otherDays: 0.85,
    maxChance: 0.95,
    /** Part of the arrival/departure spread that is personal habit; the rest changes from day to day. */
    habitShare: 0.75,
  },

  booking: {
    neverBooks: 0.1, // always come without booking
    sometimesBooks: 0.1, // book on half of their office days
    wholeDay: 0.6, // of the bookings: 08:00–17:00 (or longer); the rest book their usual hours
    wholeDayFrom: 8 * 60,
    wholeDayTo: 17 * 60,
  },

  noShow: {
    /** Share of bookings nobody turns up for, drawn per team … */
    teamMin: 0.05,
    teamMax: 0.2,
    /** … and scaled by weekday and school holiday. */
    weekday: { Mon: 1.3, Tue: 0.85, Wed: 0.9, Thu: 0.85, Fri: 1.5 } as Record<Weekday, number>,
    schoolHoliday: 1.4,
  },

  leave: {
    /** Chance that somebody takes one week off somewhere in the eight weeks. */
    weekOff: 0.25,
    /** Share of people with school-age children, and how many of them are off in the school holiday. */
    parents: 0.35,
    parentsOffInSchoolHoliday: 0.75,
  },

  /** A desk or room sensor delivers nothing for a whole day ('-'). */
  sensorOutage: 1 / 300,

  /** Floor 1 (conference and training) has guest desks without a team. */
  guests: {
    floor: 1,
    demand: 0.35, // share of guest desks used on a Tuesday-like day
    booked: 0.25,
    arrival: { mean: 10 * 60, sd: 60 },
    stay: { min: 2 * 60, max: 6 * 60 },
  },

  rooms: {
    /** Chance per free half hour that a booking starts, before time of day, demand and room size. */
    startChance: 0.3,
    /** Weight per half hour from 07:00 to 18:30 (zero outside): meetings cluster mid-morning and mid-afternoon. */
    timeOfDayFrom: 7 * 60,
    timeOfDay: [0.05, 0.1, 0.3, 0.6, 0.9, 1.0, 1.2, 1.2, 1.1, 0.8, 0.4, 0.5, 0.9, 1.0, 1.1, 1.1, 1.0, 0.9, 0.6, 0.4, 0.15, 0.05, 0.02, 0],
    /** Booking length in half hours: small rooms vs. large rooms and the conference floors 0 and 1. */
    lengthSmall: [[1, 0.35], [2, 0.45], [3, 0.2]] as [number, number][],
    lengthLarge: [[2, 0.3], [3, 0.25], [4, 0.25], [8, 0.2]] as [number, number][],
    largeFrom: 11, // seats
    sizeFactor: (seats: number) => (seats <= 6 ? 1 : seats <= 10 ? 0.8 : 0.6),
    ghost: 0.15, // booked, nobody comes
    endsEarly: 0.2, // last half hour not used
    adHoc: 0.04, // used without booking, per free half hour (before time of day and demand)
  },

  /** When a floor is closed during the day (roadmap step 5): people at a desk there walk to a free desk elsewhere. */
  moves: {
    walkMinutes: 10, // from leaving the old desk to sitting at the new one
  },

  /** What can go wrong on a day (roadmap step 8, src/data/disturbances.ts). Minutes after midnight. */
  disturbances: {
    /** No power on the office floor with the most bookings, until the end of the day. */
    floorFails: { from: 11 * 60 },
    /** The same floor, for a few hours. */
    floorOut: { from: 9 * 60, to: 13 * 60 },
    /** A neighbouring building is shut: additional people without a booking arrive evenly between two times. */
    morePeople: { reported: 8 * 60, people: 150, from: 9 * 60, to: 10 * 60 + 30 },
    /** Storm warning: a share of the people goes home between two times. Back from lunch, they stay this long first. */
    earlyLeave: { share: 0.7, from: 14 * 60, to: 15 * 60 + 30, minutesAfterLunch: 10 },
  },

  /** Evening cleaning on open days: crews work through the floors from the top, one floor after another. */
  cleaning: {
    crews: 3,
    start: 18 * 60 + 30,
    startJitter: 20, // minutes
    minutesPerFloor: { min: 35, max: 55 },
    pause: 5, // minutes between two floors
  },
};

export type Assumptions = typeof ASSUMPTIONS;
