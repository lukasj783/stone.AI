import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheduleIdle } from './schedule-idle.ts';

test('uses requestIdleCallback with a 3 s timeout when the browser has it', () => {
  const calls: string[] = [];
  const cb = () => {};
  const cancel = scheduleIdle(cb, {
    requestIdleCallback: (fn, opts) => { calls.push(`ric ${fn === cb} ${opts?.timeout}`); return 7; },
    cancelIdleCallback: (id) => { calls.push(`cic ${id}`); },
    setTimeout: () => { calls.push('setTimeout'); return 0; },
    clearTimeout: () => { calls.push('clearTimeout'); },
  });
  cancel();
  assert.deepEqual(calls, ['ric true 3000', 'cic 7']);
});

test('calls the timer functions as methods of env, as window requires', () => {
  const env = {
    requestIdleCallback(this: unknown) { assert.equal(this, env); return 1; },
    cancelIdleCallback(this: unknown) { assert.equal(this, env); },
    setTimeout(this: unknown) { assert.equal(this, env); return 2; },
    clearTimeout(this: unknown) { assert.equal(this, env); },
  };
  scheduleIdle(() => {}, env)();
});

test('falls back to a 1.5 s setTimeout without requestIdleCallback', () => {
  const calls: string[] = [];
  const cb = () => {};
  const cancel = scheduleIdle(cb, {
    setTimeout: (fn, ms) => { calls.push(`st ${fn === cb} ${ms}`); return 9; },
    clearTimeout: (id) => { calls.push(`ct ${id}`); },
  });
  cancel();
  assert.deepEqual(calls, ['st true 1500', 'ct 9']);
});
