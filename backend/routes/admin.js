// routes/admin.js — Administrator only (checked where this router is mounted)
// Staff roles can be given only here, and every change is written to the audit log.
const express = require('express');
const router  = express.Router();
const devmode = require('../devmode');
const demoseed = require('../demoseed');
const { Member, Notice, Application, ApplicationDraft, MemberDraft, ApplicationDocument, FamilyMember, Household, NumberRefusal, EmailOwner, WorkflowStep, StaffNote, PrivacyRequest, AuditLog, Payment } = require('../models');
const storage = require('../storage');
const { COMMITTEE_TERM_START, TERM_START_DEFAULT, termsFrom } = require('../committee');
const { getSetting, setSetting, APPLICATIONS_OPEN, applicationsOpen, STAGE_DAYS, BUDGET, APPROVAL_THRESHOLD, HOLD_QUIET_DAYS, HOLD_MAX, HOLD_DEFAULTS, PRIVACY_CONTACT, DOCUMENT_ROLES, DOCUMENT_ROLES_DEFAULT } = require('../settings');
const { FREE } = require('../holds');
const { KINDS, currentAcademicYear } = require('../budget');
const { serverError } = require('../serverError');
const { notifyFamily } = require('../notices');
const { statusOf } = require('../presence');

const { ALL_ROLES: ROLES, STAFF_ROLES: STAFF_ROLE_NAMES, HELPER_ROLE } = require('../roles');
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const describe = (m) => ({ MemberID: m.MemberID, Name: m.Name, Email: m.Email, Role: m.Role, Designation: m.Designation || '', FamilyID: m.FamilyID });

// Everyone who has signed in, 50 at a time. kind: 'staff' (anyone given a role: the staff roles and the Registration
// helper, spec §4.7, who is listed here without becoming staff) or 'family' (family members); q searches names and
// emails as plain text. The counts say how many there are of each, so the list can say what it leaves out.
const ROLE_HOLDERS = [...STAFF_ROLE_NAMES, HELPER_ROLE];
const STAFF_ONLY = { Role: { $in: ROLE_HOLDERS } };
const FAMILY_ONLY = { Role: { $nin: ROLE_HOLDERS } };
const PEOPLE_PAGE = 10;
router.get('/members', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const like = { $regex: escapeRegex(q), $options: 'i' };
    const search = q ? { $or: [{ Name: like }, { Email: like }, { FamilyID: like }] } : {};
    const kind = req.query.kind === 'staff' ? STAFF_ONLY : req.query.kind === 'family' ? FAMILY_ONLY : {};
    const filter = { ...search, ...kind };
    // 10 a page, so the list stays beside the person it opens; the search reaches everyone
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 100000);
    const [members, matching, staff, family] = await Promise.all([
      Member.find(filter).sort({ Role: 1, Name: 1 }).skip((page - 1) * PEOPLE_PAGE).limit(PEOPLE_PAGE),
      Member.countDocuments(filter),
      Member.countDocuments({ ...search, ...STAFF_ONLY }),
      Member.countDocuments({ ...search, ...FAMILY_ONLY }),
    ]);
    res.json({ success: true, members: members.map(describe), matching, counts: { staff, family }, page, pages: Math.max(1, Math.ceil(matching / PEOPLE_PAGE)) });
  } catch(e) { serverError(res, e); }
});

// ── Test accounts (development setup only: test sign-in on, never production) ──
// An Administrator rebuilds or removes the made-up accounts and families (DEMO-…). Real data is never touched.
router.get('/demo-seed', async (req, res) => {
  if (!devmode.enabled()) return res.status(404).json({ success: false, message: 'Not found' });
  try {
    res.json({ success: true, ...demoseed.status(), hasAccounts: await demoseed.hasDemoAccounts() });
  } catch(e) { serverError(res, e); }
});

router.post('/demo-seed', async (req, res) => {
  if (!devmode.enabled()) return res.status(404).json({ success: false, message: 'Not found' });
  try {
    const action = req.body.action;
    if (!['rebuild', 'remove'].includes(action)) return res.status(400).json({ success: false, message: 'Please choose Rebuild or Remove.' });
    const started = demoseed.start(action);
    if (started.error) return res.status(started.status).json({ success: false, message: started.error });
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: action === 'remove' ? 'test data removed' : 'test data rebuilt', Target: '' });
    res.status(202).json({ success: true, message: action === 'remove' ? 'Removing the test accounts…' : 'Rebuilding the test accounts. This can take a minute.' });
  } catch(e) { serverError(res, e); }
});

router.put('/members/:id/role', async (req, res) => {
  try {
    const memberId = parseInt(req.params.id);
    const { role } = req.body;
    if (Number.isNaN(memberId) || !ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: 'Please choose a role from the list.' });
    }
    // Nobody changes their own role, so the last Administrator cannot lock everyone out by mistake
    if (memberId === req.user.memberID) {
      return res.status(400).json({ success: false, message: 'You cannot change your own role.' });
    }
    const member = await Member.findOne({ MemberID: memberId });
    if (!member) return res.status(404).json({ success: false, message: 'Person not found' });
    // Nobody gets a staff role until a Verifier has accepted their family (owner, 10 Dec 2026), except the Administrator
    // role, which another Administrator can give at once (owner, 26 Dec 2026). Taking a role away is
    // always allowed. The very first staff are set up from the server (scripts/make-admin.js), never here.
    if (role !== 'Member' && role !== 'Admin') {
      const household = await Household.findOne({ FamilyID: member.FamilyID });
      if (!household || household.Status !== 'Accepted') {
        return res.status(400).json({ success: false, message: `${member.Name}’s family has not been accepted by a Verifier yet. A role can be given only once their family is accepted.` });
      }
    }

    const before = member.Role;
    member.Role = role;
    if (role !== HELPER_ROLE) member.ActingFamilyID = null; // no longer a helper: no family open
    await member.save();
    await AuditLog.create({
      ByMemberID: req.user.memberID,
      ByName: req.user.name,
      Action: 'role changed',
      Target: `${member.Name} (${member.MemberID})`,
      Detail: { from: before, to: role },
    });
    // What they were working on goes back to the shared list, since their new role may not act on it
    if (before !== role) await Application.updateMany({ HeldBy: member.MemberID }, { $set: FREE, $inc: { __v: 1 } });
    res.json({ success: true, member: describe(member) });
  } catch(e) { serverError(res, e); }
});

// What a staff member is called in the Mandal. Families see it on the profile of whoever decided on their application.
router.put('/members/:id/designation', async (req, res) => {
  try {
    const memberId = parseInt(req.params.id);
    const designation = typeof req.body.designation === 'string' ? req.body.designation.trim().slice(0, 100) : '';
    if (Number.isNaN(memberId)) return res.status(400).json({ success: false, message: 'Invalid person' });
    const member = await Member.findOne({ MemberID: memberId });
    if (!member) return res.status(404).json({ success: false, message: 'Person not found' });
    if (member.Role === 'Member') {
      return res.status(400).json({ success: false, message: 'Give them a role first. A designation is for people who work on applications.' });
    }

    const before = member.Designation || '';
    member.Designation = designation;
    await member.save();
    await AuditLog.create({
      ByMemberID: req.user.memberID,
      ByName: req.user.name,
      Action: 'designation changed',
      Target: `${member.Name} (${member.MemberID})`,
      Detail: { from: before, to: designation },
    });
    res.json({ success: true, member: describe(member) });
  } catch(e) { serverError(res, e); }
});

// The budget can be set for this academic year and the next one, so it can be ready before June
const budgetYears = () => {
  const now = currentAcademicYear();
  const start = Number(now.slice(0, 4)) + 1;
  return [now, `${start}-${String((start + 1) % 100).padStart(2, '0')}`];
};

const STAGES = ['1', '2', '3', '4'];

const currentSettings = async () => ({
  applicationsOpen: await applicationsOpen(),
  stageDays: (await getSetting(STAGE_DAYS, null)) || {},
  budget: { years: budgetYears(), amounts: (await getSetting(BUDGET, null)) || {} },
  approvalThreshold: await getSetting(APPROVAL_THRESHOLD, null),
  holdQuietDays: await getSetting(HOLD_QUIET_DAYS, HOLD_DEFAULTS[HOLD_QUIET_DAYS]),
  holdMax: await getSetting(HOLD_MAX, HOLD_DEFAULTS[HOLD_MAX]),
  privacyContact: await getSetting(PRIVACY_CONTACT, null),
  documentRoles: await getSetting(DOCUMENT_ROLES, DOCUMENT_ROLES_DEFAULT),
  committeeTermStart: await getSetting(COMMITTEE_TERM_START, TERM_START_DEFAULT),
  committeeTerms: termsFrom(Number(await getSetting(COMMITTEE_TERM_START, TERM_START_DEFAULT))),
});

router.get('/settings', async (req, res) => {
  try {
    res.json({ success: true, settings: await currentSettings() });
  } catch(e) { serverError(res, e); }
});

// Whole numbers within sensible limits for the two "who works on it" settings (spec R72)
const HOLD_LIMITS = { [HOLD_QUIET_DAYS]: [1, 30, 'quiet days'], [HOLD_MAX]: [1, 50, 'applications one person may hold'] };

// Only the settings sent are changed; each change is written to the audit log
router.put('/settings', async (req, res) => {
  try {
    const changes = [];
    // Open or close scholarship and loan applications (spec R18a)
    if ('applicationsOpen' in req.body) {
      if (typeof req.body.applicationsOpen !== 'boolean') return res.status(400).json({ success: false, message: 'Please choose open or closed.' });
      changes.push([APPLICATIONS_OPEN, req.body.applicationsOpen, false]);
    }
    if ('approvalThreshold' in req.body) {
      const raw = req.body.approvalThreshold;
      const value = raw === null || raw === '' ? null : Number(raw);
      if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 1e9)) {
        return res.status(400).json({ success: false, message: 'Please enter an amount of 0 or more, or leave it empty.' });
      }
      changes.push([APPROVAL_THRESHOLD, value, null]);
    }
    for (const [key, [min, max, words]] of Object.entries(HOLD_LIMITS)) {
      if (!(key in req.body)) continue;
      const value = Number(req.body[key]);
      if (!Number.isInteger(value) || value < min || value > max) {
        return res.status(400).json({ success: false, message: `Please enter ${min} to ${max} for the ${words}.` });
      }
      changes.push([key, value, HOLD_DEFAULTS[key]]);
    }
    // Who answers privacy questions (spec P13): a name and a phone or email, or nothing
    if ('privacyContact' in req.body) {
      const raw = req.body.privacyContact;
      const name = raw && typeof raw.name === 'string' ? raw.name.trim().slice(0, 100) : '';
      const contact = raw && typeof raw.contact === 'string' ? raw.contact.trim().slice(0, 150) : '';
      if ((name && !contact) || (!name && contact)) {
        return res.status(400).json({ success: false, message: 'Please give both the name and the phone or email, or leave both empty.' });
      }
      changes.push([PRIVACY_CONTACT, name ? { name, contact } : null, null]);
    }
    // Days each stage may take before an application is flagged overdue (spec R30): 1 to 365, or empty for "not set"
    if ('stageDays' in req.body) {
      const raw = req.body.stageDays;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return res.status(400).json({ success: false, message: 'Please enter the days for each stage.' });
      const days = {};
      for (const stage of STAGES) {
        const v = raw[stage];
        if (v === undefined || v === null || v === '') continue;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 365) {
          return res.status(400).json({ success: false, message: 'Please enter 1 to 365 days, or leave it empty.' });
        }
        days[stage] = n;
      }
      changes.push([STAGE_DAYS, days, {}]);
    }
    // The yearly budget (spec R32): one year at a time, an amount for each kind, or empty for "not set"
    if ('budget' in req.body) {
      const { year } = req.body.budget || {};
      if (!budgetYears().includes(year)) {
        return res.status(400).json({ success: false, message: 'Please choose this academic year or the next one.' });
      }
      const amounts = {};
      for (const kind of KINDS) {
        const raw = req.body.budget[kind];
        const value = raw === null || raw === '' || raw === undefined ? null : Number(raw);
        if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 1e10)) {
          return res.status(400).json({ success: false, message: 'Please enter an amount of 0 or more, or leave it empty.' });
        }
        if (value !== null) amounts[kind] = Math.round(value);
      }
      const all = { ...((await getSetting(BUDGET, null)) || {}) };
      if (Object.keys(amounts).length > 0) all[year] = amounts; else delete all[year];
      changes.push([BUDGET, all, null]);
    }
    // Which staff roles may open documents (spec P18)
    if ('documentRoles' in req.body) {
      const roles = Array.isArray(req.body.documentRoles) ? [...new Set(req.body.documentRoles)] : null;
      if (!roles || roles.some((r) => !DOCUMENT_ROLES_DEFAULT.includes(r))) {
        return res.status(400).json({ success: false, message: 'Please choose staff roles from the list.' });
      }
      changes.push([DOCUMENT_ROLES, DOCUMENT_ROLES_DEFAULT.filter((r) => roles.includes(r)), DOCUMENT_ROLES_DEFAULT]);
    }
    // The year the current 3-year committee term started (owner, 7 Dec 2026)
    if ('committeeTermStart' in req.body) {
      const value = Number(req.body.committeeTermStart);
      const thisYear = new Date().getFullYear();
      if (!Number.isInteger(value) || value < 2000 || value > thisYear + 1) {
        return res.status(400).json({ success: false, message: `Please enter the year the term started, from 2000 to ${thisYear + 1}.` });
      }
      changes.push([COMMITTEE_TERM_START, value, TERM_START_DEFAULT]);
    }
    for (const [key, value, fallback] of changes) {
      const before = await getSetting(key, fallback);
      await setSetting(key, value);
      await AuditLog.create({
        ByMemberID: req.user.memberID,
        ByName: req.user.name,
        Action: 'setting changed',
        Target: key,
        Detail: { from: before, to: value },
      });
    }
    res.json({ success: true, settings: await currentSettings() });
  } catch(e) { serverError(res, e); }
});

// ── Sign out everywhere, for any account (spec P17) ────────────
// Every sign-in the person has made so far stops working straight away.
router.post('/members/:id/sign-out', async (req, res) => {
  try {
    const memberId = parseInt(req.params.id);
    if (Number.isNaN(memberId)) return res.status(400).json({ success: false, message: 'Invalid person' });
    const member = await Member.findOne({ MemberID: memberId });
    if (!member) return res.status(404).json({ success: false, message: 'Person not found' });
    member.TokenVersion = (member.TokenVersion || 0) + 1;
    await member.save();
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'signed out everywhere', Target: `${member.Name} (${member.MemberID})`, Detail: {} });
    res.json({ success: true, message: `${member.Name} is now signed out on every device.` });
  } catch(e) { serverError(res, e); }
});

// ── Activity log (spec P16) ────────────────────────────────────
// Newest first, 50 at a time, optionally one kind of action. Nothing here can change or delete an entry.
// Filters, all optional: action (exact), by (part of the person's name), from / to (days, YYYY-MM-DD, both included),
// before (older than this time, for "show older") and after (newer than this time, for the live view)
// Page by page: page (from 1) and limit (10 or 25 a page; 10 unless asked). The live view asks only for what came after a time.
const ACTIVITY_SIZES = [10, 25];
const ACTIVITY_LIVE_MAX = 100;
const dateParam = (v) => {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
// What the log page and its download both narrow by: the action, a person's name (matched as plain text), and days
// (Indian time, both days included). `before` and `after` are for the pages and the live view.
function activityFilter(query) {
  const filter = {};
  if (typeof query.action === 'string' && query.action) filter.Action = query.action.slice(0, 60);
  if (typeof query.by === 'string' && query.by.trim()) {
    filter.ByName = { $regex: escapeRegex(query.by.trim().slice(0, 60)), $options: 'i' };
  }
  const at = {};
  const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || '') ? dateParam(`${query.from}T00:00:00+05:30`) : null;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(query.to || '') ? dateParam(`${query.to}T23:59:59.999+05:30`) : null;
  if (from) at.$gte = from;
  if (to) at.$lte = to;
  const before = dateParam(query.before);
  const after = dateParam(query.after);
  if (before) at.$lt = before;
  if (after) at.$gt = after;
  if (Object.keys(at).length) filter.At = at;
  return filter;
}

router.get('/activity', async (req, res) => {
  try {
    const filter = activityFilter(req.query);
    const after = dateParam(req.query.after);
    const limit = ACTIVITY_SIZES.includes(Number(req.query.limit)) ? Number(req.query.limit) : 10;
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 100000);
    const live = Boolean(after);
    const [entries, total, actions] = await Promise.all([
      live
        ? AuditLog.find(filter).sort({ At: -1 }).skip(0).limit(ACTIVITY_LIVE_MAX)
        : AuditLog.find(filter).sort({ At: -1 }).skip((page - 1) * limit).limit(limit),
      AuditLog.countDocuments(filter),
      AuditLog.distinct('Action'),
    ]);
    res.json({
      success: true,
      entries: entries.map((e) => ({ At: e.At, ByName: e.ByName, ByMemberID: e.ByMemberID, Action: e.Action, Target: e.Target, Detail: e.Detail })),
      total,
      page: live ? 1 : page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
      actions: [...actions].sort(),
    });
  } catch(e) { serverError(res, e); }
});

// ── Families' requests about their data (spec P11 to P14) ──────
const { APPROVED_LOAN_STATUSES } = require('../loanDisbursement');
const OPEN_APPLICATION = ['Submitted', 'In Review', 'Returned for corrections', 'Approved'];
const describeRequest = (r, appUid = '') => ({
  RequestID: r.RequestID, FamilyID: r.FamilyID, ByName: r.ByName, Kind: r.Kind, AppID: r.AppID, AppUID: appUid, Text: r.Text,
  At: r.At, Status: r.Status, Reply: r.Reply, DecidedByName: r.DecidedByName, DecidedAt: r.DecidedAt,
});

router.get('/requests', async (req, res) => {
  try {
    const filter = ['Open', 'Done', 'Not done'].includes(req.query.status) ? { Status: req.query.status } : {};
    const requests = await PrivacyRequest.find(filter).sort({ RequestID: -1 }).limit(100);
    const apps = await Application.find({ AppID: { $in: requests.map((r) => r.AppID).filter(Boolean) } }).select('AppID AppUID');
    const uid = new Map(apps.map((a) => [a.AppID, a.AppUID]));
    res.json({ success: true, requests: requests.map((r) => ({ ...describeRequest(r, uid.get(r.AppID) || ''), OwnFamily: r.FamilyID === req.user.familyId })) });
  } catch(e) { serverError(res, e); }
});

// Why a family's data cannot be deleted right now, or null if it can (spec P12)
async function erasureBlock(familyId) {
  const apps = await Application.find({ FamilyID: familyId });
  if (apps.some((a) => OPEN_APPLICATION.includes(a.Status))) return 'An application of this family is still going. Finish or withdraw it first.';
  if (apps.some((a) => APPROVED_LOAN_STATUSES.includes(a.Status))) return 'A loan has been approved for this family, so its records must be kept.';
  if (apps.some((a) => a.Category === 'Education Loan' && a.Status === 'Paid')) return 'A loan has been paid out to this family, so its records must be kept.';
  const accounts = await Member.find({ FamilyID: familyId });
  if (accounts.some((m) => m.FamilyID === familyId && (m.Role || 'Member') !== 'Member')) return 'Someone in this family has a staff role. Change their role to Member first.';
  return null;
}

// Remove the family's data. Paid applications and their payments stay as financial records, without answers or documents.
async function eraseFamily(familyId) {
  const docs = await ApplicationDocument.find({ FamilyID: familyId });
  for (const d of docs) await storage.remove(d.StorageKey).catch(() => {}); // a file already gone is fine
  const apps = await Application.find({ FamilyID: familyId });
  const removeIds = apps.filter((a) => a.Status !== 'Paid').map((a) => a.AppID);
  const keepIds = apps.filter((a) => a.Status === 'Paid').map((a) => a.AppID);
  await ApplicationDocument.deleteMany({ FamilyID: familyId });
  if (removeIds.length > 0) {
    await Application.deleteMany({ AppID: { $in: removeIds } });
    await WorkflowStep.deleteMany({ AppID: { $in: removeIds } });
    await StaffNote.deleteMany({ AppID: { $in: removeIds } });
  }
  if (keepIds.length > 0) await Application.updateMany({ AppID: { $in: keepIds } }, { $set: { Details: { erased: true }, Remarks: '', Previous: null } });
  await ApplicationDraft.deleteOne({ FamilyID: familyId });
  await MemberDraft.deleteMany({ FamilyID: familyId });
  await Notice.deleteMany({ FamilyID: familyId });
  await NumberRefusal.deleteMany({ FamilyID: familyId });
  await EmailOwner.deleteMany({ FamilyID: familyId });
  await FamilyMember.deleteMany({ FamilyID: familyId });
  await Household.deleteOne({ FamilyID: familyId });
  await Member.deleteMany({ FamilyID: familyId }); // their sign-ins stop working, since the account is gone
  return { documents: docs.length, applicationsRemoved: removeIds.length, applicationsKept: keepIds.length };
}

router.post('/requests/:id/decision', async (req, res) => {
  try {
    const requestId = parseInt(req.params.id);
    const decision = req.body.decision;
    const reply = typeof req.body.reply === 'string' ? req.body.reply.trim().slice(0, 2000) : '';
    if (Number.isNaN(requestId) || !['done', 'not done'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Please choose Done or Not done.' });
    }
    if (decision === 'not done' && !reply) return res.status(400).json({ success: false, message: 'Please write the reason. The family will read it.' });
    const request = await PrivacyRequest.findOne({ RequestID: requestId });
    if (!request) return res.status(404).json({ success: false, message: 'Request not found' });
    // Never one's own family (spec P14)
    if (request.FamilyID === req.user.familyId) return res.status(403).json({ success: false, message: 'Another Administrator must decide a request from your own family.' });
    if (request.Status !== 'Open') return res.status(409).json({ success: false, message: 'This request has already been decided.' });

    let erased = null;
    if (request.Kind === 'erasure' && decision === 'done') {
      const block = await erasureBlock(request.FamilyID);
      if (block) return res.status(409).json({ success: false, message: block });
      erased = await eraseFamily(request.FamilyID);
    }
    request.Status = decision === 'done' ? 'Done' : 'Not done';
    request.Reply = reply;
    request.DecidedBy = req.user.memberID;
    request.DecidedByName = req.user.name;
    request.DecidedAt = new Date();
    await request.save();
    await AuditLog.create({
      ByMemberID: req.user.memberID, ByName: req.user.name,
      Action: erased ? 'family data erased' : 'privacy request decided',
      Target: request.FamilyID,
      Detail: { requestId, kind: request.Kind, decision, ...(erased || {}) },
    });
    // The family is told, unless its data was just deleted (then there is nobody left to tell)
    if (!erased) await notifyFamily(request.FamilyID, 'request answered', request.Kind);
    res.json({ success: true, request: describeRequest(request) });
  } catch(e) { serverError(res, e); }
});

// ── Payments made, to read and to download for Excel ───────────
// Filters, all optional: from / to (days, YYYY-MM-DD, Indian time, both included), kind (scholarship or loan) and method
// (Bank transfer or Cheque). The list comes 10 or 25 at a time, newest first, with the totals of everything that matches.
// The download holds everything that matches, and each download is recorded in the activity log (it holds names and
// bank references).
const PAYMENT_SIZES = [10, 25];
// The orders a payments list can come in; newest first unless asked
const PAYMENT_ORDERS = { newest: { PaidOn: -1, PaymentID: -1 }, oldest: { PaidOn: 1, PaymentID: 1 }, high: { Amount: -1, PaidOn: -1 }, low: { Amount: 1, PaidOn: -1 } };
// Only the table's own entries: a name like "constructor" is built into every object and must not count
const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : null);
const paymentOrder = (q) => own(PAYMENT_ORDERS, q.sort) || PAYMENT_ORDERS.newest;
const PAYMENT_METHODS = ['Bank transfer', 'Cheque'];
const KIND_CATEGORY = { scholarship: 'Scholarship', loan: 'Education Loan' };

async function paymentFilter(query) {
  const filter = {};
  const day = (v, end) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? new Date(`${v}T${end ? '23:59:59.999' : '00:00:00'}+05:30`) : null);
  const from = day(query.from, false);
  const to = day(query.to, true);
  if (from || to) filter.PaidOn = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (PAYMENT_METHODS.includes(query.method)) filter.Method = query.method;
  if (own(KIND_CATEGORY, query.kind)) {
    const apps = await Application.find({ Category: own(KIND_CATEGORY, query.kind) }).select('AppID');
    filter.AppID = { $in: apps.map((a) => a.AppID) };
  }
  return filter;
}

// Each payment with the application it paid
async function describePayments(payments) {
  const apps = await Application.find({ AppID: { $in: payments.map((p) => p.AppID) } }).select('AppID AppUID ApplicantName Category');
  const byId = new Map(apps.map((a) => [a.AppID, a]));
  return payments.map((p) => {
    const app = byId.get(p.AppID);
    return {
      PaymentID: p.PaymentID, AppID: p.AppID, AppUID: app?.AppUID || '', ApplicantName: app?.ApplicantName || '',
      Kind: app?.Category === 'Education Loan' ? 'Loan' : app ? 'Scholarship' : '', Amount: p.Amount, PaidOn: p.PaidOn,
      Method: p.Method, Reference: p.Reference, PaidTo: p.PaidTo, RecordedByName: p.RecordedByName, RecordedAt: p.RecordedAt,
    };
  });
}

router.get('/payments', async (req, res) => {
  try {
    const filter = await paymentFilter(req.query);
    const limit = PAYMENT_SIZES.includes(Number(req.query.limit)) ? Number(req.query.limit) : 10;
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 100000);
    const [rows, all] = await Promise.all([
      Payment.find(filter).sort(paymentOrder(req.query)).skip((page - 1) * limit).limit(limit),
      Payment.find(filter).select('AppID Amount'),
    ]);
    // Totals of everything that matches, by kind
    const kinds = new Map((await Application.find({ AppID: { $in: [...new Set(all.map((p) => p.AppID))] } }).select('AppID Category')).map((a) => [a.AppID, a.Category]));
    const totals = { amount: 0, count: all.length, scholarship: 0, loan: 0 };
    for (const p of all) {
      totals.amount += p.Amount || 0;
      // A payment whose application no longer exists counts in the total only
      if (kinds.get(p.AppID) === 'Education Loan') totals.loan += p.Amount || 0;
      else if (kinds.get(p.AppID) === 'Scholarship') totals.scholarship += p.Amount || 0;
    }
    res.json({
      success: true,
      payments: await describePayments(rows),
      totals,
      page,
      limit,
      pages: Math.max(1, Math.ceil(all.length / limit)),
    });
  } catch(e) { serverError(res, e); }
});

// Downloads that Excel opens, with formula-looking text made safe (csv.js)
const { isoDay, sendCsv } = require('../csv');
const mongoose = require('mongoose');
const { rateLimit } = require('express-rate-limit');
const { lock, copyDatabase, MIN_PASSWORD } = require('../scripts/backupFile');

// Each download is recorded (who, when, how many rows, which filters), never the data itself
const recordDownload = (req, action, rows, filters) => AuditLog.create({
  ByMemberID: req.user.memberID, ByName: req.user.name, Action: action, Detail: { rows, ...filters },
});

router.get('/payments/export', async (req, res) => {
  try {
    const filter = await paymentFilter(req.query);
    const payments = await describePayments(await Payment.find(filter).sort(paymentOrder(req.query)));
    const head = ['Payment no.', 'Paid on', 'Application', 'Student', 'Kind', 'Amount (Rs)', 'Method', 'Reference', 'Paid to', 'Recorded by', 'Recorded on'];
    const rows = payments.map((p) => [
      p.PaymentID, isoDay(p.PaidOn), p.AppUID, p.ApplicantName, p.Kind, p.Amount, p.Method, p.Reference, p.PaidTo, p.RecordedByName, isoDay(p.RecordedAt),
    ]);
    // The file holds names and bank references: who downloaded what is recorded, without the data itself
    await recordDownload(req, 'payments downloaded', rows.length,
      { from: req.query.from || '', to: req.query.to || '', kind: req.query.kind || '', method: req.query.method || '' });
    sendCsv(res, 'payments', head, rows, [0, 5]);
  } catch(e) { serverError(res, e); }
});

// ── Downloads for reports: applications, families and the activity log ──
// Each holds what a report needs and no more: no incomes, phone numbers, addresses or documents.
const STAGE_NAMES = ['Document check', 'Committee review', 'Financial approval', 'Disbursement'];

// Applications, optionally for one academic year (2026-27) and one kind
router.get('/applications/export', async (req, res) => {
  try {
    const filter = {};
    if (/^\d{4}-\d{2}$/.test(req.query.year || '')) filter.AcademicYear = req.query.year;
    if (own(KIND_CATEGORY, req.query.kind)) filter.Category = own(KIND_CATEGORY, req.query.kind);
    const apps = await Application.find(filter).sort({ AppID: 1 });
    const head = ['Application', 'Family ID', 'Student', 'Kind', 'Academic year', 'Course', 'School or college', 'Status', 'Stage',
      'Sent on', 'Costs to cover or to borrow (Rs)', 'Approved (Rs)', 'Paid (Rs)'];
    const rows = apps.map((a) => [
      a.AppUID, a.FamilyID, a.ApplicantName, a.Category === 'Education Loan' ? 'Loan' : 'Scholarship', a.AcademicYear, a.CourseName,
      a.InstitutionName, a.Status === 'Rejected' ? 'Not approved' : a.Status, STAGE_NAMES[(a.CurrentStep || 1) - 1] || '',
      isoDay(a.SubmittedDate), a.AmountRequested || 0, a.ApprovedAmount || 0, a.PaidAmount || 0,
    ]);
    await recordDownload(req, 'applications downloaded', rows.length, { year: filter.AcademicYear || '', kind: req.query.kind || '' });
    sendCsv(res, 'applications', head, rows, [10, 11, 12]);
  } catch(e) { serverError(res, e); }
});

// Families: who registered and when, where they stand, and how many people, students and applications
const HOUSEHOLD_STATUSES = ['Accepted', 'Pending', 'Not accepted'];
router.get('/families/export', async (req, res) => {
  try {
    const filter = HOUSEHOLD_STATUSES.includes(req.query.status) ? { Status: req.query.status } : {};
    const [households, people, apps] = await Promise.all([Household.find(filter), FamilyMember.find({}), Application.find({})]);
    const count = (list, familyId, test = () => true) => list.filter((x) => x.FamilyID === familyId && test(x)).length;
    const rows = [...households].sort((a, b) => String(a.FamilyID).localeCompare(String(b.FamilyID))).map((h) => [
      h.FamilyID, h.Status === 'Pending' ? 'Waiting to be accepted' : h.Status, h.RegisteredByName || '', isoDay(h.RegisteredAt),
      h.DecidedByName || '', isoDay(h.DecidedAt), count(people, h.FamilyID), count(people, h.FamilyID, (m) => m.Occupation === 'Student'),
      count(apps, h.FamilyID),
    ]);
    const head = ['Family ID', 'Status', 'Registered by', 'Registered on', 'Decided by', 'Decided on', 'People', 'Students', 'Applications'];
    await recordDownload(req, 'families downloaded', rows.length, { status: filter.Status || '' });
    sendCsv(res, 'families', head, rows, [6, 7, 8]);
  } catch(e) { serverError(res, e); }
});

// Every family a Registration helper entered (spec §4.7), one row each: where it stands, its head, and which helper
// entered it and when. For the Administrator only; a helper never downloads families (owner, 26 Dec 2026). Like the
// other lists, no phone numbers, emails, addresses or incomes, and each download is recorded in the activity log.
const HELPER_STATUSES = ['Draft', ...HOUSEHOLD_STATUSES];
const { NOT_SIGNED_IN_DAYS, daysSince, notSignedIn } = require('../registrationHelper');
const statusWords = (s) => ({ Draft: 'Being entered', Pending: 'Waiting to be accepted' }[s] || s || 'Being entered');
router.get('/helper-families/export', async (req, res) => {
  try {
    const filter = { 'EnteredBy.MemberID': { $gt: 0 }, ...(HELPER_STATUSES.includes(req.query.status) ? { Status: req.query.status } : {}) };
    // status=not-signed-in: only those nobody has signed in to, NOT_SIGNED_IN_DAYS or more after they were entered
    const onlyNotSignedIn = req.query.status === 'not-signed-in';
    let households = (await Household.find(filter)).filter((h) => h.EnteredBy?.MemberID > 0);
    const ids = households.map((h) => h.FamilyID);
    const [people, accounts] = ids.length
      ? await Promise.all([FamilyMember.find({ FamilyID: { $in: ids } }), Member.find({ FamilyID: { $in: ids } })])
      : [[], []];
    const signedIn = (id) => accounts.some((m) => m.FamilyID === id);
    if (onlyNotSignedIn) households = households.filter((h) => notSignedIn(h, signedIn(h.FamilyID)));
    const theirs = (id) => people.filter((p) => p.FamilyID === id).sort((a, b) => a.FamilyMemberID - b.FamilyMemberID);
    const head = (id) => (theirs(id).find((p) => /^self/i.test(p.Relation || '')) || theirs(id)[0])?.Name || '';
    const rows = [...households].sort((a, b) => new Date(b.EnteredBy?.At || 0) - new Date(a.EnteredBy?.At || 0)).map((h) => [
      h.FamilyID, h.FamilyRef || '', head(h.FamilyID), theirs(h.FamilyID).length, statusWords(h.Status),
      h.EnteredBy?.Name || '', isoDay(h.EnteredBy?.At), daysSince(h.EnteredBy?.At) ?? '', isoDay(h.RegisteredAt), h.DecidedByName || '', isoDay(h.DecidedAt),
      signedIn(h.FamilyID) ? 'Yes' : 'No', notSignedIn(h, signedIn(h.FamilyID)) ? `Yes, ${NOT_SIGNED_IN_DAYS}+ days` : '', h.ClosedAt ? 'Yes' : '',
    ]);
    const columns = ['Family ID', 'Reference', 'Head of the family', 'People', 'Status', 'Entered by (Registration helper)', 'Entered on', 'Days since entered', 'Sent on', 'Decided by', 'Decided on', 'Family has signed in', 'To phone: not signed in', 'Closed'];
    await recordDownload(req, 'helper families downloaded', rows.length, { status: onlyNotSignedIn ? 'not-signed-in' : filter.Status || '' });
    sendCsv(res, 'helper-families', columns, rows, [3, 7]);
  } catch(e) { serverError(res, e); }
});

// ── A full backup of the database, downloaded by the Administrator (owner, 26 Dec 2026; MASTER_SPEC P7) ──
// Every collection in one file, locked with a password the Administrator types now (AES-256, scripts/backupFile.js).
// The password is never kept: only someone who knows it can open the file, with scripts/restore.js. Each download is
// recorded in the activity log, and at most a few an hour, as it reads the whole database.
const backupLimit = rateLimit({
  windowMs: 60 * 60 * 1000, max: 5, keyGenerator: (req) => String(req.user.memberID),
  message: { success: false, message: 'You have made several backups in the last hour. Please wait a while and try again.' },
});
router.post('/backup', backupLimit, async (req, res) => {
  try {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < MIN_PASSWORD || password.length > 200) {
      return res.status(400).json({ success: false, message: `Please choose a password of at least ${MIN_PASSWORD} characters. The backup can only be opened with it.` });
    }
    const db = mongoose.connection.db;
    if (!db) return res.status(503).json({ success: false, message: 'The database is not reachable right now. Please try again in a minute.' });
    const { names, collections, records } = await copyDatabase(db);
    const at = new Date();
    const bytes = lock({ meta: { app: 'Bharapar SETU', format: 1, at, database: db.databaseName, from: 'Admin download', by: req.user.name, records }, collections }, password);
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'database backup downloaded', Target: '', Detail: { collections: names.length, records } });
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="bharapar-setu-backup-${isoDay(at)}.setubak"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(bytes);
  } catch(e) { serverError(res, e); }
});

// The activity log, with the same filters as the page, newest first (at most 10,000 entries)
const describeDetail = (d) => (d && typeof d === 'object'
  ? Object.entries(d).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('; ')
  : String(d || ''));
router.get('/activity/export', async (req, res) => {
  try {
    const entries = await AuditLog.find(activityFilter({ ...req.query, before: undefined, after: undefined })).sort({ At: -1 }).skip(0).limit(10000);
    const head = ['When (India time)', 'Who', 'Action', 'About', 'Details'];
    const when = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ') : '');
    const rows = entries.map((e) => [when(e.At), e.ByName, e.Action, e.Target || e.FamilyID || '', describeDetail(e.Detail)]);
    await recordDownload(req, 'activity log downloaded', rows.length,
      { action: req.query.action || '', by: req.query.by ? 'a name' : '', from: req.query.from || '', to: req.query.to || '' });
    sendCsv(res, 'activity', head, rows);
  } catch(e) { serverError(res, e); }
});

// ── Users: everyone with an account, for the Administrator's overview (Admin → Users) ──
// One row per sign-in account: who they are, their role, their family and where it stands, how many people and
// applications the family has, and when the account was made. No income, phone, address or documents.
// Filters (all optional): q (name, email or family ID, matched as plain text), role ('family', 'staff' or one staff
// role), status (the family's: Accepted, Pending, Not accepted, or none = not registered yet). sort: newest (default),
// oldest, or apps (most applications first). 10 or 25 a page.
const USER_SIZES = [10, 25];
const USER_STATUSES = ['Accepted', 'Pending', 'Not accepted', 'none'];

router.get('/users', async (req, res) => {
  try {
    const filter = {};
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    if (q) {
      const like = { $regex: escapeRegex(q), $options: 'i' };
      filter.$or = [{ Name: like }, { Email: like }, { FamilyID: like }];
    }
    const role = req.query.role;
    if (role === 'family') Object.assign(filter, FAMILY_ONLY);
    else if (role === 'staff') Object.assign(filter, STAFF_ONLY);
    else if (STAFF_ROLE_NAMES.includes(role) || role === HELPER_ROLE) filter.Role = role;
    const status = USER_STATUSES.includes(req.query.status) ? req.query.status : '';
    if (status === 'none') filter.FamilyID = { $nin: await Household.distinct('FamilyID') };
    else if (status) filter.FamilyID = { $in: (await Household.find({ Status: status })).map((h) => h.FamilyID) };

    const limit = USER_SIZES.includes(Number(req.query.limit)) ? Number(req.query.limit) : 10;
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 100000);
    const sort = ['newest', 'oldest', 'apps'].includes(req.query.sort) ? req.query.sort : 'newest';
    const total = await Member.countDocuments(filter);

    // A page of accounts. "Most applications" is counted across everyone who matches, then paged.
    let members;
    if (sort === 'apps') {
      const all = await Member.find(filter).sort({ CreatedAt: -1 });
      const apps = await Application.find({ FamilyID: { $in: [...new Set(all.map((m) => m.FamilyID))] } });
      const count = new Map();
      for (const a of apps) count.set(a.FamilyID, (count.get(a.FamilyID) || 0) + 1);
      members = all.sort((a, b) => (count.get(b.FamilyID) || 0) - (count.get(a.FamilyID) || 0)).slice((page - 1) * limit, page * limit);
    } else {
      members = await Member.find(filter).sort({ CreatedAt: sort === 'oldest' ? 1 : -1, MemberID: 1 }).skip((page - 1) * limit).limit(limit);
    }

    // What each family on this page looks like
    const families = [...new Set(members.map((m) => m.FamilyID))];
    const [households, people, apps] = await Promise.all([
      Household.find({ FamilyID: { $in: families } }),
      FamilyMember.find({ FamilyID: { $in: families } }),
      Application.find({ FamilyID: { $in: families } }),
    ]);
    const statusOf = new Map(households.map((h) => [h.FamilyID, h.Status]));
    const countIn = (list, familyId, test = () => true) => list.filter((x) => x.FamilyID === familyId && test(x)).length;
    res.json({
      success: true,
      users: members.map((m) => ({
        MemberID: m.MemberID, Name: m.Name, Email: m.Email, Role: m.Role || 'Member', Designation: m.Designation || '',
        FamilyID: m.FamilyID, FamilyStatus: statusOf.get(m.FamilyID) || 'none',
        People: countIn(people, m.FamilyID),
        Applications: countIn(apps, m.FamilyID),
        OpenApplications: countIn(apps, m.FamilyID, (a) => OPEN_APPLICATION.includes(a.Status)),
        CreatedAt: m.CreatedAt,
      })),
      total, page, limit, sort, pages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch(e) { serverError(res, e); }
});

// One account in full, for Admin → Users → a person: the account, the family and where it stands, the people in it,
// its applications and data requests, and what this person did lately. Never income, phone, address, date of birth
// (the age only) or documents. Opening it is recorded, as opening an application is.
const ageFrom = (dob) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) return null;
  const born = new Date(`${dob}T00:00:00Z`);
  const now = new Date();
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  if (now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
};

router.get('/users/:id', async (req, res) => {
  try {
    const memberId = parseInt(req.params.id, 10);
    if (!Number.isInteger(memberId) || memberId < 1) return res.status(400).json({ success: false, message: 'Invalid person' });
    const m = await Member.findOne({ MemberID: memberId });
    if (!m) return res.status(404).json({ success: false, message: 'Person not found' });
    const [household, people, apps, requests, activity] = await Promise.all([
      Household.findOne({ FamilyID: m.FamilyID }),
      FamilyMember.find({ FamilyID: m.FamilyID }),
      Application.find({ FamilyID: m.FamilyID }),
      PrivacyRequest.find({ FamilyID: m.FamilyID }).sort({ RequestID: -1 }),
      AuditLog.find({ ByMemberID: memberId }).sort({ At: -1 }).limit(10),
    ]);
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'user details opened', Target: m.FamilyID, Detail: { memberId } });
    const sorted = (list, key, dir = 1) => [...list].sort((a, b) => dir * ((a[key] ?? 0) > (b[key] ?? 0) ? 1 : (a[key] ?? 0) < (b[key] ?? 0) ? -1 : 0));
    res.json({
      success: true,
      // A staff member's own Busy or Away, while it lasts (spec R74); never a family member's (they have none)
      user: { ...describe(m), CreatedAt: m.CreatedAt, IsYou: m.MemberID === req.user.memberID, ...(m.Role && m.Role !== 'Member' ? statusOf(m.Status) : {}) },
      family: household ? {
        FamilyID: household.FamilyID, Status: household.Status, Reason: household.Reason || '',
        RegisteredByName: household.RegisteredByName || '', RegisteredAt: household.RegisteredAt || null,
        DecidedByName: household.DecidedByName || '', DecidedAt: household.DecidedAt || null,
      } : { FamilyID: m.FamilyID, Status: 'none' },
      people: sorted(people, 'FamilyMemberID').map((x) => ({
        FamilyMemberID: x.FamilyMemberID, Name: x.Name, Relation: x.Relation, RelationTo: x.RelationTo ?? null, Age: ageFrom(x.DOB), Gender: x.Gender || '',
        Occupation: x.Occupation === 'Other' && x.OccupationOther ? x.OccupationOther : x.Occupation || '', Studying: x.Occupation === 'Student' ? [x.Education || x.CurrentClass, x.SchoolCollege].filter(Boolean).join(', ') : '',
      })),
      applications: sorted(apps, 'AppID', -1).map((a) => ({
        AppID: a.AppID, AppUID: a.AppUID, ApplicantName: a.ApplicantName, Category: a.Category, AcademicYear: a.AcademicYear,
        Status: a.Status, CurrentStep: a.CurrentStep, AmountRequested: a.AmountRequested || 0, ApprovedAmount: a.ApprovedAmount || 0,
        PaidAmount: a.PaidAmount || 0, SubmittedDate: a.SubmittedDate,
      })),
      requests: requests.map((r) => ({ RequestID: r.RequestID, Kind: r.Kind, At: r.At, Status: r.Status, DecidedAt: r.DecidedAt || null })),
      activity: activity.map((e) => ({ At: e.At, Action: e.Action, Target: e.Target || '' })),
    });
  } catch(e) { serverError(res, e); }
});

module.exports = router;
