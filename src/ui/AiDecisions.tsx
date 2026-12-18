import { useEffect, useRef, useState } from 'react';
import { slotLabel } from '../data/derive';
import type { Answer } from '../data/recordings';
import { answerText } from './format';

interface Props {
  /** "Tue 21 Apr": the list is about this day, also while the table shows the sums of all days. */
  dayLabel: string;
  answers: readonly Answer[];
  /** Which recording, and out of how many. */
  recording: number;
  count: number;
  /** The clock, in minutes after midnight. */
  minute: number;
  onMinute: (minute: number) => void;
}

/** What the AI decided on the selected day, when and why. The decision in force at the clock's time is marked. */
export function AiDecisions({ dayLabel, answers, recording, count, minute, onMinute }: Props) {
  const [all, setAll] = useState(false);
  const changes = answers.filter((a) => a.close.length + a.open.length > 0);
  const listed = all ? answers : changes;
  const current = [...listed].reverse().find((a) => a.minute <= minute);
  // The list has a limited height next to the 3D view (styles.css) and scrolls by itself: keep the marked one in sight.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const ol = list.current, li = ol?.querySelector<HTMLElement>('li.on');
    if (!ol || !li) return;
    if (li.offsetTop < ol.scrollTop || li.offsetTop + li.offsetHeight > ol.scrollTop + ol.clientHeight) ol.scrollTop = li.offsetTop;
  }, [current, all]);
  return (
    <section className="decisions" aria-labelledby="decisions-title">
      <h2 id="decisions-title">What the AI decided · {dayLabel}, {`recording\u00a0${recording}\u00a0of\u00a0${count}`}</h2>
      {listed.length > 0 && (
        <ol ref={list}>
          {listed.map((a) => (
            <li key={a.minute} className={a === current ? 'on' : undefined} aria-current={a === current ? 'time' : undefined}>
              <button className="link" title={`Set the clock to ${slotLabel(a.minute)}`} onClick={() => onMinute(a.minute)}>{slotLabel(a.minute)}</button>
              <div>
                <b>{answerText(a)}</b>
                {a.reason && <q>{a.reason}</q>}
                {!!a.refused && !a.invalid && <small>The simulation refused {a.refused === 1 ? 'an answer' : `${a.refused} answers`} before this one.</small>}
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="muted">
        Asked {answers.length} times, changed something {changes.length === 1 ? 'once' : `${changes.length} times`}. The reasons are
        the AI’s own words; nobody checked the numbers in them.{' '}
        {changes.length < answers.length && <button className="link" aria-expanded={all} onClick={() => setAll((x) => !x)}>{all ? 'Only changes' : 'Show all'}</button>}
      </p>
    </section>
  );
}
