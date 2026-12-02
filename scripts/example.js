// Prints a sample calculation: 4 residents, 2-month cycle (1 Oct - 30 Nov 2026). Run: node scripts/example.js
const { calcCycle } = require("../lib/engine"), { DEFAULT_TARIFF } = require("../lib/tariff"), { DEFAULT_BASELINE } = require("../lib/defaults");
const R = ["Asha", "Bala", "Chitra", "Dev"].map((name, i) => ({ id: name[0].toLowerCase(), name, color: "#000" }));
const e = (rid, aname, watts, hours, date) => ({ id: rid + aname + date, rid, aid: aname, aname, watts, qty: 1, mins: hours * 60, date });
const entries = [e("a", "AC", 1500, 40, "2026-10-10"), e("b", "AC", 1500, 25, "2026-10-12"), e("c", "AC", 1500, 5, "2026-11-10"), e("d", "Air fryer", 1400, 10, "2026-10-20"), e("c", "Kettle", 1800, 6, "2026-10-22")];
const absences = { c: [{ id: "1", from: "2026-10-20", to: "2026-11-03" }], d: [{ id: "2", from: "2026-11-10", to: "2026-11-18" }] };
const r = calcCycle({ cycle: { start: "2026-10-01", end: "2026-11-30", months: 2, meterUnits: 520, phase: "single", actualTotal: null, otherCharges: [{ label: "Fuel surcharge (9 paise/unit)", kind: "paisePerUnit", value: 9, split: "units" }] }, residents: R, appliances: [], baselineAppliances: DEFAULT_BASELINE, entries, absences, settings: {}, tariff: DEFAULT_TARIFF });
const f = (n, d = 2) => Number(n).toFixed(d), S = r.summary, B = r.bill;
console.log(`Cycle 1 Oct - 30 Nov 2026: ${S.days} days, ${S.months} billing months, single phase`);
console.log(`Meter ${f(S.meterUnits)} = tracked ${f(S.trackedUnits)} + baseline ${f(S.baselineUnits)} + unaccounted ${f(S.unaccountedUnits)}`);
console.log(`Monthly average ${f(B.monthlyUnits, 1)} units -> ${B.slab}`);
console.log(`Energy ${f(B.energy)} | duty ${f(B.duty)} | fixed ${f(B.fixed)} | meter rent ${f(B.meterRent)} | ${B.other.map((o) => o.label + " " + f(o.amount)).join(", ")} | TOTAL ${f(B.total)}`);
console.log(`Energy of tracked layer ${f(B.trackedLayerEnergy)}, rest ${f(B.restLayerEnergy)}\n`);
console.log("Name   | present | tracked | pers.base | shared.base | unacc. | total units | energy | duty | fixed | rent | other | TOTAL   | % bill");
for (const p of r.people) console.log([p.name.padEnd(6), String(p.present).padStart(7), f(p.trackedKwh).padStart(7), f(p.personalBaselineKwh).padStart(9), f(p.sharedBaselineKwh).padStart(11), f(p.unaccountedKwh).padStart(6), f(p.totalKwh).padStart(11), f(p.energy).padStart(7), f(p.duty).padStart(5), f(p.fixed).padStart(6), f(p.meterRent).padStart(4), f(p.other.reduce((s, o) => s + o.amount, 0)).padStart(5), f(p.total).padStart(8), f(p.pctOfBill, 1) + "%"].join(" | "));
console.log("Sum of shares:", f(r.people.reduce((s, p) => s + p.total, 0)), "= bill", f(B.total));
