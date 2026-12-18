/**
 * The spending limit of the recording (roadmap step 7). Before every request the most it can cost is set aside; if that
 * could pass the limit, the request is not sent. Afterwards the real cost, from the usage the API reports, replaces it.
 * Pure; tools/operate.ts keeps the amount spent in a file, so the limit holds over several starts.
 */

/** US dollars per million tokens. */
export interface Prices { input: number; cacheWrite: number; cacheRead: number; output: number }

/** Claude Haiku 5.5, prompts up to 100,000 tokens (platform.claude.com, checked on 2026-12-18). */
export const HAIKU_5_5: Prices = { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 };

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export const cost = (u: Usage, p: Prices) =>
  (u.input_tokens * p.input + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite + (u.cache_read_input_tokens ?? 0) * p.cacheRead + u.output_tokens * p.output) / 1e6;

export class LimitReached extends Error {}

export class Budget {
  readonly limit: number;
  #spent: number;
  #reserved = 0;
  readonly #save: (spent: number) => void;

  constructor(limit: number, spent: number, save: (spent: number) => void = () => {}) {
    this.limit = limit;
    this.#spent = spent;
    this.#save = save;
  }

  get spent() { return this.#spent; }

  /** Sets aside the most a request can cost. Returns how to settle it with the real cost (no cost given: all of it). */
  reserve(most: number): (real?: number) => void {
    if (this.#spent + this.#reserved + most > this.limit) {
      throw new LimitReached(`Limit of $${this.limit.toFixed(2)} reached: $${this.#spent.toFixed(4)} spent, the next request could pass it.`);
    }
    this.#reserved += most;
    let open = true;
    return (real = most) => {
      if (!open) return;
      open = false;
      this.#reserved -= most;
      this.#spent += real;
      this.#save(this.#spent);
    };
  }
}
