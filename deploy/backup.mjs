// Daily consistent copy of the group database (VACUUM INTO), keeping the newest 14.
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = process.env.DATA_DIR ?? 'data';
const backupDir = process.env.BACKUP_DIR ?? 'backups';
const keep = Number(process.env.KEEP ?? 14);
const stamp = new Date().toISOString().slice(0, 10);
const db = new DatabaseSync(join(dataDir, 'groups.db'));
const target = join(backupDir, `groups-${stamp}.db`);
rmSync(target, { force: true });
db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
db.close();
const old = readdirSync(backupDir).filter((f) => /^groups-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -keep);
for (const f of old) rmSync(join(backupDir, f));
console.log(`backup ${target}, removed ${old.length} old`);
