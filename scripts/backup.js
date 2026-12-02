// Consistent online backup of the database. Usage: node scripts/backup.js [output-file]
const path = require("node:path");
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const dir = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const out = path.resolve(process.argv[2] || `unitshare-backup-${new Date().toISOString().slice(0, 10)}.db`);
if (fs.existsSync(out)) { console.error("Refusing to overwrite", out); process.exit(1); }
const db = new DatabaseSync(path.join(dir, "unitshare.db"));
db.exec("PRAGMA busy_timeout=5000");
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
db.close();
console.log("Backup written to", out);
