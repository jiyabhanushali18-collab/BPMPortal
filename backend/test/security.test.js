// Basic safety tests. They run without a database: the models are replaced with small in-memory fakes.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-1234567890';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bpm-uploads-'));

const { test, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { Member, FamilyMember, Application, ApplicationDocument, WorkflowStep } = require('../models');
const app = require('../server');

const MEMBERS = [
  { MemberID: 1, Name: 'Asha A', FamilyID: 'FAM-A', Role: 'Member' },
  { MemberID: 2, Name: 'Bharat B', FamilyID: 'FAM-B', Role: 'Member' },
  { MemberID: 3, Name: 'Staff S', FamilyID: 'FAM-S', Role: 'Approver' },
];

let server, base, familyStore, createdApps, docStore;
const tokenFor = (id, secret = process.env.JWT_SECRET) => jwt.sign({ memberID: id }, secret);
const asUser = (id) => ({ Authorization: `Bearer ${tokenFor(id)}`, 'Content-Type': 'application/json' });

async function call(method, path, { headers = {}, body } = {}) {
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json };
}

before(async () => {
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true });
});

beforeEach(() => {
  mock.restoreAll();
  familyStore = [
    { FamilyMemberID: 10, FamilyID: 'FAM-A', Name: 'Child A' },
    { FamilyMemberID: 20, FamilyID: 'FAM-B', Name: 'Child B' },
  ];
  createdApps = [];
  const open = { Status: 'Submitted', Details: { result: { documents: ['Income Certificate'] } } };
  const bApp = { AppID: 5, FamilyID: 'FAM-B', MemberID: 2, CurrentStep: 1, AmountRequested: 1000, ...open, save: async () => {} };
  const sApp = { AppID: 6, FamilyID: 'FAM-S', MemberID: 3, CurrentStep: 1, AmountRequested: 1000, ...open, save: async () => {} };

  mock.method(Member, 'findOne', (q) => ({ select: async () => MEMBERS.find((m) => m.MemberID === q.MemberID) || null }));
  mock.method(FamilyMember, 'find', (q) => ({ sort: async () => familyStore.filter((m) => m.FamilyID === q.FamilyID) }));
  // Looking up a student by id finds them in the store; a name lookup (duplicate check) finds nothing
  mock.method(FamilyMember, 'findOne', async (q) => {
    if (q.Name) return null;
    return familyStore.find((m) => m.FamilyMemberID === q.FamilyMemberID && m.FamilyID === q.FamilyID) || null;
  });
  mock.method(FamilyMember, 'create', async (doc) => { familyStore.push(doc); return doc; });
  mock.method(FamilyMember, 'findOneAndUpdate', async (q, update) => {
    const m = familyStore.find((x) => x.FamilyMemberID === q.FamilyMemberID && x.FamilyID === q.FamilyID);
    if (!m) return null;
    Object.assign(m, update.$set);
    return m;
  });
  mock.method(FamilyMember, 'deleteOne', async (q) => {
    const before = familyStore.length;
    familyStore = familyStore.filter((m) => !(m.FamilyMemberID === q.FamilyMemberID && m.FamilyID === q.FamilyID));
    return { deletedCount: before - familyStore.length };
  });
  const checklist = ['Aadhaar Card (Student)', 'Income Certificate'];
  const aApp = { AppID: 4, FamilyID: 'FAM-A', MemberID: 1, Status: 'Submitted', Details: { result: { documents: checklist } } };
  const closedApp = { AppID: 7, FamilyID: 'FAM-A', MemberID: 1, Status: 'Approved', Details: { result: { documents: checklist } } };
  mock.method(Application, 'findOne', async (q) => [aApp, bApp, sApp, closedApp].find((a) => a.AppID === q.AppID) || null);
  docStore = [];
  const query = (rows) => ({ sort: () => query(rows), select: () => query(rows), then: (ok, fail) => Promise.resolve(rows).then(ok, fail) });
  mock.method(ApplicationDocument, 'find', (q) => query(docStore.filter((d) => (q.AppID?.$in ? q.AppID.$in.includes(d.AppID) : d.AppID === q.AppID))));
  mock.method(ApplicationDocument, 'findOne', async (q) => docStore.find((d) => d.DocID === q.DocID && d.AppID === q.AppID) || null);
  mock.method(ApplicationDocument, 'create', async (doc) => { const saved = { Status: 'Uploaded', ...doc }; docStore.push(saved); return saved; });
  mock.method(ApplicationDocument, 'deleteOne', async (q) => { docStore = docStore.filter((d) => d.DocID !== q.DocID); return {}; });
  mock.method(Application, 'find', (q) => ({ sort: async () => createdApps.filter((a) => a.MemberID === q.MemberID) }));
  mock.method(Application, 'create', async (doc) => { createdApps.push(doc); return doc; });
  mock.method(WorkflowStep, 'find', () => ({ sort: async () => [] }));
  mock.method(WorkflowStep, 'insertMany', async () => []);
  mock.method(WorkflowStep, 'updateOne', async () => ({}));
  let seq = 1000;
  mock.method(mongoose.models.Counter, 'findByIdAndUpdate', async () => ({ seq: ++seq }));
});

test('signed-out requests are refused everywhere', async () => {
  for (const [method, path] of [
    ['GET', '/api/family/FAM-A'],
    ['POST', '/api/family/add'],
    ['DELETE', '/api/family/10'],
    ['GET', '/api/applications/member/1'],
    ['POST', '/api/applications/submit'],
    ['GET', '/api/applications/5/workflow'],
    ['GET', '/api/members/1'],
    ['GET', '/api/dashboard/1'],
    ['POST', '/api/eligibility/check-policy'],
    ['GET', '/api/officer/applications'],
    ['GET', '/api/auth/me'],
  ]) {
    const r = await call(method, path);
    assert.equal(r.status, 401, `${method} ${path} should need sign-in`);
  }
});

test('a token signed with the old default secret is refused', async () => {
  const r = await call('GET', '/api/family/FAM-A', { headers: { Authorization: `Bearer ${tokenFor(1, 'secret')}` } });
  assert.equal(r.status, 401);
});

test('the open purge and self-promotion endpoints are gone', async () => {
  const purge = await call('POST', '/api/admin/purge', { headers: asUser(1), body: { confirmCode: 'PURGE-BHARAPAR-CONFIRM' } });
  assert.equal(purge.status, 404);
  const promote = await call('PUT', '/api/members/1/bpm', { headers: asUser(1), body: { isBPMMember: true, bpmDept: 'Education', bpmPosition: 'Trustee' } });
  assert.equal(promote.status, 404);
  const search = await call('GET', '/api/members/search/name?q=ab', { headers: asUser(1) });
  assert.equal(search.status, 404);
});

test('family A cannot read family B', async () => {
  const own = await call('GET', '/api/family/FAM-A', { headers: asUser(1) });
  assert.equal(own.status, 200);
  assert.deepEqual(own.json.members.map((m) => m.FamilyMemberID), [10]);
  const other = await call('GET', '/api/family/FAM-B', { headers: asUser(1) });
  assert.equal(other.status, 403);
});

test('family A cannot delete a member of family B', async () => {
  const r = await call('DELETE', '/api/family/20', { headers: asUser(1) });
  assert.equal(r.status, 404);
  assert.ok(familyStore.some((m) => m.FamilyMemberID === 20));
  const own = await call('DELETE', '/api/family/10', { headers: asUser(1) });
  assert.equal(own.status, 200);
});

test('a new family member always goes into the signed-in user\'s own family', async () => {
  const r = await call('POST', '/api/family/add', { headers: asUser(1), body: { familyId: 'FAM-B', name: 'Sneaky', relation: 'Son' } });
  assert.equal(r.status, 200);
  const added = familyStore.find((m) => m.Name === 'Sneaky');
  assert.equal(added.FamilyID, 'FAM-A');
});

test("anyone in the household can edit a member, but not another family's", async () => {
  const ok = await call('PUT', '/api/family/10', { headers: asUser(1), body: { name: 'Child A Renamed', relation: 'Son', dob: '2010-01-01' } });
  assert.equal(ok.status, 200);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 10).Name, 'Child A Renamed');

  const other = await call('PUT', '/api/family/20', { headers: asUser(1), body: { name: 'Hacked', relation: 'Son' } });
  assert.equal(other.status, 404);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 20).Name, 'Child B');

  const signedOut = await call('PUT', '/api/family/10', { body: { name: 'X', relation: 'Son' } });
  assert.equal(signedOut.status, 401);

  const bad = await call('PUT', '/api/family/10', { headers: asUser(1), body: { name: { $ne: null }, relation: 'Son' } });
  assert.equal(bad.status, 400);
});

test('a name cannot be sent as a query operator', async () => {
  const r = await call('POST', '/api/family/add', { headers: asUser(1), body: { name: { $ne: null }, relation: 'Son' } });
  assert.equal(r.status, 400);
});

const answers = { eduLevel: 'std9to12', currentStd: 11, lastResultPct: 85, totalExpenses: 40000, fatherMonthlyIncome: 30000 };

test('applications belong to the signed-in user, whatever the request says', async () => {
  const other = await call('GET', '/api/applications/member/2', { headers: asUser(1) });
  assert.equal(other.status, 403);

  const r = await call('POST', '/api/applications/submit', {
    headers: asUser(1),
    body: { memberId: 2, familyId: 'FAM-B', studentId: 10, category: 'Scholarship', answers },
  });
  assert.equal(r.status, 200);
  assert.equal(createdApps[0].MemberID, 1);
  assert.equal(createdApps[0].FamilyID, 'FAM-A');
});

test('a student from another family cannot be used', async () => {
  const r = await call('POST', '/api/applications/submit', { headers: asUser(1), body: { studentId: 20, category: 'Scholarship', answers } });
  assert.equal(r.status, 400);
  assert.equal(createdApps.length, 0);
});

test('the server works out the amount and result, not the browser', async () => {
  const r = await call('POST', '/api/applications/submit', {
    headers: asUser(1),
    body: { studentId: 10, category: 'Scholarship', answers, requestedAmount: 9999999, applicantName: 'Someone Else' },
  });
  assert.equal(r.status, 200);
  const saved = createdApps[0];
  assert.equal(saved.StudentID, 10);
  assert.equal(saved.ApplicantName, 'Child A'); // taken from the student record
  assert.equal(saved.AmountRequested, 40000); // capped at what the rules allow
  assert.equal(saved.Details.result.eligibleAmount, 40000);
  assert.equal(saved.Details.result.specialGrant, 75000);
});

test('post-graduation is always a loan', async () => {
  const r = await call('POST', '/api/applications/submit', {
    headers: asUser(1),
    body: { studentId: 10, category: 'Scholarship', answers: { eduLevel: 'pg', totalExpenses: 300000 } },
  });
  assert.equal(r.status, 200);
  assert.equal(createdApps[0].Category, 'Education Loan');
  assert.equal(createdApps[0].AmountRequested, 200000);
});

test('an application with no student or no amount is refused', async () => {
  const noStudent = await call('POST', '/api/applications/submit', { headers: asUser(1), body: { category: 'Scholarship', answers } });
  assert.equal(noStudent.status, 400);
  const noAmount = await call('POST', '/api/applications/submit', { headers: asUser(1), body: { studentId: 10, category: 'Scholarship', answers: { eduLevel: 'std9to12' } } });
  assert.equal(noAmount.status, 400);
});

test('the eligibility check works for a signed-in user and ignores junk', async () => {
  const r = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { ...answers, totalExpenses: '40000', hostelMonths: -5, eduLevel: 'std9to12' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.eligibleAmount, 40000);
  const junk = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { eduLevel: { $ne: 1 }, totalExpenses: 'abc' } });
  assert.equal(junk.status, 200);
  assert.equal(junk.json.eligibleAmount, 0);
});

test('family A cannot see the progress of family B\'s application', async () => {
  const r = await call('GET', '/api/applications/5/workflow', { headers: asUser(1) });
  assert.equal(r.status, 404);
  const mine = await call('GET', '/api/applications/5/workflow', { headers: asUser(2) });
  assert.equal(mine.status, 200);
});

test('a family\'s dashboard and profile are private', async () => {
  assert.equal((await call('GET', '/api/dashboard/2', { headers: asUser(1) })).status, 403);
  assert.equal((await call('GET', '/api/members/2', { headers: asUser(1) })).status, 403);
});

test('only staff can use the officer routes, and never on their own family', async () => {
  const asMember = await call('POST', '/api/officer/applications/5/review', { headers: asUser(1), body: { action: 'approve' } });
  assert.equal(asMember.status, 403);
  const asMemberList = await call('GET', '/api/officer/applications', { headers: asUser(1) });
  assert.equal(asMemberList.status, 403);

  const own = await call('POST', '/api/officer/applications/6/review', { headers: asUser(3), body: { action: 'approve' } });
  assert.equal(own.status, 403);

  const other = await call('POST', '/api/officer/applications/5/review', { headers: asUser(3), body: { action: 'approve' } });
  assert.equal(other.status, 200);
});

test('being listed as a trustee on the profile does not make someone staff', async () => {
  const sneaky = { MemberID: 9, Name: 'Sneaky', FamilyID: 'FAM-Z', Role: 'Member', IsBPMMember: true, BPMDept: 'Education', BPMPosition: 'President' };
  Member.findOne.mock.restore();
  mock.method(Member, 'findOne', () => ({ select: async () => sneaky }));
  const r = await call('GET', '/api/officer/applications', { headers: asUser(9) });
  assert.equal(r.status, 403);
});

// ── Documents ─────────────────────────────────────────────────

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

async function uploadFile(appId, userId, docType, buffer, name = 'scan.pdf') {
  const form = new FormData();
  form.append('docType', docType);
  form.append('file', new Blob([buffer]), name);
  const res = await fetch(`${base}/api/applications/${appId}/documents`, {
    method: 'POST',
    headers: userId ? { Authorization: `Bearer ${tokenFor(userId)}` } : {},
    body: form,
  });
  let json = null;
  try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json };
}

test('documents: signed-out requests are refused', async () => {
  assert.equal((await uploadFile(4, null, 'Income Certificate', PDF)).status, 401);
  assert.equal((await call('GET', '/api/applications/4/documents')).status, 401);
  assert.equal((await call('GET', '/api/applications/4/documents/1001/file')).status, 401);
  assert.equal((await call('DELETE', '/api/applications/4/documents/1001')).status, 401);
  assert.equal((await call('GET', '/api/applications/4')).status, 401);
});

test('documents: a family can upload, list, open and remove its own document', async () => {
  const up = await uploadFile(4, 1, 'Income Certificate', PDF, 'income.pdf');
  assert.equal(up.status, 200);
  assert.equal(up.json.document.DocType, 'Income Certificate');
  assert.equal(up.json.document.Status, 'Uploaded');
  assert.equal(up.json.document.StorageKey, undefined); // the storage location is never sent out

  const list = await call('GET', '/api/applications/4/documents', { headers: asUser(1) });
  assert.equal(list.status, 200);
  assert.equal(list.json.documents.length, 1);
  assert.equal(list.json.canChange, true);
  assert.deepEqual(list.json.checklist, [
    { name: 'Aadhaar Card (Student)', inPerson: false },
    { name: 'Income Certificate', inPerson: false },
  ]);

  const file = await fetch(`${base}/api/applications/4/documents/${up.json.document.DocID}/file`, { headers: asUser(1) });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.ok(Buffer.from(await file.arrayBuffer()).equals(PDF));

  const stored = docStore[0].StorageKey;
  assert.ok(fs.existsSync(path.join(process.env.UPLOAD_DIR, stored)));
  const del = await call('DELETE', `/api/applications/4/documents/${up.json.document.DocID}`, { headers: asUser(1) });
  assert.equal(del.status, 200);
  assert.equal(docStore.length, 0);
  assert.equal(fs.existsSync(path.join(process.env.UPLOAD_DIR, stored)), false);
});

test('documents: only real PDF, JPG and PNG files are accepted, whatever they are called', async () => {
  const text = await uploadFile(4, 1, 'Income Certificate', Buffer.from('just some text'), 'income.pdf');
  assert.equal(text.status, 400);
  const program = await uploadFile(4, 1, 'Income Certificate', Buffer.from('MZ\x90\x00 fake program'), 'photo.png');
  assert.equal(program.status, 400);
  const png = await uploadFile(4, 1, 'Income Certificate', PNG, 'photo.png');
  assert.equal(png.status, 200);
  assert.equal(png.json.document.MimeType, 'image/png');
});

test('documents: files over 5 MB and documents not on the list are refused', async () => {
  const big = await uploadFile(4, 1, 'Income Certificate', Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]), 'big.pdf');
  assert.equal(big.status, 400);
  assert.match(big.json.message, /5 MB/);
  const unknown = await uploadFile(4, 1, 'Something Else', PDF);
  assert.equal(unknown.status, 400);
  assert.equal(docStore.length, 0);
});

test('documents: at most five files for each document', async () => {
  for (let i = 0; i < 5; i += 1) assert.equal((await uploadFile(4, 1, 'Income Certificate', PDF)).status, 200);
  assert.equal((await uploadFile(4, 1, 'Income Certificate', PDF)).status, 400);
  assert.equal((await uploadFile(4, 1, 'Aadhaar Card (Student)', PDF)).status, 200);
});

test("documents: another family cannot see, open, add or remove an application's documents", async () => {
  const up = await uploadFile(4, 1, 'Income Certificate', PDF);
  const id = up.json.document.DocID;
  assert.equal((await call('GET', '/api/applications/4/documents', { headers: asUser(2) })).status, 404);
  assert.equal((await call('GET', `/api/applications/4/documents/${id}/file`, { headers: asUser(2) })).status, 404);
  assert.equal((await call('GET', '/api/applications/4', { headers: asUser(2) })).status, 404);
  assert.equal((await uploadFile(4, 2, 'Income Certificate', PDF)).status, 404);
  assert.equal((await call('DELETE', `/api/applications/4/documents/${id}`, { headers: asUser(2) })).status, 404);
  assert.equal(docStore.length, 1);
});

test('documents: staff can read another family\'s documents but not add or remove them', async () => {
  const up = await uploadFile(4, 1, 'Income Certificate', PDF);
  const id = up.json.document.DocID;
  const list = await call('GET', '/api/applications/4/documents', { headers: asUser(3) });
  assert.equal(list.status, 200);
  assert.equal(list.json.canChange, false);
  const file = await fetch(`${base}/api/applications/4/documents/${id}/file`, { headers: asUser(3) });
  assert.equal(file.status, 200);
  assert.equal((await uploadFile(4, 3, 'Aadhaar Card (Student)', PDF)).status, 403);
  assert.equal((await call('DELETE', `/api/applications/4/documents/${id}`, { headers: asUser(3) })).status, 403);
});

test("documents: staff can change documents on their own family's application, and only read other families'", async () => {
  const own = await call('GET', '/api/applications/6/documents', { headers: asUser(3) });
  assert.equal(own.status, 200);
  assert.equal(own.json.canChange, true); // as a member of their own family
  const other = await call('GET', '/api/applications/5/documents', { headers: asUser(3) });
  assert.equal(other.status, 200);
  assert.equal(other.json.canChange, false); // as staff, read only
});

test('documents: nothing changes once an application is closed, and accepted documents stay', async () => {
  assert.equal((await uploadFile(7, 1, 'Income Certificate', PDF)).status, 409);

  const up = await uploadFile(4, 1, 'Income Certificate', PDF);
  docStore[0].Status = 'Accepted';
  const del = await call('DELETE', `/api/applications/4/documents/${up.json.document.DocID}`, { headers: asUser(1) });
  assert.equal(del.status, 409);
  assert.equal(docStore.length, 1);
});

test('documents: production refuses uploads until storage is set up on purpose', async () => {
  const before = { env: process.env.NODE_ENV, driver: process.env.STORAGE_DRIVER };
  process.env.NODE_ENV = 'production';
  delete process.env.STORAGE_DRIVER;
  try {
    const r = await uploadFile(4, 1, 'Income Certificate', PDF);
    assert.equal(r.status, 503);
    assert.equal(docStore.length, 0);
    process.env.STORAGE_DRIVER = 'local';
    assert.equal((await uploadFile(4, 1, 'Income Certificate', PDF)).status, 200);
  } finally {
    process.env.NODE_ENV = before.env;
    if (before.driver === undefined) delete process.env.STORAGE_DRIVER;
    else process.env.STORAGE_DRIVER = before.driver;
  }
});

test('an application page shows how many documents are in', async () => {
  await uploadFile(4, 1, 'Income Certificate', PDF);
  await uploadFile(4, 1, 'Income Certificate', PDF);
  const r = await call('GET', '/api/applications/4', { headers: asUser(1) });
  assert.equal(r.status, 200);
  assert.equal(r.json.application.DocsRequired, 2);
  assert.equal(r.json.application.DocsUploaded, 1); // two files for one document count once
});

test('documents handed in at the office are listed but not uploaded or counted', async () => {
  const papers = ['Income Certificate', 'Passport Photos x4', 'Post-dated Cheques (all EMIs)'];
  const app = { AppID: 8, FamilyID: 'FAM-A', MemberID: 1, Status: 'Submitted', Details: { result: { documents: papers } } };
  Application.findOne.mock.restore();
  mock.method(Application, 'findOne', async (q) => (q.AppID === 8 ? app : null));

  const list = await call('GET', '/api/applications/8/documents', { headers: asUser(1) });
  assert.deepEqual(list.json.checklist.map((c) => c.inPerson), [false, true, true]);
  assert.equal((await uploadFile(8, 1, 'Passport Photos x4', PDF)).status, 400);

  await uploadFile(8, 1, 'Income Certificate', PDF);
  const detail = await call('GET', '/api/applications/8', { headers: asUser(1) });
  assert.equal(detail.json.application.DocsRequired, 1);
  assert.equal(detail.json.application.DocsUploaded, 1);
});

test('the eligibility result lists each document and whether it is handed in at the office', async () => {
  const r = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { eduLevel: 'pg', totalExpenses: 100000 } });
  assert.equal(r.status, 200);
  const byName = Object.fromEntries(r.json.documentItems.map((d) => [d.name, d.inPerson]));
  assert.equal(byName['Passport Photos x4'], true);
  assert.equal(byName['Post-dated Cheques (all EMIs)'], true);
  assert.equal(byName['Income Certificate'], false);
  assert.equal(r.json.documentItems.length, r.json.documents.length);
});
