// routes/admin.js — Administrator only (checked where this router is mounted)
// Staff roles can be given only here, and every change is written to the audit log.
const express = require('express');
const router  = express.Router();
const { Member, Notice, Application, ApplicationDraft, ApplicationDocument, FamilyMember, Household, WorkflowStep, StaffNote, PrivacyRequest, AuditLog, Payment } = require('../models');
const storage = require('../storage');
const { getSetting, setSetting, STAGE_DAYS, BUDGET, APPROVAL_THRESHOLD, HOLD_QUIET_DAYS, HOLD_MAX, HOLD_DEFAULTS, PRIVACY_CONTACT, DOCUMENT_ROLES, DOCUMENT_ROLES_DEFAULT } = require('../settings');
const { FREE } = require('../holds');
const { KINDS, currentAcademicYear } = require('../budget');
const { serverError } = require('../serverError');
const { notifyFamily } = require('../notices');

const ROLES = ['Member', 'Verifier', 'Committee', 'Trustee', 'Admin'];
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const describe = (m) => ({ MemberID: m.MemberID, Name: m.Name, Email: m.Email, Role: m.Role, Designation: m.Designation || '', FamilyID: m.FamilyID });

// Everyone who has signed in, 50 at a time. kind: 'staff' (any staff role) or 'family' (family members); q searches
// names and emails as plain text. The counts say how many there are of each, so the list can say what it leaves out.
const STAFF_ONLY = { Role: { $in: ['Verifier', 'Committee', 'Trustee', 'Admin'] } };
const FAMILY_ONLY = { Role: { $nin: ['Verifier', 'Committee', 'Trustee', 'Admin'] } };
router.get('/members', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const search = q ? { $or: [{ Name: { $regex: escapeRegex(q), $options: 'i' } }, { Email: { $regex: escapeRegex(q), $options: 'i' } }] } : {};
    const kind = req.query.kind === 'staff' ? STAFF_ONLY : req.query.kind === 'family' ? FAMILY_ONLY : {};
    const filter = { ...search, ...kind };
    const [members, matching, staff, family] = await Promise.all([
      Member.find(filter).sort({ Role: 1, Name: 1 }).limit(50),
      Member.countDocuments(filter),
      Member.countDocuments({ ...search, ...STAFF_ONLY }),
      Member.countDocuments({ ...search, ...FAMILY_ONLY }),
    ]);
    res.json({ success: true, members: members.map(describe), matching, counts: { staff, family } });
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

    const before = member.Role;
    member.Role = role;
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
  stageDays: (await getSetting(STAGE_DAYS, null)) || {},
  budget: { years: budgetYears(), amounts: (await getSetting(BUDGET, null)) || {} },
  approvalThreshold: await getSetting(APPROVAL_THRESHOLD, null),
  holdQuietDays: await getSetting(HOLD_QUIET_DAYS, HOLD_DEFAULTS[HOLD_QUIET_DAYS]),
  holdMax: await getSetting(HOLD_MAX, HOLD_DEFAULTS[HOLD_MAX]),
  privacyContact: await getSetting(PRIVACY_CONTACT, null),
  documentRoles: await getSetting(DOCUMENT_ROLES, DOCUMENT_ROLES_DEFAULT),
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
router.get('/activity', async (req, res) => {
  try {
    const filter = {};
    if (typeof req.query.action === 'string' && req.query.action) filter.Action = req.query.action.slice(0, 60);
    if (typeof req.query.by === 'string' && req.query.by.trim()) {
      filter.ByName = { $regex: escapeRegex(req.query.by.trim().slice(0, 60)), $options: 'i' };
    }
    const at = {};
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? dateParam(`${req.query.from}T00:00:00+05:30`) : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? dateParam(`${req.query.to}T23:59:59.999+05:30`) : null;
    if (from) at.$gte = from;
    if (to) at.$lte = to;
    const before = dateParam(req.query.before);
    const after = dateParam(req.query.after);
    if (before) at.$lt = before;
    if (after) at.$gt = after;
    if (Object.keys(at).length) filter.At = at;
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
  await Notice.deleteMany({ FamilyID: familyId });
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
const PAYMENT_METHODS = ['Bank transfer', 'Cheque'];
const KIND_CATEGORY = { scholarship: 'Scholarship', loan: 'Education Loan' };

async function paymentFilter(query) {
  const filter = {};
  const day = (v, end) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? new Date(`${v}T${end ? '23:59:59.999' : '00:00:00'}+05:30`) : null);
  const from = day(query.from, false);
  const to = day(query.to, true);
  if (from || to) filter.PaidOn = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (PAYMENT_METHODS.includes(query.method)) filter.Method = query.method;
  if (KIND_CATEGORY[query.kind]) {
    const apps = await Application.find({ Category: KIND_CATEGORY[query.kind] }).select('AppID');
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
      Payment.find(filter).sort({ PaidOn: -1, PaymentID: -1 }).skip((page - 1) * limit).limit(limit),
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

// A spreadsheet cell that starts with = + - @ (or a tab or return) could run as a formula in Excel: such text is
// shown as plain text by starting it with an apostrophe. Every value is quoted.
const csvCell = (v) => {
  let text = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
const isoDay = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10) : '');

router.get('/payments/export', async (req, res) => {
  try {
    const filter = await paymentFilter(req.query);
    const payments = await describePayments(await Payment.find(filter).sort({ PaidOn: -1, PaymentID: -1 }));
    const head = ['Payment no.', 'Paid on', 'Application', 'Student', 'Kind', 'Amount (Rs)', 'Method', 'Reference', 'Paid to', 'Recorded by', 'Recorded on'];
    const lines = [head.map(csvCell).join(',')];
    for (const p of payments) {
      lines.push([
        p.PaymentID, isoDay(p.PaidOn), p.AppUID, p.ApplicantName, p.Kind, p.Amount, p.Method, p.Reference, p.PaidTo, p.RecordedByName, isoDay(p.RecordedAt),
      ].map((v, i) => (i === 5 || i === 0 ? String(v ?? '') : csvCell(v))).join(','));
    }
    // The file holds names and bank references: who downloaded what is recorded, without the data itself
    await AuditLog.create({
      ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'payments downloaded',
      Detail: { rows: payments.length, from: req.query.from || '', to: req.query.to || '', kind: req.query.kind || '', method: req.query.method || '' },
    });
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="bharapar-setu-payments-${isoDay(new Date())}.csv"`,
      'Cache-Control': 'no-store',
    });
    // The mark at the start tells Excel the file is UTF-8, so names and the rupee sign show correctly
    res.send(`﻿${lines.join('\r\n')}\r\n`);
  } catch(e) { serverError(res, e); }
});

module.exports = router;
