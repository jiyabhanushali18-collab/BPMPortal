// budget.js — The yearly budget for scholarships and for loans (spec R32–R34).
// An Administrator sets the amounts for each academic year. There is no default: the Mandal has not decided them (Q7),
// so until a year's amount is set nothing is compared against it and nothing warns.
const { Application } = require('./models');
const { getSetting, BUDGET } = require('./settings');

const KINDS = ['scholarship', 'loan'];
const kindOf = (category) => (category === 'Education Loan' ? 'loan' : 'scholarship');

// Academic year runs June to May, e.g. "2026-27"
function currentAcademicYear(now = new Date()) {
  const start = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

// For one academic year: the budget set, what is approved but not yet paid (committed), what is paid, and what is left.
// An application counts in the year it was sent in, whenever it is paid (R35).
async function budgetSummary(year = currentAcademicYear()) {
  const set = ((await getSetting(BUDGET, null)) || {})[year] || {};
  // Only the four fields the sums need
  const apps = await Application.find({ AcademicYear: year, Status: { $in: ['Approved', 'Paid'] } }).select('Category Status ApprovedAmount PaidAmount');
  const summary = { year };
  for (const kind of KINDS) {
    const budget = Number.isFinite(set[kind]) ? set[kind] : null;
    let committed = 0;
    let paid = 0;
    for (const a of apps.filter((x) => kindOf(x.Category) === kind)) {
      paid += a.PaidAmount || 0;
      if (a.Status === 'Approved') committed += Math.max(0, (a.ApprovedAmount || 0) - (a.PaidAmount || 0));
    }
    summary[kind] = { budget, committed, paid, remaining: budget === null ? null : budget - committed - paid };
  }
  return summary;
}

// What is left in the budget for this application's year and kind, or null when no budget is set
async function remainingFor(app) {
  const summary = await budgetSummary(app.AcademicYear || currentAcademicYear());
  return summary[kindOf(app.Category)].remaining;
}

module.exports = { KINDS, kindOf, currentAcademicYear, budgetSummary, remainingFor };
