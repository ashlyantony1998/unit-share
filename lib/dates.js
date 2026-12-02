"use strict";
/* Date helpers. All dates are plain "YYYY-MM-DD" strings treated as calendar days (no time zones). */

const RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, "0");

/** Calendar date string -> whole day number (days since 1970-01-01). Throws on invalid dates. */
function dayNum(s) {
  if (typeof s !== "string" || !RE.test(s)) throw new Error(`Invalid date: ${s}`);
  const [y, m, d] = s.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new Error(`Invalid date: ${s}`);
  return t / 86400000;
}
function fromDayNum(n) {
  const d = new Date(n * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
const isDate = (s) => { try { dayNum(s); return true; } catch (e) { return false; } };

/** Number of calendar days in a cycle, counting both the start and end date. */
function cycleDays(start, end) {
  const n = dayNum(end) - dayNum(start) + 1;
  if (n < 1) throw new Error("The end date must be on or after the start date");
  return n;
}

/** Add whole months, clamping to the last day of the target month (31 Jan + 1 month = 28/29 Feb). */
function addMonths(s, n) {
  const [y, m, d] = s.split("-").map(Number);
  dayNum(s);
  const total = y * 12 + (m - 1) + n;
  const ty = Math.floor(total / 12), tm = total % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${pad(tm + 1)}-${pad(Math.min(d, last))}`;
}

/** The cycle that starts on `start` and runs for `months` months. Ends the day before the same date `months` later. */
function cycleEnd(start, months) {
  return fromDayNum(dayNum(addMonths(start, months)) - 1);
}

/**
 * Number of billing months a date range counts as. KSEB bills per meter-reading period (normally 1 or 2 months),
 * so we round days / 30 and never go below 1. The admin can override this on a cycle.
 */
function billingMonths(start, end) {
  return Math.max(1, Math.round(cycleDays(start, end) / 30));
}

/** "YYYY-MM" keys of every calendar month touched by the range. */
function monthsTouched(start, end) {
  const out = [];
  let [y, m] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${pad(m)}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** Days shared by two half-open ranges [aFrom, aTo) and [bFrom, bTo), given as day numbers. */
function overlap(aFrom, aTo, bFrom, bTo) {
  return Math.max(0, Math.min(aTo, bTo) - Math.max(aFrom, bFrom));
}

module.exports = { dayNum, fromDayNum, isDate, cycleDays, addMonths, cycleEnd, billingMonths, monthsTouched, overlap };
