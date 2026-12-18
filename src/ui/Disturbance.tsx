import { closureAt } from '../data/actions';
import { slotLabel } from '../data/derive';
import { type Disturbance, DISTURBANCE_IDS, type DisturbanceId } from '../data/disturbances';
import type { Answer } from '../data/recordings';
import type { Reaction } from '../data/runs';
import type { Run } from '../useRuns';
import { aiReactions, answerText, disturbanceName, disturbanceText, RUN_NAME } from './format';

interface PickerProps {
  /** "Tue 21 Apr" */
  dayLabel: string;
  /** The choice, and the disturbance in force on the day: the same, except while its recordings are loading. */
  picked: DisturbanceId | null;
  disturbance: Disturbance | null;
  onPick: (id: DisturbanceId | null) => void;
}

/** "What goes wrong?": the visitor picks one of the disturbances (src/data/disturbances.ts) or none. */
export function DisturbancePicker({ dayLabel, picked, disturbance, onPick }: PickerProps) {
  const loading = picked !== null && picked !== disturbance?.id;
  return (
    <section className="disturbance">
      <label>
        <span>What goes wrong?</span>
        <select
          value={picked ?? ''} aria-describedby="disturbance-text"
          onChange={(e) => onPick(DISTURBANCE_IDS.find((id) => id === e.target.value) ?? null)}
        >
          <option value="">Nothing</option>
          {DISTURBANCE_IDS.map((id) => <option key={id} value={id}>{disturbanceName(id)}</option>)}
        </select>
      </label>
      <p id="disturbance-text" className="muted" aria-live="polite">{loading ? 'Loading…' : disturbance && disturbanceText(disturbance, dayLabel)}</p>
    </section>
  );
}

interface ReactionsProps {
  disturbance: Disturbance;
  /** The runs of the day: was the failed floor closed already? */
  runs: readonly Run[];
  /** What the fixed rule did about the reports. */
  rule: readonly Reaction[];
  /** The answers of the picked AI recording; null without recordings. */
  answers: readonly Answer[] | null;
  recording: number;
}

/** How the fixed rule and the AI dealt with the disturbance on the selected day. */
export function Reactions({ disturbance, runs, rule, answers, recording }: ReactionsProps) {
  const { outage } = disturbance;
  const wasClosed = (id: Run['id']) =>
    !!outage && closureAt(runs.find((r) => r.id === id)?.day.changes?.closures, outage.floor, outage.from - 1) !== undefined;
  const rows = [
    {
      id: 'rule' as const, name: RUN_NAME.rule,
      steps: rule.map((r) => ({ minute: r.minute, text: answerText({ close: r.closed, open: r.opened }) })),
    },
    ...(answers ? [{ id: 'ai' as const, name: `AI, recording ${recording}`, steps: aiReactions(disturbance.reports, answers) }] : []),
  ];
  return (
    <div className="reactions">
      <h3>How they reacted</h3>
      <dl>
        {rows.map(({ id, name, steps }) => (
          <div key={id}>
            <dt>{name}</dt>
            {outage && wasClosed(id) && <dd className="aside">Level {outage.floor} was closed already at {slotLabel(outage.from)}.</dd>}
            {steps.map((s) => <dd key={s.minute}><time>{slotLabel(s.minute)}</time> {s.text}</dd>)}
          </div>
        ))}
      </dl>
    </div>
  );
}
