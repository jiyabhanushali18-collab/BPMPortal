# Bharapar SETU # V1

Online office for Shree Bharapar Pragati Mandal. Families register their household and apply for education scholarships and loans; the trust reviews, decides and pays.

- What to build: [MASTER_SPEC.md](MASTER_SPEC.md)
- What to do next: [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)
- Rules for Claude Code: [CLAUDE.md](CLAUDE.md)

## What it is made of
| Part | Technology | Hosted on |
|---|---|---|
| Frontend (`frontend/`) | React, Vite, Tailwind CSS | Vercel |
| Backend (`backend/`) | Node.js, Express, MongoDB (Mongoose) | Render |
| Sign-in | Google account, then a session token | — |

## Run it on your computer
You need Node.js 18 or newer, a MongoDB database (a free MongoDB Atlas database or a local one), and a Google OAuth client ID.

### 1. Backend
```
cd backend
npm install
copy .env.example .env      (macOS/Linux: cp .env.example .env)
```
Fill in `backend/.env`:

| Setting | What to put |
|---|---|
| `MONGODB_URI` | Your MongoDB connection string |
| `JWT_SECRET` | A long random text of your own, **at least 32 characters**. Make one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. The server will not start without it, or with an example text |
| `BANK_DETAILS_KEY` | A second long random text, at least 32 characters, made the same way. It locks loan bank details. **Set it once and keep a safe copy: if it is lost or changed, saved bank details cannot be read again.** Without it, families cannot send bank details |
| `GOOGLE_CLIENT_ID` | From Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web). Add `http://localhost:5173` as an authorised origin |
| `CORS_ORIGINS` | Websites allowed to call the API, comma separated. Include `http://localhost:5173` for local work and your Vercel address for production |
| `PORT`, `NODE_ENV` | Optional. Defaults to 3000 |
| `STORAGE_DRIVER` | `local` keeps uploaded documents in a folder on this machine (fine for development). **In production leave it unset: uploads are refused until a real file store is set up**, because Render wipes its disk on every restart |
| `SMTP_*`, `FROM_EMAIL` | Only needed once email is used |

Then start it:
```
npm run dev
```
Check `http://localhost:3000/api/health` shows "running".

### 2. Frontend
```
cd frontend
npm install
copy .env.example .env
```
Fill in `frontend/.env`:

| Setting | What to put |
|---|---|
| `VITE_GOOGLE_CLIENT_ID` | The same Google client ID |
| `VITE_API_BASE_URL` | Leave empty locally (Vite forwards `/api` to port 3000). Set to the Render address in production |

Then start it:
```
npm run dev
```
Open `http://localhost:5173` and sign in with Google.

## Checks
- Backend tests: `cd backend && npm test` (no database needed)
- Frontend: `cd frontend && npm run lint` and `npm run build`

## Staff roles
There are four staff roles: **Verifier** (checks documents), **Committee**, **Trustee / Treasurer** and **Administrator**. Everyone else is a family member.

- **The first Administrator and the first Verifier:** each signs in to the portal once, then run
  `cd backend && node scripts/make-admin.js their-google-email@example.com` (Administrator) and
  `cd backend && node scripts/make-admin.js their-google-email@example.com Verifier`.
  This is only for setting up: a Verifier never decides their own family, so the first one cannot get the role in the portal. Their families are then accepted by another Verifier.
- **Everyone else:** an Administrator opens the **Admin** tab and picks a role for each person. A staff role can be given only once a Verifier has accepted that person's family. Every change is recorded.
- **The approval limit** (Admin tab): the amount up to which the committee can approve on its own. Above it, the Trustee / Treasurer also approves. Leave it empty until the Mandal decides: every amount then goes to the Trustee / Treasurer.

## Opening applications

Scholarship and loan applications are **closed until an Administrator opens them** (Admin → How work moves). This is so on every server, your own computer too: to try applications locally, sign in as **Ada Admin** and open them once. Family registration works either way.

## Trying the portal with demo data
You can try every screen and every role without Google accounts.

1. In `backend/.env`, set `DEV_LOGIN=true`, then restart the backend.
2. Fill the database with made-up data: `cd backend && npm run seed:demo`
3. Open the sign-in page. A **Test accounts** box lists about seventy accounts, grouped (Staff, Registration, Joining, Same person, Scholarships, Loans and more), each with a note about what to try. Search it by name or situation, then click one to sign in.

The demo has applications at every stage: waiting at Document check, with the committee, waiting for the Trustee, approved and waiting for payment, sent back for corrections, and not approved. The sample documents are small real PDFs, so **View** works.

- **Start over:** `npm run seed:demo` again. It removes the earlier demo data first.
- **Remove it:** `npm run seed:demo -- --remove`. This removes only the demo data.
- **Many more families:** the script also adds 30 extra made-up families (DEMO-B…, three applications each, spread over every stage) so the lists have something to scroll. `npm run seed:demo -- --many=200` adds more, `--many=0` adds none. These families are not in the test sign-in list. The accounts, the situations they cover and the checks on them live in `backend/scripts/demo-more.js` and `backend/test/demoMore.test.js`.
- **From the portal itself (a development setup, so no command line):** with `DEV_LOGIN=true` and `NODE_ENV` not `production`, a sign-in page with no test accounts shows **Create test accounts**. After that, sign in as **Ada Admin** and use **Rebuild test accounts** or **Remove test accounts** on the Admin page. It runs the same script, only touches the made-up DEMO accounts and families, and does not exist on a real server. Rebuilding starts every test account over. Free hosting may take about a minute.
- **A hosted database that is NOT live** (for example your testers' site, before launch): the script refuses by default, so a hosted database is only filled on purpose. Run it from your own computer, with the database address on the command line, and its name typed again to confirm:
  - PowerShell: `$env:MONGODB_URI="mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/DBNAME?retryWrites=true&w=majority"; cd backend; npm run seed:demo -- --hosted-test --confirm=DBNAME`
  - Mac or Linux: `cd backend && MONGODB_URI="mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/DBNAME?retryWrites=true&w=majority" npm run seed:demo -- --hosted-test --confirm=DBNAME`

  It leaves everything that is not demo data alone, rebuilds only the DEMO accounts and families, and sets the approval limit to ₹50,000 (your old value is saved and restored by `--remove`). `--remove` needs the same two flags. The sample documents are saved on your own computer, so **View** on them will not open on the hosted site. Never do this to a live database, and keep the address (it holds the password) out of any file you commit.
- **Safe by design:** the test sign-in only works when `DEV_LOGIN=true`, is always refused when `NODE_ENV=production` (the server will not even start), and can only sign in as the demo accounts, never a real person. When test sign-in is off, demo accounts stop working, including any still signed in. The seed script also refuses to run in production, and against a database that is not on your computer unless you add the two flags above.

## Screens and their addresses
Every screen has its own address, so the Back button, Refresh and shared links work. For example `/family`, `/family/members/7`, `/applications`, `/applications/12`, `/applications/12/edit`, `/review`, `/review/12`, `/team`, `/overview` and `/admin`. The list is at the top of `frontend/src/App.jsx`. An address holds only a record number: the server still checks that the signed-in person may see that record. Someone who is signed out is asked to sign in and then lands on the same address.

## Changing colours
Edit **only** `frontend/src/index.css`. The whole portal, the browser theme colour and the app manifest follow it.

## Deploying
- Backend on Render: start command `npm start`, with the same settings as `.env` added as environment variables. Set `CORS_ORIGINS` to the real frontend address.
- Frontend on Vercel: root folder `frontend`, with `VITE_GOOGLE_CLIENT_ID` and `VITE_API_BASE_URL` set. `frontend/vercel.json` sends every address to the app, so opening a link such as `/applications/12` directly works.
