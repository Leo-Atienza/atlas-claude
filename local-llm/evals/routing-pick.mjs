// Routing pick rule for run-evals.mjs --routing (overnight loop 2026-11-26, plan decision 1 and item 5).
//
// (a) 2-case lead: when the previous pick was scored this run (no error), a challenger replaces it
//     only if it passes at least MIN_LEAD more cases. Under that, the previous pick stays, even if a
//     challenger ties it and is faster. This stops the night-to-night flipping between equal models.
// (b) Less model switching: when there is no usable previous pick (a new task, or the previous model
//     was dropped: breaker open, gone, or errored), choose among the models tied on the best score,
//     preferring one already picked for another task (one resident model on a 4 GB card means every
//     switch pays a cold load); lowest latency per case breaks the remaining tie.
// (a) wins over (b): an existing pick is never switched just to consolidate.
export const MIN_LEAD = 2;

const byLatency = (a, b) => (a.latency_ms ?? 1e9) - (b.latency_ms ?? 1e9);

/**
 * @param {Array<{model:string, pass:number, latency_ms:number|null, error?:string}>} rows scored candidates
 * @param {{prev?:string|null, otherPicks?:Iterable<string>, minLead?:number}} opts
 * @returns {{row:object, reason:string}}
 */
export function pickBest(rows, { prev = null, otherPicks = [], minLead = MIN_LEAD } = {}) {
  const usable = rows.filter((r) => !r.error);
  const pool = usable.length ? usable : rows;
  const prevRow = prev ? usable.find((r) => r.model === prev) : null;
  if (prevRow) {
    const challengers = usable.filter((r) => r.pass >= prevRow.pass + minLead);
    if (!challengers.length) return { row: prevRow, reason: 'kept: no challenger leads by ' + minLead };
    const top = Math.max(...challengers.map((r) => r.pass));
    const row = challengers.filter((r) => r.pass === top).sort(byLatency)[0];
    return { row, reason: `replaced: ${row.model} leads ${prev} by ${row.pass - prevRow.pass}` };
  }
  const top = Math.max(...pool.map((r) => r.pass));
  const tied = pool.filter((r) => r.pass === top);
  const shared = new Set(otherPicks);
  const reuse = tied.filter((r) => shared.has(r.model)).sort(byLatency);
  if (reuse.length) return { row: reuse[0], reason: `new pick: ${reuse[0].model} (already used by another task)` };
  const row = tied.sort(byLatency)[0];
  return { row, reason: `new pick: ${row.model} (best score, then latency)` };
}

/** Canned cases for run-evals.mjs --self-test and the node test. Each returns [name, ok]. */
export function selfCheck() {
  const r = (model, pass, latency_ms, extra = {}) => ({ model, pass, latency_ms, ...extra });
  const pick = (rows, opts) => pickBest(rows, opts).row.model;
  return [
    ['1-case lead keeps the current pick', pick([r('a', 10, 9000), r('b', 11, 3000)], { prev: 'a' }) === 'a'],
    ['tie keeps the current pick even when slower', pick([r('a', 10, 9000), r('b', 10, 3000)], { prev: 'a' }) === 'a'],
    ['2-case lead replaces the current pick', pick([r('a', 9, 3000), r('b', 11, 9000)], { prev: 'a' }) === 'b'],
    ['best challenger by score, then latency', pick([r('a', 8, 1), r('b', 11, 9000), r('c', 11, 4000)], { prev: 'a' }) === 'c'],
    ['new task: reuse a model picked elsewhere among ties', pick([r('x', 5, 2000), r('y', 5, 6000)], { otherPicks: ['y'] }) === 'y'],
    ['new task: reuse never beats a higher score', pick([r('x', 6, 2000), r('y', 5, 1000)], { otherPicks: ['y'] }) === 'x'],
    ['dropped previous pick falls back to rule (b)', pick([r('x', 5, 2000), r('y', 5, 6000)], { prev: 'gone', otherPicks: ['y'] }) === 'y'],
    ['errored previous pick counts as dropped', pick([r('a', 0, null, { error: 'boom' }), r('x', 4, 2000), r('y', 4, 1000)], { prev: 'a' }) === 'y'],
    ['existing pick never switched to consolidate', pick([r('a', 5, 5000), r('y', 5, 1000)], { prev: 'a', otherPicks: ['y'] }) === 'a'],
  ];
}
