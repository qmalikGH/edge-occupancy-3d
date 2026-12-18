import { Fragment, useEffect, useRef, useState } from 'react';
import { slotLabel } from '../data/derive';
import type { Report } from '../data/disturbances';
import type { Answer } from '../data/recordings';
import { answerText, reportText } from './format';

interface Props {
  /** "Tue 21 Apr": the list is about this day, also while the table shows the sums of all days. */
  dayLabel: string;
  answers: readonly Answer[];
  /** Which recording, and out of how many. */
  recording: number;
  count: number;
  /** The clock, in minutes after midnight. */
  minute: number;
  /** What went wrong on that day, if anything: shown where the AI was told. */
  reports: readonly Report[];
  onMinute: (minute: number) => void;
}

/** What the AI decided on the selected day, when and why. The decision in force at the clock's time is marked. */
export function AiDecisions({ dayLabel, answers, recording, count, minute, reports, onMinute }: Props) {
  const [all, setAll] = useState(false);
  const changes = answers.filter((a) => a.close.length + a.open.length > 0);
  const listed = all ? answers : changes;
  const current = [...listed].reverse().find((a) => a.minute <= minute);
  const told = reports[0]?.minute;
  /** The news that came since the entry before this one (the last entry: up to the end of the day). */
  const newsBetween = (after: number, until: number) => reports.filter((r) => r.minute > after && r.minute <= until)
    .map((r) => <li key={`news ${r.minute}`} className="news"><time>{slotLabel(r.minute)}</time><div>{reportText(r)}</div></li>);
  // The list has a limited height next to the 3D view (styles.css) and scrolls by itself: keep the marked one in sight.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const ol = list.current, li = ol?.querySelector<HTMLElement>('li.on');
    if (!ol || !li) return;
    // Together with the news it answers, if there is any right before it.
    const before = li.previousElementSibling as HTMLElement | null;
    const top = before?.classList.contains('news') ? before.offsetTop : li.offsetTop;
    if (top < ol.scrollTop || li.offsetTop + li.offsetHeight > ol.scrollTop + ol.clientHeight) ol.scrollTop = top;
  }, [current, all]);
  return (
    <section className="decisions" aria-labelledby="decisions-title">
      <h2 id="decisions-title">What the AI decided · {dayLabel}, {`recording\u00a0${recording}\u00a0of\u00a0${count}`}</h2>
      {listed.length > 0 && (
        <ol ref={list}>
          {listed.map((a, i) => (
            <Fragment key={a.minute}>
              {newsBetween(listed[i - 1]?.minute ?? -1, a.minute)}
              <li className={a === current ? 'on' : undefined} aria-current={a === current ? 'time' : undefined}>
                <button className="link" title={`Set the clock to ${slotLabel(a.minute)}`} onClick={() => onMinute(a.minute)}>{slotLabel(a.minute)}</button>
                <div>
                  <b>{answerText(a)}</b>
                  {a.reason && <q>{a.reason}</q>}
                  {!!a.refused && !a.invalid && <small>The simulation refused {a.refused === 1 ? 'an answer' : `${a.refused} answers`} before this one.</small>}
                </div>
              </li>
            </Fragment>
          ))}
          {newsBetween(listed.at(-1)?.minute ?? -1, Infinity)}
        </ol>
      )}
      <p className="muted">
        {told !== undefined && <>The answers before {slotLabel(told)} come from the recording without the disturbance. </>}
        Asked {answers.length} times, changed something {changes.length === 1 ? 'once' : `${changes.length} times`}. The reasons are
        the AI’s own words; nobody checked the numbers in them.{' '}
        {changes.length < answers.length && <button className="link" aria-expanded={all} onClick={() => setAll((x) => !x)}>{all ? 'Only changes' : 'Show all'}</button>}
      </p>
    </section>
  );
}
