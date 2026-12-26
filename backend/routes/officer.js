// routes/officer.js — The staff side: work queue, one application, and decisions
// Staff only (checked where this router is mounted). Each role acts only at its own stage (see workflow.js),
// and never on an application from its own household.
const express = require('express');
const multer = require('multer');
const router  = express.Router();
const { assignReference } = require('../familyRef');
const { lastChecked } = require('../detailsCheck');
const { limitOf, overLimit: postsOverLimit } = require('../committee');
// Everyone who says they hold a committee post, to find posts claimed by too many people
const committeeOverLimit = async () => postsOverLimit((await FamilyMember.find({ BpmCommittee: true })).filter((p) => p.BpmCommittee === true));
const { MoveRequest, Application, ApplicationDocument, WorkflowStep, Household, FamilyMember, Member, Payment, LoanDisbursement, LoanFundTransfer, NoteRead, TeamMessage, AuditLog, getNextSequence } = require('../models');
const { isAdult, isStudent } = require('../people');
const { isInPerson, POLICY } = require('./eligibility');
const { RETURNED, V2_STAGE_ROLE, V2_STAGE_NAMES, roleWaitedFor, afterApproval, viewFor, historyFor, changesFor } = require('../workflow');
const { getSetting, APPROVAL_THRESHOLD, STAGE_DAYS } = require('../settings');
const { remainingFor, budgetSummary, APPROVED_STATUSES, approvedOf, stillToPay } = require('../budget');
const { STAFF_ROLES, COMMITTEE_ROLES, TRUSTEE_ROLES, isCommittee, isTrustee, isAdmin, canReviewStage } = require('../roles');
const mailer = require('../mailer');
const loanDisbursement = require('../loanDisbursement');
const storage = require('../storage');
const { MAX_BYTES, sniffType } = require('../documentRules');
const limits = require('../middleware/limits');
const { serverError } = require('../serverError');
const { isoDay } = require('../csv'); // the date in India
const H = require('../holds');
const { notifyApplicant, notifyFamily, notifyStaff } = require('../notices');
const R = require('../recheck');
const { looksSame, sameElsewhere } = require('../duplicates');
const numbers = require('../numbers');
const { presenceOf, statusFrom, statusOf } = require('../presence');
const familyRoutes = require('./family');
// Staff work on applications stops too while applications are closed (spec R18a); family checks carry on
router.use(['/applications', '/loan-disbursements'], require('../middleware/applicationsOpen'));
const loanReceiptUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 10 } });

const LEGACY_STEP_NAMES = ['Document check', 'Committee review', 'Financial approval', 'Disbursement'];
const STEP_NAMES = V2_STAGE_NAMES;
const PAYMENT_METHODS = ['Bank transfer', 'Cheque'];
const portalLoginUrl = () => `${(process.env.PORTAL_URL || process.env.FRONTEND_URL || 'https://bpmportal-frontend.vercel.app').replace(/\/$/, '')}/login`;
const htmlText = (value) => String(value || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function sendLoanEmailOnce(app, kind) {
  const isApproval = kind === 'approval';
  const statusField = isApproval ? 'LoanApprovalEmailStatus' : 'LoanSanctionEmailStatus';
  const dateField = isApproval ? 'LoanApprovalEmailAt' : 'LoanSanctionEmailAt';
  const now = new Date();
  const claimed = await Application.findOneAndUpdate(
    { AppID: app.AppID, [statusField]: { $nin: ['sending', 'sent', 'not_configured'] } },
    { $set: { [statusField]: 'sending', [dateField]: now } },
    { new: true },
  );
  if (!claimed) return;
  const member = await Member.findOne({ MemberID: app.MemberID }).select('Name Email');
  if (!member?.Email) {
    await Application.updateOne({ AppID: app.AppID }, { $set: { [statusField]: 'not_configured', [dateField]: now } });
    return;
  }
  const name = String(member.Name || app.ApplicantName || 'Applicant').trim();
  const url = portalLoginUrl();
  const approved = isApproval;
  const subject = approved ? 'Your Loan Application Has Been Approved – Bharapar SETU' : 'Your Education Loan Has Been Sanctioned – Bharapar SETU';
  const body = approved
    ? `Your loan application ${app.AppUID} has been approved for ₹${Number(app.ApprovedAmount || 0).toLocaleString('en-IN')}. Please log in to Bharapar SETU and submit your bank details to proceed. The Account Trustee will verify the details before sanction.`
    : `Your education loan application ${app.AppUID} has been sanctioned. This confirms the sanction only; it does not mean funds have been transferred. Please log in to Bharapar SETU to view your repayment information.`;
  try {
    const sent = await mailer.sendMail({
      to: member.Email,
      subject,
      text: `Dear ${name},\n\n${body}\n\nSign in securely: ${url}\n\nThank you,\nBharapar SETU Team`,
      html: `<p>Dear ${htmlText(name)},</p><p>${htmlText(body)}</p><p><a href="${htmlText(url)}">Log in to Bharapar SETU</a></p><p>Thank you,<br>Bharapar SETU Team</p>`,
    });
    const emailStatus = String(sent?.messageId || '').startsWith('console-') ? 'not_configured' : 'sent';
    await Application.updateOne({ AppID: app.AppID }, { $set: { [statusField]: emailStatus, [dateField]: now } });
  } catch (error) {
    await Application.updateOne({ AppID: app.AppID }, { $set: { [statusField]: 'failed', [dateField]: now } });
    console.error('Loan email failed:', error?.code || error?.name || 'Error');
  }
}

// Final approval and completed disbursement emails use an atomic per-event claim. The registered portal account must
// belong to the same family as the application. Email errors are retained for an Administrator and never undo a save.
async function sendFinalLoanEmailOnce(app, kind, summary = null) {
  const prefix = kind === 'approval' ? 'LoanApproval' : 'LoanDisbursement';
  const statusField = `${prefix}EmailStatus`;
  const dateField = `${prefix}EmailAt`;
  const errorField = `${prefix}EmailError`;
  const now = new Date();
  let claimed;
  try {
    claimed = await Application.findOneAndUpdate(
      { AppID: app.AppID, [statusField]: { $nin: ['sending', 'sent'] } },
      { $set: { [statusField]: 'sending', [dateField]: now, [errorField]: '' } },
      { new: true },
    );
  } catch (error) {
    console.error(`Could not claim ${kind} email for ${app.AppUID}: ${error?.code || error?.name || 'Database error'}`);
    return { status: 'failed' };
  }
  if (!claimed) return { status: 'already sent or in progress' };

  const saveFailure = async (message, status = 'failed') => {
    try { await Application.updateOne({ AppID: app.AppID }, { $set: { [statusField]: status, [dateField]: now, [errorField]: String(message).slice(0, 500) } }); }
    catch (error) { console.error(`Could not save ${kind} email failure for ${app.AppUID}: ${error?.code || error?.name || 'Database error'}`); }
  };
  try {
    const member = await Member.findOne({ MemberID: app.MemberID, FamilyID: app.FamilyID }).select('Name Email');
    const email = String(member?.Email || '').trim().toLowerCase();
    if (!member || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const failure = 'The application family member has no valid registered email address.';
      await saveFailure(failure);
      console.error(`Final loan email recipient unavailable for ${app.AppUID}.`);
      return { status: 'failed', error: failure };
    }

    const amount = `₹${Number(app.ApprovedAmount || 0).toLocaleString('en-IN')}`;
    let subject;
    let body;
    if (kind === 'approval') {
      subject = 'Your Loan Application Has Received Final Approval – Bharapar SETU';
      body = `Your loan application ${app.AppUID} has received final approval from the Account Trustee for ${amount}. Next, submit your bank details. The Account Trustee will verify the bank details and PDC requirements before loan disbursement.`;
    } else {
      const total = `₹${Number(summary?.total || app.ApprovedAmount || 0).toLocaleString('en-IN')}`;
      const date = summary?.date ? new Date(summary.date).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN');
      const references = (summary?.references || []).join(', ') || 'recorded in Bharapar SETU';
      subject = 'Your Loan Amount Has Been Successfully Disbursed – Bharapar SETU';
      body = `The full sanctioned amount for loan ${app.AppUID} (${amount}) has been successfully disbursed. Total transferred: ${total}. Final disbursement date: ${date}. Transaction reference(s): ${references}.`;
    }
    const url = portalLoginUrl();
    let result;
    try {
      result = await mailer.sendMail({
        to: email,
        subject,
        text: `Dear ${member.Name || app.ApplicantName || 'Applicant'},\n\n${body}\n\nSign in securely: ${url}\n\nThank you,\nBharapar SETU Team`,
        html: `<p>Dear ${htmlText(member.Name || app.ApplicantName || 'Applicant')},</p><p>${htmlText(body)}</p><p><a href="${htmlText(url)}">Log in to Bharapar SETU</a></p><p>Thank you,<br>Bharapar SETU Team</p>`,
      });
    } catch (error) {
      const failure = `${error?.code || error?.name || 'Email delivery error'}: ${String(error?.message || 'Unable to send email').slice(0, 400)}`;
      await saveFailure(failure);
      console.error(`Final loan email failed for ${app.AppUID}: ${error?.code || error?.name || 'Error'}`);
      return { status: 'failed', error: failure };
    }

    const status = String(result?.messageId || '').startsWith('console-') ? 'not_configured' : 'sent';
    const errorText = status === 'sent' ? '' : 'SMTP is not configured.';
    try {
      await Application.updateOne({ AppID: app.AppID }, { $set: { [statusField]: status, [dateField]: now, [errorField]: errorText } });
    } catch (error) {
      // SMTP accepted the message. Keep the atomic claim as "sending" if MongoDB cannot record success, preventing a duplicate retry.
      console.error(`Could not save accepted ${kind} email status for ${app.AppUID}: ${error?.code || error?.name || 'Database error'}`);
      return { status: 'sending' };
    }
    return { status, error: errorText };
  } catch (error) {
    const failure = `${error?.code || error?.name || 'Email delivery error'}: ${String(error?.message || 'Unable to prepare email').slice(0, 400)}`;
    await saveFailure(failure);
    console.error(`Final loan email preparation failed for ${app.AppUID}: ${error?.code || error?.name || 'Error'}`);
    return { status: 'failed', error: failure };
  }
}

// What is waiting for each role. An Administrator can see everything that is open, but does not decide.
const QUEUE_FILTER = {
  Verifier: { CurrentStep: 1, Status: 'Submitted' },
  Committee: { CurrentStep: 2, Status: 'In Review' },
  Trustee: { $or: [{ CurrentStep: 3, Status: 'In Review' }, { CurrentStep: 4, Status: 'Approved' }] },
  Admin: { Status: { $in: ['Submitted', 'In Review', 'Approved'] } },
};

function queueFilterFor(role) {
  if (isAdmin(role)) return QUEUE_FILTER.Admin;
  if (role === 'Verifier') return { $or: [
    { WorkflowVersion: 2, CurrentStep: 1, Status: 'Submitted', AssignedRole: 'Verifier' },
    { WorkflowVersion: { $ne: 2 }, CurrentStep: 1, Status: 'Submitted' },
  ] };
  const stage = V2_STAGE_ROLE && Object.keys(V2_STAGE_ROLE).find((n) => V2_STAGE_ROLE[n] === role);
  if (stage) {
    const legacyStage = Number(stage) === 1
      ? { WorkflowVersion: { $ne: 2 }, CurrentStep: 1, Status: 'Submitted' }
      : [2, 4].includes(Number(stage))
        ? { WorkflowVersion: { $ne: 2 }, CurrentStep: 2, Status: 'In Review' }
        : { WorkflowVersion: { $ne: 2 }, $or: [{ CurrentStep: 3, Status: 'In Review' }, { CurrentStep: 4, Status: 'Approved' }] };
    const currentStage = Number(stage) === 5
      ? { WorkflowVersion: 2, CurrentStep: 5, Status: { $in: ['In Review', 'Bank Details Submitted'] }, AssignedRole: role }
      : { WorkflowVersion: 2, CurrentStep: Number(stage), Status: Number(stage) === 1 ? 'Submitted' : 'In Review', AssignedRole: role };
    return { $or: [currentStage, legacyStage] };
  }
  if (role === 'Committee') return { WorkflowVersion: { $ne: 2 }, ...QUEUE_FILTER.Committee };
  if (role === 'Trustee') return { WorkflowVersion: { $ne: 2 }, ...QUEUE_FILTER.Trustee };
  return null;
}

// How many of the required documents are in, and how many the office has accepted
// `userId` (the signed-in staff member) lets the queue say whether they have already started on an application.
async function documentProgress(apps, userId = null) {
  const docs = await ApplicationDocument.find({ AppID: { $in: apps.map((a) => a.AppID) } }).select('AppID DocType Status CheckedBy CheckedByName CheckedAt');
  // Grouped once by application, so a long queue does not search every document for every application
  const byApp = new Map();
  for (const d of docs) {
    if (!byApp.has(d.AppID)) byApp.set(d.AppID, []);
    byApp.get(d.AppID).push(d);
  }
  return apps.map((app) => {
    const handIn = app.Details?.handIn || [];
    const checklist = app.Details?.result?.documents || [];
    const required = checklist.filter((name) => !isInPerson(name) && !handIn.includes(name));
    const mine = byApp.get(app.AppID) || [];
    const filesFor = (name) => mine.filter((d) => d.DocType === name);
    const checked = mine.filter((d) => d.CheckedAt).sort((a, b) => new Date(b.CheckedAt) - new Date(a.CheckedAt));
    return {
      DocsRequired: required.length,
      DocsUploaded: required.filter((name) => filesFor(name).length > 0).length,
      DocsAccepted: required.filter((name) => filesFor(name).length > 0 && filesFor(name).every((d) => d.Status === 'Accepted')).length,
      DocsFlagged: required.filter((name) => filesFor(name).some((d) => d.Status === 'Needs another look')).length,
      DocsHandIn: checklist.length - required.length, // the family brings these to the office
      LastCheckedAt: checked[0] ? checked[0].CheckedAt : null,
      LastCheckedBy: checked[0] ? checked[0].CheckedByName : '',
      CheckedByMe: userId !== null && checked.some((d) => d.CheckedBy === userId),
    };
  });
}

// Team chat messages from others since this staff member last opened the chat, and how many of them mention them.
// A message an Administrator removed has nothing left to read, so it is not counted.
async function chatCounts(user) {
  const read = await NoteRead.findOne({ MemberID: user.memberID, AppID: 0 });
  const since = read ? new Date(read.ReadAt) : new Date(0);
  const [chatUnread, chatMentions] = await Promise.all([
    TeamMessage.countDocuments({ At: { $gt: since }, ByMemberID: { $ne: user.memberID }, HiddenAt: null }),
    TeamMessage.countDocuments({ At: { $gt: since }, ByMemberID: { $ne: user.memberID }, HiddenAt: null, Mentions: user.memberID }),
  ]);
  return { chatUnread, chatMentions };
}

// Other applications of the same student, for the same kind of support and the same academic year, that are still
// going (spec R17). Shown to the Verifier as a warning; nothing is blocked.
const ACTIVE = ['Submitted', 'In Review', RETURNED, 'Approved'];
async function sameStudent(app) {
  if (!app.StudentID) return [];
  const others = await Application.find({ FamilyID: app.FamilyID, StudentID: app.StudentID, Category: app.Category, Status: { $in: ACTIVE } });
  return others
    .filter((a) => a.AppID !== app.AppID && (a.AcademicYear || null) === (app.AcademicYear || null))
    .map((a) => ({ AppID: a.AppID, AppUID: a.AppUID, Status: a.Status, CurrentStep: a.CurrentStep, SubmittedDate: a.SubmittedDate }));
}

// What the same student was already given this academic year for the same kind of support: approved or paid, never this
// application (spec R75). The rulebook's limits are per year, so staff deciding the amount see it.
async function givenThisYear(app) {
  if (!app.StudentID) return { Amount: 0, Applications: [] };
  const others = (await Application.find({ FamilyID: app.FamilyID, StudentID: app.StudentID, Category: app.Category, Status: { $in: APPROVED_STATUSES } }))
    .filter((a) => a.AppID !== app.AppID && a.FamilyID === app.FamilyID && a.StudentID === app.StudentID && a.Category === app.Category
      && APPROVED_STATUSES.includes(a.Status) && (a.AcademicYear || null) === (app.AcademicYear || null));
  return {
    Amount: others.reduce((sum, a) => sum + (Number(a.ApprovedAmount) || 0), 0),
    Applications: others.map((a) => ({ AppID: a.AppID, AppUID: a.AppUID, Status: a.Status, Amount: Number(a.ApprovedAmount) || 0 })),
  };
}

// When the application reached the stage it waits at: the last time it was sent in, sent in again, or approved on to it.
// Taking it, handing it back and part payments do not restart the count.
function stageSince(app) {
  const arrived = [...(app.History || [])].reverse().find((h) => ['submitted', 'sent in again', 'approved'].includes(h.Action));
  return arrived?.At || app.SubmittedDate;
}

// How many applications waiting for the office are past their stage's days (spec R30)
async function overdueCount(apps) {
  const limits = (await getSetting(STAGE_DAYS, null)) || {};
  return apps.filter((a) => {
    const limit = limits[String(a.CurrentStep)] ?? null;
    return limit !== null && roleWaitedFor(a) !== null && daysSince(stageSince(a)) > limit;
  }).length;
}

const daysSince = (date) => Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86400000));

// How many applications are waiting for the signed-in role, and for how long the oldest has waited.
// An Administrator does not decide, so for them this is simply how many are open.
// Accepted families with changes waiting for a Verifier (spec R73). The database narrows it to those with a proposal,
// and only what the check needs is read; R.isPending still decides.
const CHANGED = { Status: 'Accepted', 'Proposal.Items.0': { $exists: true } };
const familiesWithChanges = async (user) => (await Household.find({ ...CHANGED, FamilyID: { $ne: user.familyId } }).select('FamilyID Status Proposal'))
  .filter((h) => h.FamilyID !== user.familyId && R.isPending(h));
// New families waiting, and accepted families with changes waiting: the Verifier's badge on Families
async function householdsWaiting(user) {
  const [pending, changed] = await Promise.all([
    Household.countDocuments({ Status: 'Pending', ClosedAt: null, FamilyID: { $ne: user.familyId } }), // a closed family needs nothing (spec §4.8)
    familiesWithChanges(user),
  ]);
  return pending + changed.length;
}

router.get('/summary', async (req, res) => {
  try {
    const filter = queueFilterFor(req.user.role);
    // Your own Busy or Away, for the dot on your profile button in the top bar (spec R74)
    const [counts, me] = await Promise.all([chatCounts(req.user), Member.findOne({ MemberID: req.user.memberID }).select('Status')]);
    const chat = { ...counts, myStatus: statusOf(me?.Status) };
    if (!filter) return res.json({ success: true, waiting: 0, oldestWaitingDays: 0, canDecide: false, ...chat });
    // Asked on every page change and every minute by each staff member, so the database counts: no application or family
    // is loaded just to be counted (19 Dec 2026)
    const notMine = { FamilyID: { $ne: req.user.familyId } };
    const where = { ...filter, ...notMine };
    const [waiting, oldest, forPayment, households] = await Promise.all([
      Application.countDocuments(where),
      Application.find(where).sort({ SubmittedDate: 1 }).limit(1).select('SubmittedDate'),
      // The Trustee / Treasurer has two kinds of work: approving, and payments for what is approved
      isTrustee(req.user.role) ? Application.countDocuments({ ...notMine, WorkflowVersion: { $ne: 2 }, CurrentStep: 4, Status: 'Approved' }) : undefined,
      // New families, and accepted families whose changes wait to be checked again (spec R73)
      decidesFamilies(req.user.role) ? householdsWaiting(req.user) : 0,
    ]);
    res.json({
      success: true,
      waiting,
      householdsWaiting: households,
      oldestWaitingDays: oldest.length > 0 ? daysSince(oldest[0].SubmittedDate) : 0,
      canDecide: !isAdmin(req.user.role),
      ...chat,
      forPayment,
    });
  } catch(e) { serverError(res, e); }
});

// ── Families: the Verifier accepts new families (spec §4.5, R56) ──
// A separate job from reviewing applications. The Verifier sees each family in full, including income and health
// details (owner's decision, 29 Nov 2026), because they verify the household by phone and in person. An Administrator
// can look but not decide. Committee and Trustee never see this. Nobody sees their own family. Opening one is recorded.
const canSeeHouseholds = (role) => role === 'Verifier' || role === 'Admin';
// Who decides about families: accepting or sending one back, its changes, moves, corrections and same-person checks.
// The Verifier, and an Administrator too (owner, 26 Dec 2026). Never for their own family (R25): each route checks that.
const decidesFamilies = (role) => role === 'Verifier' || role === 'Admin';
const addressParts = (a) => (a ? { House: a.House || '', Street: a.Street || '', Area: a.Area || '', Landmark: a.Landmark || '', City: a.City || '', State: a.State || '', Pincode: a.Pincode || '' } : null);
// Every part given, as the family form asks (the same rule the screens use)
const addressComplete = (a) => Boolean(a && ['House', 'Street', 'Area', 'City', 'State', 'Pincode'].every((k) => String(a[k] || '').trim() !== ''));
const FAMILY_STATUSES = ['Pending', 'Accepted', 'Not accepted'];
// Families everyone moved out of (spec §4.8): kept, with the status they had, on their own tab and out of the others
const CLOSED = { ClosedAt: { $gt: new Date(0) } };
const FAMILY_SIZES = [10, 25];
const adultAt = (p) => isAdult(p.DOB, p.Relation);

// Which families list each of these people's mobile numbers: one search however many families they come from
async function familiesByNumber(people) {
  const numbers = [...new Set(people.map((p) => p.Mobile).filter(Boolean))];
  const byNumber = new Map();
  if (numbers.length === 0) return byNumber;
  for (const p of await FamilyMember.find({ Mobile: { $in: numbers } }).select('FamilyID Mobile')) {
    if (!byNumber.has(p.Mobile)) byNumber.set(p.Mobile, new Set());
    byNumber.get(p.Mobile).add(p.FamilyID);
  }
  return byNumber;
}
// Numbers in this family that another family also lists: worth a second look
const numbersElsewhereIn = (byNumber, familyId, people) => new Set(people.map((p) => p.Mobile)
  .filter((n) => n && [...(byNumber.get(n) || [])].some((id) => id !== familyId)));
const numbersElsewhere = async (familyId, people) => numbersElsewhereIn(await familiesByNumber(people), familyId, people);

// The things worth checking twice, in plain words
// `over` is the committee posts claimed by more people than they allow, across every family (committee.js)
// `same` is people who may be in another family too (duplicates.js)
function concernsOf(h, people, elsewhere, over = {}, same = new Map()) {
  const found = [];
  for (const p of people) {
    const n = over[`${p.BpmPosition}|${p.BpmTerm}`];
    if (p.BpmCommittee === true && n) found.push(`${n} people say they are ${p.BpmPosition} for ${p.BpmTerm}, but the limit is ${limitOf(p.BpmPosition)}. Please check ${p.Name}'s position`);
  }
  if (!addressComplete(h.Address)) found.push('The home address is incomplete');
  if (h.MemberCount > 0 && h.MemberCount !== people.length) {
    found.push(`The family said ${h.MemberCount} ${h.MemberCount === 1 ? 'person lives' : 'people live'} in the home, but listed ${people.length}`);
  }
  const noPhone = people.filter((p) => !p.Mobile && adultAt(p));
  if (noPhone.length > 0) found.push(`No mobile number for ${noPhone.map((p) => p.Name).join(', ')}`);
  if (people.some((p) => p.Mobile && elsewhere.has(p.Mobile))) found.push('A number is also used by another family');
  for (const p of people) if (same.has(p.FamilyMemberID)) found.push(`${p.Name} may be the same person as someone in another family`);
  for (const p of people) if (p.HeldAsDuplicate) found.push(`${p.Name} is registered in another family (marked by the office): nothing can be approved or paid for them here`);
  return found;
}

// ── Moves between families (spec §4.8) ──────────────────────────
// A person already in one family gave their code to another: the Verifier sees both entries and accepts or declines.
// An Administrator can look; only a Verifier decides.
router.get('/moves', async (req, res) => {
  try {
    if (!canSeeHouseholds(req.user.role)) return res.status(403).json({ success: false, message: 'You do not have access to this.' });
    const status = ['Waiting', 'Accepted', 'Declined'].includes(req.query.status) ? req.query.status : 'Waiting';
    res.json({ success: true, moves: await require('../moves').list(status), canDecide: decidesFamilies(req.user.role) });
  } catch (e) { serverError(res, e); }
});

router.post('/moves/:id', async (req, res) => {
  try {
    if (!decidesFamilies(req.user.role)) return res.status(403).json({ success: false, message: 'Only a Verifier or an Administrator decides a move.' });
    const id = /^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : null;
    const decision = req.body?.decision;
    if (id === null || !['accept', 'decline'].includes(decision)) return res.status(400).json({ success: false, message: 'Please choose accept or decline.' });
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    const result = await require('../moves').decide(req, id, decision, reason, require('./family').removalBlock);
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    res.json({ success: true, message: result.message });
  } catch (e) { serverError(res, e); }
});

// Whom the office names a family after: its head, the person marked Self (else the first listed), never whoever happened
// to send it (owner, 26 Dec 2026). "Registered by" still says who sent it.
const headName = (people) => ((people || []).find((p) => /^self/i.test(p.Relation || '')) || (people || [])[0])?.Name || '';

// The list: waiting (oldest first), accepted or not accepted (latest decided first). q: family ID, the name of the
// person who registered, anyone listed, or a mobile number (all as plain text).
router.get('/families', async (req, res) => {
  try {
    if (!canSeeHouseholds(req.user.role)) return res.status(403).json({ success: false, message: 'You do not have access to this.' });
    const status = [...FAMILY_STATUSES, 'Closed'].includes(req.query.status) ? req.query.status : 'Pending';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const limit = FAMILY_SIZES.includes(Number(req.query.limit)) ? Number(req.query.limit) : 10;
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 100000);
    // The database finds, counts and pages the families (19 Dec 2026): only the page shown is read in full. Never the
    // Verifier's own household.
    const notMine = { FamilyID: { $ne: req.user.familyId } };
    let where = status === 'Closed' ? { ...CLOSED, ...notMine } : { Status: status, ClosedAt: null, ...notMine };
    if (q) {
      const like = new RegExp(escapeRegex(q), 'i');
      const byPerson = [...new Set((await FamilyMember.find({ $or: [{ Name: like }, { Mobile: like }] }).select('FamilyID')).map((p) => p.FamilyID))];
      where = { ...where, $or: [{ FamilyID: like }, { FamilyRef: like }, { RegisteredByName: like }, { FamilyID: { $in: byPerson } }] };
    }
    // Waiting: oldest first; accepted or not accepted: latest decided first
    const order = status === 'Pending' ? { RegisteredAt: 1, FamilyID: 1 } : status === 'Closed' ? { ClosedAt: -1, FamilyID: 1 } : { DecidedAt: -1, FamilyID: 1 };
    const countOf = (st) => Household.countDocuments({ Status: st, ClosedAt: null, ...notMine });
    const [pendingCount, acceptedCount, notAcceptedCount, closedCount, changed, total, shown] = await Promise.all([
      countOf('Pending'), countOf('Accepted'), countOf('Not accepted'), Household.countDocuments({ ...CLOSED, ...notMine }), familiesWithChanges(req.user),
      Household.countDocuments(where),
      Household.find(where).sort(order).skip((page - 1) * limit).limit(limit),
    ]);
    // Moves waiting between families (spec §4.8)
    const movesWaiting = (await MoveRequest.find({ Status: 'Waiting' })).filter((m) => m.Status === 'Waiting').length;
    const counts = { Pending: pendingCount, Accepted: acceptedCount, 'Not accepted': notAcceptedCount, Changes: changed.length, Moves: movesWaiting, Closed: closedCount };
    const ids = shown.map((h) => h.FamilyID);
    // Applications are only counted here, so only the family they belong to is read
    const [people, apps] = await Promise.all([FamilyMember.find({ FamilyID: { $in: ids } }), Application.find({ FamilyID: { $in: ids } }).select('FamilyID')]);
    // The things to check, for the waiting families: one search for the whole page, not two for each family (19 Dec 2026)
    const waitingIds = new Set(shown.filter((h) => h.Status === 'Pending' && !h.ClosedAt).map((h) => h.FamilyID)); // a closed family needs no checks
    const waitingPeople = people.filter((p) => waitingIds.has(p.FamilyID));
    const [over, byNumber, same] = waitingIds.size > 0
      ? await Promise.all([committeeOverLimit(), familiesByNumber(waitingPeople), sameElsewhere(waitingPeople)])
      : [{}, new Map(), new Map()];
    const families = [];
    for (const h of shown) {
      const theirs = people.filter((p) => p.FamilyID === h.FamilyID);
      const concerns = waitingIds.has(h.FamilyID) ? concernsOf(h, theirs, numbersElsewhereIn(byNumber, h.FamilyID, theirs), over, same) : [];
      families.push({
        FamilyID: h.FamilyID, FamilyRef: h.FamilyRef || '', Status: h.Status, HeadName: headName(theirs), RegisteredByName: h.RegisteredByName || '', RegisteredAt: h.RegisteredAt || null,
        ClosedAt: h.ClosedAt || null, ClosedReason: h.ClosedReason || '', // everyone moved out (spec §4.8)
        WaitingDays: daysSince(h.RegisteredAt), DecidedByName: h.DecidedByName || '', DecidedAt: h.DecidedAt || null,
        // Why it was not accepted, as the family was told, so the list says it without opening each one (owner, 20 Dec 2026)
        Reason: h.Status === 'Not accepted' ? h.Reason || '' : '',
        People: theirs.length, Applications: apps.filter((a) => a.FamilyID === h.FamilyID).length, Concerns: concerns.length,
      });
    }
    res.json({ success: true, families, counts, status, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), canDecide: decidesFamilies(req.user.role) });
  } catch(e) { serverError(res, e); }
});

// One family in full, for the Verifier (and the Administrator, to look)
router.get('/families/:familyId', async (req, res) => {
  try {
    if (!canSeeHouseholds(req.user.role)) return res.status(403).json({ success: false, message: 'You do not have access to this.' });
    const h = await Household.findOne({ FamilyID: String(req.params.familyId).slice(0, 40) });
    if (!h || h.FamilyID === req.user.familyId || !FAMILY_STATUSES.includes(h.Status)) return res.status(404).json({ success: false, message: 'Family not found' });
    const [people, logins, apps, history] = await Promise.all([
      FamilyMember.find({ FamilyID: h.FamilyID }).sort({ FamilyMemberID: 1 }),
      Member.find({ FamilyID: h.FamilyID }),
      Application.find({ FamilyID: h.FamilyID }).sort({ SubmittedDate: -1 }),
      AuditLog.find({ FamilyID: h.FamilyID }).sort({ At: -1 }).limit(30),
    ]);
    const [elsewhere, same, checked] = await Promise.all([numbersElsewhere(h.FamilyID, people), sameElsewhere(people), checksOf(people)]);
    // The other families in the note, and their applications, so the Verifier can compare the two entries
    const pairs = people.flatMap((p) => (same.get(p.FamilyMemberID) || []).map((o) => ({ p, o })));
    const otherIds = [...new Set(pairs.map((x) => x.o.FamilyID))];
    const homes = new Map((await Household.find({ FamilyID: { $in: otherIds } })).filter((x) => otherIds.includes(x.FamilyID)).map((x) => [x.FamilyID, x]));
    // Each other family's head, to name it by (owner, 26 Dec 2026)
    const otherPeople = otherIds.length ? (await FamilyMember.find({ FamilyID: { $in: otherIds } }).select('FamilyID Name Relation FamilyMemberID').sort({ FamilyMemberID: 1 })).filter((x) => otherIds.includes(x.FamilyID)) : [];
    const headOf = (id) => headName(otherPeople.filter((x) => x.FamilyID === id));
    const otherApps = otherIds.length ? (await Application.find({ FamilyID: { $in: otherIds } })).filter((a) => otherIds.includes(a.FamilyID)) : [];
    const appsFor = (list, id) => list.filter((a) => a.StudentID === id).length;
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'family opened', Target: h.FamilyID, Detail: { role: req.user.role } });
    res.json({
      success: true,
      canDecide: decidesFamilies(req.user.role) && h.Status === 'Pending',
      family: {
        HeadName: headName(people),
        FamilyID: h.FamilyID, FamilyRef: h.FamilyRef || '', JoinedAt: h.JoinedAt || null, LastConfirmedAt: lastChecked(h), Status: h.Status, Reason: h.Reason || '', RegisteredByName: h.RegisteredByName || '', RegisteredAt: h.RegisteredAt || null,
        WaitingDays: daysSince(h.RegisteredAt), DecidedByName: h.DecidedByName || '', DecidedAt: h.DecidedAt || null,
        Address: addressParts(h.Address), AddressComplete: addressComplete(h.Address), BusinessType: h.BusinessType || '', BusinessAddress: h.BusinessAddress || '',
        MemberCount: h.MemberCount || 0,
        Consent: h.Consent ? { ByName: h.Consent.ByName || '', At: h.Consent.At || null, Version: h.Consent.Version || '', Via: h.Consent.Via || '' } : null,
        // Entered for the family by a Registration helper (spec §4.7)
        EnteredByName: h.EnteredBy?.Name || '', EnteredAt: h.EnteredBy?.At || null,
        // Everyone moved to other families: kept for its records (spec §4.8)
        ClosedAt: h.ClosedAt || null, ClosedReason: h.ClosedReason || '',
      },
      concerns: h.Status === 'Pending' ? concernsOf(h, people, elsewhere, await committeeOverLimit()) : [], // the same person: its own box below
      // Who may be the same person as someone in another family (spec R17): the Verifier checks and clears it
      sameElsewhere: pairs.map(({ p, o }) => ({
        PersonID: p.FamilyMemberID, Person: p.Name, PersonDOB: p.DOB, PersonAadhaar: p.AadhaarName || '', PersonGender: p.Gender || '', PersonRelation: p.Relation || '', PersonApps: appsFor(apps, p.FamilyMemberID),
        OtherID: o.FamilyMemberID, OtherName: o.Name, DOB: o.DOB, OtherAadhaar: o.AadhaarName, OtherGender: o.Gender, OtherRelation: o.Relation, OtherApps: appsFor(otherApps, o.FamilyMemberID),
        OtherFamilyID: o.FamilyID, OtherFamilyBy: headOf(o.FamilyID) || homes.get(o.FamilyID)?.RegisteredByName || '', OtherFamilyStatus: homes.get(o.FamilyID)?.Status || '', Why: o.Why,
      })),
      checked, // already decided, with who and when; a Verifier can undo it
      canClearSame: decidesFamilies(req.user.role),
      // The Verifier may correct a person on the call while the family waits (spec §4.5): the lists the form offers
      correction: decidesFamilies(req.user.role) && h.Status === 'Pending' ? {
        reasons: CORRECTION_REASONS, relations: familyRoutes.RELATIONS, bloodGroups: familyRoutes.BLOOD_GROUPS, genders: familyRoutes.GENDERS,
        homeReasons: HOME_REASONS, states: familyRoutes.STATES, businessTypes: familyRoutes.BUSINESS_TYPES,
      } : null,
      people: people.map((p) => ({
        FamilyMemberID: p.FamilyMemberID, Name: p.Name, NameParts: p.NameParts || null, AadhaarName: p.AadhaarName || '', NoAadhaar: Boolean(p.NoAadhaar), AadhaarParts: p.AadhaarParts || null, Relation: p.Relation, RelationTo: p.RelationTo ?? null, DOB: p.DOB || '', Gender: p.Gender || '', MaritalStatus: p.MaritalStatus || '',
        Mobile: p.Mobile || '', MobileShared: Boolean(p.MobileShared), MobileInOtherHousehold: Boolean(p.Mobile && elsewhere.has(p.Mobile)), Email: p.Email || '',
        RegisteredElsewhere: Boolean(p.HeldAsDuplicate),
        EducationLevel: p.EducationLevel || '', Education: p.Education || '', SchoolCollege: p.SchoolCollege || '', CurrentClass: p.CurrentClass || '',
        Board: p.Board || '', Stream: p.Stream || '', ResultStatus: p.ResultStatus || '', LastResultPct: p.LastResultPct ?? null, InHostel: Boolean(p.InHostel),
        Occupation: p.Occupation || '', OccupationOther: p.OccupationOther || '',
        BpmMember: p.BpmMember ?? null, BpmLifetimeMember: p.BpmLifetimeMember ?? null, BpmDepartment: p.BpmDepartment || '', BpmCommittee: p.BpmCommittee ?? null, BpmPosition: p.BpmPosition || '', BpmTerm: p.BpmTerm || '', LifeStatus: p.LifeStatus || '',
        BloodGroup: p.BloodGroup || '', MedInsurance: Boolean(p.MedInsurance),
        Hobby: p.Hobby || '', Ambition: p.Ambition || '',
        OwnAddress: p.SameAddress === false ? addressParts(p.Address) : null,
        TempAddress: p.HasTempAddress ? addressParts(p.TempAddress) : null,
        GuardianConsent: p.GuardianConsent ? { ByName: p.GuardianConsent.ByName || '', At: p.GuardianConsent.At || null, Via: p.GuardianConsent.Via || '' } : null,
      })),
      accounts: logins.map((m) => ({ Name: m.Name, Email: m.Email || '', Role: m.Role || 'Member', CreatedAt: m.CreatedAt || null })),
      applications: apps.map((a) => ({
        AppID: a.AppID, AppUID: a.AppUID, ApplicantName: a.ApplicantName, Category: a.Category, AcademicYear: a.AcademicYear,
        Status: a.Status, CurrentStep: a.CurrentStep, AmountRequested: a.AmountRequested || 0, SubmittedDate: a.SubmittedDate,
      })),
      // Which details an edit changed, by name only (owner, 25 Dec 2026)
      history: history.map((e) => ({
        At: e.At, By: e.ByName, Action: e.Action, About: e.Target || '', Reason: e.Detail?.reason || '', Changed: Array.isArray(e.Detail?.fields) ? e.Detail.fields : [],
        // From what to what, where the family's own edit kept it (owner, 25 Dec 2026)
        Values: R.changesText((h.EditHistory || []).find((x) => x.At && e.At && new Date(x.At).getTime() === new Date(e.At).getTime())?.Changes),
      })),
    });
  } catch(e) { serverError(res, e); }
});

// Corrections by the Verifier (spec §4.5; owner, 16 Dec 2026). While a family waits to be accepted, the Verifier may
// correct a person's details on the call instead of sending the family back. Small mistakes (the spelling of the names,
// gender, blood group) need no reason; the date of birth, relation and mobile number need one. The same checks as the
// family's own form. The family is told, with old and new values; email is never changed here (it needs its owner's code).
const CORRECTION_REASONS = ['Checked on the Aadhaar card', 'Checked on another document', 'Confirmed with the family on the call'];
const NEEDS_REASON = ['Date of birth', 'Relation', 'Mobile number'];
const WHO_THEY_ARE = ['Name', 'Name as on Aadhaar', 'Date of birth'];
router.put('/families/:familyId/people/:personId/correction', async (req, res) => {
  try {
    if (!decidesFamilies(req.user.role)) return res.status(403).json({ success: false, message: 'Only a Verifier or an Administrator can correct family details.' });
    const familyId = String(req.params.familyId || '').slice(0, 40);
    const personId = Number(req.params.personId);
    if (!familyId || !Number.isInteger(personId)) return res.status(400).json({ success: false, message: 'Invalid family member.' });
    if (familyId === req.user.familyId) return res.status(403).json({ success: false, message: 'You cannot correct your own family.' });
    const household = await Household.findOne({ FamilyID: familyId });
    if (!household || household.Status !== 'Pending') return res.status(409).json({ success: false, message: 'Only a family waiting to be accepted can be corrected here.' });
    const person = await FamilyMember.findOne({ FamilyID: familyId, FamilyMemberID: personId });
    if (!person) return res.status(404).json({ success: false, message: 'Family member not found.' });

    // The family form's own rules
    const body = req.body || {};
    const who = familyRoutes.cleanIdentity(body, person.Relation);
    if (who.error) return res.status(400).json({ success: false, message: who.error });
    const v = who.value;
    if (person.AadhaarName && !v.aadhaarName) {
      return res.status(400).json({ success: false, field: 'aadhaarName', message: 'The name as on Aadhaar cannot be removed. Please correct it instead.' });
    }
    const tooYoung = familyRoutes.ageProblem(v.dob, person.EducationLevel, person.Occupation);
    if (tooYoung) return res.status(400).json({ success: false, field: 'dob', message: tooYoung });
    if (isAdult(person.DOB, person.Relation) !== isAdult(v.dob, v.relation)) {
      return res.status(409).json({ success: false, field: 'dob', message: 'This would change whether the person is an adult. Please send the family back so they can update the record.' });
    }
    const already = await familyRoutes.duplicateOf(familyId, { Name: v.name, DOB: v.dob }, personId);
    if (already) return res.status(400).json({ success: false, field: 'name', message: already });

    // The mobile number: an unchanged one stays as it was; a new one follows the number rules (spec §4.1)
    const adult = isAdult(v.dob, v.relation);
    const mobile = adult ? String(body.mobile ?? person.Mobile ?? '').replace(/\s+/g, '') : '';
    let phone = { Mobile: mobile, MobileShared: Boolean(person.MobileShared), MobileOwned: Boolean(person.MobileOwned) };
    if (mobile !== (person.Mobile || '')) {
      if (adult && !/^[6-9]\d{9}$/.test(mobile)) return res.status(400).json({ success: false, field: 'mobile', message: 'Please enter a valid 10-digit mobile number.' });
      const inFamily = (await FamilyMember.find({ FamilyID: familyId })).some((p) => p.FamilyID === familyId && p.FamilyMemberID !== personId && p.Mobile === mobile && !p.MobileShared);
      if (mobile && !inFamily && await numbers.ownedElsewhere(mobile, familyId)) {
        return res.status(409).json({ success: false, field: 'mobile', message: 'This number is already registered in another family.' });
      }
      phone = { Mobile: mobile, MobileShared: Boolean(mobile) && inFamily, MobileOwned: Boolean(mobile) && !inFamily };
    }

    // Self stays Self while others' relations are recorded from them; only one Self (spec §4.2)
    if (/^self$/i.test(v.relation) && !/^self$/i.test(person.Relation)
        && await FamilyMember.findOne({ FamilyID: familyId, Relation: /^self$/i, FamilyMemberID: { $ne: personId } })) {
      return res.status(409).json({ success: false, field: 'relation', message: 'Someone in this family is already marked as Self.' });
    }
    if (/^self$/i.test(person.Relation) && !/^self$/i.test(v.relation)
        && (await FamilyMember.find({ FamilyID: familyId })).some((p) => p.FamilyID === familyId && p.FamilyMemberID !== personId && p.RelationTo == null)) {
      return res.status(409).json({ success: false, field: 'relation', message: 'This person is marked Self and the other relations are recorded from them. Please send the family back to correct this.' });
    }

    const set = {
      Name: v.name, NameParts: v.nameParts || { First: '', Middle: '', Last: '' }, AadhaarName: v.aadhaarName, AadhaarParts: v.aadhaarParts || { First: '', Middle: '', Last: '' },
      NoAadhaar: v.aadhaarName ? false : Boolean(person.NoAadhaar),
      Relation: v.relation, DOB: v.dob, Gender: v.gender, BloodGroup: v.bloodGroup, ...phone,
      ...(/^self$/i.test(v.relation) ? { RelationTo: null } : {}),
    };
    const changes = R.personChanges(person, set);
    if ((person.BloodGroup || '') !== (v.bloodGroup || '')) changes.push({ What: 'Blood group', Old: person.BloodGroup || '', New: v.bloodGroup || '' });
    if (changes.length === 0) return res.status(400).json({ success: false, message: 'No details have changed.' });
    const reason = CORRECTION_REASONS.includes(body.reason) ? body.reason : '';
    if (changes.some((c) => NEEDS_REASON.includes(c.What)) && !reason) {
      return res.status(400).json({ success: false, field: 'reason', message: 'Please choose how you checked the date of birth, relation or mobile number.', reasons: CORRECTION_REASONS });
    }

    const updated = await FamilyMember.findOneAndUpdate({ FamilyID: familyId, FamilyMemberID: personId }, { $set: set }, { new: true });
    if (!updated) return res.status(404).json({ success: false, message: 'Family member not found.' });
    const at = new Date();
    // The old and new values stay with the family (deleted with its data); the activity log never keeps them
    await Household.updateOne({ FamilyID: familyId }, { $push: { Corrections: { PersonID: personId, Person: v.name, Changes: changes, Reason: reason, ByMemberID: req.user.memberID, ByName: req.user.name, At: at } } });
    await AuditLog.create({
      ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: familyId, Action: 'family member corrected by Verifier', Target: v.name,
      Detail: { fields: changes.map((c) => c.What), reason },
    });
    // Who they are changed: earlier "same person" decisions no longer hold, so the Verifier looks again (spec §4.1)
    if (changes.some((c) => WHO_THEY_ARE.includes(c.What))) await clearSameChecks(updated);
    await notifyFamily(familyId, 'details corrected', v.name);
    res.json({ success: true, message: `${v.name}’s details were corrected. The family is told what changed.`, changes });
  } catch (e) {
    if (e?.code === 11000 && e.keyPattern?.Mobile) return res.status(409).json({ success: false, field: 'mobile', message: 'This number was just registered in another family.' });
    serverError(res, e);
  }
});

// The Verifier checked, on the call or with the documents, that two people in different families are not the same
// person (spec R17). Only a Verifier, never for their own family; recorded in the activity log without names.
// The two people a Verifier is deciding about, shown as possibly the same person; or why not
async function pairFor(req) {
  if (!decidesFamilies(req.user.role)) return { status: 403, message: 'Only a Verifier or an Administrator can do this.' };
  const id = parseInt(req.params.id);
  const otherId = parseInt(req.body.otherId);
  if (Number.isNaN(id) || Number.isNaN(otherId)) return { status: 400, message: 'Invalid request' };
  const [person] = (await FamilyMember.find({ FamilyMemberID: id })).filter((p) => p.FamilyMemberID === id);
  const [other] = (await FamilyMember.find({ FamilyMemberID: otherId })).filter((p) => p.FamilyMemberID === otherId);
  if (!person || !other || [person.FamilyID, other.FamilyID].includes(req.user.familyId)) return { status: 404, message: 'Person not found' };
  if (person.FamilyID === other.FamilyID || !looksSame(person, other)) return { status: 400, message: 'These two are not shown as possibly the same person.' };
  return { person, other };
}

// Kept on both entries: who decided about the pair, what, and when (spec §4.1)
const checkBy = (req, otherId, same, kept = null) => ({ OtherID: otherId, Same: same, Kept: kept, ByMemberID: req.user.memberID, ByName: req.user.name, At: new Date() });

router.post('/people/:id/not-same', async (req, res) => {
  try {
    const pair = await pairFor(req);
    if (pair.message) return res.status(pair.status).json({ success: false, message: pair.message });
    const { person, other } = pair;
    await FamilyMember.findOneAndUpdate({ FamilyMemberID: person.FamilyMemberID, FamilyID: person.FamilyID }, { $addToSet: { NotSameAs: other.FamilyMemberID }, $push: { SameChecks: checkBy(req, other.FamilyMemberID, false) } }, { new: true });
    await FamilyMember.findOneAndUpdate({ FamilyMemberID: other.FamilyMemberID, FamilyID: other.FamilyID }, { $addToSet: { NotSameAs: person.FamilyMemberID }, $push: { SameChecks: checkBy(req, person.FamilyMemberID, false) } }, { new: true });
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: person.FamilyID, Action: 'checked: not the same person', Target: `${person.FamilyID} / ${other.FamilyID}` });
    res.json({ success: true, message: `Marked: ${person.Name} and ${other.Name} are different people. Nothing is held for this.` });
  } catch(e) { serverError(res, e); }
});

// The same person (spec §4.1; owner, 15 Dec 2026): the Verifier says which family they belong to (`keep`: the
// FamilyMemberID of that entry). The entry in the other family is held for good, and that family is told on the person.
router.post('/people/:id/same', async (req, res) => {
  try {
    const pair = await pairFor(req);
    if (pair.message) return res.status(pair.status).json({ success: false, message: pair.message });
    const keep = parseInt(req.body.keep);
    const kept = [pair.person, pair.other].find((p) => p.FamilyMemberID === keep);
    if (!kept) return res.status(400).json({ success: false, message: 'Please choose the family this person belongs to.' });
    const held = kept === pair.person ? pair.other : pair.person;
    await FamilyMember.findOneAndUpdate({ FamilyMemberID: held.FamilyMemberID, FamilyID: held.FamilyID }, { $set: { HeldAsDuplicate: new Date() }, $addToSet: { SameAs: kept.FamilyMemberID }, $push: { SameChecks: checkBy(req, kept.FamilyMemberID, true, false) } }, { new: true });
    await FamilyMember.findOneAndUpdate({ FamilyMemberID: kept.FamilyMemberID, FamilyID: kept.FamilyID }, { $addToSet: { SameAs: held.FamilyMemberID }, $push: { SameChecks: checkBy(req, held.FamilyMemberID, true, true) } }, { new: true });
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: held.FamilyID, Action: 'checked: the same person', Target: `kept in ${kept.FamilyID}, held in ${held.FamilyID}` });
    res.json({ success: true, message: `Marked: the same person. They belong to family ${kept.FamilyID}. In family ${held.FamilyID}, nothing can be approved or paid for them, and the family is asked to call the office.` });
  } catch(e) { serverError(res, e); }
});

// Undo a decision about a pair, for example after a mistake (spec §4.1): the marks on both entries go, the note comes
// back, and nothing for the person is approved or paid until it is decided again
router.post('/people/:id/undo-check', async (req, res) => {
  try {
    if (!decidesFamilies(req.user.role)) return res.status(403).json({ success: false, message: 'Only a Verifier or an Administrator can do this.' });
    const id = parseInt(req.params.id);
    const otherId = parseInt(req.body.otherId);
    if (Number.isNaN(id) || Number.isNaN(otherId)) return res.status(400).json({ success: false, message: 'Invalid request' });
    const [person] = (await FamilyMember.find({ FamilyMemberID: id })).filter((p) => p.FamilyMemberID === id);
    const [other] = (await FamilyMember.find({ FamilyMemberID: otherId })).filter((p) => p.FamilyMemberID === otherId);
    if (!person || !other || [person.FamilyID, other.FamilyID].includes(req.user.familyId)) return res.status(404).json({ success: false, message: 'Person not found' });
    const decided = (a, b) => [...(a.NotSameAs || []), ...(a.SameAs || [])].includes(b.FamilyMemberID);
    if (!decided(person, other) && !decided(other, person)) return res.status(400).json({ success: false, message: 'Nothing was decided about these two.' });
    await forgetPair(person, other.FamilyMemberID);
    await forgetPair(other, person.FamilyMemberID);
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: person.FamilyID, Action: 'checked: decision undone', Target: `${person.FamilyID} / ${other.FamilyID}` });
    res.json({ success: true, message: 'Undone. The note is back, and nothing for this person can be approved or paid until it is decided again.' });
  } catch(e) { serverError(res, e); }
});

// The household's own details (spec §4.5; owner, 16 Dec 2026): the house, street, area and landmark need no reason;
// the city, state, PIN code, business and the number of people need one. The family address form's rules.
const HOME_REASONS = ['Checked on the ration card', 'Checked on another document', 'Confirmed with the family on the call'];
const HOME_FIELDS = [
  ['Address.House', 'House or flat', false], ['Address.Street', 'Street', false], ['Address.Area', 'Area', false], ['Address.Landmark', 'Landmark', false],
  ['Address.City', 'City or village', true], ['Address.State', 'State', true], ['Address.Pincode', 'PIN code', true],
  ['BusinessType', 'Business or work', true], ['BusinessAddress', 'Business address', true], ['MemberCount', 'Number of people in the family', true],
];
const valueAt = (household, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), household);
router.put('/families/:familyId/household/correction', async (req, res) => {
  try {
    if (!decidesFamilies(req.user.role)) return res.status(403).json({ success: false, message: 'Only a Verifier or an Administrator can correct family details.' });
    const familyId = String(req.params.familyId || '').slice(0, 40);
    if (!familyId) return res.status(400).json({ success: false, message: 'Invalid family.' });
    if (familyId === req.user.familyId) return res.status(403).json({ success: false, message: 'You cannot correct your own family.' });
    const household = await Household.findOne({ FamilyID: familyId });
    if (!household || household.Status !== 'Pending') return res.status(409).json({ success: false, message: 'Only a family waiting to be accepted can be corrected here.' });

    const body = req.body || {};
    const address = familyRoutes.cleanAddress(body);
    if (address.error) return res.status(400).json({ success: false, field: 'address', message: address.error });
    const extra = familyRoutes.cleanFamilyDetails({ businessType: body.businessType ?? '', businessAddress: body.businessAddress ?? '', memberCount: body.memberCount });
    if (extra.error) return res.status(400).json({ success: false, field: 'family', message: extra.error });
    const set = { ...Object.fromEntries(Object.entries(address.value).map(([k, v]) => [`Address.${k}`, v])), ...extra.value };

    const shown = (v) => (v === undefined || v === null ? '' : String(v));
    const changes = HOME_FIELDS.filter(([path]) => path in set && shown(valueAt(household, path)) !== shown(set[path]))
      .map(([path, what]) => ({ What: what, Old: shown(valueAt(household, path)), New: shown(set[path]) }));
    if (changes.length === 0) return res.status(400).json({ success: false, message: 'No details have changed.' });
    const reason = HOME_REASONS.includes(body.reason) ? body.reason : '';
    if (changes.some((c) => HOME_FIELDS.find(([, what]) => what === c.What)[2]) && !reason) {
      return res.status(400).json({ success: false, field: 'reason', message: 'Please choose how you checked the city, PIN code, business or number of people.', reasons: HOME_REASONS });
    }

    // The old and new values stay with the family (deleted with its data); the activity log never keeps them
    await Household.updateOne({ FamilyID: familyId }, {
      $set: set,
      $push: { Corrections: { PersonID: null, Person: '', Changes: changes, Reason: reason, ByMemberID: req.user.memberID, ByName: req.user.name, At: new Date() } },
    });
    await AuditLog.create({
      ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: familyId, Action: 'household corrected by Verifier', Target: familyId,
      Detail: { fields: changes.map((c) => c.What), reason },
    });
    await notifyFamily(familyId, 'details corrected', '');
    res.json({ success: true, message: 'The family’s details were corrected. The family is told what changed.', changes });
  } catch (e) { serverError(res, e); }
});

// Remove what was decided about the pair from one side; the entry stays held only if another decision holds it
async function forgetPair(a, otherId) {
  const stillHeld = (a.SameChecks || []).some((c) => c.OtherID !== otherId && c.Same && c.Kept === false);
  await FamilyMember.findOneAndUpdate({ FamilyMemberID: a.FamilyMemberID, FamilyID: a.FamilyID }, {
    $pull: { NotSameAs: otherId, SameAs: otherId, SameChecks: { OtherID: otherId } },
    $set: { HeldAsDuplicate: stillHeld ? a.HeldAsDuplicate : null },
  }, { new: true });
}

// A person whose name or date of birth was corrected: every earlier "same person" decision about them is cleared on
// both sides, so the Verifier looks again (spec §4.5)
async function clearSameChecks(person) {
  const id = person.FamilyMemberID;
  const linked = (await FamilyMember.find({ $or: [{ NotSameAs: id }, { SameAs: id }] }))
    .filter((o) => o.FamilyMemberID !== id && [...(o.NotSameAs || []), ...(o.SameAs || [])].includes(id));
  for (const other of linked) await forgetPair(other, id);
  await FamilyMember.findOneAndUpdate({ FamilyMemberID: id, FamilyID: person.FamilyID }, { $set: { NotSameAs: [], SameAs: [], SameChecks: [], HeldAsDuplicate: null } }, { new: true });
}

// What a Verifier already decided about people here and someone in another family, for "Already checked" and Undo
async function checksOf(people) {
  const decidedWith = (p) => [...new Set([...(p.NotSameAs || []), ...(p.SameAs || [])])];
  const ids = [...new Set(people.flatMap(decidedWith))];
  if (ids.length === 0) return [];
  const others = new Map((await FamilyMember.find({ FamilyMemberID: { $in: ids } })).filter((o) => ids.includes(o.FamilyMemberID)).map((o) => [o.FamilyMemberID, o]));
  return people.flatMap((p) => decidedWith(p).flatMap((otherId) => {
    const o = others.get(otherId);
    if (!o) return []; // the other entry was removed since
    const check = (p.SameChecks || []).find((c) => c.OtherID === otherId) || {};
    const same = (p.SameAs || []).includes(otherId);
    return [{
      PersonID: p.FamilyMemberID, Person: p.Name, OtherID: otherId, OtherName: o.Name, OtherFamilyID: o.FamilyID, Same: same,
      KeptHere: same ? (typeof check.Kept === 'boolean' ? check.Kept : !p.HeldAsDuplicate) : null, ByName: check.ByName || '', At: check.At || null,
    }];
  }));
}

// Nothing for someone who may be the same person as someone in another family is approved or paid until a Verifier
// has checked it (spec R17): the reason, or null
async function heldAsSame(app) {
  const [student] = (await FamilyMember.find({ FamilyMemberID: app.StudentID, FamilyID: app.FamilyID }))
    .filter((p) => p.FamilyMemberID === app.StudentID && p.FamilyID === app.FamilyID);
  if (student && student.HeldAsDuplicate) return `${app.ApplicantName} was found by the office to be registered in another family, so nothing can be approved or paid for them here.`;
  if (!student || !(await sameElsewhere([student])).has(student.FamilyMemberID)) return null;
  return `${app.ApplicantName} may be the same person as someone in another family. A Verifier must check it on the family's page first.`;
}

router.post('/households/:familyId/decision', async (req, res) => {
  try {
    if (!decidesFamilies(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Only a Verifier or an Administrator can accept a family.' });
    }
    const { decision } = req.body;
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    if (!['accept', 'not accept'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Invalid request' });
    }
    if (decision === 'not accept' && !reason) {
      return res.status(400).json({ success: false, message: 'Please give a reason the family can read.' });
    }
    const household = await Household.findOne({ FamilyID: req.params.familyId });
    // Not their own household, and only one that is waiting
    if (!household || household.FamilyID === req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Family not found' });
    }
    if (household.Status !== 'Pending') {
      // Decided already (a colleague, or a click that took long and was saved anyway): say how, so the page can say so
      return res.status(409).json({ success: false, message: 'This family has already been decided.', status: household.Status });
    }
    await Household.updateOne({ FamilyID: household.FamilyID }, {
      $set: {
        Status: decision === 'accept' ? 'Accepted' : 'Not accepted',
        Reason: decision === 'accept' ? '' : reason,
        DecidedBy: req.user.memberID, DecidedByName: req.user.name, DecidedAt: new Date(),
      },
    });
    // An accepted family gets its reference (like BPM-NANDA-0001-2026) once. If it cannot be made now, the family is
    // still accepted and `npm run backfill:refs` gives it one.
    if (decision === 'accept') {
      try { await assignReference(household); } catch (e) { console.error('Could not give the family a reference.'); }
    } else {
      await numbers.releaseNumbers(household.FamilyID); // its numbers are free until it is sent again (spec §4.1)
    }
    await AuditLog.create({
      ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: household.FamilyID, Target: household.FamilyID,
      Action: decision === 'accept' ? 'family accepted' : 'family sent back', Detail: decision === 'accept' ? {} : { reason },
    });
    await notifyFamily(household.FamilyID, decision === 'accept' ? 'family accepted' : 'family not accepted');
    res.json({ success: true, message: decision === 'accept' ? 'The family was accepted.' : 'The family was sent back with your reason.' });
  } catch(e) { serverError(res, e); }
});

// ── Accepted families whose checked details changed (spec R73) ──
// The Verifier sees each change, old and new, and accepts it or sends it back with a reason. An Administrator can look.
router.get('/household-changes', async (req, res) => {
  try {
    if (!canSeeHouseholds(req.user.role)) {
      return res.status(403).json({ success: false, message: 'You do not have access to this.' });
    }
    // Only families with a proposal are read (not every accepted family); never their own household
    const changed = (await Household.find({ ...CHANGED, FamilyID: { $ne: req.user.familyId } }))
      .filter((h) => R.isPending(h) && h.FamilyID !== req.user.familyId);
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'changed families list opened', Target: '', Detail: { role: req.user.role, families: changed.length } });
    // Everyone in these families in one search, not one for each family (19 Dec 2026)
    const everyone = changed.length > 0
      ? await FamilyMember.find({ FamilyID: { $in: changed.map((h) => h.FamilyID) } }).select('FamilyID FamilyMemberID Name Relation Mobile MobileShared').sort({ FamilyMemberID: 1 })
      : [];
    const families = [];
    for (const h of changed) {
      const people = everyone.filter((p) => p.FamilyID === h.FamilyID);
      const waiting = R.changesView(h);
      families.push({
        FamilyID: h.FamilyID,
        HeadName: headName(people),
        RegisteredByName: h.RegisteredByName,
        ...waiting, // At, ByName, Version, Changes
        WaitingDays: daysSince(waiting.At),
        // The family as verified, with the numbers to phone about the change
        People: people.map((p) => ({ Name: p.Name, Relation: p.Relation, Mobile: p.Mobile || '', MobileShared: !!p.MobileShared })),
      });
    }
    families.sort((a, b) => a.Version - b.Version);
    res.json({ success: true, families, canDecide: decidesFamilies(req.user.role) });
  } catch(e) { serverError(res, e); }
});

router.post('/household-changes/:familyId/decision', async (req, res) => {
  try {
    if (!decidesFamilies(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Only a Verifier or an Administrator can check a family’s changes.' });
    }
    const { decision } = req.body;
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    if (!['accept', 'send back'].includes(decision)) return res.status(400).json({ success: false, message: 'Invalid request' });
    if (decision === 'send back' && !reason) return res.status(400).json({ success: false, message: 'Please write why, so the family knows. They will read it.' });
    const household = await Household.findOne({ FamilyID: req.params.familyId });
    if (!household || household.FamilyID === req.user.familyId || !R.isPending(household)) {
      return res.status(404).json({ success: false, message: 'There are no changes to check for this family.' });
    }
    if (Number(req.body.version) !== R.changesView(household).Version) {
      return res.status(409).json({ success: false, message: 'These changes are no longer the ones waiting. Please open the family again.' });
    }
    const count = household.Proposal.Items.length;
    const proposedBy = { ByMemberID: household.Proposal.ByMemberID, ByName: household.Proposal.ByName };
    if (decision === 'accept') {
      const applied = await R.applyProposal(household, require('./family').removalBlock);
      if (applied.error) return res.status(409).json({ success: false, message: applied.error });
      await Household.updateOne({ FamilyID: household.FamilyID }, {
        $set: { Proposal: null, RecheckReason: '', RecheckSentBackAt: null, RecheckedAt: new Date(), RecheckedBy: req.user.memberID, RecheckedByName: req.user.name },
      });
      // The family's "Recent changes" show the change as made by the person who sent it, now that it applies
      for (const [action, person, fields, changes, personId] of applied.done) {
        const at = new Date(); // the same moment ties the log line to the values kept with the family
        await AuditLog.create({ ...proposedBy, FamilyID: household.FamilyID, Action: action, Target: person, At: at, ...(fields?.length ? { Detail: { fields } } : {}) });
        if (changes?.length) await R.keepEdit(household.FamilyID, { PersonID: personId || null, Person: person, Changes: changes, ...proposedBy, At: at });
      }
    } else {
      // Sent back: nothing is applied, and the family's details stay as they were
      await Household.updateOne({ FamilyID: household.FamilyID }, { $set: { Proposal: null, RecheckReason: reason, RecheckSentBackAt: new Date() } });
    }
    // Who decided, and how many changes; never the values themselves. With the family's ID, so it shows in the family's
    // Recent changes, with the reason when sent back (owner, 26 Dec 2026).
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: household.FamilyID, Action: decision === 'accept' ? 'family changes accepted' : 'family changes sent back', Target: household.FamilyID, Detail: { changes: count, ...(decision === 'send back' ? { reason } : {}) } });
    await notifyFamily(household.FamilyID, decision === 'accept' ? 'changes accepted' : 'changes sent back');
    res.json({ success: true, message: decision === 'accept' ? 'The changes were accepted and are now in the family’s details.' : 'The changes were sent back. The family’s details stay as they were.' });
  } catch(e) { serverError(res, e); }
});

// One application in the queue: what the role sees (workflow.js viewFor), but of the review details only whether it
// meets the rules and is a special case. The working, the costs and the other answers come when it is opened, so a long
// queue stays small: about a sixth of the size it was (20 Dec 2026)
const queueView = (role, app) => {
  const { Eligibility, About, Costs, ...rest } = viewFor(role, app);
  return Eligibility ? { ...rest, Eligibility: { eligible: Eligibility.eligible, specialCase: Eligibility.specialCase } } : rest;
};

router.get('/queue', async (req, res) => {
  try {
    const filter = queueFilterFor(req.user.role);
    if (!filter) return res.json({ success: true, applications: [] });
    await H.sweep();
    const { quietDays, maxHeld } = await H.holdSettings();
    // Applications from the staff member's own household never appear
    const apps = await Application.find({ ...filter, FamilyID: { $ne: req.user.familyId } }).sort({ SubmittedDate: 1 });
    const progress = await documentProgress(apps, req.user.memberID);
    const limits = (await getSetting(STAGE_DAYS, null)) || {};
    // Days at this stage, and whether that is more than the Mandal allows for it (spec R30). Nothing is overdue while
    // the stage has no number set, or while it is with the family rather than the office.
    const stageTime = (app) => {
      const days = daysSince(stageSince(app));
      const limit = limits[String(app.CurrentStep)] ?? null;
      return { StageDays: days, StageLimit: limit, Overdue: limit !== null && roleWaitedFor(app) !== null && days > limit };
    };
    const applications = apps.map((app, i) => ({
      ...queueView(req.user.role, app),
      PaidAmount: app.PaidAmount || 0,
      WaitingDays: daysSince(app.SubmittedDate),
      WaitingFor: roleWaitedFor(app),
      Hold: holdView(app, req.user, quietDays),
      ...stageTime(app),
      ...progress[i],
    }));
    const held = apps.filter((a) => H.holds(a, req.user)).length;
    res.json({ success: true, applications, held, maxHeld, quietDays });
  } catch(e) { serverError(res, e); }
});

// ── Who works on an application (spec §7.1.2, R68–R72) ─────────
// Who holds it. The holder and the Administrator also see when it goes back to the list.
function holdView(app, user, quietDays) {
  const held = app.HeldBy != null;
  const mine = H.holds(app, user);
  return {
    HeldByName: held ? app.HeldByName || '' : '',
    HeldByMe: mine,
    HeldSince: held ? app.HeldSince || null : null,
    ReleasesOn: held && (mine || isAdmin(user.role)) ? H.releasesOn(app, quietDays) : null,
  };
}

const me = (user) => ({ MemberID: user.memberID, Name: user.name });
const notYours = (app) => (app.HeldBy != null ? `${app.HeldByName || 'A colleague'} is working on this application.` : 'Please take this application first.');
const changedMeanwhile = 'This application changed just now. Please refresh the page.';

// Refused if the person already holds as many as they may
async function overLimit(memberId, name = null) {
  const { maxHeld } = await H.holdSettings();
  if ((await H.heldCount(memberId)) < maxHeld) return null;
  return name
    ? `${name} already has ${maxHeld} applications. Please choose someone else.`
    : `You already have ${maxHeld} applications. Finish one or hand one back first.`;
}

// Staff who could hold this application at its stage: the right role, and not from the family's own household
async function possibleHolders(app) {
  const role = roleWaitedFor(app);
  if (!role) return [];
  const roles = role === 'Committee' ? COMMITTEE_ROLES : role === 'Trustee' ? TRUSTEE_ROLES : [role];
  const people = await Member.find({ Role: { $in: roles } });
  return people.filter((m) => m.FamilyID !== app.FamilyID);
}

// Tell someone an application was given to them. Only its number is in the email.
function tellNewHolder(person, app, byName) {
  if (!person.Email) return;
  const link = `${process.env.FRONTEND_URL || 'https://bpmportal-frontend.vercel.app'}/review/${app.AppID}`;
  mailer.sendMail({
    to: person.Email,
    subject: `${byName} gave you application ${app.AppUID}`,
    text: `Hello ${person.Name},\n\n${byName} gave you application ${app.AppUID} to work on in Bharapar SETU. Open it here:\n${link}`,
  }).catch((e) => console.error('Hold email failed:', e.code || e.name));
}

const memberIdParam = (v) => (Number.isInteger(v) && v > 0 ? v : null);

// Take one application from the shared list
router.post('/applications/:id/take', async (req, res) => {
  try {
    await H.sweep();
    const app = await discussedApplication(req, res);
    if (!app) return;
    if (!canReviewStage(req.user.role, roleWaitedFor(app))) return res.status(409).json({ success: false, message: 'This application is not waiting for you.' });
    if (app.HeldBy != null) {
      return res.status(409).json({ success: false, message: H.holds(app, req.user) ? 'This application is already yours.' : notYours(app) });
    }
    const full = await overLimit(req.user.memberID);
    if (full) return res.status(409).json({ success: false, message: full });
    if (!(await H.changeHolder(app, H.heldBy(me(req.user))))) {
      return res.status(409).json({ success: false, message: 'A colleague took this application just now.' });
    }
    await H.record(req.user, 'application taken', app);
    res.json({ success: true, message: 'This application is now yours.' });
  } catch(e) { serverError(res, e); }
});

// The holder hands it back to the shared list
router.post('/applications/:id/release', async (req, res) => {
  try {
    const app = await discussedApplication(req, res);
    if (!app) return;
    if (!H.holds(app, req.user)) return res.status(409).json({ success: false, message: 'This application is not yours to hand back.' });
    if (!(await H.changeHolder(app, H.FREE))) return res.status(409).json({ success: false, message: changedMeanwhile });
    await H.record(req.user, 'application handed back', app);
    res.json({ success: true, message: 'Handed back. It is on the shared list again.' });
  } catch(e) { serverError(res, e); }
});

// The holder passes it to a named colleague of the same role
router.post('/applications/:id/pass', async (req, res) => {
  try {
    const app = await discussedApplication(req, res);
    if (!app) return;
    if (!H.holds(app, req.user)) return res.status(409).json({ success: false, message: 'This application is not yours to pass on.' });
    const id = memberIdParam(req.body.memberId);
    const target = id && id !== req.user.memberID ? (await possibleHolders(app)).find((m) => m.MemberID === id) : null;
    if (!target) return res.status(400).json({ success: false, message: 'Please choose a colleague with the same role.' });
    const full = await overLimit(target.MemberID, target.Name);
    if (full) return res.status(409).json({ success: false, message: full });
    if (!(await H.changeHolder(app, H.heldBy(target)))) return res.status(409).json({ success: false, message: changedMeanwhile });
    await H.record(req.user, 'application passed', app, { to: target.MemberID });
    tellNewHolder(target, app, req.user.name);
    res.json({ success: true, message: `Passed to ${target.Name}.` });
  } catch(e) { serverError(res, e); }
});

// The Administrator gives it to someone else, or puts it back on the list, with a reason. The limit does not apply.
router.post('/applications/:id/assign', async (req, res) => {
  try {
    if (!isAdmin(req.user.role)) return res.status(403).json({ success: false, message: 'Only an Administrator can reassign an application.' });
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    if (!reason) return res.status(400).json({ success: false, message: 'Please give a reason.' });
    const app = await discussedApplication(req, res);
    if (!app) return;
    if (!roleWaitedFor(app)) return res.status(409).json({ success: false, message: 'This application is not waiting for the office.' });
    let target = null;
    if (req.body.memberId !== null) {
      const id = memberIdParam(req.body.memberId);
      target = id ? (await possibleHolders(app)).find((m) => m.MemberID === id) : null;
      if (!target) return res.status(400).json({ success: false, message: 'Please choose someone with the role this stage needs.' });
      if (target.MemberID === app.HeldBy) return res.status(400).json({ success: false, message: `${target.Name} already has it.` });
    } else if (app.HeldBy == null) {
      return res.status(400).json({ success: false, message: 'It is already on the shared list.' });
    }
    const from = app.HeldBy ?? null;
    if (!(await H.changeHolder(app, target ? H.heldBy(target) : H.FREE))) return res.status(409).json({ success: false, message: changedMeanwhile });
    await H.record(req.user, 'application reassigned', app, { from, to: target ? target.MemberID : null, reason });
    if (target) tellNewHolder(target, app, req.user.name);
    res.json({ success: true, message: target ? `Given to ${target.Name}.` : 'Put back on the shared list.' });
  } catch(e) { serverError(res, e); }
});

router.get('/applications/:id', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    await H.sweep();
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID === req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    // Staff opening an application is recorded before anything is shown (spec P15). Never the personal data itself.
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'application opened', Target: app.AppUID || String(app.AppID), Detail: { appId: app.AppID, role: req.user.role } });
    const [progress] = await documentProgress([app]);
    const waitingFor = roleWaitedFor(app);
    // Payments are for the Trustee / Treasurer to record and for the Administrator to see
    const canSeePayments = isTrustee(req.user.role) || req.user.role === 'Account Trustee' || isAdmin(req.user.role);
    const payments = canSeePayments ? await Payment.find({ AppID: appId }).sort({ PaymentID: 1 }) : [];
    const { quietDays } = await H.holdSettings();
    const mine = H.holds(app, req.user);
    const canReassign = isAdmin(req.user.role) && waitingFor !== null;
    // Whom it can go to: the holder picks a colleague; the Administrator picks anyone with the stage's role
    const colleagues = mine || canReassign
      // With their Busy or Away in words, so work is passed knowingly (it is never refused for it; spec R74)
      ? (await possibleHolders(app)).filter((m) => m.MemberID !== app.HeldBy).map((m) => ({ MemberID: m.MemberID, Name: m.Name, StatusText: statusOf(m.Status)?.StatusText || '' }))
      : [];
    // The Verifier is told about another application still going for the same student (R17); the Trustee / Treasurer
    // and the Administrator see what is left in this year's budget for this kind of support (R33, §7.1.1)
    const extra = { Changes: changesFor(req.user.role, app) }; // what the family changed after it was sent back (R8)
    // The family changed something the Verifier checked, not checked again yet (spec R73)
    extra.HouseholdRecheck = R.isPending(await Household.findOne({ FamilyID: app.FamilyID }));
    if (req.user.role === 'Verifier') extra.SameStudent = await sameStudent(app);
    else extra.GivenThisYear = await givenThisYear(app); // the yearly limit (R75); the Verifier does not see amounts
    const held = await heldAsSame(app); // may be the same person as someone in another family, or found to be (R17, §4.1)
    extra.SameElsewhere = Boolean(held);
    extra.SameHeldWhy = held || '';
    if (isTrustee(req.user.role) || req.user.role === 'Account Trustee' || isAdmin(req.user.role)) extra.BudgetLeft = await remainingFor(app);
    res.json({
      success: true,
      application: { ...viewFor(req.user.role, app), WaitingDays: daysSince(app.SubmittedDate), PaidAmount: app.PaidAmount || 0, ...progress, ...extra },
      history: historyFor(req.user.role, app),
      payments,
      waitingFor,
      // Only the person holding it acts on it (spec R68)
      canAct: waitingFor !== null && canReviewStage(req.user.role, waitingFor) && mine,
      canTake: waitingFor !== null && canReviewStage(req.user.role, waitingFor) && app.HeldBy == null,
      canReassign,
      hold: holdView(app, req.user, quietDays),
      colleagues,
    });
  } catch(e) { serverError(res, e); }
});

// ── Staff discussion on one application (spec R57–R61) ─────────
// Any staff member who may open the application reads all of it; the Administrator reads but does not write.
// The family never gets these (they are not part of anything sent to a family).

async function discussedApplication(req, res) {
  const appId = parseInt(req.params.id);
  if (Number.isNaN(appId)) { res.status(400).json({ success: false, message: 'Invalid application' }); return null; }
  const app = await Application.findOne({ AppID: appId });
  if (!app || app.FamilyID === req.user.familyId) { res.status(404).json({ success: false, message: 'Application not found' }); return null; }
  return app;
}

// ── Team chat for all staff (spec R62–R65) ─────────────────────
// The team list shows name, role, designation and whether they are around only: never phone, email, address or photo.
const CHAT_MAX = 1000;
const CHAT_SHOWN = 100; // the latest messages when the chat is opened
const CHAT_MORE = 50; // each time older ones are asked for
const EMAIL_GAP_MS = 15 * 60 * 1000; // at most one mention email to a person in this time
const ROLE_ORDER = { Verifier: 0, Committee: 1, 'Education Committee Member': 1, 'Account Committee Member': 1, Trustee: 2, 'Education Trustee': 2, 'Account Trustee': 2, Admin: 3 };
const CASE_TAG = /#(APP-\d{2}-\d{4})/g;

// Statuses that have ended are removed, so only one that still runs is ever kept (spec R74)
const dropEndedStatuses = () => Member.updateMany({ 'Status.Until': { $lte: new Date() } }, { $set: { Status: null } });

router.get('/team', async (req, res) => {
  try {
    await dropEndedStatuses();
    const people = await Member.find({ Role: { $in: STAFF_ROLES } });
    const team = people
      // Whether they are around, in words only: never the time itself (spec R74); and Busy or Away while it lasts
      .map((m) => ({ MemberID: m.MemberID, Name: m.Name, Role: m.Role, Designation: m.Designation || '', ...presenceOf(m.MemberID === req.user.memberID ? new Date() : m.LastActiveAt), ...statusOf(m.Status) }))
      .sort((a, b) => ROLE_ORDER[a.Role] - ROLE_ORDER[b.Role] || a.Name.localeCompare(b.Name));
    res.json({ success: true, team });
  } catch(e) { serverError(res, e); }
});

// Your own Busy or Away (spec R74). Only ever the signed-in person's own: nobody sets it for someone else.
router.get('/status', async (req, res) => {
  try {
    await dropEndedStatuses();
    const me = await Member.findOne({ MemberID: req.user.memberID });
    res.json({ success: true, status: statusOf(me?.Status) });
  } catch(e) { serverError(res, e); }
});

router.put('/status', async (req, res) => {
  try {
    const chosen = statusFrom(req.body);
    if (chosen.error) return res.status(400).json({ success: false, message: chosen.error });
    await Member.updateOne({ MemberID: req.user.memberID }, { $set: { Status: chosen.value } });
    const status = statusOf(chosen.value);
    res.json({ success: true, status, message: status ? `Your status is now: ${status.StatusText}.` : 'Your status is cleared.' });
  } catch(e) { serverError(res, e); }
});

// Where an application is, in a few words, for a link in a message
const stageOf = (app) => {
  if (app.Status === 'Returned for corrections') return 'With the family';
  if (app.Status === 'Rejected') return 'Not approved';
  if (['Paid', 'Withdrawn'].includes(app.Status)) return app.Status;
  if (app.Status === 'Approved') return 'Approved, waiting for payment';
  return (app.WorkflowVersion === 2 ? STEP_NAMES : LEGACY_STEP_NAMES)[(app.CurrentStep || 1) - 1] || app.Status;
};

// One message as a staff member sees it. A hidden message never carries its text.
// A short quote of the message being answered. A removed message is never quoted.
const QUOTE_LENGTH = 140;
const quoteOf = (q) => (q ? {
  MessageID: q.MessageID, ByName: q.ByName, Hidden: !!q.HiddenAt,
  Text: q.HiddenAt ? '' : (q.Text.length > QUOTE_LENGTH ? `${q.Text.slice(0, QUOTE_LENGTH).trimEnd()}…` : q.Text),
} : null);

// The messages these ones answer, looked up once for the whole set
async function quotesFor(rows) {
  const ids = [...new Set(rows.map((m) => m.ReplyTo).filter((id) => Number.isInteger(id)))];
  if (ids.length === 0) return new Map();
  const found = await TeamMessage.find({ MessageID: { $in: ids } });
  return new Map(found.map((q) => [q.MessageID, q]));
}

const chatView = (m, user, quotes = new Map()) => {
  const reported = m.ReportedBy || [];
  return {
    MessageID: m.MessageID, ByName: m.ByName, ByRole: m.ByRole, At: m.At,
    // What it answers; still shown when the answer itself was removed, so the thread keeps its shape
    ReplyTo: Number.isInteger(m.ReplyTo) ? (quoteOf(quotes.get(m.ReplyTo)) || { MessageID: m.ReplyTo, ByName: '', Hidden: true, Text: '' }) : null,
    Text: m.HiddenAt ? '' : m.Text,
    Hidden: !!m.HiddenAt,
    Mine: m.ByMemberID === user.memberID,
    MentionsMe: (m.Mentions || []).includes(user.memberID),
    ReportedByMe: reported.includes(user.memberID),
    // Only an Administrator sees how many have reported it
    ...(isAdmin(user.role) ? { Reports: reported.length } : {}),
  };
};

// An application in a message is shown by name and stage, and only if this staff member may open it
async function chatCases(messages, user) {
  const tags = [...new Set(messages.filter((m) => !m.HiddenAt).flatMap((m) => [...m.Text.matchAll(CASE_TAG)].map((x) => x[1])))];
  if (tags.length === 0) return {};
  const found = await Application.find({ AppUID: { $in: tags } });
  const cases = {};
  for (const app of found) {
    if (app.FamilyID === user.familyId) continue;
    cases[app.AppUID] = { AppID: app.AppID, ApplicantName: app.ApplicantName, Stage: stageOf(app) };
  }
  return cases;
}

const idParam = (v) => (v === undefined ? undefined : /^\d{1,12}$/.test(String(v)) ? parseInt(v, 10) : NaN);

// No parameter: the latest messages (and marks the chat as read). ?after=ID: only what is newer, plus anything hidden since ?since=.
// ?before=ID: an older set, for "Load earlier messages". Opening an older set does not count as reading.
router.get('/chat', async (req, res) => {
  try {
    const after = idParam(req.query.after);
    const before = idParam(req.query.before);
    if (Number.isNaN(after) || Number.isNaN(before) || (after !== undefined && before !== undefined)) {
      return res.status(400).json({ success: false, message: 'Invalid request' });
    }
    let rows;
    let hasMore = false;
    if (after !== undefined) {
      rows = await TeamMessage.find({ MessageID: { $gt: after } }).sort({ MessageID: 1 }).limit(CHAT_SHOWN);
    } else {
      const size = before !== undefined ? CHAT_MORE : CHAT_SHOWN;
      const got = await TeamMessage.find(before !== undefined ? { MessageID: { $lt: before } } : {}).sort({ MessageID: -1 }).limit(size + 1);
      hasMore = got.length > size;
      rows = got.slice(0, size).reverse();
    }
    const quotes = await quotesFor(rows);
    const out = { success: true, messages: rows.map((m) => chatView(m, req.user, quotes)), cases: await chatCases([...rows, ...quotes.values()], req.user), hasMore, now: new Date().toISOString() };
    if (after === undefined && before === undefined) {
      const read = await NoteRead.findOne({ MemberID: req.user.memberID, AppID: 0 });
      out.lastReadAt = read ? read.ReadAt : null;
    }
    if (after !== undefined && req.query.since && !Number.isNaN(Date.parse(req.query.since))) {
      const hidden = await TeamMessage.find({ HiddenAt: { $gt: new Date(req.query.since) } });
      out.hidden = hidden.map((m) => m.MessageID);
    }
    // Reading counts only when there is something new to see; nothing is saved on an empty refresh
    if (before === undefined && (after === undefined || rows.length > 0)) {
      await NoteRead.updateOne({ MemberID: req.user.memberID, AppID: 0 }, { $set: { ReadAt: new Date() } }, { upsert: true });
    }
    res.json(out);
  } catch(e) { serverError(res, e); }
});

// Just the two counts for the badge on the Team tab: cheap enough to ask every few seconds
router.get('/chat/unread', async (req, res) => {
  try {
    res.json({ success: true, ...(await chatCounts(req.user)) });
  } catch(e) { serverError(res, e); }
});

// Tell mentioned colleagues by email that someone mentioned them (never the message itself), at most once in 15 minutes each (spec R67)
function alertMentioned(people, by) {
  const link = `${process.env.FRONTEND_URL || 'https://bpmportal-frontend.vercel.app'}/team`;
  for (const person of people) {
    if (!person.Email) continue;
    // Mail errors often quote the address, so only the kind of error is logged
    alertOne(person, by, link).catch((e) => console.error('Team chat email failed:', e.code || e.name));
  }
}

// The time is claimed in one step before sending, so two mentions a moment apart cannot both send an email.
// If the email fails, the claim is given back so the next mention can try again.
async function alertOne(person, by, link) {
  const now = new Date();
  const claimed = await Member.updateOne(
    { MemberID: person.MemberID, $or: [{ ChatEmailedAt: null }, { ChatEmailedAt: { $lt: new Date(now.getTime() - EMAIL_GAP_MS) } }] },
    { $set: { ChatEmailedAt: now } },
  );
  if (claimed.modifiedCount !== 1) return;
  try {
    await mailer.sendMail({
      to: person.Email,
      subject: `${by.name} mentioned you in the Team chat`,
      text: `Hello ${person.Name},\n\n${by.name} mentioned you in the Team chat on Bharapar SETU. Sign in and open the Team tab to read it:\n${link}\n\nThe message itself is not included in this email.`,
    });
  } catch (e) {
    await Member.updateOne({ MemberID: person.MemberID, ChatEmailedAt: now }, { $unset: { ChatEmailedAt: 1 } });
    throw e;
  }
}

// The colleagues whose @Name is really in the text. Names are tried longest first and must end where the word ends,
// so "@Ravi Kumar" names Ravi Kumar only, not also a colleague called "Ravi".
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function namedIn(text, staff) {
  const names = [...new Set(staff.map((m) => m.Name).filter(Boolean))].sort((a, b) => b.length - a.length).map(escapeRegex);
  if (names.length === 0) return new Set();
  return new Set([...text.matchAll(new RegExp(`@(${names.join('|')})(?![\\p{L}\\p{N}])`, 'gu'))].map((x) => x[1]));
}

// Each staff member may post or report a limited number of times a minute, so one account cannot flood the chat
const chatLimiter = limits.chat;

router.post('/chat', chatLimiter, async (req, res) => {
  try {
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    if (!text) return res.status(400).json({ success: false, message: 'Please write a message.' });
    if (text.length > CHAT_MAX) return res.status(400).json({ success: false, message: `A message can be up to ${CHAT_MAX} characters.` });
    // Only staff can be mentioned; a person's own name is left out
    const asked = Array.isArray(req.body.mentions) ? req.body.mentions : [];
    if (asked.length > 20 || !asked.every((id) => Number.isInteger(id))) {
      return res.status(400).json({ success: false, message: 'Those people cannot be mentioned.' });
    }
    // A reply names the message it answers; it must be a message that is still there
    let replyTo = null;
    if (req.body.replyTo !== undefined && req.body.replyTo !== null) {
      if (!Number.isInteger(req.body.replyTo)) return res.status(400).json({ success: false, message: 'That message cannot be answered.' });
      replyTo = await TeamMessage.findOne({ MessageID: req.body.replyTo });
      if (!replyTo || replyTo.HiddenAt) return res.status(400).json({ success: false, message: 'That message is no longer there to answer.' });
    }
    let ids = [...new Set(asked)].filter((id) => id !== req.user.memberID);
    let mentioned = [];
    if (ids.length > 0) {
      const staff = await Member.find({ Role: { $in: STAFF_ROLES } });
      mentioned = staff.filter((m) => ids.includes(m.MemberID));
      if (mentioned.length !== ids.length) return res.status(400).json({ success: false, message: 'You can only mention staff.' });
      // Only people actually named in the message are told, so nobody can be notified without it showing
      const named = namedIn(text, staff);
      mentioned = mentioned.filter((m) => named.has(m.Name));
      ids = mentioned.map((m) => m.MemberID);
    }
    // The person being answered is told too, as with a mention: the quote shows them in the message
    if (replyTo && replyTo.ByMemberID !== req.user.memberID && !ids.includes(replyTo.ByMemberID)) {
      const author = await Member.findOne({ MemberID: replyTo.ByMemberID });
      if (author && STAFF_ROLES.includes(author.Role)) {
        ids.push(author.MemberID);
        mentioned.push(author);
      }
    }
    const message = await TeamMessage.create({
      MessageID: await getNextSequence('TeamMessage'),
      ByMemberID: req.user.memberID, ByName: req.user.name, ByRole: req.user.role, Text: text, Mentions: ids,
      ReplyTo: replyTo ? replyTo.MessageID : null,
    });
    await NoteRead.updateOne({ MemberID: req.user.memberID, AppID: 0 }, { $set: { ReadAt: new Date() } }, { upsert: true });
    // The text itself is not copied into the audit log
    await AuditLog.create({
      ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'team message', Target: 'team chat',
      Detail: { messageId: message.MessageID, mentions: ids.length, ...(replyTo ? { replyTo: replyTo.MessageID } : {}) },
    });
    alertMentioned(mentioned, req.user);
    res.json({ success: true, message: 'Message sent.' });
  } catch(e) { serverError(res, e); }
});

// Report a message from someone else because it has private details in it (spec R66). Only an Administrator sees the reports.
router.post('/chat/:id/report', chatLimiter, async (req, res) => {
  try {
    const id = idParam(req.params.id);
    if (id === undefined || Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid message' });
    const message = await TeamMessage.findOne({ MessageID: id });
    if (!message) return res.status(404).json({ success: false, message: 'Message not found' });
    if (message.ByMemberID === req.user.memberID) return res.status(400).json({ success: false, message: 'You wrote this message.' });
    if (message.HiddenAt) return res.status(409).json({ success: false, message: 'This message has already been removed.' });
    // Reporting again changes nothing, so it is not logged again either
    if ((message.ReportedBy || []).includes(req.user.memberID)) return res.json({ success: true, message: 'Thank you. An administrator will look at it.' });
    await TeamMessage.updateOne({ MessageID: id }, { $addToSet: { ReportedBy: req.user.memberID } });
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'team message reported', Target: 'team chat', Detail: { messageId: id } });
    res.json({ success: true, message: 'Thank you. An administrator will look at it.' });
  } catch(e) { serverError(res, e); }
});

// An Administrator hides a message. Its text is then never sent to anyone; the original is kept for the record.
router.post('/chat/:id/hide', async (req, res) => {
  try {
    if (!isAdmin(req.user.role)) return res.status(403).json({ success: false, message: 'Only an administrator can remove a message.' });
    const id = idParam(req.params.id);
    if (id === undefined || Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid message' });
    const message = await TeamMessage.findOne({ MessageID: id });
    if (!message) return res.status(404).json({ success: false, message: 'Message not found' });
    if (!message.HiddenAt) {
      await TeamMessage.updateOne({ MessageID: id }, { $set: { HiddenAt: new Date(), HiddenByName: req.user.name } });
      await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'team message hidden', Target: 'team chat', Detail: { messageId: id, reports: (message.ReportedBy || []).length } });
    }
    res.json({ success: true, message: 'The message was removed for everyone.' });
  } catch(e) { serverError(res, e); }
});

// The application as the answer to a decision or a payment: only what this role sees when it opens it (workflow.js),
// with its history. Never the whole record, which holds the family's income, the answers as first sent and, for the
// Verifier, the later stages' own notes.
const staffView = (role, app) => ({ ...viewFor(role, app), PaidAmount: app.PaidAmount || 0, History: historyFor(role, app) });

// Sensitive bank information is available only to the Account Trustee; IDs and roles always come from the session.
router.get('/loan-disbursements', async (req, res) => {
  try {
    if (req.user.role !== 'Account Trustee') return res.status(403).json({ success: false, message: 'Only the Account Trustee can review loan bank details.' });
    // Never the Account Trustee's own household's loans: another Trustee handles those (R25)
    const applications = (await Application.find({ WorkflowVersion: 2, Category: 'Education Loan', Status: { $in: ['Loan Approved', 'Bank Details Submitted', 'Loan Sanctioned'] }, FamilyID: { $ne: req.user.familyId } }).sort({ UpdatedAt: 1 }))
      .filter((app) => app.FamilyID !== req.user.familyId);
    const records = await LoanDisbursement.find({ AppID: { $in: applications.map((app) => app.AppID) } });
    const byApp = new Map(records.map((record) => [record.AppID, record]));
    const transfers = await LoanFundTransfer.find({ AppID: { $in: applications.map((app) => app.AppID) } }).sort({ TransferDate: 1, RecordedAt: 1 });
    const transfersByApp = new Map();
    for (const transfer of transfers) transfersByApp.set(transfer.AppID, [...(transfersByApp.get(transfer.AppID) || []), transfer]);
    res.json({ success: true, applications: applications.map((app) => {
      const record = byApp.get(app.AppID);
      const bank = loanDisbursement.readDetails(record);
      const transferredAmount = Number(record?.TransferredAmount) || 0;
      return { application: staffView(req.user.role, app), BankUnreadable: loanDisbursement.hasDetails(record) && !bank, bank: bank && { BankName: bank.BankName, AccountHolderName: bank.AccountHolderName, MaskedAccountNumber: loanDisbursement.maskAccount(bank.AccountNumber), IFSC: bank.IFSC }, PDCRequired: record?.PDCRequired || loanDisbursement.pdcCount(app.ApprovedAmount), RepaymentTermMonths: record?.RepaymentTermMonths || Number(app.Details?.result?.repayMonths) || loanDisbursement.LOAN_TENURE_MONTHS, RepaymentStartDate: record?.RepaymentStartDate || null, SubmittedAt: record?.SubmittedAt || null, TransferStatus: record?.TransferStatus || (app.Status === 'Loan Sanctioned' ? 'Sanctioned - awaiting fund transfer' : ''), TransferredAmount: transferredAmount, RemainingAmount: Math.max(0, Number(app.ApprovedAmount) - transferredAmount), Transfers: (transfersByApp.get(app.AppID) || []).map((transfer) => ({ TransferID: transfer._id, Amount: transfer.Amount, TransferDate: transfer.TransferDate, TransactionReference: transfer.TransactionReference, Method: transfer.Method, Remarks: transfer.Remarks, EnteredByName: transfer.EnteredByName, RecordedAt: transfer.RecordedAt, ReceiptFileName: transfer.ReceiptFileName || '' })), DisbursementHistory: record?.History || [] };
    }) });
  } catch (error) { serverError(res, error); }
});

// The full account number, for the Account Trustee to check it and to pay (spec §7.1.1: bank details at the payment
// stage). One loan at a time, only while it is being checked or still has money to send, never their own household's,
// and each time is recorded (who and when, never the number; P15). The list above carries only the last four digits.
router.get('/loan-disbursements/:id/account-number', async (req, res) => {
  try {
    if (req.user.role !== 'Account Trustee') return res.status(403).json({ success: false, message: 'Only the Account Trustee can see the full account number.' });
    const appId = parseInt(req.params.id, 10);
    if (!Number.isInteger(appId)) return res.status(400).json({ success: false, message: 'Invalid request.' });
    const app = await Application.findOne({ AppID: appId, WorkflowVersion: 2, Category: 'Education Loan' });
    if (!app || app.FamilyID === req.user.familyId) return res.status(404).json({ success: false, message: 'Loan application not found.' });
    const record = await LoanDisbursement.findOne({ AppID: appId, FamilyID: app.FamilyID });
    const needed = app.Status === 'Bank Details Submitted' || (app.Status === 'Loan Sanctioned' && record?.TransferStatus !== 'Disbursed');
    if (!record || !needed) return res.status(409).json({ success: false, message: 'The full account number is shown only while the loan is being checked or still has money to send.' });
    const bank = loanDisbursement.readDetails(record);
    if (!bank) return res.status(409).json({ success: false, message: 'The saved bank details cannot be read.' });
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'bank account number opened', Target: app.AppUID || String(appId), Detail: { appId } });
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, AccountNumber: bank.AccountNumber });
  } catch (error) { serverError(res, error); }
});

router.post('/loan-disbursements/:id/transfers', (req, res, next) => loanReceiptUpload.single('receipt')(req, res, (error) => {
  if (!error) return next();
  return res.status(400).json({ success: false, message: error.code === 'LIMIT_FILE_SIZE' ? 'The receipt is larger than 5 MB.' : 'We could not read the receipt file.' });
}), async (req, res) => {
  try {
    if (req.user.role !== 'Account Trustee') return res.status(403).json({ success: false, message: 'Only the Account Trustee can record a loan fund transfer.' });
    const appId = parseInt(req.params.id, 10);
    const amount = Number(req.body?.amount);
    const transferDate = loanDisbursement.dateValue(req.body?.transferDate);
    const reference = String(req.body?.transactionReference || '').trim().toUpperCase();
    const method = String(req.body?.method || '').trim().toUpperCase();
    const remarks = typeof req.body?.remarks === 'string' ? req.body.remarks.trim().slice(0, 1000) : '';
    if (!Number.isInteger(appId) || !(amount > 0) || !Number.isFinite(amount) || Math.round(amount * 100) !== amount * 100
      || !transferDate || transferDate > new Date(isoDay(new Date()))
      || !/^[A-Z0-9/-]{6,40}$/.test(reference) || !['NEFT', 'RTGS', 'IMPS', 'OTHER'].includes(method)) {
      return res.status(400).json({ success: false, message: 'Enter a valid amount, transfer date, transaction reference and payment method.' });
    }
    const app = await Application.findOne({ AppID: appId, WorkflowVersion: 2, Category: 'Education Loan', Status: 'Loan Sanctioned' });
    // Never on their own household's loan (R25): as if it were not there
    if (app && app.FamilyID === req.user.familyId) return res.status(404).json({ success: false, message: 'Loan application not found.' });
    const record = await LoanDisbursement.findOne({ AppID: appId, FamilyID: app?.FamilyID });
    if (!app || !record || record.TrusteeDecision !== 'approved') return res.status(409).json({ success: false, message: 'Only a sanctioned loan can receive a fund transfer.' });
    const approved = Number(app.ApprovedAmount) || 0;
    const transferred = Number(record.TransferredAmount) || 0;
    if (!record.TransferStatus || record.TransferredAmount === undefined) {
      record.TransferStatus = transferred >= approved ? 'Disbursed' : transferred > 0 ? 'Partially Disbursed' : 'Sanctioned - awaiting fund transfer';
      record.TransferredAmount = transferred;
      await record.save();
    }
    if (!(approved > 0) || amount > approved - transferred) return res.status(409).json({ success: false, message: 'The transfer amount cannot exceed the remaining sanctioned amount.' });

    let receipt = null;
    if (req.file) {
      if (!storage.isConfigured()) return res.status(503).json({ success: false, message: 'Receipt upload is not set up yet. Please try again later.' });
      const type = sniffType(req.file.buffer);
      if (!type) return res.status(400).json({ success: false, message: 'Upload a PDF, JPG or PNG receipt.' });
      receipt = { StorageKey: storage.newKey(appId, type.ext), FileName: String(req.file.originalname || 'receipt').slice(0, 120), MimeType: type.mime, Size: req.file.size };
      await storage.save(receipt.StorageKey, req.file.buffer);
    }

    let transfer;
    try {
      transfer = await LoanFundTransfer.create({
        AppID: appId, FamilyID: app.FamilyID, Amount: amount, TransferDate: transferDate,
        TransactionReference: reference, ReferenceKey: reference, Method: method === 'OTHER' ? 'Other' : method,
        Remarks: remarks, EnteredBy: req.user.memberID, EnteredByName: req.user.name,
        ...(receipt ? { ReceiptStorageKey: receipt.StorageKey, ReceiptFileName: receipt.FileName, ReceiptMimeType: receipt.MimeType, ReceiptSize: receipt.Size } : {}),
      });
    } catch (error) {
      if (receipt) await storage.remove(receipt.StorageKey).catch(() => {});
      if (error?.code === 11000) return res.status(409).json({ success: false, message: 'That transaction reference has already been recorded.' });
      throw error;
    }

    const newTotal = Math.round((transferred + amount) * 100) / 100;
    const complete = newTotal >= approved;
    const now = new Date();
    const updated = await LoanDisbursement.findOneAndUpdate(
      { AppID: appId, FamilyID: app.FamilyID, TransferredAmount: transferred, $or: [
        { TransferStatus: { $in: ['Sanctioned - awaiting fund transfer', 'Partially Disbursed'] } },
        { TransferStatus: { $exists: false } },
      ] },
      { $inc: { TransferredAmount: amount }, $set: { TransferStatus: complete ? 'Disbursed' : 'Partially Disbursed', UpdatedAt: now },
        $push: { History: { At: now, By: req.user.name, ByMemberID: req.user.memberID, ByRole: req.user.role, Action: 'loan fund transfer recorded', Amount: amount, TransactionReference: reference, Method: transfer.Method, Comment: remarks } } },
      { new: true },
    );
    if (!updated) {
      await LoanFundTransfer.deleteOne({ _id: transfer._id });
      if (receipt) await storage.remove(receipt.StorageKey).catch(() => {});
      return res.status(409).json({ success: false, message: 'The disbursement changed while saving. Reload and try again.' });
    }
    // What has been sent goes on the application too, where budgets and totals read it. $max: a slower request never lowers it.
    await Application.updateOne({ AppID: appId, FamilyID: app.FamilyID }, { $max: { PaidAmount: updated.TransferredAmount } });
    const remaining = Math.max(0, Math.round((approved - Number(updated.TransferredAmount)) * 100) / 100);
    await notifyApplicant(app, 'loan transfer recorded', `${reference.slice(-4)}|${amount}|${remaining}`);
    if (complete) {
      await notifyApplicant(app, 'loan fully disbursed', `${reference.slice(-4)}|${amount}|0`);
      let successfulTransfers = [transfer];
      try { successfulTransfers = await LoanFundTransfer.find({ AppID: appId, FamilyID: app.FamilyID }).sort({ TransferDate: 1, RecordedAt: 1 }); }
      catch (error) { console.error(`Could not load transfer references for final email ${app.AppUID}: ${error?.code || error?.name || 'Database error'}`); }
      await sendFinalLoanEmailOnce(app, 'disbursement', {
        total: Number(updated.TransferredAmount),
        date: transfer.TransferDate,
        references: successfulTransfers.map((row) => row.TransactionReference),
      });
    }
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'loan fund transfer recorded', Target: app.AppUID || String(appId), Detail: { appId, amount, remaining, method: transfer.Method } });
    res.json({ success: true, message: complete ? 'The full sanctioned loan amount has been disbursed.' : 'Loan transfer recorded.', transfer: { Amount: transfer.Amount, TransferDate: transfer.TransferDate, TransactionReference: transfer.TransactionReference, Method: transfer.Method, Remarks: transfer.Remarks, EnteredByName: transfer.EnteredByName, RecordedAt: transfer.RecordedAt, ReceiptFileName: transfer.ReceiptFileName || '' }, TransferStatus: updated.TransferStatus, TransferredAmount: updated.TransferredAmount, RemainingAmount: remaining });
  } catch (error) { serverError(res, error); }
});

router.post('/loan-disbursements/:id/decision', async (req, res) => {
  try {
    if (req.user.role !== 'Account Trustee') return res.status(403).json({ success: false, message: 'Only the Account Trustee can verify loan bank details.' });
    const appId = parseInt(req.params.id, 10);
    const action = String(req.body?.action || '');
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0, 1000) : '';
    if (!Number.isInteger(appId) || !['approve', 'return'].includes(action)) return res.status(400).json({ success: false, message: 'Invalid request.' });
    if (action !== 'approve' && !comment) return res.status(400).json({ success: false, message: 'Give a reason the applicant can read.' });
    const app = await Application.findOne({ AppID: appId, WorkflowVersion: 2, Category: 'Education Loan' });
    // Never on their own household's loan (R25): as if it were not there
    if (app && app.FamilyID === req.user.familyId) return res.status(404).json({ success: false, message: 'Loan application not found.' });
    const record = await LoanDisbursement.findOne({ AppID: appId, FamilyID: app?.FamilyID });
    if (!app || app.Status !== 'Bank Details Submitted' || !loanDisbursement.hasDetails(record)) return res.status(409).json({ success: false, message: 'This loan is not waiting for bank detail verification.' });
    if (record.ApprovedAmount !== app.ApprovedAmount || record.PDCRequired !== loanDisbursement.pdcCount(app.ApprovedAmount)) return res.status(409).json({ success: false, message: 'The saved amount or PDC requirement does not match this application.' });
    // Never sanction details nobody can read: the family is asked to send them again instead
    if (action === 'approve' && !loanDisbursement.readDetails(record)) return res.status(409).json({ success: false, message: 'The saved bank details cannot be read. Return them for correction so the family sends them again.' });
    const from = app.Status;
    const now = new Date();
    if (action === 'approve') {
      if (!record.RepaymentStartDate || !(record.RepaymentStartDate instanceof Date) || Number.isNaN(record.RepaymentStartDate.getTime())) return res.status(409).json({ success: false, message: 'A valid repayment start date is required before sanction.' });
      app.Status = 'Loan Sanctioned';
      app.SubStatus = 'Sanctioned; repayment completion has not been confirmed';
      app.History = [...(app.History || []), { At: now, By: req.user.name, ByMemberID: req.user.memberID, ByRole: req.user.role, Stage: 'Loan disbursement', Action: 'loan sanctioned', From: from, To: app.Status, Amount: app.ApprovedAmount, Comment: '' }];
      record.TrusteeDecision = 'approved';
      record.TrusteeComment = '';
      record.VerifiedBy = req.user.memberID;
      record.VerifiedByName = req.user.name;
      record.VerifiedAt = now;
      record.SanctionedAt = now;
      record.TransferStatus = 'Sanctioned - awaiting fund transfer';
      record.TransferredAmount = 0;
      record.RepaymentDeadline = loanDisbursement.addMonths(record.RepaymentStartDate, record.RepaymentTermMonths || Number(app.Details?.result?.repayMonths) || loanDisbursement.LOAN_TENURE_MONTHS);
      record.RepaymentStatus = 'Not confirmed complete';
    } else {
      app.Status = 'Bank Details Returned';
      app.SubStatus = 'Account Trustee asked for a correction';
      record.TrusteeDecision = 'returned';
      record.TrusteeComment = comment;
      record.VerifiedBy = req.user.memberID;
      record.VerifiedByName = req.user.name;
      record.VerifiedAt = now;
    }
    const actionText = action === 'approve' ? 'loan sanctioned' : 'bank details returned';
    record.History = [...(record.History || []), { At: now, By: req.user.name, ByMemberID: req.user.memberID, ByRole: req.user.role, Action: actionText, Comment: comment }];
    record.UpdatedAt = now;
    app.UpdatedAt = now;
    await app.save();
    await record.save();
    if (action === 'approve') {
      await notifyApplicant(app, 'loan sanctioned');
      await sendLoanEmailOnce(app, 'sanction');
    } else await notifyApplicant(app, 'bank details returned', comment);
    await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, Action: actionText, Target: app.AppUID || String(app.AppID), Detail: { appId, pdcCount: record.PDCRequired } });
    res.json({ success: true, message: action === 'approve' ? 'Loan sanctioned. No transfer of funds has been recorded.' : 'Bank details returned to the applicant.', status: app.Status });
  } catch (error) { serverError(res, error); }
});

router.post('/applications/:id/loan-email/retry', async (req, res) => {
  try {
    if (!isAdmin(req.user.role)) return res.status(403).json({ success: false, message: 'Only an Administrator can retry a loan email.' });
    const appId = parseInt(req.params.id, 10);
    const kind = String(req.body?.kind || '');
    if (!Number.isInteger(appId) || !['approval', 'disbursement'].includes(kind)) return res.status(400).json({ success: false, message: 'Choose a valid loan email to retry.' });
    const app = await Application.findOne({ AppID: appId, WorkflowVersion: 2, Category: 'Education Loan' });
    if (!app) return res.status(404).json({ success: false, message: 'Loan application not found.' });
    if (kind === 'approval') {
      const approved = (app.History || []).some((event) => event.Stage === V2_STAGE_NAMES[4] && event.Action === 'approved');
      if (!approved || !['Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned'].includes(app.Status)) {
        return res.status(409).json({ success: false, message: 'Final Account Trustee approval has not been recorded.' });
      }
      if (!['failed', 'not_configured'].includes(app.LoanApprovalEmailStatus)) return res.status(409).json({ success: false, message: 'Only a failed final approval email can be retried.' });
      const result = await sendFinalLoanEmailOnce(app, 'approval');
      const latest = await Application.findOne({ AppID: appId }).select('LoanApprovalEmailStatus LoanApprovalEmailError');
      return res.json({ success: result.status === 'sent', message: result.status === 'sent' ? 'Final approval email sent.' : 'Final approval email retry finished.', status: latest?.LoanApprovalEmailStatus || result.status, error: latest?.LoanApprovalEmailError || '' });
    }
    const record = await LoanDisbursement.findOne({ AppID: appId, FamilyID: app.FamilyID });
    if (!record || record.TransferStatus !== 'Disbursed' || Number(record.TransferredAmount) < Number(app.ApprovedAmount)) {
      return res.status(409).json({ success: false, message: 'The full sanctioned amount has not been transferred.' });
    }
    if (!['failed', 'not_configured'].includes(app.LoanDisbursementEmailStatus)) return res.status(409).json({ success: false, message: 'Only a failed final disbursement email can be retried.' });
    const successfulTransfers = await LoanFundTransfer.find({ AppID: appId, FamilyID: app.FamilyID }).sort({ TransferDate: 1, RecordedAt: 1 });
    const result = await sendFinalLoanEmailOnce(app, 'disbursement', {
      total: Number(record.TransferredAmount),
      date: successfulTransfers.at(-1)?.TransferDate,
      references: successfulTransfers.map((row) => row.TransactionReference),
    });
    const latest = await Application.findOne({ AppID: appId }).select('LoanDisbursementEmailStatus LoanDisbursementEmailError');
    res.json({ success: result.status === 'sent', message: result.status === 'sent' ? 'Final disbursement email sent.' : 'Final disbursement email retry finished.', status: latest?.LoanDisbursementEmailStatus || result.status, error: latest?.LoanDisbursementEmailError || '' });
  } catch (error) { serverError(res, error); }
});

router.post('/applications/:id/review', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    const { action, approvedAmount } = req.body;
    const remarks = typeof req.body.remarks === 'string' ? req.body.remarks.trim() : '';
    // 'revise_amount' (the Trustee proposes an amount and the family accepts or declines) is switched off: it is the
    // offer step that is on hold (spec R26, Q19; owner, 19 Dec 2026). Its code below stays for when it is decided.
    const VALID_ACTIONS = ['approve', 'reject', 'return', 'request_docs', 'discrepancy', 'request_clarification', 'return_to_committee'];
    if (Number.isNaN(appId) || !VALID_ACTIONS.includes(action)) {
      return res.status(400).json({ success: false, message: 'Invalid request' });
    }
    const missingDocs = Array.isArray(req.body.missingDocs)
      ? [...new Set(req.body.missingDocs.map((d) => String(d || '').trim()).filter(Boolean))].slice(0, 20)
      : [];
    const discrepancyType = typeof req.body.discrepancyType === 'string' ? req.body.discrepancyType.trim().slice(0, 120) : '';
    // Not approving, or sending back, always needs a reason the family can read
    if (action !== 'approve' && !remarks && !(action === 'request_docs' && missingDocs.length > 0)) {
      return res.status(400).json({ success: false, message: 'Please give a reason.' });
    }

    const app = await Application.findOne({ AppID: appId });
    // Staff never act on their own family's application
    if (!app || app.FamilyID === req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    if (app.Status === RETURNED) {
      return res.status(409).json({ success: false, message: 'This application is with the family for corrections.' });
    }
    const needed = roleWaitedFor(app);
    if (!needed) {
      return res.status(409).json({ success: false, message: 'This application is not waiting for a decision.' });
    }
    if (!canReviewStage(req.user.role, needed)) {
      return res.status(403).json({ success: false, message: `This application is waiting for the ${needed}.` });
    }
    if (app.WorkflowVersion === 2 && app.CurrentStep === 5 && ['Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned'].includes(app.Status)) {
      return res.status(409).json({ success: false, message: 'This application has final approval and is waiting for payment.' });
    }
    if (!H.holds(app, req.user)) return res.status(409).json({ success: false, message: notYours(app) });

    const step = app.CurrentStep;
    const stageNames = app.WorkflowVersion === 2 ? STEP_NAMES : LEGACY_STEP_NAMES;
    const stepName = stageNames[step - 1];
    const from = app.Status;
    let outcome;
    let overBudget = false;
    let extraHistory = {};
    const steps = []; // the stage trail to update, written only once the application itself is saved

    if (['request_docs', 'discrepancy'].includes(action) && ![1, 2].includes(step)) {
      return res.status(403).json({ success: false, message: 'This action is only available during Document check or Committee review.' });
    }
    if (action === 'request_clarification' && !(app.WorkflowVersion === 2 ? [2, 3, 4, 5].includes(step) : [2, 3].includes(step))) {
      return res.status(403).json({ success: false, message: 'Clarification can only be requested during Committee or Trustee review.' });
    }
    if (['return_to_committee', 'revise_amount'].includes(action) && step !== 3) {
      return res.status(403).json({ success: false, message: 'Only the Trustee can perform this action at Financial approval.' });
    }

    if (action === 'approve') {
      if (step === 3 && app.RevisionConsentStatus === 'Pending') {
        return res.status(409).json({ success: false, message: 'Waiting for the student to accept or decline the revised amount before final approval.' });
      }
      const held = await heldAsSame(app);
      if (held) return res.status(409).json({ success: false, message: held });
      if (step === 4 && app.WorkflowVersion !== 2) {
        return res.status(409).json({ success: false, message: 'This application is approved and waiting for payment.' });
      }
      if (step === 1) {
        // Every document the family uploaded has to be checked and accepted before it goes on
        const [progress] = await documentProgress([app]);
        if (progress.DocsAccepted < progress.DocsRequired) {
          return res.status(400).json({
            success: false,
            message: `Please accept every document first. ${progress.DocsRequired - progress.DocsAccepted} still to check.`,
          });
        }
      }
      let amount = app.ApprovedAmount || app.AmountRequested;
      if (step >= 2 && (step <= 3 || app.WorkflowVersion === 2)) {
        // Nothing is assumed: whoever decides the amount has to say what it is
        if (approvedAmount === undefined || approvedAmount === null || approvedAmount === '') {
          return res.status(400).json({ success: false, message: 'Please enter the amount you are approving.' });
        }
        amount = Number(approvedAmount);
        // For a scholarship the saved amount is the costs still to cover (the family names none, spec §5.3); for a loan
        // it is what the family asked to borrow
        const needed = app.Category === 'Education Loan' ? 'what was asked' : 'the costs still to cover';
        if (!(amount > 0) || amount > app.AmountRequested) {
          return res.status(400).json({ success: false, message: `The amount must be more than 0 and no more than ${needed}.` });
        }
        if (amount < app.AmountRequested && !remarks) {
          return res.status(400).json({ success: false, message: `Please give a reason for approving less than ${needed}.` });
        }
        // The policy limit is mandatory: even the committee cannot approve more than the rules allow. The exception
        // path (recorded reason plus trustee approval, spec §8) is not built, so no exception can be made here.
        const result = app.Details?.result || {};
        const capValue = result.loanOnly ? result.loanMax : result.eligibleAmount;
        if (capValue !== undefined && capValue !== null) {
          const policyCap = Number(capValue);
          if (Number.isFinite(policyCap) && amount > policyCap) {
            const message = result.loanOnly
              ? `The policy allows a loan of at most ₹${policyCap.toLocaleString('en-IN')} a year for this course.`
              : policyCap > 0
                ? `The policy allows at most ₹${policyCap.toLocaleString('en-IN')} for this application.`
                : 'The policy does not allow a scholarship for this application.';
            return res.status(400).json({ success: false, message });
          }
        }
        app.ApprovedAmount = amount;
      }
      // Rule 7D: the Education Committee may convert a PG/professional loan, in whole or part, to a scholarship
      // for a special case with a last result above 80%. The amount approved is still entered by the committee.
      if (req.body.convertLoan === true) {
        if (!isCommittee(req.user.role) || step !== 2) {
          return res.status(400).json({ success: false, message: 'Only the Education Committee at Committee review can convert a loan to a scholarship.' });
        }
        const result = app.Details?.result || {};
        const answers = app.Details?.answers || {};
        const lastPct = Number(answers.lastResultPct ?? app.MarksPercent) || 0;
        if (app.Category !== 'Education Loan' || !result.loanOnly || answers.eduLevel !== 'pg') {
          return res.status(400).json({ success: false, message: 'Only a post-graduation or professional loan can be converted to a scholarship.' });
        }
        if (!result.isSpecialCase || !(lastPct > POLICY.specialResultThreshold)) {
          return res.status(400).json({ success: false, message: 'A loan can be converted only for a special case with a last result above 80% (Rule 7D).' });
        }
        app.Category = 'Scholarship';
        app.History = [
          ...(app.History || []),
          { At: new Date(), By: req.user.name, ByMemberID: req.user.memberID, ByRole: req.user.role, Stage: stepName,
            Action: 'loan converted to scholarship', From: 'Education Loan', To: 'Scholarship',
            Comment: 'Rule 7D: converted by the Education Committee.' },
        ];
      }
      const threshold = await getSetting(APPROVAL_THRESHOLD, null);
      const next = afterApproval(app, amount, threshold);
      // A final approval that goes over what is left of this year's budget is warned about, never blocked (R34).
      // The person approving confirms, and that is recorded. Nothing is compared while no budget is set.
      if (APPROVED_STATUSES.includes(next.Status) && step !== 1) {
        const left = await remainingFor(app);
        overBudget = left !== null && amount > left;
        if (overBudget && req.body.overBudget !== true) {
          return res.status(409).json({
            success: false,
            code: 'OVER_BUDGET',
            message: `Approving this goes over what is left of this year's ${app.Category === 'Education Loan' ? 'loan' : 'scholarship'} budget. You can still approve it.`,
          });
        }
      }
      app.CurrentStep = next.CurrentStep;
      app.Status = next.Status;
      if (app.WorkflowVersion === 2) app.AssignedRole = next.AssignedRole || '';
      app.SubStatus = app.Status === 'Loan Approved' ? 'Bank details required before loan sanction' : next.Status === 'Approved' ? 'Approved' : app.WorkflowVersion === 2 ? `Forwarded to ${next.AssignedRole}` : next.CurrentStep === 3 ? 'Forwarded to Trustee' : 'Under Committee Review';
      if (step === 2 && remarks) app.CommitteeRemarks = remarks;
      if (step === 3 && remarks) app.TrusteeRemarks = remarks;
      outcome = 'approved';

      steps.push([step, { Status: 'Approved', ActionBy: req.user.name, ActionDate: new Date(), Comments: remarks }]);
      if (app.WorkflowVersion !== 2 && next.CurrentStep > step + 1) {
        // The committee decided on its own, so the Financial approval stage is skipped
        steps.push([step + 1, { Status: 'Skipped' }]);
      }
      if (next.Status !== 'Approved') steps.push([next.CurrentStep, { Status: 'In Progress' }]);
    } else if (action === 'request_docs') {
      if (missingDocs.length === 0) {
        return res.status(400).json({ success: false, message: 'Please specify which documents are missing.' });
      }
      const noteText = remarks || `Missing documents: ${missingDocs.join(', ')}.`;
      app.Status = RETURNED;
      app.SubStatus = 'Missing Documents';
      app.ReturnToStep = step;
      app.MissingDocs = missingDocs;
      app.Previous = null;
      if (step === 2) app.CommitteeRemarks = noteText;
      outcome = 'documents requested';
      extraHistory = { RequestedDocuments: missingDocs, Comment: noteText };
      steps.push([step, { Status: 'Returned', ActionBy: req.user.name, ActionDate: new Date(), Comments: noteText }]);
    } else if (action === 'discrepancy') {
      app.Status = RETURNED;
      app.SubStatus = 'Document Discrepancy';
      app.ReturnToStep = step;
      app.Discrepancy = {
        Type: discrepancyType || 'Document Discrepancy',
        Details: remarks,
        ReportedBy: req.user.name,
        ReportedAt: new Date(),
      };
      app.Previous = null;
      if (step === 2) app.CommitteeRemarks = remarks;
      outcome = 'discrepancy found';
      extraHistory = { DiscrepancyType: discrepancyType || 'Document Discrepancy' };
      steps.push([step, { Status: 'Returned', ActionBy: req.user.name, ActionDate: new Date(), Comments: remarks }]);
    } else if (action === 'request_clarification') {
      app.Status = RETURNED;
      app.SubStatus = 'Clarification Requested';
      app.ReturnToStep = step;
      app.Previous = null;
      if (step === 2) app.CommitteeRemarks = remarks;
      if (step === 3 || (app.WorkflowVersion === 2 && [3, 5].includes(step))) app.TrusteeRemarks = remarks;
      outcome = 'clarification requested';
      steps.push([step, { Status: 'Returned', ActionBy: req.user.name, ActionDate: new Date(), Comments: remarks }]);
    } else if (action === 'return_to_committee') {
      app.Status = 'In Review';
      app.SubStatus = 'Returned to Committee';
      app.CurrentStep = 2;
      if (app.WorkflowVersion === 2) app.AssignedRole = V2_STAGE_ROLE[2]; // without it nobody is asked to act on it
      outcome = 'returned to committee';
      steps.push([3, { Status: 'Pending', ActionBy: req.user.name, ActionDate: new Date(), Comments: remarks }]);
      steps.push([2, { Status: 'In Progress' }]);
    } else if (action === 'revise_amount') {
      const revised = Number(req.body.revisedAmount ?? approvedAmount);
      const neededLabel = app.Category === 'Education Loan' ? 'what was asked' : 'the costs still to cover';
      if (!(revised > 0) || revised > app.AmountRequested) {
        return res.status(400).json({ success: false, message: `The revised amount must be more than 0 and no more than ${neededLabel}.` });
      }
      if (revised === app.AmountRequested) {
        return res.status(400).json({ success: false, message: 'Please enter a different amount to propose a revision.' });
      }
      const result = app.Details?.result || {};
      const capValue = result.loanOnly ? result.loanMax : result.eligibleAmount;
      if (capValue !== undefined && capValue !== null) {
        const policyCap = Number(capValue);
        if (Number.isFinite(policyCap) && revised > policyCap) {
          return res.status(400).json({ success: false, message: `The policy allows at most ₹${policyCap.toLocaleString('en-IN')} for this application.` });
        }
      }
      app.RevisedAmount = revised;
      app.RevisionReason = remarks;
      app.RevisionConsentStatus = 'Pending';
      app.SubStatus = 'Amount Revision Pending';
      app.TrusteeRemarks = remarks;
      outcome = 'amount revised';
      extraHistory = { PreviousAmount: app.AmountRequested, NewAmount: revised };
      steps.push([3, { Status: 'In Progress', ActionBy: req.user.name, ActionDate: new Date(), Comments: remarks }]);
    } else if (action === 'return') {
      app.Status = RETURNED;
      app.SubStatus = 'Returned for corrections';
      app.ReturnToStep = step === 1 ? 1 : step;
      app.Previous = null; // the family's next corrections are compared with what was sent in this time
      if (step === 2) app.CommitteeRemarks = remarks;
      if (step === 3 || (app.WorkflowVersion === 2 && [3, 5].includes(step))) app.TrusteeRemarks = remarks;
      outcome = 'sent back';
      steps.push([step, { Status: 'Returned', ActionBy: req.user.name, ActionDate: new Date(), Comments: remarks }]);
    } else {
      app.Status = 'Rejected';
      app.RejectedByRole = req.user.role;
      app.SubStatus = app.WorkflowVersion === 2 ? `Rejected by ${req.user.role}` : step === 2 ? 'Rejected by Committee' : step === 3 ? 'Rejected by Trustee' : 'Rejected by Verifier';
      if (step === 2) app.CommitteeRemarks = remarks;
      if (step === 3 || (app.WorkflowVersion === 2 && [3, 5].includes(step))) app.TrusteeRemarks = remarks;
      outcome = 'not approved';
      steps.push([step, { Status: 'Rejected', ActionBy: req.user.name, ActionDate: new Date(), Comments: remarks }]);
    }

    // Always the reason the family sees, whether the application was sent back or not approved. A note handing it back to
    // the Committee is the office's own (spec §21, 19 Dec 2026): it is kept in the history only, never where the family reads.
    const effectiveRemarks = extraHistory.Comment || remarks;
    if (effectiveRemarks && outcome !== 'returned to committee') app.Remarks = effectiveRemarks;
    app.History = [
      ...(app.History || []),
      {
        At: new Date(),
        By: req.user.name,
        ByMemberID: req.user.memberID,
        ByRole: req.user.role,
        Stage: stepName,
        Action: outcome,
        From: from,
        To: app.Status,
        PreviousStatus: from,
        NewStatus: app.Status,
        Amount: app.ApprovedAmount || undefined,
        Comment: effectiveRemarks,
        ...extraHistory,
        ...(overBudget ? { OverBudget: true } : {}),
      },
    ];
    app.UpdatedAt = new Date();
    // The holder keeps it only while it still waits for their role (the Trustee approves, then pays); otherwise nobody holds it
    if (canReviewStage(req.user.role, roleWaitedFor(app))) Object.assign(app, { HeldActiveAt: new Date(), ReleaseWarnedAt: null });
    else Object.assign(app, H.FREE);
    // Refused if someone else saved this application since it was read; then nothing below happens
    await app.save();
    for (const [number, update] of steps) await WorkflowStep.updateOne({ AppID: appId, StepNumber: number }, update);
    if (action === 'approve' && app.WorkflowVersion === 2 && step === 5 && app.Category === 'Education Loan') {
      await notifyApplicant(app, 'approved');
      await sendFinalLoanEmailOnce(app, 'approval');
    }
    // The applicant is told when it is sent back, decided, or approved in the end; and staff when forwarded/returned
    if (['return', 'request_docs', 'discrepancy', 'request_clarification'].includes(action)) {
      await notifyApplicant(app, 'returned', app.SubStatus || '');
    } else if (action === 'revise_amount') {
      await notifyApplicant(app, 'amount_revision', String(app.RevisedAmount));
    } else if (action === 'return_to_committee') {
      // Told to the Committee member who approved it, not the whole Committee; it waits on the shared list as before
      const v2 = app.WorkflowVersion === 2;
      const committeeStage = (v2 ? STEP_NAMES : LEGACY_STEP_NAMES)[1];
      const handled = [...(app.History || [])].reverse().find((h) => h.Stage === committeeStage && h.Action === 'approved' && h.ByMemberID);
      await notifyStaff([v2 ? app.AssignedRole : 'Committee'], { familyId: app.FamilyID, kind: 'returned_to_committee', app, only: handled ? [handled.ByMemberID] : null });
    } else if (action === 'reject') {
      await notifyApplicant(app, 'not approved', req.user.role);
    } else if (app.Status === 'Approved') {
      await notifyApplicant(app, 'approved');
    } else if (app.WorkflowVersion === 2 && action === 'approve' && roleWaitedFor(app)) {
      await notifyStaff([app.AssignedRole || roleWaitedFor(app)], { familyId: app.FamilyID, kind: 'application forwarded', app });
    }

    // Say where it went next
    let message;
    if (action === 'request_docs') message = 'Sent back to the family to add documents.';
    else if (action === 'discrepancy') message = 'Sent back to the family to fix a document.';
    else if (action === 'request_clarification') message = 'Sent back to the family with your question.';
    else if (action === 'return_to_committee') message = 'Sent back to the Committee.';
    else if (action === 'revise_amount') message = 'Amount revision proposed to the student.';
    else if (action === 'return') message = 'Sent back to the family.';
    else if (action === 'reject') message = 'Not approved.';
    else if (step === 1) message = 'Passed to the committee.';
    else if (app.WorkflowVersion === 2 && step === 5 && app.Category === 'Education Loan') message = 'Approved by the Account Trustee. Application approval is complete; the applicant can submit bank details for Account Trustee review.';
    else if (app.WorkflowVersion === 2 && step === 5) message = 'Approved by the Account Trustee. Application approval is complete.';
    else if (app.Status === 'Approved') message = 'Approved. It is now waiting for payment.';
    else if (app.WorkflowVersion === 2) message = `Approved. It now goes to the ${app.AssignedRole} for review.`;
    else message = 'Approved. It now goes to the Trustee / Treasurer for final approval.';

    res.json({ success: true, application: staffView(req.user.role, app), message });
  } catch(e) { serverError(res, e); }
});

// Record a payment (spec R50 to R52). Only the Trustee / Treasurer, only for an approved application waiting for payment,
// never more than what is still unpaid, and never on their own household's application.
router.post('/applications/:id/payments', async (req, res) => {
  try {
    if (!isTrustee(req.user.role) && req.user.role !== 'Account Trustee') {
      return res.status(403).json({ success: false, message: 'Only the Trustee / Treasurer can record a payment.' });
    }
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID === req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    const mayPay = app.WorkflowVersion === 2
      ? req.user.role === 'Account Trustee' && app.CurrentStep === 5 && app.Status === 'Approved'
      : isTrustee(req.user.role) && app.CurrentStep === 4 && app.Status === 'Approved';
    if (!mayPay) {
      return res.status(409).json({ success: false, message: 'This application is not waiting for payment.' });
    }
    if (app.Category === 'Education Loan') {
      return res.status(409).json({ success: false, message: 'Loan payments wait for the loan offer step, which is not built yet.' });
    }
    const held = await heldAsSame(app);
    if (held) return res.status(409).json({ success: false, message: held });
    if (!H.holds(app, req.user)) return res.status(409).json({ success: false, message: notYours(app) });

    const approved = app.ApprovedAmount || 0;
    const remaining = approved - (app.PaidAmount || 0);
    const amount = Number(req.body.amount);
    if (!Number.isInteger(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Please enter the amount paid, in whole rupees.' });
    }
    if (amount > remaining) {
      return res.status(400).json({ success: false, message: `The amount cannot be more than what is still unpaid (₹${remaining.toLocaleString('en-IN')}).` });
    }
    if (!PAYMENT_METHODS.includes(req.body.method)) {
      return res.status(400).json({ success: false, message: 'Please choose how it was paid.' });
    }
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(req.body.paidOn || ''));
    const paidOn = dateMatch ? new Date(Date.UTC(+dateMatch[1], +dateMatch[2] - 1, +dateMatch[3])) : null;
    if (!paidOn || paidOn.getUTCFullYear() !== +dateMatch[1] || paidOn.getUTCMonth() !== +dateMatch[2] - 1 || paidOn.getUTCDate() !== +dateMatch[3]) {
      return res.status(400).json({ success: false, message: 'Please enter the date it was paid.' });
    }
    if (paidOn.getTime() > Date.parse(isoDay(new Date()))) {
      return res.status(400).json({ success: false, message: 'The date paid cannot be in the future.' });
    }
    if (paidOn.getTime() < Date.parse(isoDay(app.SubmittedDate))) {
      return res.status(400).json({ success: false, message: 'The date paid cannot be before the application was sent.' });
    }
    const reference = typeof req.body.reference === 'string' ? req.body.reference.trim().slice(0, 60) : '';
    const paidTo = typeof req.body.paidTo === 'string' ? req.body.paidTo.trim().slice(0, 100) : '';
    if (!reference) return res.status(400).json({ success: false, message: 'Please enter the transfer or cheque number.' });
    if (!paidTo) return res.status(400).json({ success: false, message: 'Please enter who was paid.' });

    const payment = await Payment.create({
      PaymentID: await getNextSequence('paymentId'),
      AppID: appId, FamilyID: app.FamilyID, Amount: amount, PaidOn: paidOn, Method: req.body.method,
      Reference: reference, PaidTo: paidTo, RecordedBy: req.user.memberID, RecordedByName: req.user.name,
    });

    const from = app.Status;
    app.PaidAmount = (app.PaidAmount || 0) + amount;
    const settled = app.PaidAmount >= approved;
    if (settled) app.Status = 'Paid';
    app.History = [
      ...(app.History || []),
      {
        At: new Date(), By: req.user.name, ByMemberID: req.user.memberID, ByRole: req.user.role,
        Stage: app.WorkflowVersion === 2 ? STEP_NAMES[4] : LEGACY_STEP_NAMES[3], Action: settled ? 'paid' : 'part paid', From: from, To: app.Status, Amount: amount, Comment: '',
      },
    ];
    app.UpdatedAt = new Date();
    // Paid in full: nobody holds it any more. Part paid: the holder keeps it, and the quiet days start again.
    Object.assign(app, settled ? H.FREE : { HeldActiveAt: new Date(), ReleaseWarnedAt: null });
    // If another payment was recorded a moment earlier, this save is refused and this payment is taken back,
    // so the same money can never be recorded twice or go over what was approved
    try {
      await app.save();
    } catch (err) {
      await Payment.deleteOne({ PaymentID: payment.PaymentID });
      throw err;
    }
    if (settled) {
      await WorkflowStep.updateOne(
        { AppID: appId, StepNumber: 4 },
        { Status: 'Approved', ActionBy: req.user.name, ActionDate: new Date(), Comments: 'Paid in full' }
      );
      await notifyApplicant(app, 'paid'); // only when paid in full, not for each part
    }
    await AuditLog.create({
      ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'payment recorded', Target: app.AppUID,
      Detail: { paymentId: payment.PaymentID, amount, method: req.body.method, reference, paidTo, paidInFull: settled },
    });

    res.json({
      success: true,
      payment,
      application: staffView(req.user.role, app),
      message: settled ? 'Payment recorded. The application is now paid in full.' : `Payment recorded. ₹${(approved - app.PaidAmount).toLocaleString('en-IN')} is still to be paid.`,
    });
  } catch(e) { serverError(res, e); }
});

// Every payment made, newest first. Readable in the Overview by committee and trustee roles, and by Administrators.
router.get('/payments', async (req, res) => {
  try {
    // The Overview's figures and lists: the Trustee / Treasurer and the Administrator, not the Committee (spec §14.3; owner, 25 Dec 2026)
    if (!isTrustee(req.user.role) && !isAdmin(req.user.role)) {
      return res.status(403).json({ success: false, message: 'You do not have access to this.' });
    }
    // A page at a time when the page asks for one (the Overview shows 10)
    const paged = req.query.page !== undefined;
    const limit = [10, 25].includes(Number(req.query.limit)) ? Number(req.query.limit) : 10;
    const total = paged ? await Payment.countDocuments({}) : null;
    const pages = paged ? Math.max(1, Math.ceil(total / limit)) : 1;
    const page = paged ? Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages) : 1;
    const payments = paged
      ? await Payment.find({}).sort({ PaymentID: -1 }).skip((page - 1) * limit).limit(limit)
      : await Payment.find({}).sort({ PaymentID: -1 });
    const apps = await Application.find({ AppID: { $in: payments.map((p) => p.AppID) } });
    const byId = new Map(apps.map((a) => [a.AppID, a]));
    res.json({
      success: true,
      ...(paged ? { total, page, pages, limit } : {}),
      payments: payments.map((p) => ({
        PaymentID: p.PaymentID, AppID: p.AppID, AppUID: byId.get(p.AppID)?.AppUID, ApplicantName: byId.get(p.AppID)?.ApplicantName,
        Category: byId.get(p.AppID)?.Category, Amount: p.Amount, PaidOn: p.PaidOn, Method: p.Method, Reference: p.Reference, PaidTo: p.PaidTo,
        RecordedByName: p.RecordedByName,
      })),
    });
  } catch(e) { serverError(res, e); }
});

// Overview totals, for committee and trustee roles and the Administrator (spec 14.3). People are counted from accepted households,
// so this is a minimum and not the village's population.
router.get('/overview', async (req, res) => {
  try {
    // The Overview's figures and lists: the Trustee / Treasurer and the Administrator, not the Committee (spec §14.3; owner, 25 Dec 2026)
    if (!isTrustee(req.user.role) && !isAdmin(req.user.role)) {
      return res.status(403).json({ success: false, message: 'You do not have access to this.' });
    }
    // Only the fields each total needs are read, not whole records (19 Dec 2026)
    const households = await Household.find({}).select('FamilyID Status');
    const statusOf = new Map(households.map((h) => [h.FamilyID, h.Status]));
    const count = (status) => households.filter((h) => h.Status === status).length;

    const people = await FamilyMember.find({}).select('FamilyID DOB Relation Occupation SchoolCollege');
    const confirmed = people.filter((p) => statusOf.get(p.FamilyID) === 'Accepted');
    const adults = confirmed.filter((p) => isAdult(p.DOB, p.Relation)).length;

    // Not the answers or the documents list (the largest part); the history stays, for how long each has waited
    const applications = await Application.find({}).select('-Details -Previous -Consent');
    const byStatus = {};
    let committed = 0;
    let paid = 0;
    // Each kind of support: how many, what was asked for, approved and paid, and what is approved but not paid yet
    const blank = () => ({ count: 0, requested: 0, approved: 0, paid: 0, stillToPay: 0 });
    const kinds = { scholarship: blank(), loan: blank() };
    // The last 12 months: applications sent, and the money paid out (by the day it was paid)
    const months = [];
    const now = new Date(Date.now() + 5.5 * 60 * 60 * 1000); // India's calendar
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      months.push({ month: d.toISOString().slice(0, 7), sent: 0, paid: 0 });
    }
    const monthOf = (date) => (date ? months.find((m) => m.month === new Date(new Date(date).getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 7)) : null);
    for (const a of applications) {
      byStatus[a.Status] = (byStatus[a.Status] || 0) + 1;
      paid += a.PaidAmount || 0;
      committed += stillToPay(a);
      const k = a.Category === 'Education Loan' ? kinds.loan : a.Category === 'Scholarship' ? kinds.scholarship : null;
      if (k) {
        const approved = approvedOf(a);
        k.count += 1;
        k.requested += a.AmountRequested || 0;
        k.approved += approved;
        k.paid += a.PaidAmount || 0;
        k.stillToPay += stillToPay(a);
      }
      const m = monthOf(a.SubmittedDate);
      if (m) m.sent += 1;
    }
    // Only payments whose application still exists, so the months agree with the money above
    const known = new Set(applications.map((a) => a.AppID));
    for (const p of await Payment.find({}).select('AppID Amount PaidOn')) {
      if (!known.has(p.AppID)) continue;
      const m = monthOf(p.PaidOn);
      if (m) m.paid += p.Amount || 0;
    }
    for (const t of await LoanFundTransfer.find({ AppID: { $in: [...known] } }).select('AppID Amount TransferDate')) {
      const m = monthOf(t.TransferDate);
      if (m) m.paid += t.Amount || 0;
    }

    res.json({
      success: true,
      households: { accepted: count('Accepted'), waiting: count('Pending'), notAccepted: count('Not accepted'), notSent: count('Draft') },
      people: {
        confirmed: confirmed.length,
        adults,
        children: confirmed.length - adults,
        students: confirmed.filter(isStudent).length,
        waiting: people.filter((p) => statusOf.get(p.FamilyID) === 'Pending').length,
      },
      applications: { total: applications.length, byStatus, overdue: await overdueCount(applications) },
      // This academic year's budget for each kind of support: set, committed, paid and left (R33)
      budget: await budgetSummary(),
      money: { committed, paid },
      kinds,
      months,
    });
  } catch(e) { serverError(res, e); }
});

module.exports = router;
