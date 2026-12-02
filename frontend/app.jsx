import { useState, useEffect, useMemo, useRef, useCallback } from "react";

/* ---------------------------------------------------------------- helpers */
const uid = () => Math.random().toString(36).slice(2, 9);
const pad = (n) => String(n).padStart(2, "0");
const dateStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthOf = (s) => s.slice(0, 7);
const prevMonth = (m) => { const [y, mo] = m.split("-").map(Number); const d = new Date(y, mo - 2, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const nextMonth = (m) => { const [y, mo] = m.split("-").map(Number); const d = new Date(y, mo, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const monthLabel = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo - 1, 1).toLocaleString("en-IN", { month: "short", year: "numeric" }); };
const dayLabel = (s) => new Date(s + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const kwhOf = (w, mins, q) => (w * (mins / 60) * q) / 1000;
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const fmtU = (n) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2));
const money = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
const durLabel = (mins) => { const h = Math.floor(mins / 60), m = mins % 60; return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`; };
const COLORS = ["#E8A317", "#0E7C7B", "#D6453D", "#5B6CFF", "#8E5BD6", "#2E9E5B", "#C2528B", "#4B7F9E"];

/* API client. The session token lives in localStorage; everything else is on the server. */
const lsMem = new Map();
let authToken = null;
let onUnauth = () => {};
function lsGet(k) {
  try { const v = localStorage.getItem("unitshare:" + k); return v ? JSON.parse(v) : null; }
  catch (e) { return lsMem.has(k) ? JSON.parse(lsMem.get(k)) : null; }
}
function lsSet(k, v) {
  try { if (v == null) localStorage.removeItem("unitshare:" + k); else localStorage.setItem("unitshare:" + k, JSON.stringify(v)); }
  catch (e) { if (v == null) lsMem.delete(k); else lsMem.set(k, JSON.stringify(v)); }
}
const ART = () => globalThis.__US_ART__;
async function api(method, url, body) {
  if (ART()) { try { return await ART()(method, url, body, authToken); } catch (e) { if (e.status === 401 && authToken) onUnauth(); throw e; } }
  let res;
  try {
    res = await fetch(url, { method, headers: { "Content-Type": "application/json", ...(authToken ? { Authorization: "Bearer " + authToken } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) { const err = new Error("Can't reach the server. Check your connection."); err.network = true; throw err; }
  let data = null;
  try { data = await res.json(); } catch (e) { /* empty body */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    if (res.status === 401 && authToken) onUnauth();
    throw err;
  }
  return data;
}

const DEFAULT_APPLIANCES = [
  ["Air Conditioner", "Cooling", 1500, "personal"], ["Ceiling Fan", "Cooling", 75, "personal"],
  ["Table Fan", "Cooling", 50, "personal"], ["Lights (LED)", "Lighting", 12, "personal"],
  ["Television", "Entertainment", 100, "shared"], ["Refrigerator", "Kitchen", 150, "common"],
  ["Washing Machine", "Laundry", 500, "shared"], ["Mixer Grinder", "Kitchen", 500, "shared"],
  ["Electric Kettle", "Kitchen", 1500, "shared"], ["Air Fryer", "Kitchen", 1400, "shared"],
  ["Vacuum Cleaner", "Cleaning", 1000, "shared"], ["Induction Cooker", "Kitchen", 1800, "shared"],
  ["Microwave", "Kitchen", 1200, "shared"], ["Geyser", "Water heating", 2000, "shared"],
  ["Laptop", "Devices", 65, "personal"], ["Desktop Computer", "Devices", 200, "personal"],
  ["Mobile Charger", "Devices", 10, "personal"], ["Iron", "Laundry", 1000, "shared"],
  ["Water Pump", "Water", 750, "common"], ["Wi-Fi Router", "Devices", 10, "common"],
  ["Rice Cooker", "Kitchen", 700, "shared"], ["Hair Dryer", "Personal care", 1200, "personal"],
  ["Other", "Other", 100, "personal"],
].map(([name, category, watts, scope]) => ({
  id: uid(), name, category, watts, scope, brand: "", count: 1,
  alloc: scope === "common" ? "equal" : "assigned", custom: {},
}));


/* -------------------------------------------------------------------- icons */
const PATHS = {
  home: <><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></>,
  plusCircle: <><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></>,
  clock: <><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>,
  receipt: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></>,
  user: <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
  trash: <><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /></>,
  pencil: <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />,
  repeat: <><polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" /><polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" /></>,
  share: <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><line x1="8.6" y1="13.5" x2="15.4" y2="17.5" /><line x1="15.4" y1="6.5" x2="8.6" y2="10.5" /></>,
  sun: <><circle cx="12" cy="12" r="5" /><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" /></>,
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></>,
  check: <polyline points="20 6 9 17 4 12" />,
  x: <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>,
  minus: <line x1="5" y1="12" x2="19" y2="12" />,
  plus: <><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>,
  zap: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
};
const mkIcon = (n) => ({ size = 20, color, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color || "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", verticalAlign: "middle", ...style }}>{PATHS[n]}</svg>
);
const Home = mkIcon("home"), PlusCircle = mkIcon("plusCircle"), HistoryIcon = mkIcon("clock"), Receipt = mkIcon("receipt"), User = mkIcon("user"),
  Trash2 = mkIcon("trash"), Pencil = mkIcon("pencil"), Repeat = mkIcon("repeat"), Share2 = mkIcon("share"), Sun = mkIcon("sun"), Moon = mkIcon("moon"),
  Download = mkIcon("download"), Check = mkIcon("check"), XIcon = mkIcon("x"), Minus = mkIcon("minus"), Plus = mkIcon("plus"), LogOut = mkIcon("logout"), Zap = mkIcon("zap");

/* ------------------------------------------------------------------- charts */
const niceMax = (m) => { const p = Math.pow(10, Math.floor(Math.log10(m))); const n = m / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
function Donut({ data }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const R = 42, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label="Units by resident" style={{ width: "100%", maxWidth: 190, display: "block", margin: "0 auto" }}>
      {data.map((d, i) => {
        const len = (d.value / total) * C;
        const el = <circle key={i} cx="60" cy="60" r={R} fill="none" stroke={d.color} strokeWidth="16" strokeDasharray={`${Math.max(len - 1.5, 0.5)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 60 60)" />;
        off += len;
        return el;
      })}
      <text x="60" y="59" textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--ink)">{fmtU(data.reduce((s, d) => s + d.value, 0))}</text>
      <text x="60" y="72" textAnchor="middle" fontSize="8" fill="var(--mute)">units</text>
    </svg>
  );
}
function Bars({ data, asMoney }) {
  const W = 320, H = 150, L = asMoney ? 44 : 30, T = 14, B = 24, R = 6;
  const top = niceMax(Math.max(...data.map((d) => d.value), 0.01));
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const step = (W - L - R) / Math.max(data.length, 1);
  const bw = Math.min(38, step * 0.62);
  const fmt = (v) => (asMoney ? money(v) : fmtU(v));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bar chart" style={{ width: "100%", display: "block" }}>
      {[0, top / 2, top].map((t) => (
        <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" /><text x={L - 5} y={y(t) + 3} textAnchor="end" fontSize="9" fill="var(--mute)">{asMoney ? money(t) : fmtU(t)}</text></g>
      ))}
      {data.map((d, i) => {
        const x = L + step * i + (step - bw) / 2;
        return (
          <g key={i}>
            <rect x={x} y={y(d.value)} width={bw} height={Math.max(y(0) - y(d.value), 0)} rx="3" fill={d.color} />
            <text x={x + bw / 2} y={y(d.value) - 4} textAnchor="middle" fontSize="9" fill="var(--ink)">{fmt(d.value)}</text>
            <text x={x + bw / 2} y={H - 9} textAnchor="middle" fontSize="10" fill="var(--mute)">{String(d.label).slice(0, 9)}</text>
          </g>
        );
      })}
    </svg>
  );
}
function Lines({ data, keys }) {
  const W = 320, H = 150, L = 30, T = 10, B = 22, R = 10;
  const top = niceMax(Math.max(...keys.flatMap(([k]) => data.map((d) => d[k])), 0.01));
  const x = (i) => L + (W - L - R) * (data.length > 1 ? i / (data.length - 1) : 0);
  const y = (v) => T + (H - T - B) * (1 - v / top);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily units" style={{ width: "100%", display: "block" }}>
        {[0, top / 2, top].map((t) => (
          <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" /><text x={L - 5} y={y(t) + 3} textAnchor="end" fontSize="9" fill="var(--mute)">{fmtU(t)}</text></g>
        ))}
        {data.map((d, i) => (i % 5 === 0 ? <text key={i} x={x(i)} y={H - 7} textAnchor="middle" fontSize="9" fill="var(--mute)">{d.d}</text> : null))}
        {keys.map(([k, c]) => {
          let last = -1; data.forEach((d, i) => { if (d[k] > 0) last = i; });
          return (
            <g key={k}>
              <polyline fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" points={data.map((d, i) => `${x(i)},${y(d[k])}`).join(" ")} />
              {last >= 0 && <circle cx={x(last)} cy={y(data[last][k])} r="3.5" fill={c} />}
            </g>
          );
        })}
      </svg>
      <div className="row" style={{ gap: 14, fontSize: 12.5, marginTop: 4 }}>
        {keys.map(([k, c]) => <span key={k} className="row" style={{ gap: 5 }}><i className="dot" style={{ background: c }} />{k}</span>)}
      </div>
    </div>
  );
}


/* ------------------------------------------------------------ calculations */
function allocate(entry, ap, residents) {
  const k = kwhOf(entry.watts, entry.mins, entry.qty);
  const ids = residents.map((r) => r.id);
  const out = {};
  const equal = (list) => { list.forEach((id) => (out[id] = (out[id] || 0) + k / list.length)); };
  const withIds = (entry.with || []).filter((id) => ids.includes(id));
  if (withIds.length > 1) { equal(withIds); return out; }
  const scope = ap?.scope || entry.scope || "personal";
  const alloc = scope === "personal" ? "assigned" : ap?.alloc || (scope === "common" ? "equal" : "assigned");
  if (alloc === "equal") { equal(ids); return out; }
  if (alloc === "custom" && ap?.custom) {
    const sum = ids.reduce((s, id) => s + (Number(ap.custom[id]) || 0), 0);
    if (sum > 0) { ids.forEach((id) => { const w = (Number(ap.custom[id]) || 0) / sum; if (w) out[id] = k * w; }); return out; }
    equal(ids); return out;
  }
  out[entry.rid] = k;
  return out;
}

function splitBill(bill, perRes, residents) {
  const n = residents.length || 1;
  const T = residents.reduce((s, r) => s + (perRes[r.id] || 0), 0);
  const M = Number(bill.meterUnits) > 0 ? Number(bill.meterUnits) : T;
  const U = Math.max(M - T, 0);
  const eff = {};
  residents.forEach((r) => {
    const l = perRes[r.id] || 0;
    eff[r.id] = l + (bill.unacc === "proportional" && T > 0 ? (U * l) / T : U / n);
  });
  const tot = Object.values(eff).reduce((a, b) => a + b, 0);
  const amount = Number(bill.amount) || 0;
  const fixed = Math.min(Number(bill.fixed) || 0, amount);
  const rows = {};
  residents.forEach((r) => {
    const frac = tot > 0 ? eff[r.id] / tot : 1 / n;
    let share;
    if (bill.method === "equal") share = amount / n;
    else if (bill.method === "hybrid") share = fixed / n + (amount - fixed) * frac;
    else share = amount * frac;
    rows[r.id] = { logged: perRes[r.id] || 0, units: eff[r.id], share: r2(share) };
  });
  return { rows, T, M, U, over: T > M && Number(bill.meterUnits) > 0 };
}

/* -------------------------------------------------------------------- CSS */
const CSS = `
/* Layout: one 480px column, bottom navigation, meter-style header. */
:root{--bg:#EAF0F2;--card:#fff;--ink:#12222B;--mute:#5C6F78;--line:#D5DFE3;--amber:#E8A317;--teal:#0E7C7B;--coral:#D6453D;--btn:#12222B;--onbtn:#fff;--chip:#F3F7F8}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0C171D;--card:#15252D;--ink:#E7EEF1;--mute:#8DA2AB;--line:#27404B;--btn:#E8A317;--onbtn:#12222B;--chip:#1B2F38;--teal:#35B5B3;--coral:#F06B62;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0C171D;--card:#15252D;--ink:#E7EEF1;--mute:#8DA2AB;--line:#27404B;--btn:#E8A317;--onbtn:#12222B;--chip:#1B2F38;--teal:#35B5B3;--coral:#F06B62;color-scheme:dark}
body{background:var(--bg);color:var(--ink)}
.us{font-family:"Avenir Next","Segoe UI",Roboto,system-ui,sans-serif;color:var(--ink);background:var(--bg);min-height:100vh;display:flex;justify-content:center;font-size:15px}
.us *{box-sizing:border-box}
.us .shell{width:100%;max-width:480px;min-height:100vh;display:flex;flex-direction:column}
.us .scroll{flex:1;padding:14px 14px 96px;overflow-y:auto}
.us h1{font-size:22px;margin:0;font-weight:700;letter-spacing:-.01em}
.us h2{font-size:16px;margin:0 0 10px;font-weight:700}
.us .mute{color:var(--mute);font-size:13px}
.us .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:12px}
.us .row{display:flex;align-items:center;gap:10px}
.us .between{justify-content:space-between}
.us .grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.us .btn{border:0;background:var(--btn);color:var(--onbtn);padding:13px 16px;border-radius:12px;font-weight:700;font-size:15px;cursor:pointer;display:inline-flex;gap:8px;align-items:center;justify-content:center;font-family:inherit}
.us .btn.block{width:100%}
.us .btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
.us .btn.sm{padding:8px 12px;font-size:13px;border-radius:10px}
.us .btn.danger{background:transparent;color:var(--coral);border:1px solid var(--coral)}
.us .btn:disabled{opacity:.45;cursor:default}
.us input,.us select,.us textarea{width:100%;padding:11px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);font-size:15px;font-family:inherit}
.us label{display:block;font-size:12.5px;color:var(--mute);margin:10px 0 4px}
.us .chip{padding:8px 12px;border-radius:999px;border:1px solid var(--line);background:var(--chip);font-size:13.5px;cursor:pointer;color:var(--ink);font-family:inherit}
.us .chip.on{background:var(--btn);color:var(--onbtn);border-color:var(--btn)}
.us .chips{display:flex;flex-wrap:wrap;gap:7px}
.us .nav{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:480px;background:var(--card);border-top:1px solid var(--line);display:flex;padding:6px 6px calc(10px + env(safe-area-inset-bottom,0px));z-index:5}
.us .nav button{flex:1;background:none;border:0;color:var(--mute);display:flex;flex-direction:column;align-items:center;gap:3px;font-size:11.5px;padding:6px 0;cursor:pointer;font-family:inherit}
.us .nav button.on{color:var(--ink);font-weight:700}
.us .nav .fab{background:var(--amber);color:#12222B;border-radius:16px;margin:-18px 4px 0;padding:10px 0;box-shadow:0 4px 14px rgba(232,163,23,.4)}
.us .nav .fab.on{color:#12222B}
.us .meter{background:#0F1D24;border-radius:16px;padding:16px;color:#C9D6DB;margin-bottom:12px}
.us .digits{display:flex;gap:4px;margin:8px 0 6px}
.us .dg{width:34px;height:48px;border-radius:6px;background:#1B2E37;border:1px solid #2B4450;color:#F2B93B;display:flex;align-items:center;justify-content:center;font:700 28px ui-monospace,Menlo,Consolas,monospace}
.us .dg.dec{background:#F2B93B;color:#0F1D24;border-color:#F2B93B}
.us .dot{width:10px;height:10px;border-radius:50%;display:inline-block;flex:none}
.us .stat{font-size:22px;font-weight:700;letter-spacing:-.01em}
.us .pill{font-size:12px;padding:3px 9px;border-radius:999px;background:var(--chip);border:1px solid var(--line)}
.us .pill.ok{color:var(--teal);border-color:var(--teal)}
.us .pill.bad{color:var(--coral);border-color:var(--coral)}
.us .banner{background:var(--chip);border:1px dashed var(--amber);border-radius:12px;padding:12px;margin-bottom:12px}
.us .entry{padding:10px 0;border-bottom:1px solid var(--line)}
.us .entry:last-child{border-bottom:0}
.us .toast{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(84px + env(safe-area-inset-bottom,0px));background:var(--btn);color:var(--onbtn);padding:10px 16px;border-radius:12px;font-weight:600;z-index:9;max-width:90%}
.us .step{width:42px;height:42px;padding:0}
.us table{width:100%;border-collapse:collapse;font-size:13.5px}
.us th{font-weight:600;color:var(--mute);text-align:right;padding:6px 4px;font-size:12px}
.us th:first-child,.us td:first-child{text-align:left}
.us td{padding:9px 4px;border-top:1px solid var(--line);text-align:right}
.us .tabs{display:flex;gap:6px;margin-bottom:10px}
.us .tabs .chip{flex:1;text-align:center}
.us .bar{height:8px;border-radius:6px;background:var(--chip);overflow:hidden}
.us .bar>i{display:block;height:100%;background:var(--amber)}
`;

/* ------------------------------------------------------------------- root */
export default function App() {
  const [booting, setBooting] = useState(true);
  const [bootErr, setBootErr] = useState("");
  const [user, setUser] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [session, setSession] = useState(null);
  const [theme, setThemeState] = useState(() => lsGet("theme") || "auto");
  useEffect(() => { const r = document.documentElement; if (theme === "auto") r.removeAttribute("data-theme"); else r.setAttribute("data-theme", theme); }, [theme]);
  const setTheme = (t) => { setThemeState(t); lsSet("theme", t); };

  const signOut = useCallback(() => { authToken = null; lsSet("token", null); lsSet("session", null); setUser(null); setMemberships([]); setSession(null); }, []);
  onUnauth = signOut;
  const enter = (sess) => { lsSet("session", sess); setSession(sess); };
  const switchApt = () => { lsSet("session", null); setSession(null); };
  const saveName = async (name) => { await api("PUT", "/api/profile", { name }); await loadMe(); };
  const loadMe = async () => { const me = await api("GET", "/api/me"); setUser(me.user); setMemberships(me.memberships); return me; };

  const boot = async () => {
    setBootErr(""); setBooting(true);
    const tok = lsGet("token");
    if (tok) {
      authToken = tok;
      try {
        const me = await loadMe();
        const saved = lsGet("session");
        if (saved && me.memberships.some((m) => m.code === saved.code && m.rid === saved.rid)) setSession(saved);
        else if (me.memberships.length === 1) enter({ code: me.memberships[0].code, rid: me.memberships[0].rid });
      } catch (e) { if (e.status === 401) signOut(); else setBootErr(e.message); }
    }
    setBooting(false);
  };
  useEffect(() => { boot(); }, []);

  const onAuth = async (res, joining) => {
    authToken = res.token; lsSet("token", res.token);
    const me = await loadMe();
    if (!joining && me.memberships.length === 1) enter({ code: me.memberships[0].code, rid: me.memberships[0].rid });
  };

  return (
    <div className="us">
      <style>{CSS}</style>
      <div className="shell">
        {booting ? <div className="scroll"><p className="mute">Loading…</p></div>
          : bootErr ? <div className="scroll"><div className="card"><p>{bootErr}</p><button className="btn block" onClick={boot}>Try again</button></div></div>
          : session ? <Main session={session} user={user} memberships={memberships} onSwitch={switchApt} saveName={saveName} signOut={signOut} theme={theme} setTheme={setTheme} />
          : <Onboarding user={user} memberships={memberships} saveName={saveName} onAuth={onAuth} onEnter={async (s) => { try { await loadMe(); } catch (e) { /* list refreshes on next load */ } enter(s); }} signOut={signOut} />}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- onboarding */
function NameEditor({ value, onSave }) {
  const [v, setV] = useState(value || ""); const [msg, setMsg] = useState("");
  useEffect(() => setV(value || ""), [value]);
  const save = async () => { setMsg(""); try { await onSave(v.trim()); setMsg("Saved"); } catch (e) { setMsg(e.message); } };
  return (<div style={{ marginTop: 10 }}><label htmlFor="myname">Your name</label>
    <div className="row"><input id="myname" value={v} maxLength={40} onChange={(e) => setV(e.target.value)} placeholder="Your name" style={{ flex: 1 }} />
      <button className="btn sm" disabled={!v.trim() || v.trim() === value} onClick={save}>Save</button></div>
    {msg && <p className="mute" style={{ margin: "4px 0 0" }}>{msg}</p>}</div>);
}
function Onboarding({ user, memberships, saveName, onAuth, onEnter, signOut }) {
  const [mode, setMode] = useState("signin");
  const [step, setStep] = useState("choose");
  const [f, setF] = useState({ name: "", email: "", password: "", apt: "", rate: "8", code: "" });
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const run = async (fn) => { setErr(""); setBusy(true); try { await fn(); } catch (e) { setErr(e.message); } setBusy(false); };

  const submitAuth = (e) => {
    e.preventDefault();
    run(async () => {
      if (mode === "join") {
        const code = f.code.trim().toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error("Enter the 6-character apartment code");
        let res;
        try { res = await api("POST", "/api/auth/signup", { name: f.name, email: f.email, password: f.password }); }
        catch (e) { if (e.status === 409) res = await api("POST", "/api/auth/login", { email: f.email, password: f.password }); else throw e; }
        await onAuth(res, true);
        const r = await api("POST", `/api/apartments/${code}/join`);
        await onEnter({ code: r.code, rid: r.rid });
        return;
      }
      const res = mode === "signup"
        ? await api("POST", "/api/auth/signup", { name: f.name, email: f.email, password: f.password })
        : await api("POST", "/api/auth/login", { email: f.email, password: f.password });
      await onAuth(res);
    });
  };
  const create = (e) => { e.preventDefault(); run(async () => { const r = await api("POST", "/api/apartments", { name: f.apt, rate: Number(f.rate) || 8, appliances: DEFAULT_APPLIANCES }); await onEnter({ code: r.code, rid: r.rid }); }); };
  const lookup = (e) => { e.preventDefault(); run(async () => { const code = f.code.trim().toUpperCase(); const p = await api("GET", `/api/apartments/${code}/preview`); setPreview({ ...p, code }); }); };
  const join = () => run(async () => { const r = await api("POST", `/api/apartments/${preview.code}/join`); await onEnter({ code: r.code, rid: r.rid }); });

  const header = (
    <div className="meter" style={{ textAlign: "center" }}>
      <Zap size={28} color="#F2B93B" />
      <h1 style={{ color: "#F2F6F7", marginTop: 6 }}>UnitShare</h1>
      <div style={{ fontSize: 13.5, marginTop: 4 }}>Log what you use. Split the bill by what you used.</div>
    </div>
  );

  if (!user) {
    return (
      <div className="scroll" style={{ paddingTop: 40 }}>
        {header}
        <form className="card" onSubmit={submitAuth}>
          <h2>{mode === "signup" ? "Create your account" : mode === "join" ? "Join an apartment" : "Sign in"}</h2>
          {mode === "join" && (<><p className="mute" style={{ marginTop: 0 }}>Enter the code your roommate shared. New here? A free account is created for you. Already have one? Use the same email and password.</p><label htmlFor="jcode">Apartment code</label><input id="jcode" value={f.code} onChange={set("code")} autoCapitalize="characters" maxLength={6} style={{ textTransform: "uppercase", letterSpacing: 3 }} /></>)}
          {(mode === "signup" || mode === "join") && (<><label htmlFor="name">Your name</label><input id="name" value={f.name} onChange={set("name")} autoComplete="name" /></>)}
          <label htmlFor="email">Email</label><input id="email" type="email" value={f.email} onChange={set("email")} autoComplete="email" />
          <label htmlFor="password">Password {mode !== "signin" ? "(at least 8 characters)" : ""}</label>
          <input id="password" type="password" value={f.password} onChange={set("password")} autoComplete={mode !== "signin" ? "new-password" : "current-password"} />
          {err && <p style={{ color: "var(--coral)" }}>{err}</p>}
          <div style={{ height: 12 }} />
          <button className="btn block" type="submit" disabled={busy}>{mode === "signup" ? "Create account" : mode === "join" ? "Join apartment" : "Sign in"}</button>
          <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { setMode(mode === "signup" ? "signin" : "signup"); setErr(""); }}>
            {mode === "signin" ? "Create an account" : "I already have an account"}
          </button>
          {mode !== "join" && <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { setMode("join"); setErr(""); }}>Join with an apartment code</button>}
        </form>
      </div>
    );
  }

  return (
    <div className="scroll" style={{ paddingTop: 40 }}>
      {header}
      <div className="card">
        <div className="row between"><b>Hi, {user.name}</b><button className="btn ghost sm" onClick={signOut}>Log out</button></div>
        <NameEditor value={user.name} onSave={saveName} />
        {memberships.length > 0 && step === "choose" && (
          <>
            <label>Your apartments</label>
            <div className="chips">{memberships.map((m) => <button key={m.code} className="chip" onClick={() => onEnter({ code: m.code, rid: m.rid })}>{m.name}</button>)}</div>
          </>
        )}
      </div>
      {step === "choose" && (
        <div className="card">
          <button className="btn block" onClick={() => setStep("create")}>Create an apartment</button>
          <div style={{ height: 10 }} />
          <button className="btn ghost block" onClick={() => setStep("join")}>Join with a code</button>
        </div>
      )}
      {step === "create" && (
        <form className="card" onSubmit={create}>
          <h2>New apartment</h2>
          <label htmlFor="apt">Apartment name</label><input id="apt" value={f.apt} onChange={set("apt")} placeholder="e.g. Skyline 4B" />
          <label htmlFor="rate">Tariff per unit (₹)</label><input id="rate" value={f.rate} onChange={set("rate")} inputMode="decimal" />
          {err && <p style={{ color: "var(--coral)" }}>{err}</p>}
          <div style={{ height: 12 }} />
          <button className="btn block" type="submit" disabled={busy || !f.apt.trim()}>Create apartment</button>
          <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { setStep("choose"); setErr(""); }}>Back</button>
        </form>
      )}
      {step === "join" && (
        <form className="card" onSubmit={preview ? (e) => { e.preventDefault(); join(); } : lookup}>
          <h2>Join an apartment</h2>
          {!preview ? (
            <>
              <label htmlFor="code">Apartment code</label>
              <input id="code" value={f.code} onChange={set("code")} placeholder="6-character code" style={{ textTransform: "uppercase" }} autoCapitalize="characters" />
              {err && <p style={{ color: "var(--coral)" }}>{err}</p>}
              <div style={{ height: 12 }} />
              <button className="btn block" type="submit" disabled={busy || f.code.trim().length < 6}>Find apartment</button>
            </>
          ) : (
            <>
              <p style={{ margin: "0 0 6px" }}><b>{preview.name}</b> · {preview.residents} residents</p>
              <div className="mute">You'll join as {user.name}.</div>
              {err && <p style={{ color: "var(--coral)" }}>{err}</p>}
              <div style={{ height: 12 }} />
              <button className="btn block" type="submit" disabled={busy}>Join apartment</button>
            </>
          )}
          <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { setStep("choose"); setPreview(null); setErr(""); }}>Back</button>
        </form>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- main shell */
function Main({ session, user, memberships, onSwitch, saveName, signOut, theme, setTheme }) {
  const { code, rid } = session;
  const [tab, setTab] = useState("home");
  const [month, setMonth] = useState(monthOf(dateStr()));
  const [apt, setApt] = useState(null);
  const [logs, setLogs] = useState({});
  const [bills, setBills] = useState({});
  const [pays, setPays] = useState({});
  const [toast, setToast] = useState("");
  const [editing, setEditing] = useState(null);
  const busy = useRef(false);
  const monthRef = useRef(month);
  monthRef.current = month;

  const flash = (t) => { setToast(t); setTimeout(() => setToast(""), 1800); };

  const [offline, setOffline] = useState(false);
  const [absences, setAbsences] = useState({});
  const refresh = useCallback(async () => {
    if (busy.current) return;
    const m = monthRef.current;
    try {
      const d = await api("GET", `/api/apartments/${code}/data?months=${m},${prevMonth(m)}`);
      if (busy.current) return;
      setApt(d.apt); setLogs(d.logs); setBills(d.bills); setPays(d.pays); setAbsences(d.absences || {}); setOffline(false);
    } catch (e) {
      if (e.network) setOffline(true);
      else if (e.status === 403 || e.status === 404) onSwitch();
    }
  }, [code]);

  useEffect(() => { refresh(); const t = setInterval(refresh, 8000); return () => clearInterval(t); }, [refresh, month]);
  useEffect(() => { refresh(); }, [tab]);
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVis); window.addEventListener("online", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", onVis); };
  }, [refresh]);

  const me = apt?.residents.find((r) => r.id === rid);
  const isAdmin = apt && apt.adminId === rid;

  const guarded = async (fn) => {
    busy.current = true;
    try { return await fn(); }
    catch (e) { flash(e.message || "Couldn't save"); return null; }
    finally { busy.current = false; }
  };

  const updateMeta = (fn) => guarded(async () => {
    const cur = await api("GET", `/api/apartments/${code}/meta`);
    const saved = await api("PUT", `/api/apartments/${code}/meta`, fn(cur));
    setApt(saved);
    return saved;
  });

  const writeLogs = (ownerId, mo, fn) => guarded(async () => {
    const cur = await api("GET", `/api/apartments/${code}/logs/${mo}/${ownerId}`);
    const saved = await api("PUT", `/api/apartments/${code}/logs/${mo}/${ownerId}`, fn(cur));
    setLogs((L) => ({ ...L, [mo]: { ...(L[mo] || {}), [ownerId]: saved } }));
    return saved;
  });

  const saveEntries = async (list, replaceOf) => {
    if (replaceOf) await writeLogs(replaceOf.rid, monthOf(replaceOf.date), (c) => c.filter((e) => e.id !== replaceOf.id));
    const byMonth = {};
    list.forEach((e) => { (byMonth[monthOf(e.date)] ||= []).push(e); });
    for (const mo of Object.keys(byMonth)) await writeLogs(rid, mo, (c) => [...c, ...byMonth[mo]]);
  };
  const deleteEntry = async (e) => { await writeLogs(e.rid, monthOf(e.date), (c) => c.filter((x) => x.id !== e.id)); flash("Entry deleted"); };

  /* derived data */
  const residents = apt?.residents || [];
  const apById = useMemo(() => Object.fromEntries((apt?.appliances || []).map((a) => [a.id, a])), [apt]);
  const rate = apt?.tariff?.rate || 0;

  const compute = useCallback((mo, maxDay) => {
    const perRes = {}, perApp = {}, daily = {}, mine = {}, entries = [];
    residents.forEach((r) => (perRes[r.id] = 0));
    residents.forEach((r) => {
      (logs[mo]?.[r.id] || []).forEach((e) => {
        if (maxDay && Number(e.date.slice(8)) > maxDay) return;
        entries.push(e);
        const al = allocate(e, apById[e.aid], residents);
        Object.entries(al).forEach(([id, k]) => {
          perRes[id] = (perRes[id] || 0) + k;
          perApp[e.aname] = perApp[e.aname] || {};
          perApp[e.aname][id] = (perApp[e.aname][id] || 0) + k;
          daily[e.date] = (daily[e.date] || 0) + k;
          if (id === rid) mine[e.date] = (mine[e.date] || 0) + k;
        });
      });
    });
    const total = Object.values(perRes).reduce((a, b) => a + b, 0);
    return { perRes, perApp, daily, mine, entries, total };
  }, [logs, residents, apById, rid]);

  const cur = useMemo(() => compute(month), [compute, month]);
  const today = dateStr();
  const prevCmpDay = month === monthOf(today) ? Number(today.slice(8)) : 31;
  const prev = useMemo(() => compute(prevMonth(month), prevCmpDay), [compute, month, prevCmpDay]);

  if (!apt || !me) return <div className="scroll"><p className="mute">Loading your apartment…</p></div>;

  const X = {
    apt, me, rid, code, isAdmin, residents, apById, rate, month, setMonth, absences, tab, logs, bills, pays, setPays, cur, prev, compute,
    today, saveEntries, deleteEntry, updateMeta, flash, setTab, editing, setEditing, refresh, theme, setTheme, signOut, saveName, switchApt: onSwitch, memberships, busy, guarded,
  };

  const tabs = [["home", Home, "Home"], ["log", PlusCircle, "Log"], ["history", HistoryIcon, "History"], ["bills", Receipt, "Bills"], ["profile", User, "Profile"]];
  return (
    <>
      <div className="scroll">
        {offline && (
          <div className="banner">
            <b>Can't reach the server.</b>
            <div className="mute">Showing the last data loaded. Changes won't save until you're back online.</div>
          </div>
        )}
        {tab === "home" && <HomeTab X={X} />}
        {tab === "log" && <LogTab X={X} />}
        {tab === "history" && <HistoryTab X={X} />}
        {tab === "bills" && <BillsTab X={X} />}
        {tab === "profile" && <ProfileTab X={X} />}
      </div>
      {toast && <div className="toast">{toast}</div>}
      <div className="nav">
        {tabs.map(([id, Icon, label]) => (
          <button key={id} className={(tab === id ? "on " : "") + (id === "log" ? "fab" : "")} onClick={() => { if (id !== "log") setEditing(null); setTab(id); }}>
            <Icon size={id === "log" ? 24 : 21} /> {label}
          </button>
        ))}
      </div>
    </>
  );
}

function MonthPicker({ X }) {
  const isNow = X.month === monthOf(X.today);
  return (
    <div className="row" style={{ gap: 6 }}>
      <button className="btn ghost sm" onClick={() => X.setMonth(prevMonth(X.month))}>‹</button>
      <b style={{ minWidth: 78, textAlign: "center" }}>{monthLabel(X.month)}</b>
      <button className="btn ghost sm" disabled={isNow} onClick={() => X.setMonth(nextMonth(X.month))}>›</button>
    </div>
  );
}

/* -------------------------------------------------------------------- home */
function HomeTab({ X }) {
  const { cur, prev, residents, me, rid, rate, month, bills, today } = X;
  const [appScope, setAppScope] = useState("mine");
  const bill = bills[month];
  const split = bill ? splitBill(bill, cur.perRes, residents) : null;
  const myUnits = cur.perRes[rid] || 0;
  const myCost = split ? split.rows[rid]?.share : myUnits * rate;
  const todayMine = cur.mine[today] || 0;
  const todayAll = cur.daily[today] || 0;
  const loggedToday = X.cur.entries.some((e) => e.rid === rid && e.date === today);

  const pie = residents.map((r) => ({ name: r.name, value: r2(cur.perRes[r.id] || 0), color: r.color })).filter((d) => d.value > 0);
  const [y, mo] = month.split("-").map(Number);
  const nDays = new Date(y, mo, 0).getDate();
  const line = Array.from({ length: nDays }, (_, i) => {
    const d = `${month}-${pad(i + 1)}`;
    return { d: i + 1, Apartment: r2(cur.daily[d] || 0), You: r2(cur.mine[d] || 0) };
  });
  const appRows = Object.entries(cur.perApp)
    .map(([name, byR]) => ({ name, kwh: r2(appScope === "mine" ? byR[rid] || 0 : Object.values(byR).reduce((a, b) => a + b, 0)) }))
    .filter((r) => r.kwh > 0).sort((a, b) => b.kwh - a.kwh).slice(0, 6);
  const resBars = residents.map((r) => ({ name: r.name, kwh: r2(cur.perRes[r.id] || 0), color: r.color }));

  /* insights: only from recorded data */
  const insights = [];
  const myApp = Object.entries(cur.perApp).map(([n, b]) => [n, b[rid] || 0]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (myUnits > 0 && myApp[0]) insights.push(`${myApp[0][0]} accounts for ${Math.round((myApp[0][1] / myUnits) * 100)}% of your logged consumption in ${monthLabel(month)}.`);
  if (myUnits > 0 && myApp[0]) {
    const ap = X.apt.appliances.find((a) => a.name === myApp[0][0]);
    if (ap && ap.watts >= 1000) insights.push(`Each hour less of ${ap.name} (${ap.watts} W) saves about ${(ap.watts / 1000).toFixed(1)} units, roughly ${money((ap.watts / 1000) * rate)} at your tariff.`);
  }
  const prevMine = prev.perRes[rid] || 0;
  if (prevMine > 0 && myUnits > 0) {
    const ch = Math.round(((myUnits - prevMine) / prevMine) * 100);
    insights.push(`Your consumption is ${Math.abs(ch)}% ${ch >= 0 ? "higher" : "lower"} than ${monthLabel(prevMonth(month))}${month === monthOf(today) ? " over the same days" : ""}.`);
  }
  if (prev.total > 0 && cur.total > 0) {
    const diff = cur.total - prev.total;
    insights.push(`Apartment logged units are ${fmtU(Math.abs(diff))} ${diff >= 0 ? "higher" : "lower"} than ${monthLabel(prevMonth(month))}${month === monthOf(today) ? " over the same days" : ""}.`);
  }
  const topApt = Object.entries(cur.perApp).map(([n, b]) => [n, Object.values(b).reduce((a, c) => a + c, 0)]).sort((a, b) => b[1] - a[1])[0];
  if (topApt) insights.push(`${topApt[0]} is the apartment's highest-consuming appliance this month (${fmtU(topApt[1])} units).`);

  const digits = cur.total.toFixed(1).padStart(6, "0").split("");

  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <div><h1>Hi, {me.name}</h1><div className="mute">{X.apt.name}</div></div>
        <MonthPicker X={X} />
      </div>

      <div className="meter">
        <div style={{ fontSize: 13 }}>Apartment · units logged in {monthLabel(month)}</div>
        <div className="digits">
          {digits.map((c, i) => c === "." ? <div key={i} style={{ alignSelf: "flex-end", fontSize: 28, color: "#F2B93B" }}>.</div>
            : <div key={i} className={"dg" + (i === digits.length - 1 ? " dec" : "")}>{c}</div>)}
        </div>
        {split ? (
          <div className="row" style={{ gap: 18, fontSize: 13, flexWrap: "wrap" }}>
            <span>Meter {fmtU(split.M)}</span><span>Logged {fmtU(split.T)}</span><span>Unaccounted {fmtU(split.U)}</span>
          </div>
        ) : <div style={{ fontSize: 13 }}>Cost at ₹{rate}/unit: {money(cur.total * rate)}</div>}
      </div>

      {!loggedToday && month === monthOf(today) && (
        <div className="banner">
          <b>Nothing logged today.</b>
          <div className="mute" style={{ margin: "2px 0 8px" }}>Add what you've used so your share stays accurate.</div>
          <button className="btn sm" onClick={() => X.setTab("log")}>Log usage</button>
        </div>
      )}
      {loggedToday && <button className="btn block" style={{ marginBottom: 12 }} onClick={() => X.setTab("log")}><PlusCircle size={18} /> Log usage</button>}

      <CurrentCycleCard X={X} />

      <div className="grid2">
        <div className="card"><div className="mute">You today</div><div className="stat">{fmtU(todayMine)} <span className="mute">units</span></div><div className="mute">Apartment {fmtU(todayAll)}</div></div>
        <div className="card"><div className="mute">You this month</div><div className="stat">{fmtU(myUnits)} <span className="mute">units</span></div><div className="mute">{cur.total > 0 ? Math.round((myUnits / cur.total) * 100) : 0}% of apartment</div></div>
      </div>
      <div className="card">
        <div className="mute">{split ? `Your bill share · ${monthLabel(month)}` : "Estimated cost so far (before the bill)"}</div>
        <div className="stat">{money(myCost || 0)}</div>
      </div>

      <div className="card">
        <h2>Who used what</h2>
        {pie.length === 0 ? <p className="mute">No usage logged for {monthLabel(month)} yet.</p> : (
          <>
            <Donut data={pie} />
            <div className="chips" style={{ justifyContent: "center" }}>
              {resBars.map((r) => <span key={r.name} className="row" style={{ gap: 5, fontSize: 13 }}><i className="dot" style={{ background: r.color }} />{r.name} {fmtU(r.kwh)}</span>)}
            </div>
            <div style={{ marginTop: 10 }}><Bars data={resBars.map((r) => ({ label: r.name, value: r.kwh, color: r.color }))} /></div>
          </>
        )}
      </div>

      <div className="card">
        <h2>Daily units</h2>
        <Lines data={line} keys={[["Apartment", "#0E7C7B"], ["You", "#E8A317"]]} />
      </div>

      <div className="card">
        <div className="row between"><h2>Top appliances</h2>
          <div className="row" style={{ gap: 5 }}>
            <button className={"chip" + (appScope === "mine" ? " on" : "")} onClick={() => setAppScope("mine")}>You</button>
            <button className={"chip" + (appScope === "all" ? " on" : "")} onClick={() => setAppScope("all")}>Apartment</button></div></div>
        {appRows.length === 0 ? <p className="mute">Nothing to show yet.</p> : appRows.map((r) => (
          <div key={r.name} style={{ marginBottom: 9 }}>
            <div className="row between"><span>{r.name}</span><span className="mute">{fmtU(r.kwh)} units · {money(r.kwh * rate)}</span></div>
            <div className="bar"><i style={{ width: `${(r.kwh / appRows[0].kwh) * 100}%` }} /></div>
          </div>
        ))}
      </div>

      {insights.length > 0 && (
        <div className="card"><h2>Insights</h2>{insights.map((t, i) => <p key={i} style={{ margin: "0 0 8px" }}>{t}</p>)}</div>
      )}
    </>
  );
}

/* --------------------------------------------------------------------- log */
function LogTab({ X }) {
  const { apt, rid, residents, today, editing, rate } = X;
  const blank = { aid: "", h: 0, m: 30, qty: 1, date: today, start: "", note: "", with: [] };
  const [f, setF] = useState(editing ? { aid: editing.aid, h: Math.floor(editing.mins / 60), m: editing.mins % 60, qty: editing.qty, date: editing.date, start: editing.start || "", note: editing.note || "", with: editing.with || [] } : blank);
  const [cart, setCart] = useState([]);
  const [custom, setCustom] = useState(null);
  const ap = apt.appliances.find((a) => a.id === f.aid);
  const mins = Number(f.h) * 60 + Number(f.m);
  const k = ap ? kwhOf(ap.watts, mins, f.qty) : 0;

  const mine = X.compute(X.month).entries.filter((e) => e.rid === rid);
  const freq = {};
  Object.values(X.logs).forEach((byR) => (byR[rid] || []).forEach((e) => { freq[e.aid] = (freq[e.aid] || 0) + 1; }));
  const sorted = apt.appliances.filter((a) => a.tracked !== false).sort((a, b) => (freq[b.id] || 0) - (freq[a.id] || 0));
  const recent = [];
  [...Object.values(X.logs).flatMap((byR) => byR[rid] || [])].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)).forEach((e) => {
    if (recent.length < 5 && !recent.some((r) => r.aid === e.aid && r.mins === e.mins)) recent.push(e);
  });

  const build = () => ({
    id: uid(), rid, aid: ap.id, aname: ap.name, watts: ap.watts, qty: Number(f.qty) || 1, mins,
    date: f.date, start: f.start, note: f.note.trim(), scope: ap.scope, with: f.with,
  });
  const valid = ap && mins > 0;

  const addAnother = () => { if (!valid) return; setCart([...cart, build()]); setF({ ...blank, date: f.date }); };
  const save = async () => {
    const list = [...cart]; if (valid) list.push(build());
    if (!list.length) return;
    if (editing) { list[list.length - 1].id = editing.id; }
    await X.saveEntries(list, editing);
    X.flash(list.length > 1 ? `${list.length} entries saved` : "Saved");
    X.setEditing(null); setCart([]); setF(blank);
    if (editing) X.setTab("history");
  };
  const repeat = async (e) => {
    await X.saveEntries([{ ...e, id: uid(), rid, date: today }]);
    X.flash(`${e.aname} · ${durLabel(e.mins)} logged`);
  };
  const addCustom = async () => {
    if (!custom.name.trim() || !(Number(custom.watts) > 0)) return;
    const a = { id: uid(), name: custom.name.trim(), category: "Custom", watts: Number(custom.watts), scope: custom.scope, brand: "", count: 1, alloc: custom.scope === "common" ? "equal" : "assigned", custom: {} };
    await X.updateMeta((c) => ({ ...c, appliances: [...c.appliances, a] }));
    setF({ ...f, aid: a.id }); setCustom(null);
  };

  return (
    <>
      <h1 style={{ marginBottom: 12 }}>{editing ? "Edit entry" : "Log usage"}</h1>

      {!editing && recent.length > 0 && (
        <div className="card">
          <h2>Repeat for today</h2>
          <div className="chips">{recent.map((e) => <button key={e.id} className="chip" onClick={() => repeat(e)}><Repeat size={12} style={{ verticalAlign: -1 }} /> {e.aname} · {durLabel(e.mins)}</button>)}</div>
        </div>
      )}

      <div className="card">
        <h2>Appliance</h2>
        <div className="chips">
          {sorted.map((a) => <button key={a.id} className={"chip" + (f.aid === a.id ? " on" : "")} onClick={() => setF({ ...f, aid: a.id })}>{a.name}</button>)}
          <button className="chip" onClick={() => setCustom({ name: "", watts: "", scope: "personal" })}>+ Custom</button>
        </div>
        {custom && (
          <div style={{ marginTop: 10 }}>
            <label>Name</label><input value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
            <label>Power (watts)</label><input inputMode="numeric" value={custom.watts} onChange={(e) => setCustom({ ...custom, watts: e.target.value })} />
            <label>Used by</label>
            <div className="chips">{["personal", "shared", "common"].map((s) => <button key={s} className={"chip" + (custom.scope === s ? " on" : "")} onClick={() => setCustom({ ...custom, scope: s })}>{s}</button>)}</div>
            <div className="row" style={{ marginTop: 10 }}><button className="btn sm" onClick={addCustom}>Add appliance</button><button className="btn ghost sm" onClick={() => setCustom(null)}>Cancel</button></div>
          </div>
        )}
      </div>

      {ap && (
        <div className="card">
          <h2>{ap.name} <span className="mute">· {ap.watts} W · {ap.scope}</span></h2>
          <div className="chips" style={{ marginBottom: 8 }}>
            {[[0, 5], [0, 15], [0, 30], [1, 0], [2, 0], [8, 0]].map(([h, m]) => <button key={`${h}${m}`} className={"chip" + (Number(f.h) === h && Number(f.m) === m ? " on" : "")} onClick={() => setF({ ...f, h, m })}>{durLabel(h * 60 + m)}</button>)}
          </div>
          <div className="grid2">
            <div><label>Hours</label><input inputMode="numeric" value={f.h} onChange={(e) => setF({ ...f, h: Math.max(0, parseInt(e.target.value) || 0) })} /></div>
            <div><label>Minutes</label><input inputMode="numeric" value={f.m} onChange={(e) => setF({ ...f, m: Math.min(59, Math.max(0, parseInt(e.target.value) || 0)) })} /></div>
          </div>
          <label>Number of appliances</label>
          <div className="row">
            <button className="btn ghost step" onClick={() => setF({ ...f, qty: Math.max(1, f.qty - 1) })}><Minus size={16} /></button>
            <b style={{ minWidth: 24, textAlign: "center" }}>{f.qty}</b>
            <button className="btn ghost step" onClick={() => setF({ ...f, qty: f.qty + 1 })}><Plus size={16} /></button>
          </div>
          <div className="grid2">
            <div><label>Date</label><input type="date" value={f.date} max={today} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
            <div><label>Start time (optional)</label><input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></div>
          </div>
          {ap.scope !== "personal" && (
            <>
              <label>Shared with (optional, splits this entry between the people you pick)</label>
              <div className="chips">
                {residents.map((r) => <button key={r.id} className={"chip" + (f.with.includes(r.id) ? " on" : "")}
                  onClick={() => setF({ ...f, with: f.with.includes(r.id) ? f.with.filter((x) => x !== r.id) : [...f.with, r.id] })}>{r.name}</button>)}
              </div>
            </>
          )}
          <label>Note (optional)</label><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          <div className="row between" style={{ marginTop: 14 }}>
            <div><div className="stat">{k.toFixed(3)} <span className="mute">kWh</span></div><div className="mute">{ap.watts} W × {durLabel(mins)} × {f.qty} · {money(k * rate)}</div></div>
          </div>
        </div>
      )}

      {cart.length > 0 && (
        <div className="card"><h2>In this submission</h2>
          {cart.map((c, i) => (
            <div key={c.id} className="row between entry"><span>{c.aname} · {durLabel(c.mins)}{c.qty > 1 ? ` × ${c.qty}` : ""}</span>
              <button className="btn ghost sm" onClick={() => setCart(cart.filter((_, j) => j !== i))}><XIcon size={14} /></button></div>
          ))}
        </div>
      )}

      <div className="row">
        {!editing && <button className="btn ghost" style={{ flex: 1 }} disabled={!valid} onClick={addAnother}>Add another</button>}
        <button className="btn" style={{ flex: 2 }} disabled={!valid && !cart.length} onClick={save}>{editing ? "Save changes" : cart.length ? `Save ${cart.length + (valid ? 1 : 0)} entries` : "Save usage"}</button>
      </div>
      {editing && <button className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { X.setEditing(null); X.setTab("history"); }}>Cancel</button>}
    </>
  );
}

/* ----------------------------------------------------------------- history */
function HistoryTab({ X }) {
  const { cur, rid, isAdmin, residents, rate, today, month } = X;
  const [who, setWho] = useState("mine");
  const [range, setRange] = useState("month");
  const [open, setOpen] = useState(null);

  let entries = cur.entries.filter((e) => who === "all" || e.rid === rid);
  if (range === "day") entries = entries.filter((e) => e.date === today);
  if (range === "week") { const d = new Date(); d.setDate(d.getDate() - 6); const from = dateStr(d); entries = entries.filter((e) => e.date >= from); }
  const groups = {};
  entries.forEach((e) => (groups[e.date] ||= []).push(e));
  const dates = Object.keys(groups).sort().reverse();
  const total = entries.reduce((s, e) => s + kwhOf(e.watts, e.mins, e.qty), 0);
  const nameOf = (id) => residents.find((r) => r.id === id);

  return (
    <>
      <div className="row between" style={{ marginBottom: 10 }}><h1>History</h1><MonthPicker X={X} /></div>
      <div className="tabs">{[["mine", "Mine"], ["all", "Everyone"]].map(([v, l]) => <button key={v} className={"chip" + (who === v ? " on" : "")} onClick={() => setWho(v)}>{l}</button>)}</div>
      <div className="tabs">{[["day", "Today"], ["week", "7 days"], ["month", "Month"]].map(([v, l]) => <button key={v} className={"chip" + (range === v ? " on" : "")} onClick={() => setRange(v)}>{l}</button>)}</div>
      <div className="card row between"><span className="mute">{entries.length} entries</span><b>{fmtU(total)} units · {money(total * rate)}</b></div>

      {dates.length === 0 && <div className="card"><p className="mute" style={{ margin: 0 }}>No entries for this view.</p></div>}
      {dates.map((d) => (
        <div className="card" key={d}>
          <div className="row between"><b>{dayLabel(d)}</b><span className="mute">{fmtU(groups[d].reduce((s, e) => s + kwhOf(e.watts, e.mins, e.qty), 0))} units</span></div>
          {groups[d].map((e) => {
            const owner = nameOf(e.rid); const can = e.rid === rid || isAdmin;
            return (
              <div key={e.id} className="entry">
                <div className="row between" onClick={() => setOpen(open === e.id ? null : e.id)} style={{ cursor: "pointer" }}>
                  <div className="row"><i className="dot" style={{ background: owner?.color }} />
                    <div><div>{e.aname}{e.qty > 1 ? ` × ${e.qty}` : ""}</div><div className="mute">{owner?.name} · {durLabel(e.mins)}{e.start ? ` · ${e.start}` : ""}{e.note ? ` · ${e.note}` : ""}</div></div></div>
                  <div style={{ textAlign: "right" }}><b>{kwhOf(e.watts, e.mins, e.qty).toFixed(2)}</b><div className="mute">{money(kwhOf(e.watts, e.mins, e.qty) * rate)}</div></div>
                </div>
                {open === e.id && can && (
                  <div className="row" style={{ marginTop: 8 }}>
                    {e.rid === rid && <button className="btn ghost sm" onClick={() => { X.saveEntries([{ ...e, id: uid(), date: today }]); X.flash("Repeated for today"); }}><Repeat size={14} /> Repeat</button>}
                    {e.rid === rid && <button className="btn ghost sm" onClick={() => { X.setEditing(e); X.setTab("log"); }}><Pencil size={14} /> Edit</button>}
                    <button className="btn danger sm" onClick={() => X.deleteEntry(e)}><Trash2 size={14} /> Delete</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------- bills */
function MonthlyBills({ X }) {
  const { month, bills, residents, cur, isAdmin, rid, code, pays, apt } = X;
  const bill = bills[month];
  const blank = { amount: "", meterUnits: "", fixed: "", billDate: "", dueDate: "", method: "consumption", unacc: "equal", note: "" };
  const [bf, setBf] = useState(bill || blank);
  const [payFor, setPayFor] = useState(null);
  const [pf, setPf] = useState({ method: "UPI", ref: "" });
  useEffect(() => { setBf(bills[month] || blank); }, [month, bills[month]?.amount, bills[month]?.method, bills[month]?.unacc]);

  const saveBill = async () => {
    if (!(Number(bf.amount) > 0)) return;
    const b = { ...bf, month, amount: Number(bf.amount), meterUnits: Number(bf.meterUnits) || 0, fixed: Number(bf.fixed) || 0 };
    const ok = await X.guarded(() => api("PUT", `/api/apartments/${code}/bills/${month}`, b));
    if (!ok) return;
    await X.refresh();
    X.flash("Bill saved");
  };

  const split = bill ? splitBill(bill, cur.perRes, residents) : null;
  const myPays = pays[month] || {};
  const paidTotal = split ? residents.reduce((s, r) => s + (myPays[r.id]?.paid ? split.rows[r.id].share : 0), 0) : 0;
  const outstanding = split ? Object.values(split.rows).reduce((s, r) => s + r.share, 0) - paidTotal : 0;

  const setPay = async (id, val) => {
    const saved = await X.guarded(() => api("PUT", `/api/apartments/${code}/pays/${month}/${id}`, val));
    if (!saved) return;
    X.setPays((P) => ({ ...P, [month]: { ...(P[month] || {}), [id]: saved } }));
    setPayFor(null); setPf({ method: "UPI", ref: "" });
  };

  const exportCsv = () => {
    if (!split) return;
    const rows = [["Resident", "Logged units", "Units incl. unaccounted", "Share (INR)", "Status", "Method", "Reference"]];
    residents.forEach((r) => { const p = myPays[r.id]; const x = split.rows[r.id]; rows.push([r.name, x.logged.toFixed(2), x.units.toFixed(2), x.share.toFixed(2), p?.paid ? "Paid" : "Pending", p?.method || "", p?.ref || ""]); });
    rows.push([]); rows.push(["Month", month]); rows.push(["Bill amount", bill.amount]); rows.push(["Meter units", split.M.toFixed(2)]); rows.push(["Logged units", split.T.toFixed(2)]); rows.push(["Unaccounted units", split.U.toFixed(2)]);
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    if (globalThis.__US_DL__) { globalThis.__US_DL__(`${apt.name}-${month}-bill.csv`.replace(/\s+/g, "-"), csv); return; }
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url; link.download = `${apt.name}-${month}-bill.csv`.replace(/\s+/g, "-");
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    X.flash("Report saved");
  };

  const remind = async () => {
    const lines = residents.filter((r) => !myPays[r.id]?.paid).map((r) => `${r.name}: ${money(split.rows[r.id].share)}`);
    const text = `Electricity bill ${monthLabel(month)} is due${bill.dueDate ? ` by ${bill.dueDate}` : ""}.\n${lines.join("\n")}`;
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); X.flash("Reminder copied"); } } catch { /* cancelled */ }
  };

  const history = Object.values(bills).sort((a, b) => a.month.localeCompare(b.month)).map((b) => ({ m: monthLabel(b.month), amount: b.amount }));
  const F = (k) => (e) => setBf({ ...bf, [k]: e.target.value });

  return (
    <>
      <div className="row between" style={{ marginBottom: 10 }}><h1>Bills</h1><MonthPicker X={X} /></div>

      {isAdmin && (
        <div className="card">
          <h2>{bill ? "Edit" : "Enter"} bill for {monthLabel(month)}</h2>
          <div className="grid2">
            <div><label>Total amount (₹)</label><input inputMode="decimal" value={bf.amount} onChange={F("amount")} /></div>
            <div><label>Meter units</label><input inputMode="decimal" value={bf.meterUnits} onChange={F("meterUnits")} /></div>
            <div><label>Fixed charges (₹)</label><input inputMode="decimal" value={bf.fixed} onChange={F("fixed")} /></div>
            <div><label>Due date</label><input type="date" value={bf.dueDate} onChange={F("dueDate")} /></div>
          </div>
          <label>Split method</label>
          <div className="chips">{[["consumption", "By consumption"], ["equal", "Equal"], ["hybrid", "Hybrid"]].map(([v, l]) => <button key={v} className={"chip" + (bf.method === v ? " on" : "")} onClick={() => setBf({ ...bf, method: v })}>{l}</button>)}</div>
          {bf.method === "hybrid" && <div className="mute" style={{ marginTop: 4 }}>Fixed charges split equally; the rest by consumption.</div>}
          <label>Unaccounted units (meter minus logged)</label>
          <div className="chips">{[["equal", "Share equally"], ["proportional", "In proportion to logged"]].map(([v, l]) => <button key={v} className={"chip" + (bf.unacc === v ? " on" : "")} onClick={() => setBf({ ...bf, unacc: v })}>{l}</button>)}</div>
          <button className="btn block" style={{ marginTop: 14 }} disabled={!(Number(bf.amount) > 0)} onClick={saveBill}>Save bill</button>
        </div>
      )}

      {!bill && !isAdmin && <div className="card"><p className="mute" style={{ margin: 0 }}>The admin hasn't entered the bill for {monthLabel(month)} yet.</p></div>}

      {split && (
        <>
          <div className="card">
            <h2>Reconciliation</h2>
            <div className="grid2">
              <div><div className="mute">Meter</div><div className="stat">{fmtU(split.M)}</div></div>
              <div><div className="mute">Logged</div><div className="stat">{fmtU(split.T)}</div></div>
            </div>
            <p style={{ margin: "8px 0 0" }}>Unaccounted / common: <b>{fmtU(split.U)} units</b>, shared {bill.unacc === "proportional" ? "in proportion to logged units" : "equally"}.</p>
            {split.over && <p style={{ color: "var(--coral)", margin: "8px 0 0" }}>Logged units are higher than the meter reading. Check for duplicate or overestimated entries; shares use logged units only.</p>}
          </div>

          <div className="card">
            <div className="row between"><h2>Each person's share</h2><span className="pill">{bill.method === "equal" ? "Equal" : bill.method === "hybrid" ? "Hybrid" : "By consumption"}</span></div>
            <table>
              <thead><tr><th>Resident</th><th>Units</th><th>Share</th><th /></tr></thead>
              <tbody>
                {residents.map((r) => {
                  const x = split.rows[r.id]; const p = myPays[r.id];
                  return (
                    <tr key={r.id}>
                      <td><i className="dot" style={{ background: r.color, marginRight: 6 }} />{r.name}</td>
                      <td>{fmtU(x.units)}</td>
                      <td><b>{money(x.share)}</b></td>
                      <td>{p?.paid ? <span className="pill ok">Paid</span> : <span className="pill bad">Due</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="row between" style={{ marginTop: 10 }}><span className="mute">Outstanding</span><b>{money(outstanding)}</b></div>
          </div>

          <div className="card">
            <h2>Payments</h2>
            {residents.filter((r) => r.id === rid || isAdmin).map((r) => {
              const p = myPays[r.id]; const x = split.rows[r.id];
              return (
                <div key={r.id} className="entry">
                  <div className="row between"><span>{r.name} · {money(x.share)}</span>
                    {p?.paid ? <span className="mute">{p.method}{p.ref ? ` · ${p.ref}` : ""}</span> : null}</div>
                  {p?.paid ? (
                    (isAdmin || r.id === rid) && <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setPay(r.id, { paid: false })}>Undo</button>
                  ) : payFor === r.id ? (
                    <div style={{ marginTop: 6 }}>
                      <div className="chips">{["UPI", "Cash"].map((m) => <button key={m} className={"chip" + (pf.method === m ? " on" : "")} onClick={() => setPf({ ...pf, method: m })}>{m}</button>)}</div>
                      <label>Reference (optional)</label><input value={pf.ref} onChange={(e) => setPf({ ...pf, ref: e.target.value })} placeholder="UPI transaction ID or note" />
                      <div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => setPay(r.id, { paid: true, method: pf.method, ref: pf.ref, by: rid, ts: Date.now() })}><Check size={14} /> Confirm paid</button><button className="btn ghost sm" onClick={() => setPayFor(null)}>Cancel</button></div>
                    </div>
                  ) : <button className="btn sm" style={{ marginTop: 6 }} onClick={() => setPayFor(r.id)}>Mark as paid</button>}
                </div>
              );
            })}
            {isAdmin && outstanding > 0 && <button className="btn ghost block" style={{ marginTop: 10 }} onClick={remind}><Share2 size={16} /> Send reminder</button>}
          </div>

          <button className="btn ghost block" style={{ marginBottom: 12 }} onClick={exportCsv}><Download size={16} /> Export report (CSV)</button>
        </>
      )}

      {history.length > 0 && (
        <div className="card"><h2>Bill history</h2>
          <Bars asMoney data={history.map((h) => ({ label: h.m, value: h.amount, color: "#E8A317" }))} />
        </div>
      )}
    </>
  );
}

/* ----------------------------------------------------------------- profile */
function ProfileTab({ X }) {
  const { apt, me, isAdmin, residents, code, rate } = X;
  const [rateIn, setRateIn] = useState(String(rate));
  const [edit, setEdit] = useState(null);
  const link = `Join "${apt.name}" on UnitShare at ${window.location.origin} with code ${code}`;

  const share = async () => {
    try { if (navigator.share) await navigator.share({ text: link }); else { await navigator.clipboard.writeText(link); X.flash("Invite copied"); } } catch { /* cancelled */ }
  };
  const saveRate = () => X.updateMeta((c) => ({ ...c, tariff: { ...c.tariff, rate: Number(rateIn) || c.tariff.rate } })).then(() => X.flash("Tariff saved"));
  const removeRes = (id) => X.updateMeta((c) => ({ ...c, residents: c.residents.filter((r) => r.id !== id) }));
  const saveAp = async (a) => { await X.updateMeta((c) => ({ ...c, appliances: c.appliances.map((x) => (x.id === a.id ? a : x)) })); setEdit(null); X.flash("Appliance updated"); };
  const delAp = async (id) => { await X.updateMeta((c) => ({ ...c, appliances: c.appliances.filter((x) => x.id !== id) })); setEdit(null); };

  return (
    <>
      <h1 style={{ marginBottom: 12 }}>Profile</h1>
      <div className="card">
        <div className="row"><i className="dot" style={{ background: me.color, width: 14, height: 14 }} /><b>{me.name}</b><span className="pill">{isAdmin ? "Admin" : "Resident"}</span></div>
        <div className="mute" style={{ marginTop: 4 }}>{apt.name}</div>
      </div>

      <div className="card">
        <h2>Invite residents</h2>
        <div className="stat" style={{ letterSpacing: ".12em", fontFamily: "ui-monospace,Menlo,monospace" }}>{code}</div>
        <div className="mute" style={{ margin: "4px 0 10px" }}>Share this code. Roommates create an account, then tap "Join with a code".</div>
        <button className="btn block" onClick={share}><Share2 size={16} /> Share invite</button>
      </div>

      <div className="card">
        <h2>Residents ({residents.length})</h2>
        {residents.map((r) => (
          <div key={r.id} className="row between entry"><span className="row"><i className="dot" style={{ background: r.color }} />{r.name}{r.id === apt.adminId ? <span className="pill">Admin</span> : null}</span>
            {isAdmin && r.id !== apt.adminId && <button className="btn danger sm" onClick={() => removeRes(r.id)}>Remove</button>}</div>
        ))}
      </div>

      <div className="card">
        <h2>Appearance</h2>
        <div className="chips">{[["auto", "System"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => <button key={v} className={"chip" + (X.theme === v ? " on" : "")} onClick={() => X.setTheme(v)}>{v === "light" ? <Sun size={12} /> : v === "dark" ? <Moon size={12} /> : null} {l}</button>)}</div>
      </div>

      {isAdmin && (
        <>
          <div className="card">
            <h2>Tariff</h2>
            <label>Price per unit (₹)</label>
            <div className="row"><input inputMode="decimal" value={rateIn} onChange={(e) => setRateIn(e.target.value)} /><button className="btn" onClick={saveRate}>Save</button></div>
          </div>

          <div className="card">
            <h2>Appliances</h2>
            {apt.appliances.map((a) => (
              <div key={a.id} className="entry">
                <div className="row between" onClick={() => setEdit(edit?.id === a.id ? null : { ...a })} style={{ cursor: "pointer" }}>
                  <span>{a.name}</span><span className="mute">{a.watts} W · {a.scope}{a.scope !== "personal" ? ` · ${a.alloc}` : ""}</span></div>
                {edit?.id === a.id && (
                  <div style={{ marginTop: 6 }}>
                    <div className="grid2">
                      <div><label>Watts</label><input inputMode="numeric" value={edit.watts} onChange={(e) => setEdit({ ...edit, watts: Number(e.target.value) || 0 })} /></div>
                      <div><label>Brand / model</label><input value={edit.brand} onChange={(e) => setEdit({ ...edit, brand: e.target.value })} /></div>
                    </div>
                    <label>Logged by residents?</label>
                    <div className="chips">{[[true, "Tracked (logged)"], [false, "Untracked (baseline)"]].map(([v, l]) => <button key={l} className={"chip" + ((edit.tracked !== false) === v ? " on" : "")} onClick={() => setEdit({ ...edit, tracked: v })}>{l}</button>)}</div>
                    <label>Used by</label>
                    <div className="chips">{["personal", "shared", "common"].map((s) => <button key={s} className={"chip" + (edit.scope === s ? " on" : "")} onClick={() => setEdit({ ...edit, scope: s, alloc: s === "common" ? "equal" : edit.alloc === "equal" && s === "personal" ? "assigned" : edit.alloc })}>{s}</button>)}</div>
                    {edit.scope !== "personal" && (
                      <>
                        <label>Who pays for it</label>
                        <div className="chips">{[["assigned", "Person who logged it"], ["equal", "Split equally"], ["custom", "Custom %"]].map(([v, l]) => <button key={v} className={"chip" + (edit.alloc === v ? " on" : "")} onClick={() => setEdit({ ...edit, alloc: v })}>{l}</button>)}</div>
                        {edit.alloc === "custom" && residents.map((r) => (
                          <div key={r.id} className="row" style={{ marginTop: 6 }}><span style={{ flex: 1 }}>{r.name}</span>
                            <input style={{ width: 90 }} inputMode="numeric" value={edit.custom?.[r.id] ?? ""} placeholder="%" onChange={(e) => setEdit({ ...edit, custom: { ...edit.custom, [r.id]: Number(e.target.value) || 0 } })} /></div>
                        ))}
                      </>
                    )}
                    <div className="row" style={{ marginTop: 10 }}><button className="btn sm" onClick={() => saveAp(edit)}>Save</button><button className="btn danger sm" onClick={() => delAp(a.id)}>Delete</button></div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {<div className="card"><b>Your profile</b><NameEditor value={me?.name || X.user?.name} onSave={async (n) => { await X.saveName(n); X.refresh && X.refresh(); }} /></div>}
      <AbsencesCard X={X} />
      {isAdmin && <CycleSettings X={X} />}
      <button className="btn ghost block" style={{ marginBottom: 8 }} onClick={X.switchApt}>Switch or add apartment</button>
      <button className="btn ghost block" onClick={X.signOut}><LogOut size={16} /> Log out</button>
    </>
  );
}

/* ================================================================== billing cycles (v2) */
const C_TRK = "#E39B14", C_BASE = "#4A74E0", C_UN = "#8DA2AB";
const rs = (n) => "₹" + (Math.round(Number(n) * 100) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pc = (n) => (Math.round(n * 10) / 10).toFixed(1) + "%";
const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const apiBase = (X) => `/api/apartments/${X.code}`;
const KIND_LABEL = { personal: "Personal", shared: "Shared", per_use: "Per use" };

function Legend({ items }) {
  return <div className="row" style={{ gap: 14, flexWrap: "wrap", fontSize: 12.5, margin: "6px 0" }}>{items.map(([l, c]) => <span key={l} className="row" style={{ gap: 5 }}><i className="dot" style={{ background: c }} />{l}</span>)}</div>;
}
function StackBars({ rows }) {
  const max = Math.max(...rows.map((r) => r.a + r.b + r.c), 0.01);
  return (
    <div>
      {rows.map((r) => (
        <div key={r.label} style={{ marginBottom: 9 }} title={`${r.label}: tracked ${fmtU(r.a)}, baseline ${fmtU(r.b)}, unaccounted ${fmtU(r.c)}`}>
          <div className="row between"><span>{r.label}</span><span className="mute">{fmtU(r.a + r.b + r.c)} units</span></div>
          <div style={{ display: "flex", gap: 2, height: 10 }}>
            {[[r.a, C_TRK], [r.b, C_BASE], [r.c, C_UN]].map(([v, c], i) => v > 0 && <i key={i} style={{ display: "block", width: `${(v / max) * 100}%`, background: c, borderRadius: 3 }} />)}
          </div>
        </div>
      ))}
      <Legend items={[["Tracked (calculated from logs)", C_TRK], ["Baseline (estimated)", C_BASE], ["Unaccounted (meter minus estimates)", C_UN]]} />
    </div>
  );
}
function HBars({ rows, color }) {
  const max = Math.max(...rows.map((r) => r.kwh), 0.01);
  return rows.map((r) => (
    <div key={r.name} style={{ marginBottom: 8 }}>
      <div className="row between"><span>{r.name}</span><span className="mute">{fmtU(r.kwh)} units</span></div>
      <div className="bar"><i style={{ width: `${(r.kwh / max) * 100}%`, background: color }} /></div>
    </div>
  ));
}

/* ------------------------------------------------------------- Bills tab wrapper */
function BillsTab({ X }) {
  const [sub, setSub] = useState("cycles");
  return (
    <>
      <div className="tabs" style={{ marginBottom: 12 }}>
        <button className={"chip" + (sub === "cycles" ? " on" : "")} onClick={() => setSub("cycles")}>Billing cycles</button>
        <button className={"chip" + (sub === "monthly" ? " on" : "")} onClick={() => setSub("monthly")}>Simple monthly split</button>
      </div>
      {sub === "cycles" ? <CyclesView X={X} /> : <MonthlyBills X={X} />}
    </>
  );
}

function CyclesView({ X }) {
  const { isAdmin, flash } = X;
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ start: "", months: "2", end: "", custom: false, label: "" });
  const load = useCallback(async () => { try { setList(await api("GET", `${apiBase(X)}/cycles`)); } catch (e) { flash(e.message); setList([]); } }, [X.code]);
  useEffect(() => { load(); }, [load]);
  if (open) return <CycleDetail X={X} id={open} onBack={() => { setOpen(null); load(); }} />;
  const startNew = () => { const last = list && list[0]; setF({ start: last ? addDays(last.end, 1) : X.today.slice(0, 8) + "01", months: "2", end: "", custom: false, label: "" }); setCreating(true); };
  const create = async () => {
    const body = { start: f.start, label: f.label || undefined, ...(f.custom ? { end: f.end } : { months: Number(f.months) }) };
    const v = await X.guarded(() => api("POST", `${apiBase(X)}/cycles`, body));
    if (v) { setCreating(false); setOpen(v.cycle.id); }
  };
  return (
    <>
      <div className="row between" style={{ marginBottom: 10 }}><h1>Billing cycles</h1>{isAdmin && !creating && <button className="btn sm" onClick={startNew}><Plus size={14} /> New cycle</button>}</div>
      {creating && (
        <div className="card">
          <h2>New billing cycle</h2>
          <label htmlFor="cstart">Start date</label><input id="cstart" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
          <label>Length</label>
          <div className="chips">
            {[["1", "1 month"], ["2", "2 months"]].map(([v, l]) => <button key={v} className={"chip" + (!f.custom && f.months === v ? " on" : "")} onClick={() => setF({ ...f, custom: false, months: v })}>{l}</button>)}
            <button className={"chip" + (f.custom ? " on" : "")} onClick={() => setF({ ...f, custom: true, end: f.end || addDays(f.start || X.today, 59) })}>Custom dates</button>
          </div>
          {f.custom && (<><label htmlFor="cend">End date (included)</label><input id="cend" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></>)}
          <label htmlFor="clabel">Name (optional)</label><input id="clabel" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="e.g. Oct–Nov 2026" />
          <div className="row" style={{ marginTop: 12 }}><button className="btn" disabled={!f.start} onClick={create}>Create cycle</button><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button></div>
        </div>
      )}
      {list === null && <p className="mute">Loading…</p>}
      {list && list.length === 0 && !creating && <div className="card"><p className="mute" style={{ margin: 0 }}>{isAdmin ? "No billing cycles yet. Create one to start splitting a KSEB bill." : "The admin hasn't created a billing cycle yet."}</p></div>}
      {(list || []).map((c) => (
        <div key={c.id} className="card" style={{ cursor: "pointer" }} onClick={() => setOpen(c.id)}>
          <div className="row between"><b>{c.label}</b><span className={"pill" + (c.status === "final" ? " ok" : "")}>{c.status === "final" ? "Finalized" : "Draft"}</span></div>
          <div className="mute">{dayLabel(c.start)} to {dayLabel(c.end)} · {c.months} billing month{c.months > 1 ? "s" : ""}</div>
        </div>
      ))}
    </>
  );
}

/* ---------------------------------------------------------------- cycle detail */
function CycleDetail({ X, id, onBack }) {
  const { isAdmin, rid, residents, flash } = X;
  const [v, setV] = useState(null);
  const [f, setF] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [payFor, setPayFor] = useState(null);
  const [pf, setPf] = useState({ method: "UPI", ref: "" });
  const [openP, setOpenP] = useState(null);
  const url = `${apiBase(X)}/cycles/${id}`;
  const apply = (view) => {
    setV(view);
    const c = view.cycle;
    setF({ meterUnits: c.meterUnits ?? "", actualTotal: c.actualTotal ?? "", phase: c.phase, months: String(c.months), dueDate: c.dueDate || "", otherCharges: c.otherCharges || [] });
  };
  const load = useCallback(async () => { try { apply(await api("GET", url)); } catch (e) { flash(e.message); onBack(); } }, [url]);
  useEffect(() => { load(); }, [load]);
  if (!v || !f) return <p className="mute">Loading…</p>;
  const { cycle: c, calc, pays, frozen } = v;
  const final = c.status === "final", editable = isAdmin && !final;
  const S = calc.summary, B = calc.bill, P = calc.people;
  const nameOf = (i) => residents.find((r) => r.id === i);

  const save = async () => {
    const body = { label: c.label, start: c.start, end: c.end, months: Number(f.months) || c.months, meterUnits: f.meterUnits === "" ? null : Number(f.meterUnits), actualTotal: f.actualTotal === "" ? null : Number(f.actualTotal), phase: f.phase, dueDate: f.dueDate, otherCharges: f.otherCharges.map((o) => ({ ...o, value: Number(o.value) || 0 })) };
    const nv = await X.guarded(() => api("PUT", url, body)); if (nv) { apply(nv); flash("Cycle saved"); }
  };
  const act = async (path, method, msg) => { const nv = await X.guarded(() => api(method, `${url}${path}`)); if (nv) { setConfirm(null); if (method === "DELETE") { flash("Cycle deleted"); onBack(); } else { apply(nv); flash(msg); } } };
  const setPay = async (pid, val) => { const saved = await X.guarded(() => api("PUT", `${url}/pays/${pid}`, val)); if (saved) { setV({ ...v, pays: { ...pays, [pid]: saved } }); setPayFor(null); } };
  const setOC = (i, patch) => setF({ ...f, otherCharges: f.otherCharges.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  const exportCsv = () => {
    const rows = [["Resident", "Days present", "Tracked units", "Personal baseline", "Shared baseline", "Unaccounted", "Total units", "Energy", "Duty", "Fixed", "Meter rent", "Other", "Difference", "Total (INR)", "Status"]];
    P.forEach((p) => rows.push([p.name, p.present, p.trackedKwh.toFixed(2), p.personalBaselineKwh.toFixed(2), p.sharedBaselineKwh.toFixed(2), p.unaccountedKwh.toFixed(2), p.totalKwh.toFixed(2), p.energy, p.duty, p.fixed, p.meterRent, p.other.reduce((s, o) => s + o.amount, 0).toFixed(2), p.difference, p.total, pays[p.id]?.paid ? "Paid" : "Pending"]));
    const csv = rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n");
    if (globalThis.__US_DL__) { globalThis.__US_DL__(`${X.apt.name}-${c.start}-cycle.csv`.replace(/\s+/g, "-"), csv); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `${X.apt.name}-${c.start}-cycle.csv`.replace(/\s+/g, "-");
    document.body.appendChild(a); a.click(); a.remove();
  };
  const trackedApps = calc.appliances.tracked.map((a) => ({ name: a.name, kwh: a.kwh })), baseApps = calc.appliances.baseline.map((a) => ({ name: a.name, kwh: a.kwh }));
  const paid = P.reduce((s, p) => s + (pays[p.id]?.paid ? p.totalP : 0), 0);

  return (
    <>
      <button className="btn ghost sm" onClick={onBack} style={{ marginBottom: 10 }}>‹ All cycles</button>
      <div className="row between"><h1>{c.label}</h1><span className={"pill" + (final ? " ok" : "")}>{final ? "Finalized" : "Draft"}</span></div>
      <div className="mute" style={{ marginBottom: 10 }}>{dayLabel(c.start)} to {dayLabel(c.end)} · {S.days} days · {S.months} billing month{S.months > 1 ? "s" : ""}</div>
      {final && frozen && <div className="banner"><b>Finalized.</b><div className="mute">Wattages, absences, tariff and settings are frozen as they were on {new Date(frozen.finalizedAt).toLocaleDateString("en-IN")}. Later edits don't change these numbers.</div></div>}
      {calc.warnings.map((w, i) => <div key={i} className="banner">{w}</div>)}

      {editable ? (
        <div className="card">
          <h2>From the KSEB bill</h2>
          <div className="grid2">
            <div><label htmlFor="mu">Meter units (kWh)</label><input id="mu" inputMode="decimal" value={f.meterUnits} onChange={(e) => setF({ ...f, meterUnits: e.target.value })} /></div>
            <div><label htmlFor="at">Total payable (₹)</label><input id="at" inputMode="decimal" value={f.actualTotal} onChange={(e) => setF({ ...f, actualTotal: e.target.value })} /></div>
            <div><label htmlFor="bm">Billing months</label><input id="bm" inputMode="numeric" value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></div>
            <div><label htmlFor="dd">Due date</label><input id="dd" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></div>
          </div>
          <label>Connection</label>
          <div className="chips">{[["single", "Single phase"], ["three", "Three phase"]].map(([k, l]) => <button key={k} className={"chip" + (f.phase === k ? " on" : "")} onClick={() => setF({ ...f, phase: k })}>{l}</button>)}</div>
          <label>Other charges on the bill (fuel surcharge, ToD, subsidy as a negative amount)</label>
          {f.otherCharges.map((o, i) => (
            <div key={i} className="card" style={{ background: "var(--chip)", padding: 10 }}>
              <div className="row"><input aria-label="Charge name" value={o.label} placeholder="Name" onChange={(e) => setOC(i, { label: e.target.value })} /><button className="btn ghost sm" aria-label="Remove charge" onClick={() => setF({ ...f, otherCharges: f.otherCharges.filter((_, j) => j !== i) })}><XIcon size={14} /></button></div>
              <div className="chips" style={{ margin: "8px 0" }}>{[["amount", "₹ amount"], ["paisePerUnit", "Paise per unit"]].map(([k, l]) => <button key={k} className={"chip" + (o.kind === k ? " on" : "")} onClick={() => setOC(i, { kind: k })}>{l}</button>)}</div>
              <div className="grid2"><input aria-label="Charge value" inputMode="decimal" value={o.value} onChange={(e) => setOC(i, { value: e.target.value })} />
                <select aria-label="Split by" value={o.split} onChange={(e) => setOC(i, { split: e.target.value })}><option value="units">Split by units</option><option value="occupancy">Split by days present</option><option value="equal">Split equally</option></select></div>
            </div>
          ))}
          <button className="btn ghost sm" onClick={() => setF({ ...f, otherCharges: [...f.otherCharges, { label: "", kind: "amount", value: "", split: "units" }] })}><Plus size={14} /> Add charge</button>
          <div style={{ height: 12 }} /><button className="btn block" onClick={save}>Save and recalculate</button>
        </div>
      ) : (
        <div className="card"><div className="grid2">
          <div><div className="mute">Meter units</div><b>{c.meterUnits ?? "Not entered"}</b></div><div><div className="mute">Total payable</div><b>{c.actualTotal !== null ? rs(c.actualTotal) : "Not entered"}</b></div>
          <div><div className="mute">Connection</div><b>{c.phase === "three" ? "Three phase" : "Single phase"}</b></div><div><div className="mute">Due</div><b>{c.dueDate || "—"}</b></div></div></div>
      )}

      <div className="card">
        <h2>Units</h2>
        <div className="grid2">
          <div><div className="mute">Meter {S.meterEntered ? "(measured)" : "(not entered)"}</div><div className="stat">{fmtU(S.meterUnits)}</div></div>
          <div><div className="mute">Unaccounted</div><div className="stat">{fmtU(S.unaccountedUnits)}</div></div>
          <div><div className="mute">Tracked (calculated from logs)</div><div className="stat">{fmtU(S.trackedUnits)}</div></div>
          <div><div className="mute">Baseline (estimated)</div><div className="stat">{fmtU(S.baselineUnits)}</div></div>
        </div>
        <div style={{ height: 10 }} />
        <Donut data={[{ value: S.trackedUnits, color: C_TRK }, { value: S.baselineUnits, color: C_BASE }, { value: S.unaccountedUnits, color: C_UN }].filter((d) => d.value > 0)} />
        <Legend items={[["Tracked", C_TRK], ["Baseline", C_BASE], ["Unaccounted", C_UN]]} />
      </div>

      <div className="card"><h2>Units by person</h2><StackBars rows={P.map((p) => ({ label: p.name, a: p.trackedKwh, b: p.personalBaselineKwh + p.sharedBaselineKwh, c: p.unaccountedKwh }))} /></div>
      <div className="card"><h2>Days present</h2><Bars data={P.map((p) => ({ label: p.name, value: p.present, color: p.color }))} />
        <div className="mute">Away: {P.map((p) => `${p.name} ${p.absent}d`).join(" · ")}</div></div>
      <div className="card"><h2>Bill contribution</h2><Bars asMoney data={P.map((p) => ({ label: p.name, value: p.total, color: p.color }))} /></div>
      <div className="card"><h2>Appliances</h2>
        <div className="mute" style={{ marginBottom: 6 }}>Tracked (calculated from logs)</div>{trackedApps.length ? <HBars rows={trackedApps} color={C_TRK} /> : <p className="mute">No tracked usage logged in this cycle.</p>}
        <div className="mute" style={{ margin: "10px 0 6px" }}>Baseline (estimated)</div><HBars rows={baseApps} color={C_BASE} />
      </div>

      <div className="card">
        <h2>The bill</h2>
        <table><tbody>
          <tr><td>Energy charge ({B.slab})</td><td>{rs(B.energy)}</td></tr>
          <tr><td>Electricity duty</td><td>{rs(B.duty)}</td></tr>
          <tr><td>Fixed charge</td><td>{rs(B.fixed)}</td></tr>
          <tr><td>Meter rent</td><td>{rs(B.meterRent)}</td></tr>
          {B.other.map((o, i) => <tr key={i}><td>{o.label}</td><td>{rs(o.amount)}</td></tr>)}
          {Math.abs(B.difference) >= 0.005 && <tr><td>Other / unexplained</td><td>{rs(B.difference)}</td></tr>}
          <tr><td><b>Total payable</b></td><td><b>{rs(B.total)}</b></td></tr>
        </tbody></table>
        <div className="mute" style={{ marginTop: 8 }}>Energy charge: {B.layers.map((l) => `${fmtU(l.units)} units × ₹${l.rate}`).join(" + ")} (per month average {fmtU(B.monthlyUnits)} units). Tracked appliances account for {rs(B.trackedLayerEnergy)} of it.</div>
      </div>

      <div className="card">
        <h2>Each person's share</h2>
        <table><thead><tr><th>Resident</th><th>Units</th><th>Share</th><th>% of bill</th></tr></thead><tbody>
          {P.map((p) => (
            <tr key={p.id} onClick={() => setOpenP(openP === p.id ? null : p.id)} style={{ cursor: "pointer" }}><td><i className="dot" style={{ background: p.color, marginRight: 6 }} />{p.name}</td><td>{fmtU(p.totalKwh)}</td><td><b>{rs(p.total)}</b></td><td>{pc(p.pctOfBill)}</td></tr>
          ))}
        </tbody></table>
        <div className="mute" style={{ marginTop: 6 }}>Tap a name to see exactly how their share was worked out. {calc.round.note}</div>
        {P.filter((p) => p.id === openP).map((p) => <Explain key={p.id} p={p} calc={calc} />)}
      </div>

      <div className="card">
        <h2>Payments</h2>
        {P.filter((p) => p.id === rid || isAdmin).map((p) => {
          const pay = pays[p.id];
          return (
            <div key={p.id} className="entry">
              <div className="row between"><span>{p.name} · {rs(p.total)}</span>{pay?.paid ? <span className="mute">{pay.method}{pay.ref ? ` · ${pay.ref}` : ""}</span> : <span className="pill bad">Due</span>}</div>
              {pay?.paid ? <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setPay(p.id, { paid: false })}>Undo</button>
                : payFor === p.id ? (<div style={{ marginTop: 6 }}><div className="chips">{["UPI", "Cash"].map((m) => <button key={m} className={"chip" + (pf.method === m ? " on" : "")} onClick={() => setPf({ ...pf, method: m })}>{m}</button>)}</div>
                  <label>Reference (optional)</label><input value={pf.ref} onChange={(e) => setPf({ ...pf, ref: e.target.value })} />
                  <div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => setPay(p.id, { paid: true, method: pf.method, ref: pf.ref })}><Check size={14} /> Confirm paid</button><button className="btn ghost sm" onClick={() => setPayFor(null)}>Cancel</button></div></div>)
                  : <button className="btn sm" style={{ marginTop: 6 }} onClick={() => setPayFor(p.id)}>Mark as paid</button>}
            </div>
          );
        })}
        {isAdmin && <div className="row between" style={{ marginTop: 10 }}><span className="mute">Outstanding</span><b>{rs((B.totalP - paid) / 100)}</b></div>}
      </div>

      <div className="card">
        <h2>How the split works</h2>
        <p style={{ margin: "0 0 8px" }}>1. <b>Units.</b> Meter units are split into tracked usage (from logs, using the wattage recorded at the time), estimated baseline (fans, lights, fridge and so on) and the unaccounted rest. If estimates exceed the meter they are scaled down so units always add up to the meter.</p>
        <p style={{ margin: "0 0 8px" }}>2. <b>Shared baseline and unaccounted units</b> go to each person by weight = {calc.settings.occupancyWeight}% days present + {calc.settings.trackedWeight}% share of tracked usage. Personal baseline (bedroom fan, lights) and washing-machine use follow each person's days present.</p>
        <p style={{ margin: "0 0 8px" }}>3. <b>Energy charge</b> uses the KSEB slabs on the whole cycle. {calc.settings.layerMethod === "shapley" ? "The slab cost is shared between tracked and baseline usage fairly, so neither is treated as 'first'" : calc.settings.layerMethod === "marginal" ? "Tracked usage carries the extra slab cost it causes on top of the baseline" : "Slab cost is shared at the average rate"}; each part is then split by units. Duty follows the energy charge.</p>
        <p style={{ margin: 0 }}>4. <b>Fixed charge and meter rent</b> are split {calc.settings.fixedSplit === "equal" ? "equally" : "by days present"}. Other charges use the split chosen for each one. Any gap to the bill total is shown as "Other / unexplained".</p>
      </div>

      {isAdmin && (
        <div className="card">
          <div className="chips">
            <button className="btn ghost sm" onClick={exportCsv}><Download size={14} /> Export CSV</button>
            {!final && (confirm === "finalize" ? <><button className="btn sm" onClick={() => act("/finalize", "POST", "Cycle finalized")}>Yes, finalize</button><button className="btn ghost sm" onClick={() => setConfirm(null)}>Cancel</button></> : <button className="btn sm" onClick={() => setConfirm("finalize")}>Finalize cycle</button>)}
            {final && <button className="btn ghost sm" onClick={() => act("/reopen", "POST", "Cycle reopened")}>Reopen</button>}
            {!final && (confirm === "delete" ? <><button className="btn danger sm" onClick={() => act("", "DELETE")}>Yes, delete</button><button className="btn ghost sm" onClick={() => setConfirm(null)}>Cancel</button></> : <button className="btn danger sm" onClick={() => setConfirm("delete")}><Trash2 size={14} /> Delete</button>)}
          </div>
          {!final && <div className="mute" style={{ marginTop: 8 }}>Finalizing needs the meter units and total from the KSEB bill, and freezes this calculation.</div>}
        </div>
      )}
    </>
  );
}

function Explain({ p, calc }) {
  const S = calc.settings;
  const rows = [
    ["Days present", `${p.present} of ${p.cycleDays} (${pc(p.pct * 100)}), away ${p.absent}`],
    ["Tracked usage (calculated)", `${fmtU(p.trackedKwh)} units`],
    ["Personal baseline (estimated)", `${fmtU(p.personalBaselineKwh)} units`],
    ["Shared baseline (estimated)", `${fmtU(p.sharedBaselineKwh)} units at weight ${pc(p.weight * 100)}`],
    ["Unaccounted share", `${fmtU(p.unaccountedKwh)} units`],
    ["Total allocated units", `${fmtU(p.totalKwh)} units`],
    ["Energy charge", rs(p.energy)], ["Electricity duty", rs(p.duty)], [`Fixed charge (${S.fixedSplit === "equal" ? "equal" : "by days present"})`, rs(p.fixed)], ["Meter rent", rs(p.meterRent)],
    ...p.other.map((o) => [o.label, rs(o.amount)]), ...(Math.abs(p.difference) >= 0.005 ? [["Other / unexplained", rs(p.difference)]] : []), ["Total payable", rs(p.total)],
  ];
  return (
    <div style={{ marginTop: 10, background: "var(--chip)", borderRadius: 10, padding: 10 }}>
      <b>{p.name}: how this was worked out</b>
      <table><tbody>{rows.map(([a, b], i) => <tr key={i}><td>{a}</td><td>{b}</td></tr>)}</tbody></table>
    </div>
  );
}

/* --------------------------------------------------------------- absences (Profile) */
function AbsenceCalendar({ list, sel, onPick }) {
  const [ym, setYm] = useState((sel.from || dateStr()).slice(0, 7));
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)), n = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = first.getUTCDay();
  const away = (d) => list.some((a) => d >= a.from && d < a.to);
  const move = (k) => { const t = new Date(Date.UTC(y, m - 1 + k, 1)); setYm(`${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`); };
  return (
    <div style={{ marginBottom: 8 }}>
      <div className="row between"><button className="btn ghost sm" aria-label="Previous month" onClick={() => move(-1)}>‹</button><b>{monthLabel(ym)}</b><button className="btn ghost sm" aria-label="Next month" onClick={() => move(1)}>›</button></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 3, marginTop: 6, textAlign: "center" }}>
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} className="mute" style={{ fontSize: 11 }}>{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={"l" + i} />)}
        {Array.from({ length: n }, (_, i) => {
          const d = `${ym}-${pad(i + 1)}`; const a = away(d); const inSel = sel.from && d >= sel.from && (sel.to ? d < sel.to : d === sel.from);
          return <button key={d} aria-label={d} onClick={() => onPick(d)} style={{ padding: "8px 0", borderRadius: 8, border: inSel ? "2px solid var(--ink)" : "1px solid var(--line)", background: a ? C_UN : "var(--card)", color: a ? "#0C171D" : "var(--ink)", fontSize: 13, cursor: "pointer" }}>{i + 1}</button>;
        })}
      </div>
      <div className="mute" style={{ marginTop: 6 }}>Tap the departure day, then the day you are back. Gray days are already recorded as away.</div>
    </div>
  );
}
function AbsencesCard({ X }) {
  const { rid, isAdmin, residents, absences, flash } = X;
  const [who, setWho] = useState(rid);
  const [sel, setSel] = useState({ from: "", to: "" });
  const [reason, setReason] = useState("");
  const [editId, setEditId] = useState(null);
  const list = (absences && absences[who]) || [];
  const dayCount = (a) => Math.round((new Date(a.to) - new Date(a.from)) / 86400000);
  const put = async (next) => { const saved = await X.guarded(() => api("PUT", `${apiBase(X)}/absences/${who}`, next)); if (saved) { await X.refresh(); return true; } return false; };
  const pick = (d) => setSel((s) => (!s.from || s.to || d <= s.from ? { from: d, to: "" } : { from: s.from, to: d }));
  const save = async () => {
    const rec = { id: editId || uid(), from: sel.from, to: sel.to, reason };
    if (await put(editId ? list.map((a) => (a.id === editId ? rec : a)) : [...list, rec])) { setSel({ from: "", to: "" }); setReason(""); setEditId(null); flash("Absence saved"); }
  };
  return (
    <div className="card">
      <h2>Absences</h2>
      <div className="mute" style={{ marginBottom: 8 }}>Days away reduce the shared and personal baseline you are charged. The departure day counts as away and the return day as present.</div>
      {isAdmin && <div className="chips" style={{ marginBottom: 8 }}>{residents.map((r) => <button key={r.id} className={"chip" + (who === r.id ? " on" : "")} onClick={() => { setWho(r.id); setSel({ from: "", to: "" }); setEditId(null); }}>{r.id === rid ? "Me" : r.name}</button>)}</div>}
      <AbsenceCalendar list={list} sel={sel} onPick={pick} />
      <div className="grid2">
        <div><label htmlFor="abf">Left on</label><input id="abf" type="date" value={sel.from} onChange={(e) => setSel({ ...sel, from: e.target.value })} /></div>
        <div><label htmlFor="abt">Back on</label><input id="abt" type="date" value={sel.to} onChange={(e) => setSel({ ...sel, to: e.target.value })} /></div>
      </div>
      <label htmlFor="abr">Reason (optional)</label><input id="abr" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Leave, travel, work trip…" />
      <div className="row" style={{ marginTop: 10 }}><button className="btn sm" disabled={!sel.from || !sel.to} onClick={save}>{editId ? "Save changes" : "Add absence"}</button>{editId && <button className="btn ghost sm" onClick={() => { setEditId(null); setSel({ from: "", to: "" }); setReason(""); }}>Cancel</button>}</div>
      {list.length === 0 ? <p className="mute">No absences recorded.</p> : [...list].sort((a, b) => b.from.localeCompare(a.from)).map((a) => (
        <div key={a.id} className="row between entry"><span>{dayLabel(a.from)} → {dayLabel(a.to)}<div className="mute">{dayCount(a)} day{dayCount(a) > 1 ? "s" : ""} away{a.reason ? ` · ${a.reason}` : ""}</div></span>
          <span className="row" style={{ gap: 6 }}><button className="btn ghost sm" aria-label="Edit absence" onClick={() => { setEditId(a.id); setSel({ from: a.from, to: a.to }); setReason(a.reason || ""); }}><Pencil size={14} /></button>
            <button className="btn danger sm" aria-label="Delete absence" onClick={() => put(list.filter((x) => x.id !== a.id))}><Trash2 size={14} /></button></span></div>
      ))}
    </div>
  );
}

/* --------------------------------------------------- admin: allocation, tariff, baseline */
const DEFAULT_TARIFF_UI = { id: "kseb-lt1-domestic-2025-27", name: "KSEB LT-I Domestic", effectiveFrom: "2025-04-01", effectiveTo: "2027-03-31", telescopicMaxMonthlyUnits: 250,
  telescopic: [[50, 3.35, 50, 130], [100, 4.25, 85, 175], [150, 5.35, 105, 205], [200, 7.2, 140, 215], [250, 8.5, 160, 235]].map(([upTo, rate, s, t]) => ({ upTo, rate, fixed: { single: s, three: t } })),
  nonTelescopic: [[300, 6.75, 220, 240], [350, 7.6, 240, 250], [400, 7.95, 260, 260], [500, 8.25, 285, 285], [null, 9.2, 310, 310]].map(([upTo, rate, s, t]) => ({ upTo, rate, fixed: { single: s, three: t } })),
  dutyPercent: 10, meterRent: { single: 6, three: 15 }, notes: "Time-of-day rates, fuel surcharge and any subsidy are not computed. Enter them from the bill as other charges." };

function Choice({ value, options, onChange }) {
  return <div className="chips">{options.map(([k, l]) => <button key={k} className={"chip" + (value === k ? " on" : "")} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
function AllocationSettings({ X }) {
  const [s, setS] = useState({ ...X.apt.settings });
  const set = (k) => (v) => setS({ ...s, [k]: v });
  return (
    <div className="card">
      <h2>Bill split settings</h2>
      <label htmlFor="ow">Occupancy weight (%): tracked-usage weight is {100 - (Number(s.occupancyWeight) || 0)}%</label>
      <input id="ow" inputMode="numeric" value={s.occupancyWeight} onChange={(e) => { const v = Math.max(0, Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0)); setS({ ...s, occupancyWeight: v, trackedWeight: 100 - v }); }} />
      <label>Slab cost between tracked and baseline usage</label>
      <Choice value={s.layerMethod} onChange={set("layerMethod")} options={[["shapley", "Fair share (default)"], ["marginal", "Tracked on top"], ["proportional", "Average rate"]]} />
      <label>If estimates exceed the meter</label>
      <Choice value={s.overScale} onChange={set("overScale")} options={[["scale_all", "Scale everything"], ["scale_baseline", "Scale baseline only"]]} />
      <label>Unaccounted units go by</label>
      <Choice value={s.unaccountedMethod} onChange={set("unaccountedMethod")} options={[["hybrid", "Hybrid weight"], ["occupancy", "Days present"], ["equal", "Equally"]]} />
      <label>Fixed charge and meter rent</label>
      <Choice value={s.fixedSplit} onChange={set("fixedSplit")} options={[["occupancy", "By days present"], ["equal", "Equally"]]} />
      <label>Gap between calculated and actual bill</label>
      <Choice value={s.differenceSplit} onChange={set("differenceSplit")} options={[["units", "By units"], ["occupancy", "By days present"], ["equal", "Equally"]]} />
      <div style={{ height: 12 }} /><button className="btn block" onClick={async () => { if (await X.updateMeta((c) => ({ ...c, settings: s }))) X.flash("Settings saved"); }}>Save settings</button>
    </div>
  );
}
function TariffEditor({ X }) {
  const [t, setT] = useState(JSON.parse(JSON.stringify(X.apt.tariffConfig)));
  const [open, setOpen] = useState(false);
  const setSlab = (list, i, patch) => setT({ ...t, [list]: t[list].map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const row = (list, s, i, label) => (
    <tr key={list + i}><td>{label}</td>
      <td>{s.upTo === null ? "above" : <input aria-label={`${label} upper limit`} style={{ width: 62, padding: 6 }} inputMode="decimal" value={s.upTo} onChange={(e) => setSlab(list, i, { upTo: e.target.value })} />}</td>
      <td><input aria-label={`${label} rate`} style={{ width: 62, padding: 6 }} inputMode="decimal" value={s.rate} onChange={(e) => setSlab(list, i, { rate: e.target.value })} /></td>
      <td><input aria-label={`${label} fixed single`} style={{ width: 58, padding: 6 }} inputMode="decimal" value={s.fixed.single} onChange={(e) => setSlab(list, i, { fixed: { ...s.fixed, single: e.target.value } })} /></td>
      <td><input aria-label={`${label} fixed three`} style={{ width: 58, padding: 6 }} inputMode="decimal" value={s.fixed.three} onChange={(e) => setSlab(list, i, { fixed: { ...s.fixed, three: e.target.value } })} /></td></tr>
  );
  return (
    <div className="card">
      <div className="row between"><h2 style={{ margin: 0 }}>Tariff (KSEB)</h2><button className="btn ghost sm" onClick={() => setOpen(!open)}>{open ? "Hide" : "Edit"}</button></div>
      <div className="mute">{t.name} · {t.effectiveFrom} to {t.effectiveTo}. Rates are per unit; fixed charges per month. Check the current KSERC order and edit here when rates change.</div>
      {open && (
        <>
          <table style={{ marginTop: 8 }}><thead><tr><th>Slab</th><th>Up to</th><th>₹/unit</th><th>Fixed 1ph</th><th>Fixed 3ph</th></tr></thead><tbody>
            {t.telescopic.map((s, i) => row("telescopic", s, i, `T${i + 1}`))}
            {t.nonTelescopic.map((s, i) => row("nonTelescopic", s, i, `N${i + 1}`))}
          </tbody></table>
          <div className="mute" style={{ margin: "6px 0" }}>T slabs (telescopic) apply up to {t.telescopicMaxMonthlyUnits} units a month, each slab at its own rate. N bands apply above that, with all units at the band's rate. Limits are monthly units; for a 2-month bill the app halves the units first, as KSEB does.</div>
          <div className="grid2">
            <div><label htmlFor="td">Electricity duty (%)</label><input id="td" inputMode="decimal" value={t.dutyPercent} onChange={(e) => setT({ ...t, dutyPercent: e.target.value })} /></div>
            <div><label htmlFor="tm">Meter rent ₹/month (1ph, 3ph)</label><div className="row"><input aria-label="Meter rent single" inputMode="decimal" value={t.meterRent.single} onChange={(e) => setT({ ...t, meterRent: { ...t.meterRent, single: e.target.value } })} /><input aria-label="Meter rent three" inputMode="decimal" value={t.meterRent.three} onChange={(e) => setT({ ...t, meterRent: { ...t.meterRent, three: e.target.value } })} /></div></div>
          </div>
          <div className="row" style={{ marginTop: 12 }}><button className="btn sm" onClick={async () => { if (await X.updateMeta((c) => ({ ...c, tariffConfig: t }))) X.flash("Tariff saved"); }}>Save tariff</button><button className="btn ghost sm" onClick={() => setT(JSON.parse(JSON.stringify(DEFAULT_TARIFF_UI)))}>Reset to KSEB 2025–27</button></div>
        </>
      )}
    </div>
  );
}
function BaselineEditor({ X }) {
  const [list, setList] = useState(JSON.parse(JSON.stringify(X.apt.baseline || [])));
  const [open, setOpen] = useState(null);
  const up = (i, patch) => setList(list.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const nf = (i, k) => (e) => up(i, { [k]: e.target.value });
  const add = () => { const a = { id: "bl-" + uid(), name: "New appliance", kind: "shared", enabled: true, watts: 0, count: 1, hoursPerDay: 0, dutyCycle: 1, avgDailyKwh: null, kWhPerUse: 0, usesPerPersonPerWeek: 0, occupancyDependent: true }; setList([...list, a]); setOpen(list.length); };
  const num = (a) => ({ ...a, watts: Number(a.watts) || 0, count: Number(a.count) || 0, hoursPerDay: Number(a.hoursPerDay) || 0, dutyCycle: Number(a.dutyCycle) || 0, kWhPerUse: Number(a.kWhPerUse) || 0, usesPerPersonPerWeek: Number(a.usesPerPersonPerWeek) || 0, avgDailyKwh: a.avgDailyKwh === "" || a.avgDailyKwh === null ? null : Number(a.avgDailyKwh) });
  return (
    <div className="card">
      <h2>Baseline appliances (not logged, estimated)</h2>
      <div className="mute" style={{ marginBottom: 6 }}>Fans, lights, fridge, router and washing machine. These estimates are an assumption: adjust them to your flat.</div>
      {list.map((a, i) => (
        <div key={a.id} className="entry">
          <div className="row between" onClick={() => setOpen(open === i ? null : i)} style={{ cursor: "pointer" }}><span>{a.name}{a.enabled ? "" : " (off)"}</span><span className="mute">{KIND_LABEL[a.kind]}</span></div>
          {open === i && (
            <div style={{ marginTop: 6 }}>
              <label>Name</label><input value={a.name} onChange={nf(i, "name")} />
              <label>Type</label><Choice value={a.kind} onChange={(k) => up(i, { kind: k })} options={[["personal", "Per person"], ["shared", "Shared / common"], ["per_use", "Per use"]]} />
              {a.kind !== "per_use" ? (
                <div className="grid2">
                  <div><label>Watts</label><input inputMode="decimal" value={a.watts} onChange={nf(i, "watts")} /></div><div><label>Units{a.kind === "personal" ? " per person" : ""}</label><input inputMode="numeric" value={a.count} onChange={nf(i, "count")} /></div>
                  <div><label>Hours per day</label><input inputMode="decimal" value={a.hoursPerDay} onChange={nf(i, "hoursPerDay")} /></div><div><label>Duty cycle (0–1)</label><input inputMode="decimal" value={a.dutyCycle} onChange={nf(i, "dutyCycle")} /></div>
                  <div style={{ gridColumn: "1 / -1" }}><label>Average kWh per day (overrides the above, e.g. refrigerator)</label><input inputMode="decimal" value={a.avgDailyKwh ?? ""} onChange={nf(i, "avgDailyKwh")} /></div>
                </div>
              ) : (
                <div className="grid2"><div><label>kWh per use</label><input inputMode="decimal" value={a.kWhPerUse} onChange={nf(i, "kWhPerUse")} /></div><div><label>Uses per person per week</label><input inputMode="decimal" value={a.usesPerPersonPerWeek} onChange={nf(i, "usesPerPersonPerWeek")} /></div></div>
              )}
              <label>Changes with occupancy</label><Choice value={a.occupancyDependent ? "y" : "n"} onChange={(k) => up(i, { occupancyDependent: k === "y" })} options={[["y", "Yes, less when people are away"], ["n", "No, runs regardless"]]} />
              <label>Included in calculations</label><Choice value={a.enabled ? "y" : "n"} onChange={(k) => up(i, { enabled: k === "y" })} options={[["y", "On"], ["n", "Off"]]} />
              <div style={{ marginTop: 8 }}><button className="btn danger sm" onClick={() => { setList(list.filter((_, j) => j !== i)); setOpen(null); }}><Trash2 size={14} /> Remove</button></div>
            </div>
          )}
        </div>
      ))}
      <div className="row" style={{ marginTop: 10 }}><button className="btn ghost sm" onClick={add}><Plus size={14} /> Add</button><button className="btn sm" onClick={async () => { if (await X.updateMeta((c) => ({ ...c, baseline: list.map(num) }))) X.flash("Baseline saved"); }}>Save baseline</button></div>
    </div>
  );
}
function CycleSettings({ X }) { return (<><AllocationSettings X={X} /><TariffEditor X={X} /><BaselineEditor X={X} /></>); }

/* --------------------------------------------------------------- Home: current cycle */
function CurrentCycleCard({ X }) {
  const [v, setV] = useState(null);
  useEffect(() => { let on = true; (async () => {
    try {
      const list = await api("GET", `${apiBase(X)}/cycles`);
      const c = list.find((x) => x.start <= X.today && X.today <= x.end) || list[0];
      if (c && on) setV(await api("GET", `${apiBase(X)}/cycles/${c.id}`));
    } catch (e) { /* card stays hidden */ }
  })(); return () => { on = false; }; }, [X.code, X.tab]);
  if (!v) return null;
  const { cycle: c, calc } = v, me = calc.people.find((p) => p.id === X.rid), S = calc.summary;
  return (
    <div className="card" style={{ cursor: "pointer" }} onClick={() => X.setTab("bills")}>
      <div className="row between"><h2 style={{ margin: 0 }}>{c.label}</h2><span className={"pill" + (c.status === "final" ? " ok" : "")}>{c.status === "final" ? "Finalized" : "Draft"}</span></div>
      <div className="mute">{dayLabel(c.start)} to {dayLabel(c.end)} · {S.days} days</div>
      <div className="grid2" style={{ marginTop: 8 }}>
        <div><div className="mute">Meter {S.meterEntered ? "(measured)" : "(not entered yet)"}</div><b>{fmtU(S.meterUnits)} units</b></div>
        <div><div className="mute">Tracked (calculated)</div><b>{fmtU(S.trackedUnits)} units</b></div>
        <div><div className="mute">Baseline (estimated)</div><b>{fmtU(S.baselineUnits)} units</b></div>
        <div><div className="mute">Unaccounted</div><b>{fmtU(S.unaccountedUnits)} units</b></div>
      </div>
      {me && <div style={{ marginTop: 10 }}><div className="mute">Your {c.status === "final" ? "share" : "estimated share"} · {me.present} days present</div><div className="stat">{rs(me.total)}</div></div>}
    </div>
  );
}
