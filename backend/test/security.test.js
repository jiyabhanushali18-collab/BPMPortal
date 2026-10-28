// Basic safety tests. They run without a database: the models are replaced with small in-memory fakes.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-1234567890';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';

const { test, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { Member, FamilyMember, Application, WorkflowStep } = require('../models');
const app = require('../server');

const MEMBERS = [
  { MemberID: 1, Name: 'Asha A', FamilyID: 'FAM-A', Role: 'Member' },
  { MemberID: 2, Name: 'Bharat B', FamilyID: 'FAM-B', Role: 'Member' },
  { MemberID: 3, Name: 'Staff S', FamilyID: 'FAM-S', Role: 'Approver' },
];

let server, base, familyStore, createdApps;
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
after(() => server.close());

beforeEach(() => {
  mock.restoreAll();
  familyStore = [
    { FamilyMemberID: 10, FamilyID: 'FAM-A', Name: 'Child A' },
    { FamilyMemberID: 20, FamilyID: 'FAM-B', Name: 'Child B' },
  ];
  createdApps = [];
  const bApp = { AppID: 5, FamilyID: 'FAM-B', MemberID: 2, CurrentStep: 1, AmountRequested: 1000, save: async () => {} };
  const sApp = { AppID: 6, FamilyID: 'FAM-S', MemberID: 3, CurrentStep: 1, AmountRequested: 1000, save: async () => {} };

  mock.method(Member, 'findOne', (q) => ({ select: async () => MEMBERS.find((m) => m.MemberID === q.MemberID) || null }));
  mock.method(FamilyMember, 'find', (q) => ({ sort: async () => familyStore.filter((m) => m.FamilyID === q.FamilyID) }));
  mock.method(FamilyMember, 'findOne', async () => null);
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
  mock.method(Application, 'findOne', async (q) => [bApp, sApp].find((a) => a.AppID === q.AppID) || null);
  mock.method(Application, 'find', (q) => ({ sort: async () => createdApps.filter((a) => a.MemberID === q.MemberID) }));
  mock.method(Application, 'create', async (doc) => { createdApps.push(doc); return doc; });
  mock.method(WorkflowStep, 'find', () => ({ sort: async () => [] }));
  mock.method(WorkflowStep, 'insertMany', async () => []);
  mock.method(WorkflowStep, 'updateOne', async () => ({}));
  mock.method(mongoose.models.Counter, 'findByIdAndUpdate', async () => ({ seq: 1001 }));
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

test('applications belong to the signed-in user, whatever the request says', async () => {
  const other = await call('GET', '/api/applications/member/2', { headers: asUser(1) });
  assert.equal(other.status, 403);

  const r = await call('POST', '/api/applications/submit', {
    headers: asUser(1),
    body: { memberId: 2, familyId: 'FAM-B', applicantName: 'Asha A', category: 'Scholarship', amountRequested: 5000 },
  });
  assert.equal(r.status, 200);
  assert.equal(createdApps[0].MemberID, 1);
  assert.equal(createdApps[0].FamilyID, 'FAM-A');
});

test('bad amounts are refused', async () => {
  for (const amountRequested of [0, -5, 'abc', undefined]) {
    const r = await call('POST', '/api/applications/submit', { headers: asUser(1), body: { applicantName: 'X', category: 'Scholarship', amountRequested } });
    assert.equal(r.status, 400);
  }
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
