"use strict";
/* Default tracked-appliance names and baseline (untracked) appliance assumptions for a 3-bedroom flat with 4 residents. Edit in the app. */
const TRACKED_NAMES = new Set(["Air Conditioner", "Mixer Grinder", "Electric Kettle", "Air Fryer", "Vacuum Cleaner", "Induction Cooker", "Microwave", "Geyser", "Iron", "Rice Cooker", "Hair Dryer", "Desktop Computer"]);
const bl = (id, name, kind, o) => ({ id, name, kind, enabled: true, watts: 0, count: 1, hoursPerDay: 0, dutyCycle: 1, avgDailyKwh: null, kWhPerUse: 0, usesPerPersonPerWeek: 0, occupancyDependent: true, ...o });
const DEFAULT_BASELINE = [
  bl("bl-bedfan", "Bedroom fan", "personal", { watts: 60, hoursPerDay: 8 }),
  bl("bl-bedlight", "Bedroom lights", "personal", { watts: 12, count: 2, hoursPerDay: 5 }),
  bl("bl-laptop", "Laptop and phone charging", "personal", { enabled: false, watts: 65, hoursPerDay: 6, dutyCycle: 0.6 }),
  bl("bl-hallfan", "Common-area fans", "shared", { watts: 60, count: 2, hoursPerDay: 4 }),
  bl("bl-halllight", "Common-area lights", "shared", { watts: 12, count: 4, hoursPerDay: 5 }),
  bl("bl-kitchen", "Kitchen light and fan", "shared", { watts: 52, hoursPerDay: 3 }),
  bl("bl-fridge", "Refrigerator", "shared", { avgDailyKwh: 1.2, occupancyDependent: false }),
  bl("bl-router", "Wi-Fi router", "shared", { watts: 12, hoursPerDay: 24, occupancyDependent: false }),
  bl("bl-wash", "Washing machine", "per_use", { kWhPerUse: 0.4, usesPerPersonPerWeek: 1 }),
];

module.exports = { TRACKED_NAMES, DEFAULT_BASELINE };
