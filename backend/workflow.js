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
      errors: result.errors || [],
      warnings: result.warnings || [],
    },
    Costs: {
      totalExpenses: answers.totalExpenses,
      otherScholarship: answers.otherScholarship,
      parentContrib: answers.parentContrib,
      hostelMonths: answers.studyingRemote ? answers.hostelMonths : 0,
    },
  };
}

module.exports = { STAGE_ROLE, RETURNED, roleWaitedFor, afterApproval, viewFor };
