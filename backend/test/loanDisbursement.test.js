const test = require('node:test');
const assert = require('node:assert/strict');
const { pdcCount, dateValue, addMonths, encrypt, decrypt, LOAN_TENURE_MONTHS } = require('../loanDisbursement');

test('PDC count follows ceil(approved amount / ₹3,000), independently of the 36-cheque policy text', () => {
  assert.equal(pdcCount(3000), 1);
  assert.equal(pdcCount(6000), 2);
  assert.equal(pdcCount(7000), 3);
  assert.equal(pdcCount(10000), 4);
  assert.equal(pdcCount(46000), 16);
});

test('bank details encrypt and decrypt without storing account text in the payload', () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret-long-enough-for-bank-details-encryption';
  try {
    const bank = { BankName: 'State Bank of India', AccountHolderName: 'Test Applicant', AccountNumber: '123456789012', IFSC: 'SBIN0000123' };
    const encrypted = encrypt(bank);
    assert.equal(encrypted.includes(bank.AccountNumber), false);
    assert.deepEqual(decrypt(encrypted), bank);
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }
});

test('repayment start dates are strict and deadline is the existing 36-month loan term', () => {
  assert.equal(dateValue('2027-02-29'), null);
  const start = dateValue('2028-02-29');
  assert.ok(start);
  assert.equal(addMonths(start, LOAN_TENURE_MONTHS).toISOString().slice(0, 10), '2031-02-28');
});
