import type { Part } from './part';

/**
 * Which part made what. The stage runs every part's functions through `run`, and whatever is
 * added to the scene meanwhile is that part's. What a part registers to be called later (a
 * word it hears, a touch between two groups, a delayed call) runs as that part too. The
 * workspace uses this to take a memo left on a thing of the game to the file that made it.
 */
export const own = {
  now: null as Part | null,
  of: new WeakMap<object, Part>(),
  /** Set by the stage: told when what a part left to be called later throws, so that the game goes on without it. */
  failed: null as ((part: Part, err: unknown) => void) | null,
  run<T>(part: Part | null, fn: () => T): T {
    const before = own.now; own.now = part;
    try { return fn(); } finally { own.now = before; }
  },
  /** A function that will run as the part that is running now. */
  later<F>(fn: F): F {
    const by = own.now;
    if (typeof fn !== 'function' || !by) return fn;
    return function (this: unknown, ...args: unknown[]) {
      try { return own.run(by, () => (fn as unknown as (...a: unknown[]) => unknown).apply(this, args)); } catch (err) { if (!own.failed) throw err; own.failed(by, err); return undefined; }
    } as unknown as F;
  },
};
