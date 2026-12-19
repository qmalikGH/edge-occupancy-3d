/** Draws the trial and runs its clock. The numbers come from model.ts. */
import { type Day, day, type Decision, FROM, type Moment, REACTS, STEP, TO, TOO_HOT, tooHot, UNITS, WINGS, WRONG } from './model';

const START = 10 * 60, LATEST = 12 * 60, END = TO;
/** Simulated minutes per second: waiting for the press, while the manager acts, and afterwards. */
const PACE = { wait: 3, act: 2.6, run: 12 };
const PEOPLE_PER_FIGURE = 10;

const SAYS: Record<Decision, (outside: string) => [string, string]> = {
  blinds: () => ['“Blinds down everywhere, before the strong sun comes.”', 'Sun through the windows heats the rooms.'],
  air: (outside) => ['“Half as much air from outside.”', `It is ${outside} out there, warmer than in here. Opening the windows would make it worse.`],
  light: () => ['“Lights down to 60%.”', 'Every lamp is a small heater.'],
  windows: (outside) => ['“Open the windows, we need fresh air!”', `But it is ${outside} out there, warmer than in here. The heat comes in.`],
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const clockText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
const num = (x: number) => Math.round(x).toLocaleString('en-GB');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let minute = START;
let brokeAt: number | null = null;
let manager = REACTS;
let left: Day = day(null), right: Day = day(null);
let said = 0;
let over = false;

/** The moment shown, with room temperatures on a straight line between two steps. */
function at(d: Day, m: number): Moment {
  const k = Math.min(d.moments.length - 1, Math.max(0, Math.floor((m - FROM) / STEP)));
  const a = d.moments[k] as Moment, b = d.moments[Math.min(d.moments.length - 1, k + 1)] as Moment;
  const t = (m - FROM) / STEP - k;
  const rooms = a.rooms.map((x, i) => x + ((b.rooms[i] ?? x) - x) * t);
  return { ...a, rooms, hot: tooHot(rooms, a.people) };
}

// ---- drawing: 13 floors, up to three wings each; every figure is ten people
const W = 600, ROW = 29, ROOF = 52, GROUND = 12;
const FLOORS = [...new Set(WINGS.map((w) => w.floor))].sort((a, b) => b - a);
const H = ROOF + FLOORS.length * ROW + GROUND;
const X0 = 72, WIDE = 420, GAUGE = 552;
const SPLIT: Record<string, [number, number]> = { W: [0, 0.4], S: [0.4, 0.6], E: [0.6, 1] };
const cells = WINGS.map((w) => {
  const [from, to] = SPLIT[w.wing] as [number, number];
  return { x: X0 + from * WIDE, w: (to - from) * WIDE, y: ROOF + FLOORS.indexOf(w.floor) * ROW };
});

const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((x, i) => Math.round(x + ((b[i] ?? x) - x) * t)).join(',')})`;
/** Grey-blue while it is fine, orange when it gets warm, red only above 26°. */
const colour = (t: number) => (t > TOO_HOT ? '#dc2626' : mix([71, 85, 105], [245, 158, 11], Math.max(0, Math.min(1, (t - 24.8) / 1.2))));

/** What moves slowly: how far the blinds are down, per wing. */
const shade = { left: WINGS.map(() => 0), right: WINGS.map(() => 0) };

function draw(id: 'left' | 'right', m: Moment, time: number, broken: boolean): void {
  const c = $<HTMLCanvasElement>(id), ratio = Math.min(2, devicePixelRatio || 1);
  const scale = (c.clientWidth * ratio) / W;
  if (c.width !== Math.round(W * scale)) { c.width = Math.round(W * scale); c.height = Math.round(H * scale); }
  const g = c.getContext('2d');
  if (!g) return;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, W, H);

  // The building behind the rooms.
  g.fillStyle = '#334155';
  cells.forEach((cell) => g.fillRect(cell.x - 3, cell.y - 3, cell.w + 6, ROW + 5));

  // Roof: five cooling units; two stop.
  for (let u = 0; u < UNITS.all; u++) {
    const x = X0 + 78 + u * 48, y = 8, dead = broken && u >= UNITS.left;
    g.fillStyle = dead ? '#4b5563' : '#dbeafe';
    g.strokeStyle = dead ? '#111827' : '#3b82f6';
    g.lineWidth = 1.5;
    g.beginPath(); g.roundRect(x, y, 38, 38, 6); g.fill(); g.stroke();
    g.save(); g.translate(x + 19, y + 19);
    if (dead) {
      g.strokeStyle = '#f87171'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-10, -10); g.lineTo(10, 10); g.moveTo(10, -10); g.lineTo(-10, 10); g.stroke();
    } else {
      g.rotate(calm ? 0 : time / 130); g.fillStyle = '#3b82f6';
      for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.beginPath(); g.ellipse(8, 0, 7.5, 3.2, 0, 0, Math.PI * 2); g.fill(); }
    }
    g.restore();
  }
  g.fillStyle = '#5b6472'; g.font = '600 15px system-ui'; g.textAlign = 'left';
  g.fillText('Cooling', X0 + 10, 33);

  cells.forEach((cell, i) => {
    const t = m.rooms[i] ?? 23, n = m.people[i] ?? 0, hot = t > TOO_HOT;
    const x = cell.x + 1, y = cell.y, w = cell.w - 2, h = ROW - 2;
    // The room: light on or dimmed; a red tint above 26°.
    g.fillStyle = n === 0 ? '#cbd5e1' : hot ? '#fca5a5' : m.light < 1 ? '#d9d2bd' : '#fff3c4';
    g.fillRect(x, y, w, h);
    // Blinds: slats that come down over the window from the top.
    const down = shade[id];
    down[i] = calm ? Number(m.blinds[i]) : (down[i] ?? 0) + (Number(m.blinds[i]) - (down[i] ?? 0)) * 0.06;
    const slats = Math.round((down[i] ?? 0) * 4);
    g.fillStyle = 'rgba(51,65,85,0.55)';
    for (let k = 0; k < slats; k++) g.fillRect(x, y + k * 2.5, w, 1.4);
    // People: calm ones sit, hot ones wave and sweat.
    const figures = Math.ceil(n / PEOPLE_PER_FIGURE);
    for (let k = 0; k < figures; k++) person(g, x + 12 + k * 15, y + h, colour(t), hot, calm ? 0 : time + k * 170 + i * 90);
  });
  g.strokeStyle = '#94a3b8'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(20, H - GROUND + 1); g.lineTo(W - 20, H - GROUND + 1); g.stroke();

  // Air from outside: the more, the thicker.
  const thick = m.air * 9, warm = m.outside > 26 ? '#ef4444' : '#f59e0b';
  g.fillStyle = warm; g.strokeStyle = warm;
  for (const row of [3, 7, 11]) {
    const y = ROOF + row * ROW + 11, move = calm ? 0 : ((time / 60) % 14) - 7;
    g.lineWidth = thick;
    g.lineCap = 'butt';
    g.beginPath(); g.moveTo(14 + move, y); g.lineTo(44 + move, y); g.stroke();
    g.beginPath(); g.moveTo(44 + move, y - thick - 2); g.lineTo(56 + move, y); g.lineTo(44 + move, y + thick + 2); g.fill();
  }
  g.fillStyle = '#5b6472'; g.font = '600 14px system-ui';
  g.fillText('Outside', 4, ROOF + ROW * 2); g.fillText('air', 4, ROOF + ROW * 2 + 16);

  // Thermometer of the rooms where people are, 23° to 31°, with the line at 26°.
  const t = mean(m), top = ROOF + 14, tall = H - GROUND - 44 - top, level = (x: number) => top + tall * (1 - Math.max(0, Math.min(1, (x - 23) / 8)));
  g.fillStyle = '#e5e9ef';
  g.beginPath(); g.roundRect(GAUGE - 8, top - 8, 16, tall + 16, 8); g.fill();
  g.fillStyle = colour(t) === '#dc2626' ? '#dc2626' : t > 24.8 ? '#f59e0b' : '#3b82f6';
  g.beginPath(); g.roundRect(GAUGE - 8, level(t), 16, top + tall + 10 - level(t), 6); g.fill();
  g.beginPath(); g.arc(GAUGE, top + tall + 14, 15, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#dc2626'; g.lineWidth = 2; g.setLineDash([4, 3]);
  g.beginPath(); g.moveTo(GAUGE - 20, level(TOO_HOT)); g.lineTo(GAUGE + 18, level(TOO_HOT)); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#b91c1c'; g.font = '600 14px system-ui'; g.textAlign = 'center';
  g.fillText('too', GAUGE + 33, level(TOO_HOT) - 14); g.fillText('hot', GAUGE + 33, level(TOO_HOT)); g.fillText(`${TOO_HOT}°`, GAUGE + 33, level(TOO_HOT) + 14);
  g.fillStyle = '#111827'; g.font = '700 17px system-ui';
  g.fillText(`${t.toFixed(1)}°`, GAUGE, ROOF - 4);
  g.fillStyle = '#5b6472'; g.font = '600 14px system-ui';
  g.fillText('average', GAUGE, ROOF - 24);
}

/** Mean temperature where people are. */
const mean = (m: Moment) => (m.inside ? m.rooms.reduce((s, t, i) => s + t * (m.people[i] ?? 0), 0) / m.inside : 0);

function person(g: CanvasRenderingContext2D, x: number, floor: number, fill: string, hot: boolean, time: number): void {
  const sway = hot ? Math.sin(time / 110) * 1.4 : 0, wave = hot ? Math.sin(time / 90) * 3 : 0;
  g.fillStyle = fill; g.strokeStyle = fill; g.lineCap = 'round';
  g.beginPath(); g.roundRect(x - 3.2 + sway, floor - 11, 6.4, 11, 2.6); g.fill();
  g.beginPath(); g.arc(x + sway, floor - 14.2, 3.1, 0, Math.PI * 2); g.fill();
  if (!hot) return;
  g.lineWidth = 1.8; // arms up, fanning
  g.beginPath(); g.moveTo(x - 3 + sway, floor - 9); g.lineTo(x - 6.5 + sway, floor - 15 + wave);
  g.moveTo(x + 3 + sway, floor - 9); g.lineTo(x + 6.5 + sway, floor - 15 - wave); g.stroke();
}

function say(id: 'left' | 'right', [what, why]: [string, string], kind = ''): void {
  const li = document.createElement('li');
  li.className = kind;
  const b = document.createElement('b');
  b.textContent = what;
  if (brokeAt !== null) li.append(`${clockText(minute)} `);
  li.append(b, ` ${why}`);
  $(`${id}-says`).append(li);
}

function showNow(id: 'left' | 'right', m: Moment): void {
  const hot = m.hot > 0;
  $(`${id}-now`).innerHTML = `Too hot for <b class="${hot ? 'hot' : ''}">${num(m.hot)}</b> of ${num(m.inside)} people`;
}

/** `when`: at this minute; without it at the next step of the calculation. */
function breakDown(when = Math.ceil(minute / STEP) * STEP): void {
  if (brokeAt !== null) return;
  brokeAt = when;
  minute = brokeAt;
  left = day(brokeAt, manager);
  right = day(brokeAt);
  const button = $<HTMLButtonElement>('break');
  button.disabled = true;
  button.classList.remove('ready');
  button.textContent = `${UNITS.all - UNITS.left} of ${UNITS.all} cooling units have stopped`;
  $('left-says').replaceChildren();
  $('right-says').replaceChildren();
  say('right', ['Nobody does anything.', 'The blinds only work by themselves, in strong sun. On the left they do that, too.'], 'quiet');
}

function finish(): void {
  over = true;
  const wrong = manager === WRONG, end = $('end');
  const good = wrong ? day(brokeAt, REACTS) : left;
  const most = Math.max(left.hours, right.hours);
  const line = (name: string, d: Day) => `<div class="total"><div>${name}</div><span><i style="width:${(d.hours / most) * 60}%"></i>${num(d.hours)} hours</span></div>`;
  end.innerHTML = `
    <h2>${wrong ? 'That made it worse.' : `Reacting spared people ${num((1 - left.hours / right.hours) * 100)}% of the heat.`}</h2>
    <p>Hours people spend in rooms above ${TOO_HOT}° until ${clockText(END)}, all people added up:</p>
    ${line(wrong ? 'Windows open' : 'Somebody reacted', left)}
    ${line('Nobody reacted', right)}
    ${wrong ? line('The good reaction', good) : ''}
    <p>${wrong
      ? 'Opening the windows feels right, but on a hot day it brings the heat in.'
      : `It also took ${num((1 - left.kwh / right.kwh) * 100)}% less electricity. Both buildings had the same people, the same sun and the same broken cooling.`}</p>
    <button id="other">${wrong ? 'Show the good reaction' : 'What if somebody had opened the windows instead?'}</button>
    <button id="again">Again from the start</button>`;
  $('other').onclick = () => restart(wrong ? REACTS : WRONG, brokeAt);
  $('again').onclick = () => restart(REACTS, null);
  end.hidden = false;
  end.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
}

/** Before the failure: both buildings are fine. `again`: it comes by itself, at the same minute as before. */
function waiting(again = false): void {
  for (const id of ['left', 'right'] as const) {
    $(`${id}-says`).replaceChildren();
    say(id, ['All is well.', id === 'left' ? (again ? 'The same two units are about to stop again.' : 'Press the red button and see what happens.') : 'The same building, the same people, the same sun.'], 'quiet');
  }
  const button = $<HTMLButtonElement>('break');
  button.disabled = again;
  button.classList.toggle('ready', !again);
  button.textContent = `Break ${UNITS.all - UNITS.left} of ${UNITS.all} cooling units`;
}

/** `from`: let the cooling break down at this minute again, so the two runs can be compared. */
function restart(next: typeof REACTS, from: number | null): void {
  manager = next;
  brokeAt = null;
  left = right = day(null);
  said = 0;
  over = false;
  minute = from === null ? START : Math.max(START, from - 5);
  waiting(from !== null);
  $('end').hidden = true;
  $('left-title').textContent = next === WRONG ? 'Here: windows open' : 'Here somebody reacts';
  scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  if (from !== null) setTimeout(() => breakDown(from), 1500);
}

/** Lets the clock run on. */
function advance(seconds: number): void {
  if (over) return;
  const acting = brokeAt !== null && said < manager.length;
  minute += seconds * (brokeAt === null ? PACE.wait : acting ? PACE.act : PACE.run);
  if (brokeAt === null && minute >= LATEST) breakDown(LATEST); // in the end it breaks down by itself
  const next = manager[said];
  if (brokeAt !== null && next && minute >= brokeAt + next.after) {
    say('left', SAYS[next.what](`${Math.round(at(left, minute).outside)}°`), next.what === 'windows' ? 'bad' : '');
    said++;
  }
  if (minute >= END) { minute = END; finish(); }
}

let last = performance.now();
function frame(now: number): void {
  advance(Math.min(0.25, (now - last) / 1000));
  last = now;
  const a = at(left, minute), b = at(right, minute);
  $('clock').textContent = clockText(minute);
  $('outside').textContent = `☀ ${Math.round(a.outside)}° outside`;
  draw('left', a, now, brokeAt !== null);
  draw('right', b, now, brokeAt !== null);
  showNow('left', a);
  showNow('right', b);
  requestAnimationFrame(frame);
}

$('break').onclick = () => breakDown();
waiting();
requestAnimationFrame(frame);
if (import.meta.env.DEV) Object.assign(window, { trial: { advance, state: () => ({ minute, brokeAt, said, over }) } });
