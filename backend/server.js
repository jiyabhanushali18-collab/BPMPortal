// server.js — Bharapar SETU v4
const express   = require('express');
const cors      = require('cors');
const path      = require('path');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../frontend')));

const loginLimiter = rateLimit({ windowMs:15*60*1000, max:20, message:{success:false,message:'Too many attempts. Try again in 15 minutes.'} });
const regLimiter   = rateLimit({ windowMs:60*60*1000, max:10, message:{success:false,message:'Too many registrations. Try again in 1 hour.'} });
app.use('/api/auth/login',    loginLimiter);
app.use('/api/auth/register', regLimiter);

if (process.env.NODE_ENV !== 'production') {
  app.use((req, res, next) => {
    if (req.url.startsWith('/api')) console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`);
    next();
  });
}

app.use('/api/auth',         require('./routes/auth'));
app.use('/api/members',      require('./routes/members'));
app.use('/api/family',       require('./routes/family'));
app.use('/api/applications', require('./routes/applications'));
app.use('/api/eligibility',  require('./routes/eligibility'));
app.use('/api/dashboard',    require('./routes/dashboard'));
app.use('/api/officer',      require('./routes/officer'));

// Manual migration trigger
app.post('/api/migrate', async (req, res) => {
  try {
    const { runMigration } = require('./migrate');
    await runMigration();
    res.json({ success: true, message: 'Migration completed' });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// ── PURGE endpoint (Admin only) ──────────────────────────────
app.post('/api/admin/purge', async (req, res) => {
  const { confirmCode } = req.body;
  if (confirmCode !== 'PURGE-BHARAPAR-CONFIRM')
    return res.status(400).json({ success:false, message:'Invalid confirmation code' });
  try {
    const { poolPromise, sql } = require('./db');
    const pool = await poolPromise;
    // Disable all FK constraints, delete all rows, re-enable
    await pool.request().query('EXEC sp_MSforeachtable \'ALTER TABLE ? NOCHECK CONSTRAINT ALL\'');
    await pool.request().query('DELETE FROM ApplicationWorkflow');
    await pool.request().query('DELETE FROM Applications');
    await pool.request().query('DELETE FROM FamilyMembers');
    await pool.request().query('DELETE FROM Members');
    await pool.request().query('EXEC sp_MSforeachtable \'ALTER TABLE ? WITH CHECK CHECK CONSTRAINT ALL\'');
    // Reset identity seeds
    for (const tbl of ['ApplicationWorkflow','Applications','FamilyMembers','Members']) {
      try { await pool.request().query(`DBCC CHECKIDENT ('${tbl}', RESEED, 0)`); } catch(e){}
    }
    console.log('🗑️  Database purged by admin at', new Date().toISOString());
    res.json({ success:true, message:'All data purged. Database ready for fresh registration.' });
  } catch(e) {
    console.error('Purge error:', e.message);
    res.status(500).json({ success:false, message:e.message });
  }
});

app.get('/api/health', (req, res) => res.json({
  status:'running', app:'Bharapar SETU v4',
  database:process.env.DB_DATABASE, timestamp:new Date().toISOString()
}));

app.get('*', (req, res) => res.sendFile(path.join(__dirname, '../frontend/index.html')));
app.use((err, req, res, next) => { console.error(err.message); res.status(500).json({success:false,message:'Server error'}); });

const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
  console.log('');
  console.log('🏛️  Bharapar SETU v4 — Family Welfare Portal');
  console.log('─────────────────────────────────────────────');
  console.log(`🚀  Server   → http://localhost:${PORT}`);
  console.log(`🔧  Health   → http://localhost:${PORT}/api/health`);
  console.log('─────────────────────────────────────────────');

  // Auto-run migration to ensure all columns exist
  try {
    const { runMigration } = require('./migrate');
    await runMigration();
  } catch(e) {
    console.error('Migration warning (server still running):', e.message);
  }
  console.log('');
});
