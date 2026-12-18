// Checks the larger set of made-up test accounts (scripts/demo-more.js) without a database: the seed's own helpers are
// replaced with small in-memory ones, but every record is checked against the real models, so a wrong status, kind or
// relation fails here instead of on someone's hosted database.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-1234567890';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
process.env.DEV_LOGIN = 'false';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../models');
const { emailKey } = require('../people');
const { checkPolicy, cleanInput } = require('../routes/eligibility');
const { RELATIONS } = require('../routes/family');
const addMore = require('../scripts/demo-more');

const DAY = 86400000;
const daysAgo = (n) => new Date(Date.now() - n * DAY);

// A tiny stand-in for a collection: documents are built with the real model, so its rules still apply.
function store(model) {
  const rows = [];
  const matches = (row, filter) => Object.entries(filter).every(([k, v]) => (v && typeof v === 'object' && '$in' in v ? v.$in.includes(row[k]) : row[k] === v));
  const make = (data) => { const doc = new model(data); const err = doc.validateSync(); if (err) throw new Error(`${model.modelName}: ${err.message}`); return doc; };
  return {
    rows,
    async create(data) { const doc = make(data); rows.push(doc); return doc; },
    async findOne(filter) { return rows.find((r) => matches(r, filter)) || null; },
    async updateOne(filter, update) {
      const row = rows.find((r) => matches(r, filter));
      if (row) { row.set(update.$set); const err = row.validateSync(); if (err) throw new Error(`${model.modelName}: ${err.message}`); }
    },
  };
}

function harness(many) {
  const S = Object.fromEntries(['Member', 'FamilyMember', 'Household', 'Application', 'PrivacyRequest', 'Notice', 'TeamMessage'].map((n) => [n, store(models[n])]));
  const counters = {};
  const getNextSequence = async (name) => { counters[name] = (counters[name] || 1000) + 1; return counters[name]; };
  let phone = 9876500000;
  const familyAccounts = new Map();

  const makeAccount = async (name, role, familyId, group, note, designation = '') => {
    const MemberID = await getNextSequence('memberId');
    const Email = `${name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@demo.test`;
    const member = await S.Member.create({ MemberID, Name: name, Email, EmailKey: emailKey(Email), FamilyID: familyId, Role: role, IsDemo: true, DemoNote: `${group} · ${note}`, Designation: designation });
    familyAccounts.set(familyId, member);
    return member;
  };
  const addPerson = async (familyId, { name, relation, dob, gender = 'Male', occupation = 'Not working', email, verified = true, account = null, mobile = true, shared = false, set = {} }) => {
    assert.ok(RELATIONS.includes(relation), `${name}: "${relation}" is not a relation the form accepts`);
    const adult = (Date.now() - new Date(`${dob}T00:00:00Z`).getTime()) / (365.25 * DAY) >= 18;
    const Mobile = adult && mobile ? String(++phone) : '';
    const Email = adult ? (email || `${name.toLowerCase().replace(/[^a-z]+/g, '.')}${phone}@example.com`) : '';
    const FamilyMemberID = await getNextSequence('familyMemberId');
    return S.FamilyMember.create({ FamilyMemberID, FamilyID: familyId, AccountID: relation === 'Self' ? (account?.MemberID || null) : null, Name: name, Relation: relation, DOB: dob,
      Gender: gender, Occupation: occupation, Mobile, MobileShared: shared, Email, EmailKey: Email ? emailKey(Email) : '', EmailVerifiedAt: adult && verified ? daysAgo(1) : null,
      UID: `DEMO-UID-${FamilyMemberID}`, GuardianConsent: adult ? null : { ByMemberID: account?.MemberID || 0, ByName: account?.Name || '', At: daysAgo(30), Version: 'x' }, ...set });
  };
  const createFamily = async (account, status = 'Accepted', { count } = {}) => S.Household.create({ FamilyID: account.FamilyID, RegisteredBy: account.MemberID, Status: status, MemberCount: count ?? 0 });
  const setPaid = async (app, amount) => { app.PaidAmount = amount; if (amount >= app.ApprovedAmount) app.Status = 'Paid'; await app.save?.call(app); };
  const addApplication = async ({ account, student, category = 'Scholarship', level = 'std9to12', expenses, parent, status = 'Submitted', step = 1, approved = 0, days = 4, remarks = '', history = [], requested }) => {
    const school = level === 'std1to8' || level === 'std9to12';
    const input = { ...cleanInput({ eduLevel: level, lastResultPct: 75, totalExpenses: expenses, eligibleExpenses: school ? expenses : 0, parentContrib: parent,
      fatherMonthlyIncome: 25000, motherMonthlyIncome: 10000, resultStatus: 'known', termAhead: true, bpmYears: 3, ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true,
      tuitionFees: Math.min(expenses, expenses * 0.7), reason: 'x', currentStd: 8, stream: 'commerce', streamDetail: 'Commerce', courseYears: 2, dependents: 3, siblingsInCollege: 1 }), appType: category === 'Loan' ? 'Loan' : 'Scholarship' };
    const probe = checkPolicy({ ...input, requestedAmount: 0 });
    const needed = (probe.netExpenses || 0) + (probe.hostelAmount || 0);
    const amount = category === 'Loan' ? Math.min(requested ?? needed, needed) : needed;
    assert.ok(amount > 0, `${level} ${category} with costs ${expenses} and family share ${parent} asks for nothing`);
    const appId = await getNextSequence('appId');
    const app = await S.Application.create({ AppID: appId, AppUID: `APP-26-${appId}`, MemberID: account.MemberID, FamilyID: account.FamilyID, StudentID: student.FamilyMemberID, ApplicantName: student.Name,
      Category: category === 'Loan' ? 'Education Loan' : 'Scholarship', AmountRequested: amount, ApprovedAmount: approved, Status: status, CurrentStep: step, Remarks: remarks, History: [...history] });
    app.save = async () => { const err = app.validateSync(); if (err) throw new Error(`Application: ${err.message}`); return app; };
    return app;
  };

  const staff = {};
  const ready = (async () => {
    for (const [key, name, role] of [['vera', 'Vera Verifier', 'Verifier'], ['vikram', 'Vikram Verifier', 'Verifier'], ['carl', 'Carl Committee', 'Committee'],
      ['chitra', 'Chitra Committee', 'Committee'], ['tara', 'Tara Trustee', 'Trustee'], ['ada', 'Ada Admin', 'Admin']]) {
      staff[key] = await makeAccount(name, role, `DEMO-STAFF-${key.toUpperCase()}`, 'Staff', 'x');
    }
  })();
  return { S, ready, staff, ctx: { ...S, getNextSequence, makeAccount, addPerson, createFamily, addApplication, setPaid, daysAgo, home: {}, emailKey, nextPhone: () => String(++phone), many } };
}

test('the larger test set builds, every record passes the real models, and nothing repeats', async () => {
  const h = harness(30);
  await h.ready;
  const result = await addMore({ ...h.ctx, staff: h.staff });
  const members = h.S.Member.rows;
  const visible = members.filter((m) => !/^DEMO-B/.test(m.FamilyID));
  const emails = members.map((m) => m.Email);
  assert.equal(new Set(emails).size, emails.length, 'two accounts share an email');
  assert.equal(new Set(members.map((m) => m.Name)).size, members.length, 'two accounts share a name');
  // the seed's first accounts (about 30) are listed too, and the box shows at most 100
  assert.ok(visible.length > 40 && visible.length <= 65, `the new accounts must leave room in the box of 100 (found ${visible.length})`);
  assert.equal(members.length - visible.length, 30, 'thirty extra families only fill the lists');
  assert.ok(result.applications > 100);

  // each family has at most one Self, and nobody is listed twice with the same name and birthday
  const people = h.S.FamilyMember.rows;
  const selves = people.filter((p) => p.Relation === 'Self').map((p) => p.FamilyID);
  assert.equal(new Set(selves).size, selves.length, 'a family has two Self');
  const MISTRY = /Mistry|Vaidya|Joshi|Parekh|Vimal Twice|Pooja Starter/; // the same-person cases repeat people on purpose
  const seen = new Set();
  for (const p of people.filter((x) => !MISTRY.test(x.Name))) {
    const key = `${p.Name}|${p.DOB}`;
    assert.ok(!seen.has(key), `${key} is listed in two families by accident`);
    seen.add(key);
  }

  // every application is for a student of its own family; amounts are never above what was asked
  for (const a of h.S.Application.rows) {
    const student = people.find((p) => p.FamilyMemberID === a.StudentID);
    assert.equal(student?.FamilyID, a.FamilyID, `application ${a.AppID} is for someone outside its family`);
    assert.ok(a.ApprovedAmount <= a.AmountRequested, `application ${a.AppID} is approved for more than asked`);
  }

  // the kinds of notice and data request used exist, and the Test accounts box has things to show for each group
  const groups = new Set(visible.map((m) => m.DemoNote.split(' · ')[0]));
  for (const g of ['Staff', 'Registration', 'Joining', 'Same person', 'Scholarships', 'Loans']) assert.ok(groups.has(g), `no ${g} accounts`);
  assert.ok(h.S.PrivacyRequest.rows.length >= 4);
  assert.ok(h.S.TeamMessage.rows.length >= 5);
  assert.ok(h.S.Notice.rows.some((n) => !n.ReadAt));

  // a family decided "same person" holds one of the two and blocks its application's approval
  assert.equal(people.filter((p) => p.HeldAsDuplicate).length, 1);
});

test('no extra families are made when asked for none', async () => {
  const h = harness(0);
  await h.ready;
  await addMore({ ...h.ctx, staff: h.staff });
  assert.equal(h.S.Member.rows.filter((m) => /^DEMO-B/.test(m.FamilyID)).length, 0);
});
