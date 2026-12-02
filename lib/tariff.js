"use strict";
/*
 * KSEB-aware domestic tariff calculator. All rates live in a configuration object so they can be
 * edited when KSERC revises them. The shipped default is KSEB LT-I Domestic for 01.04.2025 - 31.03.2027
 * (KSERC schedule of tariff, order dated 05.12.2024; KSEB circular dated 22.03.2025).
 *
 * How a bimonthly (or n-month) bill is worked out, matching KSEB's ready reckoner:
 *   1. monthly units u = units billed / months
 *   2. if u <= 250: telescopic (each slab of the monthly units charged at its own rate)
 *      else: non-telescopic (ALL monthly units charged at the one rate of the band u falls in)
 *   3. energy charge = months x charge(u); fixed charge = months x fixed charge of the slab/band u falls in
 *   4. electricity duty = duty% of the energy charge; meter rent = months x rent
 */

const DEFAULT_TARIFF = {
  id: "kseb-lt1-domestic-2025-27",
  name: "KSEB LT-I Domestic",
  effectiveFrom: "2025-04-01",
  effectiveTo: "2027-03-31",
  telescopicMaxMonthlyUnits: 250,
  telescopic: [
    { upTo: 50, rate: 3.35, fixed: { single: 50, three: 130 } },
    { upTo: 100, rate: 4.25, fixed: { single: 85, three: 175 } },
    { upTo: 150, rate: 5.35, fixed: { single: 105, three: 205 } },
    { upTo: 200, rate: 7.2, fixed: { single: 140, three: 215 } },
    { upTo: 250, rate: 8.5, fixed: { single: 160, three: 235 } },
  ],
  nonTelescopic: [
    { upTo: 300, rate: 6.75, fixed: { single: 220, three: 240 } },
    { upTo: 350, rate: 7.6, fixed: { single: 240, three: 250 } },
    { upTo: 400, rate: 7.95, fixed: { single: 260, three: 260 } },
    { upTo: 500, rate: 8.25, fixed: { single: 285, three: 285 } },
    { upTo: null, rate: 9.2, fixed: { single: 310, three: 310 } },
  ],
  dutyPercent: 10,
  meterRent: { single: 6, three: 15 },
  notes: "Time-of-day rates, fuel surcharge and any subsidy are not computed. Enter them from the bill as other charges.",
};

const PHASES = ["single", "three"];

function clone(x) { return JSON.parse(JSON.stringify(x)); }
const num = (v, name, lo = 0, hi = 1e7) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name} must be a number between ${lo} and ${hi}`);
  return n;
};

/** Validate and normalise a tariff configuration. Throws an Error with a plain message when it is not usable. */
function cleanTariff(t) {
  if (!t || typeof t !== "object") throw new Error("Tariff is not valid");
  const maxU = num(t.telescopicMaxMonthlyUnits, "Telescopic limit", 1, 100000);
  const slab = (s, name, last) => {
    if (!s || typeof s !== "object") throw new Error(`${name} is not valid`);
    const upTo = s.upTo === null || s.upTo === undefined || s.upTo === "" ? null : num(s.upTo, `${name} upper limit`, 1, 100000);
    if (last ? upTo !== null : upTo === null) throw new Error(last ? `${name}: the last band must have no upper limit` : `${name} needs an upper limit`);
    return { upTo, rate: num(s.rate, `${name} rate`, 0, 1000), fixed: { single: num(s.fixed?.single, `${name} fixed charge (single phase)`, 0, 1e6), three: num(s.fixed?.three, `${name} fixed charge (three phase)`, 0, 1e6) } };
  };
  if (!Array.isArray(t.telescopic) || t.telescopic.length < 1 || t.telescopic.length > 20) throw new Error("Add at least one telescopic slab");
  if (!Array.isArray(t.nonTelescopic) || t.nonTelescopic.length < 1 || t.nonTelescopic.length > 20) throw new Error("Add at least one non-telescopic band");
  const telescopic = t.telescopic.map((s, i) => slab(s, `Slab ${i + 1}`, false));
  const nonTelescopic = t.nonTelescopic.map((s, i) => slab(s, `Band ${i + 1}`, i === t.nonTelescopic.length - 1));
  for (const [list, label] of [[telescopic, "Slab"], [nonTelescopic.slice(0, -1), "Band"]]) {
    for (let i = 1; i < list.length; i++) if (list[i].upTo <= list[i - 1].upTo) throw new Error(`${label} limits must increase`);
  }
  if (telescopic[telescopic.length - 1].upTo !== maxU) throw new Error("The last telescopic slab must end at the telescopic limit");
  if (nonTelescopic.length > 1 && nonTelescopic[0].upTo <= maxU) throw new Error("Non-telescopic bands must start above the telescopic limit");
  return {
    id: String(t.id || "custom").slice(0, 60), name: String(t.name || "Custom tariff").slice(0, 80),
    effectiveFrom: String(t.effectiveFrom || "").slice(0, 10), effectiveTo: String(t.effectiveTo || "").slice(0, 10),
    telescopicMaxMonthlyUnits: maxU, telescopic, nonTelescopic,
    dutyPercent: num(t.dutyPercent, "Electricity duty %", 0, 100),
    meterRent: { single: num(t.meterRent?.single, "Meter rent (single phase)", 0, 10000), three: num(t.meterRent?.three, "Meter rent (three phase)", 0, 10000) },
    notes: String(t.notes || "").slice(0, 500),
  };
}

/** The slab (telescopic) or band (non-telescopic) a monthly unit figure falls in. */
function slabFor(t, monthlyUnits) {
  const u = Math.max(0, monthlyUnits);
  if (u <= t.telescopicMaxMonthlyUnits) {
    const s = t.telescopic.find((x) => u <= x.upTo) || t.telescopic[t.telescopic.length - 1];
    return { ...s, telescopic: true };
  }
  const b = t.nonTelescopic.find((x) => x.upTo === null || u <= x.upTo) || t.nonTelescopic[t.nonTelescopic.length - 1];
  return { ...b, telescopic: false };
}

/** Energy charge for ONE month's units, plus the layers it is made of. */
function monthlyEnergy(t, u) {
  if (!(u > 0)) return { charge: 0, layers: [] };
  if (u <= t.telescopicMaxMonthlyUnits) {
    let prev = 0, charge = 0; const layers = [];
    for (const s of t.telescopic) {
      if (u <= prev) break;
      const hi = Math.min(u, s.upTo);
      const units = hi - prev;
      layers.push({ from: prev, to: hi, units, rate: s.rate, amount: units * s.rate });
      charge += units * s.rate; prev = s.upTo;
    }
    return { charge, layers };
  }
  const b = slabFor(t, u);
  return { charge: u * b.rate, layers: [{ from: 0, to: u, units: u, rate: b.rate, amount: u * b.rate }] };
}

/**
 * Full tariff bill for `units` over `months` billing months.
 * Returns rupees (unrounded energy; round with toPaise at the point of use).
 */
function tariffBill(t, { units, months, phase }) {
  if (!PHASES.includes(phase)) throw new Error("Phase must be single or three");
  if (!(months >= 1)) throw new Error("Billing months must be at least 1");
  const u = Math.max(0, units) / months;
  const e = monthlyEnergy(t, u);
  const s = slabFor(t, u);
  const energy = months * e.charge;
  return {
    units: Math.max(0, units), months, monthlyUnits: u, telescopic: s.telescopic,
    slabLabel: s.telescopic ? `up to ${s.upTo} units/month (telescopic)` : s.upTo === null ? `above ${t.nonTelescopic[t.nonTelescopic.length - 2]?.upTo ?? t.telescopicMaxMonthlyUnits} units/month (non-telescopic)` : `up to ${s.upTo} units/month (non-telescopic)`,
    layers: e.layers.map((l) => ({ ...l, from: l.from * months, to: l.to * months, units: l.units * months, amount: l.amount * months })),
    energy, fixed: months * s.fixed[phase], duty: (energy * t.dutyPercent) / 100, meterRent: months * t.meterRent[phase], rate: s.rate,
  };
}

module.exports = { DEFAULT_TARIFF, PHASES, cleanTariff, slabFor, monthlyEnergy, tariffBill, clone };
