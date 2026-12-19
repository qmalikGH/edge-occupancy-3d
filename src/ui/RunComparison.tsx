import { Fragment, useMemo, useRef, useState } from 'react';
import { type DayFigures, dayByDay, spread, sumFigures, type Totals } from '../data/allDays';
import { slotLabel } from '../data/derive';
import { type EnergyDay, sumEnergy } from '../data/energyFile';
import type { Recording, Recordings } from '../data/recordings';
import { EVENING_MINUTE, OPEN_HOURS, type RunFigures, type RunId } from '../data/runs';
import type { Run, Yours } from '../useRuns';
import { dayByDayText, energyText, mwh, num, ownText, pct, RUN_NAME, recordedText, savedText, verdictText } from './format';

const runTitle = (id: RunId, disturbed: boolean) => ({
  open: `Show the day with ${disturbed ? 'nobody closing a floor' : 'all office floors open'}`,
  rule: `Show the day as the fixed rule runs it: floors that are not needed are closed from 06:00, more of them from ${slotLabel(EVENING_MINUTE)}${disturbed ? '; it plans again because of the disturbance' : ''}`,
  ai: 'Show the day as an AI model ran it (a recording)',
  yours: 'Show the day with your own changes',
})[id];

interface Props {
  /** "Tue 21 Apr" */
  dayLabel: string;
  runs: Run[];
  shown: RunId;
  yours: Yours | null;
  /** Label of each half hour. */
  slots: string[];
  /** The AI recordings: all of them, the selected day's, and the one in the "AI" column (1, 2, …). */
  ai: Recordings | null;
  recordings: readonly Recording[];
  recording: number;
  /** The figures of "All open" and the fixed rule on every open day; null: no view over all days. */
  allDays: DayFigures | null;
  /** Electricity of the recorded runs per open day (public/energy.json), for the spread and the sums; null: without them. */
  energy: Readonly<Record<string, EnergyDay>> | null;
  /** The selected day, ISO date. */
  date: string;
  /** When something goes wrong (disturbances.ts): what that means for the view over all days. */
  everyDay: string | null;
  /** How the runs dealt with it, shown under the table of the selected day. */
  children?: React.ReactNode;
  onChoose: (id: RunId) => void;
  onRecording: (recording: number) => void;
  onReset: () => void;
}

type Figures = Totals & Partial<Pick<RunFigures, 'fullest'>>;

/** Sums over all open days: one column per run, and for the AI one sum per recording number. */
function sums(figures: DayFigures, ai: Recordings | null) {
  const days = Object.values(figures);
  const recorded = ai ? Object.values(ai.days) : [];
  return {
    count: days.length,
    open: sumFigures(days.map((d) => d.open)),
    rule: sumFigures(days.map((d) => d.rule)),
    ai: (recorded[0] ?? []).map((_, n) => sumFigures(recorded.flatMap((day) => day[n]?.figures ?? []))),
    single: ai && dayByDay({ days: figures }, ai.days),
  };
}

/** Who runs the building: the runs of the selected day, or their sums over all days, side by side. The headings choose the run the app shows. */
export function RunComparison({ dayLabel, runs, shown, yours, slots, ai, recordings, recording, allDays, energy, date, everyDay, children, onChoose, onRecording, onReset }: Props) {
  const headings = useRef<Partial<Record<RunId, HTMLButtonElement | null>>>({});
  const [scope, setScope] = useState<'day' | 'all'>('day');
  const total = allDays && scope === 'all' ? sums(allDays, ai) : null;
  const own = runs.find((r) => r.id === 'yours')?.figures;

  const columns: { id: RunId; figures: Figures | null }[] = total
    ? [{ id: 'open', figures: total.open }, { id: 'rule', figures: total.rule }, ...(ai ? [{ id: 'ai' as const, figures: total.ai[recording - 1] ?? null }] : [])]
    : runs;
  /** The figures of every recording, for the spread under the AI's. */
  const spreadOf: readonly Figures[] = total ? total.ai : recordings.map((r) => r.figures);

  const range = (value: (f: Figures) => number | undefined, unit = '') => {
    const s = spread(spreadOf.flatMap((f) => value(f) ?? []));
    if (!s) return null;
    return <small className="range" title={`Lowest and highest of the ${spreadOf.length} recordings`}>{num(s.min)}–<wbr />{num(s.max)}{unit}</small>;
  };
  // Electricity is no part of the figures the recordings store: for a day it comes with the runs, over all days from the file.
  const kwhSum = useMemo(() => (energy ? sumEnergy(energy) : null), [energy]);
  const kwh = (id: RunId): number | null => {
    if (!total) return runs.find((r) => r.id === id)?.climate?.kwh ?? null;
    if (!kwhSum || id === 'yours') return null;
    return id === 'ai' ? (kwhSum.ai[recording - 1] ?? null) : kwhSum[id];
  };
  /** How much less than with all floors open; the AI's for all of its recordings. */
  const saved = (id: RunId): string | null => {
    const own = kwh(id), open = kwh('open');
    if (id === 'open' || own === null || open === null) return null;
    const all = id === 'ai' ? (total ? kwhSum?.ai : energy?.[date]?.kwh.ai) : undefined;
    return savedText(all ?? [own], open);
  };
  const energyRow = !total || kwhSum !== null;

  const rows: { label: string; note?: string; value: (f: Figures) => React.ReactNode; range: React.ReactNode }[] = [
    {
      label: 'Open floor hours', note: `${slotLabel(OPEN_HOURS.from)}–${slotLabel(OPEN_HOURS.to)}`,
      value: (f) => num(f.openFloorHours), range: range((f) => f.openFloorHours),
    },
    { label: 'Moved to another floor', value: (f) => num(f.moved), range: range((f) => f.moved) },
    { label: 'Without a desk', value: (f) => num(f.withoutDesk), range: range((f) => f.withoutDesk) },
    // There is no sum of the fullest half hours.
    ...(total ? [] : [{
      label: 'Fullest half hour',
      value: (f: Figures) => (f.fullest ? <>{pct(f.fullest.share)} <small>{slots[f.fullest.slot]}</small></> : '–'),
      range: range((f) => (f.fullest ? Math.round(f.fullest.share * 100) : undefined), '%'),
    }]),
  ];
  const on = (id: RunId) => (id === shown ? 'on' : undefined);

  const tableRow = (row: (typeof rows)[number]) => (
    <tr key={row.label}>
      <th scope="row">{row.label}{row.note && <small> {row.note}</small>}</th>
      {/* A click anywhere in a column shows its run; the keyboard uses the heading. */}
      {columns.map(({ id, figures }) => (
        <td key={id} className={on(id)} onClick={() => onChoose(id)}>
          {figures ? row.value(figures) : '–'}
          {id === 'ai' && figures && row.range}
        </td>
      ))}
    </tr>
  );

  return (
    <section className="runs" aria-labelledby="runs-title">
      <h2 id="runs-title">Who runs the building{!allDays && ` · ${dayLabel}`}</h2>
      {allDays && (
        <div className="scope" role="group" aria-label="Days compared">
          <button aria-pressed={scope === 'day'} onClick={() => setScope('day')}>{dayLabel}</button>
          <button aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All {Object.keys(allDays).length} days</button>
        </div>
      )}
      {total && everyDay && <p className="every-day">{everyDay}</p>}
      <table className={columns.length > 3 ? 'four' : undefined}>
        <thead>
          <tr>
            <td />
            {columns.map(({ id }) => (
              <th key={id} scope="col" className={on(id)}>
                <button ref={(el) => { headings.current[id] = el; }} aria-pressed={id === shown} title={runTitle(id, everyDay !== null)} onClick={() => onChoose(id)}>
                  {RUN_NAME[id]}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 1).map(tableRow)}
          {energyRow && (
            <tr>
              <th scope="row">Energy, estimate<small> {total ? 'MWh' : 'kWh'}, office floors</small></th>
              {columns.map(({ id }) => {
                const x = kwh(id), less = saved(id);
                return (
                  <td key={id} className={on(id)} onClick={() => onChoose(id)}>
                    {x === null ? '–' : total ? mwh(x) : num(x)}
                    {less && <small className="range" title={id === 'ai' && energy ? 'Compared with all floors open, for all recordings' : 'Compared with all floors open'}>{less}</small>}
                  </td>
                );
              })}
            </tr>
          )}
          {rows.slice(1).map(tableRow)}
        </tbody>
      </table>
      {ai ? (
        <p className="recordings">
          <span role="group" aria-label="AI recording">
            AI recording{' '}
            {(total ? total.ai : recordings).map((_, i) => (
              <Fragment key={i}>
                <button aria-pressed={recording === i + 1} aria-label={`Recording ${i + 1}`} title={`Show AI recording ${i + 1}`} onClick={() => onRecording(i + 1)}>{i + 1}</button>{' '}
              </Fragment>
            ))}
          </span>
          <small>{ai.model}, recorded {recordedText(ai.recorded)}</small>
        </p>
      ) : (
        <p className="recordings"><small>The recordings of the AI operator could not be loaded.</small></p>
      )}
      {!total && children}
      <div aria-live="polite">
        {total && ai && (
          <p className="verdict">
            {verdictText(total.rule, total.ai)}
            {total.single && <span>{dayByDayText(total.single)}</span>}
            {kwhSum && <span>{energyText(kwhSum)}</span>}
            <small>Goal of both, in this order: nobody without a desk, few open floor hours, few moves.</small>
          </p>
        )}
        {!total && yours && (
          <p className="own">
            <span>
              Yours: {ownText(yours)}
              {own && <span className="sr-only">. {num(own.moved)} moved, {num(own.withoutDesk)} without a desk.</span>}
              {yours.base !== 'open' && <small> {yours.base === 'ai' ? 'The recording does' : everyDay ? 'The rule’s later steps do' : `The rule’s step at ${slotLabel(EVENING_MINUTE)} does`} not react to your changes.</small>}
            </span>
            <button className="link" onClick={() => { onReset(); headings.current[yours.base]?.focus(); }}>Reset</button>
          </p>
        )}
      </div>
    </section>
  );
}
