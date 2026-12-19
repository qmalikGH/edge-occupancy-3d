import type { Ref } from 'react';
import { slotLabel } from '../data/derive';
import type { DayFloorPlan } from '../data/floorsNeeded';
import type { FloorInfo } from '../data/types';
import type { FloorMark } from '../viewer/labels';
import { heatColor } from '../viewer/heat';
import { degrees, fmtDate, pct } from './format';

/**
 * Whether the morning plan (floorsNeeded.ts) needs a floor; null for floors it does not decide (ground floor, level 1).
 * The fixed rule and the AI can close a needed floor later in the day.
 */
export function floorMark(level: number, plan: DayFloorPlan | null, office: number[]): FloorMark {
  if (!plan || !office.includes(level)) return null;
  return plan.open.includes(level) ? 'open' : 'closable';
}

const MARK_SIGN: Record<'open' | 'closable', string> = { open: '●', closable: '○' };
const MARK_TEXT: Record<'open' | 'closable', string> = { open: 'needed by the morning plan', closable: 'could stay closed' };

export function verdict(plan: DayFloorPlan): { strong: string; rest: string } {
  if (plan.open.length === 0) return { strong: 'No office desk', rest: ' is booked' };
  if (plan.open.length === plan.floors) return { strong: `All ${plan.floors}`, rest: ' office floors are needed' };
  return { strong: `${plan.open.length} of ${plan.floors}`, rest: ' office floors would be enough' };
}

export interface WeekDayPlan {
  index: number;
  label: string;
  date: string;
  closed?: string;
  plan: DayFloorPlan | null;
}

interface Props {
  floors: FloorInfo[];
  /** Utilisation per floor at the half hour the panel reports on. */
  byFloor: Map<number, number>;
  /** Floors closed by an action at that time, with the minute they were closed. */
  closedFrom: Map<number, number>;
  /** A floor that is out of order at that time (disturbances.ts). */
  out: number | null;
  heading: string;
  /** Temperature view: the list shows these instead of utilisation and marks, for the time on the clock. */
  temperature: { byFloor: ReadonlyMap<number, number>; comfort: string } | null;
  openLevel?: number;
  day: number;
  plan: DayFloorPlan | null;
  office: number[];
  week: WeekDayPlan[];
  onSelectDay: (day: number) => void;
  onOpenFloor: (level: number) => void;
  onExplain: () => void;
  explainRef: Ref<HTMLButtonElement>;
}

/** The floor list in the side panel: how many office floors would be enough today, the week, and a mark per floor. */
export function FloorList({ floors, byFloor, closedFrom, out, heading, temperature, openLevel, day, plan, office, week, onSelectDay, onOpenFloor, onExplain, explainRef }: Props) {
  const v = plan ? verdict(plan) : null;
  return (
    <section className="grow floor-section">
      <div className="section-head">
        <h2>{heading}</h2>
        <button ref={explainRef} className="link" onClick={onExplain}>How this is calculated</button>
      </div>
      {v && <p className="verdict"><b>{v.strong}</b>{v.rest}</p>}
      <div className="weekplan" role="group" aria-label="Office floors needed, day by day this week">
        {week.map((w) => {
          const n = w.plan ? w.plan.open.length : null;
          const title = w.closed
            ? `${fmtDate(w.date)}: closed – ${w.closed}`
            : `${w.label} ${fmtDate(w.date)}: ${n} of ${w.plan?.floors ?? 0} office floors would be enough`;
          return (
            <button key={w.date} className={w.index === day ? 'on' : ''} disabled={!!w.closed} onClick={() => onSelectDay(w.index)} title={title} aria-label={title}>
              {w.label} <b>{n ?? '–'}</b>
            </button>
          );
        })}
      </div>
      {temperature && <p className="comfort">{temperature.comfort}</p>}
      {!temperature && plan && plan.open.length > 0 && plan.open.length < plan.floors && (
        <p className="marks" aria-hidden="true">
          <span><i className="mark open">●</i>{MARK_TEXT.open}</span>
          <span><i className="mark closable">○</i>{MARK_TEXT.closable}</span>
        </p>
      )}
      <ul className={temperature ? 'floors temperatures' : 'floors'}>
        {[...floors].reverse().map((f) => {
          const u = byFloor.get(f.level);
          const mark = temperature ? null : floorMark(f.level, plan, office);
          const celsius = temperature?.byFloor.get(f.level);
          const closed = closedFrom.get(f.level);
          const closedNote = closed === undefined ? '' : f.level === out ? 'out of order' : `closed from ${slotLabel(closed)}`;
          return (
            <li key={f.level}>
              <button className={[openLevel === f.level ? 'on' : '', mark ?? ''].join(' ').trim()} onClick={() => onOpenFloor(f.level)}>
                <i className={`mark ${mark ?? ''}`} aria-hidden="true">{mark ? MARK_SIGN[mark] : ''}</i>
                <span className="name">{f.name}{mark && <span className="sr-only">, {MARK_TEXT[mark]}</span>}</span>
                {temperature ? (
                  <>
                    <span className="closed-note">{closedNote}</span>
                    <span className="val">{celsius !== undefined ? <>{degrees(celsius)}<i style={{ background: heatColor(celsius) }} /></> : '–'}</span>
                  </>
                ) : closed !== undefined ? (
                  <span className="closed-note">{closedNote}</span>
                ) : (
                  <>
                    <span className="bar"><i style={{ width: u !== undefined ? pct(u) : 0 }} /></span>
                    <span className="val">{u !== undefined ? pct(u) : '–'}</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
