const BANKS = [
  'State Bank of India', 'Bank of Baroda', 'Bank of India', 'Canara Bank', 'Central Bank of India',
  'Indian Bank', 'Indian Overseas Bank', 'Punjab National Bank', 'Union Bank of India', 'UCO Bank',
  'Bank of Maharashtra', 'Punjab & Sind Bank', 'HDFC Bank', 'ICICI Bank', 'Axis Bank',
  'Kotak Mahindra Bank', 'IndusInd Bank', 'IDFC FIRST Bank', 'YES BANK', 'Federal Bank',
  'South Indian Bank', 'Karnataka Bank', 'City Union Bank', 'RBL Bank', 'Bandhan Bank',
];
const PDC_INSTALLMENT = 3000;
const LOAN_TENURE_MONTHS = 36;
const REPAID_REMINDER_DAYS = 30;
// A loan that has been approved, at any step after that. Money is owed or about to be, so the family's records and the
// student stay (spec P12, R12).
const APPROVED_LOAN_STATUSES = ['Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned'];

// Rejecting bank details was removed on 23 Dec 2026: the Account Trustee returns them instead. A loan rejected before
// then is returned, so the family can send new ones. Safe to run on every start (db.js).
async function returnRejected(Application) {
  const result = await Application.updateMany(
    { Status: 'Bank Details Rejected' },
    { $set: { Status: 'Bank Details Returned', SubStatus: 'Account Trustee asked for a correction' }, $inc: { __v: 1 } },
  );
  return result.modifiedCount || 0;
}

// Until 23 Dec 2026 a recorded transfer stayed on the loan's own record, so budgets and totals never saw it. Puts what
// was sent on each application. Only ever raises the figure, so it is safe to run on every start (db.js).
async function recordPaidOnApplications(LoanDisbursement, Application) {
  let count = 0;
  for (const record of await LoanDisbursement.find({ TransferredAmount: { $gt: 0 } })) {
    const result = await Application.updateOne({ AppID: record.AppID, FamilyID: record.FamilyID }, { $max: { PaidAmount: record.TransferredAmount } });
    count += result.modifiedCount || 0;
  }
  return count;
}

// Bank details are stored as they are, in the loan's own record (owner, 25 Dec 2026: no separate key to keep). They are
// protected like the rest of the family's data: the database encrypts what it stores, only the family and the Account
// Trustee reach them, lists show the last four digits, and every look at the full number is recorded (spec P2).
// Details sealed with a key before 25 Dec 2026 can no longer be read: the loan shows "cannot be read" and the Account
// Trustee returns it, so the family sends them again.
const readDetails = (record) => (record?.BankDetails?.AccountNumber ? record.BankDetails : null);
const hasDetails = (record) => Boolean(record?.BankDetails?.AccountNumber || record?.EncryptedBankDetails);

const pdcCount = (amount) => Math.ceil(Number(amount) / PDC_INSTALLMENT);
function dateValue(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}
function addMonths(date, months) {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const end = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, end));
  return next;
}
function maskAccount(account) { return account ? `••••${String(account).slice(-4)}` : ''; }

module.exports = { returnRejected, recordPaidOnApplications, APPROVED_LOAN_STATUSES, BANKS, PDC_INSTALLMENT, LOAN_TENURE_MONTHS, REPAID_REMINDER_DAYS, readDetails, hasDetails, pdcCount, dateValue, addMonths, maskAccount };
