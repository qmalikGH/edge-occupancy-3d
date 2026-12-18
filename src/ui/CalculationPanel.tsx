import { useEffect, useRef } from 'react';
import { slotLabel } from '../data/derive';
import type { DayFloorPlan } from '../data/floorsNeeded';
import type { Kpis } from '../data/occupancy';
import { type BaseRun, OPEN_HOURS, type OwnChange, RULE_MINUTE, type RunId } from '../data/runs';
import { WALK_MINUTES } from '../data/whatIf';
import type { Run } from '../useRuns';
import { andList, levelList, num, ownText, pct, RUN_NAME } from './format';

interface Props {
  /** "Fri 24 Apr" */
  dayLabel: string;
  plan: DayFloorPlan | null;
  buffer: number;
  office: number[];
  /** Names of the floors the rule does not decide, e.g. "Ground floor", "Level 1". */
  alwaysOpen: string[];
  /** "Whole building" or the open floor's name. */
  scope: string;
  k: Kpis;
  /** Half hour the figures are for, and whether that is the busiest one instead of the selected one. */
  reportLabel: string;
  busiest: boolean;
  clockLabel: string;
  /**
   * Booked desks nobody used all day, out of the booked desks with sensor data (same scope as the figures). Always
   * from the unchanged day: a booking moved by an action covers two desks.
   */
  wholeDay: { unused: number; basis: number } | null;
  /** The runs of the selected day, the shown one, and what the visitor changed (see useRuns.ts). */
  runs: Run[];
  shown: RunId;
  yours: { base: BaseRun; changes: OwnChange[] } | null;
  /** Label of each half hour. */
  slots: string[];
  onClose: () => void;
}

/** "How this is calculated": every number on screen with the rule and the counts behind it, for the selected day. */
export function CalculationPanel({ dayLabel, plan, buffer, office, alwaysOpen, scope, k, reportLabel, busiest, clockLabel, wholeDay, runs, shown, yours, slots, onClose }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const c = k.counts;
  const first = office[0], last = office[office.length - 1];
  const closes = (r: Run | undefined) => (r?.day.changes?.closures.length ?? 0) > 0;
  const shownCloses = closes(runs.find((r) => r.id === shown));

  return (
    <section className="grow calc" aria-labelledby="calc-title">
      <div className="section-head">
        <h2 id="calc-title" ref={heading} tabIndex={-1}>How this is calculated</h2>
        <button className="link" onClick={onClose}>Close</button>
      </div>

      <h3>Floors needed · {dayLabel}</h3>
      {plan ? (
        <ol className="steps">
          <li>{num(plan.booked)} office desks are booked.</li>
          <li>Plus {pct(buffer)} for people who come without booking: {num(plan.needed)} desks.</li>
          <li>
            {plan.open.length === 0
              ? 'No floor is needed for that.'
              : plan.open.length === plan.floors
                ? `That takes all ${plan.floors} office floors (${num(plan.openDesks)} desks).`
                : `The fewest floors with that many desks: ${levelList(plan.open)} (${num(plan.openDesks)} desks).`}
          </li>
          {plan.open.length > 0 && <li>{num(plan.moved)} of the {num(plan.booked)} bookings would have to move to another floor.</li>}
          <li>
            Check afterwards: {num(plan.used)} office desks were really used that day
            {plan.used > plan.openDesks ? ', more than the open floors have.' : '.'}
          </li>
        </ol>
      ) : (
        <p>The building is closed on this day.</p>
      )}
      <p className="muted">
        Office floors are levels {first} to {last}. {andList(alwaysOpen)} always stay open. The rule uses only the
        bookings, which are known in the morning; the sensors are not asked. If several combinations have that few
        floors, it takes the one with the most bookings on it, so the fewest people move. Not considered: teams sitting
        together, meeting rooms on the closed floors.
      </p>

      <RunsExplained dayLabel={dayLabel} plan={plan} office={office} runs={runs} yours={yours} slots={slots} />

      {runs.some(closes) && (
        <>
          <h3>When a floor is closed</h3>
          <ol className="steps">
            <li>
              People at a desk on a closed floor get up at the closing time and sit down at a free desk about{' '}
              {WALK_MINUTES} minutes later. Free means nobody booked or used it that day, on an open office floor:
              same wing first, then the nearest floor, then the lowest desk number. The fixed rule closes before
              anybody is in, so nobody has to get up.
            </li>
            <li>Bookings that have not ended move with them. People who arrive later go straight to their new desk; people without a booking look for one when they arrive.</li>
            <li>If no desk is free, the person goes home and the booking ends.</li>
            <li>Meetings on a closed floor end at the closing time; meetings that would start while it is closed do not take place.</li>
            <li>
              A reopened floor can be used again: its own people without a booking go there when they arrive, others can
              take the desks nobody had there that day. Nobody moves back, and the desks people moved away from stay
              reserved.
            </li>
          </ol>
          <p>
            The 3D view, the floor list and the desk figures below show the run you chose
            ({RUN_NAME[shown]}). “Floors needed” above and the bookings nobody used all day are from the unchanged day.
          </p>
        </>
      )}

      <h3>Desk figures · {scope}, {reportLabel}</h3>
      {busiest && <p>No desk is booked or used at {clockLabel}, so these are the figures for {reportLabel}, the building’s busiest half hour of the day.</p>}
      <p className="muted">
        A desk counts as booked in a half hour when a booking covers at least half of it, and as used when its sensor
        saw somebody for at least half of it. Desks without sensor data are left out; desks on a closed floor count as
        free.
      </p>
      <dl className="rules">
        <dt>Utilisation {pct(k.utilisation)}</dt>
        <dd>{num(c.used)} desks used ÷ {num(c.known)} desks with data.</dd>
        <dt>Booking rate {pct(k.bookingRate)}</dt>
        <dd>{num(c.booked)} desks booked ÷ {num(c.known)} desks with data.</dd>
        <dt>No-show rate {pct(k.noShowRate)}</dt>
        <dd>
          {num(c.noshow)} booked desks empty in this half hour ÷ {num(c.booked)} booked desks. A desk sensor sees a lunch
          break or a late arrival as empty, so they count here.
          {wholeDay && wholeDay.basis > 0 && (
            <> Bookings nobody used all day{shownCloses ? ' (unchanged day)' : ''}: {pct(wholeDay.unused / wholeDay.basis)} ({num(wholeDay.unused)} of {num(wholeDay.basis)}).</>
          )}
        </dd>
        <dt>Peak today {pct(k.peak)}</dt>
        <dd>The highest utilisation of any half hour of the day{k.peak > 0 && `, at ${k.peakSlot}`}.</dd>
      </dl>
    </section>
  );
}

/** "10 floors × 15 h = 150 h", or with floors closed for part of the day "195 h − 35 h closed = 160 h". */
function hoursText(run: Run, office: number[]): string {
  const { from, to } = OPEN_HOURS;
  const perFloor = (to - from) / 60;
  const hours = run.figures?.openFloorHours ?? 0;
  const partly = run.day.changes?.closures.some((c) => c.from < to && c.to > from && (c.from > from || c.to < to));
  if (partly) return `${num(office.length * perFloor)} h − ${num(office.length * perFloor - hours)} h closed = ${num(hours)} h`;
  const open = hours / perFloor;
  return `${open} ${open === 1 ? 'floor' : 'floors'} × ${perFloor} h = ${num(hours)} h`;
}

/** The section "Who runs the building": what each run does, and the four figures with the counts behind them. */
function RunsExplained({ dayLabel, plan, office, runs, yours, slots }: Pick<Props, 'dayLabel' | 'plan' | 'office' | 'runs' | 'yours' | 'slots'>) {
  const rule = runs.find((r) => r.id === 'rule');
  if (!plan || !rule?.figures) return null;
  const closed = rule.actions.map((a) => a.floor);
  const { moved, withoutDesk } = rule.figures;
  const hours = `${slotLabel(OPEN_HOURS.from)} to ${slotLabel(OPEN_HOURS.to)}`;
  return (
    <>
      <h3>Who runs the building · {dayLabel}</h3>
      <p>
        The same simulated day, run in different ways: the same people, bookings and arrival times, only the open floors
        differ.
      </p>
      <ol className="steps">
        <li>{RUN_NAME.open}: every floor stays open.</li>
        <li>
          {RUN_NAME.rule}: at {slotLabel(RULE_MINUTE)}, before anybody can arrive, it closes the office floors the plan
          above does not need{closed.length > 0 ? `: ${levelList(closed)}` : ', today none'}. It does not react during the day.
        </li>
        {yours && <li>{RUN_NAME.yours}: {ownText(yours)}.</li>}
      </ol>
      <dl className="rules">
        <dt>Open floor hours</dt>
        <dd>
          The hours each office floor is open from {hours}, when people can be in the building, added up.
          {runs.map((r) => <span key={r.id} className="count">{RUN_NAME[r.id]}: {hoursText(r, office)}</span>)}
        </dd>
        <dt>Moved to another floor</dt>
        <dd>
          People whose desk or booking was on a closed floor and who got a free desk on another one. A booking moves even
          if the person then does not come: nobody knows that yet.
          {closed.length > 0 && (
            <span className="count">
              {RUN_NAME.rule}: {num(plan.moved)} bookings (from the plan above) + {num(moved + withoutDesk - plan.moved)} people
              without a booking = {num(moved)} moved + {num(withoutDesk)} without a desk
            </span>
          )}
        </dd>
        <dt>Without a desk</dt>
        <dd>
          People from a closed floor who found no free desk and went home.
          {withoutDesk > 0 && (
            <span className="count">
              {RUN_NAME.rule}: {num(plan.booked)} bookings + {num(plan.openDesks + withoutDesk - plan.booked)} people without a booking need
              {' '}{num(plan.openDesks + withoutDesk)} desks, the open floors have {num(plan.openDesks)}. A booked desk stays reserved
              even if nobody comes.
            </span>
          )}
          {' '}Not in any column: on three very busy days (7 April, 19 and 26 May) a few people without a booking find their own
          floor full and leave without looking on other floors. That happens in every run alike, so the difference between
          the runs is right.
        </dd>
        <dt>Fullest half hour</dt>
        <dd>
          The highest share of open office desks that are booked or in use, from {hours}. A booked desk counts even when
          nobody sits at it, because nobody else can take it. Desks on closed floors and desks without sensor data are
          left out. “Busiest” and “Peak today” count only desks in use, not empty booked ones, so they can name another
          half hour.
          {runs.map(({ id, figures }) => figures?.fullest && (
            <span key={id} className="count">
              {RUN_NAME[id]}: {num(figures.fullest.taken)} of {num(figures.fullest.desks)} desks at {slots[figures.fullest.slot]} = {pct(figures.fullest.share)}
            </span>
          ))}
        </dd>
      </dl>
    </>
  );
}
