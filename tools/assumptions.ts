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

  /**
   * Temperature and electricity of the office floors (roadmap step 9, src/data/climate.ts). Worked out afterwards from a
   * finished day, so nothing here changes an occupancy value. A simple model with round, invented numbers for a modern
   * office in an ordinary Dutch spring; not the real building. `npm run energy` after every change.
   */
  climate: {
    /** Every calendar day of the period has its own mean, clouds and swing between night and afternoon (src/data/weather.ts). */
    weather: {
      mean: { first: 8.5, last: 14.5 }, // °C, rising evenly over the period
      spread: 3, // standard deviation of a day's mean around that, °C …
      carriedOver: 0.7, // … of which this share comes from the day before
      clear: { usual: 0.5, warmDays: 0.12, spread: 0.28, min: 0.1 }, // 0 dull … 1 clear sky
      swing: 4.5, // °C up and down from the mean …
      swingByClear: [0.5, 0.8] as [number, number], // … times (first + second × clear)
      warmestAt: 16 * 60,
    },
    /** W/m², from the height of the sun: beam × e^(−haze ÷ sin h) × clear, and sky × √sin h × (dull − (dull − 1) × clear). */
    sun: { beam: 1150, haze: 0.14, sky: 60, dull: 3, ground: 0.1 }, // ground: share reflected onto the walls
    /** Network, sensors, emergency light, extract fans: day and night, also on closed floors. W per m² of floor. */
    alwaysOn: 2,
    light: {
      power: 5, // W per m² where it is on
      /** What one person switches on: the team zone, their own desk's share of the wing, or the whole wing. */
      switched: 'zone' as 'zone' | 'desk' | 'wing',
    },
    device: 60, // W per desk in use: laptop and screen
    person: 75, // W of warmth
    air: {
      perArea: 0.7, // l/s per m² on an open floor between earliestArrival and latestDeparture …
      perPerson: 7, // … and l/s per person
      fan: 1.5, // W per l/s; their own warmth is left out
      incoming: 18, // °C: a heat exchanger warms it with the used air, without extra electricity; warmer outside air comes in as it is
    },
    control: {
      heatBelow: 21, coolAbove: 24, // °C, open floors between earliestArrival and latestDeparture
      closedHeatBelow: 17, // °C, closed floors and every floor at night; no cooling then
      fullPowerAfter: 1, // °C further
      heating: 40, cooling: 35, // W per m² at full power
    },
    heatPump: { heating: 4, cooling: 6 }, // kWh of heat or cooling per kWh of electricity
    building: {
      stores: 45, // Wh per m² and °C
      windowShare: 0.5, window: 1.0, wall: 0.2, // share of the outer walls; W per m² and °C
      sunThroughWindow: 0.3,
      leaks: 0.1, height: 2.8, // air changes per hour, room height in m
    },
    /** Every day starts with this temperature everywhere, and the way back to it at midnight is counted. */
    start: 23,
    comfort: { from: 20, to: 26 },
  },
};

export type Assumptions = typeof ASSUMPTIONS;

/**
 * The scene "the cooling breaks down" (src/scene/model.ts, docs/specs/2026-12-19-cooling-breakdown-3d.md). A small
 * calculation of its own, chosen so that the scene can be read; on purpose not the numbers of `climate`.
 */
export const SCENE = {
  date: '2026-05-19',
  /** Until when people come in; from this half hour on everybody stays at their desk. */
  stayFrom: 10 * 60,
  from: 6 * 60, to: 16 * 60, step: 5, // minutes; nothing after `to` counts
  weather: { mean: 25, swing: 7, clear: 1 }, // 18° at 04:00, 32° at 16:00
  start: 23, // °C in the morning; the way back to it counts as electricity
  tooHot: 26, // above this
  units: { all: 5, left: 3 }, // cooling units on the roof, and how many keep running
  cooling: { above: 24, wing: 45, building: 28, perKwh: 4 }, // °C; W per m² a wing can take and the machines have for all; kWh per kWh
  stores: 15, // Wh per m² and °C: the air and what it warms quickly, not the concrete
  walls: 0.7, leaks: 0.1, height: 2.8, // W per m² and °C, air changes per hour, m
  sun: { window: 0.6, through: 0.4, blind: 0.25, blindsAbove: 60 }, // shares; W per m² of floor at which blinds come down by themselves
  air: { perArea: 0.7, perPerson: 7, fan: 1.5, incoming: 18 }, // l/s per m² and person, W per l/s, °C
  light: 5, alwaysOn: 2, // W per m²
  device: 60, person: 75, // W
  /** What a decision changes: share of the usual outside air and of the light. */
  decisions: { air: 0.5, windows: 1.5, light: 0.6 },
};

/**
 * The twin one can change (src/twin/, docs/specs/2026-12-25-twin-you-can-change.md): what people do between the times the tables know, how they react,
 * and the cooling. Worked out from a finished day with random numbers of its own, so nothing here changes a table. All numbers are invented.
 */
export const TWIN = {
  /** An ordinary busy Tuesday. */
  date: '2026-05-19',
  walk: { speed: 1.3, spread: 0.12 }, // m/s, and how much people differ
  stairs: {
    upTo: 2, // for this many floors nobody waits for a lift
    up: 22, down: 16, // seconds per floor
    farUp: [2, 7] as [number, number], easierDown: 4, // how many floors somebody walks up instead of waiting; that many more down
  },
  queue: { long: 16, patience: [150, 420] as [number, number], further: 3 }, // people; seconds until one thinks of the stairs; floors more after every such time
  lifts: { perCore: 2, holds: 13, speed: 2.5, stop: 5, perPerson: 1.2, expected: 55 }, // m/s; seconds per stop, per person in or out, and what people allow for
  meetings: {
    fill: { min: 0.35, max: 0.85 }, // share of the chairs taken
    sameTeam: 0.6, // the others come from anywhere, sooner from a floor nearby
    mostPerDay: 5,
    mostShare: 0.6, // of the time a person is in the building
    late: { min: -90, max: 60 }, // seconds around the beginning
    changeover: 240, // seconds: people get up this long before the next meeting in the same room
    straightOn: 12, // minutes: with less time between two meetings nobody goes back to the desk
  },
  lunch: { inHouse: 0.55, counters: 3, serve: 14 }, // share who eat in the canteen; seconds at the counter
  climate: {
    step: 300, // seconds
    high: 25, // °C at 16:00 on the normal day
    seasons: { spring: { date: '2026-05-19', high: 25 }, summer: { date: '2026-06-23', high: 31 }, winter: { date: '2026-12-22', high: 2 } }, // where the sun stands, and a usual temperature
    skies: { clear: { clear: 0.9, swing: 6 }, clouds: { clear: 0.12, swing: 3.5 }, rain: { clear: 0.03, swing: 2.5 } }, // share of clear sky; °C above and below the mean
    start: 22.5, // °C at 05:00
    stores: 8, // Wh per m² and °C: the air and what it warms quickly, not the concrete
    walls: 0.7, leaks: 0.1, height: 2.8, // W per m² and °C, air changes per hour, m
    sun: { window: 0.6, through: 0.3, blind: 0.25, blindsAbove: 230 }, // shares; W per m² of wall at which its blinds come down by themselves
    air: { perArea: 0.7, perPerson: 7, incoming: 18 }, // l/s per m² and person, °C
    light: 5, alwaysOn: 2, device: 60, person: 75, // W per m², per m², per person, per person
    hours: [6, 21] as [number, number], // light and air
    cooling: { above: 23, floor: 48, building: 21 }, // °C from which a floor asks for water; W per m² one floor can take, and all cooling units together make
    units: 5,
    pumps: [0, 0.5, 1], // share of the water with none, one, both
    heating: { below: 21.5, floor: 45, building: 60 }, // °C under which a wing asks for warmth; W per m² its radiators give at most, and the boiler makes for everybody and the incoming air
  },
  pump: { broken: 900 }, // seconds a pump still runs on a broken bearing
  boiler: { broken: 1800 }, // seconds until a leaking boiler gives nothing any more
  cold: { cold: 18, leaves: [17.5, 15] as [number, number] }, // °C: too cold; when somebody looks for a warmer desk. The rest as for heat
  rain: { stayIn: 0.6 }, // share of those who would go out for lunch and eat in the canteen instead
  heat: { warm: 26, leaves: [26.5, 28.5] as [number, number], after: 600, cooler: 1.5, gives: 1 }, // °C: too warm; when somebody looks for another desk, after how many seconds; how much cooler it must be there; how much above it they go home if there is none
};
