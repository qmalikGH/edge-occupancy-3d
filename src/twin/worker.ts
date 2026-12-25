/** Runs the day beside the page, see engine.ts. */
import { engine, type FromWorker, type ToWorker } from './engine.ts';

const run = engine(self.postMessage.bind(self) as unknown as (m: FromWorker, move: Transferable[]) => void);
self.addEventListener('message', (e: MessageEvent<ToWorker>) => { void run(e.data); });
