/**
 * Opt-in timing of the render pipeline. Off unless `localStorage.d3signProfile` is
 * set (any value); then each timed step is recorded and, once no step has been
 * recorded for FLUSH_MS, the batch is printed as one `console.table`.
 *
 * The batch is closed by quiet time, not by the caller, because part of the
 * pipeline is asynchronous: the ELK layout ends on `layoutstop` and the mermaid
 * preview on a promise, both after `handleTextChange` has returned.
 */

const FLUSH_MS = 400;

let rows = [];
let flushTimer = null;

export function profiling() {
  try {
    return globalThis.localStorage?.getItem('d3signProfile') != null;
  } catch {
    return false;
  }
}

function flush() {
  flushTimer = null;
  if (!rows.length) return;
  const total = rows.reduce((sum, row) => sum + (row.ms ?? 0), 0);
  console.groupCollapsed(`d3sign profile: ${rows.length} steps, ${total.toFixed(1)} ms timed`);
  console.table(rows);
  console.groupEnd();
  rows = [];
}

/** Records one row; `ms` may be absent for a counter. */
export function record(step, ms, detail) {
  if (!profiling()) return;
  rows.push({ step, ms: ms === undefined ? undefined : Math.round(ms * 10) / 10, detail });
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, FLUSH_MS);
}

/** Runs `fn` and records how long it took. Returns what `fn` returns. */
export function timed(step, fn) {
  if (!profiling()) return fn();
  const start = performance.now();
  try {
    return fn();
  } finally {
    record(step, performance.now() - start);
  }
}

/** Like `timed`, for a function returning a promise; the time runs to settlement. */
export async function timedAsync(step, fn) {
  if (!profiling()) return fn();
  const start = performance.now();
  try {
    return await fn();
  } finally {
    record(step, performance.now() - start);
  }
}

/** A start time to hand to `record` later, or null when profiling is off. */
export function startTimer() {
  return profiling() ? performance.now() : null;
}

export function stopTimer(step, start, detail) {
  if (start !== null) record(step, performance.now() - start, detail);
}
