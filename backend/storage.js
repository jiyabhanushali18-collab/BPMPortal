// storage.js — Where uploaded documents are kept.
// Only the "local" driver exists for now: a folder on this machine, for development.
// Cloudflare R2 (or any S3-compatible store) can be added here later without touching the routes.
// In production nothing is stored until STORAGE_DRIVER is set on purpose, because hosts like Render
// wipe their disk on every restart.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const driver = () => process.env.STORAGE_DRIVER || (process.env.NODE_ENV === 'production' ? '' : 'local');
const root = () => path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, 'uploads'));

// Keys are made here, never taken from a request: "<application id>/<32 hex characters>.<pdf|jpg|png>"
const KEY_PATTERN = /^\d+\/[a-f0-9]{32}\.(pdf|jpg|png)$/;
const fileFor = (key) => {
  if (!KEY_PATTERN.test(key)) throw new Error('Invalid storage key');
  return path.join(root(), key);
};

const isConfigured = () => driver() === 'local';

function newKey(appId, ext) {
  return `${appId}/${crypto.randomBytes(16).toString('hex')}${ext}`;
}

async function save(key, buffer) {
  const file = fileFor(key);
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await fs.promises.writeFile(file, buffer);
}

function open(key) {
  return fs.createReadStream(fileFor(key));
}

async function remove(key) {
  try {
    await fs.promises.unlink(fileFor(key));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

module.exports = { isConfigured, newKey, save, open, remove };
