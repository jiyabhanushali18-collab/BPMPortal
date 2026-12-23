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
const APPROVED_LOAN_STATUSES = ['Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Bank Details Rejected', 'Loan Sanctioned'];

function encryptionKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('The session signing key is not configured securely.');
  return crypto.createHmac('sha256', secret).update('bharapar-setu/loan-bank-details/v1').digest();
}

function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${data.toString('base64')}`;
}

function decrypt(value) {
  if (!value) return null;
  const [ivPart, tagPart, dataPart] = String(value).split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivPart, 'base64'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64')), decipher.final()]).toString('utf8'));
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

module.exports = { APPROVED_LOAN_STATUSES, BANKS, PDC_INSTALLMENT, LOAN_TENURE_MONTHS, REPAID_REMINDER_DAYS, encrypt, decrypt, pdcCount, dateValue, addMonths, maskAccount };
