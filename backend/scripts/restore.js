// scripts/restore.js — Open a backup (scripts/backup.js), check it, and if asked put it back into a database
//
//   node scripts/restore.js <file>
//       Only checks it: opens it with BACKUP_PASSPHRASE and lists what it holds. Changes nothing.
//   node scripts/restore.js <file> --restore
//       Puts it into the database in RESTORE_MONGODB_URI (backend/.env, or typed before the command). Every collection
//       in the copy replaces the one there. Refused if RESTORE_MONGODB_URI is not set, and refused for the live database
//       (the same address as BACKUP_MONGODB_URI) unless --replace-live is added as well.
//
// Restoring the live database replaces what families entered since the copy was made. Try it on a spare database first.
// The indexes are made again by the backend when it next starts.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const { MongoClient } = require('mongodb');
const { unlock, describeUri } = require('./backupFile');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const restore = args.includes('--restore');
const replaceLive = args.includes('--replace-live');
const BATCH = 1000;

(async () => {
  if (!file) {
    console.error('Usage: node scripts/restore.js <backup file> [--restore] [--replace-live]');
    process.exit(1);
  }
  const content = unlock(fs.readFileSync(file), process.env.BACKUP_PASSPHRASE);
  const { meta, collections } = content;
  console.log(`Backup of ${meta.from || meta.database}, made ${new Date(meta.at).toISOString()}: ${meta.records} records`);
  for (const [name, docs] of Object.entries(collections)) console.log(`  ${name}: ${docs.length}`);
  if (!restore) {
    console.log('\nThe file opens and is complete. Nothing was changed (add --restore to put it back).');
    return;
  }
  const target = process.env.RESTORE_MONGODB_URI;
  if (!target) throw new Error('Set RESTORE_MONGODB_URI to the database to put it into.');
  if (process.env.BACKUP_MONGODB_URI && target === process.env.BACKUP_MONGODB_URI && !replaceLive) {
    throw new Error('That is the live database. Add --replace-live if you really mean to replace it.');
  }
  const client = new MongoClient(target, { serverSelectionTimeoutMS: 30000 });
  await client.connect();
  try {
    const db = client.db();
    for (const [name, docs] of Object.entries(collections)) {
      const col = db.collection(name);
      await col.deleteMany({});
      for (let i = 0; i < docs.length; i += BATCH) await col.insertMany(docs.slice(i, i + BATCH), { ordered: false });
      console.log(`  put back ${name}: ${docs.length}`);
    }
    console.log(`\nRestored into ${describeUri(target)}.`);
  } finally {
    await client.close();
  }
})().catch((e) => {
  console.error(`Not restored: ${e.message}`);
  process.exit(1);
});
