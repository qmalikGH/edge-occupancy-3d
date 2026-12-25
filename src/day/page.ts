/** The page of the normal day, day.html: the clock (course.ts), the 3D view (DayView.ts) and the few words at the edges. */
import '@fontsource-variable/archivo/wght.css';
import { inject } from '@vercel/analytics';
import { parseManifest } from '../data/manifest';
import { type Counts, countAt, type Curve, curveOf, clockText, DAY, diaryOf, type Entry, MOMENTS, paceOfDay, paceOfPerson, START, valueAt } from './course';
import { COLOURS, DayView, type Insets, type Subject } from './DayView';
import { type DayFile, type Doing, parseDay } from './format';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const write = (el: Element, text: string) => { if (el.textContent !== text) el.textContent = text; };
const lastIndex = <T>(list: readonly T[], is: (x: T) => boolean) => { let i = list.length - 1; while (i >= 0 && !is(list[i] as T)) i--; return i; };
const num = (n: number) => n.toLocaleString('en-GB');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, touch = matchMedia('(pointer: coarse)').matches;
const narrow = matchMedia('(max-width: 760px)');

let day: DayFile | null = null;
let curve: Curve | null = null;
let view: DayView | null = null;
let t = START;
let playing = !still;
let ready = false;
let subject: Subject = { kind: 'building' };
let diary: Entry[] = [];

const time = $<HTMLInputElement>('time'), play = $<HTMLButtonElement>('play'), tags = $('tags');
const share = (s: number) => (s - DAY.from) / (DAY.to - DAY.from);
const percent = (x: number) => `${(x * 100).toFixed(2)}%`;

/** What the words at the edges take from the picture. */
function insets(s: Subject): Insets {
  if (narrow.matches) return { left: s.kind === 'building' ? 62 : 14, right: 14, top: s.kind === 'person' ? 170 : 176, bottom: s.kind === 'person' ? 330 : s.kind === 'floor' ? 235 : 178 };
  return { left: s.kind === 'building' ? 340 : 270, right: s.kind === 'person' ? 300 : s.kind === 'floor' ? 40 : 120, top: s.kind === 'floor' ? 110 : 44, bottom: 150 };
}

// ---- time

const speed = (): number => {
  if (!curve || !day) return 0;
  if (subject.kind === 'person') return paceOfPerson(subject.person, t);
  return paceOfDay(valueAt(curve, curve.moving, t)) * (subject.kind === 'floor' ? 0.5 : 1);
};
function seek(to: number, go = true): void {
  t = Math.min(DAY.to, Math.max(DAY.from, to));
  if (go) playing = true;
}

for (const m of MOMENTS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = m.name;
  b.style.setProperty('--at', percent(share(m.at)));
  b.addEventListener('click', () => { if (subject.kind === 'person') view?.look({ kind: 'building' }); seek(m.at); });
  $('moments').append(b);
}
for (let h = 6; h <= 23; h += narrow.matches ? 4 : 2) {
  const s = document.createElement('span');
  s.textContent = `${String(h).padStart(2, '0')}:00`;
  s.style.setProperty('--at', percent(share(h * 3600)));
  $('axis').append(s);
}
play.addEventListener('click', () => {
  if (t >= DAY.to) t = DAY.from;
  playing = !playing;
});
time.addEventListener('input', () => seek(Number(time.value), false));

// ---- what one looks at

function onSubject(s: Subject): void {
  subject = s;
  document.body.dataset.subject = s.kind;
  const back = $('back');
  back.hidden = s.kind === 'building';
  write(back.querySelector('span') as Element, s.kind === 'person' ? 'Whole floor' : 'Whole building');
  $('diary').hidden = s.kind !== 'person';
  const click = touch ? 'Tap' : 'Click';
  write($('hint'), s.kind === 'building' ? `${click} a floor.` : s.kind === 'floor' ? `${s.level === 0 ? 'Ground floor' : `Level ${s.level}`}. ${click} a person to go with them.` : '');
  $('hint').hidden = s.kind === 'person';
  if (s.kind !== 'person' || !day) return;
  diary = diaryOf(s.person);
  write($('who'), s.person.desk ? `Works on level ${Number(s.person.desk.slice(1, 3))}` : 'Cleans the building');
  $('entries').replaceChildren(...diary.map((e) => {
    const li = document.createElement('li'), b = document.createElement('button'), when = document.createElement('time'), what = document.createElement('span'), where = document.createElement('small');
    b.type = 'button';
    when.textContent = clockText(e.at);
    what.textContent = `${e.what} `;
    where.textContent = e.where;
    what.append(where);
    b.append(when, what);
    b.addEventListener('click', () => seek(e.at - 4));
    li.append(b);
    return li;
  }));
}
$('back').addEventListener('click', () => view?.back());
addEventListener('keydown', (e) => {
  if (!view || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { view.back(); return; }
  if (e.target !== document.body && !(e.target instanceof HTMLCanvasElement)) return;
  if (e.key === ' ') play.click();
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') view.turn(e.key === 'ArrowLeft' ? -12 : 12);
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const now = subject.kind === 'floor' ? subject.level + (e.key === 'ArrowUp' ? 1 : -1) : 0;
    if (now >= 0 && now <= 14) view.look({ kind: 'floor', level: now });
  } else return;
  e.preventDefault();
});

// ---- every picture

const rows = new Map([...document.querySelectorAll<HTMLElement>('#legend li')].map((li) => [li.dataset.doing as Doing, li]));
for (const [d, li] of rows) li.style.setProperty('--c', COLOURS[d]);
let counted = -1, counts: Counts | null = null;

function words(): void {
  write($('clock'), clockText(t));
  $('cursor').style.left = percent(share(t));
  const value = String(Math.round(t / 60) * 60);
  if (time.value !== value) { time.value = value; time.setAttribute('aria-valuetext', clockText(t)); }
  play.classList.toggle('playing', playing);
  play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  const second = Math.floor(t / 10);
  if (day && second !== counted) {
    counted = second;
    counts = countAt(day, t);
    for (const [d, li] of rows) {
      write(li.querySelector('b') as Element, num(counts[d]));
      li.classList.toggle('none', counts[d] === 0);
    }
  }
  const at = lastIndex(MOMENTS, (m) => t >= m.at && t < m.at + 75 * 60);
  [...$('moments').children].forEach((b, i) => b.classList.toggle('is', i === at));
  if (subject.kind === 'person') {
    const now = lastIndex(diary, (e) => t >= e.at - 5);
    [...$('entries').children].forEach((li, i) => {
      const b = li.firstElementChild as HTMLElement, is = i === now;
      if (is && !b.classList.contains('is')) (li as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' });
      b.classList.toggle('is', is);
    });
  }
}

/** Beside every floor its number and how many people are on it. */
function floorTags(): void {
  const list = view?.tags() ?? [];
  tags.hidden = !list.length;
  if (!list.length) return;
  while (tags.children.length < list.length) {
    const b = document.createElement('button'), level = tags.children.length;
    b.type = 'button';
    b.innerHTML = '<span></span><b></b>';
    (b.firstElementChild as Element).innerHTML = level === 0 ? 'G<span class="word">round</span>' : `<span class="word">Level </span>${level}`;
    b.setAttribute('aria-label', level === 0 ? 'Look at the ground floor' : `Look at level ${level}`);
    b.addEventListener('click', () => view?.look({ kind: 'floor', level }));
    tags.append(b);
  }
  const edge = Math.min(...list.map((x) => x.x));
  list.forEach((x, i) => {
    const b = tags.children[i] as HTMLElement;
    write(b.lastElementChild as Element, num(x.people));
    b.style.transform = `translate(${Math.round(edge - b.offsetWidth - 6)}px, ${Math.round(x.y - 14)}px)`;
  });
}

const mix = (a: readonly number[], b: readonly number[], k: number) => `rgb(${a.map((v, i) => Math.round(v + ((b[i] ?? 0) - v) * k)).join(' ')})`;
function sky(): void {
  const n = view?.night ?? 0;
  document.documentElement.style.setProperty('--ground', mix([229, 230, 233], [22, 29, 46], n));
  document.documentElement.classList.toggle('dark', n > 0.5);
}

let last = 0;
function step(seconds: number): void {
  if (playing && ready) {
    // Small steps, so that a pause in somebody's day is not jumped over.
    for (let left = seconds; left > 0; left -= 1 / 60) t += speed() * Math.min(left, 1 / 60);
    if (t >= DAY.to) { t = DAY.to; playing = false; }
  }
  view?.draw(t, seconds, speed());
  floorTags();
  words();
  sky();
}
function frame(now: number): void {
  if (!manual) requestAnimationFrame(frame);
  // On a slow computer the clock goes on as fast as elsewhere, with fewer pictures.
  step(Math.min(0.4, (now - (last || now)) / 1000));
  last = now;
}
let manual = false;

function drawCurve(): void {
  if (!curve) return;
  const most = Math.max(...curve.inside), n = curve.inside.length - 1;
  $('inside').setAttribute('d', `M0 100${curve.inside.map((v, i) => `L${((i / n) * 1000).toFixed(1)} ${(100 - (v / most) * 100).toFixed(1)}`).join('')}L1000 100Z`);
}

async function start(): Promise<void> {
  onSubject(subject);
  words();
  const base = import.meta.env.BASE_URL, get = (file: string) => fetch(`${base}${file}`).then((r) => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.json() as Promise<unknown>; });
  try {
    const [manifest, file] = await Promise.all([get('manifest.json').then(parseManifest), get('data/day.json').then(parseDay)]);
    day = file;
    curve = curveOf(file);
    drawCurve();
    const lost = (why: string) => { view = null; $('status').hidden = false; write($('status'), why); $('stage').querySelector('canvas')?.remove(); tags.hidden = true; };
    let v: DayView;
    try {
      v = new DayView($('stage'), still, insets, { onSubject, onContextLost: () => lost('The 3D view stopped. Reload the page to get it back.') });
    } catch (e) {
      console.error(e);
      ready = true;
      requestAnimationFrame(frame);
      lost('3D graphics are not available in this browser. The clock and the numbers still run.');
      return;
    }
    await v.load(`${base}edge.glb`, manifest, file);
    view = v;
    $('status').hidden = true;
    if (import.meta.env.DEV) Object.assign(window, { __day: { view: v, step, seek, manual: () => { manual = true; }, file, look: (s: Subject) => v.look(s) } });
    requestAnimationFrame(frame);
    // A moment to see the building as it is, then it opens.
    setTimeout(() => { v.open(); ready = true; }, still ? 0 : 900);
  } catch (e) {
    console.error(e);
    write($('status'), 'The building could not be loaded. Please reload.');
  }
}
void start();
inject(); // Vercel Web Analytics: cookie-free page-view counts, as in src/main.tsx
