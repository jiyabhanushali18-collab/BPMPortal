const test = require('node:test');
const assert = require('node:assert/strict');
const { pdcCount, dateValue, addMonths, readDetails, hasDetails, LOAN_TENURE_MONTHS } = require('../loanDisbursement');

const BANK = { BankName: 'State Bank of India', AccountHolderName: 'Test Applicant', AccountNumber: '123456789012', IFSC: 'SBIN0000123' };
test('PDC count follows ceil(approved amount / ₹3,000), independently of the 36-cheque policy text', () => {
  assert.equal(pdcCount(3000), 1);
  assert.equal(pdcCount(6000), 2);
  assert.equal(pdcCount(7000), 3);
  assert.equal(pdcCount(10000), 4);
  assert.equal(pdcCount(46000), 16);
});

test('bank details are read from the loan record as saved; ones sealed with a key before 25 Dec 2026 count as unreadable', () => {
  assert.deepEqual(readDetails({ BankDetails: BANK }), BANK);
  assert.equal(readDetails({}), null);
  assert.equal(readDetails(null), null);
  const old = { EncryptedBankDetails: 'v2.abc.def.ghi' };
  assert.equal(readDetails(old), null);
  assert.equal(hasDetails(old), true); // there are details, but they cannot be read
  assert.equal(hasDetails({}), false);
});

test('repayment start dates are strict and deadline is the existing 36-month loan term', () => {
  assert.equal(dateValue('2027-02-29'), null);
  const start = dateValue('2028-02-29');
  assert.ok(start);
  assert.equal(addMonths(start, LOAN_TENURE_MONTHS).toISOString().slice(0, 10), '2031-02-28');
});
