// routes/entries.js — Every scholarship and loan application, on the Overview (spec §14.3), for the Trustee / Treasurer
// and the Administrator, a page at a time, with totals by family. Only what the list needs: never the income, contact
// details, documents, remarks or history. One application opens on the review page, where opening it is recorded (P15).
const express = require('express');
const router = express.Router();
const { Application, Household, AuditLog } = require('../models');
const { serverError } = require('../serverError');
const { isoDay, sendCsv } = require('../csv');
const { APPROVED_STATUSES, approvedOf } = require('../budget');

const { isTrustee, isAdmin } = require('../roles');
// The Trustee / Treasurer and the Administrator, not the Committee (spec §14.3; owner, 25 Dec 2026)
const mayLook = (role) => isTrustee(role) || isAdmin(role);
const KINDS = { scholarship: 'Scholarship', loan: 'Education Loan' };
const STATUSES = {
  waiting: ['Submitted', 'Returned for corrections'], review: ['In Review'], approved: APPROVED_STATUSES.filter((s) => s !== 'Paid'), paid: ['Paid'],
  rejected: ['Rejected'], withdrawn: ['Withdrawn'],
};
const LEVELS = ['std1to8', 'std9to12', 'diploma', 'graduation', 'pg'];
const PAYMENTS = ['unpaid', 'part', 'paid', 'none'];
const SIZES = [10, 25];
const FAMILY_SIZE = 10;
const FIELDS = 'AppID AppUID FamilyID ApplicantName Category Status CurrentStep AmountRequested ApprovedAmount PaidAmount SubmittedDate AcademicYear Details.answers.eduLevel';
const own = (map, key) => (typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
const money = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const pageOf = (v) => Math.min(Math.max(parseInt(v, 10) || 1, 1), 100000);
// A day typed on the page (YYYY-MM-DD), in India's time
const day = (s, end) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
  const d = new Date(`${s}T${end ? '23:59:59.999' : '00:00:00.000'}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
};

// What the database can filter by itself: kind, status, level and the day it was sent
function dbFilter(q) {
  const filter = { Category: { $in: Object.values(KINDS) } };
  if (own(KINDS, q.kind)) filter.Category = own(KINDS, q.kind);
  if (own(STATUSES, q.status)) filter.Status = { $in: own(STATUSES, q.status) };
  if (LEVELS.includes(q.level)) filter['Details.answers.eduLevel'] = q.level;
  const from = day(q.from);
  const to = day(q.to, true);
  if (from || to) filter.SubmittedDate = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  return filter;
}

// Where the money stands: nothing to pay until it is approved, then unpaid, part paid or paid
function paymentState(approved, paid) {
  if (approved <= 0) return 'none';
  if (paid >= approved) return 'paid';
  return paid > 0 ? 'part' : 'unpaid';
}

// The matching applications, newest first, each with its family's reference and where the money stands
async function matching(q) {
  const apps = await Application.find(dbFilter(q)).select(FIELDS).sort({ SubmittedDate: -1 }).lean();
  const households = await Household.find({ FamilyID: { $in: [...new Set(apps.map((a) => a.FamilyID))] } })
    .select('FamilyID FamilyRef RegisteredByName').lean();
  const homeOf = new Map(households.map((h) => [h.FamilyID, h]));
  const words = String(q.q || '').trim().toLocaleLowerCase().slice(0, 100);
  const rows = [];
  for (const a of apps) {
    const home = homeOf.get(a.FamilyID) || {};
    const approved = money(approvedOf(a));
    const paid = money(a.PaidAmount);
    const row = {
      AppID: a.AppID, AppUID: a.AppUID || '', Student: a.ApplicantName || '', FamilyID: a.FamilyID || '',
      FamilyRef: home.FamilyRef || '', RegisteredBy: home.RegisteredByName || '',
      Kind: a.Category === 'Education Loan' ? 'Loan' : 'Scholarship', Level: a.Details?.answers?.eduLevel || '',
      Status: a.Status, Step: a.CurrentStep || 1, AcademicYear: a.AcademicYear || '', SentOn: a.SubmittedDate || null,
      Requested: money(a.AmountRequested), Approved: approved, Paid: paid, StillToPay: Math.max(0, approved - paid),
      Payment: paymentState(approved, paid),
    };
    if (PAYMENTS.includes(q.payment) && row.Payment !== q.payment) continue;
    // Plain text, never a pattern: matched against the reference, the student, the family and who registered it
    if (words && !`${row.AppUID} ${row.Student} ${row.FamilyRef} ${row.FamilyID} ${row.RegisteredBy}`.toLocaleLowerCase().includes(words)) continue;
    rows.push(row);
  }
  return rows;
}

const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);

// Each family's applications and money, most paid first
function byFamily(rows) {
  const families = new Map();
  for (const r of rows) {
    let f = families.get(r.FamilyID);
    if (!f) {
      f = { FamilyID: r.FamilyID, FamilyRef: r.FamilyRef, RegisteredBy: r.RegisteredBy, Students: new Set(), Applications: 0, Scholarships: 0, Loans: 0, Approved: 0, NotApproved: 0, Requested: 0, ApprovedAmount: 0, Paid: 0, StillToPay: 0 };
      families.set(r.FamilyID, f);
    }
    f.Students.add(r.Student);
    f.Applications += 1;
    if (r.Kind === 'Loan') f.Loans += 1; else f.Scholarships += 1;
    if (r.Approved > 0) f.Approved += 1;
    if (r.Status === 'Rejected') f.NotApproved += 1;
    f.Requested += r.Requested;
    f.ApprovedAmount += r.Approved;
    f.Paid += r.Paid;
    f.StillToPay += r.StillToPay;
  }
  return [...families.values()]
    .map((f) => ({ ...f, Students: f.Students.size }))
    .sort((a, b) => b.Paid - a.Paid || b.ApprovedAmount - a.ApprovedAmount || String(a.FamilyRef || a.FamilyID).localeCompare(String(b.FamilyRef || b.FamilyID)));
}

const refused = (res) => res.status(403).json({ success: false, message: 'You do not have access to this.' });

router.get('/', async (req, res) => {
  if (!mayLook(req.user?.role)) return refused(res);
  try {
    const rows = await matching(req.query);
    const limit = SIZES.includes(Number(req.query.limit)) ? Number(req.query.limit) : SIZES[0];
    const pages = Math.max(1, Math.ceil(rows.length / limit));
    const page = Math.min(pageOf(req.query.page), pages);
    const families = byFamily(rows);
    const familyPages = Math.max(1, Math.ceil(families.length / FAMILY_SIZE));
    const familyPage = Math.min(pageOf(req.query.familyPage), familyPages);
    res.json({
      success: true,
      total: rows.length, page, pages, limit,
      totals: { requested: sum(rows, 'Requested'), approved: sum(rows, 'Approved'), paid: sum(rows, 'Paid'), stillToPay: sum(rows, 'StillToPay') },
      applications: rows.slice((page - 1) * limit, page * limit),
      families: {
        total: families.length, page: familyPage, pages: familyPages, limit: FAMILY_SIZE,
        rows: families.slice((familyPage - 1) * FAMILY_SIZE, familyPage * FAMILY_SIZE),
      },
    });
  } catch (e) { serverError(res, e); }
});

// Each download is recorded (who, when, how many rows, which filters), never the data itself
const recordDownload = (req, action, rows) => AuditLog.create({
  ByMemberID: req.user.memberID, ByName: req.user.name, Action: action,
  Detail: { rows, ...Object.fromEntries(['q', 'kind', 'status', 'level', 'payment', 'from', 'to'].map((k) => [k, typeof req.query[k] === 'string' ? req.query[k].slice(0, 100) : ''])) },
});
const LEVEL_WORDS = { std1to8: 'Std 1 to 8', std9to12: 'Std 9 to 12', diploma: 'Diploma, ITI or vocational', graduation: 'Graduation', pg: 'Post-graduation or professional' };
const PAYMENT_WORDS = { none: 'Not approved yet', unpaid: 'Not paid yet', part: 'Part paid', paid: 'Paid in full' };
const statusWords = (s) => (s === 'Rejected' ? 'Not approved' : s);

// Everything the filters match, not only the page on screen
router.get('/export', async (req, res) => {
  if (!mayLook(req.user?.role)) return refused(res);
  try {
    const rows = await matching(req.query);
    const head = ['Application', 'Student', 'Family', 'Kind', 'Level', 'Academic year', 'Status', 'Sent on',
      'Asked for (Rs)', 'Approved (Rs)', 'Paid (Rs)', 'Still to pay (Rs)', 'Payment'];
    const out = rows.map((r) => [
      r.AppUID, r.Student, r.FamilyRef || r.FamilyID, r.Kind, LEVEL_WORDS[r.Level] || '', r.AcademicYear, statusWords(r.Status),
      isoDay(r.SentOn), r.Requested, r.Approved, r.Paid, r.StillToPay, PAYMENT_WORDS[r.Payment],
    ]);
    await recordDownload(req, 'applications downloaded', out.length);
    sendCsv(res, 'applications', head, out, [8, 9, 10, 11]);
  } catch (e) { serverError(res, e); }
});

router.get('/families/export', async (req, res) => {
  if (!mayLook(req.user?.role)) return refused(res);
  try {
    const families = byFamily(await matching(req.query));
    const head = ['Family', 'Registered by', 'Students', 'Applications', 'Scholarships', 'Loans', 'Approved', 'Not approved',
      'Asked for (Rs)', 'Approved (Rs)', 'Paid (Rs)', 'Still to pay (Rs)'];
    const out = families.map((f) => [
      f.FamilyRef || f.FamilyID, f.RegisteredBy, f.Students, f.Applications, f.Scholarships, f.Loans, f.Approved, f.NotApproved,
      f.Requested, f.ApprovedAmount, f.Paid, f.StillToPay,
    ]);
    await recordDownload(req, 'family totals downloaded', out.length);
    sendCsv(res, 'family-totals', head, out, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  } catch (e) { serverError(res, e); }
});

module.exports = router;
