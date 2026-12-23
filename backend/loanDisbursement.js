const crypto = require('crypto');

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

// Bank details have a key of their own (BANK_DETAILS_KEY), so changing the sign-in key never makes them unreadable.
// It is set once and a copy is kept: if it is lost or changed, saved details cannot be read again. Without it nothing
// new is saved. What was saved before it existed is sealed with the sign-in key, and is moved across at start-up.
const MIN_KEY_LENGTH = 32;
const hasBankKey = () => (process.env.BANK_DETAILS_KEY || '').length >= MIN_KEY_LENGTH;
const OWN_KEY_MARK = 'v2.'; // in front of what is sealed with the bank details key

function keyFrom(secret, name) {
  if (!secret || secret.length < MIN_KEY_LENGTH) throw new Error(`${name} is not set.`);
  return crypto.createHmac('sha256', secret).update('bharapar-setu/loan-bank-details/v1').digest();
}

function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(process.env.BANK_DETAILS_KEY, 'BANK_DETAILS_KEY'), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `${OWN_KEY_MARK}${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${data.toString('base64')}`;
}

function decrypt(value) {
  if (!value) return null;
  const own = String(value).startsWith(OWN_KEY_MARK);
  const [ivPart, tagPart, dataPart] = String(value).slice(own ? OWN_KEY_MARK.length : 0).split('.');
  const key = own ? keyFrom(process.env.BANK_DETAILS_KEY, 'BANK_DETAILS_KEY') : keyFrom(process.env.JWT_SECRET, 'JWT_SECRET');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64')), decipher.final()]).toString('utf8'));
}

// The saved details, or null when there are none or they cannot be read, so one bad record never breaks a whole screen
function readDetails(value) {
  try { return decrypt(value); } catch { return null; }
}

// Re-seals what was saved with the sign-in key, using the bank details key. What cannot be read is left as it is.
async function moveToBankKey(LoanDisbursement) {
  const count = { moved: 0, unreadable: 0 };
  if (!hasBankKey()) return count;
  const records = await LoanDisbursement.find({ EncryptedBankDetails: { $nin: ['', null], $not: /^v2\./ } });
  for (const record of records) {
    const old = record.EncryptedBankDetails;
    const details = readDetails(old);
    if (!details) { count.unreadable += 1; continue; }
    // Only if it is still what was read: details sent in again meanwhile are never overwritten
    await LoanDisbursement.updateOne({ AppID: record.AppID, EncryptedBankDetails: old }, { $set: { EncryptedBankDetails: encrypt(details) } });
    count.moved += 1;
  }
  return count;
}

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

module.exports = { returnRejected, recordPaidOnApplications, APPROVED_LOAN_STATUSES, BANKS, PDC_INSTALLMENT, LOAN_TENURE_MONTHS, REPAID_REMINDER_DAYS, hasBankKey, encrypt, decrypt, readDetails, moveToBankKey, pdcCount, dateValue, addMonths, maskAccount };
