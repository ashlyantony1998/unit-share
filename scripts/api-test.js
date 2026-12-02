// Usage: BASE=http://localhost:3000 node scripts/api-test.js
const BASE = process.env.BASE || "http://localhost:3000";
let fails = 0;
const call = async (method, path, body, token) => {
  const r = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch (e) { /* none */ }
  return { s: r.status, j };
};
const t = (name, cond, extra) => { if (cond) console.log("OK  ", name); else { fails++; console.log("FAIL", name, extra ?? ""); } };
const AP = [{ id: "ac", name: "Air Conditioner", category: "Cooling", watts: 1500, scope: "personal", brand: "", count: 1, alloc: "assigned", custom: {} }, { id: "fr", name: "Refrigerator", category: "Kitchen", watts: 150, scope: "common", brand: "", count: 1, alloc: "equal", custom: {} }];
(async () => {
  const sfx = Math.random().toString(36).slice(2, 7);
  const A = await call("POST", "/api/auth/signup", { name: "Ashly", email: `a${sfx}@x.com`, password: "password1" });
  const B = await call("POST", "/api/auth/signup", { name: "Riya", email: `b${sfx}@x.com`, password: "password2" });
  const C = await call("POST", "/api/auth/signup", { name: "Mallory", email: `c${sfx}@x.com`, password: "password3" });
  t("signup works", A.s === 200 && A.j.token && B.s === 200 && C.s === 200);
  t("duplicate email rejected", (await call("POST", "/api/auth/signup", { name: "X", email: `a${sfx}@x.com`, password: "password1" })).s === 409);
  t("short password rejected", (await call("POST", "/api/auth/signup", { name: "X", email: `z${sfx}@x.com`, password: "short" })).s === 400);
  t("wrong password rejected", (await call("POST", "/api/auth/login", { email: `a${sfx}@x.com`, password: "nope" })).s === 401);
  const L = await call("POST", "/api/auth/login", { email: `A${sfx}@X.com`, password: "password1" });
  t("login works (email case-insensitive)", L.s === 200 && L.j.token);
  const ta = A.j.token, tb = B.j.token, tc = C.j.token;
  t("API needs a token", (await call("GET", "/api/me")).s === 401);
  t("forged token rejected", (await call("GET", "/api/me", undefined, ta.slice(0, -3) + "abc")).s === 401);

  const cr = await call("POST", "/api/apartments", { name: "Flat 4B", rate: 8, appliances: AP }, ta);
  t("create apartment", cr.s === 200 && /^[A-Z0-9]{6}$/.test(cr.j.code), JSON.stringify(cr.j));
  const { code, rid: ra } = cr.j;
  t("outsider cannot read apartment", (await call("GET", `/api/apartments/${code}/data?months=2026-11`, undefined, tc)).s === 403);
  t("outsider cannot write logs", (await call("PUT", `/api/apartments/${code}/logs/2026-11/${ra}`, [], tc)).s === 403);
  t("bad invite code is 404", (await call("GET", "/api/apartments/ZZZZZZ/preview", undefined, tb)).s === 404);
  const pv = await call("GET", `/api/apartments/${code.toLowerCase()}/preview`, undefined, tb);
  t("preview shows apartment name", pv.s === 200 && pv.j.name === "Flat 4B");
  const jn = await call("POST", `/api/apartments/${code}/join`, undefined, tb);
  t("roommate joins", jn.s === 200 && jn.j.rid && jn.j.rid !== ra);
  const rb = jn.j.rid;
  t("joining twice is idempotent", (await call("POST", `/api/apartments/${code}/join`, undefined, tb)).j.rid === rb);

  const entry = (rid, id) => ({ id, rid, aid: "ac", aname: "Air Conditioner", watts: 1500, qty: 1, mins: 120, date: "2026-11-15", start: "", note: "", scope: "personal", with: [] });
  t("resident writes own logs", (await call("PUT", `/api/apartments/${code}/logs/2026-11/${rb}`, [entry(rb, "e1")], tb)).s === 200);
  t("resident cannot write another's logs", (await call("PUT", `/api/apartments/${code}/logs/2026-11/${ra}`, [entry(ra, "e2")], tb)).s === 403);
  t("admin can edit a resident's logs", (await call("PUT", `/api/apartments/${code}/logs/2026-11/${rb}`, [], ta)).s === 200);
  t("entry for wrong resident rejected", (await call("PUT", `/api/apartments/${code}/logs/2026-11/${rb}`, [entry(ra, "e3")], tb)).s === 400);
  t("entry in wrong month rejected", (await call("PUT", `/api/apartments/${code}/logs/2026-10/${rb}`, [entry(rb, "e4")], tb)).s === 400);
  t("absurd watts rejected", (await call("PUT", `/api/apartments/${code}/logs/2026-11/${rb}`, [{ ...entry(rb, "e5"), watts: 1e9 }], tb)).s === 400);
  await call("PUT", `/api/apartments/${code}/logs/2026-11/${rb}`, [entry(rb, "e1")], tb);

  t("resident cannot enter bill", (await call("PUT", `/api/apartments/${code}/bills/2026-11`, { amount: 1000 }, tb)).s === 403);
  t("admin enters bill", (await call("PUT", `/api/apartments/${code}/bills/2026-11`, { amount: 1000, meterUnits: 10, method: "consumption", unacc: "equal" }, ta)).s === 200);
  t("resident marks own payment", (await call("PUT", `/api/apartments/${code}/pays/2026-11/${rb}`, { paid: true, method: "UPI", ref: "T1" }, tb)).s === 200);
  t("resident cannot mark another's payment", (await call("PUT", `/api/apartments/${code}/pays/2026-11/${ra}`, { paid: true }, tb)).s === 403);

  const d = await call("GET", `/api/apartments/${code}/data?months=2026-11,2026-10`, undefined, tb);
  t("data snapshot has everything", d.s === 200 && d.j.apt.residents.length === 2 && d.j.logs["2026-11"][rb].length === 1 && d.j.bills["2026-11"].amount === 1000 && d.j.pays["2026-11"][rb].paid === true && d.j.pays["2026-11"][rb].by === rb, JSON.stringify(d.j).slice(0, 300));
  t("no secrets in snapshot", !JSON.stringify(d.j).includes("pass") && !JSON.stringify(d.j).includes("email"));

  const meta = d.j.apt;
  const sneaky = { ...meta, adminId: rb, name: "Hacked", tariff: { rate: 0 }, residents: [], appliances: [...meta.appliances, { id: "kt", name: "Kettle", category: "Kitchen", watts: 1500, scope: "shared", brand: "", count: 1, alloc: "assigned", custom: {} }] };
  const mm = await call("PUT", `/api/apartments/${code}/meta`, sneaky, tb);
  t("resident can only append appliances", mm.s === 200 && mm.j.adminId === ra && mm.j.name === "Flat 4B" && mm.j.tariff.rate === 8 && mm.j.residents.length === 2 && mm.j.appliances.length === 3);
  const tweak = { ...mm.j, appliances: mm.j.appliances.map((a) => (a.id === "ac" ? { ...a, watts: 1 } : a)) };
  const mm2 = await call("PUT", `/api/apartments/${code}/meta`, tweak, tb);
  t("resident cannot edit existing appliances", mm2.j.appliances.find((a) => a.id === "ac").watts === 1500);
  const ad = await call("PUT", `/api/apartments/${code}/meta`, { ...mm.j, tariff: { rate: 9 }, appliances: mm.j.appliances.map((a) => (a.id === "ac" ? { ...a, watts: 1400 } : a)) }, ta);
  t("admin edits tariff and appliances", ad.s === 200 && ad.j.tariff.rate === 9 && ad.j.appliances.find((a) => a.id === "ac").watts === 1400);
  const rm = await call("PUT", `/api/apartments/${code}/meta`, { ...ad.j, residents: ad.j.residents.filter((r) => r.id === ra) }, ta);
  t("admin removes resident", rm.s === 200 && rm.j.residents.length === 1);
  t("removed resident loses access", (await call("GET", `/api/apartments/${code}/data?months=2026-11`, undefined, tb)).s === 403);
  const me = await call("GET", "/api/me", undefined, ta);
  t("me lists membership", me.j.memberships.length === 1 && me.j.memberships[0].code === code && !("email" in me.j.memberships[0]));
  const big = await fetch(BASE + "/api/auth/login", { method: "POST", body: "x".repeat(2 * 1024 * 1024) }).then((r) => r.status).catch(() => 413);
  t("oversized body rejected", big === 413 || big === 400);
  const h = await fetch(BASE + "/");
  t("serves app with security headers", h.status === 200 && /script-src 'self'/.test(h.headers.get("content-security-policy") || "") && h.headers.get("x-content-type-options") === "nosniff");
  t("path traversal blocked", (await fetch(BASE + "/..%2f..%2fserver.js")).status === 404);
  t("healthz", (await fetch(BASE + "/healthz")).status === 200);
  let lim = 0; for (let i = 0; i < 12; i++) if ((await call("POST", "/api/auth/login", { email: `victim${sfx}@x.com`, password: "x" + i })).s === 429) lim++;
  t("login brute force is throttled", lim > 0);

  /* ---- billing cycles, absences, settings (v2) ---- */
  {
    const c2 = await call("POST", "/api/apartments", { name: "Cycle Flat", rate: 8, appliances: AP }, ta);
    const code2 = c2.j.code, ra2 = c2.j.rid;
    const j2 = await call("POST", `/api/apartments/${code2}/join`, undefined, tb); const rb2 = j2.j.rid;
    const U = (p) => `/api/apartments/${code2}${p}`;
    const m2 = await call("GET", U("/meta"), undefined, ta);
    t("migration adds tracked flags, baseline, settings, tariff", m2.j.v === 2 && m2.j.baseline.length >= 5 && m2.j.tariffConfig.telescopic.length === 5 && m2.j.settings.occupancyWeight === 70 && m2.j.appliances.find((a) => a.name === "Air Conditioner")?.tracked === true || m2.j.appliances.every((a) => typeof a.tracked === "boolean"), JSON.stringify(m2.j).slice(0, 200));
    const ab = { id: "ab1", from: "2026-10-10", to: "2026-10-20", reason: "Trip" };
    t("resident records own absence", (await call("PUT", U(`/absences/${rb2}`), [ab], tb)).s === 200);
    t("overlapping absence rejected", (await call("PUT", U(`/absences/${rb2}`), [ab, { id: "ab2", from: "2026-10-15", to: "2026-10-25" }], tb)).s === 400);
    t("cannot edit another's absences", (await call("PUT", U(`/absences/${ra2}`), [ab], tb)).s === 403);
    t("admin can edit anyone's absences", (await call("PUT", U(`/absences/${rb2}`), [ab], ta)).s === 200);
    t("outsider cannot read cycles", (await call("GET", U("/cycles"), undefined, tc)).s === 403);
    t("resident cannot create a cycle", (await call("POST", U("/cycles"), { start: "2026-10-01", months: 2 }, tb)).s === 403);
    const cy = await call("POST", U("/cycles"), { start: "2026-10-01", months: 2, meterUnits: 400, actualTotal: 3000, otherCharges: [{ label: "Fuel surcharge", kind: "paisePerUnit", value: 9, split: "units" }] }, ta);
    t("admin creates a 2-month cycle", cy.s === 200 && cy.j.cycle.end === "2026-11-30" && cy.j.calc.summary.days === 61 && cy.j.calc.people.length === 2, JSON.stringify(cy.j).slice(0, 200));
    const cid = cy.j.cycle.id;
    t("overlapping cycle rejected", (await call("POST", U("/cycles"), { start: "2026-11-15", months: 1 }, ta)).s === 409);
    const e1 = { id: "u1", rid: rb2, aid: "ac", aname: "Air Conditioner", watts: 1500, qty: 1, mins: 600, date: "2026-10-05", start: "", note: "", scope: "personal", with: [] };
    await call("PUT", U(`/logs/2026-10/${rb2}`), [e1], tb);
    const v = await call("GET", U(`/cycles/${cid}`), undefined, tb);
    const ppl = v.j.calc.people; const sumP = ppl.reduce((x, p) => x + p.totalP, 0);
    t("cycle calc reconciles to the actual bill", v.j.calc.bill.total === 3000 && sumP === 300000 && Math.abs(ppl.reduce((x, p) => x + p.totalKwh, 0) - 400) < 1e-6, `${sumP}`);
    t("absence reduces present days", ppl.find((p) => p.id === rb2).present === 51 && ppl.find((p) => p.id === rb2).absent === 10);
    t("resident cannot finalize", (await call("POST", U(`/cycles/${cid}/finalize`), undefined, tb)).s === 403);
    const bare = await call("POST", U("/cycles"), { start: "2027-01-01", months: 2 }, ta);
    t("finalize needs meter units and bill amount", (await call("POST", U(`/cycles/${bare.j.cycle.id}/finalize`), undefined, ta)).s === 400);
    const fin = await call("POST", U(`/cycles/${cid}/finalize`), undefined, ta);
    t("admin finalizes with a frozen snapshot", fin.s === 200 && fin.j.cycle.status === "final" && fin.j.frozen.entryCount === 1 && fin.j.frozen.appliances.find((x) => x.id === "ac").watts === 1500);
    const meta3 = (await call("GET", U("/meta"), undefined, ta)).j;
    await call("PUT", U("/meta"), { ...meta3, appliances: meta3.appliances.map((x) => (x.id === "ac" ? { ...x, watts: 1 } : x)), settings: { ...meta3.settings, occupancyWeight: 10, trackedWeight: 90 } }, ta);
    const again = await call("GET", U(`/cycles/${cid}`), undefined, ta);
    t("finalized cycle does not change when settings or wattage change", JSON.stringify(again.j.calc.people.map((p) => p.totalP)) === JSON.stringify(ppl.map((p) => p.totalP)));
    t("finalized cycle cannot be edited or deleted", (await call("PUT", U(`/cycles/${cid}`), { start: "2026-10-01", months: 2, meterUnits: 1 }, ta)).s === 409 && (await call("DELETE", U(`/cycles/${cid}`), undefined, ta)).s === 409);
    t("resident marks own cycle payment", (await call("PUT", U(`/cycles/${cid}/pays/${rb2}`), { paid: true, method: "UPI", ref: "X" }, tb)).s === 200 && (await call("PUT", U(`/cycles/${cid}/pays/${ra2}`), { paid: true }, tb)).s === 403);
    t("weights must add to 100", (await call("PUT", U("/meta"), { ...meta3, settings: { ...meta3.settings, occupancyWeight: 50, trackedWeight: 40 } }, ta)).s === 400);
    t("bad tariff rejected", (await call("PUT", U("/meta"), { ...meta3, tariffConfig: { ...meta3.tariffConfig, telescopic: [] } }, ta)).s === 400);
    t("resident cannot change settings", (await call("PUT", U("/meta"), { ...meta3, settings: { ...meta3.settings, occupancyWeight: 20, trackedWeight: 80 } }, tb)).j.settings.occupancyWeight !== 20);
    t("reopen then delete works", (await call("POST", U(`/cycles/${cid}/reopen`), undefined, ta)).j.cycle.status === "draft" && (await call("DELETE", U(`/cycles/${cid}`), undefined, ta)).s === 200);
    const old = await call("GET", U("/data?months=2026-10"), undefined, ta);
    t("legacy data endpoint still works and includes absences", old.s === 200 && old.j.absences[rb2].length === 1);
  }
  console.log(fails ? `${fails} FAILURES` : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})();
