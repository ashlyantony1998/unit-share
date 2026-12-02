// Sets a new password for an account (run on the server). Usage: node scripts/reset-password.js email@example.com "new password"
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const [email, pw] = process.argv.slice(2);
if (!email || !pw || pw.length < 8) { console.error('Usage: node scripts/reset-password.js email "new password (8+ characters)"'); process.exit(1); }
const dir = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const db = new DatabaseSync(path.join(dir, "unitshare.db"));
const salt = crypto.randomBytes(16);
const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
const r = db.prepare("UPDATE users SET pass=? WHERE email=?").run(`scrypt$${salt.toString("hex")}$${hash}`, email.trim().toLowerCase());
console.log(r.changes ? "Password updated." : "No account with that email.");
db.close();
