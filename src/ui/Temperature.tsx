import { HEAT_COLORS, HEAT_FROM, HEAT_STEP } from '../viewer/heat';

/** What the colours of the 3D view, its labels and the floor list show. */
export type Shows = 'occupancy' | 'temperature';

const NAME: Record<Shows, string> = { occupancy: 'Occupancy', temperature: 'Temperature' };

/** Switch between the two, next to the legend. It is there without the 3D view as well: the floor list follows it. */
export function ShowsSwitch({ shows, onChange }: { shows: Shows; onChange: (shows: Shows) => void }) {
  return (
    <div className="shows" role="group" aria-label="What the colours show">
      {(['occupancy', 'temperature'] as const).map((id) => (
        <button key={id} aria-pressed={shows === id} onClick={() => onChange(id)}>{NAME[id]}</button>
      ))}
    </div>
  );
}

/** The colour scale in place of the legend: half a degree per colour, a number at every full degree. */
export function TemperatureScale() {
  const perDegree = 1 / HEAT_STEP;
  return (
    <div className="legend scale" role="img" aria-label={`Colours from ${HEAT_FROM}°, light, to ${HEAT_FROM + HEAT_COLORS.length * HEAT_STEP}°, dark, in steps of half a degree`}>
      {HEAT_COLORS.map((color, i) => (
        <span key={color}>
          {i % perDegree === 0 && `${HEAT_FROM + i * HEAT_STEP}°`}
          <i style={{ background: color }} />
        </span>
      ))}
      <span>{HEAT_FROM + HEAT_COLORS.length * HEAT_STEP}°</span>
    </div>
  );
}
