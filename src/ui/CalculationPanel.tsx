import { useEffect, useRef } from 'react';
import type { DayChanges } from '../data/actions';
import type { DayFloorPlan } from '../data/floorsNeeded';
import type { Kpis } from '../data/occupancy';
import { andList, levelList, num, pct } from './format';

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
  /** The selected day's actions ("Level 8 closed from 11:00") and what they did; null without actions. */
  whatIf: { title: string; changes: DayChanges; walkMinutes: number } | null;
  onClose: () => void;
}

/** "How this is calculated": every number on screen with the rule and the counts behind it, for the selected day. */
export function CalculationPanel({ dayLabel, plan, buffer, office, alwaysOpen, scope, k, reportLabel, busiest, clockLabel, wholeDay, whatIf, onClose }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const c = k.counts;
  const first = office[0], last = office[office.length - 1];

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

      {whatIf && (
        <>
          <h3>What if · {whatIf.title}</h3>
          <ol className="steps">
            <li>
              People at a desk on a closed floor get up at the closing time and sit down at a free desk about{' '}
              {whatIf.walkMinutes} minutes later. Free means nobody booked or used it that day, on an open office floor:
              same wing first, then the nearest floor, then the lowest desk number.
            </li>
            <li>Bookings that have not ended move with them. People who arrive later go straight to their new desk; people without a booking look for one when they arrive.</li>
            <li>If no desk is free, the person goes home and the booking ends.</li>
            <li>Meetings on a closed floor end at the closing time; meetings that would start while it is closed do not take place.</li>
            <li>A reopened floor takes people without a booking who arrive after that. Nobody moves back.</li>
          </ol>
          <p>
            {num(whatIf.changes.moved)} {whatIf.changes.moved === 1 ? 'person' : 'people'} moved, {num(whatIf.changes.withoutDesk)} found
            no desk (bookings of people who then do not come move too). The figures at the top and the 3D view show the
            day with these changes; “Floors needed” above and the bookings nobody used all day are from the unchanged
            day.
          </p>
        </>
      )}

      <h3>The figures at the top · {scope}, {reportLabel}</h3>
      {busiest && <p>No desk is booked or used at {clockLabel}, so these are the figures for {reportLabel}, the building’s busiest half hour of the day.</p>}
      <p className="muted">
        A desk counts as booked in a half hour when a booking covers at least half of it, and as used when its sensor
        saw somebody for at least half of it. Desks without sensor data are left out.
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
            <> Bookings nobody used all day{whatIf ? ' (unchanged day)' : ''}: {pct(wholeDay.unused / wholeDay.basis)} ({num(wholeDay.unused)} of {num(wholeDay.basis)}).</>
          )}
        </dd>
        <dt>Peak today {pct(k.peak)}</dt>
        <dd>The highest utilisation of any half hour of the day, at {k.peakSlot}.</dd>
      </dl>
    </section>
  );
}
