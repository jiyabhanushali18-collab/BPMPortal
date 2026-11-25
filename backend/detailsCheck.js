// detailsCheck.js — The yearly check-up of the family's details (spec R14; DPDP Act s.8(3))
// The family confirms its details are still correct before sending an application, once every 12 months.
// The owner chose "12 months since the last check" (24 Nov 2026), so each family has its own year.
// Registering, or being accepted by the office, counts as the first check.

const CHECK_EVERY_MONTHS = 12;

// When the family's details were last known to be correct, or null if the household is not accepted
function lastChecked(household) {
  if (!household || household.Status !== 'Accepted') return null;
  return household.DetailsCheckedAt || household.DecidedAt || household.RegisteredAt || null;
}

// The date from which the check is due again, or null when there is nothing to check
function checkDueFrom(household) {
  const last = lastChecked(household);
  if (!last) return null;
  const due = new Date(last);
  due.setMonth(due.getMonth() + CHECK_EVERY_MONTHS);
  return due;
}

function isCheckDue(household, now = new Date()) {
  const due = checkDueFrom(household);
  return due !== null && now >= due;
}

module.exports = { CHECK_EVERY_MONTHS, lastChecked, checkDueFrom, isCheckDue };
