/** Cause and effect in a few words: what was changed, and what is different from the normal day so far. Pure. */
import { TWIN } from '../../tools/assumptions.ts';
import { airOutside, sunAt } from './climate.ts';
import { boilerAt, type Change, CORES, isToday, type Outdoors, pumpAt, stateOf, type Thing, TODAY } from './format.ts';
import { FROM, type Run, type Total } from './track.ts';

/** `weight`: how much would be missing without it, for `shorten`. */
export interface Step { text: string; kind: 'bad' | 'fine'; weight: number }
const num = (n: number) => Math.round(n).toLocaleString('en-GB');
const people = (n: number) => `${num(n)} ${Math.round(n) === 1 ? 'person' : 'people'}`;

export const nameOf = (thing: Thing, which: number): string =>
  thing === 'lift' ? `Lift ${(which & 1) + 1} ${CORES[which >> 1] ?? ''}` : thing === 'pump' ? `Pump ${which + 1}` : thing === 'unit' ? `Cooling unit ${which + 1}` : thing === 'canteen' ? 'Canteen' : thing === 'boiler' ? 'Boiler' : `Level ${which}`;
export const wordFor = (c: Pick<Change, 'thing' | 'to'>, several = false): string =>
  c.to === 'broken' ? (c.thing === 'boiler' ? 'leaking' : 'bearing broken') : c.thing === 'floor' || c.thing === 'canteen' ? (c.to === 'on' ? 'open again' : 'closed') : c.to === 'on' ? (several ? 'run again' : 'runs again') : 'stopped';

const SKIES = { clear: 'clear sky', clouds: 'cloudy', rain: 'rain' }, SIDES = ['west', 'south', 'east'], FACES = [247, 180, 90]; // degrees from north their long walls face
/** °C with one digit, never "-0.0". */
const degrees = (c: number) => (Math.round(c * 10) / 10 || 0).toFixed(1);
export const weatherText = (o: Outdoors): string => `${o.high}°, ${SKIES[o.sky]}, ${o.season}`;
export const blindsText = (o: Outdoors): string => (o.blinds === 'up' ? 'Blinds stay up' : o.blinds === 'down' ? 'Blinds stay down' : 'Blinds by themselves');

/** Longest queue anywhere at a time. */
function longest(run: Run, t: number): number { let most = 0; for (let i = 0; i < run.per.queue; i++) most = Math.max(most, run.at('queue', t, i)); return most; }

/** People who are too warm, too cold or wait long: the red on the time line. */
export const trouble = (run: Run, t: number): number => run.total('warm', t) + run.total('cold', t) + run.total('long', t);
/** At most so many steps, in their order: what happens to people stays, then why. */
export function shorten(steps: readonly Step[], most: number): Step[] {
  const kept = [...steps];
  while (kept.length > Math.max(1, most)) kept.splice(kept.indexOf(kept.reduce((a, b) => (b.weight < a.weight ? b : a))), 1);
  return kept;
}

/** What follows from the changes so far; the causes themselves stand in the list of changes. */
export function story(run: Run, normal: Run, changes: readonly Change[], t: number, o: Outdoors = TODAY): Step[] {
  const other = !isToday(o), first = other ? FROM : Math.min(...changes.map((c) => c.at));
  if ((!changes.length && !other) || t < first) return [];
  const out: Step[] = [], bad = (text: string, weight = 3) => out.push({ text, kind: 'bad', weight }), fine = (text: string, weight = 1) => out.push({ text, kind: 'fine', weight });
  const more = (k: Total) => run.total(k, t) - normal.total(k, t), touched = (thing: Thing) => changes.some((c) => c.thing === thing && c.at <= t);
  const off = (thing: Thing, n: number) => Array.from({ length: n }, (_, i) => i).filter((i) => (thing === 'pump' ? !pumpAt(changes, i, t, TWIN.pump.broken).runs : stateOf(changes, thing, i, t).is === 'off')).length;

  const moved = more('moved'), home = more('home'), climbed = more('climbed'), outside = more('outside');

  // Water and warmth
  const water = Array.from({ length: run.levels }, (_, l) => run.at('water', t, l)), wings = water.map((_, l) => SIDES.map((_x, w) => run.room(l, t, w))), hottest = wings.map((x) => Math.max(...x)), coldest = wings.map((x) => Math.min(...x)), top = hottest.indexOf(Math.max(...hottest));
  const pumps = off('pump', 2), dry = water.findIndex((w, l) => w < 5 && water.slice(l).every((x) => x < 5)), least = Math.min(...water);
  if (touched('pump') || touched('unit')) {
    if (pumps === 2 || off('unit', 5) === 5) bad('No cold water on any floor');
    else if (dry > 0) bad(`Too little pressure: no cold water from level ${dry} up`);
    else if (least < 90) bad(pumps ? `Less pressure: too little cold water from level ${water.findIndex((w) => w < 90)} up` : 'Not enough cold water for the whole building');
    // Not when it has already got warm: in the evening the water is enough again, but people have gone.
    else if ((pumps || off('unit', 5)) && (hottest[top] as number) <= 25.2 && moved <= 0.5 && home <= 0.5) fine(`The other ${!pumps ? 'cooling units still make' : off('unit', 5) ? 'pump and cooling units still make' : 'pump still makes'} up for it`);
  } else if (least < 90 && (hottest[top] as number) > 25.2) bad('More heat than all five cooling units can take away');
  // The side the sun has shone on, where nothing keeps it out.
  const sides = SIDES.map((_, w) => wings.slice(0, 13).reduce((s, x) => s + (x[w] as number), 0) / 13), most = sides.indexOf(Math.max(...sides)), few = sides.indexOf(Math.min(...sides)), apart = (sides[most] as number) - (sides[few] as number);
  if (o.blinds === 'up' && o.sky === 'clear' && apart > 0.7) bad(`${sunAt(o, t)(FACES[most] as number) > 200 ? 'The sun shines in' : 'The sun was here'}: the ${SIDES[most]} is ${apart.toFixed(1)}° warmer than the ${SIDES[few]}`, 2);
  /** A level, and which side of it if the others differ. */
  const place = (l: number, c: number) => { const x = wings[l] as number[]; return `${l ? `Level ${l}` : 'The ground floor'}${Math.max(...x) - Math.min(...x) > 1.5 ? ` ${SIDES[x.indexOf(c)]}` : ''}`; };
  const count = (n: number, word: string) => (n === run.levels ? `, every floor ${word}` : n > 1 ? `, ${n} floors ${word}` : '');
  if ((hottest[top] as number) > 25.2) bad(`${place(top, hottest[top] as number)} is at ${degrees(hottest[top] as number)}°${count(hottest.filter((c) => c > TWIN.heat.warm).length, 'above 26°')}`, 2.5);
  const boiler = boilerAt(changes, t), low = coldest.indexOf(Math.min(...coldest)), needed = airOutside(o, t) < TWIN.climate.air.incoming;
  if (touched('boiler') && boiler.gives < 1) {
    if (!needed) fine('Nobody needs the boiler while it is this warm outside');
    else bad(boiler.runs ? `The boiler loses water: it gives ${num(boiler.gives * 100)}%` : t >= TWIN.climate.hours[0] * 3600 && t < TWIN.climate.hours[1] * 3600 ? 'No heating: the air from outside comes in cold' : 'No heating');
  }
  if ((coldest[low] as number) < 19) bad(`${place(low, coldest[low] as number)} is at ${degrees(coldest[low] as number)}°${count(coldest.filter((c) => c < TWIN.cold.cold).length, 'below 18°')}`, 2.5);
  else if (other && boiler.gives === 1 && run.at('heat', t, 5) >= 15) fine('The boiler keeps it warm inside');
  // People
  if (moved > 0.5) bad(`${people(moved)} moved to another desk`, 4);
  if (home > 0.5) bad(`${people(home)} went home`, 5);
  if (climbed >= 3) bad(`${num(climbed)} long climbs by the stairs`);
  if (outside > 0.5) bad(`${people(outside)} went out for lunch instead`, 4);
  const eat = more('canteen');
  if (eat >= 5) fine(`${num(eat)} more people eat in the canteen`);
  const queue = longest(run, t);
  if (queue >= 8 && queue >= longest(normal, t) + 4) bad(`${queue} people wait in one queue`);
  const arrived = run.total('arrived', t) - run.total('arrived', first), late = arrived > 15 ? (more('late') / arrived) : 0;
  if (late > 0.4) bad(`People reach their desk ${late.toFixed(1)} min later`);
  const lifts = changes.filter((c) => c.thing === 'lift').map((c) => c.at), since = Math.min(...lifts), stopped = off('lift', 6);
  if (late <= 0.4 && stopped > 0 && stopped < 6 && t - since > 600) {
    // Minutes waited by all together since the first lift was stopped. A few minutes in the whole building are nothing.
    const usual = normal.total('waited', t) - normal.total('waited', since), longer = run.total('waited', t) - run.total('waited', since) - usual;
    if (longer > 5 && longer > 0.25 * usual) bad(usual > 5 ? `People wait ${num((longer / usual) * 100)}% longer for a lift` : 'People wait longer for a lift');
    else if (climbed < 3) fine('The other lifts cope: hardly anybody waits longer');
  }
  if (!out.length) {
    // What is still to come, and whether one can see it on the time line: 4% of its height is a line of 1.5 pixels.
    const end = Math.min(run.ready, normal.ready) - 60, worse = (['moved', 'home', 'waited', 'outside'] as const).some((k) => run.total(k, end) > normal.total(k, end) * 1.25 + 5 && run.total(k, end) - normal.total(k, end) > more(k) + 5);
    let red = 0, most = 0;
    for (let m = FROM; m <= end; m += 300) { most = Math.max(most, normal.total('inside', m)); if (m > t) red = Math.max(red, trouble(run, m)); }
    fine(red > 0.04 * most ? 'Nothing to see yet: the red on the time line shows when' : worse || t - first < 900 ? 'Nothing to see yet …' : 'Nobody notices');
  }
  return out;
}
