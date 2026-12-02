"use strict";
/* Absence ranges are half-open: [from, to). The departure day counts as absent, the return day as present,
   so absent days = to - from (nights away). A same-day trip is 0 days. */
const { dayNum, overlap, cycleDays } = require("./dates");

function cleanAbsence(a) {
  if (!a || typeof a !== "object") throw new Error("Absence is not valid");
  const f = dayNum(a.from), t = dayNum(a.to);
  if (t <= f) throw new Error("The return date must be after the departure date");
  if (t - f > 366) throw new Error("An absence can be at most 366 days");
  return { id: String(a.id), from: a.from, to: a.to, reason: String(a.reason ?? "").trim().slice(0, 100) };
}

/** First record in `list` that overlaps `cand` (ignoring the same id), or null. Back-to-back ranges are fine. */
function findOverlap(list, cand) {
  const f = dayNum(cand.from), t = dayNum(cand.to);
  return list.find((x) => x.id !== cand.id && f < dayNum(x.to) && dayNum(x.from) < t) || null;
}

/** Absent days inside the cycle [start, end] (inclusive). Overlapping records are never double counted. */
function absentDays(absences, start, end) {
  const cs = dayNum(start), ce = dayNum(end) + 1;
  const iv = (absences || []).map((a) => [Math.max(dayNum(a.from), cs), Math.min(dayNum(a.to), ce)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0, curEnd = -Infinity;
  for (const [a, b] of iv) { const s = Math.max(a, curEnd); if (b > s) total += b - s; curEnd = Math.max(curEnd, b); }
  return total;
}

function occupancy(residents, absencesByRid, start, end) {
  const days = cycleDays(start, end);
  const out = {};
  for (const r of residents) {
    const absent = absentDays(absencesByRid[r.id] || [], start, end);
    out[r.id] = { cycleDays: days, absent, present: days - absent, pct: (days - absent) / days };
  }
  return out;
}
module.exports = { cleanAbsence, findOverlap, absentDays, occupancy };
