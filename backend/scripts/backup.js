// scripts/backup.js — A locked copy of the whole database, made from a computer (docs/BACKUPS.md). The usual way is
// Admin → Downloads → Full backup in the portal; this is the same copy, for Windows Task Scheduler or by hand. It copies every collection into one file, locks it
// with BACKUP_PASSPHRASE (scripts/backupFile.js), saves it in BACKUP_DIR and keeps only the latest BACKUP_KEEP copies.
// One line per run goes to backup-log.txt in the same folder: when, how many records, how big. Never any family's details.
//
// Settings, in backend/.env (never committed):
//   BACKUP_MONGODB_URI  the live database to copy (the same address Render uses). Without it, MONGODB_URI is copied.
//   BACKUP_PASSPHRASE   the password that locks every copy. Keep it somewhere safe as well: without it no copy can be opened.
//   BACKUP_DIR          where the copies go (default: a "BharaparSETU-backups" folder in your user folder)
//   BACKUP_KEEP         how many copies to keep (default 30)
//
// Usage: node scripts/backup.js
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MongoClient } = require('mongodb');
const { lock, describeUri, checkPassword, copyDatabase } = require('./backupFile');

const uri = process.env.BACKUP_MONGODB_URI || process.env.MONGODB_URI || 'mongodb://localhost:27017/KutumbSevaDB';
const dir = path.resolve(process.env.BACKUP_DIR || path.join(os.homedir(), 'BharaparSETU-backups'));
const keep = Math.max(1, parseInt(process.env.BACKUP_KEEP, 10) || 30);
const logFile = path.join(dir, 'backup-log.txt');
const PREFIX = 'setu-backup-';
const EXT = '.setubak';

const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13); // 20261226-2100, UTC
const log = (line) => fs.appendFileSync(logFile, `${new Date().toISOString()}  ${line}\n`);

(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 30000 });
  try {
    checkPassword(process.env.BACKUP_PASSPHRASE);
    await client.connect();
    const db = client.db();
    const { names, collections, records } = await copyDatabase(db);
    const at = new Date();
    const bytes = lock({ meta: { app: 'Bharapar SETU', format: 1, at, database: db.databaseName, from: describeUri(uri), records }, collections }, process.env.BACKUP_PASSPHRASE);
    const file = path.join(dir, `${PREFIX}${stamp(at)}${EXT}`);
    fs.writeFileSync(`${file}.part`, bytes);
    fs.renameSync(`${file}.part`, file); // never a half-written copy under the real name
    // Only the latest copies are kept
    const copies = fs.readdirSync(dir).filter((f) => f.startsWith(PREFIX) && f.endsWith(EXT)).sort();
    const removed = copies.slice(0, Math.max(0, copies.length - keep));
    for (const old of removed) fs.unlinkSync(path.join(dir, old));
    const line = `OK  ${describeUri(uri)}: ${names.length} collections, ${records} records, ${Math.ceil(bytes.length / 1024)} KB → ${path.basename(file)}${removed.length ? ` (removed ${removed.length} older)` : ''}`;
    log(line);
    console.log(line);
  } catch (e) {
    const line = `FAILED  ${describeUri(uri)}: ${e.message}`;
    try { log(line); } catch { /* the folder itself may be the problem */ }
    console.error(line);
    process.exitCode = 1;
  } finally {
    await client.close().catch(() => {});
  }
})();
