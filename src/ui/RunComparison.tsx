import { useRef } from 'react';
import { slotLabel } from '../data/derive';
import { type BaseRun, OPEN_HOURS, type OwnChange, type RunFigures, type RunId } from '../data/runs';
import type { Run } from '../useRuns';
import { num, ownText, pct, RUN_NAME } from './format';

const RUN_TITLE: Record<RunId, string> = {
  open: 'Show the day with all office floors open',
  rule: 'Show the day as the fixed rule runs it: office floors that are not needed are closed from 06:00',
  yours: 'Show the day with your own changes',
};

interface Props {
  /** "Tue 21 Apr" */
  dayLabel: string;
  runs: Run[];
  shown: RunId;
  yours: { base: BaseRun; changes: OwnChange[] } | null;
  /** Label of each half hour. */
  slots: string[];
  onChoose: (id: RunId) => void;
  onReset: () => void;
}

/** Who runs the building: the runs of the selected day side by side; the headings choose the one the app shows. */
export function RunComparison({ dayLabel, runs, shown, yours, slots, onChoose, onReset }: Props) {
  const headings = useRef<Partial<Record<RunId, HTMLButtonElement | null>>>({});
  const own = runs.find((r) => r.id === 'yours')?.figures;
  const rows: { label: string; note?: string; value: (f: RunFigures) => React.ReactNode }[] = [
    { label: 'Open floor hours', note: `${slotLabel(OPEN_HOURS.from)}–${slotLabel(OPEN_HOURS.to)}`, value: (f) => num(f.openFloorHours) },
    { label: 'Moved to another floor', value: (f) => num(f.moved) },
    { label: 'Without a desk', value: (f) => num(f.withoutDesk) },
    {
      label: 'Fullest half hour',
      value: (f) => (f.fullest ? <>{pct(f.fullest.share)} <small>{slots[f.fullest.slot]}</small></> : '–'),
    },
  ];
  const on = (id: RunId) => (id === shown ? 'on' : undefined);

  return (
    <section className="runs" aria-labelledby="runs-title">
      <h2 id="runs-title">Who runs the building · {dayLabel}</h2>
      <table>
        <thead>
          <tr>
            <td />
            {runs.map(({ id }) => (
              <th key={id} scope="col" className={on(id)}>
                <button ref={(el) => { headings.current[id] = el; }} aria-pressed={id === shown} title={RUN_TITLE[id]} onClick={() => onChoose(id)}>
                  {RUN_NAME[id]}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}{row.note && <small> {row.note}</small>}</th>
              {/* A click anywhere in a column shows its run; the keyboard uses the heading. */}
              {runs.map(({ id, figures }) => (
                <td key={id} className={on(id)} onClick={() => onChoose(id)}>{figures ? row.value(figures) : '–'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div aria-live="polite">
        {yours && (
          <p className="own">
            <span>
              Yours: {ownText(yours)}
              {own && <span className="sr-only">. {num(own.moved)} moved, {num(own.withoutDesk)} without a desk</span>}
            </span>
            <button className="link" onClick={() => { onReset(); headings.current[yours.base]?.focus(); }}>Reset</button>
          </p>
        )}
      </div>
    </section>
  );
}
