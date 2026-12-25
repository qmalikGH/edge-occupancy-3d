/** The card for the weather: temperature, sky, season and blinds, for the whole day. */
import { TWIN } from '../../tools/assumptions';
import { airOutside } from './climate';
import type { Outdoors } from './format';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

/** `set` is called with every movement of the slider. Returns what brings the card up to date. */
export function weatherCard(get: () => Outdoors, set: (o: Outdoors) => void, dark: () => boolean): (t: number) => void {
  const high = $<HTMLInputElement>('high'), buttons = [...$('weather-card').querySelectorAll<HTMLButtonElement>('[data-set]')];
  high.addEventListener('input', () => set({ ...get(), high: Number(high.value) }));
  for (const b of buttons) b.addEventListener('click', () => {
    const o = { ...get(), [b.dataset.set as string]: b.dataset.to } as Outdoors;
    // Another season brings its usual temperature along.
    if (b.dataset.set === 'season' && o.season !== get().season) o.high = TWIN.climate.seasons[o.season].high;
    set(o);
  });
  let drawn = '';
  return (t) => {
    const o = get(), now = Math.round(airOutside(o, t)), night = o.sky === 'clear' && dark(), key = JSON.stringify([o, now, night]);
    if (key === drawn) return;
    drawn = key;
    $('weather').dataset.sky = night ? 'night' : o.sky;
    $('outside-now').textContent = `${now}° outside`;
    if (Number(high.value) !== o.high) high.value = String(o.high);
    high.style.setProperty('--at', `${((o.high + 10) / 50) * 100}%`);
    high.setAttribute('aria-valuetext', `${o.high} degrees`);
    $('high-now').textContent = `${o.high}°`;
    for (const b of buttons) b.setAttribute('aria-pressed', String(o[b.dataset.set as keyof Outdoors] === b.dataset.to));
  };
}
