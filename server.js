"use strict";
/* UnitShare server: static files + JSON API on Node's built-in SQLite. No npm dependencies. */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const D = require("./lib/dates");
const TARIFF = require("./lib/tariff");
const OCC = require("./lib/occupancy");
const BASE = require("./lib/baseline");
const ENGINE = require("./lib/engine");

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const PUBLIC_DIR = path.join(__dirname, "public");
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const TOKEN_DAYS = 30;
const MAX_BODY = 1024 * 1024;
const MAX_RESIDENTS = 30;
const MAX_APARTMENTS_PER_USER = 5;
const COLORS = ["#E8A317", "#0E7C7B", "#D6453D", "#5B6CFF", "#8E5BD6", "#2E9E5B", "#C2528B", "#4B7F9E"];

fs.mkdirSync(DATA_DIR, { recursive: true });

let SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  const f = path.join(DATA_DIR, ".secret");
  try { SECRET = fs.readFileSync(f, "utf8").trim(); } catch (e) {
    SECRET = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(f, SECRET, { mode: 0o600 });
  }
}

const db = new DatabaseSync(path.join(DATA_DIR, "unitshare.db"));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members(code TEXT NOT NULL, user_id TEXT NOT NULL, rid TEXT NOT NULL, PRIMARY KEY(code,user_id), UNIQUE(code,rid));
CREATE TABLE IF NOT EXISTS kv(code TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(code,k));
`);
const q = {
  userByEmail: db.prepare("SELECT * FROM users WHERE email=?"),
  userById: db.prepare("SELECT id,email,name FROM users WHERE id=?"),
  addUser: db.prepare("INSERT INTO users(id,email,name,pass,created) VALUES(?,?,?,?,?)"),
  member: db.prepare("SELECT rid FROM members WHERE code=? AND user_id=?"),
  membersOf: db.prepare("SELECT code,rid FROM members WHERE user_id=?"),
  addMember: db.prepare("INSERT INTO members(code,user_id,rid) VALUES(?,?,?)"),
  delMembersNotIn: null,
  allMembers: db.prepare("SELECT rid FROM members WHERE code=?"),
  delMember: db.prepare("DELETE FROM members WHERE code=? AND rid=?"),
  countOwned: db.prepare("SELECT COUNT(*) AS n FROM kv WHERE k='meta' AND json_extract(v,'$.ownerUser')=?"),
  get: db.prepare("SELECT v FROM kv WHERE code=? AND k=?"),
  put: db.prepare("INSERT INTO kv(code,k,v,updated) VALUES(?,?,?,?) ON CONFLICT(code,k) DO UPDATE SET v=excluded.v, updated=excluded.updated"),
  range: db.prepare("SELECT k,v FROM kv WHERE code=? AND k>=? AND k<? ORDER BY k"),
};

/* ------------------------------------------------------------- utilities */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const b64u = (b) => Buffer.from(b).toString("base64url");
const newId = () => crypto.randomBytes(6).toString("base64url").replace(/[^a-z0-9]/gi, "x").toLowerCase().slice(0, 8);
const newCode = () => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; for (const b of crypto.randomBytes(6)) s += A[b % A.length]; return s; };
const now = () => Date.now();

function sign(payload) {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify(payload));
  const s = crypto.createHmac("sha256", SECRET).update(h + "." + p).digest("base64url");
  return `${h}.${p}.${s}`;
}
function verify(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const expect = crypto.createHmac("sha256", SECRET).update(parts[0] + "." + parts[1]).digest();
  let got; try { got = Buffer.from(parts[2], "base64url"); } catch (e) { return null; }
  if (got.length !== expect.length || !crypto.timingSafeEqual(got, expect)) return null;
  try { const p = JSON.parse(Buffer.from(parts[1], "base64url").toString()); return p.exp > now() / 1000 ? p : null; } catch (e) { return null; }
}
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
async function hashPw(pw) { const salt = crypto.randomBytes(16); return `scrypt$${salt.toString("hex")}$${(await scrypt(pw, salt)).toString("hex")}`; }
async function checkPw(pw, stored) {
  const [alg, s, h] = String(stored).split("$");
  if (alg !== "scrypt") return false;
  const want = Buffer.from(h, "hex"); const got = await scrypt(pw, Buffer.from(s, "hex"));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
const DUMMY = "scrypt$" + "00".repeat(16) + "$" + "00".repeat(64);

const hits = new Map();
/* Failed-attempt throttling: peek() refuses when a key is already over its limit, hit() records an attempt. */
function peek(key, max) {
  const h = hits.get(key);
  if (h && h.reset >= now() && h.n >= max) throw new HttpError(429, "Too many attempts. Wait a few minutes and try again.");
}
function hit(key, windowMs) {
  const t = now(); const h = hits.get(key);
  if (!h || h.reset < t) hits.set(key, { n: 1, reset: t + windowMs }); else h.n++;
}
function limit(key, max, windowMs) { peek(key, max); hit(key, windowMs); }
setInterval(() => { const t = now(); for (const [k, v] of hits) if (v.reset < t) hits.delete(k); }, 60000).unref();

function clientIp(req) {
  if (TRUST_PROXY) { const x = req.headers["x-forwarded-for"]; if (x) return String(x).split(",")[0].trim(); }
  return req.socket.remoteAddress || "?";
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, "Request too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => {
      if (!chunks.length) return resolve(undefined);
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch (e) { reject(bad("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

/* ------------------------------------------------------------ validation */
const str = (v, max, name, min = 0) => {
  if (typeof v !== "string") throw bad(`${name} must be text`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw bad(`${name} must be ${min ? min + "–" : "up to "}${max} characters`);
  return t;
};
const num = (v, lo, hi, name) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw bad(`${name} must be a number between ${lo} and ${hi}`);
  return n;
};
const oneOf = (v, list, name) => { if (!list.includes(v)) throw bad(`${name} is not valid`); return v; };
const RE = { code: /^[A-Z0-9]{6}$/, month: /^\d{4}-(0[1-9]|1[0-2])$/, id: /^[A-Za-z0-9_-]{1,32}$/, date: /^\d{4}-\d{2}-\d{2}$/ };
const idOf = (v, name) => { if (typeof v !== "string" || !RE.id.test(v)) throw bad(`${name} is not valid`); return v; };

function cleanAppliance(a) {
  if (!a || typeof a !== "object") throw bad("Appliance is not valid");
  const custom = {};
  if (a.custom && typeof a.custom === "object") for (const [k, v] of Object.entries(a.custom).slice(0, 50)) { idOf(k, "Resident"); custom[k] = num(v, 0, 100, "Share"); }
  return {
    id: idOf(a.id, "Appliance id"), name: str(a.name, 60, "Appliance name", 1), category: str(a.category ?? "Other", 40, "Category"),
    watts: num(a.watts, 0, 20000, "Watts"), scope: oneOf(a.scope, ["personal", "shared", "common"], "Scope"),
    brand: str(a.brand ?? "", 60, "Brand"), count: Math.round(num(a.count ?? 1, 1, 100, "Count")),
    alloc: oneOf(a.alloc ?? "assigned", ["assigned", "equal", "custom"], "Allocation"), custom,
    tracked: a.tracked === undefined ? undefined : a.tracked !== false, defaultMins: a.defaultMins ? Math.round(num(a.defaultMins, 0, 1440, "Default duration")) : 0,
  };
}
function cleanAppliances(list) {
  if (!Array.isArray(list) || list.length > 200) throw bad("Appliance list is not valid");
  return list.map(cleanAppliance);
}
function cleanEntry(e, rid, month) {
  if (!e || typeof e !== "object") throw bad("Entry is not valid");
  if (e.rid !== rid) throw bad("Entry belongs to a different resident");
  if (typeof e.date !== "string" || !RE.date.test(e.date) || e.date.slice(0, 7) !== month) throw bad("Entry date is not in this month");
  const w = Array.isArray(e.with) ? e.with.slice(0, 50).map((x) => idOf(x, "Resident")) : [];
  return {
    id: idOf(e.id, "Entry id"), rid, aid: idOf(e.aid, "Appliance id"), aname: str(e.aname, 60, "Appliance name", 1),
    watts: num(e.watts, 0, 20000, "Watts"), qty: Math.round(num(e.qty, 1, 100, "Quantity")), mins: Math.round(num(e.mins, 1, 1440, "Duration")),
    date: e.date, start: str(e.start ?? "", 5, "Start time"), note: str(e.note ?? "", 200, "Note"),
    scope: oneOf(e.scope ?? "personal", ["personal", "shared", "common"], "Scope"), with: w,
  };
}
function cleanBill(b, month) {
  if (!b || typeof b !== "object") throw bad("Bill is not valid");
  return {
    month, amount: num(b.amount, 0, 1e9, "Amount"), meterUnits: num(b.meterUnits ?? 0, 0, 1e6, "Meter units"), fixed: num(b.fixed ?? 0, 0, 1e9, "Fixed charges"),
    billDate: str(b.billDate ?? "", 10, "Bill date"), dueDate: str(b.dueDate ?? "", 10, "Due date"),
    method: oneOf(b.method ?? "consumption", ["consumption", "equal", "hybrid"], "Split method"),
    unacc: oneOf(b.unacc ?? "equal", ["equal", "proportional"], "Unaccounted split"), note: str(b.note ?? "", 200, "Note"),
  };
}
function cleanPay(p, by) {
  if (!p || typeof p !== "object") throw bad("Payment is not valid");
  const paid = p.paid === true;
  return paid ? { paid: true, method: oneOf(p.method ?? "UPI", ["UPI", "Cash"], "Method"), ref: str(p.ref ?? "", 100, "Reference"), by, ts: now() } : { paid: false };
}

/* --------------------------------------------------------------- storage */
const getKv = (code, k) => { const r = q.get.get(code, k); return r ? JSON.parse(r.v) : null; };
const putKv = (code, k, v) => q.put.run(code, k, JSON.stringify(v), now());
const rangeKv = (code, prefix) => q.range.all(code, prefix, prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1)).map((r) => ({ k: r.k, v: JSON.parse(r.v) }));
const tx = (fn) => { db.exec("BEGIN IMMEDIATE"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } };

/* ---- v2 data (billing cycles): additive, applied lazily to existing apartments ---- */
const { TRACKED_NAMES, DEFAULT_BASELINE } = require("./lib/defaults");
function migrateMeta(meta) {
  if (meta.v >= 2) return false;
  meta.appliances = meta.appliances.map((a) => ({ ...a, tracked: a.tracked ?? (TRACKED_NAMES.has(a.name) || a.category === "Custom"), defaultMins: a.defaultMins || 0 }));
  meta.baseline = meta.baseline || DEFAULT_BASELINE;
  meta.settings = meta.settings || { ...ENGINE.DEFAULT_SETTINGS };
  meta.tariffConfig = meta.tariffConfig || TARIFF.clone(TARIFF.DEFAULT_TARIFF);
  meta.v = 2;
  return true;
}
function cleanSettings(s) {
  const D0 = ENGINE.DEFAULT_SETTINGS; s = s && typeof s === "object" ? s : {};
  const occW = num(s.occupancyWeight ?? D0.occupancyWeight, 0, 100, "Occupancy weight"), trkW = num(s.trackedWeight ?? D0.trackedWeight, 0, 100, "Tracked usage weight");
  if (Math.abs(occW + trkW - 100) > 0.001) throw bad("Occupancy and tracked usage weights must add up to 100%");
  return {
    occupancyWeight: occW, trackedWeight: trkW,
    layerMethod: oneOf(s.layerMethod ?? D0.layerMethod, ["shapley", "marginal", "proportional"], "Slab allocation method"),
    overScale: oneOf(s.overScale ?? D0.overScale, ["scale_all", "scale_baseline"], "Over-estimate strategy"),
    unaccountedMethod: oneOf(s.unaccountedMethod ?? D0.unaccountedMethod, ["hybrid", "occupancy", "equal"], "Unaccounted units method"),
    fixedSplit: oneOf(s.fixedSplit ?? D0.fixedSplit, ["occupancy", "equal"], "Fixed charge split"),
    differenceSplit: oneOf(s.differenceSplit ?? D0.differenceSplit, ["units", "occupancy", "equal"], "Difference split"),
    phase: oneOf(s.phase ?? D0.phase, TARIFF.PHASES, "Phase"),
  };
}
const wrap = (fn) => { try { return fn(); } catch (e) { throw e instanceof HttpError ? e : bad(e.message); } };

function cleanCycle(b, cycles, selfId) {
  if (!b || typeof b !== "object") throw bad("Cycle is not valid");
  return wrap(() => {
    const start = String(b.start || ""); D.dayNum(start);
    let end = b.end ? String(b.end) : null;
    let months = b.months === undefined || b.months === null || b.months === "" ? null : Math.round(num(b.months, 1, 12, "Billing months"));
    if (!end) end = D.cycleEnd(start, months || 2);
    D.cycleDays(start, end);
    if (D.cycleDays(start, end) > 370) throw bad("A cycle can be at most 370 days");
    if (!months) months = D.billingMonths(start, end);
    for (const c of cycles) if (c.id !== selfId && start <= c.end && c.start <= end) throw new HttpError(409, `These dates overlap the cycle "${c.label}" (${c.start} to ${c.end})`);
    const optNum = (v, name, hi) => (v === null || v === undefined || v === "" ? null : num(v, 0, hi, name));
    const lines = Array.isArray(b.otherCharges) ? b.otherCharges.slice(0, 12) : [];
    return {
      label: str(b.label || `${start} to ${end}`, 60, "Label", 1), start, end, months,
      meterUnits: optNum(b.meterUnits, "Meter units", 1e6), actualTotal: optNum(b.actualTotal, "Bill amount", 1e9),
      phase: oneOf(b.phase ?? "single", TARIFF.PHASES, "Phase"), billDate: str(b.billDate ?? "", 10, "Bill date"), dueDate: str(b.dueDate ?? "", 10, "Due date"),
      otherCharges: lines.map((o) => ({ label: str(o?.label, 60, "Charge name", 1), kind: oneOf(o?.kind ?? "amount", ["amount", "paisePerUnit"], "Charge type"), value: num(o?.value, -1e7, 1e7, "Charge value"), split: oneOf(o?.split ?? "units", ["units", "occupancy", "equal"], "Charge split") })),
    };
  });
}

function loadCycleInput(code, meta, cycle) {
  const entries = [];
  for (const mo of D.monthsTouched(cycle.start, cycle.end)) for (const r of meta.residents) entries.push(...(getKv(code, `logs:${mo}:${r.id}`) || []));
  const absences = Object.fromEntries(meta.residents.map((r) => [r.id, getKv(code, `abs:${r.id}`) || []]));
  return { cycle, residents: meta.residents, appliances: meta.appliances, baselineAppliances: meta.baseline, entries, absences, settings: meta.settings, tariff: meta.tariffConfig };
}
const listCycles = (code) => rangeKv(code, "cycle:").map((r) => r.v).sort((a, b) => b.start.localeCompare(a.start));
function cycleView(code, meta, c) {
  const pays = {}; for (const r of meta.residents) { const p = getKv(code, `cpay:${c.id}:${r.id}`); if (p) pays[r.id] = p; }
  const calc = c.status === "final" && c.snapshot ? c.snapshot.result : wrap(() => ENGINE.calcCycle(loadCycleInput(code, meta, c)));
  const { snapshot, ...rest } = c;
  return { cycle: rest, calc, pays, frozen: c.status === "final" && c.snapshot ? { tariff: c.snapshot.tariff, settings: c.snapshot.settings, appliances: c.snapshot.appliances, baseline: c.snapshot.baseline, finalizedAt: c.snapshot.finalizedAt, entryCount: c.snapshot.entryCount } : null };
}

function access(code, user) {
  if (!RE.code.test(code)) throw new HttpError(404, "Apartment not found");
  const m = q.member.get(code, user.id);
  const meta = m && getKv(code, "meta");
  if (!m || !meta) throw new HttpError(403, "You are not a resident of this apartment");
  if (migrateMeta(meta)) putKv(code, "meta", meta);
  return { rid: m.rid, meta, admin: meta.adminId === m.rid };
}
const residentIn = (meta, rid) => meta.residents.some((r) => r.id === rid);

/* ------------------------------------------------------------- handlers */
async function handleApi(req, res, url, user) {
  const method = req.method; const p = url.pathname;
  let m;
  const ip = clientIp(req);

  if (method === "POST" && p === "/api/auth/signup") {
    limit("signup:" + ip, 20, 3600000);
    const b = (await readBody(req)) || {};
    const name = str(b.name, 40, "Name", 1);
    const email = str(b.email, 120, "Email", 3).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad("Enter a valid email address");
    const pw = typeof b.password === "string" ? b.password : "";
    if (pw.length < 8 || pw.length > 200) throw bad("Password must be at least 8 characters");
    if (q.userByEmail.get(email)) throw new HttpError(409, "An account with this email already exists. Sign in instead.");
    const id = crypto.randomUUID();
    q.addUser.run(id, email, name, await hashPw(pw), now());
    return { token: sign({ sub: id, exp: Math.floor(now() / 1000) + TOKEN_DAYS * 86400 }), user: { id, email, name } };
  }
  if (method === "POST" && p === "/api/auth/login") {
    const b = (await readBody(req)) || {};
    const email = String(b.email || "").trim().toLowerCase();
    peek("login-ip:" + ip, 40); peek("login:" + email, 10);
    const u = q.userByEmail.get(email);
    const ok = await checkPw(String(b.password || ""), u ? u.pass : DUMMY);
    if (!u || !ok) { hit("login-ip:" + ip, 15 * 60000); hit("login:" + email, 15 * 60000); throw new HttpError(401, "Email or password is incorrect"); }
    return { token: sign({ sub: u.id, exp: Math.floor(now() / 1000) + TOKEN_DAYS * 86400 }), user: { id: u.id, email: u.email, name: u.name } };
  }

  if (!user) throw new HttpError(401, "Sign in to continue");

  if (method === "GET" && p === "/api/me") {
    const memberships = q.membersOf.all(user.id).map((r) => { const meta = getKv(r.code, "meta"); return meta ? { code: r.code, rid: r.rid, name: meta.name } : null; }).filter(Boolean);
    return { user, memberships };
  }

  if (method === "POST" && p === "/api/apartments") {
    limit("create:" + user.id, 10, 3600000);
    const b = (await readBody(req)) || {};
    const owned = q.membersOf.all(user.id).filter((r) => getKv(r.code, "meta")?.adminId === r.rid).length;
    if (owned >= MAX_APARTMENTS_PER_USER) throw new HttpError(409, "You have reached the limit of apartments you can create");
    const name = str(b.name, 60, "Apartment name", 1);
    const rate = num(b.rate ?? 8, 0, 1000, "Tariff");
    const appliances = cleanAppliances(b.appliances);
    if (!appliances.length) throw bad("Add at least one appliance");
    return tx(() => {
      let code; do { code = newCode(); } while (q.get.get(code, "meta"));
      const rid = newId();
      const fresh = { code, name, adminId: rid, createdAt: now(), tariff: { rate }, residents: [{ id: rid, name: user.name, color: COLORS[0] }], appliances };
      migrateMeta(fresh); putKv(code, "meta", fresh);
      q.addMember.run(code, user.id, rid);
      return { code, rid };
    });
  }

  if ((m = p.match(/^\/api\/apartments\/([A-Za-z0-9]{6})\/(preview|join)$/))) {
    const code = m[1].toUpperCase();
    limit("join:" + user.id, 30, 15 * 60000);
    const meta = RE.code.test(code) ? getKv(code, "meta") : null;
    if (!meta) throw new HttpError(404, "No apartment found for that code");
    if (m[2] === "preview" && method === "GET") return { name: meta.name, residents: meta.residents.length };
    if (m[2] === "join" && method === "POST") {
      return tx(() => {
        const existing = q.member.get(code, user.id);
        if (existing) return { code, rid: existing.rid };
        const fresh = getKv(code, "meta");
        if (fresh.residents.length >= MAX_RESIDENTS) throw new HttpError(409, "This apartment is full");
        const rid = newId();
        fresh.residents.push({ id: rid, name: user.name, color: COLORS[fresh.residents.length % COLORS.length] });
        putKv(code, "meta", fresh);
        q.addMember.run(code, user.id, rid);
        return { code, rid };
      });
    }
  }

  if ((m = p.match(/^\/api\/apartments\/([A-Z0-9]{6})(\/.*)?$/))) {
    const code = m[1]; const rest = m[2] || "";
    const a = access(code, user);

    if (method === "GET" && rest === "/data") {
      const months = String(url.searchParams.get("months") || "").split(",").filter((x) => RE.month.test(x)).slice(0, 3);
      const logs = {}; const bills = {}; const pays = {};
      for (const mo of months) { logs[mo] = {}; for (const r of a.meta.residents) logs[mo][r.id] = getKv(code, `logs:${mo}:${r.id}`) || []; }
      for (const { k, v } of rangeKv(code, "bill:").slice(-8)) bills[k.slice(5)] = v;
      for (const mo of new Set([...Object.keys(bills), ...months])) {
        pays[mo] = {};
        for (const { k, v } of rangeKv(code, `pay:${mo}:`)) pays[mo][k.split(":")[2]] = v;
      }
      const absences = Object.fromEntries(a.meta.residents.map((r) => [r.id, getKv(code, `abs:${r.id}`) || []]));
      return { apt: a.meta, logs, bills, pays, absences };
    }
    if (method === "GET" && rest === "/meta") return a.meta;

    if (method === "PUT" && rest === "/meta") {
      const b = await readBody(req);
      if (!b || typeof b !== "object") throw bad("Apartment settings are not valid");
      return tx(() => {
        const cur = getKv(code, "meta");
        let next;
        if (a.admin) {
          const keep = Array.isArray(b.residents) ? new Set(b.residents.map((r) => r && r.id)) : null;
          if (!keep) throw bad("Residents list is required");
          const residents = cur.residents.filter((r) => keep.has(r.id) || r.id === cur.adminId);
          next = { ...cur, name: str(b.name ?? cur.name, 60, "Apartment name", 1), tariff: { rate: num(b.tariff?.rate ?? cur.tariff.rate, 0, 1000, "Tariff") }, residents, appliances: cleanAppliances(b.appliances) };
          if (b.settings !== undefined) next.settings = cleanSettings(b.settings);
          if (b.tariffConfig !== undefined) next.tariffConfig = wrap(() => TARIFF.cleanTariff(b.tariffConfig));
          if (b.baseline !== undefined) {
            if (!Array.isArray(b.baseline) || b.baseline.length > 60) throw bad("Baseline appliance list is not valid");
            next.baseline = wrap(() => b.baseline.map(BASE.cleanBaselineAppliance));
          }
          const keepRids = new Set(residents.map((r) => r.id));
          for (const mem of q.allMembers.all(code)) if (!keepRids.has(mem.rid)) q.delMember.run(code, mem.rid);
        } else {
          const have = new Set(cur.appliances.map((x) => x.id));
          const added = cleanAppliances(b.appliances).filter((x) => !have.has(x.id));
          if (added.length > 20) throw bad("Too many new appliances at once");
          next = { ...cur, appliances: [...cur.appliances, ...added] };
        }
        putKv(code, "meta", next);
        return next;
      });
    }

    if ((m = rest.match(/^\/logs\/(\d{4}-\d{2})\/([A-Za-z0-9_-]{1,32})$/))) {
      const mo = m[1], rid = m[2];
      if (!RE.month.test(mo) || !residentIn(a.meta, rid)) throw new HttpError(404, "Not found");
      if (method === "GET") return getKv(code, `logs:${mo}:${rid}`) || [];
      if (method === "PUT") {
        if (rid !== a.rid && !a.admin) throw new HttpError(403, "You can only change your own entries");
        const b = await readBody(req);
        if (!Array.isArray(b) || b.length > 4000) throw bad("Entries are not valid");
        const clean = b.map((e) => cleanEntry(e, rid, mo));
        if (new Set(clean.map((e) => e.id)).size !== clean.length) throw bad("Duplicate entry ids");
        putKv(code, `logs:${mo}:${rid}`, clean);
        return clean;
      }
    }

    if (method === "PUT" && (m = rest.match(/^\/bills\/(\d{4}-\d{2})$/))) {
      if (!RE.month.test(m[1])) throw new HttpError(404, "Not found");
      if (!a.admin) throw new HttpError(403, "Only the apartment admin can enter bills");
      const bill = cleanBill(await readBody(req), m[1]);
      putKv(code, `bill:${m[1]}`, bill);
      return bill;
    }

    if (method === "PUT" && (m = rest.match(/^\/pays\/(\d{4}-\d{2})\/([A-Za-z0-9_-]{1,32})$/))) {
      const mo = m[1], rid = m[2];
      if (!RE.month.test(mo) || !residentIn(a.meta, rid)) throw new HttpError(404, "Not found");
      if (rid !== a.rid && !a.admin) throw new HttpError(403, "You can only update your own payment");
      const pay = cleanPay(await readBody(req), a.rid);
      putKv(code, `pay:${mo}:${rid}`, pay);
      return pay;
    }

    /* ---- absences: each resident edits their own list, the admin can edit anyone's ---- */
    if ((m = rest.match(/^\/absences\/([A-Za-z0-9_-]{1,32})$/))) {
      const rid = m[1];
      if (!residentIn(a.meta, rid)) throw new HttpError(404, "Not found");
      if (method === "GET") return getKv(code, `abs:${rid}`) || [];
      if (method === "PUT") {
        if (rid !== a.rid && !a.admin) throw new HttpError(403, "You can only change your own absences");
        const b = await readBody(req);
        if (!Array.isArray(b) || b.length > 200) throw bad("Absences are not valid");
        const clean = wrap(() => b.map((x) => OCC.cleanAbsence({ ...x, id: idOf(x?.id, "Absence id") })));
        clean.forEach((x, i) => { const o = OCC.findOverlap(clean.slice(0, i), x); if (o) throw bad(`${x.from} to ${x.to} overlaps another absence (${o.from} to ${o.to})`); });
        putKv(code, `abs:${rid}`, clean);
        return clean;
      }
    }

    /* ---- billing cycles ---- */
    if (rest === "/cycles" && method === "GET") return listCycles(code).map(({ snapshot, ...c }) => c);
    if (rest === "/cycles" && method === "POST") {
      if (!a.admin) throw new HttpError(403, "Only the apartment admin can create billing cycles");
      const b = cleanCycle((await readBody(req)) || {}, listCycles(code));
      const c = { id: newId(), ...b, status: "draft", created: now() };
      if (listCycles(code).length >= 120) throw new HttpError(409, "Too many billing cycles");
      putKv(code, `cycle:${c.id}`, c);
      return cycleView(code, a.meta, c);
    }
    if ((m = rest.match(/^\/cycles\/([A-Za-z0-9_-]{1,32})(\/(finalize|reopen)|\/pays\/([A-Za-z0-9_-]{1,32}))?$/))) {
      const c = getKv(code, `cycle:${m[1]}`);
      if (!c) throw new HttpError(404, "Billing cycle not found");
      if (!m[2] && method === "GET") return cycleView(code, a.meta, c);
      if (m[4] && method === "PUT") {
        if (!residentIn(a.meta, m[4])) throw new HttpError(404, "Not found");
        if (m[4] !== a.rid && !a.admin) throw new HttpError(403, "You can only update your own payment");
        const pay = cleanPay(await readBody(req), a.rid); putKv(code, `cpay:${c.id}:${m[4]}`, pay); return pay;
      }
      if (!a.admin) throw new HttpError(403, "Only the apartment admin can change billing cycles");
      if (!m[2] && method === "PUT") {
        if (c.status === "final") throw new HttpError(409, "This cycle is finalized. Reopen it to make changes.");
        const next = { ...c, ...cleanCycle((await readBody(req)) || {}, listCycles(code), c.id) }; putKv(code, `cycle:${c.id}`, next); return cycleView(code, a.meta, next);
      }
      if (!m[2] && method === "DELETE") {
        if (c.status === "final") throw new HttpError(409, "Reopen the cycle before deleting it.");
        db.prepare("DELETE FROM kv WHERE code=? AND (k=? OR k LIKE ?)").run(code, `cycle:${c.id}`, `cpay:${c.id}:%`); return { ok: true };
      }
      if (m[3] === "finalize" && method === "POST") {
        if (c.status === "final") return cycleView(code, a.meta, c);
        if (c.meterUnits === null) throw bad("Enter the meter units from the KSEB bill before finalizing");
        if (c.actualTotal === null) throw bad("Enter the bill amount from the KSEB bill before finalizing");
        const inp = loadCycleInput(code, a.meta, c); const result = wrap(() => ENGINE.calcCycle(inp));
        const inRange = inp.entries.filter((e) => e.date >= c.start && e.date <= c.end);
        const next = { ...c, status: "final", snapshot: { finalizedAt: now(), tariff: inp.tariff, settings: inp.settings, appliances: inp.appliances.map((x) => ({ id: x.id, name: x.name, watts: x.watts, tracked: x.tracked, scope: x.scope, alloc: x.alloc })), baseline: inp.baselineAppliances, absences: inp.absences, entryCount: inRange.length, entries: inRange, residents: inp.residents.map((r) => ({ id: r.id, name: r.name })), result } };
        putKv(code, `cycle:${c.id}`, next); return cycleView(code, a.meta, next);
      }
      if (m[3] === "reopen" && method === "POST") { const { snapshot, ...rest2 } = c; const next = { ...rest2, status: "draft" }; putKv(code, `cycle:${c.id}`, next); return cycleView(code, a.meta, next); }
    }
  }
  throw new HttpError(404, "Not found");
}

/* --------------------------------------------------------- static + http */
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".txt": "text/plain; charset=utf-8" };
function baseHeaders(req) {
  const h = {
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  };
  if (TRUST_PROXY && req.headers["x-forwarded-proto"] === "https") h["Strict-Transport-Security"] = "max-age=31536000";
  return h;
}
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/" || !path.extname(rel)) rel = "/index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, baseHeaders(req)); return res.end("Not found"); }
    const hashed = /\.[0-9a-f]{8,}\.(js|css)$/.test(file);
    res.writeHead(200, { ...baseHeaders(req), "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache" });
    res.end(req.method === "HEAD" ? undefined : data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/healthz") { db.prepare("SELECT 1").get(); res.writeHead(200, { "Content-Type": "text/plain" }); return res.end("ok"); }
    if (url.pathname.startsWith("/api/")) {
      const auth = String(req.headers.authorization || "");
      const payload = auth.startsWith("Bearer ") ? verify(auth.slice(7)) : null;
      const user = payload ? q.userById.get(payload.sub) : null;
      const out = await handleApi(req, res, url, user);
      res.writeHead(200, { ...baseHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify(out));
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, baseHeaders(req)); return res.end(); }
    serveStatic(req, res, url.pathname);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) res.writeHead(status, { ...baseHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: status === 500 ? "Something went wrong on the server" : e.message }));
  }
});
server.requestTimeout = 30000;
server.listen(PORT, () => console.log(`UnitShare listening on :${PORT} (data in ${DATA_DIR})`));
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { server.close(() => { try { db.close(); } catch (e) { /* closed */ } process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); });
