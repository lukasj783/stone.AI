/** The timer functions scheduleIdle needs; `window` satisfies it. */
export interface IdleEnv {
  requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
  cancelIdleCallback?: (id: number) => void;
  setTimeout: (cb: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
}

/**
 * Runs `cb` once the browser is idle (at most 3 s later), or after 1.5 s where
 * requestIdleCallback is missing (Safari). Returns a function that cancels it.
 */
export function scheduleIdle(cb: () => void, env: IdleEnv): () => void {
  if (env.requestIdleCallback && env.cancelIdleCallback) {
    const id = env.requestIdleCallback(cb, { timeout: 3000 });
    return () => env.cancelIdleCallback?.(id);
  }
  const id = env.setTimeout(cb, 1500);
  return () => env.clearTimeout(id);
}
