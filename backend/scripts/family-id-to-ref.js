// scripts/family-id-to-ref.js — One-off, for a LOCAL database only: make each accepted family's ID equal its reference
// (DEMO-F1 becomes BPM-PATEL-0004). It changes the ID in every collection that holds one, after saving a backup.
//
//   node scripts/family-id-to-ref.js <backup folder>
//
// Refuses to run in production or against a remote database. Safe to run again: a family already changed is skipped.
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

const URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/KutumbSevaDB';
const backupDir = process.argv[2];
if (process.env.NODE_ENV === 'production' || !/^mongodb:\/\/(localhost|127\.0\.0\.1)[:/]/.test(URI)) {
  console.error('This only runs against a local database, never in production.'); process.exit(1);
}
if (!backupDir) { console.error('Please give a folder to save the backup in.'); process.exit(1); }

const BY_FAMILY_ID = ['members', 'familymembers', 'applications', 'applicationdocuments', 'payments', 'privacyrequests', 'notices', 'applicationdrafts', 'auditlogs'];

async function main() {
  await mongoose.connect(URI);
  const db = mongoose.connection.db;
  fs.mkdirSync(backupDir, { recursive: true });
  for (const c of await db.listCollections().toArray()) {
    fs.writeFileSync(path.join(backupDir, `${c.name}.json`), JSON.stringify(await db.collection(c.name).find({}).toArray()));
  }
  const homes = await db.collection('households').find({ Status: 'Accepted', FamilyRef: { $type: 'string', $ne: '' } }).toArray();
  const map = homes.filter((h) => h.FamilyID !== h.FamilyRef).map((h) => [h.FamilyID, h.FamilyRef]);
  const taken = new Set((await db.collection('households').find({}, { projection: { FamilyID: 1 } }).toArray()).map((h) => h.FamilyID));
  if (map.some(([, ref]) => taken.has(ref))) throw new Error('A reference is already used as a family ID.');
  for (const [oldId, ref] of map) {
    for (const name of BY_FAMILY_ID) await db.collection(name).updateMany({ FamilyID: oldId }, { $set: { FamilyID: ref } });
    await db.collection('auditlogs').updateMany({ Target: oldId }, { $set: { Target: ref } });
    await db.collection('households').updateOne({ FamilyID: oldId }, { $set: { FamilyID: ref } });
  }
  // Anything left that still mentions an old ID, in any collection
  let left = 0;
  const olds = map.map(([o]) => o);
  for (const c of await db.listCollections().toArray()) {
    const text = JSON.stringify(await db.collection(c.name).find({}).toArray());
    for (const o of olds) if (text.includes(`"${o}"`)) { left += 1; console.log(`Still found in ${c.name}: one of the old IDs`); break; }
  }
  console.log(`Changed ${map.length} families. Old IDs still found: ${left}.`);
  await mongoose.disconnect();
}
main().catch((e) => { console.error('Could not finish:', e.message); process.exit(1); });
