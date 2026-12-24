const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { pdcCount, dateValue, addMonths, encrypt, decrypt, readDetails, moveToBankKey, LOAN_TENURE_MONTHS } = require('../loanDisbursement');

const BANK = { BankName: 'State Bank of India', AccountHolderName: 'Test Applicant', AccountNumber: '123456789012', IFSC: 'SBIN0000123' };
const SIGN_IN = 'test-secret-long-enough-for-the-sign-in-key';
const BANK_KEY = 'test-secret-long-enough-for-bank-details-only';
// What the portal saved before bank details had their own key: sealed with the sign-in key, with no "v2." in front
function sealedTheOldWay(value, secret) {
  const key = crypto.createHmac('sha256', secret).update('bharapar-setu/loan-bank-details/v1').digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${data.toString('base64')}`;
}
// Runs with these settings, then puts back what was there
async function withKeys(keys, run) {
  const before = { JWT_SECRET: process.env.JWT_SECRET, BANK_DETAILS_KEY: process.env.BANK_DETAILS_KEY };
  const set = (values) => Object.entries(values).forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  set(keys);
  try { await run(set); } finally { set(before); }
}

test('PDC count follows ceil(approved amount / ₹3,000), independently of the 36-cheque policy text', () => {
  assert.equal(pdcCount(3000), 1);
  assert.equal(pdcCount(6000), 2);
  assert.equal(pdcCount(7000), 3);
  assert.equal(pdcCount(10000), 4);
  assert.equal(pdcCount(46000), 16);
});

test('bank details encrypt and decrypt without storing account text, and survive a change of the sign-in key', async () => {
  await withKeys({ JWT_SECRET: SIGN_IN, BANK_DETAILS_KEY: BANK_KEY }, (set) => {
    const encrypted = encrypt(BANK);
    assert.equal(encrypted.includes(BANK.AccountNumber), false);
    set({ JWT_SECRET: 'a-completely-different-sign-in-key-123456' });
    assert.deepEqual(decrypt(encrypted), BANK);
  });
});

test('without its own key no bank details are saved, and details that cannot be read do not throw', async () => {
  await withKeys({ JWT_SECRET: SIGN_IN, BANK_DETAILS_KEY: undefined }, (set) => {
    assert.throws(() => encrypt(BANK), /BANK_DETAILS_KEY/);
    set({ BANK_DETAILS_KEY: BANK_KEY });
    const encrypted = encrypt(BANK);
    set({ BANK_DETAILS_KEY: 'another-key-that-is-long-enough-1234567890' });
    assert.equal(readDetails(encrypted), null);
    assert.equal(readDetails('not an encrypted value'), null);
  });
});

test('details saved with the sign-in key are moved to the bank details key once, and stay readable', async () => {
  await withKeys({ JWT_SECRET: SIGN_IN, BANK_DETAILS_KEY: BANK_KEY }, async (set) => {
    const rows = [{ AppID: 1, EncryptedBankDetails: sealedTheOldWay(BANK, SIGN_IN) }, { AppID: 2, EncryptedBankDetails: sealedTheOldWay(BANK, 'some-other-sign-in-key-that-was-used-before') }];
    const unreadable = rows[1].EncryptedBankDetails;
    assert.deepEqual(readDetails(rows[0].EncryptedBankDetails), BANK); // readable before the move too
    const model = {
      find: async () => rows.filter((r) => !r.EncryptedBankDetails.startsWith('v2.')),
      updateOne: async (q, update) => { Object.assign(rows.find((r) => r.AppID === q.AppID && r.EncryptedBankDetails === q.EncryptedBankDetails), update.$set); },
    };
    assert.deepEqual(await moveToBankKey(model), { moved: 1, unreadable: 1 });
    assert.equal(rows[1].EncryptedBankDetails, unreadable); // never overwritten
    set({ JWT_SECRET: 'a-completely-different-sign-in-key-123456' });
    assert.deepEqual(decrypt(rows[0].EncryptedBankDetails), BANK);
  });
});

test('repayment start dates are strict and deadline is the existing 36-month loan term', () => {
  assert.equal(dateValue('2027-02-29'), null);
  const start = dateValue('2028-02-29');
  assert.ok(start);
  assert.equal(addMonths(start, LOAN_TENURE_MONTHS).toISOString().slice(0, 10), '2031-02-28');
});
