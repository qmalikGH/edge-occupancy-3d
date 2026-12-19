import { useEffect, useRef } from 'react';
import { slotLabel } from '../data/derive';
import type { Disturbance, Report } from '../data/disturbances';
import { type DayFloorPlan, FLOOR_BUFFER, type FloorPlan } from '../data/floorsNeeded';
import type { Kpis } from '../data/occupancy';
import { ASK_MINUTES, type Recordings } from '../data/recordings';
import { EVENING_BUFFER, EVENING_MINUTE, OPEN_HOURS, type Reaction, RULE_MINUTE, type RunId } from '../data/runs';
import { WALK_MINUTES } from '../data/whatIf';
import type { Weather } from '../data/weather';
import type { Run, Yours } from '../useRuns';
import { EnergyExplained } from './EnergyExplained';
import { andList, answerText, disturbanceText, levelList, lower, num, ownText, pct, recordedText, RUN_NAME } from './format';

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
  /** What the fixed rule worked out for 18:00. */
  evening: FloorPlan | null;
  /** What goes wrong on the day, and what the fixed rule did about it. */
  disturbance: Disturbance | null;
  reactions: readonly Reaction[];
  /** The AI recordings (null: none) and the one in the "AI" column. */
  ai: Recordings | null;
  recording: number;
  /** Whether the table can show the sums of all days. */
  allDays: boolean;
  /** The weather of the day, and how many days the electricity is summed over (null: no sums). */
  weather: Weather | undefined;
  energyDays: number | null;
  yours: Yours | null;
  /** Label of each half hour. */
  slots: string[];
  onClose: () => void;
}

/** "How this is calculated": every number on screen with the rule and the counts behind it, for the selected day. */
export function CalculationPanel({ dayLabel, plan, buffer, office, alwaysOpen, scope, k, reportLabel, busiest, clockLabel, wholeDay, runs, shown, evening, disturbance, reactions, ai, recording, allDays, weather, energyDays, yours, slots, onClose }: Props) {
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
        Office floors are levels {first} to {last}. {andList(alwaysOpen)} always stay open. This plan uses only the
        bookings, which are known in the morning; the sensors are not asked. If several combinations have that few
        floors, it takes the one with the most bookings on it, so the fewest people move. Not considered: teams sitting
        together, meeting rooms on the closed floors.
      </p>

      {disturbance && <DisturbanceExplained dayLabel={dayLabel} disturbance={disturbance} />}

      <RunsExplained dayLabel={dayLabel} plan={plan} office={office} runs={runs} evening={evening} disturbance={disturbance} reactions={reactions} ai={ai} recording={recording} allDays={allDays} yours={yours} slots={slots} />

      {runs.some(closes) && (
        <>
          <h3>When a floor is closed</h3>
          <ol className="steps">
            <li>
              People at a desk on a closed floor get up at the closing time and sit down at a free desk about{' '}
              {WALK_MINUTES} minutes later, on an open office floor: same wing first, then the nearest floor, then the
              lowest desk number. At {slotLabel(RULE_MINUTE)} nobody is in yet, so nobody has to get up.
            </li>
            <li>
              A desk is free when no booking on it is running or still to come and nobody needs it any more that day. A
              desk whose user is at lunch is not free, and neither is one that somebody without a booking will use later
              that day.
            </li>
            <li>Bookings that have not ended move with them. People who arrive later go straight to their new desk; people without a booking look for one when they arrive.</li>
            <li>If no desk is free, the person goes home and the booking ends.</li>
            <li>Meetings on a closed floor end at the closing time; meetings that would start while it is closed do not take place.</li>
            <li>
              A reopened floor can be used again: its own people without a booking go there when they arrive, and its free
              desks are there for others. Nobody moves back.
            </li>
          </ol>
          <p>
            The 3D view, the floor list and the desk figures below show the run you chose
            ({RUN_NAME[shown]}). “Floors needed” above and the bookings nobody used all day are from the unchanged day.
          </p>
        </>
      )}

      <EnergyExplained dayLabel={dayLabel} runs={runs} shown={shown} weather={weather} days={energyDays} />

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

/** The section "What goes wrong": what happens in the simulation, with the invented numbers. */
function DisturbanceExplained({ dayLabel, disturbance }: { dayLabel: string; disturbance: Disturbance }) {
  const { outage, reports: [report] } = disturbance;
  return (
    <>
      <h3>What goes wrong · {dayLabel}</h3>
      <ol className="steps">
        <li>{disturbanceText(disturbance, dayLabel)}</li>
        {outage && (
          <>
            <li>It is the same floor in every run; if two floors have the most bookings, the lower one. If a run had it closed already, nobody there has to move.</li>
            <li>
              A floor without power is like a closed floor (see below), only nobody can reopen it. Floors opened at the same
              minute already count when its people look for a free desk. It does not count as open in the open floor hours.
            </li>
            {report.kind === 'out' && report.until !== null && (
              <li>From {slotLabel(report.until)} it can be used again, but stays closed until somebody opens it. With “{RUN_NAME.open}” that happens at once.</li>
            )}
          </>
        )}
        {report.kind === 'more-people' && (
          <li>
            They look for a free desk when they arrive, never at one that is booked or that somebody else will still need. Finding
            their first desk does not count as moving. Who finds none goes home and counts as without a desk.
          </li>
        )}
        {report.kind === 'early-leave' && (
          <li>Their bookings end with the half hour in which they leave. Bookings of people who never came run on: the building cannot know. Meeting rooms and guests on level 1 are not affected.</li>
        )}
        <li>Before {slotLabel(report.minute)} the day is exactly the one without a disturbance.</li>
      </ol>
      <p className="muted">What goes wrong, when and how many people it affects is invented, like all occupancy values here.</p>
    </>
  );
}

/** How many desks the rule needed at a report, in words. */
function neededText({ report, plan }: Reaction): string {
  const early = report.kind === 'early-leave', people = report.kind === 'more-people' ? report.people : 0;
  const buffer = early ? EVENING_BUFFER : FLOOR_BUFFER;
  const desks = `${num(plan.booked - people)} ${early ? 'desks on the open floors are in use or have a booking that is still running' : 'desks are booked or in use'}`;
  const all = plan.booked * (1 + buffer) > plan.desks;
  return `${desks}${people > 0 ? `, and ${num(people)} people are announced` : ''}. With ${pct(buffer)} added that makes `
    + `${all ? `more than the ${num(plan.desks)} desks there are` : `${num(plan.needed)} desks`}.`;
}

const WHY: Record<Report['kind'], string> = {
  out: 'when the floor fails, it takes step 1 again, without that floor',
  back: 'when the floor is back, it takes step 1 again',
  'more-people': 'when the people are announced, it takes step 1 again',
  'early-leave': 'when those who leave early are gone, it takes step 2 for the first time',
};

/** The section "Who runs the building": what each run does, and the four figures with the counts behind them. */
function RunsExplained({ dayLabel, plan, office, runs, evening, disturbance, reactions, ai, recording, allDays, yours, slots }: Pick<Props, 'dayLabel' | 'plan' | 'office' | 'runs' | 'evening' | 'disturbance' | 'reactions' | 'ai' | 'recording' | 'allDays' | 'yours' | 'slots'>) {
  const rule = runs.find((r) => r.id === 'rule');
  if (!plan || !rule?.figures || !evening) return null;
  const closedAt = (minute: number) => rule.actions.filter((a) => a.minute === minute && a.kind === 'close').map((a) => a.floor);
  const morning = closedAt(RULE_MINUTE), later = closedAt(EVENING_MINUTE);
  const { moved, withoutDesk } = rule.figures;
  // Who had to move under the rule, or found no desk, by when it happened first.
  const first = new Map<string, number>();
  for (const m of [...(rule.day.changes?.firstDesks ?? []).filter((d) => d.to === null), ...(rule.day.changes?.moves ?? [])]) {
    first.set(m.person_id, Math.min(m.minute, first.get(m.person_id) ?? Infinity));
  }
  const movedAt = (minute: number) => [...first.values()].filter((m) => m === minute).length;
  // The steps in between, only with a disturbance: the failure and the rule's reaction to each report.
  const between = [...new Set([...(disturbance?.outage ? [disturbance.outage.from] : []), ...reactions.map((r) => r.minute)])];
  const asTheyArrived = first.size - plan.moved - movedAt(EVENING_MINUTE) - between.reduce((s, m) => s + movedAt(m), 0);
  const name = (r: Run) => (r.id === 'ai' ? `AI recording ${recording}` : RUN_NAME[r.id]);
  const hours = `${slotLabel(OPEN_HOURS.from)} to ${slotLabel(OPEN_HOURS.to)}`;
  return (
    <>
      <h3>Who runs the building · {dayLabel}</h3>
      <p>
        The same simulated day, run in different ways: the same people, bookings and arrival times, only the open floors
        differ.
      </p>
      <ol className="steps">
        <li>{RUN_NAME.open}: every floor stays open{disturbance?.outage && ', except the one without power'}.</li>
        <li>
          {RUN_NAME.rule}, step 1: at {slotLabel(RULE_MINUTE)}, before anybody can arrive, it closes the office floors the
          plan above does not need{morning.length > 0 ? `: ${levelList(morning)}` : ', today none'}.
        </li>
        {reactions.map((r) => (
          <li key={r.minute}>
            {RUN_NAME.rule}, because of the disturbance: at {slotLabel(r.minute)}, {WHY[r.report.kind]}. {neededText(r)} Result:{' '}
            {lower(answerText({ close: r.closed, open: r.opened }))}.
          </li>
        ))}
        <li>
          {RUN_NAME.rule}, step 2: at {slotLabel(EVENING_MINUTE)}, when most people have left, {num(evening.booked)} desks on
          the open floors are in use or have a booking that is still running. Plus {pct(EVENING_BUFFER)}: {num(evening.needed)} desks.
          It keeps {evening.open.length > 0 ? levelList(evening.open) : 'no floor'} ({num(evening.openDesks)} desks){' '}
          {later.length > 0 ? `and closes ${levelList(later)}.` : 'and closes nothing more.'}
        </li>
        {ai && <li>{RUN_NAME.ai}: a recording of what an AI model decided, hour by hour. See below.</li>}
        {yours && <li>{RUN_NAME.yours}: {ownText(yours)}. The run it is built on does not react to your changes.</li>}
      </ol>
      <dl className="rules">
        <dt>Open floor hours</dt>
        <dd>
          The hours each office floor is open from {hours}, when people can be in the building, added up.
          {runs.map((r) => <span key={r.id} className="count">{name(r)}: {hoursText(r, office)}</span>)}
        </dd>
        <dt>Moved to another floor</dt>
        <dd>
          People whose desk or booking was on a floor when it closed and who got a free desk on another one, each person
          once. A booking moves even if the person then does not come: nobody knows that yet.
          {moved + withoutDesk > 0 && (
            <span className="count">
              {RUN_NAME.rule}: {num(plan.moved)} bookings at {slotLabel(RULE_MINUTE)} (from the plan above)
              + {num(asTheyArrived)} people without a booking as they arrived
              {between.filter((m) => movedAt(m) > 0).map((m) => ` + ${num(movedAt(m))} more at ${slotLabel(m)}`)}
              {' '}+ {num(movedAt(EVENING_MINUTE))} more people at {slotLabel(EVENING_MINUTE)} = {num(moved + withoutDesk)}
              {withoutDesk > 0 && `, of whom ${num(withoutDesk)} without a desk`}
            </span>
          )}
        </dd>
        <dt>Without a desk</dt>
        <dd>
          People from a closed floor{disturbance?.id === 'more-people' && ', and additional people,'} who found no free desk and went home. Not in any column: on three very busy days (7
          April, 19 and 26 May) a few people without a booking find their own floor full and leave without looking on
          other floors. That happens in every run alike, so the difference between the runs is right.
        </dd>
        <dt>Fullest half hour</dt>
        <dd>
          The highest share of open office desks that are booked or in use, from {hours}. A booked desk counts even when
          nobody sits at it, because nobody else can take it. Desks on closed floors and desks without sensor data are
          left out. “Busiest” and “Peak today” count only desks in use, not empty booked ones, so they can name another
          half hour.
          {runs.map((r) => r.figures?.fullest && (
            <span key={r.id} className="count">
              {name(r)}: {num(r.figures.fullest.taken)} of {num(r.figures.fullest.desks)} desks at {slots[r.figures.fullest.slot]} = {pct(r.figures.fullest.share)}
            </span>
          ))}
        </dd>
      </dl>

      {ai && (
        <>
          <h3>The AI operator</h3>
          <p>
            An AI model ({ai.model}) ran this simulated building. These are recordings, made once {recordedText(ai.recorded)}: the
            app replays the decisions and asks no AI.
          </p>
          <ol className="steps">
            <li>
              It was asked {ASK_MINUTES.length} times a day, at every full hour from {slotLabel(ASK_MINUTES[0] ?? 0)} to {slotLabel(ASK_MINUTES.at(-1) ?? 0)}:
              which floors to close, which to reopen, and why. One answer an hour; the simulation refuses what is not possible.
              The reasons are shown as the AI wrote them; the numbers in them are its own and can be wrong.
            </li>
            <li>
              It saw what the building knows at that minute: the day’s bookings, what the desk sensors have seen so far, and
              what its own decisions did. Not who is still to come, who will not come, when people leave, or any other day.
              The fixed rule works with the same figures.
            </li>
            {disturbance && (
              <li>
                It was told what went wrong at {andList(disturbance.reports.map((r) => slotLabel(r.minute)))}, with the same facts and at the same
                time as the rule. Nobody had warned it that something could go wrong. Its answers before that come from the
                recording with the same number of the day without a disturbance; from then on it was asked again. Its figures
                cover the whole day, so they include whoever had no desk before that.
              </li>
            )}
            <li>
              Its goal, in this order: nobody without a desk, few open floor hours, few people who have to move. It was told
              that desks for the bookings plus {pct(FLOOR_BUFFER)} were almost always enough, which is the rule’s experience,
              but not the rule or its plan.
            </li>
            <li>
              It does not always decide the same. So there are {Object.values(ai.days)[0]?.length} recordings of every day: the table
              starts with the first one, never the best one, until you pick another. Under it are the lowest and highest
              figure of all. None was left out.
            </li>
          </ol>
          {allDays && (
            <p>
              “All {Object.keys(ai.days).length} days” adds up each figure over all open days. The AI column adds up the recordings with the
              same number, so there are {Object.values(ai.days)[0]?.length} sums. Each is compared with the rule’s sum by the goal above, in
              its order: the run with fewer people without a desk wins, however many floor hours it has; if that is equal,
              the one with fewer open floor hours; if those are equal too, the one with fewer moves. “Day by day” makes
              the same comparison for every recording of every single day.
            </p>
          )}
          <p className="muted">
            Not a test on unknown days: the rule’s settings ({pct(FLOOR_BUFFER)}, {slotLabel(EVENING_MINUTE)}, {pct(EVENING_BUFFER)}) were chosen by
            trying them on these same days, and the AI’s instruction was tried on three of them before the recording
            {disturbance && ', the wording of the news on two'}.
          </p>
        </>
      )}
    </>
  );
}
