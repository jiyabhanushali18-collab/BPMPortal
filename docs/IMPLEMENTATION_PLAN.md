# Implementation Plan (simple version)

Rules for this plan: build on what already exists, keep the current structure, change only what a step needs, and leave messy areas alone unless a step forces a fix. Requirements are in `MASTER_SPEC.md`. One step at a time; stop for review after each.

## Step 1 — Basic safety ☑ (done, 13 tests pass; run `cd backend && npm test`)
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
- ☑ The guided application form (3 steps, pre-filled, live estimate), using the eligibility rules in the backend. ☑ Document upload, as step 3 of the apply flow (sent together with the application); local folder storage for now, R2 later. Server-side drafts still to do.
- ☑ Submitted applications are locked (including their documents); staff can return one with a reason, and the family fixes the documents and sends it in again. Editing the other answers while returned is still to do.
- Applications show the right stages and status names (frontend and backend currently disagree).
- Invite by email, when you're ready for it.

Done when: a family can register, apply, and track an application end to end.

## Step 3 — Basic staff side
Using the existing application and workflow data.
- ☑ Staff roles that only an Administrator can give (Admin tab; the first Administrator is made with `scripts/make-admin.js`). Role and setting changes are logged.
- ☑ A work queue for each role, showing only what that role needs (never the family's income), oldest first.
- ☑ A review page: check each document (accept, or "needs another look" with a note), then pass on, send back with a reason, or not approve with a reason. Each role acts only at its own stage.
- ☑ Approval limit as an Administrator setting, with no default: with none set, every amount goes to the Trustee / Treasurer.
- ☑ Staff can't act on their own family's application; it does not appear for them.
- ☑ History of who did what, shown on the review page.
- ☑ Trustee / Treasurer records each payment (amount, date, method, reference, paid to; in parts if needed). The application is "Paid" when the whole approved amount is paid. Loans wait for the loan offer step (on hold). "Paid to" is free text until the Mandal decides who may be paid (spec R51).
- ☑ Overview page for the Trustee / Treasurer and the Administrator: verified households, people (a minimum, counted from accepted households), applications by status, money approved and paid, and the payments made.

Done when: an application goes from submitted to paid.

## Later, only when needed
Audit history screens, policy settings screen, notifications and emails, letters, dashboards, document upload, DigiLocker, WhatsApp, mobile OTP.

## On hold
Mandal membership, loan offers.
