// server.js — Bharapar SETU v4 (MongoDB Version)
const express   = require('express');
const cors      = require('cors');
const path      = require('path');
const rateLimit = require('express-rate-limit');
require('dotenv').config();
const connectDB = require('./db');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// Frontend is deployed separately on Vercel (https://bpmportal-frontend.vercel.app)
// Do not serve frontend static HTML from backend to avoid duplicate frontend instances

const loginLimiter  = rateLimit({ windowMs:15*60*1000, max:20, message:{success:false,message:'Too many attempts. Try again in 15 minutes.'} });
const googleLimiter = rateLimit({ windowMs:15*60*1000, max:40, message:{success:false,message:'Too many Google login attempts. Try again in 15 minutes.'} });
const regLimiter    = rateLimit({ windowMs:60*60*1000, max:10, message:{success:false,message:'Too many registrations. Try again in 1 hour.'} });
app.use('/api/auth/login',    loginLimiter);
app.use('/api/auth/google',   googleLimiter);
app.use('/api/auth/register', regLimiter);

if (process.env.NODE_ENV !== 'production') {
  app.use((req, res, next) => {
    if (req.url.startsWith('/api')) console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`);
    next();
  });
}

// Connect to MongoDB
connectDB();

app.use('/api/auth',         require('./routes/auth'));
app.use('/api/members',      require('./routes/members'));
app.use('/api/family',       require('./routes/family'));
app.use('/api/applications', require('./routes/applications'));
app.use('/api/eligibility',  require('./routes/eligibility'));
app.use('/api/dashboard',    require('./routes/dashboard'));
app.use('/api/officer',      require('./routes/officer'));

// ── PURGE endpoint (Admin only) ──────────────────────────────
app.post('/api/admin/purge', async (req, res) => {
  const { confirmCode } = req.body;
  if (confirmCode !== 'PURGE-BHARAPAR-CONFIRM')
    return res.status(400).json({ success:false, message:'Invalid confirmation code' });
  try {
    const { Member, FamilyMember, Application, WorkflowStep } = require('./models');
    await Member.deleteMany({});
    await FamilyMember.deleteMany({});
    await Application.deleteMany({});
    await WorkflowStep.deleteMany({});
    console.log('🗑️  MongoDB purged by admin at', new Date().toISOString());
    res.json({ success:true, message:'All data purged. Database ready for fresh registration.' });
  } catch(e) {
    console.error('Purge error:', e.message);
    res.status(500).json({ success:false, message:e.message });
  }
});

app.get('/api/health', (req, res) => res.json({
  status:'running', app:'Bharapar SETU v4 (MongoDB)',
  timestamp:new Date().toISOString()
}));

app.get('/', (req, res) => res.json({
  message: 'Bharapar SETU Backend API is running.',
  frontendURL: 'https://bpmportal-frontend.vercel.app',
  healthCheck: '/api/health'
}));
app.use((err, req, res, next) => { console.error(err.message); res.status(500).json({success:false,message:'Server error'}); });

const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
  console.log('');
  console.log('🏛️  Bharapar SETU v4 — Family Welfare Portal (MongoDB)');
  console.log('─────────────────────────────────────────────');
  console.log(`🚀  Server   → http://localhost:${PORT}`);
  console.log(`🔧  Health   → http://localhost:${PORT}/api/health`);
  console.log('─────────────────────────────────────────────');
  console.log('');
});
