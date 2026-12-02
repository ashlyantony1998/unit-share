# Billing cycles, occupancy and the KSEB split

## 1. Architecture before the change (unchanged parts are reused)

One Node server (`server.js`, built-in SQLite, no dependencies) and one React file (`frontend/app.jsx`). Everything is stored in one table `kv(code, k, v)` as JSON documents per apartment: `meta` (residents, appliances, tariff rate), `logs:<month>:<resident>`, `bill:<month>`, `pay:<month>:<resident>`. Accounts live in `users` and `members`. Usage entries already store the wattage used at logging time.

## 2. What was added (nothing was removed)

| Area | Change |
|---|---|
| `lib/` (new, pure functions) | `dates`, `money`, `tariff` (KSEB), `occupancy`, `baseline`, `allocation`, `engine`, `defaults` |
| Database | No schema change. New JSON keys: `cycle:<id>`, `abs:<resident>`, `cpay:<cycle>:<resident>`. `meta` gains `v`, `settings`, `tariffConfig`, `baseline`, and `appliances[].tracked` |
| Migration | Lazy and idempotent. The first request to an existing apartment adds the new fields to `meta` (tracked flags by appliance name, default baseline, default settings, KSEB tariff) and saves it. Old monthly bills and payments are untouched and still work under "Simple monthly split" |
| Breaking changes | None. One behaviour change: the Log screen now offers only tracked appliances; untracked ones (fans, lights, fridge, TV…) are covered by the baseline. Old log entries for untracked appliances stay in History but are ignored by cycle calculations, so they are not counted twice |

### API (all under `/api/apartments/:code`)

- `GET/PUT /absences/:resident`: own absences, or any if admin. Overlaps refused.
- `GET/POST /cycles`, `GET/PUT/DELETE /cycles/:id`, `POST /cycles/:id/finalize`, `POST /cycles/:id/reopen`, `PUT /cycles/:id/pays/:resident`
- `PUT /meta` (admin) now also accepts `settings`, `tariffConfig`, `baseline`. Residents can still only add appliances.
- `GET /data` now also returns `absences`.

### UI

Bills tab: **Billing cycles** (list, create 1 month / 2 months / custom dates, detail with inputs, units, five charts, bill breakdown, per-person explanation, payments, finalize/reopen, CSV) and **Simple monthly split** (the old screen). Home: current-cycle card. Profile: absence calendar and list; admin: split settings, tariff editor, baseline editor; appliance editor has a Tracked / Untracked switch.

## 3. Calculation method

1. **Cycle.** Start and end date (inclusive). Billing months = rounded days ÷ 30 (editable), because KSEB bills per reading period.
2. **Occupancy.** An absence is `[left, back)`: the leaving day counts as away, the return day as present, so days away = back − left. Overlapping records are refused and never double counted. Present days = cycle days − away days.
3. **Tracked usage.** kWh = W × hours × quantity ÷ 1000, using the wattage stored on each entry. Shared or common appliances follow each appliance's allocation rule (logger, equal, custom %, or "shared with" people).
4. **Baseline (estimated).** *Personal* appliances (bedroom fan, lights) × each person's present days. *Shared* appliances (hall fans, lights, kitchen, fridge, router) × cycle days, scaled by average occupancy where the appliance depends on it. *Per use* (washing machine) = uses per person per week × present days ÷ 7 × kWh per use. Refrigerators use an average daily kWh, not watts × 24.
5. **Reconciliation.** Unaccounted = meter − tracked − baseline. If estimates exceed the meter they are scaled down (everything proportionally, or baseline only) and a warning shows. Total allocated units always equal the meter.
6. **Hybrid weights** for shared baseline and unaccounted units: `weight = occupancy% × (share of person-days present) + tracked% × (share of tracked kWh)`. **Defaults 70 / 30.** With no tracked usage anywhere it falls back to occupancy only; if nobody was present it is equal.
7. **Energy charge on slabs.** Total energy charge = KSEB slab calculation on the whole cycle's meter units. It is split into a *tracked layer* and a *rest layer*. Default **fair share (Shapley)**: tracked cost = ½[C(T) + C(M) − C(M−T)], where C is the cycle's energy charge. That is the average of "tracked first" and "tracked on top", so neither is arbitrarily blamed for pushing the flat into a higher slab. Alternatives: *tracked on top* (marginal) and *average rate*. The tracked layer is split by tracked units, the rest by each person's other units. Duty follows each person's energy charge.
8. **Fixed charge, meter rent:** by days present (or equal). **Other charges** (fuel surcharge, ToD, subsidy): amount or paise per unit, each split by units, days present or equally.
9. **Reconciling to the bill.** If you enter the bill total, any difference from the calculated total is shown as "Other / unexplained" and shared by units. Money is split in whole paise with the largest-remainder method, so shares always add up to the total exactly.
10. **Finalizing** stores a snapshot (dates, tariff, settings, appliance wattages, baseline assumptions, absences, usage logs in range, full result). A finalized cycle never changes; reopen it to edit.

## 4. Example: 4 residents, 2-month cycle

Asha and Bala present all cycle. Chitra away 20 Oct to 3 Nov (14 days), Dev away 10 to 18 Nov (8 days). Tracked: AC 40 h (Asha), 25 h (Bala), 5 h (Chitra); air fryer 10 h (Dev); kettle 6 h (Chitra). Meter 520 units, single phase, fuel surcharge 9 paise/unit, default baseline. Output of `node scripts/example.js`:

```
Cycle 1 Oct - 30 Nov 2026: 61 days, 2 billing months, single phase
Meter 520.00 = tracked 129.80 + baseline 285.27 + unaccounted 104.93
Monthly average 260.0 units -> up to 300 units/month (non-telescopic)
Energy 3510.00 | duty 351.00 | fixed 440.00 | meter rent 12.00 | Fuel surcharge (9 paise/unit) 46.80 | TOTAL 4359.80
Energy of tracked layer 1013.61, rest 2496.39

Name   | present | tracked | pers.base | shared.base | unacc. | total units | energy | duty | fixed | rent | other | TOTAL   | % bill
Asha   |      61 |   60.00 |     40.09 |       46.14 |  34.73 |      180.96 | 1242.40 | 124.24 | 120.90 | 3.30 | 16.29 |  1507.13 | 34.6%
Bala   |      61 |   37.50 |     40.09 |       38.89 |  29.28 |      145.75 |  985.41 | 98.54 | 120.90 | 3.30 | 13.12 |  1221.27 | 28.0%
Chitra |      47 |   18.30 |     30.89 |       26.55 |  19.99 |       95.73 |  638.25 | 63.83 |  93.15 | 2.54 |  8.61 |   806.38 | 18.5%
Dev    |      53 |   14.00 |     34.83 |       27.80 |  20.93 |       97.56 |  643.94 | 64.39 | 105.05 | 2.86 |  8.78 |   825.02 | 18.9%
Sum of shares: 4359.80 = bill 4359.80
```

Reading it: the average is 260 units a month, so the non-telescopic ₹6.75 band applies to all units (energy ₹3,510). Chitra and Dev pay less baseline and fixed charge for their days away; Asha, who used the AC most, pays most.

## 5. Assumptions and limits

- Baseline defaults (60 W fan 8 h a day, fridge 1.2 kWh a day, washing machine 0.4 kWh once a week per person and so on) are **assumptions**. Adjust them to your flat; they drive the estimate.
- Tracked kWh is calculated from rated watts and logged time, so it is an estimate, not a measurement. The meter is the only measured figure.
- ToD, fuel surcharge and subsidies are entered by hand (see KSEB-TARIFF-RESEARCH.md).
- Residents who join mid-cycle count as present for the whole cycle unless the admin records an absence. A removed resident's usage is no longer attributed to them, so it appears as unaccounted.
- Tracked appliance wattage in the history of a *draft* cycle comes from each log entry; the tracked/untracked flag is read from the current appliance list until the cycle is finalized.
