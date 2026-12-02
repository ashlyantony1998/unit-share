"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const D = require("../lib/dates"), M = require("../lib/money"), T = require("../lib/tariff"), O = require("../lib/occupancy");
const B = require("../lib/baseline"), A = require("../lib/allocation"), E = require("../lib/engine");
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const R = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase(), color: "#000" }));
const fridge = { id: "f", name: "Fridge", kind: "shared", enabled: true, watts: 0, count: 1, hoursPerDay: 0, dutyCycle: 1, avgDailyKwh: 1.2, occupancyDependent: false };
const base = (o = {}) => ({ residents: R, tariff: T.DEFAULT_TARIFF, entries: [], absences: {}, baselineAppliances: [fridge], ...o, cycle: { start: "2026-10-01", end: "2026-11-30", months: 2, meterUnits: 500, phase: "single", ...o.cycle } });

describe("appliance energy", () => {
  test("kWh = W x h x qty / 1000", () => { near(E.kwhOf(1500, 30, 1), 0.75); near(E.kwhOf(500, 5, 1), 0.041667, 1e-5); near(E.kwhOf(100, 60, 3), 0.3); });
  test("entry allocation: personal, equal, shared-with", () => {
    const e = { rid: "a", watts: 1000, mins: 60, qty: 1 };
    assert.deepEqual(E.allocateEntry(e, { scope: "personal" }, ["a", "b"]), { a: 1 });
    assert.deepEqual(E.allocateEntry(e, { scope: "common", alloc: "equal" }, ["a", "b"]), { a: 0.5, b: 0.5 });
    assert.deepEqual(E.allocateEntry({ ...e, with: ["a", "b"] }, { scope: "shared" }, ["a", "b", "c"]), { a: 0.5, b: 0.5 });
  });
});
describe("billing cycle dates", () => {
  test("days inclusive, month math, clamping", () => {
    assert.equal(D.cycleDays("2026-10-01", "2026-11-30"), 61);
    assert.equal(D.cycleEnd("2026-10-05", 2), "2026-12-04");
    assert.equal(D.addMonths("2026-01-31", 1), "2026-02-28");
    assert.equal(D.addMonths("2024-01-31", 1), "2024-02-29");
    assert.equal(D.billingMonths("2026-10-01", "2026-11-30"), 2);
    assert.equal(D.billingMonths("2026-10-01", "2026-10-10"), 1);
    assert.deepEqual(D.monthsTouched("2026-11-20", "2027-01-05"), ["2026-11", "2026-12", "2027-01"]);
    assert.throws(() => D.cycleDays("2026-10-05", "2026-10-01")); assert.throws(() => D.dayNum("2026-02-30"));
  });
});
describe("absence and occupancy", () => {
  const ab = (id, from, to) => ({ id, from, to });
  test("nights away; clipped to the cycle; overlaps not double counted", () => {
    assert.equal(O.absentDays([ab("1", "2026-10-10", "2026-10-14")], "2026-10-01", "2026-11-30"), 4);
    assert.equal(O.absentDays([ab("1", "2026-09-20", "2026-10-05")], "2026-10-01", "2026-11-30"), 4);
    assert.equal(O.absentDays([ab("1", "2026-10-01", "2026-10-10"), ab("2", "2026-10-05", "2026-10-12")], "2026-10-01", "2026-11-30"), 11);
    assert.equal(O.absentDays([ab("1", "2026-09-01", "2027-02-01")], "2026-10-01", "2026-11-30"), 61);
  });
  test("overlap detection allows back-to-back, flags real overlap, ignores self", () => {
    const l = [ab("1", "2026-10-01", "2026-10-05")];
    assert.equal(O.findOverlap(l, ab("2", "2026-10-05", "2026-10-08")), null);
    assert.ok(O.findOverlap(l, ab("2", "2026-10-04", "2026-10-08")));
    assert.equal(O.findOverlap(l, ab("1", "2026-10-02", "2026-10-06")), null);
  });
  test("validation and occupancy percentage", () => {
    assert.throws(() => O.cleanAbsence({ id: "x", from: "2026-10-05", to: "2026-10-05" }));
    const o = O.occupancy(R.slice(0, 2), { a: [ab("1", "2026-10-01", "2026-10-07")] }, "2026-10-01", "2026-10-28");
    assert.equal(o.a.present, 22); near(o.a.pct, 22 / 28); assert.equal(o.b.present, 28);
  });
});
describe("baseline consumption", () => {
  const occ = (pa) => Object.fromEntries(R.map((r, i) => [r.id, { present: pa[i], cycleDays: 60 }]));
  test("personal fan scales with present days; fridge uses average daily kWh not watts x 24", () => {
    const fan = { id: "fan", name: "Fan", kind: "personal", watts: 60, count: 1, hoursPerDay: 8, dutyCycle: 1, avgDailyKwh: null, occupancyDependent: true };
    const r = B.baseline([fan, fridge], R, occ([60, 30, 60, 60]), 60);
    near(r.perRes.a, 28.8); near(r.perRes.b, 14.4); near(r.shared, 72);
  });
  test("washing machine: sessions follow present days", () => {
    const wm = { id: "w", name: "WM", kind: "per_use", kWhPerUse: 0.4, usesPerPersonPerWeek: 1, occupancyDependent: true };
    const r = B.baseline([wm], R, occ([70 - 10, 14, 0, 60]).constructor === Object ? occ([60, 14, 0, 60]) : null, 60);
    near(r.perRes.a, (60 / 7) * 0.4); near(r.perRes.b, 0.8); near(r.perRes.c, 0);
  });
  test("occupancy-dependent shared appliance shrinks with average occupancy", () => {
    const lights = { id: "l", name: "L", kind: "shared", watts: 10, count: 10, hoursPerDay: 5, dutyCycle: 1, avgDailyKwh: null, occupancyDependent: true };
    near(B.baseline([lights], R, occ([30, 30, 30, 30]), 60).shared, 0.5 * 0.5 * 60);
  });
  test("validation rejects bad input", () => { assert.throws(() => B.cleanBaselineAppliance({ id: "x", name: "", kind: "personal" })); assert.throws(() => B.cleanBaselineAppliance({ id: "x", name: "a", kind: "nope" })); });
});
describe("KSEB tariff", () => {
  const t = T.DEFAULT_TARIFF;
  test("matches KSEB ready reckoner: 200 units bimonthly single phase", () => {
    const b = T.tariffBill(t, { units: 200, months: 2, phase: "single" });
    near(b.energy, 760); near(b.fixed, 170); near(b.duty, 76); near(b.meterRent, 12);
  });
  test("telescopic up to 250/month, then non-telescopic on all units", () => {
    near(T.tariffBill(t, { units: 500, months: 2, phase: "single" }).energy, 2 * 1432.5);
    const b = T.tariffBill(t, { units: 502, months: 2, phase: "single" });
    near(b.energy, 502 * 6.75); near(b.fixed, 440); assert.equal(b.telescopic, false);
    near(T.tariffBill(t, { units: 1100, months: 2, phase: "three" }).energy, 1100 * 9.2);
  });
  test("one month, zero units, three phase, config validation", () => {
    near(T.tariffBill(t, { units: 60, months: 1, phase: "single" }).energy, 50 * 3.35 + 10 * 4.25);
    const z = T.tariffBill(t, { units: 0, months: 2, phase: "single" }); near(z.energy, 0); near(z.fixed, 100);
    near(T.tariffBill(t, { units: 100, months: 1, phase: "three" }).fixed, 175);
    assert.throws(() => T.cleanTariff({ ...T.clone(t), telescopic: [{ upTo: 100, rate: 1, fixed: { single: 1, three: 1 } }, { upTo: 50, rate: 1, fixed: { single: 1, three: 1 } }] }));
    assert.ok(T.cleanTariff(T.clone(t)));
  });
});
describe("rounding", () => {
  test("allocateExact always sums to the total; deterministic ties; negatives; zero weights", () => {
    for (const total of [1, 100, 10001, 333333, -777]) { const p = M.allocateExact(total, [1, 1, 1]); assert.equal(p.reduce((a, b) => a + b, 0), total); }
    assert.deepEqual(M.allocateExact(100, [1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(M.allocateExact(10, [0, 0]), [5, 5]);
    assert.deepEqual(M.allocateExact(100, [3, 1]), [75, 25]);
  });
});
describe("hybrid allocation", () => {
  test("weights follow occupancy and tracked share, sum to 1", () => {
    const w = A.hybridWeights([60, 30], [10, 30], 70, 30);
    near(w[0], 0.7 * (2 / 3) + 0.3 * 0.25); near(w[0] + w[1], 1);
  });
  test("no tracked usage -> occupancy only; nobody present -> equal; zero weights safe", () => {
    near(A.hybridWeights([60, 30], [0, 0], 70, 30)[0], 2 / 3);
    near(A.hybridWeights([0, 0], [0, 0], 70, 30)[0], 0.5);
    near(A.hybridWeights([60, 30], [5, 5], 0, 0)[0], 2 / 3);
  });
  test("layer methods: marginal >= shapley >= proportional for convex-ish tariff", () => {
    const C = (x) => T.tariffBill(T.DEFAULT_TARIFF, { units: x, months: 2, phase: "single" }).energy;
    const m = A.layerCost("marginal", C, 480, 100), s = A.layerCost("shapley", C, 480, 100), p = A.layerCost("proportional", C, 480, 100);
    assert.ok(m >= s && s >= p - 1e-9, `${m} ${s} ${p}`);
    near(A.layerCost("shapley", C, 480, 0), 0);
  });
});
describe("reconciliation and full bill", () => {
  test("units always reconcile to the meter; bill reconciles to the actual total", () => {
    const r = E.calcCycle(base({ cycle: { actualTotal: 3600.5, otherCharges: [{ label: "Fuel surcharge", kind: "paisePerUnit", value: 9, split: "units" }] }, entries: [{ rid: "a", aid: "ac", aname: "AC", watts: 1500, qty: 1, mins: 6000, date: "2026-10-10" }] }));
    near(r.people.reduce((s, p) => s + p.totalKwh, 0), 500); assert.equal(r.people.reduce((s, p) => s + p.totalP, 0), 360050);
    near(r.bill.other[0].amount, 45); assert.equal(r.bill.total, 3600.5);
  });
  test("estimates above the meter are scaled, not negative; warning shown", () => {
    const e = [{ rid: "a", aid: "ac", aname: "AC", watts: 1500, qty: 1, mins: 60 * 400, date: "2026-10-10" }];
    for (const s of ["scale_all", "scale_baseline"]) {
      const r = E.calcCycle(base({ cycle: { meterUnits: 300 }, entries: e, settings: { overScale: s } }));
      near(r.summary.unaccountedUnits, 0); near(r.people.reduce((x, p) => x + p.totalKwh, 0), 300); assert.ok(r.warnings.length); assert.ok(r.people.every((p) => p.total >= 0));
    }
  });
  test("zero usage and full-cycle absence", () => {
    const z = E.calcCycle(base({ baselineAppliances: [], cycle: { meterUnits: 100 } }));
    assert.equal(z.people.reduce((s, p) => s + p.totalP, 0), z.bill.totalP); assert.ok(z.people.every((p) => Math.abs(p.total - z.bill.total / 4) < 0.02));
    const ab = { b: [{ id: "1", from: "2026-09-01", to: "2027-01-01" }] };
    const r = E.calcCycle(base({ absences: ab })); assert.equal(r.people[1].present, 0); near(r.people[1].fixed, 0);
    assert.ok(r.people[1].total < r.people[0].total); assert.equal(r.people.reduce((s, p) => s + p.totalP, 0), r.bill.totalP);
    const all = E.calcCycle(base({ absences: Object.fromEntries(R.map((x) => [x.id, [{ id: "1", from: "2026-09-01", to: "2027-01-01" }]])) }));
    assert.equal(all.people.reduce((s, p) => s + p.totalP, 0), all.bill.totalP); assert.ok(all.warnings.some((w) => /absent/.test(w)));
  });
  test("an absent person pays less than a present one; heavy tracked user pays most", () => {
    const r = E.calcCycle(base({ absences: { b: [{ id: "1", from: "2026-10-01", to: "2026-11-01" }] }, entries: [{ rid: "c", aid: "ac", aname: "AC", watts: 1500, qty: 1, mins: 6000, date: "2026-10-10" }] }));
    const by = Object.fromEntries(r.people.map((p) => [p.id, p.total])); assert.ok(by.b < by.a && by.c > by.a);
  });
  test("historical wattage is kept: entry watts are used, not the appliance's current watts", () => {
    const e = [{ rid: "a", aid: "ac", aname: "AC", watts: 1000, qty: 1, mins: 60, date: "2026-10-10" }];
    const r = E.calcCycle(base({ entries: e, appliances: [{ id: "ac", watts: 9999, scope: "personal", tracked: true }] })); near(r.summary.trackedLogged, 1);
  });
  test("untracked appliances in the log are not double counted; entries outside cycle ignored", () => {
    const e = [{ rid: "a", aid: "fan", aname: "Fan", watts: 100, qty: 1, mins: 600, date: "2026-10-10" }, { rid: "a", aid: "ac", aname: "AC", watts: 1000, qty: 1, mins: 60, date: "2026-12-01" }];
    near(E.calcCycle(base({ entries: e, appliances: [{ id: "fan", tracked: false, scope: "personal" }, { id: "ac", tracked: true, scope: "personal" }] })).summary.trackedLogged, 0);
  });
});
