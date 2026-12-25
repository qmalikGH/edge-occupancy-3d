/**
 * The start page, index.html: the clock (course.ts), the 3D view (TwinView.ts), what a visitor changes, and the few words at the edges. The day itself runs
 * in worker.ts; here it is only shown. After a change the day before it goes on being shown until the new one has caught up.
 */
import '@fontsource-variable/archivo/wght.css';
import { inject } from '@vercel/analytics';
import { TWIN } from '../../tools/assumptions';
import { parseManifest } from '../data/manifest';
import { clockText, DAY, MOMENTS, PACE_OF, paceOfDay, START } from './course';
import { type Change, isToday, type Outdoors, parseTwin, sameWeather, stateOf, type Thing, TODAY, type TwinFile } from './format';
import { blindsText, nameOf, shorten, type Step, story, trouble, weatherText, wordFor } from './story';
import { FROM, Run, type Total } from './track';
import { type Insets, type Subject, TwinView } from './TwinView';
import { weatherCard } from './weatherCard';
import type { FromWorker, ToWorker } from './engine';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const write = (el: Element, text: string) => { if (el.textContent !== text) el.textContent = text; };
const num = (n: number) => Math.round(n).toLocaleString('en-GB');
const button = (text: string, act: () => void, look = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.className = look; b.addEventListener('click', act); return b; };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, touch = matchMedia('(pointer: coarse)').matches;
/** A phone held upright, and one held sideways (twin.css has the same limits). */
const narrow = matchMedia('(max-width: 760px) and (min-height: 541px)'), low = matchMedia('(max-height: 540px)');

let file: TwinFile | null = null, view: TwinView | null = null, send: ((m: ToWorker) => void) | null = null;
let normal: Run | null = null;
/** The day with the changes, and the one being worked out. */
let changed: Run | null = null, coming: { id: number; run: Run; changes: readonly Change[]; outdoors: Outdoors } | null = null, runs = 0;
let changes: Change[] = [], shownChanges: readonly Change[] = [];
/** Weather and blinds as set, and those of the day shown. */
let outdoors: Outdoors = TODAY, shownOutdoors: Outdoors = TODAY;
let t = START, playing = !still, ready = false;
let subject: Subject = { kind: 'building' };
/** Seconds until the camera goes back by itself after a change. */
let returns = 0;

const time = $<HTMLInputElement>('time'), play = $<HTMLButtonElement>('play'), tags = $('tags');
const share = (s: number) => (s - DAY.from) / (DAY.to - DAY.from), percent = (x: number) => `${(x * 100).toFixed(2)}%`;
const run = (): Run | null => changed ?? normal;

/** On a phone the words stand above the building, and it makes room for them. */
let top = 182, topTo = 182;
/** What the words at the edges take from the picture. */
function insets(s: Subject): Insets {
  const whole = s.kind === 'building', card = whole && !$('weather-card').hidden;
  if (narrow.matches) return { left: whole ? 58 : 14, right: 14, top: whole ? top : 150, bottom: card ? 372 : whole ? 178 : 340 };
  if (low.matches) return { left: whole ? 320 : 200, right: card ? 330 : whole ? 40 : 330, top: 44, bottom: 96 };
  // A tablet held upright: no room between the words and the card, but below them.
  if (card && innerWidth < 1100 && innerHeight > innerWidth) return { left: 130, right: 60, top: Math.max(...['weather-card', 'story'].map((id) => $(id).getBoundingClientRect().bottom)) + 50, bottom: 170 };
  return { left: whole ? 424 : 330, right: card ? 340 : whole ? 40 : 330, top: whole ? 58 + 20 * (1 - (view?.openness ?? 0)) : 100, bottom: 150 };
}

// ---- time

/** Where the clock should go as soon as the day is worked out that far. */
let wanted: number | null = null;
function seek(to: number, go = true): void {
  wanted = null;
  t = Math.min(DAY.to, Math.max(DAY.from, to));
  if (go) playing = true;
}
const speed = (): number => {
  const r = run();
  if (!r) return 0;
  if (subject.kind === 'machine') return PACE_OF[subject.thing];
  return paceOfDay(r, t) * (subject.kind === 'floor' ? 0.5 : 1);
};
for (const m of MOMENTS) {
  const b = button(m.name, () => { if (subject.kind === 'machine') view?.back(); seek(m.at); });
  b.style.setProperty('--at', percent(share(m.at)));
  $('moments').append(b);
}
for (let h = 6; h <= 22; h += narrow.matches ? 4 : 2) {
  const s = document.createElement('span');
  s.textContent = clockText(h * 3600);
  s.style.setProperty('--at', percent(share(h * 3600)));
  $('axis').append(s);
}
play.addEventListener('click', () => { if (t >= DAY.to) t = DAY.from; playing = !playing; });
time.addEventListener('input', () => seek(Number(time.value), false));

// ---- what a visitor changes

/** Fills a box anew without taking the keyboard away from whoever is in it. */
function refill(box: HTMLElement, items: readonly HTMLElement[]): void {
  const at = [...box.querySelectorAll('button')].findIndex((b) => b === document.activeElement);
  box.replaceChildren(...items);
  if (at < 0) return;
  const now = box.querySelectorAll('button');
  (now[Math.min(at, now.length - 1)] ?? play).focus({ preventScroll: true });
}

/** Works out the day again with the present list of changes. */
function again(): void {
  if (!file || !send || !normal) return;
  marks();
  card();
  if (!changes.length && isToday(outdoors)) { changed = null; coming = null; shownChanges = []; shownOutdoors = TODAY; curves(); return; }
  coming = { id: ++runs, run: new Run(normal.levels, 3, file.edges.length, 6), changes, outdoors };
  send({ run: runs, changes, outdoors });
}
let soon = 0;
/** Other weather: one sees it at once, and the day is worked out when the slider rests. */
function weather(o: Outdoors): void {
  outdoors = o;
  if (view) view.outdoors = o;
  marks();
  clearTimeout(soon);
  soon = window.setTimeout(again, 140);
}
function change(list: { thing: Thing; which: number; to: Change['to'] }[], goBack = true): void {
  // The day is over: it starts again, or nobody would see what the change does.
  if (t > DAY.to - 60) t = START;
  const at = Math.floor(t) + 1;
  changes = [...changes, ...list.map((c) => ({ ...c, at }))].sort((a, b) => a.at - b.at);
  playing = true;
  if (goBack) returns = subject.kind === 'machine' ? 3 : 2.2;
  again();
}
function undo(group: readonly Change[]): void { changes = changes.filter((x) => !group.includes(x)); again(); }
$('reset').addEventListener('click', () => { if (document.activeElement === $('reset')) play.focus({ preventScroll: true }); changes = []; weather(TODAY); });

function got(data: FromWorker): void {
  const into = data.run === 0 ? normal : coming?.id === data.run ? coming.run : null;
  if (!into) return;
  into.take(data.chunk);
  if (coming && into === coming.run && into.ready > t + 300) { changed = into; shownChanges = coming.changes; shownOutdoors = coming.outdoors; }
  if (into.ready >= DAY.to + 600) curves();
}

/** The list of changes at the left, and their marks on the time line. */
function marks(): void {
  // What was done with one press is one line.
  const groups: Change[][] = [];
  for (const c of changes) { const g = groups.find(([x]) => x && x.at === c.at && x.thing === c.thing && x.to === c.to); if (g) g.push(c); else groups.push([c]); }
  const allDay = (text: string, back: () => void) => {
    const li = document.createElement('li'), when = document.createElement('span'), what = document.createElement('span'), x = button('Undo', back, 'undo');
    when.className = 'all-day';
    when.textContent = 'All day';
    what.textContent = text;
    x.setAttribute('aria-label', `Undo: ${text}`);
    li.append(when, what, x);
    return li;
  };
  const days = [
    ...(sameWeather(outdoors, TODAY) ? [] : [allDay(weatherText(outdoors), () => weather({ ...TODAY, blinds: outdoors.blinds }))]),
    ...(outdoors.blinds === TODAY.blinds ? [] : [allDay(blindsText(outdoors), () => weather({ ...outdoors, blinds: TODAY.blinds }))]),
  ];
  refill($('changes'), [...days, ...groups.map((g) => {
    const c = g[0] as Change, name = g.length > 1 ? `${g.length} ${c.thing === 'unit' ? 'cooling units' : `${c.thing}s`}` : nameOf(c.thing, c.which);
    const li = document.createElement('li'), when = button(clockText(c.at), () => seek(c.at - 60)), what = document.createElement('span'), x = button('Undo', () => undo(g), 'undo');
    when.setAttribute('aria-label', `Go to ${clockText(c.at)}`);
    x.setAttribute('aria-label', `Undo: ${name} ${wordFor(c, g.length > 1)}`);
    what.textContent = `${name} ${wordFor(c, g.length > 1)}`;
    li.append(when, what, x);
    return li;
  })]);
  $('flags').replaceChildren(...changes.map((c) => { const i = document.createElement('i'); i.style.left = percent(share(c.at)); return i; }));
  const any = groups.length + days.length;
  write($('day'), any ? 'Your Tuesday' : 'A normal Tuesday');
  $('reset').hidden = any < 2;
  $('hint').hidden = subject.kind !== 'building' || any > 0;
  tell(steps);
  room();
}

// ---- what one looks at

/** A change takes effect with the next second: the buttons show it at once. */
const isOf = (thing: Thing, which: number) => stateOf(changes, thing, which, t + 1).is;
/** What the buttons on the card depend on. */
const cardKey = (): string => { const s = subject; return s.kind === 'building' ? '' : s.kind === 'floor' ? (s.level ? isOf('floor', s.level) : isOf('canteen', 0)) : [0, 1, 2, 3, 4, 5].map((i) => isOf(s.thing, i)).join(); };
let drawnKey = '';
/** The card of the machine or floor one looks at: what it is, how it is, what one can do. */
function card(): void {
  const s = subject, box = $('card');
  drawnKey = cardKey();
  if (s.kind === 'building' && box.contains(document.activeElement)) $('stage').querySelector('canvas')?.focus({ preventScroll: true });
  box.hidden = s.kind === 'building';
  if (s.kind === 'building') return;
  const acts: HTMLButtonElement[] = [], others: HTMLButtonElement[] = [];
  let title: string, text: string;
  const flip = (thing: Thing, which: number, off: string, on: string) => acts.push(isOf(thing, which) === 'on' ? button(off, () => change([{ thing, which, to: 'off' }]), 'main') : button(on, () => change([{ thing, which, to: 'on' }]), 'main'));
  if (s.kind === 'floor') {
    title = s.level ? `Level ${s.level}` : 'Ground floor';
    text = s.level ? 'Close it, and its people look for a desk on another floor.' : 'Everybody comes through here. The canteen is in the middle.';
    if (s.level) flip('floor', s.level, 'Close this floor', 'Open it again'); else flip('canteen', 0, 'Close the canteen', 'Open the canteen');
  } else {
    title = nameOf(s.thing, s.which);
    const all = s.thing === 'pump' ? [0, 1] : s.thing === 'unit' ? [0, 1, 2, 3, 4] : s.thing === 'boiler' ? [] : [0, 1, 2, 3, 4, 5];
    for (const i of all) { const b = button(s.thing === 'lift' ? `${'WSE'[i >> 1]}${(i & 1) + 1}` : String(i + 1), () => view?.look({ kind: 'machine', thing: s.thing, which: i }), i === s.which ? 'is' : ''); b.setAttribute('aria-label', nameOf(s.thing, i)); others.push(b); }
    if (s.thing === 'pump') {
      text = 'Pushes the cold water up through all floors. There are two.';
      flip('pump', s.which, 'Stop it', isOf('pump', s.which) === 'broken' ? 'Repair it' : 'Start it');
      if (isOf('pump', s.which) === 'on') acts.push(button('Break a bearing', () => { if (view) view.opened_ = true; change([{ thing: 'pump', which: s.which, to: 'broken' }], false); returns = 13; }));
    } else if (s.thing === 'boiler') {
      const is = isOf('boiler', 0);
      text = 'Warms the air that comes in, and the radiators. There is only one.';
      flip('boiler', 0, 'Stop it', is === 'broken' ? 'Repair it' : 'Start it');
      if (is === 'on') acts.push(button('Let it leak', () => { if (view) view.opened_ = true; change([{ thing: 'boiler', which: 0, to: 'broken' }], false); returns = 12; }));
    } else if (s.thing === 'unit') {
      text = 'Makes the water cold. There are five on the roof.';
      flip('unit', s.which, 'Stop it', 'Start it');
      const running = all.filter((i) => isOf('unit', i) === 'on');
      if (running.length > 1) acts.push(button(`Stop all ${running.length}`, () => change(running.map((which) => ({ thing: 'unit' as const, which, to: 'off' as const })))));
    } else {
      text = 'Carries up to 13 people. Two lifts share a shaft.';
      flip('lift', s.which, 'Stop it', 'Start it');
      const running = all.filter((i) => isOf('lift', i) === 'on');
      if (running.length > 1) acts.push(button(`Stop all ${running.length}`, () => change(running.map((which) => ({ thing: 'lift' as const, which, to: 'off' as const })))));
    }
    if (s.thing !== 'lift') acts.push(button(view?.opened_ ? 'Put the cover back' : 'Look inside', () => { if (view) view.opened_ = !view.opened_; returns = 0; card(); }));
  }
  write($('title'), title);
  write($('about'), text);
  $('others').hidden = !others.length;
  refill($('others'), others);
  refill($('acts'), acts);
  facts = '';
}
let facts = '';
/** How the thing on the card is at the moment. */
function live(r: Run): void {
  const s = subject;
  if (s.kind === 'building' || !view) return;
  if (cardKey() !== drawnKey) card(); // the clock went past a change
  let text: string, bad = false;
  if (s.kind === 'floor') {
    const people = r.at('level', t, s.level), c = r.room(s.level, t);
    bad = c > TWIN.heat.warm || c < TWIN.cold.cold || stateOf(shownChanges, 'floor', s.level, t).is === 'off';
    const sides = [0, 1, 2].map((w) => r.room(s.level, t, w)), apart = Math.max(...sides) - Math.min(...sides) >= 1;
    text = `${num(people)} people · ${apart ? sides.map((x, w) => `${['west', 'south', 'east'][w]} ${Math.round(x)}°`).join(' · ') : `${c.toFixed(1)}°`}${stateOf(shownChanges, 'floor', s.level, t).is === 'off' ? ' · closed' : ''}`;
  } else {
    const now = view.state({ run: r, normal, changes: shownChanges }, t);
    if (s.thing === 'pump') { const p = now.pumps[s.which]; bad = !p?.runs || p.broken; text = p?.broken ? (p.runs ? 'Running on a broken bearing' : 'Bearing gone, stands still') : p?.runs ? 'Running' : 'Stopped'; }
    else if (s.thing === 'boiler') { const b = now.boiler; bad = !b.runs || b.broken; text = b.broken ? (b.runs ? `Leaking, still gives ${num(b.gives * 100)}%` : 'Empty, stands still') : !b.runs ? 'Stopped' : b.load < 0.004 ? 'Ready: nobody needs warmth now' : `Running at ${num(b.load * 100)}%`; }
    else if (s.thing === 'unit') { bad = !now.units[s.which]; text = bad ? 'Stopped' : 'Running'; }
    else { const l = now.lifts[s.which]; bad = !l?.runs; text = `${bad ? 'Stopped' : l?.moves ? (l.moves > 0 ? 'Going up' : 'Going down') : 'Waiting'} · level ${Math.round(l?.level ?? 0)} · ${l?.people ?? 0} inside`; }
  }
  if (text !== facts) { facts = text; write($('state'), text); $('state').classList.toggle('bad', bad); }
}

function onSubject(s: Subject): void {
  subject = s;
  const at = document.activeElement;
  if (s.kind === 'building' && at === $('back')) $('stage').querySelector('canvas')?.focus({ preventScroll: true });
  if (s.kind !== 'building') showWeather(false);
  document.body.dataset.subject = s.kind;
  $('back').hidden = s.kind === 'building';
  $('sides').hidden = s.kind !== 'building';
  $('hint').hidden = s.kind !== 'building' || changes.length > 0 || !isToday(outdoors);
  returns = 0;
  // After the view has taken note.
  queueMicrotask(() => {
    card();
    // What was pressed is hidden now: the keyboard, and with it a screen reader, goes on with what one looks at.
    if (s.kind !== 'building' && !$('card').contains(at)) $('title').focus({ preventScroll: true });
  });
  room();
}
$('back').addEventListener('click', () => view?.back());
const weatherNow = weatherCard(() => outdoors, weather, () => (view?.night ?? 0) > 0.5);
/** Opens or closes the card for the weather. The building makes room for it. */
function showWeather(open: boolean): void {
  const card = $('weather-card');
  if (card.hidden === !open) return;
  if (!open && card.contains(document.activeElement)) $('weather').focus({ preventScroll: true });
  if (open && subject.kind !== 'building') view?.back();
  card.hidden = !open;
  document.body.classList.toggle('weather-open', open);
  $('weather').setAttribute('aria-expanded', String(open));
  room();
  view?.reframe();
}
$('weather').addEventListener('click', () => showWeather(Boolean($('weather-card').hidden)));
$('weather-close').addEventListener('click', () => showWeather(false));
/** Outside: the closed building. Inside: its floors apart. */
function side(outside: boolean): void {
  $('outside').setAttribute('aria-pressed', String(outside));
  $('inside-view').setAttribute('aria-pressed', String(!outside));
  write($('hint'), `${touch ? 'Tap' : 'Click'} ${outside ? 'a floor, a pump, a cooling unit or the weather' : 'a lift, a pump, a floor or the weather'}, and change it.`);
  view?.open(!outside);
}
$('outside').addEventListener('click', () => side(true));
$('inside-view').addEventListener('click', () => side(false));
side(false);
addEventListener('keydown', (e) => {
  if (!view || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { if ($('weather-card').hidden) view.back(); else showWeather(false); return; }
  if (e.target !== document.body && e.target !== $('title') && !(e.target instanceof HTMLCanvasElement)) return;
  if (e.key === ' ') play.click();
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') view.turn(e.key === 'ArrowLeft' ? -12 : 12);
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const now = subject.kind === 'floor' ? subject.level + (e.key === 'ArrowUp' ? 1 : -1) : 0;
    if (now >= 0 && now <= 14) view.look({ kind: 'floor', level: now });
  } else return;
  e.preventDefault();
});

// ---- every picture

const rows = [...document.querySelectorAll<HTMLElement>('#legend li')];
let told = '', said = '';
function words(r: Run): void {
  write($('clock'), clockText(t));
  $('cursor').style.left = percent(share(t));
  const value = String(Math.round(t / 60) * 60);
  if (time.value !== value) { time.value = value; time.setAttribute('aria-valuetext', clockText(t)); }
  play.classList.toggle('playing', playing);
  play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  for (const li of rows) {
    const k = li.dataset.total as Total, of = (x: Run) => x.total(k, t) + (k === 'warm' ? x.total('cold', t) : 0), now = of(r), usual = changed && normal ? of(normal) : now;
    write(li.querySelector('b') as Element, num(now));
    write(li.querySelector('small') as Element, changed ? `normally ${num(usual)}` : '');
    li.classList.toggle('bad', k !== 'inside' && now > usual + 3);
  }
  const at = MOMENTS.findIndex((m) => t >= m.at && t < m.at + 75 * 60);
  [...$('moments').children].forEach((b, i) => b.classList.toggle('is', i === at));
  live(r);
  weatherNow(t);
  const steps = changed && normal ? story(changed, normal, shownChanges, t, shownOutdoors) : [], key = steps.map((s) => s.kind + s.text).join('|');
  if (key !== told) {
    told = key;
    tell(steps);
    // Read out only when something new happens, not with every number.
    const news = steps.map((s) => s.text.replace(/[\d.,]+/g, '')).join('|');
    if (news !== said) { said = news; write($('said'), steps.map((s) => s.text).join('. ')); }
    room();
  }
}

let steps: readonly Step[] = [];
/** Writes as much of the story as there is room for: on a phone three steps, elsewhere down to the time line. */
function tell(all: readonly Step[]): void {
  steps = all;
  const box = $('story'), end = document.querySelector('.time')?.getBoundingClientRect().top ?? innerHeight;
  for (let most = narrow.matches ? 3 : all.length; ; most--) {
    box.replaceChildren(...shorten(all, most).map((s) => { const li = document.createElement('li'); li.className = s.kind; li.textContent = s.text; return li; }));
    if (narrow.matches || most <= 1 || box.getBoundingClientRect().bottom <= end - 6) return;
  }
}
addEventListener('resize', () => { tell(steps); room(); });

/** How far down the words reach on a phone. */
function room(): void { if (subject.kind === 'building') topTo = narrow.matches ? ($('weather-card').hidden ? Math.min(300, Math.max(182, $('story').getBoundingClientRect().bottom + 14)) : 170) : 182; }

/** Beside every floor its number and how many people are on it; signs at the machines; numbers at long queues. */
function floorTags(r: Run): void {
  const list = view?.tags() ?? [];
  tags.hidden = !list.length;
  while (tags.children.length < list.length) {
    const level = tags.children.length, b = button('', () => view?.look({ kind: 'floor', level }));
    b.innerHTML = '<span></span><b></b>';
    (b.firstElementChild as Element).innerHTML = level === 0 ? 'G<span class="word">round</span>' : `<span class="word">Level </span>${level}`;
    b.setAttribute('aria-label', level === 0 ? 'Look at the ground floor' : `Look at level ${level}`);
    tags.append(b);
  }
  const edge = Math.min(...list.map((x) => x.x));
  list.forEach((x, i) => {
    const b = tags.children[i] as HTMLElement, shut = stateOf(shownChanges, 'floor', i, t).is === 'off', c = r.room(i, t);
    write(b.lastElementChild as Element, shut ? 'closed' : num(r.at('level', t, i)));
    b.classList.toggle('shut', shut);
    b.classList.toggle('warm', c > TWIN.heat.warm);
    b.classList.toggle('cold', c < TWIN.cold.cold);
    b.title = `${c.toFixed(1)}°`;
    b.style.transform = `translate(${Math.round(edge - b.offsetWidth - 6)}px, ${Math.round(x.y - 22)}px)`;
  });

  const signs = view?.signs() ?? [], box = $('signs');
  box.hidden = !signs.length;
  [...box.children].forEach((b, i) => { (b as HTMLElement).hidden = i >= signs.length; }); // no lifts outside
  signs.forEach((s, i) => {
    let b = box.children[i] as HTMLButtonElement | undefined;
    if (!b) {
      b = button(s.thing === 'lift' ? 'Lifts' : s.thing === 'pump' ? 'Pumps' : s.thing === 'boiler' ? 'Boiler' : 'Cooling units', () => view?.look({ kind: 'machine', thing: s.thing, which: s.thing === 'lift' ? s.which * 2 : 0 }));
      if (s.thing === 'lift') b.setAttribute('aria-label', `Look at the lifts in the ${['west', 'south', 'east'][s.which]}`);
      box.append(b);
    }
    const bad = shownChanges.length > 0 && (s.thing === 'lift' ? [0, 1] : s.thing === 'pump' ? [0, 1] : s.thing === 'boiler' ? [0] : [0, 1, 2, 3, 4]).some((k) => stateOf(shownChanges, s.thing, s.thing === 'lift' ? s.which * 2 + k : k, t).is !== 'on');
    b.classList.toggle('bad', bad);
    b.style.transform = `translate(${Math.round(Math.min(s.x - b.offsetWidth / 2, innerWidth - b.offsetWidth - 6))}px, ${Math.round(s.y - 30)}px)`;
  });

  const queues = view?.queues ?? [], q = $('queues');
  while (q.children.length < queues.length) q.append(document.createElement('b'));
  [...q.children].forEach((el, i) => {
    const x = queues[i], b = el as HTMLElement;
    b.hidden = !x;
    b.classList.toggle('long', Boolean(x?.long));
    if (x) { write(b, x.text); b.style.transform = `translate(${Math.round(x.x - 40)}px, ${Math.round(x.y - 24)}px)`; }
  });
}

const mix = (a: readonly number[], b: readonly number[], k: number) => `rgb(${a.map((v, i) => Math.round(v + ((b[i] ?? 0) - v) * k)).join(' ')})`;
function sky(): void {
  const n = view?.night ?? 0, { cover, rain } = view?.gloom ?? { cover: 0, rain: 0 }, hot = Math.min(1, Math.max(0, (outdoors.high - 26) / 12)), cold = Math.min(1, Math.max(0, (8 - outdoors.high) / 14));
  const day = [229 + 13 * hot - 9 * cold, 230 + 1 * hot - 1 * cold, 233 - 17 * hot + 6 * cold].map((v, i) => v - ([18, 14, 9][i] as number) * cover - ([15, 13, 10][i] as number) * rain);
  document.documentElement.style.setProperty('--ground', mix(day, [22, 29, 46], n));
  document.documentElement.classList.toggle('dark', n > 0.5);
  document.documentElement.classList.toggle('gloom', n <= 0.5 && cover > 0.3);
}

/** People in the building on a normal day; with changes also theirs, and who is too warm or waits long. */
function curves(): void {
  if (!normal) return;
  const minutes = Array.from({ length: (DAY.to - DAY.from) / 300 + 1 }, (_, i) => DAY.from + i * 300), most = Math.max(...minutes.map((m) => normal?.total('inside', m) ?? 0), 1);
  const points = (of: (m: number) => number) => minutes.map((m, i) => `${i ? 'L' : 'M'}${(share(m) * 1000).toFixed(1)} ${(100 - (Math.min(most, of(m)) / most) * 100).toFixed(1)}`).join('');
  const area = (of: (m: number) => number) => `${points(of)}L1000 100L0 100Z`, r = changed;
  $('inside').setAttribute('d', area((m) => normal?.total('inside', m) ?? 0));
  $('now-inside').setAttribute('d', r ? points((m) => r.total('inside', m)) : '');
  $('trouble').setAttribute('d', r ? area((m) => trouble(r, m)) : '');
}

let last = 0, manual = false;
function step(seconds: number): void {
  const r = run();
  if (!r || !r.upto) return;
  // The day may still be being worked out: the clock waits, and then goes where it was sent.
  const limit = Math.min(DAY.to, Math.max(START, r.ready - 300));
  if (wanted !== null && limit >= wanted) { t = wanted; wanted = null; }
  if (playing && ready) {
    for (let left = seconds; left > 0; left -= 1 / 60) t += speed() * Math.min(left, 1 / 60);
    if (t >= DAY.to) { t = DAY.to; playing = false; }
  }
  if (t > limit) { wanted ??= t; t = limit; }
  if (returns > 0 && (returns -= seconds) <= 0) view?.back();
  view?.draw({ run: r, normal: changed ? normal : null, changes: shownChanges }, t, seconds);
  top += (topTo - top) * Math.min(1, seconds * 4);
  floorTags(r);
  words(r);
  sky();
}
function frame(now: number): void {
  if (!manual) requestAnimationFrame(frame);
  // On a slow computer the clock goes on as fast as elsewhere, with fewer pictures.
  step(Math.min(0.4, (now - (last || now)) / 1000));
  last = now;
}

async function start(): Promise<void> {
  onSubject(subject);
  const base = import.meta.env.BASE_URL, get = (name: string) => fetch(`${base}${name}`).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json() as Promise<unknown>; });
  try {
    const [manifest, plan] = await Promise.all([get('manifest.json').then(parseManifest), get('data/twin.json').then(parseTwin)]);
    file = plan;
    normal = new Run(manifest.floors.length, 3, plan.edges.length, 6);
    const begin = (to: (m: ToWorker) => void) => { send = to; to({ manifest, file: plan }); to({ run: 0, changes: [], outdoors: TODAY }); if (changes.length || !isToday(outdoors)) again(); };
    // Where a page may not start a worker, it works the day out itself.
    const here = async () => { const { engine } = await import('./engine'), run = engine(got); begin((m) => void run(m)); };
    try {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('message', (e: MessageEvent<FromWorker>) => got(e.data));
      worker.addEventListener('error', (e) => { console.warn(e.message || 'no worker'); if (!normal?.upto) void here(); });
      begin((m) => worker.postMessage(m));
    } catch { await here(); }
    const lost = (why: string) => { view = null; $('status').hidden = false; write($('status'), why); $('stage').querySelector('canvas')?.remove(); tags.hidden = true; $('signs').hidden = true; $('hint').hidden = true; $('sides').hidden = true; };
    let v: TwinView;
    try {
      v = new TwinView($('stage'), still, insets, { onSubject, onSky: () => showWeather(true), onContextLost: () => lost('The 3D view stopped. Reload the page to get it back.') });
    } catch (e) {
      console.error(e);
      ready = true;
      requestAnimationFrame(frame);
      lost('3D graphics are not available in this browser. The clock and the numbers still run.');
      return;
    }
    await v.load(`${base}edge.glb`, manifest, plan);
    v.outdoors = outdoors;
    view = v;
    $('status').hidden = true;
    if (import.meta.env.DEV) Object.assign(window, { __twin: { view: v, step, seek, manual: () => { manual = true; }, look: (s: Subject) => v.look(s), change, weather, showWeather, busy: () => Boolean(coming && coming.run.ready < DAY.to), normal: () => normal, FROM } });
    requestAnimationFrame(frame);
    // A moment to see the building as it is, then it opens.
    setTimeout(() => { v.open($('outside').getAttribute('aria-pressed') !== 'true'); ready = true; }, still ? 0 : 900);
  } catch (e) {
    console.error(e);
    write($('status'), 'The building could not be loaded. Please reload.');
  }
}
void start();
inject(); // Vercel Web Analytics: cookie-free page-view counts, as in src/main.tsx
