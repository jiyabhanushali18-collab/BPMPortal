# KutumbSeva v4 — Setup & Upgrade Guide
# Family Welfare Portal with BPM Integration

## WHAT'S NEW IN v4 (vs your uploaded v3)
```
✅ DB:  FamilyMembers — full fields (DOB, Gender, BloodGroup, Education, School, Married, UID, MedInsurance)
✅ DB:  Members      — IsBPMMember, BPMDept, BPMPosition, BPMMemberSince columns added
✅ DB:  WorkflowSteps table — 4-step approval workflow per application
✅ DB:  OTPTokens table (for future OTP login upgrade)
✅ DB:  Duplicate name INDEX on FamilyMembers.Name (cross-family validation)
✅ API: /api/members/search/name?q=   — live duplicate name check
✅ API: /api/family/add               — validates unique names before adding
✅ API: /api/eligibility/check-loan   — full loan tier engine + EMI calculator
✅ API: /api/eligibility/check-scholarship — Policy 2023-24 full rules engine
✅ API: /api/applications/submit      — AppUID (APP-YY-XXXX), AcademicYear, workflow creation
✅ API: /api/officer/applications/:id — advances workflow steps on approve/reject
✅ UI:  Profile tab  — BPM Membership section (dept, position, member since)
✅ UI:  Family Tree  — All new columns (DOB, Gender, Blood, Education, School, Marital, UID)
✅ UI:  Add Member modal — full fields + live duplicate name check
✅ UI:  Tree visualization — shows gender emoji, blood group, education, UID per card
✅ UI:  Fonts         — system fonts (works offline, no Google Fonts CDN needed)
```

## FILE STRUCTURE
```
kutumbseva-v4/
├── backend/
│   ├── server.js              (unchanged from v3)
│   ├── db.js                  (upgraded — reads all config from .env)
│   ├── .env                   (fill in your DB credentials)
│   ├── setup.sql              (upgraded — run this to upgrade your database)
│   ├── package.json
│   └── routes/
│       ├── auth.js            (unchanged from v3)
│       ├── dashboard.js       (unchanged from v3)
│       ├── members.js         (upgraded — BPM fields, duplicate name search)
│       ├── family.js          (upgraded — full fields, UID generation, dupe check)
│       ├── applications.js    (upgraded — AppUID, AcademicYear, workflow, Policy 2023-24)
│       ├── eligibility.js     (upgraded — Policy 2023-24 scholarship bands, EMI calc)
│       └── officer.js         (upgraded — workflow-aware approve/reject, full stats)
└── frontend/
    ├── index.html             (upgraded — BPM profile, full family table, dupe check UI)
    ├── manifest.json          (unchanged)
    └── sw.js                  (unchanged)
```

═══════════════════════════════════════════════════════════
## STEP 1 — Configure Database Connection
═══════════════════════════════════════════════════════════

Edit backend/.env:
```
DB_SERVER=localhost          # or your SQL Server hostname/IP
DB_PORT=1433
DB_DATABASE=KutumbSevaDB
DB_USER=kutumb_user
DB_PASSWORD=Password@123    # change this in production!
JWT_SECRET=change-me-to-long-random-string
PORT=3000
```

═══════════════════════════════════════════════════════════
## STEP 2 — Upgrade the Database
═══════════════════════════════════════════════════════════

Open SQL Server Management Studio (SSMS) or sqlcmd:

Option A — SSMS:
  File → Open → Query → select setup.sql → Execute (F5)

Option B — Command line:
  sqlcmd -S localhost -U kutumb_user -P "Password@123" -i backend/setup.sql

The script is safe to run on existing data:
  • Creates database if not exists
  • Adds NEW columns only if they don't already exist (ALTER TABLE ... IF NOT EXISTS)
  • Creates WorkflowSteps and OTPTokens tables if missing
  • Seeds demo data only if Members table is empty
  • Will NOT delete or overwrite existing records

═══════════════════════════════════════════════════════════
## STEP 3 — Install & Start
═══════════════════════════════════════════════════════════

cd backend
npm install
npm run dev       # development (auto-restart on changes)
# OR
npm start         # production

Open http://localhost:3000

═══════════════════════════════════════════════════════════
## DEMO CREDENTIALS (all use password: Password@123)
═══════════════════════════════════════════════════════════

Mobile        Name           Role      Login
──────────────────────────────────────────────────────────
9820901784    Ramesh Patil   Member    Mobile + Password@123
9988776655    Sunita Devi    Member    Mobile + Password@123
9111111111    Arvind Mehta   Approver  Mobile + Password@123
9000000000    Admin User     Admin     Mobile + Password@123

UI role themes:
  Member   → Blue theme
  Approver → Green theme
  Admin    → Navy/Purple theme

═══════════════════════════════════════════════════════════
## NEW API ENDPOINTS (v4 additions)
═══════════════════════════════════════════════════════════

Duplicate name check (live search):
  GET  /api/members/search/name?q=Amit
  → Returns: {found:true/false, message, duplicate:{UID, HeadName, FamilyID}}

Scholarship eligibility (Policy 2023-24):
  POST /api/eligibility/check-scholarship
  Body: {eduLevel, stream, dob, married, totalExpenses, parentContrib, otherScholarship, lastMarks}
  → Returns: {eligible, loanOnly, band, eligibleAmount, errors, warnings, info}

Loan eligibility + EMI:
  POST /api/eligibility/check-loan
  Body: {fatherIncome, motherIncome, otherIncome, dependents, siblingsInCollege, amount}
  → Returns: {tier, maxLoan, emi:{amount, emi, years, label}, documents}

Workflow tracking:
  GET  /api/officer/workflow/:appID
  → Returns: [{StepIndex, Label, Status, ActorName, CompletedAt}]

═══════════════════════════════════════════════════════════
## SCHOLARSHIP POLICY 2023-24 (implemented in eligibility.js)
═══════════════════════════════════════════════════════════

Standard 1–8  (Primary):            Max ₹20,000/AY
Standard 9–12 (Secondary/HS):       Max ₹30,000/AY (₹75,000 if 80%+ results)
Diploma / ITI:                       Max ₹50,000/AY
Graduation Commerce/Arts:            Max ₹50,000/AY (₹75,000 if 80%+)
Graduation Science/Engineering:      Max ₹1,00,000/AY (₹1,50,000 if 80%+)
PG / Professional:                   LOAN only, max ₹2,00,000/AY
Overseas (Graduation+):              Max ₹75,000/AY

Rules enforced:
  • Parent must contribute min 25% of total expenses (Graduation+)
  • Other scholarships deducted from eligible amount (Rule 11)
  • Hostel: ₹1,500/month for Std 7+ studying away from home
  • Married applicants: only eligible at PG+ level
  • No duplicate scholarship in same Academic Year for same student

═══════════════════════════════════════════════════════════
## PRODUCTION HOSTING
═══════════════════════════════════════════════════════════

Windows Server:
  1. Install Node.js 18+ from nodejs.org
  2. Install PM2: npm install -g pm2
  3. Run: pm2 start backend/server.js --name kutumbseva
  4. Auto-start: pm2 startup && pm2 save
  5. Nginx/IIS as reverse proxy to port 3000

SQL Server hosting:
  - Keep existing SQL Server — no migration needed
  - Just run setup.sql once to add new tables/columns

Cloud options:
  - Azure (SQL Server managed instance + Node.js App Service)
  - AWS EC2 + RDS SQL Server
  - Render.com (Node.js) + Azure SQL
