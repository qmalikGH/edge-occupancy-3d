/** Cause and effect in a few words: what was changed, and what is different from the normal day so far. Pure. */
import { TWIN } from '../../tools/assumptions.ts';
import { type Change, CORES, pumpAt, stateOf, type Thing } from './format.ts';
import type { Run, Total } from './track.ts';

export interface Step { text: string; kind: 'cause' | 'bad' | 'fine' }
const num = (n: number) => Math.round(n).toLocaleString('en-GB');
const people = (n: number) => `${num(n)} ${Math.round(n) === 1 ? 'person' : 'people'}`;

export const nameOf = (thing: Thing, which: number): string =>
  thing === 'lift' ? `Lift ${(which & 1) + 1} ${CORES[which >> 1] ?? ''}` : thing === 'pump' ? `Pump ${which + 1}` : thing === 'unit' ? `Cooling unit ${which + 1}` : thing === 'canteen' ? 'Canteen' : `Level ${which}`;
export const wordFor = (c: Pick<Change, 'thing' | 'to'>, several = false): string =>
  c.to === 'broken' ? 'bearing broken' : c.thing === 'floor' || c.thing === 'canteen' ? (c.to === 'on' ? 'open again' : 'closed') : c.to === 'on' ? (several ? 'run again' : 'runs again') : 'stopped';

/** Longest queue anywhere at a time. */
function longest(run: Run, t: number): number { let most = 0; for (let i = 0; i < run.per.queue; i++) most = Math.max(most, run.at('queue', t, i)); return most; }

/** What follows from the changes so far; the causes themselves stand in the list of changes. */
export function story(run: Run, normal: Run, changes: readonly Change[], t: number): Step[] {
  const first = Math.min(...changes.map((c) => c.at));
  if (!changes.length || t < first) return [];
  const out: Step[] = [], bad = (text: string) => out.push({ text, kind: 'bad' }), fine = (text: string) => out.push({ text, kind: 'fine' });
  const more = (k: Total) => run.total(k, t) - normal.total(k, t), touched = (thing: Thing) => changes.some((c) => c.thing === thing && c.at <= t);
  const off = (thing: Thing, n: number) => Array.from({ length: n }, (_, i) => i).filter((i) => (thing === 'pump' ? !pumpAt(changes, i, t, TWIN.pump.broken).runs : stateOf(changes, thing, i, t).is === 'off')).length;

  // Water and warmth
  const water = Array.from({ length: run.levels }, (_, l) => run.at('water', t, l)), hottest = water.map((_, l) => run.room(l, t)), top = hottest.indexOf(Math.max(...hottest));
  const pumps = off('pump', 2), dry = water.findIndex((w, l) => w < 5 && water.slice(l).every((x) => x < 5)), least = Math.min(...water);
  if (touched('pump') || touched('unit')) {
    if (pumps === 2 || off('unit', 5) === 5) bad('No cold water on any floor');
    else if (dry > 0) bad(`Too little pressure: no cold water from level ${dry} up`);
    else if (least < 90) bad(pumps ? `Less pressure: too little cold water from level ${water.findIndex((w) => w < 90)} up` : 'Not enough cold water for the whole building');
    else if (pumps || off('unit', 5)) fine('The others still make up for it');
    const warm = hottest.filter((c) => c > 26).length;
    if ((hottest[top] as number) > 25.2) bad(`Level ${top} is at ${(hottest[top] as number).toFixed(1)}°${warm === run.levels ? ', every floor above 26°' : warm > 1 ? `, ${warm} floors above 26°` : ''}`);
  }
  // People
  const moved = more('moved'), home = more('home'), climbed = more('climbed'), outside = more('outside');
  if (moved > 0.5) bad(`${people(moved)} moved to a desk on another floor`);
  if (home > 0.5) bad(`${people(home)} went home`);
  if (climbed >= 3) bad(`${num(climbed)} long climbs by the stairs`);
  if (outside > 0.5) bad(`${people(outside)} went out for lunch instead`);
  const queue = longest(run, t);
  if (queue >= 8 && queue >= longest(normal, t) + 4) bad(`${queue} people wait in one queue`);
  const arrived = run.total('arrived', t) - run.total('arrived', first), late = arrived > 15 ? (more('late') / arrived) : 0;
  if (late > 0.4) bad(`People reach their desk ${late.toFixed(1)} min later`);
  const lifts = changes.filter((c) => c.thing === 'lift').map((c) => c.at), since = Math.min(...lifts), stopped = off('lift', 6);
  if (late <= 0.4 && stopped > 0 && stopped < 6 && t - since > 600) {
    // Minutes waited by all together since the first lift was stopped. A few minutes in the whole building are nothing.
    const longer = more('waited'), usual = normal.total('waited', t) - normal.total('waited', since);
    if (longer > 5 && longer > 0.25 * usual) bad(usual > 5 ? `People wait ${num((longer / usual) * 100)}% longer for a lift` : 'People wait longer for a lift');
    else if (climbed < 3) fine('The other lifts cope: hardly anybody waits longer');
  }
  if (!out.length) fine(t - first < 900 ? 'Nothing to see yet …' : 'Nobody notices');
  return out;
}
