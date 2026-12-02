"use strict";
/* Money helpers. Amounts are handled as integer paise so shares always add up to the total exactly. */

const toPaise = (rupees) => Math.round((Number(rupees) + Number.EPSILON) * 100);
const toRupees = (paise) => paise / 100;
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * Split an integer amount of paise by weights using the largest-remainder method.
 * The parts always sum to `totalPaise`. Zero or all-zero weights fall back to an equal split.
 * Ties go to the earlier position so the result is deterministic.
 */
function allocateExact(totalPaise, weights) {
  const n = weights.length;
  if (!n) return [];
  if (!Number.isInteger(totalPaise)) throw new Error("allocateExact needs an integer number of paise");
  let w = weights.map((x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0));
  let sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) { w = w.map(() => 1); sum = n; }
  const sign = totalPaise < 0 ? -1 : 1;
  const abs = Math.abs(totalPaise);
  const raw = w.map((x) => (abs * x) / sum);
  const base = raw.map(Math.floor);
  let left = abs - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k = (k + 1) % n, left--) base[order[k][1]]++;
  return base.map((x) => sign * x);
}

module.exports = { toPaise, toRupees, round2, allocateExact };
