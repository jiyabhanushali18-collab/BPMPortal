// workflow.js — Which staff role acts at each stage of an application, and where it goes next (spec §6, §7, §8)
//
//   Step 1 Document check     Verifier   passes it to the committee
//   Step 2 Committee review   Committee  sets the amount; at or under the threshold it is approved, above it goes on
//   Step 3 Financial approval Trustee    approves the amount
//   Step 4 Disbursement       Trustee    records the payment (status "Approved" until it is paid)

const { DECIDING_ROLES: DECIDER_ROLES } = require('./roles');

const STAGE_ROLE = { 1: 'Verifier', 2: 'Committee', 3: 'Trustee', 4: 'Trustee' };
const V2_STAGE_ROLE = { 1: 'Verifier', 2: 'Education Committee Member', 3: 'Education Trustee', 4: 'Account Committee Member', 5: 'Account Trustee' };
const V2_STAGE_NAMES = ['Document check', 'Education Committee review', 'Education Trustee review', 'Account Committee review', 'Account Trustee final approval'];

// The status an application has while it is waiting for staff at each step
const WAITING_STATUS = { 1: 'Submitted', 2: 'In Review', 3: 'In Review', 4: 'Approved' };

const RETURNED = 'Returned for corrections';

// The role that has to act on this application now, or null if nobody on staff does
function roleWaitedFor(app) {
  if (app.WorkflowVersion === 2 && app.CurrentStep === 5 && ['In Review', 'Bank Details Submitted'].includes(app.Status)) return app.AssignedRole === V2_STAGE_ROLE[5] ? V2_STAGE_ROLE[5] : null;
  if (app.WorkflowVersion === 2) {
    const expectedStatus = app.CurrentStep === 1 ? 'Submitted' : 'In Review';
    return app.Status === expectedStatus && app.AssignedRole === V2_STAGE_ROLE[app.CurrentStep] ? app.AssignedRole : null;
  }
  return WAITING_STATUS[app.CurrentStep] === app.Status ? STAGE_ROLE[app.CurrentStep] : null;
}

// Until 23 Dec 2026 "Send back to the Committee" on the five-step path left the application at step 2 still assigned to
// the Education Trustee, so nobody could act on it, and put the office's note where the family reads it. Puts those
// back in front of the Education Committee; the note stays in the history. Safe to run on every start (db.js).
async function repairSentBack(Application) {
  const result = await Application.updateMany(
    { WorkflowVersion: 2, CurrentStep: 2, Status: 'In Review', AssignedRole: V2_STAGE_ROLE[3] },
    { $set: { AssignedRole: V2_STAGE_ROLE[2], Remarks: '', TrusteeRemarks: '' }, $inc: { __v: 1 } },
  );
  return result.modifiedCount || 0;
}

// Where an approved application goes next. `threshold` is null until the Mandal sets it.
function afterApproval(app, amount, threshold) {
  if (app.WorkflowVersion === 2) {
    if (app.CurrentStep < 5) return { CurrentStep: app.CurrentStep + 1, Status: app.CurrentStep + 1 === 1 ? 'Submitted' : 'In Review', AssignedRole: V2_STAGE_ROLE[app.CurrentStep + 1] };
    return { CurrentStep: 5, Status: app.Category === 'Education Loan' ? 'Loan Approved' : 'Approved', AssignedRole: V2_STAGE_ROLE[5] };
  }
  if (app.CurrentStep === 1) return { CurrentStep: 2, Status: 'In Review' };
  if (app.CurrentStep === 2) {
    const final = threshold !== null && amount <= threshold;
    return final ? { CurrentStep: 4, Status: 'Approved' } : { CurrentStep: 3, Status: 'In Review' };
  }
  if (app.CurrentStep === 3) return { CurrentStep: 4, Status: 'Approved' };
  return null; // step 4 ends with a payment, not an approval
}

// The policy's own wording can contain the family's income (Rule 14 and Rule 15). Those who decide the amount are told the
// rule that applied, never the figure (spec section 7.1.1).
function withoutIncome(line) {
  if (/^Rule 14/.test(line)) return 'Rule 14: Special case. A lower-income family that does not own a four-wheeler, does not own a house or immovable property in the city, or does not carry on large-scale farming, so higher limits may apply.';
  if (/^Rule 15/.test(line)) return 'Rule 15: The family’s annual income is above ₹20 lakh, so it is not eligible for a scholarship.';
  return /income\s*₹/i.test(line) ? '' : line;
}

// How the policy amount was worked out, step by step, for the people who decide the amount (never the family's income).
// The amount is the lowest of what still needs covering, the policy limit and what was asked, plus any hostel allowance,
// and never more than was asked.
function explainAmount(result, asked) {
  const requested = Number(result.requestedAmount) || Number(asked) || 0;
  const net = Number(result.netExpenses) || 0;
  const limit = result.loanOnly ? Number(result.loanMax) || 0 : Number(result.effectiveMaxGrant) || 0;
  const candidates = result.loanOnly ? [limit] : [net, limit].filter((v) => v > 0);
  if (requested > 0) candidates.push(requested);
  const lowest = candidates.filter((v) => v > 0).length > 0 ? Math.min(...candidates.filter((v) => v > 0)) : 0;
  return {
    totalExpenses: Number(result.totalExpenses) || 0,
    eligibleExpenses: Number(result.eligibleExpenses) || 0,
    otherScholarship: Number(result.otherScholarship) || 0,
    parentContrib: Number(result.parentContrib) || 0,
    netExpenses: net,
    policyLimit: limit,
    specialLimit: !!result.specialGrant,
    loanOnly: !!result.loanOnly,
    hostelAmount: Number(result.hostelAmount) || 0,
    hostelMonths: Number(result.hostelMonths) || 0,
    hostelRate: Number(result.hostelRate) || 0,
    requested,
    lowest,
    eligibleAmount: Number(result.eligibleAmount) || 0,
    // The rules that applied, in words (the arithmetic is shown above, so that line is left out)
    notes: (result.info || []).filter((line) => !/Calculation:/.test(line)).map((line) => withoutIncome(line.replace(/^[^\p{L}\p{N}]+/u, ''))).filter(Boolean),
  };
}

// The reasons the office gives the family (sent back, not approved and so on). Any other note a Committee member or
// the Trustee writes, such as when approving or handing it back to the Committee, stays with those stages.
const REASON_ACTIONS = ['sent back', 'not approved', 'withdrawn', 'documents requested', 'discrepancy found', 'clarification requested', 'amount revised'];
const DECIDING_ROLES = DECIDER_ROLES;
const privateNote = (h) => DECIDING_ROLES.includes(h.ByRole) && !REASON_ACTIONS.includes(h.Action);

// The history as a role may see it: the Verifier gets the reasons the family was given, not the notes of the later
// stages (spec §7.1.1 and the history row of §15: limited to the stages they can access)
function historyFor(role, app) {
  const history = app.History || [];
  if (role !== 'Verifier') return history;
  return history.map((h) => {
    if (!privateNote(h)) return h;
    const plain = typeof h.toObject === 'function' ? h.toObject() : { ...h };
    return { ...plain, Comment: '' };
  });
}

// The latest note on the application, unless it is a later stage's own note the Verifier does not get
function remarksFor(role, app) {
  if (role !== 'Verifier') return app.Remarks;
  const latest = [...(app.History || [])].reverse().find((h) => h.ByRole !== 'Family' && h.Comment);
  return latest && privateNote(latest) ? '' : app.Remarks;
}

// What each role may see about an application (spec §7.1.1: show less by default)
function viewFor(role, app) {
  const result = app.Details?.result || {};
  const answers = app.Details?.answers || {};
  const view = {
    AppID: app.AppID,
    AppUID: app.AppUID,
    ApplicantName: app.ApplicantName,
    Category: app.Category,
    AmountRequested: app.AmountRequested,
    SubmittedDate: app.SubmittedDate,
    Status: app.Status,
    SubStatus: app.SubStatus || '',
    CurrentStep: app.CurrentStep,
    WorkflowVersion: app.WorkflowVersion || 1,
    AssignedRole: app.WorkflowVersion === 2 ? app.AssignedRole || '' : '',
    ReturnToStep: app.ReturnToStep ?? null,
    Remarks: remarksFor(role, app),
    // The Committee's and the Trustee's own notes are for those stages, not the Verifier
    CommitteeRemarks: role === 'Verifier' ? '' : app.CommitteeRemarks || '',
    TrusteeRemarks: role === 'Verifier' ? '' : app.TrusteeRemarks || '',
    RejectedByRole: app.RejectedByRole || '',
    MissingDocs: Array.isArray(app.MissingDocs) ? app.MissingDocs : [],
    Discrepancy: app.Discrepancy || null,
    RevisedAmount: app.RevisedAmount ?? null,
    RevisionReason: app.RevisionReason || '',
    RevisionConsentStatus: app.RevisionConsentStatus || '',
    AcademicYear: app.AcademicYear,
  };
  if (role === 'Admin') Object.assign(view, {
    LoanApprovalEmailStatus: app.LoanApprovalEmailStatus || '',
    LoanApprovalEmailAt: app.LoanApprovalEmailAt || null,
    LoanApprovalEmailError: app.LoanApprovalEmailError || '',
    LoanDisbursementEmailStatus: app.LoanDisbursementEmailStatus || '',
    LoanDisbursementEmailAt: app.LoanDisbursementEmailAt || null,
    LoanDisbursementEmailError: app.LoanDisbursementEmailError || '',
  });
  if (role === 'Verifier') return view;

  // The committee, trustees and administrators also see the course and what the rules say, but not the family's income
  return {
    ...view,
    CourseName: app.CourseName,
    InstitutionName: app.InstitutionName,
    MarksPercent: app.MarksPercent,
    ApprovedAmount: app.ApprovedAmount,
    Eligibility: {
      eligible: result.eligible,
      eligibleAmount: result.eligibleAmount,
      specialCase: result.isSpecialCase,
      loanOnly: result.loanOnly,
      errors: (result.errors || []).map(withoutIncome).filter(Boolean),
      warnings: (result.warnings || []).map(withoutIncome).filter(Boolean),
      Calculation: explainAmount(result, app.AmountRequested),
    },
    Costs: {
      totalExpenses: answers.totalExpenses,
      eligibleExpenses: answers.eligibleExpenses || 0,
      otherScholarship: answers.otherScholarship,
      parentContrib: answers.parentContrib,
      hostelMonths: answers.studyingRemote ? answers.hostelMonths : 0,
      hostelMonthlyCost: answers.studyingRemote ? answers.hostelMonthlyCost || 0 : 0,
      tuitionFees: answers.tuitionFees || 0,
      feesPaid: !!answers.feesPaid,
      feePaymentDate: answers.feePaymentDate || '',
      termAhead: !!answers.termAhead,
    },
    // The other answers from the original form (spec §5.3). The income, the parents' occupations and the student's
    // mobile number are never sent to staff. Rule 14's property/farming answers are shown without the income.
    About: {
      board: answers.board || '',
      streamDetail: answers.streamDetail || '',
      courseYears: answers.courseYears || 0,
      resultStatus: answers.resultStatus || '',
      last3YearPcts: Array.isArray(answers.last3YearPcts) ? answers.last3YearPcts : [],
      promoted_atkt: !!answers.promoted_atkt,
      achievements: answers.achievements || '',
      reason: answers.reason || '',
      dependents: answers.dependents || 0,
      siblingsInCollege: answers.siblingsInCollege || 0,
      bpmYears: answers.bpmYears || 0,
      ownsFourWheeler: typeof answers.ownsFourWheeler === 'boolean' ? answers.ownsFourWheeler : null,
      ownsHouseProperty: typeof answers.ownsHouseProperty === 'boolean' ? answers.ownsHouseProperty : null,
      bigAgriculture: typeof answers.bigAgriculture === 'boolean' ? answers.bigAgriculture : null,
    },
  };
}

// What the family changed when correcting a returned application (spec R8), in words, limited to what this role may see:
// both versions go through viewFor, so a figure the role does not see (such as the income) is never compared or shown.
// null when there is nothing to compare (it was never corrected), an empty list when it was sent in again unchanged.
const CHANGE_FIELDS = [
  ['Category', 'Kind of support'],
  ['AmountRequested', 'Amount asked', 'money'],
  ['CourseName', 'Course'],
  ['InstitutionName', 'School or college'],
  ['MarksPercent', 'Last result', 'percent'],
  ['Costs.totalExpenses', 'Total costs', 'money'],
  ['Costs.eligibleExpenses', 'School costs counted', 'money'],
  ['Costs.tuitionFees', 'Tuition fees', 'money'],
  ['Costs.otherScholarship', 'Other scholarships', 'money'],
  ['Costs.parentContrib', 'Family’s own contribution', 'money'],
  ['Costs.hostelMonths', 'Months of hostel'],
  ['Costs.hostelMonthlyCost', 'Hostel cost each month', 'money'],
  ['Costs.feesPaid', 'Fees paid'],
  ['Costs.feePaymentDate', 'Date fees paid'],
  ['Costs.termAhead', 'Current or coming term'],
  ['About.board', 'Board'],
  ['About.streamDetail', 'Stream or faculty'],
  ['About.courseYears', 'Course length in years'],
  ['About.resultStatus', 'Result'],
  ['About.last3YearPcts', "Last three years' results"],
  ['About.promoted_atkt', 'Promoted with pending subjects (ATKT)'],
  ['About.achievements', 'Special achievements or awards'],
  ['About.reason', 'How this scholarship will help'],
  ['About.dependents', 'People depending on the income'],
  ['About.siblingsInCollege', 'Brothers or sisters in college'],
  ['About.bpmYears', 'Years the parent has been a Mandal member'],
  ['About.ownsFourWheeler', 'Owns a four-wheeler'],
  ['About.ownsHouseProperty', 'Owns a house or property in the city'],
  ['About.bigAgriculture', 'Large-scale farming'],
];
const pick = (obj, path) => path.split('.').reduce((v, key) => (v == null ? undefined : v[key]), obj);
const blank = (v) => v === undefined || v === null || v === '' || v === 0;

function changesFor(role, app) {
  const plain = typeof app.toObject === 'function' ? app.toObject() : app;
  if (!plain.Previous) return null;
  const before = viewFor(role, { ...plain, ...plain.Previous });
  const after = viewFor(role, plain);
  const changes = [];
  for (const [path, label, kind] of CHANGE_FIELDS) {
    const from = pick(before, path);
    const to = pick(after, path);
    if (from === undefined && to === undefined) continue; // not something this role sees
    if ((blank(from) && blank(to)) || String(from) === String(to)) continue;
    changes.push({ label, from: blank(from) ? null : from, to: blank(to) ? null : to, kind: kind || 'text' });
  }
  return changes;
}

module.exports = { STAGE_ROLE, V2_STAGE_ROLE, V2_STAGE_NAMES, RETURNED, REASON_ACTIONS, roleWaitedFor, repairSentBack, afterApproval, viewFor, historyFor, changesFor };
