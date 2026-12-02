import { createRoot } from "react-dom/client";
import App from "./app.jsx";
import { call, setDb } from "../artifact/core.js";

/* Claude artifact build: the "server" runs in the page on the shared db; identity comes from the viewer's Claude account. */
let ready;
const init = () => ready || (ready = (async () => {
  const c = globalThis.claude;
  const db = c && (await c.use("db"));
  if (!db) throw Object.assign(new Error("Sign in to Claude to use UnitShare."), { status: 503 });
  setDb(db);
})());

globalThis.__US_ART__ = async (method, url, body, token) => {
  await init();
  try { return await call(method, url, body, token); }
  catch (e) { if (!e.status) { const x = new Error(e.message || "Something went wrong"); x.network = true; throw x; } throw e; }
};
globalThis.__US_DL__ = async (filename, text) => {
  try { const d = await globalThis.claude.use("downloads"); if (d) await d.save({ filename, data: new Blob([text], { type: "text/csv" }) }); } catch (e) { /* declined */ }
};
createRoot(document.getElementById("root")).render(<App />);
