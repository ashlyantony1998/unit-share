"use strict";
/* Estimated energy for appliances nobody logs. Kinds:
   personal : one set per resident (bedroom fan/light). Scaled by that resident's present days when occupancyDependent.
   shared   : common equipment. Total scaled by average occupancy when occupancyDependent; split later by hybrid weights.
   per_use  : washing machine style. sessions = usesPerPersonPerWeek x present days / 7, charged to that resident. */
const KINDS = ["personal", "shared", "per_use"];
const n = (v, name, lo, hi) => { const x = Number(v); if (!Number.isFinite(x) || x < lo || x > hi) throw new Error(`${name} must be between ${lo} and ${hi}`); return x; };

function cleanBaselineAppliance(a) {
  if (!a || typeof a !== "object") throw new Error("Baseline appliance is not valid");
  const kind = a.kind; if (!KINDS.includes(kind)) throw new Error("Choose personal, shared or per use");
  const name = String(a.name ?? "").trim(); if (!name || name.length > 60) throw new Error("Appliance name must be 1-60 characters");
  const avg = a.avgDailyKwh === null || a.avgDailyKwh === undefined || a.avgDailyKwh === "" ? null : n(a.avgDailyKwh, "Average daily kWh", 0, 200);
  return {
    id: String(a.id).slice(0, 32), name, kind, enabled: a.enabled !== false,
    watts: n(a.watts ?? 0, "Watts", 0, 20000), count: Math.round(n(a.count ?? 1, "Number of units", 0, 100)),
    hoursPerDay: n(a.hoursPerDay ?? 0, "Hours per day", 0, 24), dutyCycle: n(a.dutyCycle ?? 1, "Duty cycle", 0, 1), avgDailyKwh: avg,
    kWhPerUse: n(a.kWhPerUse ?? 0, "kWh per use", 0, 50), usesPerPersonPerWeek: n(a.usesPerPersonPerWeek ?? 0, "Uses per person per week", 0, 100),
    occupancyDependent: a.occupancyDependent !== false,
  };
}
const dailyKwh = (a) => (a.avgDailyKwh !== null && a.avgDailyKwh !== undefined ? a.avgDailyKwh : (a.watts * a.count * a.hoursPerDay * a.dutyCycle) / 1000);

/** occ: {rid:{present, cycleDays}}. Returns per-appliance and per-resident totals plus the shared pool. */
function baseline(appliances, residents, occ, days) {
  const totalPresent = residents.reduce((s, r) => s + occ[r.id].present, 0);
  const avgOcc = residents.length ? totalPresent / (residents.length * days) : 0;
  const perRes = Object.fromEntries(residents.map((r) => [r.id, 0]));
  let shared = 0; const list = [];
  for (const a of appliances) {
    if (a.enabled === false) continue;
    let tot = 0;
    if (a.kind === "shared") { tot = dailyKwh(a) * days * (a.occupancyDependent ? avgOcc : 1); shared += tot; }
    else for (const r of residents) {
      const d = a.occupancyDependent ? occ[r.id].present : days;
      const k = a.kind === "per_use" ? (a.usesPerPersonPerWeek * d / 7) * a.kWhPerUse : dailyKwh(a) * d;
      perRes[r.id] += k; tot += k;
    }
    list.push({ id: a.id, name: a.name, kind: a.kind, kwh: tot });
  }
  return { perRes, shared, personal: Object.values(perRes).reduce((a, b) => a + b, 0), list, avgOcc };
}
module.exports = { KINDS, cleanBaselineAppliance, baseline, dailyKwh };
