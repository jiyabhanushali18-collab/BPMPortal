// scripts/backupFile.js — How a backup file is written and read (Admin → Downloads → Full backup; scripts/backup.js and
// scripts/restore.js)
// A backup holds every family's personal details, so the file is always locked with a password: the whole database is
// turned into text (EJSON, which keeps dates and IDs exactly), compressed, then encrypted with AES-256-GCM. The key
// comes from the password (scrypt, with a fresh random salt each time). Without the password the file cannot be read,
// and any change to the file is detected when it is opened.
const crypto = require('crypto');
const zlib = require('zlib');
const { BSON } = require('mongodb');

const MAGIC = Buffer.from('SETUBAK1'); // marks the file and its format
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const MIN_PASSWORD = 12;

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new Error(`BACKUP_PASSPHRASE must be set in backend/.env, at least ${MIN_PASSWORD} characters long.`);
  }
}

const keyOf = (password, salt) => crypto.scryptSync(password, salt, 32, SCRYPT);

// { meta, collections: { name: [documents] } } → the locked file's bytes
function lock(content, password) {
  checkPassword(password);
  const plain = zlib.gzipSync(Buffer.from(BSON.EJSON.stringify(content, { relaxed: false }), 'utf8'));
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyOf(password, salt), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

// The locked file's bytes → { meta, collections }. A wrong password or a damaged file is refused.
function unlock(bytes, password) {
  checkPassword(password);
  if (bytes.length < 52 || !bytes.subarray(0, 8).equals(MAGIC)) throw new Error('This is not a Bharapar SETU backup file.');
  const salt = bytes.subarray(8, 24);
  const iv = bytes.subarray(24, 36);
  const tag = bytes.subarray(36, 52);
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyOf(password, salt), iv);
  decipher.setAuthTag(tag);
  let plain;
  try {
    plain = Buffer.concat([decipher.update(bytes.subarray(52)), decipher.final()]);
  } catch {
    throw new Error('The password is wrong, or the file is damaged.');
  }
  return BSON.EJSON.parse(zlib.gunzipSync(plain).toString('utf8'), { relaxed: false });
}

// Every collection of the database, as it is now (the system ones aside)
async function copyDatabase(db) {
  const names = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
  const collections = {};
  let records = 0;
  for (const name of names) {
    collections[name] = await db.collection(name).find({}).toArray();
    records += collections[name].length;
  }
  return { names, collections, records };
}

// Which database, for messages: the host and database name only, never the user name or password
function describeUri(uri) {
  try {
    const u = new URL(uri);
    return `${u.hostname}${u.pathname && u.pathname !== '/' ? u.pathname : ''}`;
  } catch {
    return 'the database';
  }
}

module.exports = { lock, unlock, describeUri, checkPassword, copyDatabase, MIN_PASSWORD };
