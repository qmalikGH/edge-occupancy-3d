import { ASSUMPTIONS } from '../../tools/assumptions.ts';
import type { EnergyParts } from '../data/climate';
import { slotLabel } from '../data/derive';
import { RULE_SAVES } from '../data/energyFile';
import type { RunId } from '../data/runs';
import { outsideAt, type Weather } from '../data/weather';
import type { Run } from '../useRuns';
import { num, RUN_NAME } from './format';

const { climate: A, earliestArrival, latestDeparture } = ASSUMPTIONS;

const PARTS: [keyof EnergyParts, string][] = [
  ['alwaysOn', 'Always on'],
  ['light', 'Light'],
  ['devices', 'Laptops and screens'],
  ['air', 'Fresh air'],
  ['cooling', 'Cooling'],
  ['heating', 'Heating'],
  ['backToStart', `Back to ${A.start}° at midnight`],
];

const SKY = (clear: number) => (clear > 0.75 ? 'clear' : clear > 0.35 ? 'some clouds' : 'dull');

interface Props {
  dayLabel: string;
  runs: readonly Run[];
  shown: RunId;
  weather: Weather | undefined;
  /** How many open days there are, for the range of the saving; null: the sums over all days are missing. */
  days: number | null;
}

/** The section "Energy and temperature" of "How this is calculated": the parts of the shown run and every assumption. */
export function EnergyExplained({ dayLabel, runs, shown, weather, days }: Props) {
  const columns = runs.filter((r) => r.climate && (r.id === 'open' || r.id === shown));
  const { air, control: c, heatPump, building: b } = A;
  const hours = `${slotLabel(earliestArrival)} to ${slotLabel(latestDeparture)}`;
  return (
    <>
      <h3>Energy and temperature · {dayLabel}</h3>
      <p>
        A simple model with invented numbers, worked out afterwards from the finished day. It is not the consumption of the real
        building, and neither the fixed rule nor the AI knew about it.
      </p>
      {columns.length > 0 && (
        <table className="parts">
          <thead>
            <tr><th scope="col">kWh, office floors</th>{columns.map((r) => <th key={r.id} scope="col">{RUN_NAME[r.id]}</th>)}</tr>
          </thead>
          <tbody>
            {PARTS.map(([part, name]) => (
              <tr key={part}><th scope="row">{name}</th>{columns.map((r) => <td key={r.id}>{num(Math.round(r.climate?.parts[part] ?? 0))}</td>)}</tr>
            ))}
            <tr className="total"><th scope="row">Together</th>{columns.map((r) => <td key={r.id}>{num(r.climate?.kwh ?? 0)}</td>)}</tr>
          </tbody>
        </table>
      )}
      <ol className="steps">
        <li>
          Every wing of every office floor is calculated by itself, half hour by half hour, from the desks in use, the closed floors,
          the cleaning rounds and the weather. The ground floor and level 1 are the same in every run and left out.
        </li>
        <li>
          Always on, day and night and also on a closed floor: {A.alwaysOn} W per m² for network, sensors, emergency light and extract
          fans. Light: {A.light.power} W per m² in every team zone with somebody in it, and everywhere while a floor is cleaned.
          Laptop and screen: {A.device} W per desk in use; they move with the people.
        </li>
        <li>
          An open floor gets fresh air from {hours}: {air.perArea} l/s per m² and {air.perPerson} l/s per person, at {air.fan} W per l/s.
          The used air warms it to {air.incoming}° without extra electricity. The floor is heated below {c.heatBelow}° and cooled
          above {c.coolAbove}°.
        </li>
        <li>
          A closed floor, and every floor at night, gets no fresh air and no cooling and is heated only below {c.closedHeatBelow}°. So
          it warms up during the day: from the sun, the people who were there ({A.person} W each), light, devices and what is always on. Until
          noon it is usually cooler than an open floor, which its people warm up; on sunny days it ends up warmer, because nothing cools
          it. A floor without power needs nothing at all, not even what is always on.
        </li>
        <li>
          {Math.round(b.windowShare * 100)}% of every outer wall is window and lets {Math.round(b.sunThroughWindow * 100)}% of the sun in. Per m² and
          degree, {b.window} W go out through a window and {b.wall} W through a wall; leaks change {b.leaks} of the air per hour (rooms {b.height} m
          high). The building stores {b.stores} Wh per m² and degree, so its temperature changes slowly.
        </li>
        <li>
          Heating gives at most {c.heating} W per m² and cooling {c.cooling}, reached {c.fullPowerAfter}° beyond the limit. 1 kWh of electricity
          gives {heatPump.heating} kWh of heat or {heatPump.cooling} kWh of cooling. In these eight weeks no floor gets cold enough during the day to
          need heating.
        </li>
        <li>
          Every day starts with {A.start}° everywhere. The electricity to get every floor back to that at midnight is counted, so a closed
          floor that became warm is not free.
        </li>
        <li>People who found no desk went home. They need no electricity here, which makes a run look a little better than it is.</li>
      </ol>
      {weather && (
        <p>
          The weather is invented, too, like an ordinary Dutch spring. {dayLabel}: {Math.round(outsideAt(weather, A.weather.warmestAt - 12 * 60))}° at
          night, {Math.round(outsideAt(weather, A.weather.warmestAt))}° in the afternoon, {SKY(weather.clear)}.
        </p>
      )}
      {days !== null && (
        <p>
          Over all {days} days, with nothing going wrong, the fixed rule saves {RULE_SAVES.usual}% compared with all floors open. With other
          assumptions, changed one at a time, it is {RULE_SAVES.least}% to {RULE_SAVES.most}%: least when the light is switched desk by desk. Single
          days differ more, from {RULE_SAVES.days[0]}% to {RULE_SAVES.days[1]}%. The AI needs a little less than the rule with each of these assumptions.
        </p>
      )}
      <p className="muted">
        Left out: heat moving between floors, blinds, shade from neighbours, humidity, lifts, hot water and solar panels. Meeting rooms
        light their zone; the people in them are counted at their desks. A desk without sensor data counts as empty.
      </p>
    </>
  );
}
