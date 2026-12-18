import { afterEach, describe, expect, it, vi } from 'vitest';
import { DISTURBANCE_IDS } from './disturbances';
import { loadDisturbed, loadRunFiles } from './load';
import { ASK_MINUTES, type Recordings, RUNS_PER_DAY } from './recordings';
import type { Occupancy } from './types';

/** One open day with two office floors; level 2 has more bookings, so it is the one that fails. */
const occupancy = {
  teams: [{ floor: 2 }, { floor: 3 }],
  days: [
    { date: '2026-04-20', closed: 'Holiday' },
    { date: '2026-04-21', floorCounts: [{ floor: 1, booked: 99 }, { floor: 2, booked: 9 }, { floor: 3, booked: 5 }] },
  ],
} as unknown as Occupancy;
const figures = { openFloorHours: 20, moved: 4, withoutDesk: 0, fullest: null };
const answer = (minute: number) => ({ minute, close: [] as number[], open: [] as number[], reason: 'No need.' });
const head = { version: 1 as const, model: 'M', modelId: 'm', recorded: '2026-12-18', instruction: 'abc', costUsd: 1, restarted: 0 };
const recordings: Recordings = { ...head, days: { '2026-04-21': Array.from({ length: RUNS_PER_DAY }, () => ({ answers: ASK_MINUTES.map(answer), figures, seen: 'x' })) } };
const file = (close: number[] = []) => ({
  ...head, disturbance: 'floor-fails',
  days: { '2026-04-21': Array.from({ length: RUNS_PER_DAY }, () => ({ answers: ASK_MINUTES.filter((m) => m >= 660).map((m, i) => ({ ...answer(m), close: i === 0 ? close : [] })), figures, seen: 'y' })) },
});

afterEach(() => vi.unstubAllGlobals());
/** The server gives this; undefined: not found. */
const serve = (body: string | undefined) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body ?? '', { status: body === undefined ? 404 : 200 }));
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return fetch;
};

describe('loadDisturbed', () => {
  const load = () => loadDisturbed('./', 'floor-fails', recordings, occupancy);

  it('loads the file of the disturbance and joins it with the recordings it goes on from', async () => {
    const fetch = serve(JSON.stringify(file([3])));
    const r = await load();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['./ai-runs-floor-fails.json']);
    expect(fetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal); // the app does not wait for ever
    expect(r?.days['2026-04-21']?.[0]?.answers).toHaveLength(ASK_MINUTES.length);
  });

  it('gives nothing, and no error, when the file is missing, is another page, is damaged or cannot be', async () => {
    for (const body of [undefined, '<!doctype html>', '{"version": 1', JSON.stringify(file([2]))]) { // level 2 has no power
      serve(body);
      expect(await load()).toBeNull();
    }
  });
});

describe('loadRunFiles', () => {
  const day = { '2026-04-21': { open: figures, rule: figures } };
  const complete = { synthetic: true, days: day, disturbances: Object.fromEntries(DISTURBANCE_IDS.map((id) => [id, day])) };
  const load = async (figuresFile: unknown, recordingsFile: unknown = recordings) => {
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.endsWith('run-figures.json') ? figuresFile : recordingsFile)));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    return loadRunFiles('./', occupancy);
  };

  it('loads the recordings and the figures over all days', async () => {
    expect(await load(complete)).toEqual({ recordings, figures: complete });
  });

  it('takes the figures only when they are complete, with every disturbance on every open day', async () => {
    for (const id of DISTURBANCE_IDS) {
      expect((await load({ ...complete, disturbances: { ...complete.disturbances, [id]: {} } })).figures).toBeNull();
    }
    expect((await load({ ...complete, disturbances: undefined })).figures).toBeNull();
    expect((await load({ ...complete, days: {} })).figures).toBeNull();
  });

  it('does without one of the two files, not without both', async () => {
    expect(await load(complete, { version: 2 })).toEqual({ recordings: null, figures: complete });
    expect(await load(null)).toEqual({ recordings, figures: null });
  });
});
