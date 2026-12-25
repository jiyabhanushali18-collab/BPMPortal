// server.js — Bharapar SETU v4 (MongoDB Version)
const express   = require('express');
const cors      = require('cors');
const rateLimit = require('express-rate-limit');
require('dotenv').config();
const connectDB = require('./db');
const { verifyToken, requireAcceptedHousehold, requireStaff, requireAdmin } = require('./middleware/auth');
const { serverError } = require('./serverError');
const { perUser, perAddress } = require('./middleware/limits');

const app = express();
// Behind Render's proxy, so rate limits count each visitor rather than the proxy
app.set('trust proxy', 1);
app.disable('x-powered-by'); // don't advertise what the server runs on

// Safety headers on every answer. The API only ever sends data and files, never pages, so nothing may run,
// nothing may be shown inside another site's frame, and browsers must not guess file types.
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  // Only over HTTPS from now on (the live server always is)
  if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// Only the real frontend may call this API from a browser. Add more with CORS_ORIGINS (comma separated).
const allowedOrigins = (process.env.CORS_ORIGINS || 'https://bpmportal-frontend.vercel.app,http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin)) }));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
// Frontend is deployed separately on Vercel (https://bpmportal-frontend.vercel.app)
// Do not serve frontend static HTML from backend to avoid duplicate frontend instances

const googleLimiter = rateLimit({ windowMs:15*60*1000, max:40, message:{success:false,message:'Too many Google login attempts. Try again in 15 minutes.'} });
app.use('/api/auth/google', googleLimiter);
// Creating the test accounts from the sign-in page (development setup only): a few tries, however often it is checked
app.use('/api/auth/demo-seed', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, skip: (req) => req.method !== 'POST', message: { success: false, message: 'Too many tries. Please wait a few minutes.' } }));

if (process.env.NODE_ENV !== 'production') {
  app.use((req, res, next) => {
    if (req.url.startsWith('/api')) console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`);
    next();
  });
}

// A high ceiling per internet address on everything, then per-person limits once signed in (middleware/limits.js)
app.use('/api', perAddress);

// Tests run without a database
if (process.env.NODE_ENV !== 'test') connectDB();

const requireApplicationsOpen = require('./middleware/applicationsOpen');

// Everything except sign-in and the health check needs a signed-in user.
app.use('/api/auth',         require('./routes/auth'));   // /me checks the session itself
app.use('/api/family',       verifyToken, perUser, require('./routes/family'));
app.use('/api/notices',      verifyToken, perUser, require('./routes/notices'));
app.use('/api/helper',       verifyToken, perUser, require('./routes/helper'));
// Applications and their documents share one address, so the sign-in, the request count and the household check run
// once per request (two separate mounts ran them twice for every document request)
app.use('/api/applications', verifyToken, perUser, requireAcceptedHousehold, requireApplicationsOpen, require('./routes/applications'), require('./routes/documents'));
app.use('/api/eligibility',  verifyToken, perUser, requireAcceptedHousehold, requireApplicationsOpen, require('./routes/eligibility'));
app.use('/api/officer',      verifyToken, perUser, requireStaff, require('./routes/officer'));
app.use('/api/entries',      verifyToken, perUser, require('./routes/entries'));
app.use('/api/admin',        verifyToken, perUser, requireAdmin, require('./routes/admin'));

app.get('/api/health', (req, res) => res.json({
  status:'running', app:'Bharapar SETU v4 (MongoDB)',
  timestamp:new Date().toISOString()
}));

app.get('/', (req, res) => res.json({
  message: 'Bharapar SETU Backend API is running.',
  frontendURL: 'https://bpmportal-frontend.vercel.app',
  healthCheck: '/api/health'
}));
app.use((err, req, res, next) => {
  // A request that is too big, or not valid JSON, is the sender's mistake, not a server fault: say so plainly
  if (err?.type === 'entity.too.large') return res.status(413).json({ success: false, message: 'That is too much to send at once.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ success: false, message: 'Invalid request' });
  serverError(res, err);
});

module.exports = app;

// Start the server only when run directly (tests import the app without starting it)
if (require.main === module) {
  // A missing or example sign-in key, no Google client, or the test sign-in in production (configCheck.js)
  const problem = require('./configCheck').configProblem(process.env);
  if (problem) {
    console.error(`❌ ${problem} Refusing to start.`);
    process.exit(1);
  }

  // Every hour: put quiet applications back on the shared list, and remind holders the day before (spec R69)
  const { sweep } = require('./holds');
  setInterval(() => sweep().catch((e) => console.error('Hold check failed:', e.code || e.name)), 60 * 60 * 1000).unref();
  // One 30-day repayment reminder per sanctioned loan; the database claim prevents duplicates across restarts/workers.
  const { runLoanRepaymentReminders } = require('./loanReminders');
  const checkLoanReminders = () => runLoanRepaymentReminders().catch((e) => console.error('Loan repayment reminder check failed:', e.code || e.name));
  checkLoanReminders();
  // Bank details have their own key: warn when it is missing, and move anything saved before it existed (loanDisbursement.js)
  const loanDisbursement = require('./loanDisbursement');
  if (!loanDisbursement.hasBankKey()) console.warn('⚠️ BANK_DETAILS_KEY is not set: families cannot send bank details for a loan (see README.md).');
  else loanDisbursement.moveToBankKey(require('./models').LoanDisbursement)
    .then(({ moved, unreadable }) => { if (moved || unreadable) console.log(`Bank details moved to the new key: ${moved}; could not be read: ${unreadable}.`); })
    .catch((e) => console.error('Moving bank details to the new key failed:', e.code || e.name));
  setInterval(checkLoanReminders, 24 * 60 * 60 * 1000).unref();

  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log('');
    console.log('🏛️  Bharapar SETU v4 — Family Welfare Portal (MongoDB)');
    console.log('─────────────────────────────────────────────');
    console.log(`🚀  Server   → http://localhost:${PORT}`);
    console.log(`🔧  Health   → http://localhost:${PORT}/api/health`);
    if (process.env.DEV_LOGIN === 'true') console.log('🧪  Test sign-in is ON (development only)');
    console.log('─────────────────────────────────────────────');
    console.log('');
  });
}
