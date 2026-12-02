"use strict";
/* Billing-cycle engine: units reconciliation + hybrid allocation + KSEB tariff + exact money split. Pure functions. */
const { cycleDays } = require("./dates");
const { tariffBill } = require("./tariff");
const { occupancy } = require("./occupancy");
const { baseline } = require("./baseline");
const { hybridWeights, reconcileUnits, layerCost, share, sum } = require("./allocation");
const { toPaise, toRupees, round2, allocateExact } = require("./money");

const DEFAULT_SETTINGS = { occupancyWeight: 70, trackedWeight: 30, layerMethod: "shapley", overScale: "scale_all", unaccountedMethod: "hybrid", fixedSplit: "occupancy", differenceSplit: "units", phase: "single" };
const kwhOf = (w, mins, q) => (w * (mins / 60) * q) / 1000;

/** Who a logged entry is charged to (same rules the app has always used). */
function allocateEntry(e, ap, ids) {
  const k = kwhOf(e.watts, e.mins, e.qty), out = {};
  const eq = (l) => l.forEach((id) => (out[id] = (out[id] || 0) + k / l.length));
  const w = (e.with || []).filter((id) => ids.includes(id));
  if (w.length > 1) { eq(w); return out; }
  const scope = ap?.scope || e.scope || "personal";
  const alloc = scope === "personal" ? "assigned" : ap?.alloc || (scope === "common" ? "equal" : "assigned");
  if (alloc === "equal") { eq(ids); return out; }
  if (alloc === "custom" && ap?.custom) {
    const s = ids.reduce((a, id) => a + (Number(ap.custom[id]) || 0), 0);
    if (s > 0) { ids.forEach((id) => { const f = (Number(ap.custom[id]) || 0) / s; if (f) out[id] = k * f; }); return out; }
    eq(ids); return out;
  }
  if (ids.includes(e.rid)) out[e.rid] = k;
  return out;
}

function weightsFor(kind, w, present, units) {
  if (kind === "occupancy") return present;
  if (kind === "equal") return present.map(() => 1);
  return units; // "units"
}

function calcCycle({ cycle, residents, appliances = [], baselineAppliances = [], entries = [], absences = {}, settings = {}, tariff }) {
  const S = { ...DEFAULT_SETTINGS, ...settings };
  const days = cycleDays(cycle.start, cycle.end);
  const months = cycle.months || 1, phase = cycle.phase || S.phase;
  const ids = residents.map((r) => r.id);
  const apById = Object.fromEntries(appliances.map((a) => [a.id, a]));
  const occ = occupancy(residents, absences, cycle.start, cycle.end);
  const present = ids.map((id) => occ[id].present);

  // tracked usage (frozen wattage comes from each entry)
  const trk = Object.fromEntries(ids.map((id) => [id, 0])); const trkApp = {};
  for (const e of entries) {
    if (e.date < cycle.start || e.date > cycle.end) continue;
    const ap = apById[e.aid]; if (ap && ap.tracked === false) continue;
    for (const [id, k] of Object.entries(allocateEntry(e, ap, ids))) { trk[id] += k; trkApp[e.aname] = (trkApp[e.aname] || 0) + k; }
  }
  const trkArr = ids.map((id) => trk[id]);
  const base = baseline(baselineAppliances, residents, occ, days);
  const meter = cycle.meterUnits === null || cycle.meterUnits === undefined || cycle.meterUnits === "" ? null : Number(cycle.meterUnits);
  const rec = reconcileUnits(meter, sum(trkArr), base.personal + base.shared, S.overScale);

  const w = hybridWeights(present, trkArr, S.occupancyWeight, S.trackedWeight);
  const wUn = S.unaccountedMethod === "equal" ? ids.map(() => 1 / ids.length) : S.unaccountedMethod === "occupancy" ? share(present) : w;
  const tU = trkArr.map((x) => x * rec.tF), pB = ids.map((id) => base.perRes[id] * rec.bF);
  const sB = w.map((x) => base.shared * rec.bF * x), uA = wUn.map((x) => rec.unaccounted * x);
  const restU = ids.map((_, i) => pB[i] + sB[i] + uA[i]), totU = ids.map((_, i) => tU[i] + restU[i]);

  // tariff + energy split between the tracked layer and everything else
  const C = (x) => tariffBill(tariff, { units: x, months, phase }).energy;
  const full = tariffBill(tariff, { units: rec.meter, months, phase });
  const Tm = sum(tU), energyP = toPaise(full.energy);
  const trkP = Math.min(energyP, Math.max(0, toPaise(layerCost(S.layerMethod, C, rec.meter, Tm))));
  const enP = ids.map((_, i) => 0);
  const a1 = allocateExact(trkP, tU), a2 = allocateExact(energyP - trkP, restU);
  ids.forEach((_, i) => (enP[i] = a1[i] + a2[i]));
  const dutyP = allocateExact(toPaise(full.duty), enP);
  const fixW = S.fixedSplit === "equal" ? ids.map(() => 1) : present;
  const fixP = allocateExact(toPaise(full.fixed), fixW), rentP = allocateExact(toPaise(full.meterRent), fixW);

  const others = (cycle.otherCharges || []).map((o) => {
    const p = o.kind === "paisePerUnit" ? Math.round(Number(o.value) * rec.meter) : toPaise(o.value);
    const parts = allocateExact(p, weightsFor(o.split || "units", w, present, totU));
    return { label: o.label, kind: o.kind, value: Number(o.value), total: toRupees(p), totalP: p, parts };
  });
  const computedP = energyP + toPaise(full.duty) + toPaise(full.fixed) + toPaise(full.meterRent) + sum(others.map((o) => o.totalP));
  const hasActual = cycle.actualTotal !== null && cycle.actualTotal !== undefined && cycle.actualTotal !== "";
  const actualP = hasActual ? toPaise(cycle.actualTotal) : computedP, diffP = actualP - computedP;
  const diffParts = allocateExact(diffP, weightsFor(S.differenceSplit, w, present, totU));
  const warnings = [...rec.warnings];
  if (hasActual && Math.abs(diffP) > 100) warnings.push(`The KSEB bill total is ${diffP > 0 ? "higher" : "lower"} than the tariff calculation by ₹${Math.abs(toRupees(diffP)).toFixed(2)}. The difference is shared as "Other / unexplained". Add missing charges (fuel surcharge, ToD, subsidy) to explain it.`);
  if (!hasActual) warnings.push("No actual bill amount entered: the total shown is calculated from the tariff.");
  if (sum(present) === 0) warnings.push("Everyone was absent for the whole cycle: shares are split equally.");

  const people = residents.map((r, i) => {
    const oth = others.map((o) => ({ label: o.label, amount: toRupees(o.parts[i]) }));
    const totalP = enP[i] + dutyP[i] + fixP[i] + rentP[i] + sum(others.map((o) => o.parts[i])) + diffParts[i];
    return {
      id: r.id, name: r.name, color: r.color, ...occ[r.id],
      trackedKwh: tU[i], personalBaselineKwh: pB[i], sharedBaselineKwh: sB[i], unaccountedKwh: uA[i], totalKwh: totU[i], weight: w[i],
      energy: toRupees(enP[i]), duty: toRupees(dutyP[i]), fixed: toRupees(fixP[i]), meterRent: toRupees(rentP[i]), other: oth, difference: toRupees(diffParts[i]),
      total: toRupees(totalP), totalP, pctOfBill: actualP ? (totalP / actualP) * 100 : 0,
    };
  });
  return {
    people,
    summary: { days, months, phase, meterUnits: rec.meter, meterEntered: meter !== null, trackedUnits: Tm, trackedLogged: sum(trkArr), baselineUnits: (base.personal + base.shared) * rec.bF, baselineEstimated: base.personal + base.shared, unaccountedUnits: rec.unaccounted, scaleTracked: rec.tF, scaleBaseline: rec.bF, avgOccupancy: base.avgOcc },
    bill: { energy: toRupees(energyP), duty: toRupees(toPaise(full.duty)), fixed: toRupees(toPaise(full.fixed)), meterRent: toRupees(toPaise(full.meterRent)), other: others.map((o) => ({ label: o.label, amount: o.total })), difference: toRupees(diffP), calculated: toRupees(computedP), total: toRupees(actualP), totalP: actualP, trackedLayerEnergy: toRupees(trkP), restLayerEnergy: toRupees(energyP - trkP), slab: full.slabLabel, monthlyUnits: full.monthlyUnits, layers: full.layers },
    appliances: { tracked: Object.entries(trkApp).map(([name, kwh]) => ({ name, kwh: kwh * rec.tF })).sort((a, b) => b.kwh - a.kwh), baseline: base.list.map((b) => ({ ...b, kwh: b.kwh * rec.bF })).sort((a, b) => b.kwh - a.kwh) },
    warnings, settings: S, round: { note: "Rupee shares are split in whole paise with the largest-remainder method, so they add up exactly to the total." },
  };
}
module.exports = { calcCycle, allocateEntry, DEFAULT_SETTINGS, kwhOf };
