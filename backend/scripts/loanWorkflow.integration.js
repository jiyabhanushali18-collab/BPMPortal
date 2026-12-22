// Real local integration check: isolated MongoDB + SMTP sink + production frontend in headless Chrome.
// Run with: $env:MONGO_INTEGRATION_URI='mongodb://127.0.0.1:27017'; node test/loanWorkflow.integration.js
// It refuses remote MongoDB hosts, uses a uniquely named temporary database, then drops only that database.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const net = require('node:net');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const jwt = require('jsonwebtoken');

const databaseName = `bpmportal_loan_workflow_test_${process.pid}_${Date.now()}`;
const uploadDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'bpm-loan-workflow-uploads-'));
process.env.UPLOAD_DIR = uploadDirectory;
const baseMongoUri = process.env.MONGO_INTEGRATION_URI || 'mongodb://127.0.0.1:27017';
const parsedMongoUri = new URL(baseMongoUri);
if (!['mongodb:', 'mongodb+srv:'].includes(parsedMongoUri.protocol)
  || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsedMongoUri.hostname)
  || parsedMongoUri.username || parsedMongoUri.password || (parsedMongoUri.pathname && parsedMongoUri.pathname !== '/')) {
  throw new Error('Integration tests require a local MongoDB base URI without credentials or a database path.');
}
const mongoUri = `${baseMongoUri.replace(/\/$/, '')}/${databaseName}`;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = `local-integration-secret-${crypto.randomBytes(32).toString('hex')}`;
process.env.GOOGLE_CLIENT_ID = 'integration-test.apps.googleusercontent.com';
process.env.DEV_LOGIN = 'false';

const { once } = require('node:events');
const mongoose = require('mongoose');
const { Application, Household, LoanDisbursement, LoanFundTransfer, Member, Notice } = require('../models');
const { decrypt, LOAN_TENURE_MONTHS } = require('../loanDisbursement');
const { roleWaitedFor } = require('../workflow');

const ROOT = path.resolve(__dirname, '..', '..');
const FRONTEND = path.join(ROOT, 'frontend');
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(fs.existsSync);
const noUi = process.env.SKIP_BROWSER === 'true' || !CHROME;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((err) => err ? reject(err) : resolve(port));
    });
  });
}

function startSmtpSink() {
  const messages = [];
  let rejectNext = false;
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    socket.write('220 loan-test.local ESMTP ready\r\n');
    let pending = '';
    let collecting = false;
    let body = '';
    socket.on('data', (chunk) => {
      pending += chunk;
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end).replace(/\r$/, '');
        pending = pending.slice(end + 1);
        if (collecting) {
          if (line === '.') {
            collecting = false;
            if (rejectNext) {
              rejectNext = false;
              socket.write('451 4.3.0 temporary test delivery failure\r\n');
            } else {
              messages.push(body.replace(/\r\n\.\./g, '\r\n.'));
              socket.write('250 2.0.0 accepted by local test sink\r\n');
            }
            body = '';
          } else body += `${line}\r\n`;
          continue;
        }
        const command = line.toUpperCase();
        if (command.startsWith('EHLO') || command.startsWith('HELO')) socket.write('250-loan-test.local\r\n250 SIZE 10000000\r\n');
        else if (command.startsWith('MAIL FROM:') || command.startsWith('RCPT TO:')) socket.write('250 2.1.0 ok\r\n');
        else if (command === 'DATA') { collecting = true; socket.write('354 End data with <CR><LF>.<CR><LF>\r\n'); }
        else if (command === 'QUIT') { socket.write('221 2.0.0 bye\r\n'); socket.end(); }
        else if (command.startsWith('RSET') || command.startsWith('NOOP')) socket.write('250 2.0.0 ok\r\n');
        else socket.write('502 5.5.1 command not implemented\r\n');
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, messages, port: server.address().port, failNext() { rejectNext = true; } }));
  });
}

const workers = new Set();
function spawnWorker(command, args, options) {
  const child = spawn(command, args, { windowsHide: true, ...options });
  workers.add(child);
  child.once('exit', () => workers.delete(child));
  return child;
}

async function waitUntil(check, description, timeoutMs = 15000) {
  const until = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < until) {
    try { const value = await check(); if (value) return value; }
    catch (error) { lastError = error; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}`);
}

async function launchBackend(port) {
  const child = spawnWorker(process.execPath, ['server.js'], {
    cwd: path.join(ROOT, 'backend'),
    env: {
      ...process.env, NODE_ENV: 'development', MONGODB_URI: mongoUri, JWT_SECRET: process.env.JWT_SECRET,
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID, DEV_LOGIN: 'false', PORT: String(port),
      SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_SECURE: 'false', SMTP_USER: '', SMTP_PASS: '',
      PORTAL_URL: 'http://127.0.0.1:5173',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  await waitUntil(async () => {
    if (child.exitCode !== null) throw new Error(`Backend exited: ${output.slice(-1200)}`);
    return output.includes('MongoDB Connected') && (await fetch(`http://127.0.0.1:${port}/api/health`).catch(() => null));
  }, 'backend and MongoDB startup');
  return child;
}

async function stopWorker(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await Promise.race([once(child, 'exit'), new Promise((resolve) => setTimeout(resolve, 4000))]);
}

async function request(port, method, route, token, body) {
  const multipart = body instanceof FormData;
  const response = await fetch(`http://127.0.0.1:${port}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? (multipart ? body : JSON.stringify(body)) : undefined,
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let smtp;
let backend;
let frontend;
let chrome;
let chromeDir;
let browser;
let dbTouched = false;
let passed = 0;

function pass(name) { passed += 1; console.log(`PASS ${name}`); }

async function browserE2E({ applicant, applicantB, trustees, appId, appBId, frontendPort, backendPort }) {
  if (noUi) { console.log('SKIP browser E2E: Chrome/Edge executable is not available.'); return false; }
  const chromePort = await freePort();
  chromeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bpm-loan-chrome-'));
  chrome = spawnWorker(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${chromePort}`, `--user-data-dir=${chromeDir}`, 'about:blank',
  ], { stdio: 'ignore' });
  await waitUntil(async () => (await fetch(`http://127.0.0.1:${chromePort}/json/version`).catch(() => null))?.ok, 'Chrome DevTools endpoint');
  const pageResponse = await fetch(`http://127.0.0.1:${chromePort}/json/new?http://127.0.0.1:${frontendPort}/`, { method: 'PUT' });
  const target = await pageResponse.json();
  browser = new WebSocket(target.webSocketDebuggerUrl);
  await once(browser, 'open');
  let nextId = 0;
  const pending = new Map();
  browser.addEventListener('message', (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    browser.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); } }, 10000).unref();
  });
  const evaluate = async (expression) => {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  };
  const runScript = (fn, arg) => `(${fn.toString()})(${JSON.stringify(arg)})`;
  const userToken = (member) => jwt.sign({ memberID: member.MemberID, tv: 0, sid: crypto.randomBytes(16).toString('hex') }, process.env.JWT_SECRET, { expiresIn: '10m' });
  const goAs = async (member, url) => {
    await evaluate(`localStorage.setItem('ks_token', ${JSON.stringify(userToken(member))}); localStorage.removeItem('ks_user'); localStorage.setItem('ks_last_active', String(Date.now())); true`);
    await cdp('Page.navigate', { url });
  };
  const textIncludes = async (needle) => {
    try { return await waitUntil(async () => (await evaluate('document.body?.innerText || ""')).includes(needle), `page text ${needle}`); }
    catch (error) {
      const body = await evaluate('document.body?.innerText || ""');
      throw new Error(`${error.message}; current page: ${body.slice(0, 1200)} ... ${body.slice(-900)}`);
    }
  };
  const fillApplicantForm = async (accountNumber) => {
    await textIncludes('Loan disbursement');
    await waitUntil(async () => await evaluate(`Array.from(document.querySelectorAll('select')).some(select => Array.from(select.options).some(option => option.value === 'State Bank of India'))`), 'bank options loaded in applicant form');
    const formState = await evaluate(runScript((account) => {
      const select = document.querySelector('select');
      const set = (element, value) => {
        const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      };
      set(select, 'State Bank of India');
      const inputs = [...document.querySelectorAll('input')];
      set(inputs.find((input) => input.autocomplete === 'name'), 'Browser Applicant');
      const numbers = inputs.filter((input) => input.inputMode === 'numeric');
      set(numbers[0], account); set(numbers[1], account);
      set(inputs.find((input) => input.maxLength === 11), 'SBIN0000123');
      set(inputs.find((input) => input.type === 'date'), new Date(Date.now() + 70 * 86400000).toISOString().slice(0, 10));
      const form = document.querySelector('#loan-disbursement-title')?.closest('section')?.querySelector('form');
      return { bank: select.value, fields: inputs.length, valid: Boolean(form?.checkValidity()), values: inputs.map((input) => input.value) };
    }, accountNumber));
    if (!formState.valid) throw new Error(`Browser form did not validate: ${JSON.stringify(formState)}`);
    await evaluate(`document.querySelector('#loan-disbursement-title')?.closest('section')?.querySelector('form')?.requestSubmit(); true`);
  };

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Page.navigate', { url: `http://127.0.0.1:${frontendPort}/` });
  await waitUntil(async () => (await evaluate('location.origin')).startsWith(`http://127.0.0.1:${frontendPort}`), 'frontend origin in Chrome');
  await goAs(applicant, `http://127.0.0.1:${frontendPort}/applications/${appId}`);
  await fillApplicantForm('987654321012');
  await textIncludes('Bank details are awaiting Account Trustee verification.');
  pass('browser applicant submitted bank details from ApplicationPage');
  await stopWorker(backend); backend = null; backend = await launchBackend(backendPort);
  assert.equal((await Application.findOne({ AppID: appId })).Status, 'Bank Details Submitted');
  assert.equal((await LoanDisbursement.findOne({ AppID: appId })).TrusteeDecision, '');
  pass('server restart preserved submitted bank details for Account Trustee review');

  await goAs(trustees.account, `http://127.0.0.1:${frontendPort}/review/loan-disbursements`);
  await textIncludes('Loan disbursement verification');
  await textIncludes('••••1012');
  await evaluate(runScript((id) => {
    const textarea = document.querySelector('textarea');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(textarea, 'Browser test correction: verify bank proof.');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    const button = [...document.querySelectorAll('button')].find((item) => item.innerText.includes('Return for correction'));
    button?.click(); return Boolean(button);
  }, appId));
  await textIncludes(`${appId}: Bank details returned to the applicant.`);
  pass('browser Account Trustee returned details with a correction note');
  await stopWorker(backend); backend = null; backend = await launchBackend(backendPort);

  await goAs(applicant, `http://127.0.0.1:${frontendPort}/applications/${appId}`);
  await textIncludes('Browser test correction: verify bank proof.');
  await fillApplicantForm('987654321099');
  await textIncludes('Bank details are awaiting Account Trustee verification.');
  pass('browser applicant saw the correction and resubmitted corrected details');
  await stopWorker(backend); backend = null; backend = await launchBackend(backendPort);
  assert.equal((await Application.findOne({ AppID: appId })).Status, 'Bank Details Submitted');
  assert.equal(decrypt((await LoanDisbursement.findOne({ AppID: appId })).EncryptedBankDetails).AccountNumber, '987654321099');

  await goAs(trustees.account, `http://127.0.0.1:${frontendPort}/review/loan-disbursements`);
  await textIncludes('••••1099');
  await evaluate(`[...document.querySelectorAll('button')].find(x=>x.innerText.includes('Verify and sanction loan'))?.click(); true`);
  await textIncludes(`${appId}: Loan sanctioned.`);
  pass('browser Account Trustee verified the corrected details and sanctioned the loan');

  await goAs(applicant, `http://127.0.0.1:${frontendPort}/applications/${appId}`);
  await textIncludes('Sanctioned - awaiting fund transfer');
  pass('browser applicant saw the persisted sanctioned status');

  await goAs(applicant, `http://127.0.0.1:${frontendPort}/applications`);
  await textIncludes('Education Loan for Browser Applicant');
  const familyBody = await evaluate('document.body?.innerText || ""');
  assert.equal(familyBody.includes('Family B Applicant'), false);
  await evaluate(`(() => { const button=[...document.querySelectorAll('button')].find(item=>item.innerText.includes('Education Loan for Browser Applicant')); button?.click(); return Boolean(button); })()`);
  await waitUntil(async () => (await evaluate('location.pathname')) === `/applications/${appId}`, 'Family A application row to open its own application detail');
  await textIncludes('Sanctioned - awaiting fund transfer');
  pass('browser Family A saw and tracked its own application, never Family B’s application');

  await goAs(trustees.verifier, `http://127.0.0.1:${frontendPort}/applications`);
  await textIncludes('Applications');
  const applicationsBody = await evaluate('document.body?.innerText || ""');
  assert.equal(applicationsBody.includes('Browser Applicant'), false);
  assert.equal(applicationsBody.includes('Family B Applicant'), false);
  pass('browser staff Applications section did not show either other-family application');
  await goAs(trustees.verifier, `http://127.0.0.1:${frontendPort}/review`);
  await textIncludes('Family B Applicant');
  await evaluate(`(() => { const button=[...document.querySelectorAll('button')].find(item=>item.innerText.includes('Family B Applicant')); button?.click(); return Boolean(button); })()`);
  await waitUntil(async () => (await evaluate('location.pathname')) === `/review/${appBId}`, 'staff Review queue row to open the staff review detail');
  await textIncludes('Family B Applicant');
  assert.equal((await evaluate('document.body?.innerText || ""')).includes('Application not found'), false);
  pass('browser Verifier opened another family’s application from Review through the staff review detail');
  browser.close(); browser = null;
  return true;
}

async function run() {
  const port = await freePort();
  const frontendPort = await freePort();
  const smtpReady = await startSmtpSink();
  smtp = smtpReady;
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(smtp.port);
  process.env.SMTP_SECURE = 'false';
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
  dbTouched = true;
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  const baseId = 70000000 + (process.pid % 1000000) * 10;
  const familyId = `IT-${crypto.randomBytes(8).toString('hex')}`;
  const roles = ['Member', 'Verifier', 'Education Committee Member', 'Education Trustee', 'Account Committee Member', 'Account Trustee'];
  const members = await Promise.all(roles.map((role, index) => Member.create({
    MemberID: baseId + index, FamilyID: index === 0 ? familyId : `IT-STAFF-${baseId + index}`,
    Name: index === 0 ? 'Browser Applicant' : `Loan Test ${role}`, Email: index === 0 ? `loan-test-${baseId}@example.test` : `staff-${baseId + index}@example.test`,
    Role: role, TokenVersion: 0,
  })));
  const applicant = members[0];
  const familyBId = `IT-B-${crypto.randomBytes(8).toString('hex')}`;
  const applicantB = await Member.create({ MemberID: baseId + 6, FamilyID: familyBId, Name: 'Family B Applicant', Email: `family-b-${baseId}@example.test`, Role: 'Member' });
  const admin = await Member.create({ MemberID: baseId + 7, FamilyID: `IT-ADMIN-${baseId}`, Name: 'Loan Test Admin', Email: `admin-${baseId}@example.test`, Role: 'Admin' });
  const trustees = { verifier: members[1], account: members[5] };
  await Household.create({ FamilyID: familyId, Status: 'Accepted', RegisteredBy: applicant.MemberID, RegisteredByName: applicant.Name });
  await Household.create({ FamilyID: familyBId, Status: 'Accepted', RegisteredBy: applicantB.MemberID, RegisteredByName: applicantB.Name });
  const appId = baseId + 1;
  const appBId = baseId + 2;
  const appUid = `IT-LOAN-${baseId}`;
  await Application.create({
    AppID: appId, AppUID: appUid, MemberID: applicant.MemberID, FamilyID: familyId, StudentID: baseId + 20,
    ApplicantName: applicant.Name, Category: 'Education Loan', AmountRequested: 3000, ApprovedAmount: 0, PaidAmount: 0,
    Status: 'Submitted', WorkflowVersion: 2, CurrentStep: 1, AssignedRole: 'Verifier',
    Details: { answers: {}, result: { eligibleAmount: 3000, loanOnly: true, loanMax: 3000, documents: [], repayMonths: LOAN_TENURE_MONTHS } },
    History: [],
  });
  await Application.create({
    AppID: appBId, AppUID: `IT-SCHOLARSHIP-${baseId}`, MemberID: applicantB.MemberID, FamilyID: familyBId, StudentID: baseId + 21,
    ApplicantName: applicantB.Name, Category: 'Scholarship', AmountRequested: 2000, ApprovedAmount: 0, PaidAmount: 0,
    Status: 'Submitted', WorkflowVersion: 2, CurrentStep: 1, AssignedRole: 'Verifier',
    Details: { answers: {}, result: { eligibleAmount: 2000, documents: [] } }, History: [],
  });
  pass('isolated MongoDB fixture created in a uniquely named local test database');

  backend = await launchBackend(port);
  const token = (member) => jwt.sign({ memberID: member.MemberID, tv: 0, sid: crypto.randomBytes(12).toString('hex') }, process.env.JWT_SECRET, { expiresIn: '10m' });
  const applicantToken = token(applicant);
  const applicantBToken = token(applicantB);
  const adminToken = token(admin);
  const staffTokens = members.slice(1).map(token);

  let emailTestId = baseId + 100;
  const createFinalLoanFor = async (person, family, uid) => {
    emailTestId += 1;
    const id = emailTestId;
    await Application.create({
      AppID: id, AppUID: uid, MemberID: person.MemberID, FamilyID: family, StudentID: baseId + 21,
      ApplicantName: person.Name, Category: 'Education Loan', AmountRequested: 1000, ApprovedAmount: 0, PaidAmount: 0,
      Status: 'In Review', WorkflowVersion: 2, CurrentStep: 5, AssignedRole: 'Account Trustee',
      HeldBy: members[5].MemberID, HeldByName: members[5].Name, HeldSince: new Date(), HeldActiveAt: new Date(),
      Details: { answers: {}, result: { eligibleAmount: 1000, loanOnly: true, loanMax: 1000 } },
      History: ['Verifier', 'Education Committee review', 'Education Trustee review', 'Account Committee review'].map((stage) => ({ Stage: stage, Action: 'approved', At: new Date() })),
    });
    return id;
  };
  const missingEmailAppId = await createFinalLoanFor(applicantB, familyBId, `IT-MISSING-${baseId}`);
  const originalFamilyBEmail = applicantB.Email;
  await Member.updateOne({ MemberID: applicantB.MemberID, FamilyID: familyBId }, { $set: { Email: '' } });
  const smtpBeforeMissing = smtp.messages.length;
  const missingEmailApproval = await request(port, 'POST', `/api/officer/applications/${missingEmailAppId}/review`, staffTokens[4], { action: 'approve', approvedAmount: 1000 });
  assert.equal(missingEmailApproval.status, 200);
  let missingEmailApp = await Application.findOne({ AppID: missingEmailAppId });
  assert.equal(missingEmailApp.LoanApprovalEmailStatus, 'failed');
  assert.match(missingEmailApp.LoanApprovalEmailError, /no valid registered email/i);
  assert.equal(smtp.messages.length, smtpBeforeMissing);
  assert.match((await request(port, 'GET', `/api/officer/applications/${missingEmailAppId}`, adminToken)).data.application.LoanApprovalEmailError, /no valid registered email/i);
  await Member.updateOne({ MemberID: applicantB.MemberID, FamilyID: familyBId }, { $set: { Email: originalFamilyBEmail } });
  const recoveredMissingEmail = await request(port, 'POST', `/api/officer/applications/${missingEmailAppId}/loan-email/retry`, adminToken, { kind: 'approval' });
  assert.equal(recoveredMissingEmail.status, 200);
  assert.equal(recoveredMissingEmail.data.status, 'sent');
  assert.match(smtp.messages.at(-1), new RegExp(originalFamilyBEmail, 'i'));
  assert.equal((await Application.findOne({ AppID: missingEmailAppId })).History.filter((event) => event.Action === 'approved').length, 5);
  assert.equal((await request(port, 'POST', `/api/officer/applications/${missingEmailAppId}/loan-email/retry`, adminToken, { kind: 'approval' })).status, 409);
  assert.equal(smtp.messages.filter((message) => message.includes(originalFamilyBEmail)).length, 1);
  pass('missing family email is recorded for Admin, then a successful retry emails the correct family once without repeating approval');

  const invalidEmailAppId = await createFinalLoanFor(applicantB, familyBId, `IT-INVALID-${baseId}`);
  await Member.updateOne({ MemberID: applicantB.MemberID, FamilyID: familyBId }, { $set: { Email: 'bad-address' } });
  const invalidEmailApproval = await request(port, 'POST', `/api/officer/applications/${invalidEmailAppId}/review`, staffTokens[4], { action: 'approve', approvedAmount: 1000 });
  assert.equal(invalidEmailApproval.status, 200);
  assert.equal((await Application.findOne({ AppID: invalidEmailAppId })).LoanApprovalEmailStatus, 'failed');
  await Member.updateOne({ MemberID: applicantB.MemberID, FamilyID: familyBId }, { $set: { Email: originalFamilyBEmail } });
  pass('invalid family email fails safely without sending to another recipient');

  const failedDeliveryAppId = await createFinalLoanFor(applicantB, familyBId, `IT-RETRY-${baseId}`);
  smtp.failNext();
  const failedDelivery = await request(port, 'POST', `/api/officer/applications/${failedDeliveryAppId}/review`, staffTokens[4], { action: 'approve', approvedAmount: 1000 });
  assert.equal(failedDelivery.status, 200);
  assert.equal((await Application.findOne({ AppID: failedDeliveryAppId })).LoanApprovalEmailStatus, 'failed');
  const forbiddenRetry = await request(port, 'POST', `/api/officer/applications/${failedDeliveryAppId}/loan-email/retry`, staffTokens[4], { kind: 'approval' });
  assert.equal(forbiddenRetry.status, 403);
  const successfulRetry = await request(port, 'POST', `/api/officer/applications/${failedDeliveryAppId}/loan-email/retry`, adminToken, { kind: 'approval' });
  assert.equal(successfulRetry.status, 200);
  assert.equal(successfulRetry.data.status, 'sent');
  assert.equal((await request(port, 'POST', `/api/officer/applications/${failedDeliveryAppId}/loan-email/retry`, adminToken, { kind: 'approval' })).status, 409);
  assert.equal((await Application.findOne({ AppID: failedDeliveryAppId })).History.filter((event) => event.Action === 'approved').length, 5);
  pass('SMTP failure is persisted; only Admin can retry after delivery recovers, and success cannot be duplicated');
  const familyAList = await request(port, 'GET', '/api/applications', applicantToken);
  const familyBList = await request(port, 'GET', '/api/applications', applicantBToken);
  assert.deepEqual(familyAList.data.applications.map((row) => row.AppID), [appId]);
  assert.deepEqual(new Set(familyBList.data.applications.map((row) => row.AppID)), new Set([appBId, missingEmailAppId, invalidEmailAppId, failedDeliveryAppId]));
  assert.equal((await request(port, 'GET', `/api/applications/${appBId}`, applicantToken)).status, 404);
  assert.equal((await request(port, 'GET', `/api/applications/${appId}`, applicantBToken)).status, 404);
  assert.equal((await request(port, 'GET', `/api/applications?type=loan`, applicantBToken)).data.applications.length, 3);
  assert.equal((await request(port, 'GET', `/api/applications?type=loan`, applicantToken)).data.applications[0].AppID, appId);
  const smtpBeforeMainApproval = smtp.messages.length;
  pass('real MongoDB Applications list, filters and detail remain family-scoped in both directions');

  const verifierQueueAtSubmit = await request(port, 'GET', '/api/officer/queue', staffTokens[0]);
  const educationCommitteeQueueAtSubmit = await request(port, 'GET', '/api/officer/queue', staffTokens[1]);
  assert.ok(verifierQueueAtSubmit.data.applications.some((row) => row.AppID === appId));
  assert.ok(educationCommitteeQueueAtSubmit.data.applications.every((row) => row.AppID !== appId));
  assert.equal((await request(port, 'GET', `/api/officer/applications/${appId}`, staffTokens[0])).status, 200);
  pass('new submission appears only in Verifier Review; Verifier opens the other-family detail');
  const wrongRole = await request(port, 'POST', `/api/officer/applications/${appId}/review`, staffTokens[1], { action: 'approve', approvedAmount: 3000 });
  assert.equal(wrongRole.status, 403);
  pass('actual API refuses a role attempting to skip the Verifier stage');

  for (let step = 0; step < 5; step += 1) {
    const beforeQueue = await request(port, 'GET', '/api/officer/queue', staffTokens[step]);
    assert.ok(beforeQueue.data.applications.some((row) => row.AppID === appId), `stage ${step + 1} must be visible in its current role queue`);
    assert.equal((await request(port, 'GET', `/api/officer/applications/${appId}`, staffTokens[step])).status, 200, `stage ${step + 1} review detail`);
    let current = await Application.findOne({ AppID: appId });
    current.HeldBy = members[step + 1].MemberID;
    current.HeldByName = members[step + 1].Name;
    current.HeldSince = new Date(); current.HeldActiveAt = new Date();
    await current.save();
    const result = await request(port, 'POST', `/api/officer/applications/${appId}/review`, staffTokens[step], {
      action: 'approve', ...(step > 0 ? { approvedAmount: 3000 } : {}),
    });
    assert.equal(result.status, 200, `workflow step ${step + 1}: ${JSON.stringify(result.data)}`);
    if (step === 3) assert.equal(result.data.application.AssignedRole, 'Account Trustee');
    if (step === 4) assert.match(result.data.message, /Approved by the Account Trustee.*submit bank details for Account Trustee review/);
    current = await Application.findOne({ AppID: appId });
    assert.equal(current.CurrentStep, step + 1 === 5 ? 5 : step + 2);
    if (step < 4) assert.equal(current.AssignedRole, roles[step + 2]);
    const previousQueue = await request(port, 'GET', '/api/officer/queue', staffTokens[step]);
    assert.equal(previousQueue.data.applications.some((row) => row.AppID === appId), false, `stage ${step + 1} must disappear after approval`);
    if (step < 4) {
      const nextQueue = await request(port, 'GET', '/api/officer/queue', staffTokens[step + 1]);
      assert.ok(nextQueue.data.applications.some((row) => row.AppID === appId), `stage ${step + 2} should receive the approved application`);
    }
  }
  let persisted = await Application.findOne({ AppID: appId });
  assert.equal(persisted.Status, 'Loan Approved');
  assert.equal(persisted.AssignedRole, 'Account Trustee');
  assert.equal(persisted.SubStatus, 'Bank details required before loan sanction');
  assert.equal(roleWaitedFor(persisted), null);
  const awaitingApplicant = await request(port, 'GET', '/api/officer/loan-disbursements', staffTokens[4]);
  assert.equal(awaitingApplicant.status, 200);
  assert.equal(awaitingApplicant.data.applications.find((row) => row.application.AppID === appId).application.Status, 'Loan Approved');
  assert.equal(awaitingApplicant.data.applications.find((row) => row.application.AppID === appId).PDCRequired, 1);
  assert.equal((await request(port, 'POST', `/api/officer/applications/${appId}/review`, staffTokens[4], { action: 'approve', approvedAmount: 3000 })).status, 409);
  assert.equal(persisted.History.filter((event) => event.Action === 'approved').length, 5);
  assert.equal(persisted.LoanApprovalEmailStatus, 'sent');
  assert.equal(smtp.messages.length, smtpBeforeMainApproval + 1);
  const mainApprovalEmail = smtp.messages.at(-1);
  assert.match(mainApprovalEmail, new RegExp(applicant.Email, 'i'));
  assert.match(mainApprovalEmail, /final approval from the Account Trustee/i);
  assert.match(mainApprovalEmail, new RegExp(appUid));
  assert.match(mainApprovalEmail, /verify the bank details/i);
  assert.match(mainApprovalEmail, /PDC requirements/i);
  pass('all five role approvals and exactly one approval email persisted through real MongoDB/SMTP');

  await stopWorker(backend); backend = null;
  backend = await launchBackend(port);
  persisted = await Application.findOne({ AppID: appId });
  assert.equal(persisted.Status, 'Loan Approved');
  assert.equal(persisted.History.length, 5);
  assert.equal(smtp.messages.length, smtpBeforeMainApproval + 1);
  pass('process restart preserved final application approval and did not repeat approval email');

  let browserRan = false;
  if (!noUi) {
    frontend = spawnWorker(process.execPath, [path.join(FRONTEND, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(frontendPort), '--strictPort'], {
      cwd: FRONTEND, env: { ...process.env, BROWSER: 'none', VITE_API_PROXY_TARGET: `http://127.0.0.1:${port}` }, stdio: 'ignore',
    });
    await waitUntil(async () => (await fetch(`http://127.0.0.1:${frontendPort}/`).catch(() => null))?.ok, 'Vite frontend startup');
    browserRan = await browserE2E({ applicant, applicantB, trustees, appId, appBId, frontendPort, backendPort: port });
  } else {
    console.log('SKIP browser E2E: Chrome/Edge executable is not available.');
  }

  // If a browser run was skipped, execute the same return/resubmit/sanction HTTP flow.
  if (!browserRan) {
    const startDate = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
    const initial = await request(port, 'POST', `/api/applications/${appId}/loan-disbursement/bank-details`, applicantToken, {
      bankName: 'State Bank of India', accountHolderName: applicant.Name, accountNumber: '987654321012', confirmAccountNumber: '987654321012', ifsc: 'SBIN0000123', repaymentStartDate: startDate,
    });
    assert.equal(initial.status, 200, JSON.stringify(initial.data));
    assert.equal((await Application.findOne({ AppID: appId })).Status, 'Bank Details Submitted');
    const returned = await request(port, 'POST', `/api/officer/loan-disbursements/${appId}/decision`, staffTokens[4], { action: 'return', comment: 'Please verify bank proof.' });
    assert.equal(returned.status, 200);
    assert.equal((await Application.findOne({ AppID: appId })).Status, 'Bank Details Returned');
    const returnedView = await request(port, 'GET', `/api/applications/${appId}/loan-disbursement`, applicantToken);
    assert.equal(returnedView.data.loan.TrusteeComment, 'Please verify bank proof.');
    pass('API return status and correction comment persisted in MongoDB');
    await stopWorker(backend); backend = null; backend = await launchBackend(port);
    assert.equal((await Application.findOne({ AppID: appId })).Status, 'Bank Details Returned');
    const corrected = await request(port, 'POST', `/api/applications/${appId}/loan-disbursement/bank-details`, applicantToken, {
      bankName: 'HDFC Bank', accountHolderName: applicant.Name, accountNumber: '987654321099', confirmAccountNumber: '987654321099', ifsc: 'HDFC0001234', repaymentStartDate: startDate,
    });
    assert.equal(corrected.status, 200);
    const trusteeView = await request(port, 'GET', '/api/officer/loan-disbursements', staffTokens[4]);
    assert.equal(trusteeView.status, 200);
    assert.equal(trusteeView.data.applications[0].bank.MaskedAccountNumber, '••••1099');
    assert.equal(trusteeView.data.applications[0].bank.AccountNumber, undefined);
    const sanctioned = await request(port, 'POST', `/api/officer/loan-disbursements/${appId}/decision`, staffTokens[4], { action: 'approve' });
    assert.equal(sanctioned.status, 200, JSON.stringify(sanctioned.data));
    pass('corrected bank details were accepted and sanctioned through the actual API');
  }

  const transferDate = new Date().toISOString().slice(0, 10);
  const transferPath = `/api/officer/loan-disbursements/${appId}/transfers`;
  const firstTransfer = { amount: 2000, transferDate, transactionReference: `${appUid}-PARTIAL`, method: 'NEFT', remarks: 'First transfer' };
  const awaitingTransferQueue = await request(port, 'GET', '/api/officer/loan-disbursements', staffTokens[4]);
  const awaitingTransfer = awaitingTransferQueue.data.applications.find((row) => row.application.AppID === appId);
  assert.equal(awaitingTransfer.TransferStatus, 'Sanctioned - awaiting fund transfer');
  assert.equal(awaitingTransfer.TransferredAmount, 0);
  assert.equal((await request(port, 'POST', transferPath, staffTokens[3], firstTransfer)).status, 403);
  assert.equal((await request(port, 'POST', transferPath, applicantToken, firstTransfer)).status, 403);
  assert.equal((await request(port, 'POST', transferPath, staffTokens[4], { ...firstTransfer, amount: 3001 })).status, 409);
  assert.equal((await request(port, 'POST', transferPath, staffTokens[4], { ...firstTransfer, transactionReference: '' })).status, 400);
  const transferForm = new FormData();
  Object.entries(firstTransfer).forEach(([key, value]) => transferForm.append(key, value));
  transferForm.append('receipt', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' }), 'transfer-proof.png');
  const firstRecorded = await request(port, 'POST', transferPath, staffTokens[4], transferForm);
  assert.equal(firstRecorded.status, 200, JSON.stringify(firstRecorded.data));
  assert.equal(firstRecorded.data.TransferStatus, 'Partially Disbursed');
  assert.equal(firstRecorded.data.RemainingAmount, 1000);
  assert.equal(firstRecorded.data.transfer.ReceiptFileName, 'transfer-proof.png');
  assert.equal((await request(port, 'POST', transferPath, staffTokens[4], { ...firstTransfer, amount: 500 })).status, 409);
  assert.equal(smtp.messages.filter((message) => /full sanctioned amount/i.test(message)).length, 0, 'partial transfer must not send a completion email');
  const familyTransferView = await request(port, 'GET', `/api/applications/${appId}/loan-disbursement`, applicantToken);
  assert.equal(familyTransferView.data.loan.TransferredAmount, 2000);
  assert.equal(familyTransferView.data.loan.RemainingAmount, 1000);
  assert.equal(familyTransferView.data.loan.Transfers[0].TransactionReference.slice(-4), 'TIAL');
  const receiptResponse = await fetch(`http://127.0.0.1:${port}/api/applications/${appId}/loan-disbursement/transfers/${firstRecorded.data.transfer._id || (await LoanFundTransfer.findOne({ AppID: appId }))._id}/receipt`, { headers: { Authorization: `Bearer ${applicantToken}` } });
  assert.equal(receiptResponse.status, 200);
  assert.equal(receiptResponse.headers.get('content-type'), 'image/png');
  assert.equal((await receiptResponse.arrayBuffer()).byteLength, 8);
  assert.equal((await request(port, 'GET', `/api/applications/${appId}/loan-disbursement`, applicantBToken)).status, 404);
  smtp.failNext();
  const finalRecorded = await request(port, 'POST', transferPath, staffTokens[4], { ...firstTransfer, amount: 1000, transactionReference: `${appUid}-FINAL`, method: 'RTGS' });
  assert.equal(finalRecorded.status, 200, JSON.stringify(finalRecorded.data));
  assert.equal(finalRecorded.data.TransferStatus, 'Disbursed');
  assert.equal(finalRecorded.data.RemainingAmount, 0);
  assert.equal((await Application.findOne({ AppID: appId })).LoanDisbursementEmailStatus, 'failed');
  assert.equal((await request(port, 'POST', `/api/officer/applications/${appId}/loan-email/retry`, staffTokens[4], { kind: 'disbursement' })).status, 403);
  assert.equal((await request(port, 'POST', `/api/officer/applications/${appId}/loan-email/retry`, adminToken, { kind: 'disbursement' })).data.status, 'sent');
  const finalEmail = smtp.messages.find((message) => /full sanctioned amount/i.test(message));
  assert.ok(finalEmail, 'full transfer sends a separate disbursement email');
  assert.match(finalEmail, new RegExp(applicant.Email, 'i'));
  assert.match(finalEmail, /successfully disbursed/i);
  assert.match(finalEmail, new RegExp(`${appUid}-PARTIAL`));
  assert.match(finalEmail, new RegExp(`${appUid}-FINAL`));
  assert.equal(finalEmail.includes('987654321099'), false, 'email must not expose full account number');
  assert.equal(await LoanFundTransfer.countDocuments({ AppID: appId, FamilyID: familyId }), 2, 'email retry must not repeat payment recording');
  assert.equal((await request(port, 'POST', `/api/officer/applications/${appId}/loan-email/retry`, adminToken, { kind: 'disbursement' })).status, 409);
  pass('Account Trustee recorded partial and full transfers; duplicate, excess and unauthorized requests were refused');

  const duplicateSanction = await request(port, 'POST', `/api/officer/loan-disbursements/${appId}/decision`, staffTokens[4], { action: 'approve' });
  assert.equal(duplicateSanction.status, 409);
  persisted = await Application.findOne({ AppID: appId });
  const bankRecord = await LoanDisbursement.findOne({ AppID: appId, FamilyID: familyId });
  assert.equal(persisted.Status, 'Loan Sanctioned');
  assert.equal(persisted.LoanSanctionEmailStatus, 'sent');
  assert.equal(bankRecord.TrusteeDecision, 'approved');
  assert.equal(decrypt(bankRecord.EncryptedBankDetails).AccountNumber, '987654321099');
  assert.equal(bankRecord.RepaymentStatus, 'Not confirmed complete');
  assert.equal(bankRecord.TransferStatus, 'Disbursed');
  assert.equal(bankRecord.TransferredAmount, 3000);
  assert.equal(await LoanFundTransfer.countDocuments({ AppID: appId, FamilyID: familyId }), 2);
  assert.equal((await Application.findOne({ AppID: appId })).Status, 'Loan Sanctioned');
  assert.equal((await Notice.find({ AppID: appId, MemberID: applicant.MemberID, Kind: 'loan transfer recorded' })).length, 2);
  assert.equal((await Notice.find({ AppID: appId, MemberID: applicant.MemberID, Kind: 'loan fully disbursed' })).length, 1);
  assert.equal(smtp.messages.filter((message) => /This confirms the sanction only/i.test(message)).length, 1);
  assert.equal(smtp.messages.filter((message) => /full sanctioned amount/i.test(message)).length, 1);
  pass('sanction, encrypted bank data and one sanction email persisted in MongoDB');

  await stopWorker(backend); backend = null;
  backend = await launchBackend(port);
  persisted = await Application.findOne({ AppID: appId });
  const loanAfterRestart = await LoanDisbursement.findOne({ AppID: appId });
  assert.equal(persisted.Status, 'Loan Sanctioned');
  assert.equal(loanAfterRestart.TrusteeDecision, 'approved');
  assert.equal(loanAfterRestart.TransferStatus, 'Disbursed');
  assert.equal(loanAfterRestart.TransferredAmount, 3000);
  assert.equal(await LoanFundTransfer.countDocuments({ AppID: appId, FamilyID: familyId }), 2);
  assert.equal(smtp.messages.filter((message) => /full sanctioned amount/i.test(message)).length, 1, 'restart must not repeat final email');
  pass('server process restart preserved the sanctioned application and bank decision');

  const dueAt = new Date(Date.now() + 30 * 86400000);
  await LoanDisbursement.updateOne({ AppID: appId }, { $set: { RepaymentDeadline: dueAt } });
  await stopWorker(backend); backend = null;
  backend = await launchBackend(port); // startup scheduler should send the due reminder
  await waitUntil(() => smtp.messages.filter((message) => /repayment period/i.test(message)).length === 1, 'repayment reminder SMTP delivery');
  const reminderLoan = await LoanDisbursement.findOne({ AppID: appId });
  assert.equal(reminderLoan.ReminderHistory.length, 1);
  assert.equal(reminderLoan.ReminderHistory[0].EmailStatus, 'sent');
  assert.equal(reminderLoan.RepaymentStatus, 'Not confirmed complete');
  pass('restart-triggered reminder was received once and did not mark repayment complete');
  await stopWorker(backend); backend = null;
  backend = await launchBackend(port);
  await wait(500);
  assert.equal(smtp.messages.filter((message) => /repayment period/i.test(message)).length, 1);
  assert.equal((await LoanDisbursement.findOne({ AppID: appId })).ReminderHistory.length, 1);
  pass('second server restart did not duplicate the repayment reminder');

  const applicantNotices = await Notice.find({ AppID: appId, MemberID: applicant.MemberID });
  assert.ok(applicantNotices.some((notice) => notice.Kind === 'approved'));
  assert.ok(applicantNotices.some((notice) => notice.Kind === 'loan sanctioned'));
  pass('approval and sanction in-app notices persisted in MongoDB');
}

let finalError;
(async () => {
  try {
    await run();
    console.log(`\nRESULT MongoDB integration + local SMTP: passed (${passed} checkpoints), failed (0). Browser E2E: ${noUi ? 'skipped' : 'included when Chrome is available'}.`);
  } catch (error) {
    finalError = error;
    console.error('FAIL', error.stack || error);
  } finally {
    if (browser && browser.readyState === WebSocket.OPEN) browser.close();
    await stopWorker(backend).catch(() => {});
    await stopWorker(frontend).catch(() => {});
    await stopWorker(chrome).catch(() => {});
    if (chromeDir) fs.rmSync(chromeDir, { recursive: true, force: true });
    fs.rmSync(uploadDirectory, { recursive: true, force: true });
    if (dbTouched) {
      if (!databaseName.startsWith('bpmportal_loan_workflow_test_')) throw new Error('Refusing to clean a database outside the integration test prefix.');
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (smtp?.server) await new Promise((resolve) => smtp.server.close(resolve));
  }
  if (finalError) process.exitCode = 1;
})().catch((error) => { console.error(error); process.exitCode = 1; });
