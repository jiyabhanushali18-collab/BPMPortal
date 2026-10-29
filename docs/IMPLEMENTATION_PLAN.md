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
- ☑ The guided application form (3 steps, pre-filled, live estimate), using the eligibility rules in the backend. ☑ Document upload, as step 3 of the apply flow and on each application's page (same checklist; local folder storage for now, R2 later). Server-side drafts still to do.
- Submitted applications are locked; staff can return one for corrections.
- Applications show the right stages and status names (frontend and backend currently disagree).
- Invite by email, when you're ready for it.

Done when: a family can register, apply, and track an application end to end.

## Step 3 — Basic staff side
Using the existing application and workflow data.
- Staff roles that only an Administrator can give.
- A list of applications for each stage, with review, return for corrections, approve or reject (with reason).
- Treasurer records the payment.
- Staff can't act on their own family's application.

Done when: an application goes from submitted to paid.

## Later, only when needed
Audit history screens, policy settings screen, notifications and emails, letters, dashboards, document upload, DigiLocker, WhatsApp, mobile OTP.

## On hold
Mandal membership, loan offers.
