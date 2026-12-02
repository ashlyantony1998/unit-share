# KSEB domestic tariff: research notes

Researched 1–2 Dec 2026. The app's default tariff configuration is built from these sources. **Check them against your latest bill**: rates are editable in the app (Profile, Tariff).

## Sources

1. **KSERC, Schedule of Tariff and Terms and Conditions for Retail Supply** (tariff order of 05.12.2024). Section "Low Tension – I – Domestic", page 5. Periods: 05.12.2024 to 31.03.2025 and **01.04.2025 to 31.03.2027**. Read at https://dev.erckerala.org/api/storage/orders/vnp1XnN5z47r0dCh18rj3s2e1q2utii3T8AtwUMm.pdf
2. **KSEB Ltd circular KSEBL/TRAC/G/Tariff Revision/2025-26, dated 22.03.2025**, Annexure-A (billing procedure, Tables 1–5). I read a mirror of the PDF (https://ampstell.com/wp-content/uploads/2025/07/KSEB-Tariff-Revision-Circular-2025-2027.pdf), not the kseb.in original, and it is a scanned PDF with some OCR noise. Verify figures against the original.
3. **KSEB FAQ** (kseb.in): bill has a fixed charge and an energy charge; telescopic billing below 250 units a month; electricity duty 10% of energy charge; meter rent ₹6 (single phase) / ₹15 (three phase) a month.

## Rates in force 01.04.2025 to 31.03.2027 (no separate 2026-27 rates are given)

| Monthly units | Type | Energy ₹/unit | Fixed ₹/month (1-phase / 3-phase) |
|---|---|---|---|
| 0–50 | telescopic | 3.35 | 50 / 130 |
| 51–100 | telescopic | 4.25 | 85 / 175 |
| 101–150 | telescopic | 5.35 | 105 / 205 |
| 151–200 | telescopic | 7.20 | 140 / 215 |
| 201–250 | telescopic | 8.50 | 160 / 235 |
| 0–300 | non-telescopic | 6.75 | 220 / 240 |
| 0–350 | non-telescopic | 7.60 | 240 / 250 |
| 0–400 | non-telescopic | 7.95 | 260 / 260 |
| 0–500 | non-telescopic | 8.25 | 285 / 285 |
| above 500 | non-telescopic | 9.20 | 310 / 310 |

- **Telescopic** (up to 250 units a month): each slab of the month's units is charged at its own rate. **Non-telescopic** (above 250): *all* units are charged at the one rate of the band the month falls in. Fixed charge also depends on the slab or band.
- **Bimonthly bills:** the circular's ready-reckoner works on the monthly average. 200 units bimonthly gives A = 745 (old rates) and B = 760 (new rates), which equals 2 × the telescopic charge on 100 units. Fixed charge is 2 × the monthly slab's fixed charge (₹170 for 100 units/month, single phase). The app reproduces ₹760 / ₹170 exactly (unit test).
- **Electricity duty:** 10% of the energy charge (Kerala Electricity Duty Act, 1963), no deduction for subsidy.
- **Meter rent:** ₹6 / ₹15 a month for single / three phase static meters.
- Rates do not depend on connected load for ordinary domestic consumers. They depend on phase and the monthly consumption slab.
- BPL (≤1000 W, ≤40 units, ₹1.50/unit) and the ≤500 W / ≤30 unit exemption do not apply to a shared flat. They are not modelled.

## Time-of-day (ToD)

Applies to domestic consumers with monthly consumption above 250 units, once a ToD meter is installed: normal hours (6:00–18:00) at 90% of the ruling rate, peak (18:00–22:00) at 125%, off-peak (22:00–06:00) at 100%. The app has **no time-of-day usage data**, so ToD is **not calculated**. If your bill has a ToD adjustment, enter it as an "other charge".

## Not computed, enter from the bill

- **Fuel surcharge:** set by KSERC from time to time (paise per unit) and not in the schedule. Enter it as "paise per unit".
- **Subsidies:** the circular lists a ₹40 (two-month) single-phase fixed-charge subsidy and an energy subsidy "C" whose formula the text does not give. Enter any subsidy as a negative other charge.
- Anything else on the bill. The gap between the app's calculation and your actual total is shown as "Other / unexplained" and shared by units, so the split always equals the real bill.

## Discrepancies and uncertainty

- The schedule's clause 10 describes ToD for **three-phase** domestic consumers above 250 units; the circular says domestic consumers above 250 units. Table-5 of the circular lists peak and off-peak both as 6–10 pm, which is inconsistent.
- Transitional rules (apportioning consumption between old and new rates for bills before 30.05.2025) are not implemented. Bills after that date use the revised rates normally.
- I could not confirm whether KSERC changed rates after the schedule above. Treat the defaults as the published schedule, not a guarantee.
