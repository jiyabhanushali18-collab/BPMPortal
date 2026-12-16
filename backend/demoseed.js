// demoseed.js — Create, rebuild or remove the test accounts from the portal itself, on a development setup only
// (test sign-in on, never NODE_ENV=production; the server also refuses to start with both). It runs the same
// scripts/seed-demo.js as the command line, in a separate process, so the data is identical and its own guards apply.
// Progress is kept in memory: a restart forgets it, which also frees a run that was cut short.
const cp = require('node:child_process');
const path = require('node:path');
const mongoose = require('mongoose');
const { Member } = require('./models');
const devmode = require('./devmode');

const SCRIPT = path.join(__dirname, 'scripts', 'seed-demo.js');
const MAX_MINUTES = 5;
let job = { state: 'idle', action: '', startedAt: null, finishedAt: null, message: '' };

const status = () => ({ ...job });
const hasDemoAccounts = async () => (await Member.countDocuments({ IsDemo: true })) > 0;

// The last line the script printed, to say what went wrong
const lastLine = (text) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).pop()?.slice(0, 300) || 'It stopped without saying why.';

// `action`: 'rebuild' (also the first time) or 'remove'. Answers { ok } or { status, error }.
function start(action) {
  if (!devmode.enabled()) return { status: 404, error: 'Not found' };
  if (job.state === 'running') return { status: 409, error: 'This is already running. Please wait for it to finish.' };
  const args = [SCRIPT, ...(action === 'remove' ? ['--remove'] : []), '--hosted-test', `--confirm=${mongoose.connection.name || ''}`];
  const finish = (state, message) => { job = { ...job, state, finishedAt: new Date(), message }; };
  let tail = '';
  let child;
  try {
    child = cp.spawn(process.execPath, args, { cwd: __dirname, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    return { status: 500, error: 'We could not start it.' };
  }
  job = { state: 'running', action, startedAt: new Date(), finishedAt: null, message: '' };
  const keep = (chunk) => { tail = (tail + chunk.toString()).slice(-4000); };
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);
  const timer = setTimeout(() => child.kill(), MAX_MINUTES * 60000);
  child.on('error', () => { clearTimeout(timer); finish('error', 'We could not start it.'); });
  child.on('close', (code) => {
    clearTimeout(timer);
    if (code === 0) finish('done', action === 'remove' ? 'The test accounts were removed.' : 'The test accounts are ready.');
    else finish('error', lastLine(tail));
  });
  return { ok: true };
}

// For tests: forget any run
const reset = () => { job = { state: 'idle', action: '', startedAt: null, finishedAt: null, message: '' }; };

module.exports = { status, start, hasDemoAccounts, reset };
