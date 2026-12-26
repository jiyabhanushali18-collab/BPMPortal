# Bharapar SETU

Online office for Shree Bharapar Pragati Mandal: families register their household and apply for education scholarships and loans; the trust reviews, decides and pays.

## Read first
1. `MASTER_SPEC.md` is the source of truth for **what** to build. Read it before any feature work.
2. `docs/IMPLEMENTATION_PLAN.md` says what to do next and when a phase is done.
3. `docs/DATA_MODEL.md` describes the target data structure.
4. `docs/COMPLIANCE.md` tracks the data protection and legal checklist (DPDP Act and Rules, Aadhaar, CERT-In and others). Update it in the same change whenever privacy, security or what the portal collects changes.

Every requirement is tagged **CONFIRMED**, **PROPOSED**, **UNDECIDED** or **ON HOLD**.
- Never invent a business rule. If something is missing or marked UNDECIDED or ON HOLD, do not build logic for it. Ask, or make it a setting and list it as an open question.
- When the owner decides something, update `MASTER_SPEC.md` first, then build.

## Commands
- Backend: `cd backend && npm install && npm run dev` (port 3000; `npm start` for production)
- Frontend: `cd frontend && npm install && npm run dev` (Vite; proxies `/api` to localhost:3000)
- Backend tests: `cd backend && npm test` (no database needed)
- Demo data and test sign-in: `cd backend && npm run seed:demo`, with `DEV_LOGIN=true` in `backend/.env` (development only)
- Frontend checks: `npm run lint`, `npm run build`
- Config: copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`. Never commit `.env` files or secrets.

## Stack
- Frontend: React 18, Vite 6, Tailwind CSS 3, on Vercel.
- Backend: Node.js, Express, MongoDB (Mongoose), on Render.
- Sign-in: Google OAuth, then a JWT session.
- The old MS SQL scripts have been removed. The database is MongoDB only. Setup instructions are in `README.md`.

## Non-negotiable rules
**Security**
- Identity always comes from the verified session token. **Never trust an ID, role or family ID sent by the browser.**
- Every route requires sign-in and an explicit permission check on the server. Hiding a button is not enough.
- A user may only read or change their own household's data. Staff see only what their stage needs.
- Roles are granted only by an Administrator. Never derive a role from a profile field a user can edit.
- No default secrets, no open admin or purge endpoints, no open CORS, no logging of personal data or tokens.
- The test sign-in (`DEV_LOGIN`) is for development only: it must stay refused when `NODE_ENV=production`, and limited to demo accounts. Never weaken those checks.
- Escape or validate all user input used in database queries (no raw regex from user input).

**Product**
- Keep it simple. Build on the existing code and data structure. Don't redesign or add layers a step doesn't need.
- Record who changed an application's status, when, and why.
- A submitted application is locked. Only staff returning it for corrections unlocks it.
- A staff member never acts on an application from their own household.
- Blood group and other optional fields are never pre-filled with a guess.

**UI**
- Plain English, everyday words. Gujarati is not the primary language.
- All colours are defined **only** in `frontend/src/index.css`. Components use the Tailwind token classes (`brand`, `accent`, `slate`, `success`, `warning`, `danger`, `info`, `royal`, `ink`). Never hard-code a colour, and never edit `tailwind.config.js` or `vite.config.js` to change colours.
- Must work in light and dark mode (`data-theme` on `<html>`) and at 360 px wide with no horizontal scroll.
- Accessible: keyboard use, visible focus, labelled fields, never colour alone for status.
- Keep screens uncluttered; show what the user needs for their next action.
- Amounts in Indian format (₹1,25,000); dates like "14 Aug 2024". Rejections read "Not approved" and always show the reason.

## Working style
- Do the basics first. Don't over-engineer. Leave messy areas alone unless the current step needs them.
- One step of `docs/IMPLEMENTATION_PLAN.md` at a time. Keep changes small and reviewable. Don't refactor unrelated code.
- Plan first for anything non-trivial; wait for approval before large changes.
- Don't commit or push unless asked.
- Match the surrounding code's style and comment density.
- Done means: matches the spec, permissions enforced and tested (including "another family cannot see this"), works in light and dark mode and on a phone, no new hard-coded colours or secrets.
- Explain results to the owner in plain, non-technical language.

## On hold, do not build
The full Mandal membership verification register (R15 "Verified" mark / "member since" flow; Rule 1 itself is enforced from the parent membership years answer since 17 Dec 2026), loan offer accept/decline (R26), the approval-authority policy beyond a configurable threshold (§8), and email verification codes (paused by the `EMAIL_CODES` server setting since 26 Dec 2026). See `MASTER_SPEC.md` §0.1. Remind the owner about loan offers and the membership register when finishing a phase.
