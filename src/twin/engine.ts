/** Works the day out in pieces. A new list of changes takes the place of the one before. Runs in worker.ts, or in the page itself where workers are not allowed. */
import type { Manifest } from '../data/types.ts';
import type { Change, Outdoors, TwinFile } from './format.ts';
import { Sim } from './sim.ts';
import { type Chunk, FROM, MINUTES } from './track.ts';

export type ToWorker = { manifest: Manifest; file: TwinFile } | { run: number; changes: Change[]; outdoors: Outdoors };
export interface FromWorker { run: number; chunk: Chunk }

export function engine(post: (m: FromWorker, move: Transferable[]) => void): (m: ToWorker) => Promise<void> {
  let world: { manifest: Manifest; file: TwinFile } | null = null, latest = 0;
  return async (m) => {
    if ('manifest' in m) { world = m; return; }
    if (!world) return;
    const { run, changes, outdoors } = m, sim = new Sim(world.manifest, world.file, changes, outdoors);
    latest = run;
    for (let from = 0; from < MINUTES; from += 60) {
      const to = Math.min(MINUTES, from + 60);
      sim.run(FROM + to * 60);
      const chunk = sim.chunk(from, to);
      post({ run, chunk }, chunk.arrays);
      await new Promise((go) => setTimeout(go)); // lets a newer message in
      if (latest !== run && run !== 0) return; // the normal day (0) is always finished
    }
  };
}
