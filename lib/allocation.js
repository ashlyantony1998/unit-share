"use strict";
const { allocateExact } = require("./money");
const sum = (a) => a.reduce((x, y) => x + y, 0);
const share = (a) => { const s = sum(a); return s > 0 ? a.map((x) => x / s) : a.map(() => 1 / a.length); };

/** Weight_i = occW x occupancy share + trkW x tracked share (weights normalised to 100%).
 *  No tracked usage anywhere -> occupancy only. Nobody present -> equal. */
function hybridWeights(present, tracked, occW, trkW) {
  const occ = share(present);
  if (sum(tracked) <= 0) return occ;
  const tot = occW + trkW; if (tot <= 0) return occ;
  const trk = share(tracked);
  return occ.map((o, i) => (occW * o + trkW * trk[i]) / tot);
}

/** Meter vs estimates. strategy when estimates exceed the meter: scale_all | scale_baseline. */
function reconcileUnits(meter, tracked, baseline, strategy) {
  const warnings = []; const est = tracked + baseline;
  if (meter === null || meter === undefined) return { meter: est, tF: 1, bF: 1, unaccounted: 0, warnings: ["No meter reading entered: assuming logged and estimated units are the whole consumption."] };
  if (est <= meter) return { meter, tF: 1, bF: 1, unaccounted: meter - est, warnings };
  let tF, bF;
  if (strategy === "scale_baseline" && tracked <= meter) { tF = 1; bF = baseline > 0 ? (meter - tracked) / baseline : 1; }
  else { tF = bF = meter / est; }
  warnings.push(`Logged and estimated units (${est.toFixed(2)}) are higher than the meter (${meter.toFixed(2)}). They were scaled down so the total matches the meter.`);
  return { meter, tF, bF, unaccounted: 0, warnings };
}

/** Cost of the tracked layer out of total energy cost C(M). C(x) = energy charge for x units. */
function layerCost(method, C, M, T) {
  if (T <= 0) return 0;
  if (method === "marginal") return C(M) - C(M - T);
  if (method === "proportional") return M > 0 ? (C(M) * T) / M : 0;
  return 0.5 * (C(T) + C(M) - C(M - T)); // shapley (default): order-independent
}

module.exports = { hybridWeights, reconcileUnits, layerCost, allocateExact, share, sum };
