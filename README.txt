╔══════════════════════════════════════════════════════════════════╗
║          BHARAPAR SETU — v4 Complete Package                     ║
║          Shree Bharapar Pragati Mandal (Regd.)                   ║
╚══════════════════════════════════════════════════════════════════╝

QUICK START (5 steps)
─────────────────────
1. Install Node.js 18+  →  https://nodejs.org
2. Install MS SQL Server (any edition, 2014+)
3. Open SSMS → run backend/setup.sql  (creates DB + demo users)
4. Edit backend/.env → set DB_SERVER, DB_USER, DB_PASSWORD
5. Open terminal:
      cd backend
      npm install
      npm run dev
6. Open browser → http://localhost:3000

DEMO LOGIN CREDENTIALS  (created by setup.sql)
──────────────────────────────────────────────
  Role       Mobile        Password
  ─────────  ───────────   ────────────
  Member     9820901784    Password@123
  Member     9988776655    Password@123
  Approver   9111111111    Password@123
  Admin      9000000000    Password@123

BROWSER TESTING (no backend needed)
─────────────────────────────────────
Open frontend/BharaparSETU-Standalone.html directly in browser.
The UI, forms, and policy validation work without a backend.
Data operations require the backend running on localhost:3000.

FOLDER STRUCTURE
─────────────────
BharaparSETU-v4/
├── frontend/
│   ├── index.html                    Full app (served by backend)
│   ├── BharaparSETU-Standalone.html  Open directly in browser
│   ├── LOGO.png                      Shree Bharapar Pragati Mandal logo
│   ├── manifest.json                 PWA config
│   └── sw.js                         Service worker
├── backend/
│   ├── .env                          ← EDIT THIS with your DB credentials
│   ├── server.js                     Express server entry point
│   ├── db.js                         MS SQL Server connection
│   ├── setup.sql                     Run once in SSMS to set up database
│   ├── package.json                  Node.js dependencies
│   ├── mailer.js                     Email notification system
│   └── routes/
│       ├── auth.js                   Login / Registration
│       ├── family.js                 Family tree CRUD
│       ├── members.js                Member profiles
│       ├── applications.js           Loan & Scholarship applications
│       ├── eligibility.js            Policy 2023-24 engine
│       ├── officer.js                Approver workflow
│       └── dashboard.js              Dashboard data
├── SETUP.md                          Detailed setup guide
└── README.txt                        This file

TROUBLESHOOTING
───────────────
"Cannot reach server" toast:
  → Backend is not running. Run: cd backend && npm run dev

Login fails after mobile check succeeds:
  → DB connection error. Check .env DB_SERVER setting.
  → Try: DB_SERVER=localhost\SQLEXPRESS  (for Express edition)
  → Open browser F12 → Console for detailed error

SQL Server connection error:
  → Ensure SQL Server service is running (Windows Services)
  → Run setup.sql in SSMS first
  → Check DB_USER has permission to KutumbSevaDB

Support: Check SETUP.md for full troubleshooting guide.
