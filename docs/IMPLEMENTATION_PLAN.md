# Implementation Plan (simple version)

Rules for this plan: build on what already exists, keep the current structure, change only what a step needs, and leave messy areas alone unless a step forces a fix. Requirements are in `MASTER_SPEC.md`. One step at a time; stop for review after each.

## Step 1 — Basic safety ☑ (done; run `cd backend && npm test`)
Only what is needed to stop real harm. No new tables, no redesign.
- Require sign-in on every route (except health check and sign-in itself).
- Take the user's identity from the login token, not from what the browser sends.
- Family and application routes: a user can only see and change their own household's data.
- Remove the open purge endpoint and the "make myself Approver" endpoint. Close the open member search.
- Require a real session secret; always check the Google audience; limit CORS to the real frontend.
- A few simple tests: signed-out is refused, and family A can't touch family B.

Done when: the tests pass and the current screens (sign-in, Family Hub, Applications) still work.

## Step 2 — Finish the family side
Using the existing family and application data.
- ☑ Anyone in a household can add, edit and remove members.
- ☑ Date of birth for adults; the "head" label shown by age.
- ☑ Stage names match everywhere (Document check, Committee review, Financial approval, Disbursement).
- ☑ The guided application form (4 steps, pre-filled, live estimate), using the eligibility rules in the backend. ☑ Document upload, as step 3 of the apply flow (sent together with the application); local folder storage for now, R2 later. ☑ The half-filled form is saved on the server as the family goes (not in the browser), so it follows them to another device and nothing is left on a shared phone (23 Nov 2026). An unsent form is deleted 6 months after it was last changed (owner's decision, P6).
- ☑ Submitted applications are locked (including their documents); staff can return one with a reason, and the family fixes the answers and the documents and sends it in again.
- ☑ Applications show the right stages and status names: the four stages of spec §6.3 everywhere, and "Committee review" or "Awaiting final approval" instead of "In review" (23 Nov 2026).
- Invite by email, when you're ready for it.

Done when: a family can register, apply, and track an application end to end.

## Step 3 — Basic staff side
Using the existing application and workflow data.
- ☑ Staff roles that only an Administrator can give (Admin tab; the first Administrator is made with `scripts/make-admin.js`). Role and setting changes are logged.
- ☑ Named staff roles (21 Dec 2026): Education Committee Member and Account Committee Member act as Committee member; Education Trustee and Account Trustee act as Trustee / Treasurer. They are assignable in Admin → People and Admin → Users and are included in queues, reports, notices and document access.
- ☑ A work queue for each role, showing only what that role needs (never the family's income), oldest first.
- ☑ A review page: check each document (accept, or "needs another look" with a note), then pass on, send back with a reason, or not approve with a reason. Each role acts only at its own stage.
- ☑ Approval limit as an Administrator setting, with no default: with none set, every amount goes to the Trustee / Treasurer.
- ☑ Staff can't act on their own family's application; it does not appear for them.
- ☑ History of who did what, shown on the review page.
- ☑ Trustee / Treasurer records each payment (amount, date, method, reference, paid to; in parts if needed). The application is "Paid" when the whole approved amount is paid. Loans wait for the loan offer step (on hold). "Paid to" is free text until the Mandal decides who may be paid (spec R51).
- ☑ Yearly budget (spec R32–R34): the Administrator sets it; the Overview shows set, committed, paid and left; a final approval over what is left is warned about, not blocked (23 Nov 2026).
- ☑ Household "Recent changes" on the Family Hub (spec R16, 23 Nov 2026).
- ☑ Overdue flags: days for each stage as an Administrator setting with no defaults; "Overdue" in the queue and a count on the Overview (spec R30, 23 Nov 2026).
- ☑ A Settings page from the profile menu, one section at a time (Profile, Appearance, Account, Notifications, Privacy): who you are (from Google, with a link to the Family Hub for family details), light, dark or same as the device, signing in and "Sign out on every device", notifications, and the privacy links and contact (23 Nov 2026).
- ☑ Notifications in the portal (no email yet): a bell in the top bar with the applicant's updates when an application is sent back, not approved, approved, or paid in full (spec R29, R44, §12.1, 23 Nov 2026).
- ☑ No amount box for a scholarship: it asks for the costs still to be covered and the committee decides; a loan still asks how much to borrow (owner's decision, spec §5.3, 23 Nov 2026). The Rule 15 message to families is in plain words.
- ☑ After a family corrects a returned application, staff see what it changed, only in what their role may see (spec R8, 23 Nov 2026).
- ☑ The Verifier is told when the same student has another application going for the same support and year (spec R17, 23 Nov 2026).
- ☑ Overview page for the Trustee / Treasurer and the Administrator: verified households, people (a minimum, counted from accepted households), applications by status, money approved and paid, and the payments made.

Done when: an application goes from submitted to paid.

## Step 4 — The original forms' fields ☑ (22 Nov 2026)
The fields of the first v4 package (commit `bab23fc`) brought back, at the owner's request. The owner will decide which stay (spec §4.2, §5.3).
- ☑ Family member form: surname list, longer relation, occupation, education and stream lists, email (required for adults), marital status, age, status, insurance details, student details, school suggestions, interests, city and state in every address, a temporary address. With the home address: nature of business, ration card colour, number of family members.
- ☑ Application form: board, stream or faculty, course length, result status, achievements, tuition fees, separate incomes and the parents' occupations, the reason (scholarship), dependents and siblings (loan), the student's mobile, membership years (recorded only).
- ☑ Documents: bank account details, a hostel receipt when the hostel allowance applies, and a note that a masked Aadhaar card is fine.
- ☑ The committee sees the new answers on the review page; the family sees the new details on the person's page and its own application page.
- ☑ No Aadhaar number anywhere: only the uploaded card (spec P9).

Done when: the owner has said which fields stay (still to do).

## Step 5 — Privacy and security (DPDP Act and Rules; spec §13.4, §13.5)
From the legal checklist the owner shared. A lawyer still has to confirm what applies to the Mandal.
- ☑ Families download all their data and see who it is shared with.
- ☑ Requests to correct, delete (withdraw consent) or complain, answered by an Administrator, never for their own family. Deleting is refused while an application is going or after a loan is paid out; paid records are kept (lawyer to confirm, Q-P1).
- ☑ A privacy contact the Administrator sets, shown to families.
- ☑ Staff opening an application, a document or the new-families list is recorded; the Administrator reads the activity log.
- ☑ Sign out everywhere (yourself, or an Administrator for anyone).
- ☑ An Administrator setting for which staff roles may open documents (the real rule, §7.1.1, is still undecided).
- ☑ Full Content-Security-Policy on the website, allowing only the live API. Needs a check after deploy.
- ☑ Signed out after 30 minutes without use, in the browser and on the server; no "Remember me".
- ☑ Parent or guardian consent for each child under 18, recorded once; registering and applying wait for it; the person marked Self must be an adult.
- ☑ A privacy notice page, consent at registration (with the notice version), and a consent line on each application (23 Nov 2026). Still open: the wording checked by the trustees and lawyer, and whether families registered earlier must agree (Q-P3).
- ☐ Only what is needed: the owner reviews the new fields; a "check your details" step before sending (built 24 Nov 2026: the yearly check-up, R14); deleting old refused and withdrawn applications after a set time.
- ☐ A written breach plan, and a way to email the families affected.
- ☐ Emails when a privacy request arrives (to Administrators) and when it is answered (to the family).
- ☐ Backups and a restore test on the hosting service (not code).

Done when: the unticked items are built, and the trustees have the supplier agreements, a named privacy contact and the lawyer's answers.

## Before going live (pending)
Found in the production review of 23 Nov 2026. Each waits for the owner's decision or the final architecture; none is being built now.
- ☐ **Document storage.** Uploads are refused on the live server until real file storage is set up (for example Cloudflare R2), because Render wipes its disk on every restart. Families cannot send documents online until then. *Later.*
- ☐ **Database backups** and one test restore (MongoDB Atlas setting, not code). *After the architecture is confirmed.*
- ☐ **Render plan.** The free plan sleeps after 15 minutes: the first visit then waits about a minute, and the hourly job that hands quiet applications back stops while it sleeps. To be handled with a cron job or a paid plan. *Later.*
- ☐ **Email service.** Without the `SMTP_` settings on Render, staff emails (handed an application, mentions, reminders) are not sent. Which service to use is undecided. *Undecided.*
- ☐ **Refuse to start without `MONGODB_URI`** in production, instead of quietly trying a local database. *Undecided, with the architecture.*
- ☐ **Health check that checks the database**, so monitoring notices an outage. *Undecided, with the architecture.*
- ☐ **Automatic tests on GitHub** (GitHub Actions) on every push and pull request. *Later.*
- ☑ **Plain message when the server cannot be reached:** "We can't reach the portal right now. Please check your internet and try again." (23 Nov 2026)
- ☐ **A staging copy of the site** with its own database, where every change is tried before `production` (Vercel and Render previews, a second Atlas database). *Undecided.*
- ☐ **Protect the `production` branch on GitHub:** changes only through pull requests, no force-push or deletion, tests must pass. A GitHub setting. *Undecided.*
- ☐ **Error alerts** (for example Sentry, free plan) for crashes on the server and in the browser, sending no personal data. Would be added to the privacy notice's list of services. *Undecided.*
- ☐ **Uptime monitoring** (for example UptimeRobot, free): an alert when the portal is down. *Undecided.*
- ☑ The leftover root `vercel.json` (which pointed Vercel at the backend) was removed (23 Nov 2026).

## Later, only when needed
Policy settings screen, notifications and emails, letters, dashboards, DigiLocker, WhatsApp, mobile OTP.

## On hold
Mandal membership, loan offers.
