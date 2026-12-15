// middleware/limits.js — How often one person may use the portal, so a single account (or a stolen sign-in)
// cannot flood it. Limits are counted per signed-in person, not per internet address, because a whole
// office can share one address. The numbers are well above what the screens need, including their refreshes.
const { rateLimit, MemoryStore } = require('express-rate-limit');

const stores = [];
const limiter = ({ minutes, max, message, skip, key = (req) => String(req.user.memberID) }) => {
  const store = new MemoryStore();
  stores.push(store);
  return rateLimit({ windowMs: minutes * 60 * 1000, max, store, keyGenerator: key, skip, message: { success: false, message } });
};

const reads = limiter({ minutes: 1, max: 300, message: 'Too many requests. Please wait a minute and try again.' });
const writes = limiter({
  minutes: 1, max: 30,
  skip: (req) => req.method === 'GET',
  message: 'You are doing that too quickly. Please wait a minute and try again.',
});
// Sending files: adding a document, or a new application with its documents
const uploads = limiter({
  minutes: 10, max: 20,
  skip: (req) => !(req.method === 'POST' && /^\/(submit|\d+\/documents)$/.test(req.path)),
  message: 'You have sent a lot of files just now. Please wait a few minutes and try again.',
});

// Run after the sign-in check. Counted once per request, even where two routers share a path.
function perUser(req, res, next) {
  if (req.limitsChecked) return next();
  req.limitsChecked = true;
  reads(req, res, () => writes(req, res, () => uploads(req, res, next)));
}

// Before sign-in: a high ceiling per internet address, only to stop floods
const perAddress = limiter({
  minutes: 15, max: 3000,
  key: (req) => req.ip,
  message: 'Too many requests. Please wait a few minutes and try again.',
});

// The Team chat: posting and reporting
const chat = limiter({ minutes: 1, max: 30, message: 'You are sending messages too quickly. Please wait a minute.' });
const aiCorrections = limiter({ minutes: 10, max: 15, message: 'You have requested a lot of wording suggestions. Please wait a few minutes or continue editing manually.' });

// For tests: start every test with nothing counted
const resetLimits = () => stores.forEach((s) => s.resetAll());

module.exports = { perUser, perAddress, chat, aiCorrections, resetLimits };
