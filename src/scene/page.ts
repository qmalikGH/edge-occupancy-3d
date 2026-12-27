/** The cooling failure, cooling.html: connects the switches and the clock (choices.ts), the 3D view (SceneView.ts) and what is written beside it. */
import '@fontsource-variable/archivo/wght.css';
import { inject } from '@vercel/analytics';
import { parseManifest } from '../data/manifest';
import stillUrl from './assets/still.webp?url';
import { against, BREAKS_AT, Course, END, outcome, REST } from './choices';
import { stepPath, xOf, yOf } from './curve';
import { type Day, type Decision, momentAt, onFloor, WINGS } from './model';
import { legendGradient } from './ramp';
import { SceneView } from './SceneView';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const clockText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
const num = (x: number) => Math.round(x).toLocaleString('en-GB');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(pointer: coarse)').matches;
const FLOORS = [...new Set(WINGS.map((w) => w.floor))];

const course = new Course(still);
const nobody = outcome(new Set());
/** Everybody in the building; they stay at their desks all afternoon. */
const ALL = momentAt(nobody, BREAKS_AT).inside;
let yours: Day = nobody;
/** The switches that `yours` was worked out for. */
let drawn: ReadonlySet<Decision> | null = null;
let view: SceneView | null = null;
/** The still picture stands in for the 3D view. It does not move: it shows 14:00 if nobody reacts. */
let flat = false;
/** The clock may run: the building, or the still picture in its place, is there. */
let ready = false;
/** The floor being looked at. */
let floorShown: number | null = null;
let near = false;

const switches = [...document.querySelectorAll<HTMLButtonElement>('[data-measure]')];
const time = $<HTMLInputElement>('time'), play = $<HTMLButtonElement>('play'), reset = $<HTMLButtonElement>('reset');

/** Sets a text only when it has changed: this runs in every frame. */
const write = (el: Element, text: string) => { if (el.textContent !== text) el.textContent = text; };
const number = (id: string) => $(id).querySelector('b') as HTMLElement;
const percent = (y: number) => `${y.toFixed(2)}%`;
/** Whose switches these are: the demonstration's are not the visitor's. */
const whose = () => (course.demonstrated ? 'with these measures' : 'with your choice');

/** What depends on the switches only: the day that follows, its line, the labels. */
function recalculate(): void {
  if (drawn === course.on) return;
  drawn = course.on;
  const any = course.on.size > 0;
  yours = any ? outcome(course.on) : nobody;
  for (const b of switches) b.setAttribute('aria-checked', String(course.on.has(b.dataset.measure as Decision)));
  $('yours').hidden = !any;
  reset.hidden = !any;
  $('line-yours').setAttribute('d', any ? stepPath(yours, ALL) : '');
  $('dot-yours').hidden = !any;
  $('whole-day').hidden = !any;
}

/** The line under the numbers. A phone has no room for the demonstration's mark, so there the line says it itself. */
function wholeDay(): void {
  const [wide, narrow] = $('whole-day').children as unknown as [Element, Element];
  const change = against(yours, nobody), more = `${Math.abs(change)}% ${change < 0 ? 'less' : 'more'} time`;
  const text = !course.on.size ? '' : change === 0 ? 'Over the whole day: as much time in rooms above 26° as with nobody reacting'
    : `Over the whole day: ${more} in rooms above 26°`;
  write(wide, text);
  write(narrow, course.on.size && course.demonstrated ? `One possible answer: ${more} above 26°` : text);
}

function render(): void {
  recalculate();
  const minute = course.minute, mine = momentAt(yours, minute), theirs = momentAt(nobody, minute), clock = clockText(mine.minute);
  write($('clock'), clock);
  write($('facts-clock'), flat ? clockText(REST) : clock);
  write(number('yours'), num(mine.hot));
  write(number('nobody'), num(theirs.hot));
  write($('yours').querySelector('span') as Element, whose());
  $('demonstrated').hidden = !course.demonstrated || course.on.size === 0;
  wholeDay();

  const x = percent(xOf(minute) / 10);
  $('cursor').style.left = $('dot-yours').style.left = $('dot-nobody').style.left = x;
  $('dot-yours').style.top = percent(yOf(mine.hot, ALL));
  $('dot-nobody').style.top = percent(yOf(theirs.hot, ALL));
  const value = String(Math.round(minute / 5) * 5);
  if (time.value !== value) time.value = value;
  const spoken = `${clock}: ${course.on.size ? `${num(mine.hot)} too hot ${whose()}, ` : ''}${num(theirs.hot)} if nobody reacts`;
  if (time.getAttribute('aria-valuetext') !== spoken) time.setAttribute('aria-valuetext', spoken);
  play.classList.toggle('playing', course.playing);
  write(play.querySelector('span') as Element, course.playing ? 'Stop' : 'Play the day');

  $('floorline').hidden = floorShown === null;
  if (floorShown !== null) {
    const here = onFloor(mine, floorShown);
    write($('floor-text'), `Level ${floorShown}: too hot for ${here.hot} of ${here.inside}`);
  }
  view?.show(minute, mine);
}

/** The label of the stopped units stands above the roof, outside the building, with a line down to them. */
function placeFlag(): void {
  const at = view?.anchor() ?? null, flag = $('flag'), leader = $('leader');
  flag.hidden = leader.hidden = !at;
  if (!at) return;
  const stage = $('stage'), half = flag.offsetWidth / 2;
  const top = Math.max(2, at.top - flag.offsetHeight - 8), x = Math.max(half + 4, Math.min(stage.clientWidth - half - 4, at.x));
  flag.style.transform = `translate(${Math.round(x - half)}px, ${Math.round(top)}px)`;
  const from = top + flag.offsetHeight;
  leader.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(from)}px)`;
  leader.style.height = `${Math.max(0, at.y - from)}px`;
}

let last = 0;
function frame(now: number): void {
  requestAnimationFrame(frame);
  if (!view || view.due()) { // single pictures: the clock waits for them
    const seconds = Math.min(view?.most ?? 0.25, (now - (last || now)) / 1000); // the same limit as the 3D view's, so both stay together
    last = now;
    step(seconds);
  }
  view?.frame(now);
  placeFlag();
}

/** Lets `seconds` pass and shows what is then. */
function step(seconds: number): void {
  if (ready) course.advance(seconds);
  if (view) view.playing = course.playing;
  render();
}

/** Something the visitor has done: shown at once, also on a slow computer. */
function act(change: () => void): void {
  change();
  view?.wake();
  render();
}

for (const b of switches) b.addEventListener('click', () => act(() => course.switch(b.dataset.measure as Decision)));
reset.addEventListener('click', () => act(() => course.reset()));
play.addEventListener('click', () => act(() => { if (course.playing) course.seek(course.minute); else course.replay(); }));
time.addEventListener('input', () => act(() => course.seek(Number(time.value))));
$('whole').addEventListener('click', () => view?.back());

// What the curve says under the pointer, before one presses.
time.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const readout = $('readout'), r = (time.parentElement as HTMLElement).getBoundingClientRect();
  const share = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), minute = BREAKS_AT + Math.round((share * (END - BREAKS_AT)) / 5) * 5;
  const mine = momentAt(yours, minute).hot, theirs = momentAt(nobody, minute).hot;
  write(readout, `${clockText(minute)} · ${course.on.size ? `${num(mine)} ${whose()}, ` : ''}${num(theirs)} if nobody reacts`);
  readout.hidden = false;
  readout.style.left = `${Math.max(0, Math.min(r.width - readout.offsetWidth, share * r.width - readout.offsetWidth / 2))}px`;
});
time.addEventListener('pointerleave', () => { $('readout').hidden = true; });

// Anything the visitor does ends what happens by itself.
for (const type of ['pointerdown', 'wheel', 'keydown'] as const) addEventListener(type, () => course.touch(), { capture: true, passive: true });

// Keyboard: on the building (or nowhere in particular) left and right turn it, up and down go through the floors, Enter goes from desk to desk.
addEventListener('keydown', (e) => {
  if (!view || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { view.back(); return; }
  const onBuilding = e.target instanceof HTMLCanvasElement;
  if (!onBuilding && e.target !== document.body) return;
  const level = view.level;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') view.turn(e.key === 'ArrowLeft' ? -12 : 12);
  else if (level === null && onBuilding && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Enter')) view.setFloor(Math.max(...FLOORS));
  else if (level !== null && e.key === 'Enter') view.nextDesk();
  else if (level !== null && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const to = level + (e.key === 'ArrowUp' ? 1 : -1);
    if (FLOORS.includes(to)) view.setFloor(to);
  } else return;
  e.preventDefault();
});

document.documentElement.style.setProperty('--ramp', legendGradient());
write($('people'), num(ALL));
write($('scale'), `${num(ALL)} people`);
$('line-nobody').setAttribute('d', stepPath(nobody, ALL));
render();

function hint(): void {
  const click = touch ? 'Tap' : 'Click';
  write($('hint'), floorShown === null ? `${click} a floor to look inside.` : `${click} a desk to go closer${touch ? '' : ', or press Enter'}.`);
  $('hint').hidden = !view || near;
}

/** The still picture instead of the 3D view. Switches, numbers and curve go on. */
function goFlat(why: string): void {
  if (flat) return; // the first reason stays
  flat = true;
  view = null;
  floorShown = null;
  ready = true;
  $('stage').classList.remove('floor');
  course.skipIntro();
  const stage = $('stage');
  stage.querySelector('canvas')?.remove(); // a lost one shows the browser's error sign
  stage.style.backgroundImage = `url(${stillUrl})`;
  $('status').hidden = true;
  write($('hint'), `${why} The picture shows ${clockText(REST)} if nobody reacts.`);
  $('hint').hidden = false;
  $('hint').classList.add('flat');
  render();
}

class LoadError extends Error {}

async function start(): Promise<void> {
  requestAnimationFrame(frame);
  try {
    const v = new SceneView($('stage'), still, {
      onFloor: (level, close) => {
        floorShown = level;
        near = close;
        $('stage').classList.toggle('floor', level !== null);
        write($('whole'), close ? 'Whole floor' : 'Whole building');
        hint();
      },
      onContextLost: () => goFlat('The 3D view stopped. Reload the page to get it back.'),
    });
    const base = import.meta.env.BASE_URL;
    const manifest = parseManifest(await fetch(`${base}manifest.json`).then((r) => r.json()).catch((e: Error) => { throw new LoadError(e.message); }));
    v.show(course.minute, momentAt(yours, course.minute));
    await v.load(`${base}edge.glb`, manifest).catch((e: Error) => { throw new LoadError(e.message); });
    if (flat) return; // the 3D view was lost while the building was loading
    view = v;
    $('status').hidden = true;
    hint();
    if (import.meta.env.DEV) Object.assign(window, { __scene: v, __step: step, __course: course });
    // A moment to see the closed building, then it opens, and then the day runs.
    setTimeout(() => v.open(), still ? 0 : 500);
    setTimeout(() => { ready = true; }, still ? 0 : 1100);
  } catch (e) {
    console.error(e);
    goFlat(e instanceof LoadError ? 'The building could not be loaded. Please reload.' : '3D graphics are not available in this browser.');
  }
}
void start();
inject(); // Vercel Web Analytics: cookie-free page-view counts, as in src/main.tsx
