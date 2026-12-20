/** The page scene.html: connects the course of the scene (story.ts), the 3D view (SceneView.ts) and what is written beside it. */
import { parseManifest } from '../data/manifest';
import { averageAt, onFloor, REACTS, TO, TOO_HOT, UNITS, WRONG } from './model';
import { FINE_LEVEL } from './FineFloor';
import { SceneView } from './SceneView';
import { type Side, Story } from './story';

const SIDES = ['left', 'right'] as const;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const clockText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
const num = (x: number) => Math.round(x).toLocaleString('en-GB');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The thermometer reaches from 23° to 29°, so that 26° is its middle. */
const share = (celsius: number) => Math.max(0.04, Math.min(1, (celsius - 23) / 6));

let story = new Story();
let paused = false;
let ready = false;
/** Set when the 3D view cannot go on; stays on the button. */
let problem = '';
/** The floor in full quality is loaded; the floor being looked at. */
let fine = false;
let floorShown: number | null = null;
let view: SceneView | null = null;

const button = $<HTMLButtonElement>('break'), pause = $<HTMLButtonElement>('pause');

/** Sets a text only when it has changed: this runs in every frame. */
const write = (el: Element, text: string) => { if (el.textContent !== text) el.textContent = text; };

function line(el: HTMLElement, kind: string, minute: number | null, what: string, why: string): void {
  const li = document.createElement('li');
  li.className = kind;
  if (minute !== null) {
    const t = document.createElement('time');
    t.textContent = `${clockText(minute)} `;
    li.append(t);
  }
  const b = document.createElement('b');
  b.textContent = what;
  li.append(b, ` ${why}`);
  el.append(li);
}

/** What has been shown of this run: the trip to the roof, the result. */
let visited = false, finished = false;
let written = -1;
function sentences(): void {
  if (written === story.sentences.length) return;
  if (written <= 0) for (const s of SIDES) $(`${s}-says`).replaceChildren();
  if (story.sentences.length === 0) {
    line($('left-says'), 'quiet', null, 'All is well.', story.replayOf === null ? 'Press the red button and see what happens.' : 'The same two units are about to stop again.');
    line($('right-says'), 'quiet', null, 'All is well.', 'The same building, the same people, the same sun.');
    written = 0;
    return;
  }
  for (const s of story.sentences.slice(Math.max(0, written))) line($(`${s.side}-says`), s.kind, s.minute, s.what, s.why);
  written = story.sentences.length;
}

function buttons(): void {
  const waiting = story.phase === 'waiting';
  button.disabled = !ready || !waiting || story.replayOf !== null;
  button.classList.toggle('ready', !button.disabled);
  write(button, problem ? problem : !ready ? 'Loading the building …' : waiting ? `Break ${UNITS.all - UNITS.left} of ${UNITS.all} cooling units` : `${UNITS.all - UNITS.left} of ${UNITS.all} cooling units have stopped`);
  pause.hidden = !ready || story.phase === 'over';
  write(pause, paused ? 'Go on' : 'Pause');
  $('inside').hidden = !ready || !fine || floorShown !== null;
}

function show(): void {
  const moments = { left: story.moment('left'), right: story.moment('right') }, broken = story.brokeAt !== null;
  write($('clock'), clockText(story.minute));
  write($('outside'), `☀ ${Math.round(moments.left.outside)}° outside`);
  for (const side of SIDES) {
    const m = moments[side], average = averageAt(story[side], story.minute);
    const b = $(`${side}-now`).querySelector('b') as HTMLElement;
    write(b, num(m.hot));
    b.classList.toggle('hot', m.hot > 0);
    const gauge = $(`${side}-gauge`), mercury = gauge.querySelector('em') as HTMLElement;
    write(gauge.querySelector('b') as HTMLElement, `${average.toFixed(1)}°`);
    mercury.style.height = `${(share(average) * 100).toFixed(1)}%`;
    mercury.style.background = average > TOO_HOT ? '#d31414' : average > 24.8 ? '#f59e0b' : '#3b82f6';
    const here = floorShown === null ? null : onFloor(m, floorShown), level = $(`${side}-level`);
    level.hidden = !here;
    if (here) write(level, `Level ${floorShown}: too hot for ${here.hot} of ${here.inside}`);
    write($(`${side}-gauge`).querySelector('span') as HTMLElement, here ? 'building' : 'average');
    $(`${side}-air`).hidden = floorShown !== null && !(floorShown === FINE_LEVEL && fine);
    write($(`${side}-air`), m.air === 1 ? 'Hot air coming in' : m.air < 1 ? 'Half as much hot air' : 'Even more hot air');
    [...$(`${side}-units`).querySelectorAll('i')].forEach((u, i) => {
      const off = broken && i >= UNITS.left;
      u.classList.toggle('off', off);
      write(u, off ? '×' : '✣');
    });
  }
  view?.show(story.minute, moments, broken);
  sentences();
  buttons();
}

function finish(): void {
  const r = story.result(), most = Math.max(r.left, r.right), end = $('end');
  const bar = (name: string, hours: number) => `<div class="total"><div>${name}</div><span><i style="width:${((hours / most) * 62).toFixed(1)}%"></i>${num(hours)} hours</span></div>`;
  end.innerHTML = `
    <h2 id="end-title">${story.wrong ? 'That made it worse.' : `People spent ${num(r.less * 100)}% less time in overheated rooms.`}</h2>
    <p>Hours in rooms above ${TOO_HOT}° until ${clockText(TO)} on this simplified day, all people added up:</p>
    ${bar(story.wrong ? 'Windows open' : 'The manager reacted', r.left)}
    ${bar('Nobody reacted', r.right)}
    ${story.wrong ? bar('The good reaction', r.good) : ''}
    <p>${story.wrong
      ? 'Opening the windows feels right, but on a hot day it brings the heat in.'
      : `It also took ${num(r.lessElectricity * 100)}% less electricity. Both buildings had the same people, the same sun and the same broken cooling.`}</p>
    <button id="other" class="main">${story.wrong ? 'Show the good reaction' : 'What if somebody had opened the windows instead?'}</button>
    <button id="again">Again from the start</button>`;
  const at = story.brokeAt, next = story.wrong ? REACTS : WRONG;
  $('other').onclick = () => restart(new Story(next, at));
  $('again').onclick = () => restart(new Story());
  end.hidden = false;
  $('other').focus({ preventScroll: true });
  end.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }); // below the halves on phones
}

function restart(next: Story): void {
  story = next;
  paused = visited = finished = false;
  written = -1;
  $('end').hidden = true;
  write($('left-title'), next.wrong ? 'The windows are opened' : 'The building manager reacts');
  view?.follow();
  show();
  scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
}

let last = 0;
function frame(now: number): void {
  requestAnimationFrame(frame);
  if (view && !view.due()) return; // single pictures: the story waits for them
  const seconds = Math.min(view?.most ?? 0.25, (now - (last || now)) / 1000); // the same limit as the 3D view's, so both stay together
  last = now;
  step(seconds);
}

/** Lets `seconds` pass and shows what is then. */
function step(seconds: number): void {
  const goesOn = ready && !paused && story.phase !== 'over';
  if (view) {
    view.playing = goesOn;
    view.paused = paused;
  }
  if (goesOn) story.advance(seconds);
  show();
  if (story.brokeAt !== null && !visited) {
    visited = true;
    view?.visitRoof();
  }
  if (story.phase === 'over' && !finished) {
    finished = true;
    finish();
  }
}

button.onclick = () => {
  if (story.phase !== 'waiting') return;
  paused = false;
  story.breakUnits();
  view?.wake();
};
pause.onclick = () => {
  paused = !paused;
  view?.wake();
};
$('follow').onclick = () => view?.follow();
$('whole').onclick = () => view?.back();
$('inside').onclick = () => view?.setFloor(FINE_LEVEL);

for (const side of SIDES) {
  $(`${side}-now`).innerHTML = `Too hot for <b>0</b> of ${num(story.moment('left').inside)} <span>people</span>`;
  $(`${side}-units`).innerHTML = `Cooling ${'<i></i>'.repeat(UNITS.all)}`;
}
show();

async function start(): Promise<void> {
  const stop = (text: string) => {
    problem = text;
    ready = false;
    show();
  };
  try {
    const stages: Record<Side, HTMLElement> = { left: $('left-stage'), right: $('right-stage') };
    const v = new SceneView($('sides'), stages, still, {
      onFollow: (following) => { $('follow').hidden = following; },
      onFloor: (level, near) => {
        floorShown = level;
        $('whole').hidden = level === null;
        write($('whole'), near ? 'Whole floor' : 'Whole building');
        $('hint').hidden = level !== FINE_LEVEL || near || !fine;
      },
      onContextLost: () => stop('The 3D view stopped. Please reload.'),
    });
    const base = import.meta.env.BASE_URL;
    const manifest = parseManifest(await (await fetch(`${base}manifest.json`)).json());
    v.show(story.minute, { left: story.moment('left'), right: story.moment('right') }, false);
    await v.load(`${base}edge.glb`, manifest);
    view = v;
    if (import.meta.env.DEV) Object.assign(window, { __scene: v, __step: step, __story: () => story });
    // A moment to see the closed building, then it opens.
    setTimeout(() => {
      v.open();
      setTimeout(() => { ready = !problem; }, still ? 0 : 1800);
    }, still ? 0 : 1200);
    requestAnimationFrame(frame);
    v.loadFine(manifest).then(() => {
      fine = true;
      $('hint').hidden = floorShown !== FINE_LEVEL;
    }, (e: Error) => console.warn(`Level ${FINE_LEVEL} stays simple: ${e.message}`));
  } catch (e) {
    console.error(e);
    stop('This page needs 3D graphics (WebGL), which are not available here.');
  }
}
void start();
