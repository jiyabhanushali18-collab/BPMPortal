// routes/applications.js — MongoDB / Mongoose Version
// The applicant and family always come from the signed-in session, never from the request body.
const express = require('express');
const router  = express.Router();
const multer = require('multer');
const mongoose = require('mongoose');
const { AuditLog, Application, ApplicationDraft, ApplicationDocument, FamilyMember, Household, Member, WorkflowStep, Payment, LoanDisbursement, LoanFundTransfer, getNextSequence, NOTICE_VERSION } = require('../models');
const { isCheckDue } = require('../detailsCheck');
const storage = require('../storage');
const { MAX_BYTES, MAX_PER_TYPE, MAX_PER_APPLICATION, sniffType } = require('../documentRules');
const { checkPolicy, cleanInput, isInPerson } = require('./eligibility');
const { isAdult } = require('../people');
const { serverError } = require('../serverError');
const { isoDay } = require('../csv'); // the date in India
const { notifyStaff } = require('../notices');
const { currentAcademicYear, approvedOf } = require('../budget');
const { makeXlsx } = require('../xlsx');
const loanRules = require('../loanDisbursement');

router.get('/loan-banks', (req, res) => res.json({ success: true, banks: loanRules.BANKS }));

router.get('/:id/loan-disbursement', async (req, res) => {
  try {
    const appId = parseInt(req.params.id, 10);
    if (!Number.isInteger(appId)) return res.status(400).json({ success: false, message: 'Invalid application.' });
    const app = await Application.findOne({ AppID: appId, FamilyID: req.user.familyId, MemberID: req.user.memberID });
    if (!app || app.Category !== 'Education Loan' || app.WorkflowVersion !== 2) return res.status(404).json({ success: false, message: 'Loan application not found.' });
    const record = await LoanDisbursement.findOne({ AppID: appId, FamilyID: req.user.familyId });
    const details = loanRules.readDetails(record);
    const transfers = await LoanFundTransfer.find({ AppID: appId, FamilyID: req.user.familyId }).sort({ TransferDate: 1, RecordedAt: 1 });
    const transferredAmount = Number(record?.TransferredAmount) || 0;
    res.json({ success: true, loan: {
      AppID: app.AppID, AppUID: app.AppUID, Status: app.Status, SubStatus: app.SubStatus,
      ApprovedAmount: app.ApprovedAmount || 0,
      PDCRequired: record?.PDCRequired || loanRules.pdcCount(app.ApprovedAmount || 0),
      RepaymentTermMonths: record?.RepaymentTermMonths || Number(app.Details?.result?.repayMonths) || loanRules.LOAN_TENURE_MONTHS,
      BankName: details?.BankName || '', AccountHolderName: details?.AccountHolderName || '',
      MaskedAccountNumber: record?.AccountLast4 ? `••••${record.AccountLast4}` : '', IFSC: details?.IFSC || '',
      SubmittedAt: record?.SubmittedAt || null, RepaymentStartDate: record?.RepaymentStartDate || null,
      TrusteeComment: record?.TrusteeComment || '',
      SanctionedAt: record?.SanctionedAt || null, RepaymentDeadline: record?.RepaymentDeadline || null,
      RepaymentStatus: record?.RepaymentStatus || 'Not confirmed complete',
      DisbursementStatus: record?.TransferStatus || (app.Status === 'Loan Sanctioned' ? 'Sanctioned - awaiting fund transfer' : ''),
      TransferredAmount: transferredAmount,
      RemainingAmount: Math.max(0, Number(app.ApprovedAmount || 0) - transferredAmount),
      Transfers: transfers.map((transfer) => ({ TransferID: transfer._id, Amount: transfer.Amount, TransferDate: transfer.TransferDate, TransactionReference: `••••${String(transfer.TransactionReference).slice(-4)}`, Method: transfer.Method, Remarks: transfer.Remarks, EnteredByName: transfer.EnteredByName, RecordedAt: transfer.RecordedAt, ReceiptFileName: transfer.ReceiptFileName || '' })),
      History: record?.History || [], LoanApprovalEmailStatus: app.LoanApprovalEmailStatus || '',
      LoanApprovalEmailAt: app.LoanApprovalEmailAt || null, LoanSanctionEmailStatus: app.LoanSanctionEmailStatus || '',
    } });
  } catch (error) { serverError(res, error); }
});

router.get('/:id/loan-disbursement/transfers/:transferId/receipt', async (req, res) => {
  try {
    const appId = parseInt(req.params.id, 10);
    if (!Number.isInteger(appId)) return res.status(400).json({ success: false, message: 'Invalid application.' });
    if (!mongoose.isValidObjectId(req.params.transferId)) return res.status(404).json({ success: false, message: 'Receipt not found.' });
    const app = await Application.findOne({ AppID: appId, Category: 'Education Loan', WorkflowVersion: 2 });
    const own = app && app.FamilyID === req.user.familyId;
    // The family itself (an Account Trustee sees their own household's receipts as family), or the Account Trustee
    if (!app || (!own && req.user.role !== 'Account Trustee')) return res.status(404).json({ success: false, message: 'Receipt not found.' });
    const transfer = await LoanFundTransfer.findOne({ _id: req.params.transferId, AppID: appId, FamilyID: app.FamilyID });
    if (!transfer?.ReceiptStorageKey) return res.status(404).json({ success: false, message: 'Receipt not found.' });
    // Each look by the office is recorded, like documents and full account numbers (P15); never the file itself
    if (!own) await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: app.FamilyID, Action: 'loan receipt opened', Target: app.AppUID || String(app.AppID) });
    res.setHeader('Content-Type', transfer.ReceiptMimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="${String(transfer.ReceiptFileName || 'receipt').replace(/["\\\r\n]/g, '_')}"`);
    storage.open(transfer.ReceiptStorageKey).pipe(res);
  } catch (error) { serverError(res, error); }
});

router.post('/:id/loan-disbursement/bank-details', async (req, res) => {
  try {
    const appId = parseInt(req.params.id, 10);
    if (!Number.isInteger(appId)) return res.status(400).json({ success: false, message: 'Invalid application.' });
    const app = await Application.findOne({ AppID: appId, FamilyID: req.user.familyId, MemberID: req.user.memberID });
    if (!app || app.Category !== 'Education Loan' || app.WorkflowVersion !== 2) return res.status(404).json({ success: false, message: 'Loan application not found.' });
    // Sent for the first time, or again after the Account Trustee returned them
    if (!['Loan Approved', 'Bank Details Returned'].includes(app.Status) || !(Number(app.ApprovedAmount) > 0)) {
      return res.status(409).json({ success: false, message: 'Bank details can only be submitted for a finally approved loan.' });
    }
    const bankName = String(req.body?.bankName || '').trim();
    const accountHolderName = String(req.body?.accountHolderName || '').trim();
    const accountNumber = String(req.body?.accountNumber || '').trim();
    const confirmAccountNumber = String(req.body?.confirmAccountNumber || '').trim();
    const ifsc = String(req.body?.ifsc || '').trim().toUpperCase();
    const repaymentStartDate = loanRules.dateValue(req.body?.repaymentStartDate);
    if (!loanRules.BANKS.includes(bankName)) return res.status(400).json({ success: false, message: 'Please select a bank from the list.' });
    if (accountHolderName.length < 2 || accountHolderName.length > 100) return res.status(400).json({ success: false, message: 'Enter the account holder name.' });
    if (!/^\d{9,18}$/.test(accountNumber)) return res.status(400).json({ success: false, message: 'Enter a valid bank account number (9 to 18 digits).' });
    if (accountNumber !== confirmAccountNumber) return res.status(400).json({ success: false, message: 'The account numbers do not match.' });
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return res.status(400).json({ success: false, message: 'Enter a valid IFSC code.' });
    if (!repaymentStartDate || repaymentStartDate <= new Date(isoDay(new Date()))) {
      return res.status(400).json({ success: false, message: 'Enter a future first repayment date based on the Rule 16 repayment start condition.' });
    }
    const from = app.Status;
    const now = new Date();
    const count = loanRules.pdcCount(app.ApprovedAmount);
    const bankDetails = { BankName: bankName, AccountHolderName: accountHolderName, AccountNumber: accountNumber, IFSC: ifsc };
    app.Status = 'Bank Details Submitted';
    app.SubStatus = 'Waiting for Account Trustee verification';
    app.History = [...(app.History || []), { At: now, By: req.user.name, ByMemberID: req.user.memberID, ByRole: 'Family', Stage: 'Loan disbursement', Action: 'bank details submitted', From: from, To: app.Status, Comment: '' }];
    app.UpdatedAt = now;
    await app.save();
    await LoanDisbursement.findOneAndUpdate(
      { AppID: appId, FamilyID: app.FamilyID },
      { $set: { ApprovedAmount: app.ApprovedAmount, BankDetails: bankDetails, EncryptedBankDetails: '', AccountLast4: accountNumber.slice(-4), PDCRequired: count, RepaymentTermMonths: Number(app.Details?.result?.repayMonths) || loanRules.LOAN_TENURE_MONTHS, RepaymentStartDate: repaymentStartDate, SubmittedAt: now, SubmittedBy: req.user.memberID, TrusteeDecision: '', TrusteeComment: '', VerifiedBy: null, VerifiedByName: '', VerifiedAt: null, SanctionedAt: null, RepaymentDeadline: null, UpdatedAt: now },
        $push: { History: { At: now, By: req.user.name, ByMemberID: req.user.memberID, ByRole: 'Family', Action: 'bank details submitted', Comment: '' } } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    await notifyStaff(['Account Trustee'], { familyId: app.FamilyID, kind: 'bank details submitted', app });
    res.json({ success: true, message: 'Bank details submitted. The Account Trustee will verify them.', PDCRequired: count, ApprovedAmount: app.ApprovedAmount });
  } catch (error) { serverError(res, error); }
});
const reportDay = (value, end = false) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const date = new Date(`${value}T${end ? '23:59:59.999' : '00:00:00.000'}+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
};
const reportPayment = (app) => {
  if (Number(approvedOf(app)) <= 0) return 'none';
  if (Number(app.PaidAmount || 0) >= Number(app.ApprovedAmount || 0)) return 'paid';
  return Number(app.PaidAmount || 0) > 0 ? 'part' : 'unpaid';
};
const reportTab = (app) => {
  if (['Returned for corrections', 'Bank Details Returned'].includes(app.Status)) return 'attention';
  if (['Approved', 'Loan Approved', 'Bank Details Submitted', 'Loan Sanctioned'].includes(app.Status)) return 'approved';
  if (['Paid', 'Rejected', 'Withdrawn'].includes(app.Status)) return 'closed';
  return 'progress';
};

async function matchingApplications(req) {
  const params = req.query || {};
  // Applications is the household's own tracking page for every role. Staff-wide access belongs to Review/Overview APIs.
  const query = { FamilyID: req.user.familyId };
  if (params.type === 'loan') query.Category = 'Education Loan';
  else if (params.type === 'scholarship') query.Category = 'Scholarship';
  const min = params.minAmount === undefined || params.minAmount === '' ? null : Number(params.minAmount);
  const max = params.maxAmount === undefined || params.maxAmount === '' ? null : Number(params.maxAmount);
  if ((min !== null && Number.isFinite(min)) || (max !== null && Number.isFinite(max))) query.AmountRequested = { ...(min !== null && Number.isFinite(min) ? { $gte: Math.max(0, min) } : {}), ...(max !== null && Number.isFinite(max) ? { $lte: Math.max(0, max) } : {}) };
  const now = new Date(); const today = new Date(now.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
  let from = reportDay(params.fromDate); let to = reportDay(params.toDate, true);
  if (params.date === 'today') { from = reportDay(today); to = reportDay(today, true); }
  if (params.date === '7' || params.date === '30') {
    const start = new Date(`${today}T00:00:00+05:30`); start.setDate(start.getDate() - (Number(params.date) - 1));
    from = start; to = reportDay(today, true);
  }
  if (params.date === 'month') { from = reportDay(`${today.slice(0, 7)}-01`); to = reportDay(today, true); }
  if (from || to) query.SubmittedDate = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (/^\d+$/.test(String(params.student || ''))) query.StudentID = Number(params.student);

  let apps = await Application.find(query).sort({ AppID: -1 });
  const familyIds = [...new Set(apps.map((a) => a.FamilyID).filter(Boolean))];
  let homes = await Household.find({ FamilyID: { $in: familyIds } }).select('FamilyID FamilyRef RegisteredByName').lean();
  let people = await FamilyMember.find({ FamilyID: { $in: familyIds }, Relation: 'Self' }).select('FamilyID NameParts Name').lean();
  const homeMap = new Map(homes.map((h) => [h.FamilyID, h]));
  const surnameMap = new Map(people.map((p) => [p.FamilyID, p.NameParts?.Last || p.Name || '']));
  const familyNeedle = String(params.familyName || '').trim().toLocaleLowerCase();
  const needle = String(params.q || '').trim().toLocaleLowerCase();
  const tab = ['all', 'attention', 'progress', 'approved', 'closed'].includes(params.tab) ? params.tab : 'all';
  const paymentState = ['none', 'unpaid', 'part', 'paid'].includes(params.payment) ? params.payment : 'all';
  apps = apps.filter((app) => {
    const home = homeMap.get(app.FamilyID) || {}; const surname = surnameMap.get(app.FamilyID) || '';
    if (familyNeedle && !`${surname} ${home.FamilyRef || ''} ${home.RegisteredByName || ''} ${app.FamilyID}`.toLocaleLowerCase().includes(familyNeedle)) return false;
    if (needle && !`${app.AppUID || ''} ${app.ApplicantName || ''} ${app.FamilyID || ''} ${surname} ${home.FamilyRef || ''} ${home.RegisteredByName || ''}`.toLocaleLowerCase().includes(needle)) return false;
    if (paymentState !== 'all' && reportPayment(app) !== paymentState) return false;
    if (tab !== 'all' && reportTab(app) !== tab) return false;
    return true;
  });
  return { apps, homeMap, surnameMap };
}

// Every application of the signed-in person's household, so a spouse sees what the other spouse sent in
router.get('/', async (req, res) => {
  try {
    const { apps: found } = await matchingApplications(req);
    const uploaded = await ApplicationDocument.find({ AppID: { $in: found.map((a) => a.AppID) } }).select('AppID DocType');
    res.json({ success: true, applications: found.map((a) => ({ ...forFamily(withDocumentCounts(a, uploaded)), PaymentState: reportPayment(a) })) });
  } catch(e) { serverError(res, e); }
});

// Excel export uses the same authenticated scope and filters as the list; request parameters cannot widen family access.
router.get('/export.xlsx', async (req, res) => {
  try {
    const { apps, homeMap, surnameMap } = await matchingApplications(req);
    if (!apps.length) return res.status(404).json({ success: false, message: 'No application records available to export.' });
    const ids = apps.map((a) => a.AppID);
    const payments = await Payment.find({ AppID: { $in: ids }, FamilyID: req.user.familyId }).sort({ PaidOn: 1 }).lean();
    // A loan's money is recorded as transfers, not payments
    const transfers = await LoanFundTransfer.find({ AppID: { $in: ids }, FamilyID: req.user.familyId }).sort({ TransferDate: 1 }).lean();
    const paymentByApp = new Map();
    for (const payment of [...payments, ...transfers.map((t) => ({ AppID: t.AppID, Amount: t.Amount, PaidOn: t.TransferDate }))]) {
      const summary = paymentByApp.get(payment.AppID) || { amount: 0, dates: [] };
      summary.amount += Number(payment.Amount || 0);
      if (payment.PaidOn) summary.dates.push(isoDay(payment.PaidOn));
      paymentByApp.set(payment.AppID, summary);
    }
    const headers = ['Application ID', 'Family ID', 'Family Name', 'Applicant Name', 'Application Type', 'Application Date', 'Requested Amount', 'Approved Amount', 'Application Status', 'Payment Status', 'Payment Amount', 'Payment Date'];
    const rows = [];
    for (const app of apps) {
      const visible = forFamily(app); const home = homeMap.get(app.FamilyID) || {};
      const payment = paymentByApp.get(app.AppID);
      rows.push([
        app.AppUID || '', app.FamilyID || '', surnameMap.get(app.FamilyID) || home.FamilyRef || '', app.ApplicantName || '',
        app.Category === 'Education Loan' ? 'Loan' : app.Category === 'Scholarship' ? 'Scholarship' : app.Category,
        isoDay(app.SubmittedDate), Number(app.AmountRequested || 0),
        Number(visible.ApprovedAmount || 0), app.Status || '', reportPayment(app), payment ? payment.amount : '',
        payment ? payment.dates.join(', ') : '',
      ]);
    }
    const file = await makeXlsx(headers, rows);
    const stamp = isoDay(new Date());
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="Applications_Report_${stamp}.xlsx"`, 'Cache-Control': 'no-store' });
    res.send(file);
  } catch (e) { serverError(res, e); }
});

// ── The half-filled apply form, kept on the server so it follows the family to another device and is not left in
// the browser after signing out. Only the signed-in person's own household reads or changes it.
const DRAFT_STEPS = 4;
const DRAFT_KEYS = 60;
const DRAFT_TEXT = 4000;

// The answers are stored as given, but only as a flat list of short names and plain values, so nothing odd reaches the
// database. They are checked properly when the application is sent.
function cleanDraftAnswers(answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null;
  const entries = Object.entries(answers);
  if (entries.length > DRAFT_KEYS) return null;
  const clean = {};
  for (const [key, value] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(key)) return null;
    const plain = value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))
      || (typeof value === 'string' && value.length <= DRAFT_TEXT);
    if (!plain) return null;
    clean[key] = value;
  }
  return clean;
}

const draftForFamily = (d) => d && ({ Step: d.Step, Answers: d.Answers || {}, SavedByName: d.SavedByName, UpdatedAt: d.UpdatedAt });

router.get('/draft', async (req, res) => {
  try {
    const draft = await ApplicationDraft.findOne({ FamilyID: req.user.familyId });
    res.json({ success: true, draft: draftForFamily(draft) || null });
  } catch(e) { serverError(res, e); }
});

router.put('/draft', async (req, res) => {
  try {
    const step = Number(req.body?.step);
    const answers = cleanDraftAnswers(req.body?.answers);
    if (!Number.isInteger(step) || step < 1 || step > DRAFT_STEPS || !answers) {
      return res.status(400).json({ success: false, message: 'We could not save your answers.' });
    }
    await ApplicationDraft.updateOne(
      { FamilyID: req.user.familyId },
      { $set: { Step: step, Answers: answers, SavedBy: req.user.memberID, SavedByName: req.user.name, UpdatedAt: new Date() } },
      { upsert: true }
    );
    res.json({ success: true });
  } catch(e) { serverError(res, e); }
});

router.delete('/draft', async (req, res) => {
  try {
    await ApplicationDraft.deleteOne({ FamilyID: req.user.familyId });
    res.json({ success: true });
  } catch(e) { serverError(res, e); }
});

// Documents the family has to upload: everything on the list except what is handed in at the office
function requiredDocuments(app) {
  const handIn = app.Details?.handIn || [];
  return (app.Details?.result?.documents || []).filter((name) => !isInPerson(name) && !handIn.includes(name));
}

// Add how many of the required documents have been uploaded (a document counts once, however many files it has)
function withDocumentCounts(app, uploaded) {
  const plain = typeof app.toObject === 'function' ? app.toObject() : app;
  const types = new Set(uploaded.filter((d) => d.AppID === plain.AppID).map((d) => d.DocType));
  const required = requiredDocuments(plain);
  return { ...plain, DocsRequired: required.length, DocsUploaded: required.filter((name) => types.has(name)).length };
}

// What the family may see of an application's history: what happened, when, and who decided (name and role, so the
// family can open their profile). The reason is shown when it was sent back, not approved or withdrawn; the notes
// staff make when approving stay inside the office.
const ROLE_TITLE = { Family: 'You', Verifier: 'Verifier', Committee: 'Committee member', 'Education Committee Member': 'Education Committee Member', 'Account Committee Member': 'Account Committee Member', Trustee: 'Trustee / Treasurer', 'Education Trustee': 'Education Trustee', 'Account Trustee': 'Account Trustee', Admin: 'Administrator' };
const { REASON_ACTIONS } = require('../workflow');
// The figure is the family's only once the application is approved. Until then they are not shown what has been approved
// at any stage, or what the policy allows or how it was worked out (those are for the committee and the Trustee).
const FIGURE_SHOWN = ['Approved', 'Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned', 'Paid'];
// The reviewers' notes, once it is decided (when it is sent back, the reason is shown on its own, as the Remarks)
const NOTES_SHOWN = ['Approved', 'Paid', 'Rejected'];
function forFamily(app) {
  const plain = typeof app.toObject === 'function' ? app.toObject() : app;
  const decided = FIGURE_SHOWN.includes(plain.Status);
  const result = plain.Details?.result || {};
  // Which staff member is working on it stays inside the office
  const { HeldBy, HeldByName, HeldSince, HeldActiveAt, ReleaseWarnedAt, Previous, ...rest } = plain;
  // The reviewers' notes reach the family once it is decided, never while it still moves between stages or is sent
  // back: a Committee note can name an amount the Trustee has not decided yet (owner, 19 Dec 2026)
  const notesShown = NOTES_SHOWN.includes(plain.Status);
  return {
    ...rest,
    CommitteeRemarks: notesShown ? plain.CommitteeRemarks || '' : '',
    TrusteeRemarks: notesShown ? plain.TrusteeRemarks || '' : '',
    ApprovedAmount: decided ? plain.ApprovedAmount : 0,
    // The answers (to correct them) and the document list stay; the policy result is cut down to what the family may know
    Details: plain.Details && {
      answers: plain.Details.answers,
      handIn: plain.Details.handIn,
      result: { documents: result.documents, documentItems: result.documentItems, eligible: result.eligible, loanOnly: result.loanOnly, errors: result.errors, warnings: result.warnings },
    },
    History: (plain.History || []).map((h) => {
      const family = h.ByRole === 'Family';
      return {
        At: h.At,
        By: family ? 'You' : h.By,
        ByMemberID: family ? undefined : h.ByMemberID, // lets the family open the profile of staff, never of themselves
        ByRole: h.ByRole,
        RoleTitle: ROLE_TITLE[h.ByRole] || 'Office',
        Stage: h.Stage,
        Action: h.Action,
        From: h.From,
        To: h.To,
        PreviousStatus: h.PreviousStatus,
        NewStatus: h.NewStatus,
        Amount: decided ? h.Amount : undefined,
        PreviousAmount: decided ? h.PreviousAmount : undefined,
        NewAmount: decided ? h.NewAmount : undefined,
        RequestedDocuments: Array.isArray(h.RequestedDocuments) ? h.RequestedDocuments : undefined,
        Comment: REASON_ACTIONS.includes(h.Action) ? h.Comment : '',
      };
    }),
  };
}

const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// What the family still has to do before sending it in again, by what the office asked for (owner, 19 Dec 2026). Counted
// from when it was sent back, so documents uploaded the first time do not count: asked-for documents are each uploaded
// again; a problem with a document needs a new upload or a short explanation; a question needs an answer. '' when ready.
// The family's page works out the same (frontend/src/utils/applications.js, resendNeeds).
const MIN_EXPLANATION = 10;
function sentBackAt(app) {
  const entry = [...(app.History || [])].reverse().find((h) => h.To === 'Returned for corrections' && h.ByRole !== 'Family');
  return entry?.At ? new Date(entry.At).getTime() : 0;
}
// Did the family change an answer while it was sent back? The first change keeps a copy of what was sent (Previous).
function answersChanged(app) {
  const before = app.Previous;
  if (!before) return false;
  const pick = (a) => JSON.stringify([a.Category, a.CourseName, a.InstitutionName, a.MarksPercent, a.AmountRequested, a.Details?.answers || {}]);
  return pick(before) !== pick(app);
}
function stillToDo(app, uploaded, explanation) {
  const since = sentBackAt(app);
  const fresh = uploaded.filter((d) => d.UploadedAt && new Date(d.UploadedAt).getTime() > since);
  const explained = explanation.length >= MIN_EXPLANATION;
  if (app.SubStatus === 'Missing Documents') {
    // Only what can be uploaded: a document handed in at the office is checked there
    const uploadable = new Set(requiredDocuments(app));
    const waiting = (app.MissingDocs || []).filter((name) => uploadable.has(name) && !fresh.some((d) => d.DocType === name));
    if (waiting.length > 0) return `Please upload ${waiting.join(', ')} again before sending it in. The office asked for ${waiting.length === 1 ? 'it' : 'them'}.`;
  }
  if (app.SubStatus === 'Document Discrepancy' && fresh.length === 0 && !explained) {
    return 'Please upload a corrected document, or explain the problem in a few words, before sending it in again.';
  }
  if (app.SubStatus === 'Clarification Requested' && !explained) {
    return 'Please answer the office’s question in a few words before sending it in again.';
  }
  return '';
}

const LEGACY_STEPS = ['Document check', 'Committee review', 'Financial approval', 'Disbursement'];
const STEPS = ['Document check', 'Education Committee review', 'Education Trustee review', 'Account Committee review', 'Account Trustee final approval'];
const V2_ROLES = ['Verifier', 'Education Committee Member', 'Education Trustee', 'Account Committee Member', 'Account Trustee'];

// Checks the student and works out the result and the amount, on the server, from the answers given.
// Used when an application is sent in and when a returned application is corrected.
// `sentOn`: when correcting a sent-back application, the day it was first sent (Rule 4's 15 days count to that day)
async function computeApplication(body, familyId, { sentOn = null } = {}) {
  const { studentId, category, answers, requestedAmount } = body;

  // The student must be someone in the caller's own household
  const student = await FamilyMember.findOne({ FamilyMemberID: parseInt(studentId), FamilyID: familyId });
  if (!student) return { error: { status: 400, message: 'Please choose a student from your family.' } };
  // A child's details are used only with a parent's or guardian's consent (spec P21)
  if (!isAdult(student.DOB, student.Relation) && !student.GuardianConsent?.At) {
    return { error: { status: 400, message: `Please open ${student.Name} in the Family Hub and confirm you are their parent or guardian first.` } };
  }

  // Work out the result on the server, so it never depends on what the browser says it is
  const input = { ...cleanInput(answers), appType: category === 'Loan' ? 'Loan' : 'Scholarship' };
  const loanLevel = input.eduLevel === 'pg' || input.eduLevel === 'professional';
  if (input.appType === 'Loan') {
    const missingMoney = (key) => answers?.[key] === undefined || answers?.[key] === null || String(answers[key]).trim() === '';
    if (missingMoney('tuitionFees')) return { error: { status: 400, message: 'Please enter the tuition fees, or enter 0 if there are none.' } };
    if ((input.eduLevel === 'std1to8' || input.eduLevel === 'std9to12') && missingMoney('eligibleExpenses')) {
      return { error: { status: 400, message: 'Please enter the eligible school costs, or enter 0 if there are none.' } };
    }
    if (['diploma', 'graduation', 'pg'].includes(input.eduLevel) && missingMoney('parentContrib')) {
      return { error: { status: 400, message: 'Please enter the family contribution amount.' } };
    }
    const asksHostel = input.eduLevel && (input.eduLevel !== 'std1to8' || Number(input.currentStd) >= 7);
    if (asksHostel && typeof answers?.studyingRemote !== 'boolean') return { error: { status: 400, message: 'Please say whether the student lives away from home to study.' } };
    if (asksHostel && answers.studyingRemote && (missingMoney('hostelMonths') || missingMoney('hostelMonthlyCost'))) {
      return { error: { status: 400, message: 'Please enter the number of months and monthly accommodation cost, or enter 0 if there is no cost.' } };
    }
    if (typeof answers?.feesPaid !== 'boolean') return { error: { status: 400, message: 'Please say whether the fees have already been paid.' } };
    if (answers.feesPaid && missingMoney('feePaymentDate')) return { error: { status: 400, message: 'Please enter the date the fees were paid.' } };
    for (const key of ['fatherMonthlyIncome', 'motherMonthlyIncome', 'otherMonthlyIncome']) {
      if (answers?.[key] === undefined || answers?.[key] === null || String(answers[key]).trim() === '') {
        return { error: { status: 400, message: 'Please complete all family income and household-count answers. Enter 0 where there is none.' } };
      }
    }
    if (!input.fatherOccupation || !input.motherOccupation) {
      return { error: { status: 400, message: 'Please choose the occupations for both parents.' } };
    }
    const monthlyIncome = input.fatherMonthlyIncome + input.motherMonthlyIncome + input.otherMonthlyIncome;
    if (monthlyIncome < 75000) {
      if (typeof answers?.isMetroCity !== 'boolean') return { error: { status: 400, message: 'Please say whether the family lives in a big city.' } };
      const propertyThreshold = answers.isMetroCity ? 75000 : 50000;
      if (monthlyIncome < propertyThreshold && ['ownsFourWheeler', 'ownsHouseProperty', 'bigAgriculture'].some((key) => typeof answers?.[key] !== 'boolean')) {
        return { error: { status: 400, message: 'Please answer all family property and farming questions.' } };
      }
    }
  }
  if (!(input.totalExpenses > 0)) return { error: { status: 400, message: 'Please enter the total yearly costs.' } };
  if (input.tuitionFees > input.totalExpenses) return { error: { status: 400, message: 'The tuition fees are part of the total costs, so they cannot be more than the total.' } };
  // Post-graduation is loan only, so the reason is asked only for a scholarship (spec §5.3)
  if (input.appType === 'Scholarship' && input.eduLevel !== 'pg' && !input.reason) {
    return { error: { status: 400, message: 'Please say how this scholarship will help.' } };
  }
  // What the family's own costs still need: costs, less what it pays and other scholarships, plus any hostel allowance.
  // The policy amount is the committee's to weigh, so it is not used here.
  const probe = checkPolicy({ ...input, requestedAmount: 0 }, { sentOn });
  // A loan is for PG/professional courses, or at any level when Rule 15 applies (income above ₹20 lakh a year and
  // costs up to ₹5 lakh). Other levels are refused on the server.
  if (input.appType === 'Loan' && !loanLevel && !probe.loanOnly && !probe.rule15LoanOnly) {
    return { error: { status: 400, message: 'Loan is not available for this education level under the current policy.' } };
  }
  // Mandatory policy rules (Rule 4 deadline, Rule 5 term, Rule 7A costs, Rule 7B(i) parent share, Rule 14 answers,
  // Rule 15 high income) are checked first, so the family is told the real reason and cannot bypass them.
  if (probe.errors.length > 0) {
    return { error: { status: 400, message: probe.errors[0] } };
  }
  const stillNeeded = (probe.netExpenses || 0) + (probe.hostelAmount || 0);
  // If the policy probe identifies the application as loan-only, treat it as a loan.
  // Otherwise, follow the category selected by the applicant.
  const isLoan = probe.loanOnly || input.appType === 'Loan';
  let amount;
  if (isLoan) {
    // A loan is paid back, so the family says how much it wants to borrow, up to what its costs still need
    const asked = Math.round(Math.max(parseFloat(requestedAmount) || 0, 0));
    if (!(asked > 0)) return { error: { status: 400, message: 'Please enter how much you want to borrow.' } };
    if (probe.loanOnly && asked > probe.loanMax) { // Rule 7C
      return { error: { status: 400, message: `Post-graduation and professional loans are at most ₹${probe.loanMax.toLocaleString('en-IN')} a year.` } };
    }
    if (asked > stillNeeded) {
      return { error: { status: 400, message: `The amount cannot be more than the costs still to be covered (₹${stillNeeded.toLocaleString('en-IN')}).` } };
    }
    amount = asked;
  } else {
    // A scholarship: the family does not name an amount (owner, 23 Nov 2026; spec §5.3). It asks for what its costs still
    // need, and the committee decides how much to give, never more than that. Anything the browser sends is ignored.
    if (!(stillNeeded > 0)) {
      return { error: { status: 400, message: 'Your costs are already covered by what your family pays and other scholarships, so there is nothing left to ask for.' } };
    }
    amount = stillNeeded;
  }
  const result = checkPolicy({ ...input, requestedAmount: amount }, { sentOn });
  // Mandatory policy rules (Rule 4 deadline, Rule 5 term, Rule 7A costs, Rule 7B(i) parent share, Rule 14 answers,
  // Rule 15 high income) are checked on the server and cannot be bypassed by sending the request directly.
  if (result.errors.length > 0) {
    return { error: { status: 400, message: result.errors[0] } };
  }
  return { student, input, amount, result, isLoan };
}

// The application and its documents are sent together, in one request, and are locked from then on.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: MAX_PER_APPLICATION, fields: 4 } });
const readSubmission = (req, res, next) => {
  upload.array('files', MAX_PER_APPLICATION)(req, res, (err) => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'One of the files is larger than 5 MB.' : 'We could not read the files.';
    res.status(400).json({ success: false, message });
  });
};

router.post('/submit', readSubmission, async (req, res) => {
  const savedKeys = [];
  let appId = null;
  try {
    let body;
    try { body = JSON.parse(req.body.payload); } catch { body = null; }
    if (!body || typeof body !== 'object') return res.status(400).json({ success: false, message: 'Invalid request' });
    // Only an accepted household gets this far; it must also say again that everyone is listed (spec R55)
    if (body.allListed !== true) {
      return res.status(400).json({ success: false, message: 'Please tick the box to say everyone who lives in your home is listed.' });
    }
    // Each application has its own agreement to the privacy notice (spec P22)
    if (body.agreeNotice !== true) {
      return res.status(400).json({ success: false, message: 'Please tick the box to agree to the Mandal using these details, as the privacy notice says.' });
    }
    // Once every 12 months the family confirms its details are still correct before sending (spec R14)
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    if (isCheckDue(household)) {
      return res.status(409).json({ success: false, code: 'DETAILS_CHECK_DUE', message: 'Please check your family’s details are still correct before sending. Your form is saved.' });
    }
    const { courseName, institutionName, remarks } = body;
    const files = req.files || [];
    const docTypes = Array.isArray(body.docTypes) ? body.docTypes : [];

    const worked = await computeApplication(body, req.user.familyId);
    if (worked.error) return res.status(worked.error.status).json({ success: false, message: worked.error.message });
    const { student, input, amount, result, isLoan } = worked;

    // Documents: every one on the list must be uploaded, or marked to be handed in at the office
    const uploadable = result.documents.filter((name) => !isInPerson(name));
    const handIn = [...new Set(Array.isArray(body.handIn) ? body.handIn : [])].filter((name) => uploadable.includes(name));
    if (docTypes.length !== files.length || docTypes.some((t) => !uploadable.includes(t))) {
      return res.status(400).json({ success: false, message: 'Some documents are not on the list for this application.' });
    }
    const missing = uploadable.filter((name) => !docTypes.includes(name) && !handIn.includes(name));
    if (missing.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Please add every document, or choose to hand it in at the office. Still missing: ${missing.join(', ')}.`,
      });
    }
    const types = files.map((file) => sniffType(file.buffer));
    if (types.some((t) => !t)) {
      return res.status(400).json({ success: false, message: 'Please upload PDF, JPG or PNG files only.' });
    }
    if (uploadable.some((name) => docTypes.filter((t) => t === name).length > MAX_PER_TYPE)) {
      return res.status(400).json({ success: false, message: `You can add up to ${MAX_PER_TYPE} files for each document.` });
    }
    if (files.length > 0 && !storage.isConfigured()) {
      return res.status(503).json({ success: false, message: 'Document upload is not set up yet. Please try again later.' });
    }

    appId = await getNextSequence('appId');
    const appUid = 'APP-' + String(new Date().getFullYear()).slice(2) + '-' + String(appId).padStart(4, '0');

    // Save the files first; if anything fails below, they are removed again
    const stored = [];
    for (let i = 0; i < files.length; i += 1) {
      const key = storage.newKey(appId, types[i].ext);
      await storage.save(key, files[i].buffer);
      savedKeys.push(key);
      stored.push({ key, type: types[i], file: files[i], docType: docTypes[i] });
    }

    const app = await Application.create({
      AppID: appId,
      AppUID: appUid,
      MemberID: req.user.memberID,
      FamilyID: req.user.familyId,
      StudentID: student.FamilyMemberID,
      ApplicantName: student.Name,
      Category: isLoan ? 'Education Loan' : 'Scholarship',
      AcademicYear: currentAcademicYear(),
      CourseName: text(courseName),
      InstitutionName: text(institutionName),
      MarksPercent: input.lastResultPct,
      AmountRequested: amount,
      ApprovedAmount: 0,
      Status: 'Submitted',
      CurrentStep: 1,
      WorkflowVersion: 2,
      AssignedRole: 'Verifier',
      Remarks: text(remarks, 500),
      Details: { answers: input, result, handIn },
      Consent: { ByMemberID: req.user.memberID, ByName: req.user.name, At: new Date(), Version: NOTICE_VERSION },
      History: [{ At: new Date(), By: req.user.name, ByMemberID: req.user.memberID, ByRole: 'Family', Stage: 'Submitted', Action: 'submitted', From: '', To: 'Submitted' }]
    });

    for (const item of stored) {
      await ApplicationDocument.create({
        DocID: await getNextSequence('documentId'),
        AppID: appId,
        FamilyID: req.user.familyId,
        DocType: item.docType,
        FileName: String(item.file.originalname || 'document').slice(0, 120),
        StorageKey: item.key,
        MimeType: item.type.mime,
        Size: item.file.size,
        UploadedBy: req.user.memberID,
      });
    }

    await WorkflowStep.insertMany(STEPS.map((name, i) => ({
      AppID: appId, StepNumber: i + 1, StepName: name, Status: i === 0 ? 'In Progress' : 'Pending',
    })));

    // The half-filled form is no longer needed (a failure here must not undo the application)
    await ApplicationDraft.deleteOne({ FamilyID: req.user.familyId }).catch(() => {});
    // The Verifiers have new work
    await notifyStaff(['Verifier'], { familyId: app.FamilyID, kind: 'new application', app });

    res.json({ success: true, application: forFamily(app), message: `Application ${appUid} submitted successfully!` });
  } catch(e) {
    // Leave nothing half-made behind
    await Promise.all(savedKeys.map((key) => storage.remove(key).catch(() => {})));
    if (appId !== null) {
      await Application.deleteOne({ AppID: appId }).catch(() => {});
      await ApplicationDocument.deleteMany({ AppID: appId }).catch(() => {});
      await WorkflowStep.deleteMany({ AppID: appId }).catch(() => {});
    }
    serverError(res, e);
  }
});

// After the office sends an application back, the family fixes it and sends it in again
router.post('/:id/resubmit', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID !== req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    if (app.Status !== 'Returned for corrections') {
      return res.status(409).json({ success: false, message: 'This application has not been sent back to you.' });
    }
    const uploaded = await ApplicationDocument.find({ AppID: appId }).select('AppID DocType UploadedAt');
    const have = new Set(uploaded.map((d) => d.DocType));
    const missing = requiredDocuments(app).filter((name) => !have.has(name));
    if (missing.length > 0) {
      return res.status(400).json({ success: false, message: `Please add every document first. Still missing: ${missing.join(', ')}.` });
    }

    const clarification = text(req.body?.clarification, 1000);
    const notReady = stillToDo(app, uploaded, clarification);
    if (notReady) return res.status(400).json({ success: false, message: notReady });

    const { STAGE_ROLE } = require('../workflow');
    // Where it goes next (owner, 19 Dec 2026; spec Q15): straight back to the stage that sent it back only when nothing
    // the office relies on changed. A new document, or a changed answer, starts it again at Document check, so the
    // Verifier checks the documents and the Committee looks at the figures again.
    const since = sentBackAt(app);
    const newDocuments = uploaded.some((d) => d.UploadedAt && new Date(d.UploadedAt).getTime() > since);
    const changed = newDocuments || answersChanged(app);
    const resumable = app.WorkflowVersion === 2 ? [2, 3, 4, 5].includes(app.ReturnToStep) : [2, 3].includes(app.ReturnToStep);
    const targetStep = !changed && resumable ? app.ReturnToStep : 1;
    const nextStatus = targetStep === 1 ? 'Submitted' : 'In Review';
    const nextRole = STAGE_ROLE[targetStep] || 'Verifier';

    const from = app.Status;
    app.Status = nextStatus;
    app.SubStatus = 'Resubmitted after corrections';
    app.CurrentStep = targetStep;
    app.AssignedRole = app.WorkflowVersion === 2 ? V2_ROLES[targetStep - 1] : STAGE_ROLE[targetStep];
    app.ReturnToStep = null;
    app.MissingDocs = [];
    app.History = [
      ...(app.History || []),
      {
        At: new Date(),
        By: req.user.name,
        ByMemberID: req.user.memberID,
        ByRole: 'Family',
        Stage: (app.WorkflowVersion === 2 ? STEPS : LEGACY_STEPS)[targetStep - 1] || 'Submitted',
        Action: 'sent in again',
        From: from,
        To: nextStatus,
        PreviousStatus: from,
        NewStatus: nextStatus,
        ...(clarification ? { Comment: clarification } : {}),
      },
    ];
    app.UpdatedAt = new Date();
    await app.save();
    await WorkflowStep.updateMany({ AppID: appId, StepNumber: { $gt: targetStep } }, { Status: 'Pending' });
    await WorkflowStep.updateOne({ AppID: appId, StepNumber: targetStep }, { Status: 'In Progress', Comments: '' });
    await notifyStaff([app.WorkflowVersion === 2 ? app.AssignedRole : nextRole], { familyId: app.FamilyID, kind: 'sent in again', app });

    res.json({
      success: true,
      application: forFamily(app),
      message: targetStep === 1 && changed
        ? 'Application sent in again. As documents or answers changed, the office checks it again from the start.'
        : 'Application sent in again.',
    });
  } catch(e) { serverError(res, e); }
});

// Student/family responds to a Trustee's proposed amount revision (spec: consent required before final approval)
router.post('/:id/revision-consent', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    const decision = req.body?.decision;
    if (!['accept', 'decline'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Please choose whether to accept or decline the revised amount.' });
    }
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID !== req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    if (app.RevisionConsentStatus !== 'Pending' || !(app.RevisedAmount > 0)) {
      return res.status(409).json({ success: false, message: 'There is no pending amount revision on this application.' });
    }
    const comment = text(req.body?.remarks, 500);
    app.RevisionConsentStatus = decision === 'accept' ? 'Accepted' : 'Declined';
    app.SubStatus = decision === 'accept' ? 'Revised amount accepted by student' : 'Revised amount declined by student';
    app.History = [
      ...(app.History || []),
      {
        At: new Date(),
        By: req.user.name,
        ByMemberID: req.user.memberID,
        ByRole: 'Family',
        Stage: 'Financial approval',
        Action: decision === 'accept' ? 'revision accepted' : 'revision declined',
        From: app.Status,
        To: app.Status,
        PreviousAmount: app.AmountRequested,
        NewAmount: app.RevisedAmount,
        Comment: comment || (decision === 'accept' ? `Accepted revised amount ₹${app.RevisedAmount}` : `Declined revised amount ₹${app.RevisedAmount}`),
      },
    ];
    app.UpdatedAt = new Date();
    await app.save();
    await notifyStaff(['Trustee'], { familyId: app.FamilyID, kind: 'revision consent', app, detail: decision });
    res.json({
      success: true,
      application: forFamily(app),
      message: decision === 'accept' ? 'Revised amount accepted. The Trustee can now complete final approval.' : 'Revised amount declined. The Trustee has been notified.',
    });
  } catch (e) { serverError(res, e); }
});

// The family can withdraw an application that has not been decided yet. It cannot be reopened; a new one is made instead.
const WITHDRAWABLE = ['Submitted', 'In Review', 'Returned for corrections'];
router.post('/:id/withdraw', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID !== req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    if (!WITHDRAWABLE.includes(app.Status)) {
      return res.status(409).json({ success: false, message: 'This application has been decided or closed, so it cannot be withdrawn.' });
    }

    const reason = text(req.body?.reason, 300);
    const from = app.Status;
    app.Status = 'Withdrawn';
    app.History = [...(app.History || []), { At: new Date(), By: req.user.name, ByMemberID: req.user.memberID, ByRole: 'Family', Stage: (app.WorkflowVersion === 2 ? STEPS : LEGACY_STEPS)[app.CurrentStep - 1] || '', Action: 'withdrawn', From: from, To: 'Withdrawn', Comment: reason }];
    app.UpdatedAt = new Date();
    await app.save();
    await WorkflowStep.updateOne({ AppID: appId, StepNumber: app.CurrentStep }, { Status: 'Withdrawn', Comments: reason });

    res.json({ success: true, application: forFamily(app), message: 'Application withdrawn.' });
  } catch(e) { serverError(res, e); }
});

// While the office has sent an application back, the family can correct the answers as well as the documents.
// The student cannot be changed. The result, the amount and the document list are worked out again.
router.put('/:id/answers', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID !== req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    if (app.Status !== 'Returned for corrections') {
      return res.status(409).json({ success: false, message: 'This application has been sent to the office, so it cannot be changed.' });
    }

    // Rule 4 counts to the day it was first sent, so the office's review time never makes a family late (owner, 19 Dec 2026)
    const worked = await computeApplication({ ...req.body, studentId: app.StudentID }, req.user.familyId, { sentOn: app.SubmittedDate });
    if (worked.error) return res.status(worked.error.status).json({ success: false, message: worked.error.message });
    const { input, amount, result, isLoan } = worked;

    // Documents the family chose to hand in stay that way only if they are still on the list
    const uploadable = result.documents.filter((name) => !isInPerson(name));
    const handIn = (app.Details?.handIn || []).filter((name) => uploadable.includes(name));

    // The first change after it was sent back keeps a copy of what was sent in, so staff can see what changed (spec R8)
    if (!app.Previous) {
      app.Previous = {
        Category: app.Category, CourseName: app.CourseName, InstitutionName: app.InstitutionName,
        MarksPercent: app.MarksPercent, AmountRequested: app.AmountRequested, Details: app.Details, At: new Date(),
      };
      app.markModified?.('Previous');
    }
    app.Category = isLoan ? 'Education Loan' : 'Scholarship';
    app.CourseName = text(req.body.courseName);
    app.InstitutionName = text(req.body.institutionName);
    app.MarksPercent = input.lastResultPct;
    app.AmountRequested = amount;
    app.Details = { answers: input, result, handIn };
    app.markModified?.('Details');
    app.UpdatedAt = new Date();
    await app.save();

    res.json({ success: true, application: forFamily(app), message: 'Your changes are saved.' });
  } catch(e) { serverError(res, e); }
});

// The profile of someone who decided on this family's applications: who they are, and what they decided for this family.
// A family can open only the profile of a person who acted on one of its own applications. There is no staff directory,
// and no personal contact details: questions go to the Mandal office.
router.get('/:id/people/:memberId', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    const memberId = parseInt(req.params.memberId);
    if (Number.isNaN(appId) || Number.isNaN(memberId)) return res.status(400).json({ success: false, message: 'Invalid request' });
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID !== req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    const family = await Application.find({ FamilyID: req.user.familyId }).sort({ AppID: -1 });
    const decisions = [];
    for (const a of family) {
      for (const h of a.History || []) {
        if (h.ByMemberID === memberId && h.ByRole !== 'Family') {
          decisions.push({
            AppID: a.AppID, AppUID: a.AppUID, ApplicantName: a.ApplicantName, Category: a.Category,
            Stage: h.Stage, Action: h.Action, At: h.At, Amount: h.Amount,
            Comment: REASON_ACTIONS.includes(h.Action) ? h.Comment : '',
          });
        }
      }
    }
    if (decisions.length === 0) return res.status(404).json({ success: false, message: 'Person not found' });
    decisions.sort((x, y) => new Date(y.At) - new Date(x.At));

    const latest = (family.flatMap((a) => a.History || []).filter((h) => h.ByMemberID === memberId).pop()) || {};
    const person = await Member.findOne({ MemberID: memberId }).select('Name Designation');
    res.json({
      success: true,
      person: {
        MemberID: memberId,
        Name: (person && person.Name) || latest.By || 'Mandal office',
        RoleTitle: ROLE_TITLE[latest.ByRole] || 'Office',
        Designation: (person && person.Designation) || '',
      },
      decisions,
    });
  } catch(e) { serverError(res, e); }
});

// One application, for its own page
router.get('/:id', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    // Only the family's own. Staff see an application through the review page, which shows them less (never the income).
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID !== req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    const uploaded = await ApplicationDocument.find({ AppID: appId }).select('AppID DocType');
    // The family sees each payment made on its own application
    const paid = await Payment.find({ AppID: appId, FamilyID: req.user.familyId }).sort({ PaymentID: 1 });
    res.json({
      success: true,
      application: forFamily(withDocumentCounts(app, uploaded)),
      payments: paid.map((p) => ({ PaymentID: p.PaymentID, Amount: p.Amount, PaidOn: p.PaidOn, Method: p.Method, PaidTo: p.PaidTo, Reference: p.Reference })),
    });
  } catch(e) { serverError(res, e); }
});

module.exports = router;
module.exports.forFamily = forFamily; // also used for the family's own data download (routes/family.js)
