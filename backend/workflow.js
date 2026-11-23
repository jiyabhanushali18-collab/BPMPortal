// workflow.js — Which staff role acts at each stage of an application, and where it goes next (spec §6, §7, §8)
//
//   Step 1 Document check     Verifier   passes it to the committee
//   Step 2 Committee review   Committee  sets the amount; at or under the threshold it is approved, above it goes on
//   Step 3 Financial approval Trustee    approves the amount
//   Step 4 Disbursement       Trustee    records the payment (status "Approved" until it is paid)

const STAGE_ROLE = { 1: 'Verifier', 2: 'Committee', 3: 'Trustee', 4: 'Trustee' };

// The status an application has while it is waiting for staff at each step
const WAITING_STATUS = { 1: 'Submitted', 2: 'In Review', 3: 'In Review', 4: 'Approved' };

const RETURNED = 'Returned for corrections';

// The role that has to act on this application now, or null if nobody on staff does
function roleWaitedFor(app) {
  return WAITING_STATUS[app.CurrentStep] === app.Status ? STAGE_ROLE[app.CurrentStep] : null;
}

// Where an approved application goes next. `threshold` is null until the Mandal sets it.
function afterApproval(app, amount, threshold) {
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
  if (/^Rule 14/.test(line)) return 'Rule 14: Special case. A lower-income family with no property, so higher limits may apply.';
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
    otherScholarship: Number(result.otherScholarship) || 0,
    parentContrib: Number(result.parentContrib) || 0,
    netExpenses: net,
    policyLimit: limit,
    specialLimit: !!result.specialGrant,
    loanOnly: !!result.loanOnly,
    hostelAmount: Number(result.hostelAmount) || 0,
    hostelMonths: Number(result.hostelMonths) || 0,
    requested,
    lowest,
    eligibleAmount: Number(result.eligibleAmount) || 0,
    // The rules that applied, in words (the arithmetic is shown above, so that line is left out)
    notes: (result.info || []).filter((line) => !/Calculation:/.test(line)).map((line) => withoutIncome(line.replace(/^[^\p{L}\p{N}]+/u, ''))).filter(Boolean),
  };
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
    CurrentStep: app.CurrentStep,
    Remarks: app.Remarks,
    AcademicYear: app.AcademicYear,
  };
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
      otherScholarship: answers.otherScholarship,
      parentContrib: answers.parentContrib,
      hostelMonths: answers.studyingRemote ? answers.hostelMonths : 0,
      tuitionFees: answers.tuitionFees || 0,
    },
    // The other answers from the original form (spec §5.3). The income, the parents' occupations and the student's
    // mobile number are never sent to staff.
    About: {
      board: answers.board || '',
      streamDetail: answers.streamDetail || '',
      courseYears: answers.courseYears || 0,
      resultStatus: answers.resultStatus || '',
      achievements: answers.achievements || '',
      reason: answers.reason || '',
      dependents: answers.dependents || 0,
      siblingsInCollege: answers.siblingsInCollege || 0,
      bpmYears: answers.bpmYears || 0,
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
  ['Costs.tuitionFees', 'Tuition fees', 'money'],
  ['Costs.otherScholarship', 'Other scholarships', 'money'],
  ['Costs.parentContrib', 'Family’s own contribution', 'money'],
  ['Costs.hostelMonths', 'Months of hostel'],
  ['About.board', 'Board'],
  ['About.streamDetail', 'Stream or faculty'],
  ['About.courseYears', 'Course length in years'],
  ['About.resultStatus', 'Result'],
  ['About.achievements', 'Special achievements or awards'],
  ['About.reason', 'How this scholarship will help'],
  ['About.dependents', 'People depending on the income'],
  ['About.siblingsInCollege', 'Brothers or sisters in college'],
  ['About.bpmYears', 'Years as a Mandal member'],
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

module.exports = { STAGE_ROLE, RETURNED, roleWaitedFor, afterApproval, viewFor, changesFor };
