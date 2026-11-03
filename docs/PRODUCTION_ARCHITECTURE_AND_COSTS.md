# Bharapar SETU — Production Architecture and Infrastructure Costs

| | |
|---|---|
| **Document status** | Draft for review |
| **Version** | 1.0 |
| **Date** | 2026-10-28 |
| **Scope** | First production release, about 1,000 users |
| **Related documents** | `MASTER_SPEC.md` (what to build), `docs/IMPLEMENTATION_PLAN.md` (build order) |
| **Code changes made for this document** | None |

---

## 1. Summary

**Recommendation:** keep the existing stack (React on Vercel, Node/Express on Render, MongoDB on Atlas) and add three things: private file storage, a notification service, and monitoring. Do not introduce microservices, containers or queues at this size.

| | |
|---|---|
| **Recommended setup** | Cost-efficient setup with Vercel Pro (Option A+, §10) |
| **Estimated cost** | **≈ ₹3,250 per month, ≈ ₹39,000 per year**, excluding GST |
| **Cheapest possible** | ≈ ₹1,450 per month (Option A), with a licence caveat on Vercel (§4.2) |
| **Robust alternative** | ≈ ₹18,000 per month (Option B). More than 1,000 users need |
| **Capacity** | Comfortable for 1,000 users. Scales to roughly 10,000 users by changing plan sizes, not by redesign (§5) |
| **Main risks to settle** | Database backup depth, data residency, Vercel licence terms (§11) |

**How to read prices.** Each price carries a confidence marker:

| Marker | Meaning |
|---|---|
| ✔ | Verified on the vendor's official page on 2026-10-28 |
| ◐ | From a secondary source or partly verified. Re-check before budgeting |
| ≈ | Our estimate |

---

## 2. Assumptions

| # | Assumption | Basis |
|---|---|---|
| A1 | 1,000 registered users, about 350 households | Requirement |
| A2 | About 300 monthly active users; peak 30 at the same time | ≈ Estimate |
| A3 | 300 applications a year, about 10 documents each, 1–2 MB each | ≈ Estimate |
| A4 | Document storage grows about 5 GB a year; target 7 years kept | ≈ Estimate (retention is undecided, P6 in the spec) |
| A5 | Database under 1 GB for the first 3 years | ≈ Estimate |
| A6 | Under 5,000 emails a month | ≈ Estimate |
| A7 | Exchange rate **₹90 per US$** | ≈ Assumption, not verified. Prices change |
| A8 | All prices exclude GST. Overseas software services usually attract 18% GST. Confirm with the Mandal's accountant | ≈ |
| A9 | Region: Singapore for the API and database, nearest to India for the API host | See §11 |
| A10 | Load estimates must be confirmed with a load test before launch | — |

---

## 3. System architecture

### 3.1 What exists today

| Part | Current technology | Source |
|---|---|---|
| Frontend | React 18, Vite 6, Tailwind CSS 3, Google sign-in button | `frontend/package.json` |
| Backend | Node.js, Express 4, Mongoose 9, JWT, `google-auth-library`, `nodemailer`, `express-rate-limit` | `backend/package.json` |
| Database | MongoDB | `backend/db.js` |
| Hosting | Frontend on Vercel, backend on Render | Project history |
| Tests | 13 backend security tests; no frontend tests | `backend/test/` |
| CI/CD | None | — |
| File storage | None | — |
| Email | `nodemailer` is installed but unused | `backend/mailer.js` |

### 3.2 Target architecture

A **single backend application** ("modular monolith"), a managed database, and private file storage. This is deliberately simple.

```
                       ┌────────────────────────────┐
   Browser / phone ───▶│  Frontend (Vercel CDN)     │  static React app
                       └──────────────┬─────────────┘
                                      │ HTTPS, JSON
                                      ▼
                       ┌────────────────────────────┐        ┌─────────────────────┐
                       │  Backend API (Render)      │───────▶│  Google sign-in     │
                       │  Node.js + Express         │        │  (verify ID token)  │
                       │  • sign-in & permissions   │        └─────────────────────┘
                       │  • households, applications│
                       │  • status & audit history  │        ┌─────────────────────┐
                       │  • eligibility rules       │───────▶│  Email provider     │
                       │  • notification service    │        │  (Resend or SMTP)   │
                       └───────┬──────────────┬─────┘        └─────────────────────┘
                               │              │
                               ▼              ▼ signed, short-lived links
                 ┌──────────────────┐   ┌──────────────────────┐
                 │ MongoDB Atlas    │   │ Cloudflare R2        │
                 │ (database,       │   │ (private documents)  │
                 │  daily backups)  │   └──────────▲───────────┘
                 └──────────────────┘              │ upload / download
                                                   │ goes straight to storage
                                          Browser ─┘ (not through the API)

   Monitoring: Sentry (errors) · UptimeRobot (is it up) · Render logs
   Later:      DigiLocker · WhatsApp · SMS OTP  (plug into the same API, §8)
```

### 3.3 Components

| Component | Role | Notes |
|---|---|---|
| **Frontend** | The portal screens | Static files served from a CDN. Nothing to scale |
| **Backend API** | All rules and data access | One service. Stateless, so more copies can run later |
| **Database** | Households, people, applications, history, settings | One managed cluster |
| **File storage** | Uploaded documents | Private. Files travel directly between the browser and storage using short-lived links, so large uploads never load the API |
| **Authentication** | Google sign-in, then a session token | Already built. Roles are stored in the database |
| **Notification service** | Sends messages when something happens | Built as a module inside the API with plug-in channels: in-portal and email now, WhatsApp later |
| **Scheduled jobs** | Daily staff summary, reminders | One scheduled task. Render cron job (≈ small cost, §4.6) |
| **Monitoring** | Errors and uptime | Sentry and UptimeRobot |

### 3.4 How data flows

**Sign-in.** Browser gets a Google token → API verifies it with Google → API returns a session token. Every later request carries that token. The API looks up the user's household and role in the database on each request.

**Submitting an application.**
1. Browser asks the API for the form rules and the eligibility result.
2. Browser asks the API for a short-lived upload link for each document, then uploads straight to storage.
3. Browser submits the form. The API checks permissions, saves the application, locks it, writes the history entry, and asks the notification service to tell the applicant.

**Staff review.** Staff open their queue. The API returns only applications at their stage and only the fields their role may see. Every decision is saved with who, when and why.

**Viewing a document.** Browser asks the API. The API checks permission, logs the view, and returns a link that expires in a few minutes.

### 3.5 What we deliberately leave out

| Not included | Why |
|---|---|
| Microservices, Kubernetes, Docker orchestration | Far more operating effort than 1,000 users justify |
| Message queue (Redis, RabbitMQ) | Email volume is tiny. A simple in-app queue is enough. Add one at ~50,000 messages a month |
| Separate search engine | Database indexes are enough |
| Separate cache layer | Not needed at this load |
| Multi-region deployment | Not needed. Backups and a restore plan cover the real risk |

---

## 4. Technology stack and hosting

### 4.1 Recommended stack

| Layer | Choice | Why | Change from today? |
|---|---|---|---|
| Frontend | React 18, Vite, Tailwind, hosted on Vercel | Already built | No |
| Backend | Node.js (LTS), Express 4, Mongoose | Already built | Pin the Node version in `package.json` |
| Database | **MongoDB Atlas** | Matches the code. Managed backups, upgrades and monitoring | Confirm cluster tier (§4.3) |
| File storage | **Cloudflare R2** | S3-compatible; **no charge for downloads** (egress); 10 GB free | New |
| Email | **Resend** (or any SMTP via `nodemailer`) | Simple, low cost | New |
| Errors | **Sentry** | See problems with the stack trace | New |
| Uptime | **UptimeRobot** | Alerts when the site is down | New |
| Tests / CI | **GitHub Actions** | Runs tests and builds on every change | New |

All choices are standard, widely used and replaceable. The S3-compatible storage and SMTP-based email mean no lock-in.

### 4.2 Frontend hosting: Vercel (licence point)

| Plan | Price | Included | Notes |
|---|---|---|---|
| Hobby | $0 ✔ | 100 GB transfer a month ✔ | Vercel states Hobby is for **"personal, non-commercial use"** ✔ |
| Pro | $20 a month per developer seat ✔ | 1 TB transfer a month ✔ | For businesses and organisations ✔ |

The portal is a trust's service, not a personal project. To stay within Vercel's terms, **Pro is the safe choice** (₹1,800 a month). A free alternative is to host the static frontend on Render, which advertises free static sites ✔, but that means changing the deployment setup.

### 4.3 Database: MongoDB Atlas

| Tier | Price | Storage | Backups | Fit |
|---|---|---|---|---|
| Free (M0) | $0 ✔ | 512 MB | **None** ✔ | Staging only |
| **Flex** | **$8 to $30 a month** (rises with traffic: $8 up to 100 operations/s, $15 at 100–200, $30 at 400–500) ✔ | 5 GB ✔ | Daily snapshots, last 8 kept; no custom schedule, no on-demand snapshots ✔ (docs) | **Launch** |
| M10 dedicated | $0.08 per hour ≈ **$58 a month** ✔ | 10–128 GB ✔ | Billed separately (≈ $5, our estimate) | When money moves through the portal, or growth |
| M20 dedicated | $0.20 per hour ≈ $146 a month ✔ | 20–256 GB ✔ | Billed separately | Larger scale |

Flex is enough for 1,000 users: assumptions A2 and A5 sit far below its limits. Whether Flex backups are free is ◐: Atlas docs confirm the backups exist but we did not find an official price line. Check on the Atlas pricing page before launch.

**Backup strategy.**

| Layer | What | How often | Kept |
|---|---|---|---|
| 1. Atlas snapshots | Whole database | Daily (automatic on Flex) | Last 8 |
| 2. Our own export | Full database export, encrypted, to a **separate** R2 bucket | Weekly | 12 weeks |
| 3. Document storage | Files in R2 | Versioning on; no deletion by the app account | 7 years (retention policy to be decided) |

Layer 2 exists because Flex keeps only 8 days. It costs effectively nothing and protects against late discovery of a mistake.

**Recovery plan.**

| Event | Action | Target |
|---|---|---|
| Bad data or accidental deletion | Restore latest snapshot to a new cluster, copy back the affected records | Same day |
| Database outage | Wait for Atlas, or restore snapshot to another cluster and change the connection setting | Under 4 hours (≈ target) |
| Backend outage | Render redeploys or rolls back to the previous version | Under 30 minutes (≈ target) |
| Lost files | Restore from versioned storage | Same day |
| Lost accounts (Atlas, Render) | Weekly export and the Git repository allow a rebuild elsewhere | 1–2 days |

Targets: **maximum data loss 24 hours** (daily snapshot) and **recovery time under 4 hours**. Upgrading to M10 adds point-in-time recovery (restoring to any minute) for an extra cost, which is why M10 is the first upgrade.

### 4.4 Backend hosting: Render

| Item | Detail |
|---|---|
| Free plan | **Not suitable for production.** Spins down after 15 minutes without traffic and takes about a minute to wake ✔ |
| Workspace Hobby | $0 ✔. 5 GB bandwidth a month; extra $0.15 per GB ✔ |
| Workspace Pro | $25 a month ✔. Needed for autoscaling and full-stack preview environments ✔ |

Web service instance prices ✔: **Starter $7** (0.5 CPU, 512 MB), **Standard $25** (1 CPU, 2 GB), Pro $85 (2 CPU, 4 GB).

The API at this size needs the **Starter** instance. It stays running all the time. Document traffic bypasses the API (§3.3), so the 5 GB bandwidth is plenty. Standard is the first upgrade.

### 4.5 File storage: Cloudflare R2

| Item | Price |
|---|---|
| Storage | $0.015 per GB a month ✔ |
| Free every month | 10 GB, 1 million writes, 10 million reads ✔ |
| Downloads (egress) | **$0** ✔ |

Years 1–2 fit inside the free allowance. Year 7 at about 35 GB costs under $1 a month.

### 4.6 Other services

| Service | Plan | Price | Notes |
|---|---|---|---|
| Email, Resend | Free: 3,000 a month, **100 a day** ✔ | $0 | Enough for launch. Pro $20 for 50,000 a month, no daily cap ✔ |
| Errors, Sentry | Developer: 5,000 errors a month ✔ | $0 | Team $29 monthly, $26 if billed yearly ✔ |
| Uptime, UptimeRobot | Free: 50 monitors, 5-minute checks ✔ | $0 | Paid from $9 a month, billed yearly ✔ |
| Domain name | `.in` or `.org` | ≈ ₹1,000 a year ≈ | Estimate |
| Scheduled job | Render cron job | ≈ $1–7 a month ≈ | Not verified. Could instead run inside the API at no cost |
| CI/CD | GitHub Actions | $0 for a small private repo ≈ | Free minutes are included; confirm current limit |

---

## 5. Scalability

### 5.1 Why the design scales without a rewrite

| Property | How it helps |
|---|---|
| Stateless API | Session token holds no server state, so extra copies can run side by side |
| Static frontend on a CDN | Traffic growth costs nothing extra in effort |
| Files bypass the API | Heavy traffic never reaches the application server |
| Managed database | Tier changes are a setting, not a migration |
| Policy values in settings | Rules change without redeploying code |
| Notifications behind one module | Channels and queues can change without touching the rest |

### 5.2 Growth path

| Stage | Users | What to change | Extra monthly cost (≈) |
|---|---|---|---|
| **Launch** | 1,000 | Render Starter, Atlas Flex | Baseline |
| **Step 1** | 3,000–5,000 | Render Standard; indexes reviewed | + ₹1,600 |
| **Step 2** | 5,000–10,000 | Atlas M10 with point-in-time recovery; Render Standard; staging environment | + ₹6,000 to ₹8,000 |
| **Step 3** | 10,000–50,000 | Second API instance (needs Render Pro workspace for autoscaling); rate-limit counters moved to a shared store; message queue; Atlas M20; read-only secondary | + ₹15,000 to ₹30,000 |
| **Beyond** | 50,000+ | Dedicated review (sharding, separate services only if needed) | Quote when needed |

### 5.3 Upgrade triggers

Act when **any** of these happens:

| Signal | Action |
|---|---|
| API response time above 1 second, regularly | Move to a larger Render instance |
| Atlas Flex reaches 400+ operations a second, or 4 GB data | Move to M10 |
| Real money flows through the portal | Move to M10 for point-in-time recovery |
| More than 100 emails a day | Resend Pro |
| Errors above 5,000 a month | Sentry Team |
| Database or API unavailable twice in a month | Review the robust option (§10) |

---

## 6. Security and reliability

| Area | Measure | Status |
|---|---|---|
| **Sign-in** | Google OAuth; Google token checked against our client ID; no passwords stored | Built |
| **Sessions** | Signed tokens, 7 days (30 with "remember me"). Server refuses to start without a strong secret | Built |
| **Access control** | Every route requires sign-in. Permissions checked on the server for family, staff and administrator. Staff cannot act on their own family | Built (13 tests) |
| **Roles** | Only an administrator can give staff roles; never derived from profile fields | Partly built; admin screen later |
| **HTTPS** | Automatic certificates on Vercel and Render ✔ (standard behaviour; confirm in dashboard) | Platform |
| **Secrets** | Held in Vercel and Render environment settings; never in the repository (`.gitignore` already blocks `.env`). Rotated if a person with access leaves | Process |
| **Cross-site access** | API accepts browser calls only from the listed frontend addresses | Built |
| **Abuse control** | Rate limits on sign-in; request size limit; input checks | Built / partly |
| **Documents** | Private bucket; short-lived links; every staff view logged | To build |
| **Data protection** | Sensitive details shown only to the stage that needs them. Encryption at rest and in transit is standard on Atlas and R2 (to confirm in their documents) | Partly |
| **Audit history** | Who changed what, when and why, for every status, role, amount and household change. Append-only | To build |
| **Logging** | Application logs on Render; errors in Sentry. **No personal data or tokens in logs** | Process |
| **Monitoring** | Uptime checks every 5 minutes with an email or phone alert; error alerts | To set up |
| **Backups and recovery** | §4.3 | To set up |
| **Dependencies** | Monthly update check. Enable GitHub Dependabot alerts | Process |
| **Privacy law** | India's Digital Personal Data Protection Act, 2023 applies to personal data of residents. Needs a short privacy notice, a consent statement, a retention rule and a way to correct or delete data. Get legal advice | To decide |

---

## 7. Environments, deployment and maintenance

### 7.1 Environments

| Environment | Frontend | API | Database | Cost |
|---|---|---|---|---|
| **Local** | Vite dev server | `npm run dev` | Local MongoDB or Atlas Free | $0 |
| **Staging** | Vercel preview | Render free instance (wakes slowly; acceptable for staging) | Atlas Free (M0) | $0 |
| **Production** | Vercel (`production` branch) | Render Starter (always on) | Atlas Flex | See §10 |

Staging uses **fake data only**. Real families' data never goes to staging.

### 7.2 Release workflow

```
Developer branch ──pull request──▶ CI runs (tests, lint, build)
                                       │ pass
                                       ▼
                               merge to `staging` ──▶ auto-deploy to staging ──▶ owner checks
                                       │ approved
                                       ▼
                               merge to `production` ──▶ auto-deploy
                                       │
                                       ▼
                               health check + error watch for 30 minutes
                               (rollback = redeploy previous version, a one-click action)
```

| CI check | Tool |
|---|---|
| Backend tests (`npm test`) | GitHub Actions |
| Frontend lint and build | GitHub Actions |
| Dependency alerts | GitHub Dependabot |

Deploys happen from the Git branch on both Vercel and Render, so there is nothing to install on a server. The existing root `vercel.json` still points at the backend and should be cleaned up so the two hosts do not conflict (to review).

### 7.3 Ongoing maintenance

| Task | How often | Effort (≈) |
|---|---|---|
| Check uptime and error alerts | Weekly | 15 minutes |
| Restore test from a backup | Quarterly | 1 hour |
| Update dependencies and Node version | Monthly | 1–2 hours |
| Review who holds staff roles | Quarterly | 30 minutes |
| Review costs and usage | Monthly | 15 minutes |
| Rotate secrets | Yearly, or when someone leaves | 1 hour |
| Yearly policy and budget update by the administrator | Yearly | Inside the portal |

Plan on **about 4–6 hours a month** of developer time once running, plus fixes and new features.

---

## 8. Future integrations (not built now)

The design leaves a place for each so none needs rework.

| Integration | Where it plugs in | Preparation now | Open items |
|---|---|---|---|
| **DigiLocker** | Document upload: a document can come from "upload" or "DigiLocker" | Documents store a *source* field; checklist is by document type | Registration with the government API programme and approval time. Cost and terms not yet verified |
| **WhatsApp** | Notification service: new "WhatsApp" channel | Notification module with channels; messages kept short and free of sensitive details; applicant mobile number field | Needs a WhatsApp Business provider, approved message templates and per-message charges. Cost not yet verified |
| **Mobile OTP sign-in** | Authentication: second sign-in method that links to the same account | Account can hold a verified mobile number | Needs an SMS provider and India's DLT sender registration. Per-SMS charge ≈ a few paise to under a rupee. Estimate, not verified |

Budget placeholder for all three: **₹1,000–₹5,000 a month**, depending on volume. Estimate; confirm before the next phase.

---

## 9. Recommended infrastructure at a glance

| Component | Service | Plan | Notes |
|---|---|---|---|
| Frontend | Vercel | Pro | Licence-safe |
| API | Render | Hobby workspace + Starter instance, Singapore | Always on |
| Database | MongoDB Atlas | Flex, Singapore | Upgrade to M10 on triggers (§5.3) |
| Documents | Cloudflare R2 | Standard | Private; signed links |
| Database export | Cloudflare R2 (second bucket) | Standard | Weekly |
| Email | Resend | Free | Upgrade at 100/day |
| Errors | Sentry | Developer (free) | |
| Uptime | UptimeRobot | Free | |
| CI/CD | GitHub Actions | Free | |
| Staging | Vercel preview + Render free + Atlas Free | $0 | Fake data only |
| Domain | `.in` / `.org` | Annual | |

---

## 10. Cost summary

Exchange rate ₹90 per US$ (A7). Excludes GST (A8). Confidence markers as in §1.

### 10.1 Option A: cost-efficient (cheapest)

| Item | Plan | US$ / month | ₹ / month |
|---|---|---|---|
| Frontend | Vercel Hobby ✔ (licence caveat, §4.2) | 0 | 0 |
| API | Render Starter ✔ | 7 | 630 |
| Database | Atlas Flex ✔ (base; up to $30 on heavy traffic) | 8 | 720 |
| Documents and exports | R2 within free allowance ✔ | 0 | 0 |
| Email | Resend Free ✔ | 0 | 0 |
| Errors | Sentry Developer ✔ | 0 | 0 |
| Uptime | UptimeRobot Free ✔ | 0 | 0 |
| Domain | ≈ ₹1,000 a year | | 85 |
| **Total** | | **15** | **≈ 1,435** |

Per year: **≈ ₹17,200**. Worst case if the database is busy all month (Flex at $30): **≈ ₹3,400 a month**.

### 10.2 Option A+: recommended

Same as Option A, with Vercel Pro (+$20) to stay within Vercel's terms.

| Item | US$ / month | ₹ / month |
|---|---|---|
| Option A | 15 | 1,350 |
| Vercel Pro ✔ | 20 | 1,800 |
| Domain | | 85 |
| **Total** | **35** | **≈ 3,235** |

Per year: **≈ ₹38,800**. Worst case with a busy database: **≈ ₹5,200 a month**.

### 10.3 Option B: robust

| Item | Plan | US$ / month | ₹ / month |
|---|---|---|---|
| Frontend | Vercel Pro ✔ | 20 | 1,800 |
| Render workspace | Pro ✔ | 25 | 2,250 |
| API | Render Standard ✔ | 25 | 2,250 |
| Staging API | Render Starter ✔ | 7 | 630 |
| Database | Atlas M10 ✔ | 58 | 5,220 |
| Database backup | Billed separately ≈ | 5 | 450 |
| Documents | R2 ✔ | 0.5 | 45 |
| Email | Resend Pro ✔ | 20 | 1,800 |
| Errors | Sentry Team (monthly billing) ✔ | 29 | 2,610 |
| Uptime | UptimeRobot paid (yearly billing) ✔ | 9 | 810 |
| Domain | | | 85 |
| **Total** | | **≈ 199** | **≈ 17,950** |

Per year: **≈ ₹2.15 lakh**.

### 10.4 Comparison

| | Option A | **Option A+ (recommended)** | Option B |
|---|---|---|---|
| Per month | ≈ ₹1,450 | **≈ ₹3,250** | ≈ ₹18,000 |
| Per year | ≈ ₹17,200 | **≈ ₹38,800** | ≈ ₹2.15 lakh |
| Always-on API | Yes | Yes | Yes, with headroom |
| Database backup | Daily, last 8 | Daily, last 8 + weekly export | Point-in-time recovery |
| Staging environment | Free, slow | Free, slow | Always-on |
| Licence-safe frontend | Uncertain | Yes | Yes |
| Handles 1,000 users | Yes | Yes | Far beyond |
| Handles 10,000 users | After upgrades | After upgrades | Nearly |

### 10.5 Why Option A+ is recommended

1. **It meets the real need.** 1,000 users and about 300 applications a year is a small, steady load.
2. **It is safe where it matters.** The API is always on, backups exist at two levels, and the frontend follows Vercel's terms.
3. **It costs about one-fifth of Option B.** The extra spend in B buys capacity and recovery speed this size does not use.
4. **The upgrade path is cheap and clear.** The first upgrade (Atlas M10 for point-in-time recovery, Render Standard) is a plan change costing roughly ₹6,000–₹8,000 more a month, triggered by §5.3. No redesign.
5. **It avoids lock-in.** Standard MongoDB, S3-compatible storage and SMTP email can each be moved.

**Budget to approve:** ₹3,250 a month baseline, with a ceiling of **₹5,500 a month** before review. Add ₹1,000–₹5,000 a month once WhatsApp, DigiLocker or SMS go live (§8).

---

## 11. Risks and decisions needed

| # | Item | Risk | Suggested decision |
|---|---|---|---|
| D1 | Vercel Hobby is "personal, non-commercial" | Account could be restricted | Use Pro (included in A+), or move the frontend to Render static hosting |
| D2 | Flex backups: last 8 days only, no point-in-time recovery | A late-discovered error cannot be rolled back far | Weekly export (included). Move to M10 before real money flows through the portal |
| D3 | Data residency | Render has no India region as far as we know ◐; nearest is Singapore. Atlas can run in Mumbai or Singapore. Mumbai database with a Singapore API adds delay on every query | Place API and database in the same region (Singapore). Get advice on the DPDP Act; if India-only storage is needed, host the API elsewhere |
| D4 | Retention period for documents and records | Storage and legal exposure grow with time | Mandal to decide (P6 in the spec). Cost impact is small |
| D5 | GST on overseas services | 18% extra if charged | Confirm with the accountant |
| D6 | Who owns the accounts | If one person leaves, the Mandal loses access | Create all accounts (Vercel, Render, Atlas, R2, domain) under a Mandal email address with two named administrators |
| D7 | Load estimate | Real traffic may differ | Run a short load test before launch |
| D8 | Pricing changes | Vendors change prices and plan names (Render has changed plans before) | Re-check prices before signing up and every year |

---

## 12. Sources

Pricing read from official pages on 2026-10-28:
- Vercel: https://vercel.com/pricing
- Render: https://render.com/pricing (and `/pricing.md`), https://render.com/docs/compute-plans, https://render.com/docs/free
- MongoDB Atlas: https://www.mongodb.com/pricing, https://www.mongodb.com/docs/atlas/backup/cloud-backup/flex-cluster-backup/
- Cloudflare R2: https://developers.cloudflare.com/r2/pricing/
- Resend: https://resend.com/pricing
- Sentry: https://sentry.io/pricing/
- UptimeRobot: https://uptimerobot.com/pricing/

Items marked ◐ or ≈ are not confirmed by an official page and must be re-checked before budgeting.
