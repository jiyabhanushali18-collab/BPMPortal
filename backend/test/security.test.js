// Basic safety tests. They run without a database: the models are replaced with small in-memory fakes.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-1234567890';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
// Tests must not depend on a developer's own settings: the test sign-in starts switched off
process.env.DEV_LOGIN = 'false';
process.env.EMAIL_CODES = 'on'; // the codes are tested as they work when turned on; the hold is tested on its own
process.env.SMTP_HOST = 'smtp.test.invalid'; // an email server is set, as on a live setup; sending itself is replaced in each test
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bpm-uploads-'));

const { test, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { checkPolicy, isInPerson } = require('../routes/eligibility');
const { isoDay } = require('../csv'); // the date in India
const mongoose = require('mongoose');
const { MoveRequest, Member, RevokedSession, FamilyMember, Household, NumberRefusal, EmailCode, EmailOwner, Payment, LoanDisbursement, LoanFundTransfer, StaffNote, NoteRead, TeamMessage, Application, ApplicationDraft, MemberDraft, ApplicationDocument, WorkflowStep, Setting, AuditLog, Notice, NOTICE_VERSION } = require('../models');
const mailer = require('../mailer');
const numbers = require('../numbers');
const emailcodes = require('../emailcodes');
const app = require('../server');
const { resetLimits } = require('../middleware/limits');
const { emailKey, keyOf, genderForRelation } = require('../people');
const { ALL_ROLES, STAFF_ROLES, COMMITTEE_ROLES, TRUSTEE_ROLES, isCommittee, isTrustee, canReviewStage } = require('../roles');
const { notifyStaff } = require('../notices');

const MEMBERS = [
  { MemberID: 1, Name: 'Asha A', FamilyID: 'FAM-A', Role: 'Member' },
  { MemberID: 2, Name: 'Bharat B', FamilyID: 'FAM-B', Role: 'Member' },
  { MemberID: 3, Name: 'Vera Verifier', FamilyID: 'FAM-S', Role: 'Verifier' },
  { MemberID: 4, Name: 'Carl Committee', FamilyID: 'FAM-C', Role: 'Committee' },
  { MemberID: 5, Name: 'Tara Trustee', FamilyID: 'FAM-T', Role: 'Trustee' },
  { MemberID: 6, Name: 'Ada Admin', FamilyID: 'FAM-AD', Role: 'Admin' },
  { MemberID: 7, Name: 'Arun A', FamilyID: 'FAM-A', Role: 'Member' },
].map((m) => ({ ...m, Email: `${m.Name.split(' ')[0].toLowerCase()}@example.com`, IsDemo: false, DemoNote: 'A test account.', save: async () => {} }));
const testAccounts = () => MEMBERS.forEach((m) => { m.IsDemo = [1, 3, 6].includes(m.MemberID); });
// Each test starts with the accounts in their own families (joining and leaving move them)
const HOME_FAMILY = Object.fromEntries(MEMBERS.map((m) => [m.MemberID, m.FamilyID]));
const NEW_ROLES = [...COMMITTEE_ROLES.slice(1), ...TRUSTEE_ROLES.slice(1)];
let refusalStore, codeStore, ownerStore, revokedStore, moveStore;

let noticeStore, draftStore, memberDraftStore, paymentStore, loanStore, transferStore, noteStore, readStore, teamStore, sentMail, households, server, base, familyStore, createdApps, docStore, allApps, settingsStore, auditStore;
const tokenFor = (id, secret = process.env.JWT_SECRET) => jwt.sign({ memberID: id }, secret);
const asUser = (id) => ({ Authorization: `Bearer ${tokenFor(id)}`, 'Content-Type': 'application/json', ...shownBy(id) });
// Like the app, a Registration helper's requests say which family the screen shows: the one open, else her own (spec §4.7)
function shownBy(id) {
  const m = typeof MEMBERS !== 'undefined' && MEMBERS.find((x) => x.MemberID === id && x.Role === 'Registration helper');
  return m ? { 'X-Family-Shown': m.ActingFamilyID || m.FamilyID } : {};
}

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

// Enough of a database query for the fakes below: select and lean change nothing, sort orders by the fields given (a
// missing value first, as the database does), skip and limit cut the rows, and awaiting it gives the rows.
function fakeQuery(rows) {
  let out = [...rows];
  const value = (v) => (v instanceof Date ? v.getTime() : v);
  const q = {
    select: () => q,
    lean: () => q,
    sort: (spec) => {
      if (spec && typeof spec === 'object') {
        const keys = Object.entries(spec);
        out.sort((a, b) => {
          for (const [k, dir] of keys) {
            const x = value(a[k]);
            const y = value(b[k]);
            if (x === y || (x == null && y == null)) continue;
            if (x == null) return -dir;
            if (y == null) return dir;
            return (x < y ? -1 : 1) * dir;
          }
          return 0;
        });
      }
      return q;
    },
    skip: (n) => { out = out.slice(n); return q; },
    limit: (n) => { out = out.slice(0, n); return q; },
    then: (ok, fail) => Promise.resolve(out).then(ok, fail),
  };
  return q;
}
// Like the database: a field (dotted paths too) against a value, a pattern, or $ne / $in / $lt / $exists, and $or
const fieldOf = (row, key) => key.split('.').reduce((v, k) => (v == null ? undefined : v[k]), row);
function fakeMatch(row, q = {}) {
  return Object.entries(q).every(([key, want]) => {
    if (key === '$or') return want.some((sub) => fakeMatch(row, sub));
    const have = fieldOf(row, key);
    if (want instanceof RegExp) return want.test(have == null ? '' : String(have));
    if (want && typeof want === 'object' && !(want instanceof Date)) {
      if ('$exists' in want) return (have !== undefined) === want.$exists;
      if ('$ne' in want) return have !== want.$ne;
      if ('$in' in want) return want.$in.some((w) => (w instanceof RegExp ? w.test(have || '') : w === have));
      if ('$nin' in want) return !want.$nin.includes(have);
      if ('$lt' in want) return have != null && have < want.$lt;
      if ('$gt' in want) return have != null && have > want.$gt;
    }
    return want === null ? have == null : have === want;
  });
}

beforeEach(() => {
  mock.restoreAll();
  resetLimits();
  MEMBERS.length = 7; // accounts a test added are gone
  MEMBERS.forEach((m) => { m.FamilyID = HOME_FAMILY[m.MemberID]; delete m.JoinedByEmailAt; delete m.LastActiveAt; delete m.Status; m.IsDemo = false; });
  // Ended Busy or Away statuses are removed, like the database (routes/officer.js dropEndedStatuses)
  mock.method(Member, 'updateMany', async (q) => {
    const until = q?.['Status.Until']?.$lte;
    if (until) MEMBERS.forEach((m) => { if (m.Status && new Date(m.Status.Until) <= until) m.Status = null; });
    return {};
  });
  // Sign-ins ended with "Sign out", like the database: one record per sign-in
  revokedStore = new Set();
  mock.method(RevokedSession, 'exists', async (q) => (revokedStore.has(q.Sid) ? { _id: q.Sid } : null));
  mock.method(RevokedSession, 'updateOne', async (q) => { revokedStore.add(q.Sid); return {}; });
  refusalStore = [];
  mock.method(NumberRefusal, 'create', async (doc) => { refusalStore.push(doc); return doc; });
  mock.method(NumberRefusal, 'find', async () => refusalStore); // the code filters what it asked for
  mock.method(NumberRefusal, 'deleteMany', async (q) => { refusalStore = refusalStore.filter((r) => r.FamilyID !== q.FamilyID); return {}; });
  // One-time codes for emails, one waiting code per family and email, like the database
  codeStore = [];
  const codeOf = (q) => codeStore.find((c) => c.FamilyID === q.FamilyID && c.Email === q.Email) || null;
  mock.method(EmailCode, 'findOne', async (q) => codeOf(q));
  mock.method(EmailCode, 'find', async (q) => codeStore.filter((c) => c.FamilyID === q.FamilyID));
  mock.method(EmailCode, 'updateOne', async (q, update) => {
    let row = codeOf(q);
    if (!row) { row = { FamilyID: q.FamilyID, Email: q.Email }; codeStore.push(row); }
    Object.assign(row, update.$set);
    return {};
  });
  mock.method(EmailCode, 'findOneAndUpdate', async (q, update) => {
    const row = codeOf(q);
    if (!row || !(row.Tries < q.Tries.$lt)) return null;
    row.Tries += update.$inc.Tries;
    return { ...row };
  });
  mock.method(FamilyMember, 'deleteMany', async (q) => { familyStore = familyStore.filter((m) => m.FamilyID !== q.FamilyID); return {}; });
  mock.method(EmailCode, 'deleteMany', async (q) => { codeStore = codeStore.filter((c) => c.FamilyID !== q.FamilyID); return {}; });
  mock.method(FamilyMember, 'updateMany', async (q, update) => {
    familyStore.filter((m) => m.FamilyID === q.FamilyID && (q.EmailKey === undefined || keyOf(m) === q.EmailKey)
      && (!q.FamilyMemberID || q.FamilyMemberID.$in.includes(m.FamilyMemberID))).forEach((m) => Object.assign(m, update.$set));
    return {};
  });
  // Which family an email belongs to: one per mailbox, like the database
  ownerStore = [];
  mock.method(EmailOwner, 'findOne', async (q) => ownerStore.find((o) => o.EmailKey === q.EmailKey) || null);
  mock.method(EmailOwner, 'create', async (doc) => {
    if (ownerStore.some((o) => o.EmailKey === doc.EmailKey)) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
    ownerStore.push({ ...doc });
    return doc;
  });
  mock.method(EmailOwner, 'findOneAndUpdate', async (q, update) => {
    const row = ownerStore.find((o) => o.EmailKey === q.EmailKey && o.FamilyID === q.FamilyID);
    if (row) Object.assign(row, update.$set);
    return row || null;
  });
  mock.method(EmailOwner, 'deleteMany', async (q) => { ownerStore = ownerStore.filter((o) => o.FamilyID !== q.FamilyID); return {}; });
  mock.method(EmailOwner, 'updateOne', async (q, update, opts) => {
    let row = ownerStore.find((o) => o.EmailKey === q.EmailKey);
    if (!row && opts?.upsert) { row = { EmailKey: q.EmailKey }; ownerStore.push(row); }
    if (row) Object.assign(row, update.$set);
    return {};
  });
  // One person, set by id within a family, like the database
  mock.method(FamilyMember, 'updateOne', async (q, update) => {
    const row = familyStore.find((m) => m.FamilyMemberID === q.FamilyMemberID && (q.FamilyID === undefined || m.FamilyID === q.FamilyID));
    if (row) Object.assign(row, update.$set);
    return { modifiedCount: row ? 1 : 0 };
  });
  // Moves between families (spec §4.8)
  moveStore = [];
  mock.method(MoveRequest, 'create', async (doc) => { const row = { Status: 'Waiting', At: new Date(), ...doc }; moveStore.push(row); return row; });
  mock.method(MoveRequest, 'findOne', async (q) => moveStore.find((m) => fakeMatch(m, q)) || null);
  mock.method(MoveRequest, 'find', (q) => fakeQuery(moveStore.filter((m) => fakeMatch(m, q || {}))));
  mock.method(MoveRequest, 'updateOne', async (q, update) => { const row = moveStore.find((m) => fakeMatch(m, q)); if (row) Object.assign(row, update.$set); return {}; });
  familyStore = [
    { FamilyMemberID: 10, FamilyID: 'FAM-A', Name: 'Child A', Relation: 'Son', DOB: '2015-01-01', EducationLevel: '5th Std', Occupation: 'Student', GuardianConsent: { ByMemberID: 1, ByName: 'Asha A', At: new Date('2026-10-01'), Version: '2026-11-22' } },
    { FamilyMemberID: 20, FamilyID: 'FAM-B', Name: 'Child B', Relation: 'Son', DOB: '2015-01-01', GuardianConsent: { ByMemberID: 2, ByName: 'Bharat B', At: new Date('2026-10-01'), Version: '2026-11-22' } },
  ];
  createdApps = [];
  // Households that have finished registering; the others cannot apply
  households = {
    'FAM-A': { FamilyID: 'FAM-A', Status: 'Accepted' },
    'FAM-B': { FamilyID: 'FAM-B', Status: 'Accepted' },
  };
  mock.method(Household, 'findOne', async (q) => households[q.FamilyID] || null);
  const waitingHouseholds = (q) => Object.values(households).filter((h) => fakeMatch(h, q || {}));
  mock.method(Household, 'find', (q) => fakeQuery(waitingHouseholds(q)));
  mock.method(Household, 'countDocuments', async (q) => waitingHouseholds(q).length);
  mock.method(Household, 'updateOne', async (q, update) => {
    const row = { Status: 'Draft', ...(households[q.FamilyID] || {}), FamilyID: q.FamilyID };
    for (const [key, value] of Object.entries(update.$set || {})) {
      const [outer, inner] = key.split('.');
      if (inner) row[outer] = { ...row[outer], [inner]: value }; else row[key] = value;
    }
    // $push of one value, or { $each, $slice } like the database
    for (const [key, value] of Object.entries(update.$push || {})) {
      const added = value && Array.isArray(value.$each) ? value.$each : [value];
      const list = [...(row[key] || []), ...added];
      row[key] = value && value.$slice ? list.slice(value.$slice) : list;
    }
    households[q.FamilyID] = row;
    return {};
  });
  teamStore = [];
  mock.method(TeamMessage, 'create', async (doc) => { const row = { At: new Date(), ...doc }; teamStore.push(row); return row; });
  mock.method(TeamMessage, 'find', (q = {}) => {
    const rows = teamStore.filter((m) => (q.MessageID?.$gt === undefined || m.MessageID > q.MessageID.$gt)
      && (q.MessageID?.$lt === undefined || m.MessageID < q.MessageID.$lt)
      && (q.HiddenAt?.$gt === undefined || (m.HiddenAt && m.HiddenAt > q.HiddenAt.$gt)));
    return {
      sort: (spec) => ({ limit: async (n) => [...rows].sort((a, b) => (spec.MessageID === 1 ? a.MessageID - b.MessageID : b.MessageID - a.MessageID)).slice(0, n) }),
      then: (ok, fail) => Promise.resolve(rows).then(ok, fail),
    };
  });
  mock.method(TeamMessage, 'findOne', async (q) => teamStore.find((m) => m.MessageID === q.MessageID) || null);
  mock.method(TeamMessage, 'updateOne', async (q, update) => {
    const row = teamStore.find((m) => m.MessageID === q.MessageID);
    if (update.$addToSet) row.ReportedBy = [...new Set([...(row.ReportedBy || []), update.$addToSet.ReportedBy])];
    if (update.$set) Object.assign(row, update.$set);
    return {};
  });
  // Mention emails are recorded instead of sent, and the "last emailed" time is kept on the test members
  sentMail = [];
  MEMBERS.forEach((m) => { delete m.ChatEmailedAt; });
  mock.method(mailer, 'sendMail', async (mail) => { sentMail.push(mail); return {}; });
  // Like the database: the update applies only when the conditions on ChatEmailedAt hold, and says whether it did
  mock.method(Member, 'updateOne', async (q, update) => {
    const row = MEMBERS.find((m) => m.MemberID === q.MemberID && (q.FamilyID === undefined || m.FamilyID === q.FamilyID));
    if (!row) return { modifiedCount: 0 };
    const free = !q.$or || !row.ChatEmailedAt || row.ChatEmailedAt < q.$or[1].ChatEmailedAt.$lt;
    const same = q.ChatEmailedAt === undefined || row.ChatEmailedAt === q.ChatEmailedAt;
    if (!free || !same) return { modifiedCount: 0 };
    if (update.$set) Object.assign(row, update.$set);
    for (const key of Object.keys(update.$unset || {})) delete row[key];
    return { modifiedCount: 1 };
  });
  mock.method(TeamMessage, 'countDocuments', async (q) => teamStore.filter((m) => m.At > q.At.$gt && m.ByMemberID !== q.ByMemberID.$ne
    && (q.HiddenAt === undefined || !m.HiddenAt) && (q.Mentions === undefined || m.Mentions.includes(q.Mentions))).length);
  noteStore = [];
  readStore = [];
  mock.method(StaffNote, 'create', async (doc) => { const row = { At: new Date(), ...doc }; noteStore.push(row); return row; });
  mock.method(StaffNote, 'find', (q) => {
    const rows = () => noteStore.filter((n) => (q.AppID?.$in ? q.AppID.$in.includes(n.AppID) : n.AppID === q.AppID));
    return { sort: async () => rows().sort((a, b) => a.NoteID - b.NoteID), then: (ok, fail) => Promise.resolve(rows()).then(ok, fail) };
  });
  mock.method(StaffNote, 'updateMany', async (q, update) => {
    noteStore.filter((n) => n.AppID === q.AppID && n.AskRole === q.AskRole && !n.AnsweredAt).forEach((n) => Object.assign(n, update.$set));
    return {};
  });
  mock.method(NoteRead, 'findOne', async (q) => readStore.find((r) => r.MemberID === q.MemberID && r.AppID === q.AppID) || null);
  mock.method(NoteRead, 'find', async (q) => readStore.filter((r) => r.MemberID === q.MemberID && q.AppID.$in.includes(r.AppID)));
  mock.method(NoteRead, 'updateOne', async (q, update) => {
    const row = readStore.find((r) => r.MemberID === q.MemberID && r.AppID === q.AppID);
    if (row) Object.assign(row, update.$set); else readStore.push({ MemberID: q.MemberID, AppID: q.AppID, ...update.$set });
    return {};
  });
  paymentStore = [];
  mock.method(Payment, 'create', async (doc) => { paymentStore.push(doc); return doc; });
  mock.method(Payment, 'deleteOne', async (q) => { paymentStore = paymentStore.filter((p) => p.PaymentID !== q.PaymentID); return {}; });
  mock.method(Payment, 'find', (q) => {
    const rows = () => paymentStore.filter((p) => (q.AppID === undefined || p.AppID === q.AppID) && (q.FamilyID === undefined || p.FamilyID === q.FamilyID));
    return fakeQuery(rows());
  });
  loanStore = [];
  transferStore = [];
  mock.method(LoanFundTransfer, 'find', (q) => fakeQuery(transferStore.filter((row) => q.AppID?.$in ? q.AppID.$in.includes(row.AppID) : row.AppID === q.AppID)));
  mock.method(LoanFundTransfer, 'create', async (doc) => {
    if (transferStore.some((row) => row.ReferenceKey === doc.ReferenceKey)) throw Object.assign(new Error('duplicate'), { code: 11000 });
    const row = { ...doc, _id: `transfer-${transferStore.length + 1}` }; transferStore.push(row); return row;
  });
  mock.method(LoanFundTransfer, 'deleteOne', async (q) => { transferStore = transferStore.filter((row) => row._id !== q._id); return {}; });
  mock.method(LoanDisbursement, 'findOne', async (q) => loanStore.find((r) => r.AppID === q.AppID && (q.FamilyID === undefined || r.FamilyID === q.FamilyID)) || null);
  mock.method(LoanDisbursement, 'find', (q) => fakeQuery(loanStore.filter((r) => q.AppID?.$in ? q.AppID.$in.includes(r.AppID) : r.AppID === q.AppID)));
  mock.method(LoanDisbursement, 'findOneAndUpdate', async (q, update, options = {}) => {
    let row = loanStore.find((r) => r.AppID === q.AppID && (q.FamilyID === undefined || r.FamilyID === q.FamilyID));
    if (row && q.TransferredAmount !== undefined && (Number(row.TransferredAmount) || 0) !== q.TransferredAmount) return null;
    if (row && q.$or && row.TransferStatus && !q.$or.some((clause) => clause.TransferStatus?.$in?.includes(row.TransferStatus) || clause.TransferStatus?.$exists === (row.TransferStatus === undefined))) return null;
    if (!row && options.upsert) { row = { AppID: q.AppID, FamilyID: q.FamilyID, History: [], ReminderHistory: [], save: async () => row }; loanStore.push(row); }
    if (!row) return null;
    Object.assign(row, update.$set || {});
    for (const [key, amount] of Object.entries(update.$inc || {})) row[key] = (Number(row[key]) || 0) + amount;
    if (update.$push?.History) row.History.push(update.$push.History);
    if (update.$push?.ReminderHistory) row.ReminderHistory.push(update.$push.ReminderHistory);
    row.save = async () => row;
    return row;
  });
  mock.method(LoanDisbursement, 'updateOne', async (q, update) => {
    const row = loanStore.find((r) => r.AppID === q.AppID);
    if (row && update.$set) Object.assign(row, update.$set);
    return { modifiedCount: row ? 1 : 0 };
  });
  // A family's application, waiting at some stage. The answers include income, which staff must never see.
  const mkApp = (over = {}) => {
    const requested = over.AmountRequested ?? 1000;
    return {
      MemberID: 2, FamilyID: 'FAM-B', StudentID: 20, ApplicantName: 'Child B', Category: 'Scholarship',
      CurrentStep: 1, Status: 'Submitted', AmountRequested: 1000, ApprovedAmount: 0, History: [],
      SubmittedDate: new Date(Date.now() - 3 * 86400000),
      Details: { answers: { totalExpenses: 2000, fatherMonthlyIncome: 123456 }, result: { documents: ['Income Certificate'], eligible: true, eligibleAmount: requested, isSpecialCase: false } },
      save: async () => {},
      ...over,
    };
  };
  const bApp = mkApp({ AppID: 5 });
  const sApp = mkApp({ AppID: 6, FamilyID: 'FAM-S', MemberID: 3 });
  const stage2 = mkApp({ AppID: 12, CurrentStep: 2, Status: 'In Review', AmountRequested: 40000, ApprovedAmount: 0 });
  const stage3 = mkApp({ AppID: 13, CurrentStep: 3, Status: 'In Review', AmountRequested: 40000, ApprovedAmount: 40000 });
  const stage4 = mkApp({ AppID: 14, CurrentStep: 4, Status: 'Approved', AmountRequested: 40000, ApprovedAmount: 40000 });

  const personFor = (q) => MEMBERS.find((m) => m.MemberID === q.MemberID && (q.IsDemo === undefined || m.IsDemo === q.IsDemo)) || null;
  mock.method(Member, 'findOne', (q) => ({
    select: async () => personFor(q),
    then: (ok, fail) => Promise.resolve(personFor(q)).then(ok, fail),
  }));
  const membersFor = (q) => {
    if (q && q.Role?.$in) return MEMBERS.filter((m) => q.Role.$in.includes(m.Role) && (!q.MemberID?.$in || q.MemberID.$in.includes(m.MemberID)));
    return q && q.IsDemo ? MEMBERS.filter((m) => m.IsDemo) : q && q.FamilyID ? MEMBERS.filter((m) => (q.FamilyID.$in ? q.FamilyID.$in.includes(m.FamilyID) : m.FamilyID === q.FamilyID)) : MEMBERS;
  };
  mock.method(Member, 'find', (q) => ({ sort: () => ({ limit: async () => membersFor(q), skip: (n) => ({ limit: async (m) => membersFor(q).slice(n, n + m) }) }), then: (ok, fail) => Promise.resolve(membersFor(q)).then(ok, fail) }));
  settingsStore = { applicationsOpen: true }; // closed by default (R18a); the application tests need them open
  auditStore = [];
  mock.method(Setting, 'findOne', async (q) => (q.Key in settingsStore ? { Key: q.Key, Value: settingsStore[q.Key] } : null));
  mock.method(Setting, 'updateOne', async (q, doc) => { settingsStore[q.Key] = doc.Value; return {}; });
  mock.method(AuditLog, 'create', async (doc) => { auditStore.push(doc); return doc; });
  // A family's history: its own entries, newest first
  mock.method(AuditLog, 'find', (q) => ({ sort: () => ({ limit: async (n) => auditStore.filter((e) => !q?.FamilyID || e.FamilyID === q.FamilyID).reverse().slice(0, n) }) }));
  const familyIdMatches = (want, id) => want === undefined || (typeof want === 'object' ? (want.$in ? want.$in.includes(id) : id !== want.$ne) : id === want);
  const householdOf = (q) => familyStore.filter((m) => familyIdMatches(q.FamilyID, m.FamilyID) && (!q.Mobile || q.Mobile.$in.includes(m.Mobile))
    && (!q.$or || q.$or.some((c) => Object.entries(c).every(([k, re]) => !(re instanceof RegExp) || re.test(m[k] || '')))));
  mock.method(FamilyMember, 'find', (q) => fakeQuery(householdOf(q)));
  // Looking up a student by id finds them in the store; a name lookup (duplicate check) finds nothing
  mock.method(FamilyMember, 'findOne', async (q) => {
    if (q.Name) return null;
    const id = q.FamilyMemberID;
    return familyStore.find((m) => m.FamilyID === q.FamilyID
      && (id === undefined || (typeof id === 'object' ? m.FamilyMemberID !== id.$ne : m.FamilyMemberID === id))
      && (!(q.Relation instanceof RegExp) || q.Relation.test(m.Relation || ''))) || null;
  });
  mock.method(FamilyMember, 'create', async (doc) => { familyStore.push(doc); return doc; });
  mock.method(FamilyMember, 'findOneAndUpdate', async (q, update) => {
    // `AccountID: null` in the query: only a person not linked to an account yet, as in the database
    const m = familyStore.find((x) => x.FamilyMemberID === q.FamilyMemberID && x.FamilyID === q.FamilyID && (q.AccountID !== null || !x.AccountID));
    if (!m) return null;
    Object.assign(m, update.$set || {});
    for (const [key, value] of Object.entries(update.$addToSet || {})) m[key] = [...new Set([...(m[key] || []), value])];
    for (const [key, value] of Object.entries(update.$push || {})) m[key] = [...(m[key] || []), value];
    // $pull: a value, or rows whose fields all match
    for (const [key, cond] of Object.entries(update.$pull || {})) {
      m[key] = (m[key] || []).filter((x) => (cond && typeof cond === 'object' ? !Object.entries(cond).every(([k, v]) => x[k] === v) : x !== cond));
    }
    for (const [key, by] of Object.entries(update.$inc || {})) {
      const [outer, inner] = key.split('.');
      m[outer] = { ...(m[outer] || {}), [inner]: ((m[outer] || {})[inner] || 0) + by };
    }
    return m;
  });
  mock.method(Household, 'deleteOne', async (q) => {
    if (households[q.FamilyID] && !q.Status.$nin.includes(households[q.FamilyID].Status)) delete households[q.FamilyID];
    return {};
  });
  mock.method(FamilyMember, 'deleteOne', async (q) => {
    const before = familyStore.length;
    familyStore = familyStore.filter((m) => !(m.FamilyMemberID === q.FamilyMemberID && m.FamilyID === q.FamilyID));
    return { deletedCount: before - familyStore.length };
  });
  const checklist = ['Aadhaar Card (Student)', 'Income Certificate'];
  // 4 has been sent back by the office (so the family may fix it); 7 is submitted and locked
  const aApp = { AppID: 4, FamilyID: 'FAM-A', MemberID: 1, StudentID: 10, Status: 'Returned for corrections', Details: { result: { documents: checklist } }, save: async () => {} };
  const lockedApp = { AppID: 7, FamilyID: 'FAM-A', MemberID: 1, Status: 'Submitted', Details: { result: { documents: checklist } }, save: async () => {} };
  allApps = [aApp, bApp, sApp, lockedApp, stage2, stage3, stage4];
  // Each waiting application starts out held by the test person of its stage's role (spec R68); tests about taking clear this
  const holder = (app, person) => Object.assign(app, { HeldBy: person.MemberID, HeldByName: person.Name, HeldSince: new Date(), HeldActiveAt: new Date(), ReleaseWarnedAt: null });
  holder(bApp, MEMBERS[2]);
  holder(stage2, MEMBERS[3]);
  holder(stage3, MEMBERS[4]);
  holder(stage4, MEMBERS[4]);
  mock.method(Application, 'findOne', async (q) => allApps.find((a) => Object.entries(q).every(([key, value]) => a[key] === value)) || null);
  mock.method(Application, 'deleteOne', async () => ({}));
  mock.method(ApplicationDocument, 'deleteMany', async () => ({}));
  mock.method(WorkflowStep, 'deleteMany', async () => ({}));
  mock.method(WorkflowStep, 'updateMany', async () => ({}));
  // Notices for applicants, like the database: the person's own, newest first
  noticeStore = [];
  const noticesFor = (q) => noticeStore.filter((n) => (q._id === undefined || n._id === q._id) && (q.MemberID === undefined || n.MemberID === q.MemberID)
    && (q.FamilyID === undefined || n.FamilyID === q.FamilyID) && (q.AppID === undefined || n.AppID === q.AppID)
    && (q.ReadAt !== null || n.ReadAt === null));
  mock.method(Notice, 'create', async (doc) => { const row = { _id: String(noticeStore.length + 1).padStart(24, '0'), At: new Date(Date.now() + noticeStore.length), ReadAt: null, ...doc }; noticeStore.push(row); return row; });
  mock.method(Notice, 'insertMany', async (docs) => Promise.all(docs.map((d) => Notice.create(d))));
  mock.method(Notice, 'find', (q) => {
    const rows = () => noticesFor(q).sort((a, b) => b.At - a.At);
    return { sort: () => ({ limit: async (n) => rows().slice(0, n), then: (ok, fail) => Promise.resolve(rows()).then(ok, fail) }) };
  });
  mock.method(Notice, 'countDocuments', async (q) => noticesFor(q).length);
  mock.method(Notice, 'updateMany', async (q, update) => { noticesFor(q).forEach((n) => Object.assign(n, update.$set)); return {}; });
  mock.method(Notice, 'deleteMany', async (q) => { noticeStore = noticeStore.filter((n) => n.FamilyID !== q.FamilyID); return {}; });
  // Half-filled apply forms, one per family
  draftStore = {};
  mock.method(ApplicationDraft, 'findOne', async (q) => draftStore[q.FamilyID] || null);
  mock.method(ApplicationDraft, 'updateOne', async (q, update) => { draftStore[q.FamilyID] = { FamilyID: q.FamilyID, ...update.$set }; return {}; });
  mock.method(ApplicationDraft, 'deleteOne', async (q) => { delete draftStore[q.FamilyID]; return {}; });
  memberDraftStore = {};
  mock.method(MemberDraft, 'findOne', async (q) => memberDraftStore[`${q.FamilyID}:${q.PersonID}`] || null);
  mock.method(MemberDraft, 'find', async (q) => Object.values(memberDraftStore).filter((d) => d.FamilyID === q.FamilyID));
  mock.method(MemberDraft, 'updateOne', async (q, update) => { memberDraftStore[`${q.FamilyID}:${q.PersonID}`] = { FamilyID: q.FamilyID, PersonID: q.PersonID, ...update.$set }; return {}; });
  mock.method(MemberDraft, 'deleteOne', async (q) => { delete memberDraftStore[`${q.FamilyID}:${q.PersonID}`]; return {}; });
  mock.method(MemberDraft, 'deleteMany', async (q) => { for (const k of Object.keys(memberDraftStore)) if (memberDraftStore[k].FamilyID === q.FamilyID && !(q.PersonID && '$ne' in q.PersonID && memberDraftStore[k].PersonID === q.PersonID.$ne)) delete memberDraftStore[k]; return {}; });
  docStore = [];
  const query = (rows) => ({ sort: () => query(rows), select: () => query(rows), then: (ok, fail) => Promise.resolve(rows).then(ok, fail) });
  mock.method(ApplicationDocument, 'find', (q) => query(docStore.filter((d) => (q.AppID?.$in ? q.AppID.$in.includes(d.AppID) : d.AppID === q.AppID))));
  mock.method(ApplicationDocument, 'findOne', async (q) => docStore.find((d) => d.DocID === q.DocID && d.AppID === q.AppID) || null);
  mock.method(ApplicationDocument, 'create', async (doc) => { const saved = { Status: 'Uploaded', ...doc }; docStore.push(saved); return saved; });
  mock.method(ApplicationDocument, 'deleteOne', async (q) => { docStore = docStore.filter((d) => d.DocID !== q.DocID); return {}; });
  mock.method(ApplicationDocument, 'updateOne', async (q, doc) => { Object.assign(docStore.find((d) => d.DocID === q.DocID), doc); return {}; });
  // Enough of a database query to answer the member's list and the staff queues
  // Like the database, a missing field matches null
  const same = (have, want) => (want === null ? have == null : want instanceof Date ? have instanceof Date && have.getTime() === want.getTime() : have === want);
  const matches = (a, q) => Object.entries(q).every(([key, want]) => {
    if (key === '$or') return want.some((sub) => matches(a, sub));
    if (want && typeof want === 'object' && '$ne' in want) return !same(a[key], want.$ne);
    if (want && typeof want === 'object' && '$in' in want) return want.$in.includes(a[key]);
    if (want && typeof want === 'object' && '$lt' in want) return a[key] != null && a[key] < want.$lt;
    return same(a[key], want);
  });
  const applicationsFor = (q) => [...allApps, ...createdApps].filter((a) => matches(a, q)).sort((x, y) => new Date(x.SubmittedDate || 0) - new Date(y.SubmittedDate || 0));
  mock.method(Application, 'find', (q) => fakeQuery(applicationsFor(q)));
  // Conditional updates, as the holder changes use them: applied only when the conditions hold
  const applyUpdate = (a, update) => {
    if (update.$set) Object.assign(a, update.$set);
    for (const [key, n] of Object.entries(update.$inc || {})) a[key] = (a[key] || 0) + n;
    for (const [key, n] of Object.entries(update.$max || {})) a[key] = Math.max(a[key] || 0, n);
  };
  mock.method(Application, 'updateOne', async (q, update) => {
    const a = applicationsFor(q)[0];
    if (!a) return { modifiedCount: 0 };
    applyUpdate(a, update);
    return { modifiedCount: 1 };
  });
  mock.method(Application, 'findOneAndUpdate', async (q, update) => {
    const a = [...allApps, ...createdApps].find((row) => row.AppID === q.AppID && (q.FamilyID === undefined || row.FamilyID === q.FamilyID));
    if (!a) return null;
    applyUpdate(a, update);
    return a;
  });
  mock.method(Application, 'updateMany', async (q, update) => {
    const rows = applicationsFor(q);
    rows.forEach((a) => applyUpdate(a, update));
    return { modifiedCount: rows.length };
  });
  mock.method(Application, 'countDocuments', async (q) => applicationsFor(q).length);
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
    ['GET', '/api/family/member/10'],
    ['POST', '/api/family/add'],
    ['DELETE', '/api/family/10'],
    ['GET', '/api/applications'],
    ['POST', '/api/applications/4/withdraw'],
    ['POST', '/api/applications/submit'],
    ['GET', '/api/applications/draft'],
    ['GET', '/api/family/member-draft/0'],
    ['GET', '/api/family/member-drafts'],
    ['PUT', '/api/family/member-draft/0'],
    ['DELETE', '/api/family/member-draft/0'],
    ['PUT', '/api/applications/draft'],
    ['DELETE', '/api/applications/draft'],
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
  // Administrator routes need an Administrator; and there is no purge route even for them
  const purge = await call('POST', '/api/admin/purge', { headers: asUser(1), body: { confirmCode: 'PURGE-BHARAPAR-CONFIRM' } });
  assert.equal(purge.status, 403);
  const purgeAsAdmin = await call('POST', '/api/admin/purge', { headers: asUser(6), body: { confirmCode: 'PURGE-BHARAPAR-CONFIRM' } });
  assert.equal(purgeAsAdmin.status, 404);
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
  familyStore.push({ FamilyMemberID: 14, FamilyID: 'FAM-A', Name: 'Cousin A', Relation: 'Other Dependent' }); // has no applications
  const own = await call('DELETE', '/api/family/14', { headers: asUser(1) });
  assert.equal(own.status, 200);
});

test('a new family member always goes into the signed-in user\'s own family', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const r = await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '2015-01-01', gender: 'Male', ...{ educationLevel: '5th Std', occupation: 'Not working' }, familyId: 'FAM-B', name: 'Sneaky', relation: 'Son', guardianConsent: true } });
  assert.equal(r.status, 200);
  const added = familyStore.find((m) => m.Name === 'Sneaky');
  assert.equal(added.FamilyID, 'FAM-A');
});

test("anyone in the household can edit a member, but not another family's", async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const ok = await call('PUT', '/api/family/10', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', educationLevel: '5th Std', occupation: 'Not working', name: 'Child A Renamed', relation: 'Son', dob: '2010-01-01' } });
  assert.equal(ok.status, 200);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 10).Name, 'Child A Renamed');

  const other = await call('PUT', '/api/family/20', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '2015-01-01', gender: 'Male', name: 'Hacked', relation: 'Son' } });
  assert.equal(other.status, 404);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 20).Name, 'Child B');

  const signedOut = await call('PUT', '/api/family/10', { body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '2015-01-01', gender: 'Male', name: 'X', relation: 'Son' } });
  assert.equal(signedOut.status, 401);

  const bad = await call('PUT', '/api/family/10', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '2015-01-01', gender: 'Male', name: { $ne: null }, relation: 'Son' } });
  assert.equal(bad.status, 400);
});

// Families still registering: their edits save at once, as the Verifier checks the whole household later
const registering = () => { households['FAM-A'].Status = 'Draft'; households['FAM-B'].Status = 'Draft'; };

// ── An accepted family's changes to checked details wait for a Verifier (spec R73) ──
// Child A is at a diploma, so the course name is kept and can stand for an everyday, unchecked detail
const editChild = (user, changes = {}) => call('PUT', '/api/family/10', {
  headers: asUser(user),
  body: { educationLevel: 'Diploma or ITI - 1st year', occupation: 'Student', schoolCollege: 'Shree Vidyalaya', education: 'Class 6', name: 'Child A', relation: 'Son', dob: '2010-01-01', gender: 'Male', ...changes },
});
const childA = () => familyStore.find((m) => m.FamilyMemberID === 10);
const verifiedChildA = () => Object.assign(childA(), { DOB: new Date('2010-01-01'), Gender: 'Male', SchoolCollege: 'Shree Vidyalaya', Education: 'Class 6' });

test('an edit to a checked detail is held whole, the verified details stay, and the family can still apply', async () => {
  verifiedChildA();
  // Class, school, job and the like alone save at once, as before
  assert.equal((await editChild(1, { education: 'Class 7' })).status, 200);
  assert.equal(childA().Education, 'Class 7');
  assert.equal(households['FAM-A'].Proposal ?? null, null);
  // A name change in the same edit as a class change: nothing changes yet, the whole edit waits
  const sent = await editChild(1, { name: 'Child A Renamed', education: 'Class 8' });
  assert.equal(sent.status, 200);
  assert.equal(sent.json.pending, true);
  assert.equal(childA().Name, 'Child A');
  assert.equal(childA().Education, 'Class 7');
  assert.deepEqual(households['FAM-A'].Proposal.Items[0].Changes, [{ What: 'Name', Old: 'Child A', New: 'Child A Renamed' }]);
  // Verifiers are told, never this family
  assert.ok(noticeStore.some((n) => n.Kind === 'family changed' && n.MemberID === 3));
  assert.equal(noticeStore.some((n) => n.Kind === 'family changed' && [1, 7].includes(n.MemberID)), false);
  // The family sees what waits; another family sees nothing
  const mine = await call('GET', '/api/family/registration/status', { headers: asUser(7) });
  assert.equal(mine.json.recheck.waiting.Changes[0].New, 'Child A Renamed');
  assert.equal((await call('GET', '/api/family/registration/status', { headers: asUser(2) })).json.recheck.waiting, null);
  // One set at a time, and it cannot be undone by editing again
  assert.equal((await editChild(7, { name: 'Child A' })).status, 409);
  assert.equal((await editChild(1, { education: 'Class 9' })).status, 409); // the person waiting is not edited meanwhile
  const add = await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, educationLevel: 'No schooling', occupation: 'Not working', name: 'New Baby', relation: 'Son', dob: '2025-01-01', gender: 'Male', guardianConsent: true } });
  assert.equal(add.status, 409);
  assert.equal((await call('PUT', '/api/family/member-count', { headers: asUser(1), body: { memberCount: 4 } })).status, 409);
  // The family still applies, on its verified details
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers })).status, 200);
});

test('requests of one save join one set; adding and removing people also wait', async () => {
  households['FAM-A'].MemberCount = 1;
  const set = { changeSet: 'save-1' };
  assert.equal((await call('PUT', '/api/family/member-count', { headers: asUser(1), body: { memberCount: 2, ...set } })).json.pending, true);
  const add = await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, educationLevel: 'No schooling', occupation: 'Not working', name: 'New Baby', relation: 'Son', dob: '2025-01-01', gender: 'Male', guardianConsent: true, ...set } });
  assert.equal(add.json.pending, true);
  assert.equal(familyStore.some((m) => m.Name === 'New Baby'), false);
  assert.equal(households['FAM-A'].MemberCount, 1);
  assert.deepEqual(households['FAM-A'].Proposal.Items.map((i) => i.Kind), ['home', 'add']);
  // Someone else in the family, or the same id from another person, does not join it
  assert.equal((await call('DELETE', '/api/family/10', { headers: asUser(7), body: set })).status, 409);
  assert.equal(familyStore.some((m) => m.FamilyMemberID === 10), true);
});

test('a family not accepted yet saves its edits at once', async () => {
  households['FAM-A'].Status = 'Pending';
  verifiedChildA();
  assert.equal((await editChild(1, { name: 'Child A Renamed' })).status, 200);
  assert.equal(childA().Name, 'Child A Renamed');
  assert.equal(households['FAM-A'].Proposal ?? null, null);
});

test('only a Verifier accepts or sends back changes, never for their own family; accepting applies them, sending back changes nothing', async () => {
  verifiedChildA();
  await editChild(1, { name: 'Child A Renamed', education: 'Class 8' });
  for (const user of [1, 2, 4, 5]) assert.equal((await call('GET', '/api/officer/household-changes', { headers: asUser(user) })).status, 403);
  assert.equal((await call('GET', '/api/officer/household-changes')).status, 401);
  assert.equal((await call('GET', '/api/officer/household-changes', { headers: asUser(6) })).status, 200); // the Administrator looks
  const fam = (await call('GET', '/api/officer/household-changes', { headers: asUser(3) })).json.families.find((f) => f.FamilyID === 'FAM-A');
  assert.equal(fam.Changes[0].Old, 'Child A');
  const decide = (user, familyId, body) => call('POST', `/api/officer/household-changes/${familyId}/decision`, { headers: asUser(user), body });
  for (const user of [1, 4, 5]) assert.equal((await decide(user, 'FAM-A', { decision: 'accept', version: fam.Version })).status, 403);
  // An Administrator decides too (owner, 26 Dec 2026)
  assert.equal((await call('GET', '/api/officer/household-changes', { headers: asUser(6) })).json.canDecide, true);
  assert.equal((await decide(3, 'FAM-A', { decision: 'send back', version: fam.Version })).status, 400); // a reason is needed
  assert.equal((await decide(3, 'FAM-A', { decision: 'accept', version: fam.Version - 1 })).status, 409); // not the set they saw
  // Sent back: nothing changes, and the family reads why
  assert.equal((await decide(3, 'FAM-A', { decision: 'send back', version: fam.Version, reason: 'Please call us about the new name.' })).status, 200);
  assert.equal(childA().Name, 'Child A');
  assert.equal(households['FAM-A'].Proposal, null);
  assert.equal((await call('GET', '/api/family/registration/status', { headers: asUser(1) })).json.recheck.sentBack.Reason, 'Please call us about the new name.');
  assert.ok(noticeStore.some((n) => n.Kind === 'changes sent back' && n.MemberID === 1));
  // Sent again, and accepted: the whole edit applies, and shows in "Recent changes" as made by the family
  await editChild(1, { name: 'Child A Shah', education: 'Class 8' });
  const again = (await call('GET', '/api/officer/household-changes', { headers: asUser(3) })).json.families.find((f) => f.FamilyID === 'FAM-A');
  assert.equal((await decide(3, 'FAM-A', { decision: 'accept', version: again.Version })).status, 200);
  assert.equal(childA().Name, 'Child A Shah');
  assert.equal(childA().Education, 'Class 8');
  assert.equal(households['FAM-A'].Proposal, null);
  assert.equal(households['FAM-A'].RecheckedBy, 3);
  assert.ok(auditStore.some((e) => e.Action === 'family member edited' && e.FamilyID === 'FAM-A' && e.ByMemberID === 1));
  assert.ok(auditStore.some((e) => e.Action === 'family changes accepted' && e.Target === 'FAM-A'));
  assert.equal(JSON.stringify(auditStore.filter((e) => /family changes/.test(e.Action))).includes('Child A'), false); // no values in the log
  assert.ok(noticeStore.some((n) => n.Kind === 'changes accepted' && n.MemberID === 1));
  // A Verifier never checks their own household
  households['FAM-S'] = { FamilyID: 'FAM-S', Status: 'Accepted', Proposal: { At: new Date(), ByName: 'Vera', Items: [{ Kind: 'home', Set: { MemberCount: 3 }, Changes: [{ What: 'Number of people in the family', Old: '2', New: '3' }] }] } };
  assert.equal((await call('GET', '/api/officer/household-changes', { headers: asUser(3) })).json.families.some((f) => f.FamilyID === 'FAM-S'), false);
  assert.equal((await decide(3, 'FAM-S', { decision: 'accept', version: households['FAM-S'].Proposal.At.getTime() })).status, 404);
});

test('a change waiting for the office shows in the family\'s Recent changes at once, from what to what, then the office\'s answer with its reason', async () => {
  verifiedChildA();
  mock.method(AuditLog, 'find', (q) => ({
    sort: () => ({ limit: async (n) => auditStore.filter((e) => e.FamilyID === q.FamilyID && (!q.Action || q.Action.$in.includes(e.Action))).reverse().slice(0, n) }),
  }));
  await editChild(1, { name: 'Child A Renamed' });
  assert.equal(childA().Name, 'Child A'); // nothing applies yet
  const recent = async (user) => (await call('GET', '/api/family/changes', { headers: asUser(user) })).json.changes;
  const sent = (await recent(1)).find((c) => c.Action === 'changes sent to the office');
  assert.equal(sent.By, 'You');
  assert.equal(sent.Person, 'Child A');
  assert.match(sent.Detail, /Name: Child A → Child A Renamed/);
  // The log keeps which details, never the values
  assert.equal(JSON.stringify(auditStore.filter((e) => e.Action === 'changes sent to the office')).includes('Renamed'), false);
  // The office sends it back: the family reads the office's answer and why
  const fam = (await call('GET', '/api/officer/household-changes', { headers: asUser(3) })).json.families.find((f) => f.FamilyID === 'FAM-A');
  assert.equal((await call('POST', '/api/officer/household-changes/FAM-A/decision', { headers: asUser(3), body: { decision: 'send back', version: fam.Version, reason: 'Please bring the Aadhaar card.' } })).status, 200);
  const back = (await recent(1)).find((c) => c.Action === 'family changes sent back');
  assert.match(back.By, /\(Mandal office\)$/);
  assert.equal(back.Person, '');
  assert.equal(back.Detail, 'Reason: Please bring the Aadhaar card.');
  // Another family sees none of it
  assert.equal((await recent(2)).some((c) => /changes/.test(c.Action)), false);
});

test('the office names a family after its head, whoever sent it; "registered by" still says who sent it', async () => {
  Object.assign(households['FAM-A'], { Status: 'Pending', RegisteredByName: 'Arun A', RegisteredAt: new Date() });
  familyStore.push({ FamilyMemberID: 11, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', Mobile: '9876500001' });
  const list = await call('GET', '/api/officer/families?status=Pending', { headers: asUser(3) });
  assert.equal(list.status, 200, list.json?.message);
  const row = list.json.families.find((x) => x.FamilyID === 'FAM-A');
  assert.equal(row.HeadName, 'Asha A');
  assert.equal(row.RegisteredByName, 'Arun A');
  const one = await call('GET', '/api/officer/families/FAM-A', { headers: asUser(3) });
  assert.equal(one.json.family.HeadName, 'Asha A');
});

test('the changed families list shows each family with only its own people, read in one search', async () => {
  const proposal = () => ({ At: new Date(), ByName: 'Someone', Items: [{ Kind: 'home', Set: { MemberCount: 3 }, Changes: [{ What: 'Number of people in the family', Old: '2', New: '3' }] }] });
  households['FAM-A'].Proposal = proposal();
  households['FAM-B'].Proposal = proposal();
  familyStore.push({ FamilyMemberID: 11, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', Mobile: '9876500001' });
  const before = FamilyMember.find.mock.callCount();
  const r = await call('GET', '/api/officer/household-changes', { headers: asUser(3) });
  assert.equal(r.status, 200);
  assert.equal(FamilyMember.find.mock.callCount() - before, 1);
  const peopleOf = (id) => r.json.families.find((f) => f.FamilyID === id).People.map((p) => p.Name);
  assert.deepEqual(peopleOf('FAM-A'), ['Child A', 'Asha A']);
  assert.deepEqual(peopleOf('FAM-B'), ['Child B']);
  // Only the name, relation and number go to the screen
  assert.deepEqual(Object.keys(r.json.families[0].People[0]).sort(), ['MobileShared', 'Mobile', 'Name', 'Relation'].sort());
});

test('household changes are recorded and shown only to that household, under "Recent changes"', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  // Like the database: the family's entries of the household kinds, newest first
  mock.method(AuditLog, 'find', (q) => ({
    sort: () => ({ limit: async (n) => auditStore.filter((e) => e.FamilyID === q.FamilyID && q.Action.$in.includes(e.Action)).reverse().slice(0, n) }),
  }));
  const kid = { educationLevel: '5th Std', occupation: 'Not working', relation: 'Son', guardianConsent: true };
  assert.equal((await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '2015-01-01', gender: 'Male', ...kid, name: 'New Baby', familyId: 'FAM-B' } })).status, 200);
  assert.equal((await call('PUT', '/api/family/10', { headers: asUser(7), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', ...kid, name: 'Child A', dob: '2010-01-01' } })).status, 200);
  assert.equal((await call('PUT', '/api/family/address', { headers: asUser(7), body: HOME })).status, 200);
  // A change that is refused is not recorded
  assert.equal((await call('PUT', '/api/family/20', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '1990-01-01', gender: 'Male', ...kid, name: 'Hacked' } })).status, 404);

  const seen = await call('GET', '/api/family/changes', { headers: asUser(1) });
  assert.equal(seen.status, 200);
  assert.deepEqual(seen.json.changes.map((c) => [c.By, c.Action, c.Person]), [
    ['Arun A', 'home address changed', ''],
    ['Arun A', 'family member edited', 'Child A'],
    ['You', 'family member added', 'New Baby'], // into the signed-in person's own family, whatever the request said
  ]);
  // Never the old or new values
  assert.equal(JSON.stringify(auditStore.filter((e) => e.FamilyID)).includes('Shivam'), false);
  // Another family sees none of it, and signed out is refused
  assert.deepEqual((await call('GET', '/api/family/changes', { headers: asUser(2) })).json.changes, []);
  assert.equal((await call('GET', '/api/family/changes')).status, 401);
});

test('a name cannot be sent as a query operator', async () => {
  const r = await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '2015-01-01', gender: 'Male', name: { $ne: null }, relation: 'Son' } });
  assert.equal(r.status, 400);
});

const answers = {
  eduLevel: 'std9to12', currentStd: 11, lastResultPct: 85, totalExpenses: 40000, eligibleExpenses: 40000,
  fatherMonthlyIncome: 30000, termAhead: true, bpmYears: 3,
  ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true,
  reason: 'To pay the school fees.',
};

// An application is sent in one request, with its documents. `send`: 'all' (a file for each document), 'none', or a list of names.
async function submitApp(userId, body, { send = 'all', handIn = [], content = PDF } = {}) {
  const uploadable = checkPolicy(body.answers || {}).documents.filter((name) => !isInPerson(name));
  const names = send === 'all' ? uploadable : send === 'none' ? [] : send;
  const form = new FormData();
  form.append('payload', JSON.stringify({ allListed: true, agreeNotice: true, requestedAmount: 20000, ...body, docTypes: names, handIn }));
  for (const name of names) form.append('files', new Blob([content]), `${name}.pdf`);
  const res = await fetch(`${base}/api/applications/submit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenFor(userId)}` },
    body: form,
  });
  let json = null;
  try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json, names };
}

const countFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? countFiles(path.join(dir, e.name)) : 1), 0);

test('applications belong to the signed-in user, whatever the request says', async () => {
  const r = await submitApp(1, { memberId: 2, familyId: 'FAM-B', studentId: 10, category: 'Scholarship', answers });
  assert.equal(r.status, 200);
  assert.equal(createdApps[0].MemberID, 1);
  assert.equal(createdApps[0].FamilyID, 'FAM-A');
});

test('the yearly check-up: sending waits until the family confirms its details, and only its own household', async () => {
  const yearAgo = new Date();
  yearAgo.setMonth(yearAgo.getMonth() - 13);
  households['FAM-A'].DecidedAt = yearAgo; // accepted over 12 months ago, never checked
  households['FAM-B'].DecidedAt = yearAgo;
  const status = await call('GET', '/api/family/registration/status', { headers: asUser(1) });
  assert.equal(status.json.detailsCheck.due, true);
  const refused = await submitApp(1, { studentId: 10, category: 'Scholarship', answers });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.code, 'DETAILS_CHECK_DUE');
  assert.equal(createdApps.length, 0);
  // Someone else in the household confirms; the family comes from the session, not the request
  assert.equal((await call('POST', '/api/family/details-check')).status, 401);
  const ok = await call('POST', '/api/family/details-check', { headers: asUser(7), body: { familyId: 'FAM-B' } });
  assert.equal(ok.status, 200);
  assert.equal(households['FAM-A'].DetailsCheckedBy, 7);
  assert.ok(households['FAM-A'].DetailsCheckedAt instanceof Date);
  assert.equal(households['FAM-B'].DetailsCheckedAt, undefined); // another family's check is untouched
  assert.equal((await call('GET', '/api/family/registration/status', { headers: asUser(2) })).json.detailsCheck.due, true);
  // Now it can be sent
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers })).status, 200);
  // Recently accepted families are not asked, and a family not accepted yet has nothing to check
  households['FAM-B'].DecidedAt = new Date();
  assert.equal((await call('GET', '/api/family/registration/status', { headers: asUser(2) })).json.detailsCheck.due, false);
  households['FAM-B'].Status = 'Pending';
  assert.equal((await call('POST', '/api/family/details-check', { headers: asUser(2) })).status, 409);
});

test('a student from another family cannot be used', async () => {
  const r = await submitApp(1, { studentId: 20, category: 'Scholarship', answers });
  assert.equal(r.status, 400);
  assert.equal(createdApps.length, 0);
});

test('a half-filled form is kept for the family, follows them to another device, and goes when they send it', async () => {
  assert.deepEqual((await call('GET', '/api/applications/draft', { headers: asUser(1) })).json, { success: true, draft: null });
  const saved = await call('PUT', '/api/applications/draft', { headers: asUser(1), body: { step: 2, answers: { studentId: '10', fatherIncome: '30000', awayFromHome: true, isMetro: null } } });
  assert.equal(saved.status, 200);
  // Someone else in the same household (another sign-in, another device) carries on from it
  const other = await call('GET', '/api/applications/draft', { headers: asUser(7) });
  assert.equal(other.json.draft.Step, 2);
  assert.deepEqual(other.json.draft.Answers, { studentId: '10', fatherIncome: '30000', awayFromHome: true, isMetro: null });
  assert.equal(other.json.draft.SavedByName, 'Asha A');
  assert.equal(draftStore['FAM-A'].FamilyID, 'FAM-A');
  // Sending the application removes it
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers })).status, 200);
  assert.equal(draftStore['FAM-A'], undefined);
  // Starting over removes it too
  await call('PUT', '/api/applications/draft', { headers: asUser(1), body: { step: 1, answers: { studentId: '10' } } });
  assert.equal((await call('DELETE', '/api/applications/draft', { headers: asUser(1) })).status, 200);
  assert.equal(draftStore['FAM-A'], undefined);
});

test('another family cannot see or change a half-filled form, and staff do not get it', async () => {
  draftStore['FAM-A'] = { FamilyID: 'FAM-A', Step: 2, Answers: { fatherIncome: '30000' }, SavedByName: 'Asha A' };
  // Whatever family the request names, each person only reaches their own household's form
  const b = await call('GET', '/api/applications/draft?familyId=FAM-A', { headers: asUser(2) });
  assert.equal(b.json.draft, null);
  await call('PUT', '/api/applications/draft', { headers: asUser(2), body: { familyId: 'FAM-A', step: 1, answers: { fatherIncome: '1' } } });
  assert.equal(draftStore['FAM-B'].Answers.fatherIncome, '1'); // it went to family B's own form
  await call('DELETE', '/api/applications/draft', { headers: asUser(2), body: { familyId: 'FAM-A' } });
  assert.equal(draftStore['FAM-B'], undefined);
  assert.equal(draftStore['FAM-A'].Answers.fatherIncome, '30000');
  // Staff see their own household's form only, never a family's
  households['FAM-S'] = { FamilyID: 'FAM-S', Status: 'Accepted' };
  assert.equal((await call('GET', '/api/applications/draft', { headers: asUser(3) })).json.draft, null);
  // A household that has not been accepted cannot keep one
  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Pending' };
  assert.equal((await call('GET', '/api/applications/draft', { headers: asUser(1) })).status, 403);
});

test('the database deletes a half-filled form 6 months after it was last changed', () => {
  const ttl = ApplicationDraft.schema.indexes().find(([fields]) => fields.UpdatedAt === 1);
  assert.ok(ttl, 'an index on UpdatedAt');
  assert.equal(ttl[1].expireAfterSeconds, 183 * 24 * 60 * 60);
});

test('a half-filled form only takes plain answers', async () => {
  for (const body of [
    { step: 0, answers: {} },
    { step: 5, answers: {} },
    { step: 1, answers: [] },
    { step: 1, answers: 'text' },
    { step: 1, answers: { $where: '1' } },
    { step: 1, answers: { 'a.b': '1' } },
    { step: 1, answers: { name: { $gt: '' } } },
    { step: 1, answers: { list: ['a'] } },
    { step: 1, answers: { long: 'x'.repeat(4001) } },
    { step: 1, answers: Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`k${i}`, ''])) },
  ]) {
    const r = await call('PUT', '/api/applications/draft', { headers: asUser(1), body });
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal(draftStore['FAM-A'], undefined);
});

test('the original form\'s questions: a scholarship says how it will help, tuition fits in the total, and the answers are kept', async () => {
  const { reason, ...noReason } = answers;
  assert.ok(reason);
  const without = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: noReason, requestedAmount: 20000 });
  assert.equal(without.status, 400);
  assert.match(without.json.message, /how this scholarship will help/);
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, tuitionFees: 50000 }, requestedAmount: 20000 })).status, 400);

  const extra = { board: 'CBSE', achievements: 'District chess winner', tuitionFees: 15000, fatherOccupation: 'Farming', motherOccupation: 'Homemaker', motherMonthlyIncome: 5000 };
  const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, ...extra }, requestedAmount: 20000 });
  assert.equal(r.status, 200);
  const saved = createdApps[createdApps.length - 1].Details.answers;
  assert.equal(saved.board, 'CBSE');
  assert.equal(saved.reason, 'To pay the school fees.');
  assert.equal(saved.tuitionFees, 15000);
  assert.equal(saved.fatherOccupation, 'Farming');
  assert.equal(saved.motherMonthlyIncome, 5000);
  // The parents' occupations stay with the income: never sent back out to staff
  assert.equal(JSON.stringify(createdApps[createdApps.length - 1].Details.result).includes('Farming'), false);
});

test('a loan is refused for school levels when Rule 15 does not apply', async () => {
  const r = await submitApp(1, { studentId: 10, category: 'Loan', answers: { ...answers, tuitionFees: 30000, feesPaid: false, studyingRemote: false, motherMonthlyIncome: 0, otherMonthlyIncome: 0, fatherOccupation: 'Business', motherOccupation: 'Homemaker', isMetroCity: false }, requestedAmount: 20000 });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /Loan is not available for this education level/);
  assert.equal(createdApps.length, 0);
});

test('a Rule 15 loan does not need the reason, and made-up list answers are dropped', async () => {
  const { reason, ...noReason } = answers;
  assert.ok(reason);
  const common = { ...noReason, tuitionFees: 30000, feesPaid: false, studyingRemote: false, motherMonthlyIncome: 0, otherMonthlyIncome: 0, fatherMonthlyIncome: 200000, board: 'Made up', motherOccupation: 'Homemaker', dependents: 4, siblingsInCollege: 1 };
  const invalidOccupation = await submitApp(1, { studentId: 10, category: 'Loan', answers: { ...common, fatherOccupation: 'Pirate' }, requestedAmount: 20000 });
  assert.equal(invalidOccupation.status, 400);
  assert.match(invalidOccupation.json.message, /occupations for both parents/);
  const r = await submitApp(1, { studentId: 10, category: 'Loan', answers: { ...common, fatherOccupation: 'Business' }, requestedAmount: 20000 });
  assert.equal(r.status, 200);
  const saved = createdApps[createdApps.length - 1];
  assert.equal(saved.Category, 'Education Loan');
  assert.equal(saved.Details.answers.board, '');
  assert.equal(saved.Details.answers.fatherOccupation, 'Business');
  assert.equal(saved.Details.answers.dependents, 4);
});

test('the student\'s mobile, the result status and membership years are kept only when right, and an Aadhaar number never is', async () => {
  const good = { aadhaarNumber: '123456789012', studentMobile: '9876543210', resultStatus: 'awaited', streamDetail: 'Commerce (Std 11 to 12, B.Com)', bpmYears: 3 };
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, ...good }, requestedAmount: 20000 })).status, 200);
  let saved = createdApps[createdApps.length - 1].Details.answers;
  assert.equal(saved.aadhaarNumber, undefined); // only the uploaded card (owner, 22 Nov 2026)
  assert.equal(JSON.stringify(createdApps[createdApps.length - 1]).includes('123456789012'), false);
  assert.equal(saved.resultStatus, 'awaited');
  assert.equal(saved.bpmYears, 3);
  // An invalid mobile or result status is dropped; the application is still accepted with Rule 1 met
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, aadhaarNumber: '12', studentMobile: '123', resultStatus: 'maybe' }, requestedAmount: 20000 })).status, 200);
  saved = createdApps[createdApps.length - 1].Details.answers;
  assert.equal(saved.studentMobile, '');
  assert.equal(saved.resultStatus, '');
  assert.equal(createdApps[createdApps.length - 1].Details.result.eligible, true);
});

test('the document list asks for bank account details, and a hostel receipt when the hostel allowance applies', async () => {
  const school = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { eduLevel: 'std1to8', currentStd: 8, totalExpenses: 10000 } });
  assert.ok(school.json.documents.includes('Bank Account Details (Student / Parent)'));
  assert.ok(!school.json.documents.includes('Hostel / Accommodation Receipt'));
  const away = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { eduLevel: 'std9to12', currentStd: 11, totalExpenses: 40000, studyingRemote: true, hostelMonths: 10 } });
  assert.ok(away.json.documents.includes('Hostel / Accommodation Receipt'));
});

test('the server takes the student and the result from its own records; a scholarship asks for the costs still to be covered', async () => {
  // The family does not name a scholarship amount (owner, 23 Nov 2026): whatever the browser sends is ignored
  const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers, requestedAmount: 25000, applicantName: 'Someone Else' });
  assert.equal(r.status, 200);
  const saved = createdApps[0];
  assert.equal(saved.StudentID, 10);
  assert.equal(saved.ApplicantName, 'Child A'); // taken from the student record
  assert.equal(saved.AmountRequested, 40000); // the costs, 40,000, less nothing paid by the family or other scholarships
  assert.equal(saved.Details.result.eligibleAmount, checkPolicy({ ...answers, requestedAmount: 40000 }).eligibleAmount);
  // What the family pays and other scholarships come off; a sent amount still makes no difference
  await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, otherScholarship: 5000 }, requestedAmount: 1 });
  assert.equal(createdApps[1].AmountRequested, 35000);
});

test('a loan needs the amount to borrow, no more than the costs still to be covered, and a post-graduation loan at most ₹2,00,000', async () => {
  const pg = { eduLevel: 'pg', totalExpenses: 200000, tuitionFees: 150000, parentContrib: 50000, termAhead: true, bpmYears: 3, feesPaid: false, studyingRemote: false, fatherMonthlyIncome: 30000, motherMonthlyIncome: 0, otherMonthlyIncome: 0, fatherOccupation: 'Business', motherOccupation: 'Homemaker', isMetroCity: false, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true };
  const ask = (requestedAmount, extra = {}) => submitApp(1, { studentId: 10, category: 'Loan', answers: { ...pg, ...extra }, requestedAmount });
  assert.equal((await ask(0)).status, 400);
  assert.match((await ask(undefined)).json.message, /borrow/);
  assert.equal((await ask(-5)).status, 400);
  const tooMuch = await ask(150001);
  assert.equal(tooMuch.status, 400);
  assert.match(tooMuch.json.message, /1,50,000/);
  assert.equal((await ask(150000)).status, 200); // exactly what is needed is fine
  assert.equal((await ask(120000)).status, 200); // less is fine: the family chooses how much to borrow
  assert.equal(createdApps[1].AmountRequested, 120000);
  // other scholarships come off the costs
  assert.equal((await ask(100001, { otherScholarship: 50000 })).status, 400);
  // Rule 7C: however high the costs, at most ₹2,00,000 a year (and the parent still contributes 25% of total costs)
  const overCap = await ask(200001, { totalExpenses: 300000, parentContrib: 75000 });
  assert.equal(overCap.status, 400);
  assert.match(overCap.json.message, /2,00,000/);
  assert.equal(createdApps.length, 2);
  assert.equal((await ask(200000, { totalExpenses: 300000, parentContrib: 75000 })).status, 200);
});

test('a scholarship whose costs are already covered has nothing to ask for', async () => {
  const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, otherScholarship: 40000 } });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /already covered/);
  assert.equal(createdApps.length, 0);
});

test('post-graduation is always a loan', async () => {
  const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { eduLevel: 'pg', totalExpenses: 300000, parentContrib: 75000, termAhead: true, bpmYears: 3, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true }, requestedAmount: 150000 });
  assert.equal(r.status, 200);
  assert.equal(createdApps[0].Category, 'Education Loan');
  assert.equal(createdApps[0].AmountRequested, 150000);
});

test('an application with no student or no amount is refused', async () => {
  const noStudent = await submitApp(1, { category: 'Scholarship', answers });
  assert.equal(noStudent.status, 400);
  const noAmount = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { eduLevel: 'std9to12' } });
  assert.equal(noAmount.status, 400);
  const notJson = await fetch(`${base}/api/applications/submit`, { method: 'POST', headers: { Authorization: `Bearer ${tokenFor(1)}` }, body: new FormData() });
  assert.equal(notJson.status, 400);
});

// ── Sending in: documents are part of it, and it is locked afterwards ──

test('every document must be added, or chosen to be handed in at the office', async () => {
  const none = await submitApp(1, { studentId: 10, category: 'Scholarship', answers }, { send: 'none' });
  assert.equal(none.status, 400);
  assert.match(none.json.message, /Still missing/);
  assert.equal(createdApps.length, 0);

  const some = await submitApp(1, { studentId: 10, category: 'Scholarship', answers }, { send: ['Income Certificate'] });
  assert.equal(some.status, 400);
  assert.equal(createdApps.length, 0);
});

test('documents handed in at the office count as done, and are recorded', async () => {
  const uploadable = checkPolicy(answers).documents.filter((n) => !isInPerson(n));
  const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers }, { send: 'none', handIn: uploadable });
  assert.equal(r.status, 200);
  assert.deepEqual(createdApps[0].Details.handIn, uploadable);
  assert.equal(docStore.length, 0);
});

test('the documents are saved together with the application', async () => {
  const before = countFiles(process.env.UPLOAD_DIR);
  const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers });
  assert.equal(r.status, 200);
  assert.equal(docStore.length, r.names.length);
  assert.ok(docStore.every((d) => d.FamilyID === 'FAM-A' && d.AppID === createdApps[0].AppID && d.MimeType === 'application/pdf'));
  assert.equal(countFiles(process.env.UPLOAD_DIR), before + r.names.length);
});

test('files are checked, and nothing is made if one is wrong', async () => {
  const before = countFiles(process.env.UPLOAD_DIR);
  const text = await submitApp(1, { studentId: 10, category: 'Scholarship', answers }, { content: Buffer.from('just text') });
  assert.equal(text.status, 400);
  const unknown = await submitApp(1, { studentId: 10, category: 'Scholarship', answers }, { send: ['Not On The List'] });
  assert.equal(unknown.status, 400);
  assert.equal(createdApps.length, 0);
  assert.equal(docStore.length, 0);
  assert.equal(countFiles(process.env.UPLOAD_DIR), before);
});

test('nothing is left behind if saving fails halfway', async () => {
  const before = countFiles(process.env.UPLOAD_DIR);
  Application.create.mock.restore();
  mock.method(Application, 'create', async () => { throw new Error('database down'); });
  const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers });
  assert.equal(r.status, 500);
  assert.equal(countFiles(process.env.UPLOAD_DIR), before);
});

test('once submitted, an application and its documents cannot be changed', async () => {
  docStore.push({ DocID: 5000, AppID: 7, FamilyID: 'FAM-A', DocType: 'Income Certificate', FileName: 'x.pdf', StorageKey: '7/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf', Status: 'Uploaded' });
  const add = await uploadFile(7, 1, 'Income Certificate', PDF);
  assert.equal(add.status, 409);
  assert.match(add.json.message, /cannot be changed/);
  const remove = await call('DELETE', '/api/applications/7/documents/5000', { headers: asUser(1) });
  assert.equal(remove.status, 409);
  assert.equal(docStore.length, 1);
  const list = await call('GET', '/api/applications/7/documents', { headers: asUser(1) });
  assert.equal(list.json.canChange, false);
  // and there is no route that edits the application itself
  assert.equal((await call('PUT', '/api/applications/7', { headers: asUser(1), body: { AmountRequested: 1 } })).status, 404);
  assert.equal((await call('PATCH', '/api/applications/7', { headers: asUser(1), body: { Status: 'Approved' } })).status, 404);
});

// ── Sending back for corrections, and sending in again ──

test('staff must give a reason to send an application back or not approve it', async () => {
  for (const action of ['return', 'reject']) {
    const none = await call('POST', '/api/officer/applications/5/review', { headers: asUser(3), body: { action } });
    assert.equal(none.status, 400);
    const blank = await call('POST', '/api/officer/applications/5/review', { headers: asUser(3), body: { action, remarks: '   ' } });
    assert.equal(blank.status, 400);
  }
});

test('staff can send an application back, and then it is with the family', async () => {
  const sent = await call('POST', '/api/officer/applications/5/review', { headers: asUser(3), body: { action: 'return', remarks: 'The marksheet is unclear.' } });
  assert.equal(sent.status, 200);
  assert.equal(sent.json.application.Status, 'Returned for corrections');
  assert.equal(sent.json.application.Remarks, 'The marksheet is unclear.');
  // the office cannot decide on it while it is with the family
  const again = await call('POST', '/api/officer/applications/4/review', { headers: asUser(3), body: { action: 'approve' } });
  assert.equal(again.status, 409);
});

test('the family can send a returned application in again, once its documents are complete', async () => {
  const early = await call('POST', '/api/applications/4/resubmit', { headers: asUser(1) });
  assert.equal(early.status, 400);
  assert.match(early.json.message, /Still missing/);

  assert.equal((await uploadFile(4, 1, 'Aadhaar Card (Student)', PDF)).status, 200);
  assert.equal((await uploadFile(4, 1, 'Income Certificate', PDF)).status, 200);
  const done = await call('POST', '/api/applications/4/resubmit', { headers: asUser(1) });
  assert.equal(done.status, 200);
  assert.equal(done.json.application.Status, 'Submitted');
  assert.equal(done.json.application.CurrentStep, 1); // back to Document check
});

test('only the family can resubmit, and only a returned application', async () => {
  assert.equal((await call('POST', '/api/applications/4/resubmit', { headers: asUser(2) })).status, 404);
  assert.equal((await call('POST', '/api/applications/4/resubmit', { headers: asUser(3) })).status, 404);
  assert.equal((await call('POST', '/api/applications/7/resubmit', { headers: asUser(1) })).status, 409);
  assert.equal((await call('POST', '/api/applications/4/resubmit')).status, 401);
});

test('the eligibility check works for a signed-in user and ignores junk', async () => {
  const r = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { ...answers, totalExpenses: '40000', hostelMonths: -5, eduLevel: 'std9to12' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.eligible, true);
  assert.ok(r.json.documents.length > 0);
  const junk = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { eduLevel: { $ne: 1 }, totalExpenses: 'abc' } });
  assert.equal(junk.status, 200);
  assert.deepEqual(junk.json.documents.length > 0, true);
});

test('the family is never sent the amount the policy allows, or how it was worked out', async () => {
  const r = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { ...answers, totalExpenses: '40000', eduLevel: 'std9to12', fatherMonthlyIncome: 30000 } });
  assert.equal(r.status, 200);
  for (const hidden of ['eligibleAmount', 'eligibleAmountFormatted', 'baseGrant', 'specialGrant', 'effectiveMaxGrant', 'netExpenses', 'balanceAfterDeductions', 'hostelAmount', 'info', 'emi']) {
    assert.equal(hidden in r.json, false, hidden);
  }
  assert.equal(JSON.stringify(r.json).includes('75,000'), false); // not even in the rules text for this case
});

test('old addresses nobody uses are gone', async () => {
  for (const [method, path] of [
    ['GET', '/api/applications/5/workflow'],
    ['GET', '/api/members/2'],
    ['GET', '/api/dashboard/2'],
    ['POST', '/api/eligibility/check-loan'],
    ['POST', '/api/eligibility/check'],
    ['GET', '/api/eligibility/tiers'],
    ['GET', '/api/officer/stats'],
  ]) {
    assert.equal((await call(method, path, { headers: asUser(3) })).status, 404, `${method} ${path}`);
  }
});

test('only staff can use the officer routes, and never on their own family', async () => {
  const asMember = await call('POST', '/api/officer/applications/5/review', { headers: asUser(1), body: { action: 'approve' } });
  assert.equal(asMember.status, 403);
  assert.equal((await call('GET', '/api/officer/queue', { headers: asUser(1) })).status, 403);

  // their own family's application is not theirs to decide: it does not even exist for them here
  const own = await call('POST', '/api/officer/applications/6/review', { headers: asUser(3), body: { action: 'approve' } });
  assert.equal(own.status, 404);
  assert.equal((await call('GET', '/api/officer/applications/6', { headers: asUser(3) })).status, 404);
});

test('being listed as a trustee on the profile does not make someone staff', async () => {
  const sneaky = { MemberID: 9, Name: 'Sneaky', FamilyID: 'FAM-Z', Role: 'Member', IsBPMMember: true, BPMDept: 'Education', BPMPosition: 'President' };
  Member.findOne.mock.restore();
  mock.method(Member, 'findOne', () => ({ select: async () => sneaky }));
  const r = await call('GET', '/api/officer/queue', { headers: asUser(9) });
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
    { name: 'Aadhaar Card (Student)', inPerson: false, handIn: false },
    { name: 'Income Certificate', inPerson: false, handIn: false },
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

test('documents: every time staff open a family\'s document it is recorded, and the family opening its own is not', async () => {
  const up = await uploadFile(4, 1, 'Income Certificate', PDF);
  const id = up.json.document.DocID;
  const opened = () => auditStore.filter((e) => e.Action === 'document opened');
  await (await fetch(`${base}/api/applications/4/documents/${id}/file`, { headers: asUser(1) })).arrayBuffer();
  assert.equal(opened().length, 0);
  await (await fetch(`${base}/api/applications/4/documents/${id}/file`, { headers: asUser(3) })).arrayBuffer();
  await (await fetch(`${base}/api/applications/4/documents/${id}/file`, { headers: asUser(4) })).arrayBuffer();
  assert.deepEqual(opened().map((e) => [e.ByMemberID, e.Detail.docType, e.Detail.role]), [[3, 'Income Certificate', 'Verifier'], [4, 'Income Certificate', 'Committee']]);
  // a document that is not found is not recorded as opened
  await call('GET', '/api/applications/4/documents/99999/file', { headers: asUser(3) });
  assert.equal(opened().length, 2);
});

test('documents: if the record of opening cannot be saved, the document is not shown', async () => {
  const up = await uploadFile(4, 1, 'Income Certificate', PDF);
  AuditLog.create.mock.mockImplementation(async () => { throw new Error('database down'); });
  const r = await fetch(`${base}/api/applications/4/documents/${up.json.document.DocID}/file`, { headers: asUser(3) });
  assert.equal(r.status, 500);
  assert.ok(!(await r.text()).includes('%PDF'));
});

test("documents: a submitted application is locked even for the staff member's own family, and read only for others'", async () => {
  const own = await call('GET', '/api/applications/6/documents', { headers: asUser(3) });
  assert.equal(own.status, 200);
  assert.equal(own.json.canChange, false); // submitted, so locked
  const other = await call('GET', '/api/applications/5/documents', { headers: asUser(3) });
  assert.equal(other.status, 200);
  assert.equal(other.json.canChange, false); // as staff, read only
});

test('documents: accepted documents stay, even while the application is with the family', async () => {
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
  const app = { AppID: 8, FamilyID: 'FAM-A', MemberID: 1, Status: 'Returned for corrections', Details: { result: { documents: papers } } };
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
  assert.equal(byName['Post-dated Cheques (36)'], true);
  assert.equal(byName['Income Certificate'], false);
  assert.equal(r.json.documentItems.length, r.json.documents.length);
});

// The policy document (Bharapar Education Scholarship New Policy 2023-24), which is the primary source of truth
test('the policy: Std 10-12 only can get the higher grant, the three-year result and special case are needed, and the parent share is 25% of total costs', () => {
  const special = { fatherMonthlyIncome: 20000, ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true, termAhead: true, bpmYears: 3 };
  const threeAbove80 = [85, 82, 90];
  // Rule 7A(iv): Std 10 to 12, last three years above 80% and a special case
  const std9 = checkPolicy({ eduLevel: 'std9to12', currentStd: 9, lastResultPct: 85, last3YearPcts: threeAbove80, totalExpenses: 100000, eligibleExpenses: 100000, ...special });
  assert.equal(std9.effectiveMaxGrant, 30000);
  const std10 = checkPolicy({ eduLevel: 'std9to12', currentStd: 10, lastResultPct: 85, last3YearPcts: threeAbove80, totalExpenses: 100000, eligibleExpenses: 100000, ...special });
  assert.equal(std10.effectiveMaxGrant, 75000);
  // One year at 80% is not "above 80%"
  const at80 = checkPolicy({ eduLevel: 'std9to12', currentStd: 11, lastResultPct: 85, last3YearPcts: [85, 80, 90], totalExpenses: 100000, eligibleExpenses: 100000, ...special });
  assert.equal(at80.effectiveMaxGrant, 30000);
  // Rule 7B: a diploma is ₹50,000, even when "science" is sent; +50% needs the three years above 80% and a special case
  const diploma = { eduLevel: 'diploma', stream: 'science', totalExpenses: 200000, parentContrib: 50000, termAhead: true, bpmYears: 3, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true };
  assert.equal(checkPolicy({ ...diploma, lastResultPct: 60 }).effectiveMaxGrant, 50000);
  assert.equal(checkPolicy({ ...diploma, lastResultPct: 85, last3YearPcts: threeAbove80, fatherMonthlyIncome: 20000, ownsFourWheeler: false }).effectiveMaxGrant, 75000);
  assert.equal(checkPolicy({ ...diploma, eduLevel: 'graduation', stream: 'science', parentContrib: 75000, lastResultPct: 85, last3YearPcts: threeAbove80, fatherMonthlyIncome: 20000, ownsFourWheeler: false }).effectiveMaxGrant, 150000);
  // Rule 7B(i): 25% of total educational expenses, including costs not counted and before other scholarships
  const short = { eduLevel: 'graduation', totalExpenses: 100000, otherScholarship: 50000, parentContrib: 20000, termAhead: true, bpmYears: 3, fatherMonthlyIncome: 90000, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true };
  assert.equal(checkPolicy(short).eligible, false); // 20,000 is less than 25% of 1,00,000 (25,000)
  assert.equal(checkPolicy({ ...short, parentContrib: 25000 }).eligible, true);
  // Rule 14: in a special case the committee may let the family off the parent's share, in a big city too (policy document)
  const specialShort = { eduLevel: 'graduation', totalExpenses: 100000, parentContrib: 5000, fatherMonthlyIncome: 20000, isMetroCity: true, ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true, termAhead: true, bpmYears: 3 };
  const waived = checkPolicy(specialShort);
  assert.equal(waived.eligible, true);
  assert.ok(waived.warnings.some((w) => /committee may let you off/i.test(w)));
  // Not a special case: refused anywhere
  assert.equal(checkPolicy({ ...specialShort, fatherMonthlyIncome: 90000 }).eligible, false);
});

test('the policy checklist: no community certificate, private tuition receipts only in Std 9-12 with tuition, loans need the bank statement', () => {
  const docs = (body) => checkPolicy(body).documents;
  assert.ok(!docs({ eduLevel: 'graduation' }).some((d) => /community/i.test(d)));
  assert.ok(docs({ eduLevel: 'graduation' }).includes('College Fees Receipt'));
  assert.ok(!docs({ eduLevel: 'std1to8', currentStd: 3, tuitionFees: 5000, totalExpenses: 20000, eligibleExpenses: 20000 }).includes('Private Tuition Receipts'));
  assert.ok(!docs({ eduLevel: 'std1to8', currentStd: 6, tuitionFees: 5000, totalExpenses: 20000, eligibleExpenses: 20000 }).includes('Private Tuition Receipts'));
  assert.ok(!docs({ eduLevel: 'std1to8', currentStd: 6, totalExpenses: 20000 }).includes('Private Tuition Receipts'));
  assert.ok(docs({ eduLevel: 'std9to12', tuitionFees: 5000, totalExpenses: 20000 }).includes('Private Tuition Receipts'));
  assert.ok(!docs({ eduLevel: 'std9to12' }).some((d) => /tuition/i.test(d)));
  const pg = docs({ eduLevel: 'pg' });
  for (const d of ['Bank Statement (6 months)', 'Parent Contribution Declaration', 'Last 3 Year Marksheets', 'Post-dated Cheques (36)']) assert.ok(pg.includes(d), d);
});

// ── The staff side ──────────────────────────────────────────────

const review = (userId, appId, body) => call('POST', `/api/officer/applications/${appId}/review`, { headers: asUser(userId), body });

test('each role sees only what is waiting for it, never its own household, oldest first', async () => {
  const ids = async (user) => (await call('GET', '/api/officer/queue', { headers: asUser(user) })).json.applications.map((a) => a.AppID);
  assert.deepEqual(await ids(3), [5]); // Verifier: Document check (app 6 is their own household's)
  assert.deepEqual(await ids(4), [12]); // Committee: Committee review
  assert.deepEqual((await ids(5)).sort(), [13, 14]); // Trustee: Financial approval, and approved ones waiting for payment
  assert.deepEqual((await ids(6)).sort((a, b) => a - b), [5, 6, 7, 12, 13, 14]); // Admin sees everything open (but app 4 is with the family)
});

test('the queue shows less to the Verifier, and never the family income', async () => {
  const forVerifier = (await call('GET', '/api/officer/queue', { headers: asUser(3) })).json.applications[0];
  assert.equal(forVerifier.Eligibility, undefined);
  assert.equal(forVerifier.CourseName, undefined);
  const forCommittee = (await call('GET', '/api/officer/queue', { headers: asUser(4) })).json.applications[0];
  assert.equal(forCommittee.Eligibility.eligible, true);
  for (const item of [forVerifier, forCommittee]) assert.equal(JSON.stringify(item).includes('123456'), false);
  assert.equal(forCommittee.WaitingFor, 'Committee');
  assert.ok(forCommittee.WaitingDays >= 3);
});

test('the queue carries only what the list shows; the working, costs and answers come when one is opened', async () => {
  const item = (await call('GET', '/api/officer/queue', { headers: asUser(4) })).json.applications.find((a) => a.AppID === 12);
  // What the list, its filters, sorts and search use is there
  for (const key of ['AppID', 'ApplicantName', 'Category', 'AmountRequested', 'Status', 'CurrentStep', 'WaitingDays', 'Hold', 'DocsRequired']) {
    assert.ok(key in item, key);
  }
  assert.deepEqual(Object.keys(item.Eligibility).sort(), ['eligible', 'specialCase']);
  // The rest of the review details are not
  for (const key of ['About', 'Costs']) assert.equal(item[key], undefined, key);
  // Opening the application still gives them
  const opened = (await call('GET', '/api/officer/applications/12', { headers: asUser(4) })).json.application;
  assert.ok(opened.Costs && opened.About && opened.Eligibility.Calculation);
});

test('a staff member can open an application only at their own role, and is told if they can act', async () => {
  const mine = (await call('GET', '/api/officer/applications/5', { headers: asUser(3) })).json;
  assert.equal(mine.canAct, true);
  assert.equal(mine.waitingFor, 'Verifier');
  const other = (await call('GET', '/api/officer/applications/5', { headers: asUser(4) })).json;
  assert.equal(other.canAct, false); // the committee can look, but it is the Verifier's turn
  assert.equal((await call('GET', '/api/officer/applications/5', { headers: asUser(1) })).status, 403);
});

test('the Verifier checks each document, and says what is wrong when one is not good enough', async () => {
  docStore.push({ DocID: 700, AppID: 5, FamilyID: 'FAM-B', DocType: 'Income Certificate', FileName: 'a.pdf', Status: 'Uploaded' });
  const patch = (user, body) => call('PATCH', '/api/applications/5/documents/700', { headers: asUser(user), body });
  assert.equal((await patch(3, { status: 'Needs another look' })).status, 400); // a note is needed
  assert.equal((await patch(3, { status: 'Maybe' })).status, 400);
  const bad = await patch(3, { status: 'Needs another look', note: 'The photo is blurred.' });
  assert.equal(bad.status, 200);
  assert.equal(docStore[0].Note, 'The photo is blurred.');
  const ok = await patch(3, { status: 'Accepted' });
  assert.equal(ok.json.document.Status, 'Accepted');
  assert.equal(docStore[0].Note, '');
  // not the family, not another family, not the Administrator, and not the staff member's own household
  assert.equal((await patch(2, { status: 'Accepted' })).status, 403);
  assert.equal((await call('PATCH', '/api/applications/5/documents/700', { headers: asUser(1), body: { status: 'Accepted' } })).status, 404);
  assert.equal((await patch(6, { status: 'Accepted' })).status, 403);
  assert.equal((await call('PATCH', '/api/applications/6/documents/700', { headers: asUser(3), body: { status: 'Accepted' } })).status, 403);
});

test('the Verifier cannot pass an application on until every document is accepted', async () => {
  const blocked = await review(3, 5, { action: 'approve' });
  assert.equal(blocked.status, 400);
  assert.match(blocked.json.message, /accept every document/);
  docStore.push({ DocID: 701, AppID: 5, FamilyID: 'FAM-B', DocType: 'Income Certificate', FileName: 'a.pdf', Status: 'Uploaded' });
  assert.equal((await review(3, 5, { action: 'approve' })).status, 400); // uploaded, but not accepted yet
  docStore[0].Status = 'Accepted';
  const passed = await review(3, 5, { action: 'approve' });
  assert.equal(passed.status, 200);
  assert.equal(passed.json.application.CurrentStep, 2);
  assert.equal(passed.json.application.Status, 'In Review');
  assert.equal(passed.json.application.History.at(-1).ByRole, 'Verifier');
  assert.equal(passed.json.application.History.at(-1).Action, 'approved');
});

test('each stage can be decided only by its own role', async () => {
  assert.equal((await review(4, 5, { action: 'approve' })).status, 403); // Committee at Document check
  assert.equal((await review(3, 12, { action: 'approve' })).status, 403); // Verifier at Committee review
  assert.equal((await review(4, 13, { action: 'approve' })).status, 403); // Committee at Financial approval
  assert.equal((await review(6, 12, { action: 'approve' })).status, 403); // the Administrator does not decide
  assert.equal((await review(3, 14, { action: 'approve' })).status, 403);
  assert.equal((await review(5, 14, { action: 'approve' })).status, 409); // approved: waiting for payment, not for approval
});

test('with no approval limit set, the committee passes every amount to the Trustee', async () => {
  const r = await review(4, 12, { action: 'approve', approvedAmount: 40000 });
  assert.equal(r.status, 200);
  assert.equal(r.json.application.CurrentStep, 3);
  assert.equal(r.json.application.Status, 'In Review');
  assert.equal(r.json.application.ApprovedAmount, 40000);
});

test('when the committee is within the approval limit, its approval is final', async () => {
  settingsStore.approvalThreshold = 50000;
  const r = await review(4, 12, { action: 'approve', approvedAmount: 40000 });
  assert.equal(r.json.application.CurrentStep, 4);
  assert.equal(r.json.application.Status, 'Approved');
});

test('above the approval limit, the Trustee decides', async () => {
  settingsStore.approvalThreshold = 30000;
  const r = await review(4, 12, { action: 'approve', approvedAmount: 40000 });
  assert.equal(r.json.application.CurrentStep, 3);
  const final = await review(5, 13, { action: 'approve', approvedAmount: 40000 });
  assert.equal(final.json.application.Status, 'Approved');
  assert.equal(final.json.application.CurrentStep, 4);
});

// ── The yearly budget (spec R32–R34) and the same student applying twice (R17) ──
const { currentAcademicYear } = require('../budget');
const thisYear = currentAcademicYear();
const inThisYear = () => allApps.forEach((a) => { a.AcademicYear = thisYear; });

test('only an Administrator sets the yearly budget, for this year or the next, and it is logged', async () => {
  const empty = await call('GET', '/api/admin/settings', { headers: asUser(6) });
  assert.deepEqual(empty.json.settings.budget.amounts, {}); // no default until the Mandal decides
  assert.equal(empty.json.settings.budget.years[0], thisYear);
  for (const user of [1, 3, 4, 5]) {
    assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(user), body: { budget: { year: thisYear, scholarship: 1 } } })).status, 403);
  }
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { budget: { year: '2001-02', scholarship: 1 } } })).status, 400);
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { budget: { year: thisYear, scholarship: -5 } } })).status, 400);
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { budget: { year: thisYear, loan: 'lots' } } })).status, 400);
  const set = await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { budget: { year: thisYear, scholarship: 500000, loan: '' } } });
  assert.equal(set.status, 200);
  assert.deepEqual(set.json.settings.budget.amounts[thisYear], { scholarship: 500000 });
  assert.ok(auditStore.some((e) => e.Action === 'setting changed' && e.Target === 'budget' && e.ByMemberID === 6));
  // Clearing both amounts removes the year again
  await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { budget: { year: thisYear, scholarship: '', loan: '' } } });
  assert.deepEqual(settingsStore.budget, {});
});

test('a final approval over the remaining budget is warned about, and can still be approved', async () => {
  inThisYear();
  // No budget set: nothing to compare, no warning
  const free = await review(5, 13, { action: 'approve', approvedAmount: 40000 });
  assert.equal(free.status, 200);
  assert.equal(free.json.application.History.at(-1).OverBudget, undefined);
  // 50,000 budget; application 14 already has 40,000 approved and not paid, so 10,000 is left
  allApps.find((a) => a.AppID === 13).Status = 'In Review';
  Object.assign(allApps.find((a) => a.AppID === 13), { CurrentStep: 3, HeldBy: 5, HeldByName: 'Tara Trustee' });
  settingsStore.budget = { [thisYear]: { scholarship: 50000 } };
  const warned = await review(5, 13, { action: 'approve', approvedAmount: 40000 });
  assert.equal(warned.status, 409);
  assert.equal(warned.json.code, 'OVER_BUDGET');
  assert.equal(allApps.find((a) => a.AppID === 13).Status, 'In Review'); // nothing changed yet
  const anyway = await review(5, 13, { action: 'approve', approvedAmount: 40000, overBudget: true });
  assert.equal(anyway.status, 200);
  assert.equal(anyway.json.application.Status, 'Approved');
  assert.equal(anyway.json.application.History.at(-1).OverBudget, true); // recorded
  // Within the budget: no warning
  settingsStore.budget = { [thisYear]: { scholarship: 1000000 } };
  allApps.find((a) => a.AppID === 12).AcademicYear = thisYear;
  settingsStore.approvalThreshold = 50000; // the committee's approval is final, so the committee is warned too
  assert.equal((await review(4, 12, { action: 'approve', approvedAmount: 40000 })).status, 200);
});

test('the committee is warned without being shown the budget, and the loan budget is separate', async () => {
  inThisYear();
  settingsStore.approvalThreshold = 50000;
  settingsStore.budget = { [thisYear]: { scholarship: 1000, loan: 9999999 } };
  const warned = await review(4, 12, { action: 'approve', approvedAmount: 40000 });
  assert.equal(warned.status, 409);
  assert.equal(/\d/.test(warned.json.message), false); // no figures in the warning
  const view = await call('GET', '/api/officer/applications/12', { headers: asUser(4) });
  assert.equal('BudgetLeft' in view.json.application, false);
  // A loan only counts against the loan budget
  allApps.find((a) => a.AppID === 12).Category = 'Education Loan';
  assert.equal((await review(4, 12, { action: 'approve', approvedAmount: 40000 })).status, 200);
});

test('the Trustee and the Administrator see what is left of the budget; the Verifier and committee do not', async () => {
  inThisYear();
  settingsStore.budget = { [thisYear]: { scholarship: 100000 } };
  const trustee = await call('GET', '/api/officer/applications/13', { headers: asUser(5) });
  assert.equal(trustee.json.application.BudgetLeft, 60000); // 100,000 less the 40,000 approved on application 14
  assert.equal((await call('GET', '/api/officer/applications/13', { headers: asUser(6) })).json.application.BudgetLeft, 60000);
  assert.equal('BudgetLeft' in (await call('GET', '/api/officer/applications/5', { headers: asUser(3) })).json.application, false);
  // Not set: shown as not set, never as a made-up figure
  settingsStore.budget = {};
  assert.equal((await call('GET', '/api/officer/applications/13', { headers: asUser(5) })).json.application.BudgetLeft, null);
});

test('the Overview shows this year\'s budget: set, committed, paid and left', async () => {
  inThisYear();
  settingsStore.budget = { [thisYear]: { scholarship: 100000 } };
  allApps.push({ ...allApps.find((a) => a.AppID === 14), AppID: 99, Category: 'Education Loan', ApprovedAmount: 5000, PaidAmount: 0 });
  allApps.push({ ...allApps.find((a) => a.AppID === 14), AppID: 98, AcademicYear: '2001-02', ApprovedAmount: 77777 }); // another year
  const r = await call('GET', '/api/officer/overview', { headers: asUser(5) });
  assert.deepEqual(r.json.budget.scholarship, { budget: 100000, committed: 40000, paid: 0, remaining: 60000 });
  assert.deepEqual(r.json.budget.loan, { budget: null, committed: 5000, paid: 0, remaining: null });
  assert.equal(r.json.budget.year, thisYear);
});

test('the Verifier is told when the same student has another application going, and nothing is blocked', async () => {
  inThisYear();
  allApps.forEach((a) => { a.StudentID = a.AppID === 5 ? 20 : 99; }); // the other test applications are for someone else
  const second = { ...allApps.find((a) => a.AppID === 5), AppID: 50, AppUID: 'APP-50', StudentID: 20, Status: 'In Review', CurrentStep: 2 };
  const loan = { ...second, AppID: 51, AppUID: 'APP-51', Category: 'Education Loan' }; // another kind of support
  const lastYear = { ...second, AppID: 52, AppUID: 'APP-52', AcademicYear: '2001-02' }; // another year
  const finished = { ...second, AppID: 53, AppUID: 'APP-53', Status: 'Rejected' }; // no longer going
  const otherChild = { ...second, AppID: 54, AppUID: 'APP-54', StudentID: 21 }; // another student
  allApps.push(second, loan, lastYear, finished, otherChild);
  const r = await call('GET', '/api/officer/applications/5', { headers: asUser(3) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.application.SameStudent.map((a) => a.AppUID), ['APP-50']);
  // Only the Verifier is told (spec R17)
  assert.equal('SameStudent' in (await call('GET', '/api/officer/applications/12', { headers: asUser(4) })).json.application, false);
  // Nothing is blocked: the Verifier can still pass it on
  docStore.push(...['Income Certificate'].map((DocType, i) => ({ DocID: 900 + i, AppID: 5, FamilyID: 'FAM-B', DocType, Status: 'Accepted' })));
  const passed = await review(3, 5, { action: 'approve' });
  assert.equal(passed.status, 200);
  assert.equal(passed.json.application.CurrentStep, 2);
});

test('only an Administrator sets the days for each stage, 1 to 365 or not set, and it is logged', async () => {
  assert.deepEqual((await call('GET', '/api/admin/settings', { headers: asUser(6) })).json.settings.stageDays, {}); // no defaults
  for (const user of [1, 3, 4, 5]) {
    assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(user), body: { stageDays: { 1: 7 } } })).status, 403);
  }
  for (const bad of [{ 1: 0 }, { 2: 366 }, { 3: 2.5 }, { 4: 'week' }, [7], 'x']) {
    assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { stageDays: bad } })).status, 400, JSON.stringify(bad));
  }
  const set = await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { stageDays: { 1: 7, 2: '14', 3: '', 9: 5 } } });
  assert.equal(set.status, 200);
  assert.deepEqual(set.json.settings.stageDays, { 1: 7, 2: 14 }); // empty and unknown stages are left out
  assert.ok(auditStore.some((e) => e.Action === 'setting changed' && e.Target === 'stageDays'));
});

test('an application past its stage\'s days is flagged overdue in the queue, counted from when it reached the stage', async () => {
  const app = allApps.find((a) => a.AppID === 5); // waiting at Document check
  app.SubmittedDate = new Date(Date.now() - 20 * 86400000);
  app.History = [{ At: new Date(Date.now() - 9 * 86400000), Action: 'sent in again' }];
  const row = async () => (await call('GET', '/api/officer/queue', { headers: asUser(3) })).json.applications.find((a) => a.AppID === 5);
  // No number set: never overdue
  let r = await row();
  assert.equal(r.StageDays, 9); // from when it was sent in again, not the first sending
  assert.equal(r.StageLimit, null);
  assert.equal(r.Overdue, false);
  settingsStore.stageDays = { 1: 10 };
  assert.equal((await row()).Overdue, false);
  settingsStore.stageDays = { 1: 7 };
  r = await row();
  assert.equal(r.Overdue, true);
  assert.equal(r.StageLimit, 7);
  // The Overview counts it
  assert.equal((await call('GET', '/api/officer/overview', { headers: asUser(5) })).json.applications.overdue, 1);
  // With the family for corrections, it is not the office's delay
  app.Status = 'Returned for corrections';
  assert.equal((await call('GET', '/api/officer/overview', { headers: asUser(5) })).json.applications.overdue, 0);
});

test('the amount cannot be more than was asked, and an amount cut needs a reason', async () => {
  assert.equal((await review(4, 12, { action: 'approve', approvedAmount: 40001 })).status, 400);
  assert.equal((await review(4, 12, { action: 'approve', approvedAmount: 0 })).status, 400);
  const noReason = await review(4, 12, { action: 'approve', approvedAmount: 30000 });
  assert.equal(noReason.status, 400);
  assert.match(noReason.json.message, /reason/);
  const withReason = await review(4, 12, { action: 'approve', approvedAmount: 30000, remarks: 'The fees are lower than stated.' });
  assert.equal(withReason.status, 200);
  assert.equal(withReason.json.application.ApprovedAmount, 30000);
});

test('not approving needs a reason the family can read, and is recorded', async () => {
  const r = await review(4, 12, { action: 'reject', remarks: 'Does not meet the policy.' });
  assert.equal(r.status, 200);
  assert.equal(r.json.application.Status, 'Rejected');
  assert.equal(r.json.application.Remarks, 'Does not meet the policy.');
  const last = r.json.application.History.at(-1);
  assert.equal(last.Action, 'not approved');
  assert.equal(last.By, 'Carl Committee');
});

// ── Administrators ──────────────────────────────────────────────

test('only an Administrator can see people, give roles or change settings', async () => {
  for (const user of [1, 3, 4, 5]) {
    assert.equal((await call('GET', '/api/admin/members', { headers: asUser(user) })).status, 403);
    assert.equal((await call('PUT', '/api/admin/members/1/role', { headers: asUser(user), body: { role: 'Admin' } })).status, 403);
    assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(user), body: { approvalThreshold: 1 } })).status, 403);
  }
  assert.equal((await call('GET', '/api/admin/members')).status, 401);
  // Like the database: every staff role, including the four named ones, and the Registration helper are listed as staff
  // (spec §4.7); families are everyone else
  const STAFF = [...STAFF_ROLES, 'Registration helper'];
  MEMBERS.push({ MemberID: 8, Name: 'Hema Helper', FamilyID: 'FAM-H', Role: 'Registration helper', Email: 'hema@example.com', IsDemo: false, save: async () => {} });
  const kindRows = (q) => MEMBERS.filter((m) => (q.Role?.$in ? q.Role.$in.includes(m.Role) : q.Role?.$nin ? !q.Role.$nin.includes(m.Role) : true));
  mock.method(Member, 'find', (q) => ({ sort: () => ({ skip: (n) => ({ limit: async (m) => kindRows(q).slice(n, n + m) }) }) }));
  mock.method(Member, 'countDocuments', async (q) => kindRows(q).length);
  const list = await call('GET', '/api/admin/members', { headers: asUser(6) });
  assert.equal(list.status, 200);
  assert.equal(list.json.members.length, MEMBERS.length);
  assert.equal(list.json.members[0].save, undefined);
  const staffCount = MEMBERS.filter((m) => STAFF.includes(m.Role)).length;
  assert.deepEqual(list.json.counts, { staff: staffCount, family: MEMBERS.length - staffCount });
  // Only staff, or only families
  const staff = (await call('GET', '/api/admin/members?kind=staff', { headers: asUser(6) })).json;
  assert.ok(staff.members.length > 0 && staff.members.every((m) => STAFF.includes(m.Role)));
  assert.ok(staff.members.some((m) => m.Role === 'Registration helper'));
  assert.equal(staff.matching, staffCount);
  const families = (await call('GET', '/api/admin/members?kind=family', { headers: asUser(6) })).json;
  assert.ok(families.members.every((m) => !STAFF.includes(m.Role)));
  // 10 a page: a second page starts after the first ten; a nonsense page is the first
  const many = Array.from({ length: 23 }, (_, i) => ({ MemberID: 100 + i, Name: `Family ${i}`, FamilyID: `FAM-${i}`, Role: 'Member' }));
  MEMBERS.push(...many);
  try {
    const one = (await call('GET', '/api/admin/members?kind=family', { headers: asUser(6) })).json;
    assert.equal(one.members.length, 10);
    assert.equal(one.pages, Math.ceil(one.matching / 10));
    const two = (await call('GET', '/api/admin/members?kind=family&page=2', { headers: asUser(6) })).json;
    assert.equal(two.page, 2);
    assert.notEqual(two.members[0].MemberID, one.members[0].MemberID);
    assert.equal((await call('GET', '/api/admin/members?kind=family&page=-4', { headers: asUser(6) })).json.page, 1);
  } finally { MEMBERS.splice(MEMBERS.length - many.length); }
});

test('an Administrator gives a role, it is recorded, and nobody changes their own', async () => {
  const given = await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Verifier' } });
  assert.equal(given.status, 200);
  assert.equal(given.json.member.Role, 'Verifier');
  assert.equal(auditStore.length, 1);
  assert.deepEqual(auditStore[0].Detail, { from: 'Member', to: 'Verifier' });
  assert.equal(auditStore[0].ByMemberID, 6);
  MEMBERS.find((m) => m.MemberID === 2).Role = 'Member'; // put the shared test person back

  assert.equal((await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Superuser' } })).status, 400);
  assert.equal((await call('PUT', '/api/admin/members/6/role', { headers: asUser(6), body: { role: 'Member' } })).status, 400);
  assert.equal((await call('PUT', '/api/admin/members/999/role', { headers: asUser(6), body: { role: 'Member' } })).status, 404);
});

test('nobody gets a staff role until a Verifier has accepted their family, except Administrator; taking a role away is always allowed', async () => {
  const bharat = MEMBERS.find((m) => m.MemberID === 2);
  try {
    for (const status of [undefined, 'Draft', 'Pending', 'Not accepted']) {
      if (status) households['FAM-B'] = { FamilyID: 'FAM-B', Status: status }; else delete households['FAM-B'];
      resetLimits(); // this test checks role rules, not the separate rate-limit rule
      for (const role of STAFF_ROLES.filter((r) => r !== 'Admin')) {
        const r = await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role } });
        assert.equal(r.status, 400, `${role} with a family that is ${status || 'not registered'}`);
        assert.match(r.json.message, /family has not been accepted by a Verifier yet/);
      }
    }
    assert.equal(bharat.Role, 'Member');
    // The Administrator role is given at once, whatever the family's state (owner, 26 Dec 2026)
    households['FAM-B'] = { FamilyID: 'FAM-B', Status: 'Pending' };
    const admin = await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Admin' } });
    assert.equal(admin.status, 200, admin.json?.message);
    assert.equal(bharat.Role, 'Admin');
    delete households['FAM-B'];
    assert.equal((await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Member' } })).status, 200);
    assert.equal((await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Admin' } })).status, 200); // no family at all
    bharat.Role = 'Member';
    households['FAM-B'] = { FamilyID: 'FAM-B', Status: 'Accepted' };
    assert.equal((await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Committee' } })).status, 200);
    // Taken away again even after the family is no longer accepted
    households['FAM-B'].Status = 'Not accepted';
    assert.equal((await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Member' } })).status, 200);
  } finally { bharat.Role = 'Member'; }
});

test('the approval limit is set by an Administrator and checked', async () => {
  assert.equal((await call('GET', '/api/admin/settings', { headers: asUser(6) })).json.settings.approvalThreshold, null);
  const set = await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { approvalThreshold: 50000 } });
  assert.equal(set.json.settings.approvalThreshold, 50000);
  assert.equal((await call('GET', '/api/admin/settings', { headers: asUser(6) })).json.settings.approvalThreshold, 50000);
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { approvalThreshold: -5 } })).status, 400);
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { approvalThreshold: 'lots' } })).status, 400);
  const cleared = await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { approvalThreshold: null } });
  assert.equal(cleared.json.settings.approvalThreshold, null);
  assert.equal(auditStore.length, 2);
});

// ── Correcting the answers while an application is returned ─────

const goodAnswers = {
  eduLevel: 'std9to12', currentStd: 11, lastResultPct: 85, totalExpenses: 30000, eligibleExpenses: 30000,
  fatherMonthlyIncome: 30000, termAhead: true, bpmYears: 3, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true,
  reason: 'To pay the school fees.',
};

test('while returned, the family can correct the answers; the result and the document list are worked out again', async () => {
  const r = await call('PUT', '/api/applications/4/answers', {
    headers: asUser(1),
    body: { category: 'Scholarship', answers: goodAnswers, requestedAmount: 20000, courseName: 'Class 11', institutionName: 'New School', studentId: 20 },
  });
  assert.equal(r.status, 200);
  const saved = r.json.application;
  assert.equal(saved.AmountRequested, 30000); // a scholarship asks for the costs still to be covered
  assert.equal(saved.InstitutionName, 'New School');
  assert.equal(saved.StudentID, 10); // the student cannot be changed
  assert.equal(saved.Details.result.documents.length, 8); // the rulebook's list for Std 9-12, with the bank account details
  assert.equal(saved.Details.answers.totalExpenses, 30000);
});

test('only the family can correct the answers, only while returned, and the amount is still checked', async () => {
  const body = { category: 'Scholarship', answers: goodAnswers };
  assert.equal((await call('PUT', '/api/applications/7/answers', { headers: asUser(1), body })).status, 409); // submitted: locked
  assert.equal((await call('PUT', '/api/applications/4/answers', { headers: asUser(2), body })).status, 404);
  assert.equal((await call('PUT', '/api/applications/4/answers', { headers: asUser(3), body })).status, 404);
  assert.equal((await call('PUT', '/api/applications/4/answers')).status, 401);
  assert.equal((await call('PUT', '/api/applications/4/answers', { headers: asUser(1), body: { category: 'Scholarship', answers: { eduLevel: 'std9to12' } } })).status, 400);
});

test('the Verifier gets the reasons the family was given, never the Committee or Trustee notes', async () => {
  const app = allApps.find((a) => a.AppID === 5);
  const keep = ['Status', 'CurrentStep', 'History', 'Remarks', 'CommitteeRemarks', 'TrusteeRemarks', 'HeldBy'];
  const before = Object.fromEntries(keep.map((k) => [k, app[k]]));
  try {
    Object.assign(app, {
      Status: 'Submitted', CurrentStep: 1, HeldBy: null,
      Remarks: 'PRIVATE trustee note', CommitteeRemarks: 'PRIVATE committee note', TrusteeRemarks: 'PRIVATE trustee note',
      History: [
        { ByRole: 'Family', Action: 'submitted', To: 'Submitted' },
        { ByRole: 'Committee', Action: 'sent back', Comment: 'Please add the fee receipt.' },
        { ByRole: 'Committee', Action: 'approved', Comment: 'PRIVATE committee note' },
        { ByRole: 'Trustee', Action: 'returned to committee', Comment: 'PRIVATE trustee note' },
      ],
    });
    const verifier = await call('GET', '/api/officer/applications/5', { headers: asUser(3) });
    assert.equal(verifier.status, 200);
    assert.equal(JSON.stringify(verifier.json).includes('PRIVATE'), false);
    assert.equal(verifier.json.history[1].Comment, 'Please add the fee receipt.'); // what the family was told stays
    const queue = await call('GET', '/api/officer/queue', { headers: asUser(3) });
    assert.ok(queue.json.applications.some((a) => a.AppID === 5));
    assert.equal(JSON.stringify(queue.json).includes('PRIVATE'), false);
    // The Committee still sees every note
    const committee = await call('GET', '/api/officer/applications/5', { headers: asUser(4) });
    assert.equal(committee.json.application.CommitteeRemarks, 'PRIVATE committee note');
    assert.equal(committee.json.history[2].Comment, 'PRIVATE committee note');
    // When the latest note is a reason given to the family, the Verifier gets it
    app.History = [...app.History, { ByRole: 'Committee', Action: 'sent back', Comment: 'The marksheet is unclear.' }];
    app.Remarks = 'The marksheet is unclear.';
    assert.equal((await call('GET', '/api/officer/applications/5', { headers: asUser(3) })).json.application.Remarks, 'The marksheet is unclear.');
  } finally {
    Object.assign(app, before);
  }
});

test('after a correction, staff see what the family changed, only in what their role may see', async () => {
  const app = allApps.find((a) => a.AppID === 5);
  Object.assign(app, { Status: 'Returned for corrections', CourseName: 'Class 10', InstitutionName: 'Old School', HeldBy: null });
  const fix = (body) => call('PUT', '/api/applications/5/answers', { headers: asUser(2), body: { category: 'Scholarship', ...body } });
  const first = await fix({ answers: { ...goodAnswers, fatherMonthlyIncome: 99999 }, requestedAmount: 20000, courseName: 'Class 11', institutionName: 'Old School' });
  assert.equal(first.status, 200);
  assert.equal('Previous' in first.json.application, false); // the family's page does not get the old copy
  assert.equal(app.Previous.AmountRequested, 1000); // what was sent in
  // A second change before sending it again keeps comparing with what was sent in
  await fix({ answers: { ...goodAnswers, fatherMonthlyIncome: 99999, totalExpenses: 35000, eligibleExpenses: 35000 }, requestedAmount: 25000, courseName: 'Class 11', institutionName: 'Old School' });
  assert.equal(app.Previous.AmountRequested, 1000);

  // Sent in again, at the Verifier: only what the Verifier sees (the amount), never the answers
  Object.assign(app, { Status: 'Submitted', CurrentStep: 1 });
  const verifier = await call('GET', '/api/officer/applications/5', { headers: asUser(3) });
  assert.deepEqual(verifier.json.application.Changes.map((c) => c.label), ['Amount asked']);
  assert.deepEqual(verifier.json.application.Changes[0], { label: 'Amount asked', from: 1000, to: 35000, kind: 'money' }); // the new costs
  // With the committee: the course and the costs too, and never the income (before or after)
  Object.assign(app, { Status: 'In Review', CurrentStep: 2 });
  const committee = await call('GET', '/api/officer/applications/5', { headers: asUser(4) });
  const labels = committee.json.application.Changes.map((c) => c.label);
  assert.ok(labels.includes('Course') && labels.includes('Total costs') && labels.includes('Amount asked'));
  assert.equal(labels.includes('School or college'), false); // unchanged
  const text = JSON.stringify(committee.json);
  assert.equal(text.includes('99999') || text.includes('123456'), false);
  // The family's own data download has the answers as first sent
  privacyStore();
  const mine = await call('GET', '/api/family/my-data', { headers: asUser(2) });
  assert.equal(mine.json.data.applications.find((a) => a.AppID === 5).AnswersBeforeCorrection.fatherMonthlyIncome, 123456);

  // Sending it back again starts a new comparison
  Object.assign(app, { HeldBy: 4, HeldByName: 'Carl Committee' });
  assert.equal((await review(4, 5, { action: 'return', remarks: 'Please add the fee receipt.' })).status, 200);
  assert.equal(app.Previous, null);
});

test('an application never corrected shows no changes', async () => {
  const r = await call('GET', '/api/officer/applications/12', { headers: asUser(4) });
  assert.equal(r.json.application.Changes, null);
});

// ── The test sign-in (development only) ─────────────────────────

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const devLogin = (memberId) => call('POST', '/api/auth/dev-login', { headers: JSON_HEADERS, body: { memberId } });

test('the test sign-in is off unless it is turned on, and never works in production', async () => {
  assert.equal((await call('GET', '/api/auth/dev-accounts')).status, 404);
  assert.equal((await devLogin(1)).status, 404);

  const before = process.env.NODE_ENV;
  process.env.DEV_LOGIN = 'true';
  process.env.NODE_ENV = 'production';
  try {
    assert.equal((await call('GET', '/api/auth/dev-accounts')).status, 404);
    assert.equal((await devLogin(1)).status, 404);
  } finally {
    process.env.NODE_ENV = before;
    delete process.env.DEV_LOGIN;
  }
});

test('the server refuses to start with a missing, short or example sign-in key, or the test sign-in in production', () => {
  const { configProblem, EXAMPLE_SECRET } = require('../configCheck');
  const good = { JWT_SECRET: 'a'.repeat(20) + '9f8e7d6c5b4a39281706', GOOGLE_CLIENT_ID: 'x.apps.googleusercontent.com', NODE_ENV: 'production' };
  assert.equal(configProblem(good), null);
  assert.match(configProblem({ ...good, JWT_SECRET: '' }), /missing or too short/);
  assert.match(configProblem({ ...good, JWT_SECRET: 'short' }), /missing or too short/);
  // The example from .env.example is public: anyone could make a sign-in for any account with it
  assert.match(configProblem({ ...good, JWT_SECRET: EXAMPLE_SECRET }), /example/);
  assert.match(configProblem({ ...good, JWT_SECRET: 'please-change-this-before-going-live-1234567890' }), /example/);
  assert.match(configProblem({ ...good, GOOGLE_CLIENT_ID: '' }), /GOOGLE_CLIENT_ID/);
  assert.match(configProblem({ ...good, DEV_LOGIN: 'true' }), /DEV_LOGIN/);
  assert.equal(configProblem({ ...good, DEV_LOGIN: 'true', NODE_ENV: 'development' }), null);
  // .env.example itself no longer holds a key that would work
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '.env.example'), 'utf8'), /^JWT_SECRET=$/m);
});

test('with the test sign-in on, only test accounts can be listed and used', async () => {
  testAccounts();
  process.env.DEV_LOGIN = 'true';
  try {
    const list = await call('GET', '/api/auth/dev-accounts');
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.accounts.map((a) => a.MemberID), [1, 3, 6]);
    assert.equal(JSON.stringify(list.json).includes('@example.com'), false); // no email addresses are listed

    // a real person cannot be signed in this way, nor can someone who does not exist, nor odd input
    assert.equal((await devLogin(2)).status, 404);
    assert.equal((await devLogin(999)).status, 404);
    assert.equal((await devLogin('abc')).status, 404);
    assert.equal((await devLogin(undefined)).status, 404);
    assert.equal((await devLogin({ $ne: 0 })).status, 404);
  } finally {
    delete process.env.DEV_LOGIN;
  }
});

test('a test sign-in gives the same session as Google, so the permission rules still apply', async () => {
  testAccounts();
  process.env.DEV_LOGIN = 'true';
  try {
    const family = await devLogin(1);
    assert.equal(family.status, 200);
    assert.equal(family.json.user.IsDemo, true);
    const asFamily = { Authorization: `Bearer ${family.json.token}` };
    assert.equal((await call('GET', '/api/family/FAM-A', { headers: asFamily })).status, 200);
    assert.equal((await call('GET', '/api/family/FAM-B', { headers: asFamily })).status, 403); // not another family's
    assert.equal((await call('GET', '/api/officer/queue', { headers: asFamily })).status, 403); // not staff
    assert.equal((await call('GET', '/api/admin/members', { headers: asFamily })).status, 403);

    const verifier = await devLogin(3);
    const asVerifier = { Authorization: `Bearer ${verifier.json.token}` };
    assert.equal((await call('GET', '/api/officer/queue', { headers: asVerifier })).status, 200);
    assert.equal((await call('GET', '/api/admin/members', { headers: asVerifier })).status, 403); // a Verifier is not an Administrator
  } finally {
    delete process.env.DEV_LOGIN;
  }
});

test('the reviewer is told how many applications are waiting, and for how long', async () => {
  const summary = async (user) => (await call('GET', '/api/officer/summary', { headers: asUser(user) })).json;
  const verifier = await summary(3);
  assert.equal(verifier.waiting, 1); // app 5; the Verifier's own household's app 6 is not counted
  assert.equal(verifier.canDecide, true);
  assert.ok(verifier.oldestWaitingDays >= 3);
  assert.equal((await summary(4)).waiting, 1);
  const trustee = await summary(5);
  assert.equal(trustee.waiting, 2); // one to approve, one approved and waiting for payment
  assert.equal(trustee.forPayment, 1);
  const admin = await summary(6);
  assert.equal(admin.canDecide, false); // an Administrator sees what is open, but does not decide
  assert.ok(admin.waiting >= 5);
  assert.equal((await call('GET', '/api/officer/summary', { headers: asUser(1) })).status, 403); // not staff
  assert.equal((await call('GET', '/api/officer/summary')).status, 401);
});

// ── Family members: viewing one, removing one safely, and checking what is entered ──

// Everyone needs a highest education level and an occupation; tests that do not care about them get these
const BASICS = { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', educationLevel: '5th Std', occupation: 'Not working', email: 'family@example.com', guardianConsent: true }; // email: adults must give one; consent: for a child
const CHILDREN = ['Son', 'Daughter', 'Grandson', 'Granddaughter'];
// Each test person gets their own date of birth, a few days after `base`: two different people in one family with the
// same first name and date of birth would be the same person (spec §4.1), which real families never are
let dobSeq = 0;
const uniqueDob = (base) => { const d = new Date(`${base}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + (dobSeq++ % 300)); return d.toISOString().slice(0, 10); };
// A date of birth is required for everyone: a child's or an adult's, by relation, unless the test gives one
const addMember = (user, body, extra = {}) => call('POST', '/api/family/add', { headers: { ...asUser(user), ...extra }, body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, ...BASICS, gender: genderForRelation(body.relation) || 'Male', dob: uniqueDob(CHILDREN.includes(body.relation) ? '2015-01-01' : '1990-01-01'), ...body } });

test('cousin brother and cousin sister can be chosen, and the relation and the gender must agree', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const { RELATIONS } = require('../routes/family');
  for (const r of ['Cousin', 'Cousin brother', 'Cousin sister']) assert.ok(RELATIONS.includes(r), r);
  let n = 0;
  const add = (relation, gender) => addMember(1, { name: `${['Pappu', 'Rinku', 'Sonu', 'Tinku', 'Monu', 'Golu', 'Chintu', 'Bablu', 'Raju', 'Gudu'][n]} Bharat Mange`, relation, gender, mobile: `98765009${String(10 + n).padStart(2, '0')}`, email: `cousin${n++}@example.com`, dob: uniqueDob('1990-01-01') });
  const first = await add('Cousin brother', 'Male');
  assert.equal(first.status, 200, first.json?.message);
  assert.equal((await add('Cousin sister', 'Female')).status, 200);
  assert.equal((await add('Cousin', 'Female')).status, 200); // plain Cousin says no gender, so either is fine
  // A relation that says the gender must agree with it
  for (const [relation, gender] of [['Cousin sister', 'Male'], ['Cousin brother', 'Female'], ['Brother', 'Female'], ['Mother', 'Male']]) {
    const r = await add(relation, gender);
    assert.equal(r.status, 400, `${relation} / ${gender}`);
    assert.match(r.json.message, /Please check the relation and the gender/);
  }
  assert.equal((await add('Cousin sister', 'Other')).status, 200); // "Other" is never refused
  // An unknown relation is still refused
  assert.equal((await add('Cousin once removed', 'Male')).status, 400);
});

test('a person can be viewed with the applications made for them, and only by their own family', async () => {
  const r = await call('GET', '/api/family/member/10', { headers: asUser(1) });
  assert.equal(r.status, 200);
  assert.equal(r.json.member.Name, 'Child A');
  assert.deepEqual(r.json.applications.map((a) => a.AppID), [4]); // the application made for this person
  assert.equal(r.json.applications[0].Status, 'Returned for corrections');
  assert.equal(r.json.removal.allowed, false); // it is still going, so they cannot be removed yet
  assert.match(r.json.removal.reason, /application in progress/);

  assert.equal((await call('GET', '/api/family/member/10', { headers: asUser(2) })).status, 404); // another family
  assert.equal((await call('GET', '/api/family/member/20', { headers: asUser(1) })).status, 404); // someone else's person
  assert.equal((await call('GET', '/api/family/member/abc', { headers: asUser(1) })).status, 400);
});

test('someone with an application in progress cannot be removed, and nothing is deleted', async () => {
  const r = await call('DELETE', '/api/family/10', { headers: asUser(1) });
  assert.equal(r.status, 409);
  assert.match(r.json.message, /application in progress/);
  assert.ok(familyStore.some((m) => m.FamilyMemberID === 10));
});

test('someone with no open applications can be removed', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  familyStore.push({ FamilyMemberID: 11, FamilyID: 'FAM-A', Name: 'Aunt A', Relation: 'Other Dependent' });
  const view = await call('GET', '/api/family/member/11', { headers: asUser(1) });
  assert.equal(view.json.removal.allowed, true);
  assert.equal((await call('DELETE', '/api/family/11', { headers: asUser(1) })).status, 200);
  assert.equal(familyStore.some((m) => m.FamilyMemberID === 11), false);
});

test('the person who registered the family cannot be removed while others are in it', async () => {
  familyStore.push({ FamilyMemberID: 12, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self' });
  const blocked = await call('DELETE', '/api/family/12', { headers: asUser(1) });
  assert.equal(blocked.status, 409);
  assert.ok(familyStore.some((m) => m.FamilyMemberID === 12));
  // once they are the only one left, it is fine
  familyStore = familyStore.filter((m) => m.FamilyMemberID === 12);
  assert.equal((await call('DELETE', '/api/family/12', { headers: asUser(1) })).status, 200);
});

test('what is entered for a person is checked on the server', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const good = { name: 'Neha A', relation: 'Daughter', dob: '2012-03-04', gender: 'Female', bloodGroup: 'O+', annualIncome: 0 };
  assert.equal((await addMember(1, good)).status, 200);
  for (const [why, change] of [
    ['an invented relation', { relation: 'Cousin once removed' }],
    ['a date of birth in the future', { dob: '2999-01-01' }],
    ['a date that is not a date', { dob: '31-02-nonsense' }],
    ['a date long before anyone was born', { dob: '1500-01-01' }],
    ['an unknown blood group', { bloodGroup: 'Z+' }],
    ['an unknown gender', { gender: 'Robot' }],
    ['no name', { name: '   ' }],
  ]) {
    const r = await addMember(1, { ...good, name: `Test ${why}`.slice(0, 40), ...change });
    assert.equal(r.status, 400, why);
  }
  assert.equal(familyStore.filter((m) => m.FamilyID === 'FAM-A').length, 2); // only Child A and Neha were saved
});

test('very long text is cut to a sensible length, and only the fields that exist are saved', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const r = await addMember(1, { name: 'N'.repeat(500), relation: 'Son', dob: '2005-01-01', mobile: '9876500088', educationLevel: 'Graduation - 1st year', occupation: 'Student', schoolCollege: 'S'.repeat(500), education: 'E'.repeat(500), role: 'Admin', FamilyID: 'FAM-B', Role: 'Admin' });
  assert.equal(r.status, 200);
  const saved = familyStore.find((m) => m.Name.startsWith('NNN'));
  assert.equal(saved.Name.length, 100);
  assert.equal(saved.Education.length, 100);
  assert.equal(saved.SchoolCollege.length, 150);
  assert.equal(saved.FamilyID, 'FAM-A'); // never taken from the request
  assert.equal(saved.Role, undefined);
});

test('a family has only one person marked Self', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  assert.equal((await addMember(1, { name: 'Asha A', relation: 'Self', mobile: '9876543210' })).status, 200);
  const second = await addMember(1, { name: 'Another A', relation: 'Self', mobile: '9876543212' });
  assert.equal(second.status, 400);
  assert.match(second.json.message, /already marked as Self/);
  // and an existing person cannot be changed into a second Self
  const change = await call('PUT', '/api/family/10', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '1990-01-01', gender: 'Male', educationLevel: '5th Std', occupation: 'Not working', name: 'Child A', relation: 'Self', mobile: '9876543213', email: 'family@example.com' } });
  assert.equal(change.status, 400);
  assert.match(change.json.message, /already marked as Self/);
});

test('a new person is related to whoever adds them, from the sign-in only, and that never changes on an edit', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  familyStore.push({ FamilyMemberID: 12, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', DOB: '1980-01-01' });
  // Arun (account 7) signs in with his own account and is linked to his own person in the family
  familyStore.push({ FamilyMemberID: 14, FamilyID: 'FAM-A', Name: 'Arun A', Relation: 'Brother', DOB: '1984-01-01', AccountID: 7 });
  // whatever the browser says it is to is ignored
  assert.equal((await addMember(7, { name: 'Neel A', relation: 'Son', RelationTo: 10, relationTo: 10 })).status, 200);
  const neel = familyStore.find((m) => m.Name === 'Neel A');
  assert.equal(neel.RelationTo, 14); // "Son of Arun"
  // the account that registered the family is linked to nobody, so its people are related to Self, as before
  assert.equal((await addMember(1, { name: 'Diya A', relation: 'Daughter', RelationTo: 14 })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Diya A').RelationTo, null);
  // an edit keeps whom the relation is to, whoever makes it and whatever is sent
  const edit = await call('PUT', `/api/family/${neel.FamilyMemberID}`, { headers: asUser(1), body: { ...BASICS, name: 'Neel A', relation: 'Son', dob: neel.DOB, RelationTo: null, relationTo: 12 } });
  assert.equal(edit.status, 200);
  assert.equal(neel.RelationTo, 14);
  // another family cannot add a person related to someone in this one
  assert.equal((await addMember(2, { name: 'Kiran B', relation: 'Son', relationTo: 14, RelationTo: 14 })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Kiran B').RelationTo, null);
});

test("in a verified family, the office reads whose relation a new person is", async () => {
  familyStore.push({ FamilyMemberID: 14, FamilyID: 'FAM-A', Name: 'Arun A', Relation: 'Brother', DOB: '1984-01-01', AccountID: 7 });
  const r = await addMember(7, { name: 'Neel A', relation: 'Son', changeSet: 'set-neel' });
  assert.equal(r.status, 200);
  assert.equal(r.json.pending, true); // waits for a Verifier (spec R73)
  const item = households['FAM-A'].Proposal.Items[0];
  assert.equal(item.Set.RelationTo, 14);
  assert.match(item.Changes[0].New, /^Son of Arun A, born /);
});

test('someone other people are related to cannot be removed while those people are in the family', async () => {
  registering();
  familyStore.push({ FamilyMemberID: 14, FamilyID: 'FAM-A', Name: 'Arun A', Relation: 'Brother', DOB: '1984-01-01', AccountID: 7 });
  familyStore.push({ FamilyMemberID: 15, FamilyID: 'FAM-A', Name: 'Neel A', Relation: 'Son', DOB: '2016-01-01', RelationTo: 14 });
  const blocked = await call('DELETE', '/api/family/14', { headers: asUser(1) });
  assert.equal(blocked.status, 409);
  assert.match(blocked.json.message, /Neel A is recorded as related to them/);
  assert.ok(familyStore.some((m) => m.FamilyMemberID === 14));
  // once Neel is removed, Arun can be
  assert.equal((await call('DELETE', '/api/family/15', { headers: asUser(1) })).status, 200);
  assert.equal((await call('DELETE', '/api/family/14', { headers: asUser(1) })).status, 200);
});

test('the first, middle and last name are kept as typed, so a two-word surname opens in the right boxes', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const body = { relation: 'Brother', mobile: '9876500071', firstName: ' Ravi ', middleName: 'Kumar', lastName: 'Mange  Mav', aadhaarFirst: 'Ravi', aadhaarMiddle: 'Kumar Bharat', aadhaarLast: 'Mange' };
  assert.equal((await addMember(1, body)).status, 200);
  const ravi = familyStore.find((m) => m.Name === 'Ravi Kumar Mange Mav');
  assert.deepEqual({ ...ravi.NameParts }, { First: 'Ravi', Middle: 'Kumar', Last: 'Mange Mav' });
  assert.equal(ravi.AadhaarName, 'Ravi Kumar Bharat Mange');
  assert.deepEqual({ ...ravi.AadhaarParts }, { First: 'Ravi', Middle: 'Kumar Bharat', Last: 'Mange' });
  // The Aadhaar boxes need all three; a name needs its first name; the same rules as a whole name still apply
  assert.equal((await addMember(1, { ...body, firstName: 'Sunil', aadhaarLast: '' })).status, 400);
  assert.equal((await addMember(1, { ...body, firstName: '', middleName: 'Sunil' })).status, 400);
  assert.equal((await addMember(1, { ...body, firstName: 'Sunil', lastName: 'Bhanushali' })).status, 400);
  // A form without the boxes still works with the whole name, and keeps no stale parts
  assert.equal((await call('PUT', `/api/family/${ravi.FamilyMemberID}`, { headers: asUser(1), body: { ...BASICS, dob: ravi.DOB, relation: 'Brother', mobile: '9876500071', name: 'Ravi K Mange' } })).status, 200);
  assert.deepEqual({ ...ravi.NameParts }, { First: '', Middle: '', Last: '' });
});

test('two saves at the same moment cannot make two people Self: the database refuses the second, and the family is told why', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  // The database refusing a second Self, as the unique index does when two saves pass the checks together
  mock.method(FamilyMember, 'create', async () => { throw Object.assign(new Error('E11000 duplicate key'), { code: 11000, keyPattern: { FamilyID: 1 } }); });
  const r = await addMember(1, { name: 'Asha A', relation: 'Self', mobile: '9876543210' });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /already marked as Self/);
});

test('an older saved relation can stay when a person is edited, but cannot be chosen for someone else', async () => {
  familyStore.push({ FamilyMemberID: 13, FamilyID: 'FAM-A', Name: 'Old Record', Relation: 'Wife' });
  const keep = await call('PUT', '/api/family/13', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '1990-01-01', gender: 'Male', educationLevel: '11th Std', occupation: 'Homemaker', name: 'Old Record', relation: 'Wife', mobile: '9876543211', email: 'family@example.com' } });
  assert.equal(keep.status, 200);
  const other = await addMember(1, { name: 'New One', relation: 'Wife' });
  assert.equal(other.status, 400);
});

// ── Applications: the household's list, what the family sees, and withdrawing ──

const listFor = async (user) => (await call('GET', '/api/applications', { headers: asUser(user) })).json.applications;

test('the whole household sees its applications, whoever sent them in, and nobody else does', async () => {
  const asha = (await listFor(1)).map((a) => a.AppID).sort((x, y) => x - y);
  const arun = (await listFor(7)).map((a) => a.AppID).sort((x, y) => x - y); // the spouse
  assert.deepEqual(asha, [4, 7]);
  assert.deepEqual(arun, [4, 7]);
  assert.deepEqual((await listFor(2)).map((a) => a.AppID).sort((x, y) => x - y), [5, 12, 13, 14]); // another family: only its own
  assert.equal((await call('GET', '/api/applications')).status, 401);
});

test('the family sees who decided, but not the notes staff make when approving, and no internal ids for itself', async () => {
  const app = [...allApps].find((a) => a.AppID === 4);
  app.History = [
    { At: new Date(), By: 'Asha A', ByMemberID: 1, ByRole: 'Family', Stage: 'Submitted', Action: 'submitted' },
    { At: new Date(), By: 'Vera Verifier', ByMemberID: 3, ByRole: 'Verifier', Stage: 'Document check', Action: 'approved', Comment: 'internal note about the family' },
    { At: new Date(), By: 'Vera Verifier', ByMemberID: 3, ByRole: 'Verifier', Stage: 'Document check', Action: 'sent back', Comment: 'The marksheet is unclear.' },
  ];
  for (const get of [() => listFor(1).then((l) => l.find((a) => a.AppID === 4)), () => call('GET', '/api/applications/4', { headers: asUser(7) }).then((r) => r.json.application)]) {
    const seen = await get();
    assert.equal(seen.History[0].By, 'You'); // the family's own step carries no id
    assert.equal(seen.History[0].ByMemberID, undefined);
    assert.equal(seen.History[1].By, 'Vera Verifier'); // who decided
    assert.equal(seen.History[1].ByMemberID, 3); // so the family can open the profile
    assert.equal(seen.History[1].RoleTitle, 'Verifier');
    assert.equal(JSON.stringify(seen.History).includes('internal note'), false); // approval notes stay in the office
    assert.equal(seen.History[2].Comment, 'The marksheet is unclear.'); // the reason it was sent back is for the family
  }
});

test("staff cannot read a family's full application, with its income, through the family's route", async () => {
  for (const staff of [3, 4, 5, 6]) {
    assert.equal((await call('GET', '/api/applications/5', { headers: asUser(staff) })).status, 404);
  }
  assert.equal((await call('GET', '/api/applications/5', { headers: asUser(2) })).status, 200); // the family itself
});

test('a family can withdraw an application that has not been decided, and then the office can no longer act on it', async () => {
  const r = await call('POST', '/api/applications/7/withdraw', { headers: asUser(7), body: { reason: 'Applied by mistake.' } });
  assert.equal(r.status, 200); // any member of the household
  assert.equal(r.json.application.Status, 'Withdrawn');
  const last = allApps.find((a) => a.AppID === 7).History.at(-1);
  assert.equal(last.Action, 'withdrawn');
  assert.equal(last.Comment, 'Applied by mistake.');
  // gone from the queues, and nobody can act on it, change its documents, or withdraw it twice
  assert.equal((await call('GET', '/api/officer/queue', { headers: asUser(3) })).json.applications.some((a) => a.AppID === 7), false);
  assert.equal((await review(3, 7, { action: 'approve' })).status, 409);
  assert.equal((await uploadFile(7, 1, 'Income Certificate', PDF)).status, 409);
  assert.equal((await call('POST', '/api/applications/7/withdraw', { headers: asUser(1) })).status, 409);
});

test('an application that is returned can be withdrawn, but a decided one cannot', async () => {
  assert.equal((await call('POST', '/api/applications/4/withdraw', { headers: asUser(1) })).status, 200); // returned for corrections
  const approved = allApps.find((a) => a.AppID === 14); // approved, waiting for payment
  assert.equal((await call('POST', '/api/applications/14/withdraw', { headers: asUser(2) })).status, 409);
  assert.equal(approved.Status, 'Approved');
});

test('only the family can withdraw its application', async () => {
  assert.equal((await call('POST', '/api/applications/5/withdraw', { headers: asUser(1) })).status, 404); // another family's
  for (const staff of [3, 4, 5, 6]) {
    assert.equal((await call('POST', '/api/applications/5/withdraw', { headers: asUser(staff) })).status, 404);
  }
  assert.equal(allApps.find((a) => a.AppID === 5).Status, 'Submitted');
  assert.equal((await call('POST', '/api/applications/abc/withdraw', { headers: asUser(1) })).status, 400);
});

// ── Who decided: the profile a family can open ──────────────────

const profile = (user, appId, memberId) => call('GET', `/api/applications/${appId}/people/${memberId}`, { headers: asUser(user) });

function recordDecisions() {
  const mine = allApps.find((a) => a.AppID === 4); // Asha's household
  mine.ApplicantName = 'Child A';
  mine.AppUID = 'APP-26-0004';
  mine.History = [
    { At: new Date('2026-10-01'), By: 'Asha A', ByMemberID: 1, ByRole: 'Family', Stage: 'Submitted', Action: 'submitted' },
    { At: new Date('2026-10-05'), By: 'Carl Committee', ByMemberID: 4, ByRole: 'Committee', Stage: 'Committee review', Action: 'approved', Amount: 25000, Comment: 'internal' },
    { At: new Date('2026-10-09'), By: 'Carl Committee', ByMemberID: 4, ByRole: 'Committee', Stage: 'Committee review', Action: 'sent back', Comment: 'Please add the fee receipt.' },
  ];
  allApps.find((a) => a.AppID === 5).History = [ // another family's application, also decided by Carl
    { At: new Date('2026-10-06'), By: 'Carl Committee', ByMemberID: 4, ByRole: 'Committee', Stage: 'Committee review', Action: 'approved', Amount: 99999 },
  ];
}

test('a family can open the profile of someone who decided on its application, and sees only what they decided for it', async () => {
  recordDecisions();
  const r = await profile(1, 4, 4);
  assert.equal(r.status, 200);
  assert.equal(r.json.person.Name, 'Carl Committee');
  assert.equal(r.json.person.RoleTitle, 'Committee member');
  assert.equal(r.json.person.Designation, '');
  assert.deepEqual(r.json.decisions.map((d) => d.Action), ['sent back', 'approved']); // newest first
  assert.equal(r.json.decisions[0].Comment, 'Please add the fee receipt.'); // the reason is shown
  assert.equal(r.json.decisions[1].Comment, ''); // the approval note is not
  assert.equal(r.json.decisions[1].Amount, 25000);
  assert.equal(JSON.stringify(r.json).includes('99999'), false); // nothing from another family's application
  // never personal details
  for (const secret of ['Email', 'Mobile', 'Avatar', 'FamilyID', 'GoogleId', 'Role"', '@example.com']) {
    assert.equal(JSON.stringify(r.json).includes(secret), false, secret);
  }
  assert.equal((await profile(7, 4, 4)).status, 200); // anyone in the household
});

test('the designation set by an Administrator is shown on the profile', async () => {
  recordDecisions();
  MEMBERS.find((m) => m.MemberID === 4).Designation = 'Vice President, Education Committee';
  try {
    assert.equal((await profile(1, 4, 4)).json.person.Designation, 'Vice President, Education Committee');
  } finally {
    MEMBERS.find((m) => m.MemberID === 4).Designation = '';
  }
});

test('there is no way to browse staff: only people who acted on your own applications can be opened', async () => {
  recordDecisions();
  assert.equal((await profile(1, 4, 5)).status, 404); // Tara never acted on this family's applications
  assert.equal((await profile(1, 4, 6)).status, 404); // an administrator
  assert.equal((await profile(1, 4, 2)).status, 404); // an ordinary person from another family
  assert.equal((await profile(1, 4, 1)).status, 404); // the family's own step is not a staff profile
  assert.equal((await profile(1, 4, 999)).status, 404);
  assert.equal((await profile(1, 4, 'abc')).status, 400);
  assert.equal((await profile(2, 4, 4)).status, 404); // another family cannot reach this application
  assert.equal((await profile(2, 5, 4)).status, 200); // but can open Carl, for the one he decided on theirs
  for (const staff of [3, 4, 5, 6]) assert.equal((await profile(staff, 4, 4)).status, 404); // staff use the review page
  assert.equal((await call('GET', '/api/applications/4/people/4')).status, 401);
});

test('only an Administrator can set a designation, and only for people who have a role', async () => {
  const set = (user, id, designation) => call('PUT', `/api/admin/members/${id}/designation`, { headers: asUser(user), body: { designation } });
  for (const user of [1, 3, 4, 5]) assert.equal((await set(user, 4, 'Chair')).status, 403);
  assert.equal((await call('PUT', '/api/admin/members/4/designation', { body: { designation: 'Chair' } })).status, 401);

  const ok = await set(6, 4, '  Vice President, Education Committee  ');
  assert.equal(ok.status, 200);
  assert.equal(ok.json.member.Designation, 'Vice President, Education Committee');
  assert.deepEqual(auditStore.at(-1).Detail, { from: '', to: 'Vice President, Education Committee' });
  assert.equal((await set(6, 4, 'X'.repeat(500))).json.member.Designation.length, 100);
  assert.equal((await set(6, 2, 'Treasurer')).status, 400); // an ordinary family member has no role yet
  assert.equal((await set(6, 999, 'Treasurer')).status, 404);
  assert.equal((await set(6, 'abc', 'Treasurer')).status, 400);
  MEMBERS.find((m) => m.MemberID === 4).Designation = ''; // put the shared test person back
});

// ── Registering the household, and being accepted ───────────────

// Sending the family to the office, with every email already verified (verifying is tested on its own, spec §4.1)
const verifyEveryEmail = () => familyStore.filter((m) => m.Email && !m.EmailVerifiedAt).forEach((m) => { m.EmailVerifiedAt = new Date(); m.EmailVerifiedByName = 'Asha A'; });
const register = (user, body = { allListed: true, agreeNotice: true }) => { verifyEveryEmail(); return call('POST', '/api/family/register', { headers: asUser(user), body }); };
const standing = (user) => call('GET', '/api/family/registration/status', { headers: asUser(user) });

test('the household status is only ever for the signed-in family', async () => {
  assert.equal((await standing(1)).json.status, 'Accepted');
  assert.equal((await standing(4)).json.status, 'None');
  assert.equal((await call('GET', '/api/family/registration/status')).status, 401);
});

const HOME = { house: '12, Shivam Society', street: 'Station Road', area: 'Bharapar', landmark: 'Near the temple', city: 'Bharapar', state: 'Gujarat', pincode: '370165' };

test('registering needs the tick, the person themselves, a mobile number for each adult and the home address, and only counts for your own household', async () => {
  delete households['FAM-A'];
  assert.equal((await register(1, {})).status, 400); // no tick
  assert.equal((await register(1, { allListed: 'yes', agreeNotice: true })).status, 400); // must be a real true
  const noNotice = await register(1, { allListed: true });
  assert.equal(noNotice.status, 400); // the privacy notice must be agreed to (spec P22)
  assert.match(noNotice.json.message, /privacy notice/);
  assert.equal((await register(1, { allListed: true, agreeNotice: 'yes' })).status, 400);
  assert.equal((await register(4)).status, 400); // nobody listed in that household yet
  assert.equal((await register(1)).status, 400); // listed, but not the person themselves (no "Self")
  assert.equal(households['FAM-A'], undefined);

  familyStore.push({ FamilyMemberID: 11, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', DOB: '1980-01-01', Mobile: '', Email: 'asha@example.com', EducationLevel: 'Graduation - 3rd year', Occupation: 'Homemaker' });
  const noAddress = await register(1);
  assert.equal(noAddress.status, 400);
  assert.match(noAddress.json.message, /home address/);

  assert.equal((await call('PUT', '/api/family/address', { headers: asUser(1), body: HOME })).status, 200);
  const noPhone = await register(1);
  assert.equal(noPhone.status, 400);
  assert.match(noPhone.json.message, /Asha A/); // an adult with no number
  assert.equal(households['FAM-A'].Status, 'Draft'); // the address alone does not send it to the office

  familyStore.find((m) => m.FamilyMemberID === 11).Mobile = '9876543210';
  households['FAM-A'].MemberCount = 2; // the two people listed (spec R55a)
  const ok = await register(1, { allListed: true, agreeNotice: true, familyId: 'FAM-B', status: 'Accepted' });
  assert.equal(ok.status, 200);
  // The agreement is recorded from the sign-in, with the notice version, whatever the browser sends
  assert.equal(households['FAM-A'].Consent.ByMemberID, 1);
  assert.equal(households['FAM-A'].Consent.Version, NOTICE_VERSION);
  assert.ok(households['FAM-A'].Consent.At instanceof Date);
  assert.equal(households['FAM-A'].Status, 'Pending'); // waiting for the office, never accepted by the family itself
  assert.equal(households['FAM-C'], undefined); // nothing leaks to other households
  assert.equal((await call('POST', '/api/family/register', { body: { allListed: true } })).status, 401);
});

test('a family cannot accept itself again after it was decided', async () => {
  assert.equal((await register(1)).json.status, 'Accepted'); // already accepted: nothing changes
  households['FAM-A'].Status = 'Not accepted';
  households['FAM-A'].Reason = 'Names do not match.';
  households['FAM-A'].Address = { House: '1', Street: 'S', Area: 'A', Landmark: 'L', City: 'C', State: 'Gujarat', Pincode: '370165' };
  assert.equal((await standing(1)).json.reason, 'Names do not match.');
  familyStore.push({ FamilyMemberID: 11, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876543210', Email: 'asha@example.com', EducationLevel: 'Graduation - 3rd year', Occupation: 'Homemaker' });
  households['FAM-A'].MemberCount = 2;
  assert.equal((await register(1)).json.status, 'Pending'); // sent again, the reason is cleared
  assert.equal(households['FAM-A'].Reason, '');
});

test('the household address is one for the whole family, needs every part, and is private to it', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const put = (user, body) => call('PUT', '/api/family/address', { headers: asUser(user), body });
  for (const missing of ['house', 'street', 'area', 'pincode']) {
    assert.equal((await put(1, { ...HOME, [missing]: '  ' })).status, 400, missing);
  }
  assert.equal((await put(1, { ...HOME, pincode: '12345' })).status, 400); // 6 digits
  assert.equal((await put(1, { ...HOME, pincode: '12ab56' })).status, 400);
  assert.equal((await put(1, { ...HOME, familyId: 'FAM-B', Status: 'Accepted' })).status, 200);
  assert.equal(households['FAM-A'].Status, 'Draft'); // the address never changes where the household stands
  assert.equal(households['FAM-A'].Address.Street, 'Station Road');
  assert.equal((await put(7, { ...HOME, street: 'Other Road' })).status, 200); // anyone in the household
  assert.equal((await call('GET', '/api/family/address', { headers: asUser(1) })).json.address.street, 'Other Road');
  assert.equal(households['FAM-B'].Address, undefined); // another household is untouched
  assert.equal((await call('GET', '/api/family/address', { headers: asUser(2) })).json.address.street, '');
  assert.equal((await call('PUT', '/api/family/address', { body: HOME })).status, 401);
  assert.equal((await call('GET', '/api/family/address')).status, 401);
});

test('a mobile number is asked for adults only, and must be a real 10-digit number', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const adult = { name: 'Adult A', relation: 'Brother', dob: '1990-02-02' };
  assert.equal((await addMember(1, adult)).status, 400); // no number
  for (const bad of ['12345', '0123456789', '98765 4321x', '5876543210', 'abcdefghij']) {
    assert.equal((await addMember(1, { ...adult, mobile: bad })).status, 400, bad);
  }
  assert.equal((await addMember(1, { ...adult, mobile: '98765 43210' })).status, 200); // spaces are fine
  assert.equal(familyStore.find((m) => m.Name === 'Adult A').Mobile, '9876543210');

  // a child is never asked, and a number sent for a child is dropped
  const child = await addMember(1, { name: 'Kid A', relation: 'Son', dob: '2015-05-05', mobile: '9876543299' });
  assert.equal(child.status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Kid A').Mobile, '');
  // a son who is over 18 is an adult; with no date of birth a son is taken as a child
  assert.equal((await addMember(1, { name: 'Grown Son', relation: 'Son', dob: '2000-01-01' })).status, 400);
  assert.equal((await addMember(1, { name: 'Young Son', relation: 'Son' })).status, 200);
  assert.equal((await addMember(1, { name: 'Elder Aunt', relation: 'Mother' })).status, 400);
});

test('an adult with no phone can use a number that already belongs to someone in the family', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  familyStore.push({ FamilyMemberID: 40, FamilyID: 'FAM-A', Name: 'Owner A', Relation: 'Father', DOB: '1960-01-01', Mobile: '9876500001', MobileShared: false });
  familyStore.push({ FamilyMemberID: 50, FamilyID: 'FAM-B', Name: 'Owner B', Relation: 'Father', DOB: '1960-01-01', Mobile: '9876500002', MobileShared: false });
  const grandma = { name: 'Grandma A', relation: 'Mother', dob: '1940-01-01', mobileShared: true };
  assert.equal((await addMember(1, { ...grandma, mobile: '9876500002' })).status, 400); // another family's number
  assert.equal((await addMember(1, { ...grandma, mobile: '9876500099' })).status, 400); // a number nobody has
  assert.equal((await addMember(1, { ...grandma, mobile: '9876500001' })).status, 200);
  const saved = familyStore.find((m) => m.Name === 'Grandma A');
  assert.equal(saved.Mobile, '9876500001');
  assert.equal(saved.MobileShared, true);
  // without saying it is shared, the same number is still fine within a household
  assert.equal((await addMember(1, { name: 'Uncle A', relation: 'Brother', dob: '1970-01-01', mobile: '9876500001' })).status, 200);
});

test('until the office accepts the household, a family can see and do nothing but build its household', async () => {
  for (const status of [undefined, 'Pending', 'Not accepted']) {
    if (status) households['FAM-A'] = { FamilyID: 'FAM-A', Status: status }; else delete households['FAM-A'];
    for (const [method, path] of [
      ['GET', '/api/applications'],
      ['GET', '/api/applications/4'],
      ['GET', '/api/applications/4/documents'],
      ['POST', '/api/applications/submit'],
      ['POST', '/api/eligibility/check-policy'],
    ]) {
      const r = await call(method, path, { headers: asUser(1) });
      assert.equal(r.status, 403, `${status}: ${method} ${path}`);
      assert.equal(r.json.code, 'HOUSEHOLD_NOT_ACCEPTED');
    }
    assert.equal((await call('GET', '/api/family/FAM-A', { headers: asUser(1) })).status, 200); // they can still build the household
  }
  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Accepted' };
  assert.equal((await call('GET', '/api/applications', { headers: asUser(1) })).status, 200);
  for (const staff of [3, 4, 5, 6]) assert.equal((await call('GET', '/api/officer/queue', { headers: asUser(staff) })).status, 200); // staff are not held back
});

test('everyone-is-listed must be ticked on each application', async () => {
  const noTick = await submitApp(1, { studentId: 10, category: 'Scholarship', answers, allListed: false });
  assert.equal(noTick.status, 400);
  assert.equal(createdApps.length, 0);
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers })).status, 200);
  assert.equal(createdApps.length, 1);
});

test('each application needs its own agreement to the privacy notice, recorded with the version', async () => {
  for (const agreeNotice of [false, 'yes', undefined]) {
    const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers, agreeNotice });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /privacy notice/);
  }
  assert.equal(createdApps.length, 0);
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers, consent: { ByMemberID: 99 } })).status, 200);
  assert.equal(createdApps.length, 1);
  assert.equal(createdApps[0].Consent.ByMemberID, 1); // from the sign-in, never from the browser
  assert.equal(createdApps[0].Consent.Version, NOTICE_VERSION);
});

// ── The Verifier accepts new households ─────────────────────────

const waiting = () => {
  households['FAM-W'] = { FamilyID: 'FAM-W', Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Wita W' };
  households['FAM-S'] = { FamilyID: 'FAM-S', Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Vera Verifier' };
  familyStore.push({ FamilyMemberID: 31, FamilyID: 'FAM-W', Name: 'Wita W', Relation: 'Self', DOB: '1980-01-01', Gender: 'Female', AnnualIncome: 999111, Occupation: 'Secret job' });
};
const decide = (user, familyId, body) => call('POST', `/api/officer/households/${familyId}/decision`, { headers: asUser(user), body });

const families = (user, query = '') => call('GET', `/api/officer/families${query}`, { headers: asUser(user) });
const family = (user, id) => call('GET', `/api/officer/families/${id}`, { headers: asUser(user) });

test('the families list: Verifier and Administrator only, never their own family, by status, searched as plain text', async () => {
  waiting();
  const r = await families(3);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.families.map((f) => f.FamilyID), ['FAM-W']); // waiting is the default; not their own (FAM-S)
  assert.equal(r.json.families[0].People, 1);
  assert.equal(r.json.canDecide, true);
  assert.equal(r.json.counts.Pending, 1);
  assert.equal(r.json.counts.Accepted, 2); // FAM-A and FAM-B
  assert.deepEqual((await families(3, '?status=Accepted')).json.families.map((f) => f.FamilyID).sort(), ['FAM-A', 'FAM-B']);
  assert.equal((await families(3, '?status=Nonsense')).json.status, 'Pending');
  assert.deepEqual((await families(3, '?q=wita')).json.families.map((f) => f.FamilyID), ['FAM-W']);
  assert.equal((await families(3, `?q=${encodeURIComponent('.*')}`)).json.total, 0); // a pattern is plain text
  assert.equal((await families(6)).json.canDecide, true); // an Administrator decides too (owner, 26 Dec 2026)
  for (const user of [1, 4, 5]) assert.equal((await families(user)).status, 403);
  assert.equal((await call('GET', '/api/officer/families')).status, 401);
});

test('the not accepted list says why each family was not accepted; the other lists carry no reason', async () => {
  households['FAM-N'] = { FamilyID: 'FAM-N', Status: 'Pending', RegisteredAt: new Date(Date.UTC(2026, 10, 1)), RegisteredByName: 'Nita N' };
  assert.equal((await decide(3, 'FAM-N', { decision: 'not accept', reason: 'Please add your mother, who lives with you.' })).status, 200);
  const sentBack = (await families(3, `?status=${encodeURIComponent('Not accepted')}`)).json.families.find((f) => f.FamilyID === 'FAM-N');
  assert.equal(sentBack.Reason, 'Please add your mother, who lives with you.');
  assert.ok((await families(3, '?status=Accepted')).json.families.every((f) => f.Reason === ''));
  // Only the Verifier and the Administrator see the list, as before
  assert.equal((await families(6, `?status=${encodeURIComponent('Not accepted')}`)).json.families.find((f) => f.FamilyID === 'FAM-N').Reason, 'Please add your mother, who lives with you.');
  for (const user of [1, 4, 5]) assert.equal((await families(user, `?status=${encodeURIComponent('Not accepted')}`)).status, 403);
});

test('a family decided already is refused, saying how it was decided, and is not decided twice', async () => {
  households['FAM-P1'] = { FamilyID: 'FAM-P1', Status: 'Pending', RegisteredAt: new Date(Date.UTC(2026, 10, 1)), RegisteredByName: 'P1' };
  households['FAM-P2'] = { FamilyID: 'FAM-P2', Status: 'Pending', RegisteredAt: new Date(Date.UTC(2026, 10, 2)), RegisteredByName: 'P2' };
  const first = await decide(3, 'FAM-P1', { decision: 'accept' });
  assert.equal(first.status, 200);
  assert.equal(first.json.message, 'The family was accepted.');
  assert.equal((await decide(3, 'FAM-P2', { decision: 'not accept', reason: 'Please list everyone at home.' })).json.message, 'The family was sent back with your reason.');
  // Pressed again (a slow click that was saved anyway, or a colleague got there first): refused, with how it was decided
  const again = await decide(3, 'FAM-P1', { decision: 'not accept', reason: 'Changed my mind.' });
  assert.equal(again.status, 409);
  assert.equal(again.json.status, 'Accepted');
  assert.equal(households['FAM-P1'].Status, 'Accepted'); // decided once, not twice
  assert.equal((await decide(3, 'FAM-P2', { decision: 'accept' })).json.status, 'Not accepted');
  // An Administrator is refused the same way once it is decided; other roles never decide
  assert.equal((await decide(6, 'FAM-P1', { decision: 'not accept', reason: 'Again.' })).status, 409);
  assert.equal((await decide(4, 'FAM-P1', { decision: 'accept' })).status, 403);
});

test('the families list is found, counted and paged by the database: oldest waiting first, latest decided first', async () => {
  // Twelve families waiting, registered on different days, and the Verifier's own family (FAM-S), which never shows
  for (let i = 1; i <= 12; i += 1) {
    const id = `FAM-P${String(i).padStart(2, '0')}`;
    households[id] = { FamilyID: id, Status: 'Pending', RegisteredAt: new Date(Date.UTC(2026, 10, 30 - i)), RegisteredByName: `Head ${i}` };
  }
  households['FAM-S'] = { FamilyID: 'FAM-S', Status: 'Pending', RegisteredAt: new Date(Date.UTC(2026, 0, 1)) };
  const first = await families(3);
  assert.equal(first.json.total, 12);
  assert.equal(first.json.pages, 2);
  assert.equal(first.json.families.length, 10);
  assert.equal(first.json.families[0].FamilyID, 'FAM-P12'); // registered earliest, so first
  assert.ok(!first.json.families.some((f) => f.FamilyID === 'FAM-S'));
  assert.deepEqual((await families(3, '?page=2')).json.families.map((f) => f.FamilyID), ['FAM-P02', 'FAM-P01']);
  // Accepted families: the latest decided first, and found by their reference
  Object.assign(households['FAM-A'], { FamilyRef: 'BPM-ASHA-0001', DecidedAt: new Date(Date.UTC(2026, 10, 1)) });
  Object.assign(households['FAM-B'], { FamilyRef: 'BPM-BHAR-0001', DecidedAt: new Date(Date.UTC(2026, 10, 5)) });
  assert.deepEqual((await families(3, '?status=Accepted')).json.families.map((f) => f.FamilyID), ['FAM-B', 'FAM-A']);
  assert.deepEqual((await families(3, '?status=Accepted&q=asha-0001')).json.families.map((f) => f.FamilyID), ['FAM-A']);
  // An accepted family with changes waiting is counted, here and on the Verifier's badge
  assert.equal(first.json.counts.Changes, 0);
  households['FAM-B'].Proposal = { Items: [{ Kind: 'home' }] };
  assert.equal((await families(3)).json.counts.Changes, 1);
  assert.equal((await call('GET', '/api/officer/summary', { headers: asUser(3) })).json.householdsWaiting, 13); // 12 waiting + 1 changed
});

test('the Verifier sees one family in full, including income (owner, 29 Nov 2026); the opening is recorded', async () => {
  waiting();
  households['FAM-W'].Address = { House: '9', Street: 'Main Road', Area: 'Bharapar', Landmark: 'Near the school', Pincode: '370165' };
  households['FAM-W'].RationCard = 'Yellow (APL)';
  const wita = familyStore.find((m) => m.FamilyID === 'FAM-W');
  wita.Mobile = '9876500002';
  wita.BloodGroup = 'O+';
  familyStore.push({ FamilyMemberID: 60, FamilyID: 'FAM-B', Name: 'Owner B', Relation: 'Father', DOB: '1960-01-01', Mobile: '9876500002' });
  const before = auditStore.length;
  const r = await family(3, 'FAM-W');
  assert.equal(r.status, 200);
  assert.equal(r.json.canDecide, true);
  assert.equal(r.json.family.Address.Street, 'Main Road');
  assert.equal(r.json.family.RationCard, undefined); // stored before; no longer shown
  const person = r.json.people[0];
  assert.deepEqual([person.Name, person.AnnualIncome, person.Occupation, person.BloodGroup, person.Mobile], ['Wita W', undefined, 'Secret job', 'O+', '9876500002']);
  assert.equal(person.MobileInOtherHousehold, true); // worth a second look
  assert.ok(r.json.concerns.some((c) => /another family/.test(c)));
  assert.ok(r.json.concerns.some((c) => /address is incomplete/.test(c))); // no city or state
  assert.ok(auditStore.slice(before).some((e) => e.Action === 'family opened' && e.Target === 'FAM-W' && e.ByMemberID === 3));
  assert.equal(JSON.stringify(auditStore.slice(before)).includes('999111'), false); // the record says who opened it, not what they saw
  // An Administrator decides too (owner, 26 Dec 2026); everyone else, and their own family, is refused
  assert.equal((await family(6, 'FAM-W')).json.canDecide, true);
  for (const user of [1, 4, 5]) assert.equal((await family(user, 'FAM-W')).status, 403);
  assert.equal((await family(3, 'FAM-S')).status, 404); // their own household
  assert.equal((await family(3, 'FAM-NOPE')).status, 404);
});

test('only a Verifier accepts a household; not accepting needs a reason; never their own household', async () => {
  waiting();
  for (const user of [1, 4, 5]) assert.equal((await decide(user, 'FAM-W', { decision: 'accept' })).status, 403);
  // An Administrator never decides their own family (R25)
  households['FAM-AD'] = { FamilyID: 'FAM-AD', Status: 'Pending' };
  assert.notEqual((await decide(6, 'FAM-AD', { decision: 'accept' })).status, 200);
  assert.equal(households['FAM-AD'].Status, 'Pending');
  delete households['FAM-AD'];
  assert.equal((await decide(3, 'FAM-W', { decision: 'maybe' })).status, 400);
  assert.equal((await decide(3, 'FAM-W', { decision: 'not accept' })).status, 400); // a reason is needed
  assert.equal((await decide(3, 'FAM-S', { decision: 'accept' })).status, 404); // their own household
  assert.equal((await decide(3, 'FAM-NOPE', { decision: 'accept' })).status, 404);
  assert.equal(households['FAM-W'].Status, 'Pending');

  assert.equal((await decide(3, 'FAM-W', { decision: 'not accept', reason: 'Please list your parents.' })).status, 200);
  assert.equal(households['FAM-W'].Status, 'Not accepted');
  assert.ok(auditStore.some((e) => e.Action === 'family sent back' && e.FamilyID === 'FAM-W' && e.Detail.reason === 'Please list your parents.'));
  assert.equal(households['FAM-W'].DecidedBy, 3); // who decided is recorded
  assert.equal((await decide(3, 'FAM-W', { decision: 'accept' })).status, 409); // already decided

  households['FAM-W'].Status = 'Pending';
  assert.equal((await decide(3, 'FAM-W', { decision: 'accept' })).status, 200);
  assert.equal(households['FAM-W'].Status, 'Accepted');
  assert.equal((await call('POST', '/api/officer/households/FAM-W/decision', { body: { decision: 'accept' } })).status, 401);
});

test('the Verifier summary counts households waiting', async () => {
  waiting();
  assert.equal((await call('GET', '/api/officer/summary', { headers: asUser(3) })).json.householdsWaiting, 1);
  assert.equal((await call('GET', '/api/officer/summary', { headers: asUser(4) })).json.householdsWaiting, 0);
});

// ── Education and work ──────────────────────────────────────────

test('everyone needs a highest education level and an occupation, chosen from the lists', async () => {
  const base = { name: 'Edu A', relation: 'Brother', dob: '1990-01-01', mobile: '9876500010', email: 'family@example.com' };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', ...base, ...extra } });
  assert.equal((await add({ occupation: 'Not working' })).status, 400); // no education level
  assert.equal((await add({ educationLevel: 'Graduation - 3rd year' })).status, 400); // no occupation
  assert.equal((await add({ educationLevel: 'PhD in everything', occupation: 'Not working' })).status, 400);
  assert.equal((await add({ educationLevel: 'Graduation - 3rd year', occupation: 'Wizard' })).status, 400);
  assert.equal((await add({ educationLevel: 'Graduation - 3rd year', occupation: 'Not working' })).status, 200);
});

test('only a student has a school or college, and from a diploma up the course name', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const base = { name: 'Stu A', relation: 'Brother', dob: '2005-01-01', mobile: '9876500011', educationLevel: 'Graduation - 1st year', email: 'family@example.com' };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', ...base, ...extra } });
  assert.equal((await add({ occupation: 'Student' })).status, 400); // a student needs both
  assert.equal((await add({ occupation: 'Student', schoolCollege: 'City College' })).status, 400);
  assert.equal((await add({ occupation: 'Student', schoolCollege: 'City College', education: 'B.Com 1st year' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Stu A').SchoolCollege, 'City College');
  // At school the class is the level itself, so only the school is needed and no course is kept
  const school = await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', ...base, name: 'Stu B', dob: '2005-02-02', educationLevel: '11th Std', occupation: 'Student', schoolCollege: 'City School', education: 'Class 11 Science' } });
  assert.equal(school.status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Stu B').Education, '');

  // for anyone else the school and course are not kept, even if sent
  const other = await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', ...base, name: 'Working A', occupation: 'Business', annualIncome: 120000, schoolCollege: 'Old School', education: 'Old course' } });
  assert.equal(other.status, 200);
  const saved = familyStore.find((m) => m.Name === 'Working A');
  assert.equal(saved.SchoolCollege, '');
  assert.equal(saved.Education, '');
});

test('the family form asks no income: none is kept, and an older one is cleared and never shown', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const r = await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bpmLifetimeMember: false, gender: 'Male', name: 'Earner A', relation: 'Brother', dob: '1985-01-01', mobile: '9876500012', educationLevel: 'Graduation - 3rd year', email: 'family@example.com', occupation: 'Business', annualIncome: 250000 } });
  assert.equal(r.status, 200, r.json.message);
  const saved = familyStore.find((m) => m.Name === 'Earner A');
  assert.equal(saved.AnnualIncome, 0);
  saved.AnnualIncome = 999111; // saved before this change
  const list = await call('GET', `/api/family/${saved.FamilyID}`, { headers: asUser(1) });
  assert.equal(/999111|AnnualIncome/.test(JSON.stringify(list.json)), false);
});

test('a household cannot be sent to the office while someone is missing their education level or occupation', async () => {
  delete households['FAM-A'];
  familyStore.push({ FamilyMemberID: 11, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876543210', Email: 'asha@example.com' }); // an older record
  await call('PUT', '/api/family/address', { headers: asUser(1), body: HOME });
  const blocked = await register(1);
  assert.equal(blocked.status, 400);
  assert.match(blocked.json.message, /Asha A/);
  familyStore.find((m) => m.FamilyMemberID === 11).EducationLevel = 'Graduation - 3rd year';
  familyStore.find((m) => m.FamilyMemberID === 11).Occupation = 'Homemaker';
  households['FAM-A'].MemberCount = 2;
  assert.equal((await register(1)).status, 200);
});

test('medical insurance is only Yes or No: no policy details are kept, and older ones are cleared and never shown', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const base = { name: 'Cover A', relation: 'Brother', dob: '1990-01-01', mobile: '9876500020' };
  const details = { medInsuranceType: 'Private policy', medInsuranceDetails: 'Star Health', medInsuranceAmount: '500000', lifeInsuranceAmount: '1000000' };
  const r = await addMember(1, { ...base, medInsurance: true, ...details });
  assert.equal(r.status, 200);
  const saved = familyStore.find((m) => m.Name === 'Cover A');
  assert.equal(saved.MedInsurance, true);
  assert.deepEqual([saved.MedInsuranceType, saved.MedInsuranceDetails, saved.MedInsuranceAmount, saved.LifeInsuranceAmount], ['', '', 0, 0]);
  assert.equal(JSON.stringify(r.json).includes('Star Health'), false);
  Object.assign(saved, { MedInsuranceDetails: 'Old Policy', LifeInsuranceAmount: 777 }); // saved before this change
  const list = await call('GET', `/api/family/${saved.FamilyID}`, { headers: asUser(1) });
  assert.equal(list.status, 200);
  assert.equal(/Old Policy|MedInsuranceDetails|LifeInsuranceAmount/.test(JSON.stringify(list.json)), false);
});

// ── The family sees who verified its household ──────────────────

test('once decided, the family sees who verified its household, and can open that person\'s profile', async () => {
  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Accepted', DecidedBy: 3, DecidedByName: 'Vera Verifier', DecidedAt: new Date('2026-10-01') };
  MEMBERS.find((m) => m.MemberID === 3).Designation = 'Office volunteer, document checks';
  try {
    const status = (await standing(1)).json;
    assert.equal(status.status, 'Accepted');
    assert.equal(status.decidedBy.Name, 'Vera Verifier');
    assert.equal(status.decidedBy.RoleTitle, 'Verifier');
    assert.equal(status.decidedBy.Designation, 'Office volunteer, document checks');
    assert.ok(status.decidedAt);

    const profile = await call('GET', '/api/family/people/3', { headers: asUser(1) });
    assert.equal(profile.status, 200);
    assert.equal(profile.json.person.Name, 'Vera Verifier');
    assert.equal(profile.json.decisions[0].Kind, 'household');
    assert.equal(profile.json.decisions[0].Action, 'accepted');
    for (const secret of ['Email', 'Mobile', 'FamilyID', 'GoogleId', '@example.com']) {
      assert.equal(JSON.stringify(profile.json).includes(secret), false, secret);
    }
  } finally {
    MEMBERS.find((m) => m.MemberID === 3).Designation = '';
  }
});

test('the profile of who verified a household is only for that household, and shows the reason when not accepted', async () => {
  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Accepted', DecidedBy: 3, DecidedByName: 'Vera Verifier', DecidedAt: new Date() };
  const open = (user, id) => call('GET', `/api/family/people/${id}`, { headers: asUser(user) });
  assert.equal((await open(1, 4)).status, 404); // someone who did not decide on this household
  assert.equal((await open(1, 999)).status, 404);
  assert.equal((await open(1, 'abc')).status, 400);
  assert.equal((await open(2, 3)).status, 404); // another family cannot open the person who verified this one
  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Not accepted', Reason: 'Please list your parents.', DecidedBy: 3, DecidedAt: new Date() };
  const notAccepted = await open(1, 3);
  assert.equal(notAccepted.status, 200);
  assert.equal(notAccepted.json.decisions[0].Action, 'not accepted');
  assert.equal(notAccepted.json.decisions[0].Comment, 'Please list your parents.'); // the reason is for the family
  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Pending' };
  assert.equal((await open(1, 3)).status, 404); // nothing to show until it is decided
  assert.equal((await call('GET', '/api/family/people/3')).status, 401);
});

// ── Where each person lives ─────────────────────────────────────

test('a person lives at the household address unless the family gives another, and then it is checked', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const base = { name: 'Away A', relation: 'Son' }; // each one gets its own date of birth
  const away = { house: 'Room 4, Hostel B', street: 'College Road', area: 'Bhuj', landmark: 'Near the bus stand', city: 'Bhuj', state: 'Gujarat', pincode: '370001' };

  const same = await addMember(1, base);
  assert.equal(same.status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Away A').SameAddress, true);
  assert.equal(familyStore.find((m) => m.Name === 'Away A').Address.Street, '');

  assert.equal((await addMember(1, { ...base, name: 'Away B', sameAddress: false })).status, 400); // No needs an address
  for (const missing of ['house', 'street', 'area', 'pincode']) {
    assert.equal((await addMember(1, { ...base, name: 'Away B', sameAddress: false, address: { ...away, [missing]: ' ' } })).status, 400, missing);
  }
  assert.equal((await addMember(1, { ...base, name: 'Away B', sameAddress: false, address: { ...away, pincode: '12' } })).status, 400);
  assert.equal((await addMember(1, { ...base, name: 'Away B', sameAddress: false, address: 'nonsense' })).status, 400);

  const own = await addMember(1, { ...base, name: 'Away C', sameAddress: false, address: away });
  assert.equal(own.status, 200);
  const saved = familyStore.find((m) => m.Name === 'Away C');
  assert.equal(saved.SameAddress, false);
  assert.equal(saved.Address.House, 'Room 4, Hostel B');

  // saying Yes again clears the other address
  const back = await call('PUT', `/api/family/${saved.FamilyMemberID}`, { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', ...BASICS, ...base, dob: saved.DOB, name: 'Away C', sameAddress: true } });
  assert.equal(back.status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Away C').Address.House, '');
});

test('the person marked Self always lives at the household address', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const r = await addMember(1, { name: 'Head A', relation: 'Self', dob: '1980-01-01', mobile: '9876500030', sameAddress: false, address: { house: 'x' } });
  assert.equal(r.status, 200); // the household address is theirs; nothing else to give
  assert.equal(familyStore.find((m) => m.Name === 'Head A').SameAddress, true);
});

// ── Details brought back from the original form (spec §4.2) ─────

test('the original form\'s details are checked, and only what applies to the person is kept', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const adult = { name: 'Orig A', relation: 'Uncle', mobile: '9876500040' }; // each one gets its own date of birth
  assert.equal((await addMember(1, { ...adult, relation: 'Neighbour' })).status, 400); // not on the list
  assert.equal((await addMember(1, { ...adult, maritalStatus: 'Engaged' })).status, 400);
  assert.equal((await addMember(1, { ...adult, email: 'not an email' })).status, 400);
  const ok = await addMember(1, { ...adult, maritalStatus: 'Widowed', email: ' Orig.A@Example.com ', hobby: 'Cricket', ambition: 'Teacher', suggestions: 'A library' });
  assert.equal(ok.status, 200);
  const a = familyStore.find((m) => m.Name === 'Orig A');
  assert.equal(a.Relation, 'Uncle');
  assert.equal(a.MaritalStatus, 'Widowed');
  assert.equal(a.IsMarried, false);
  assert.equal(a.Email, 'orig.a@example.com');
  assert.equal(a.Hobby, 'Cricket');
  assert.equal(a.Board, ''); // student details are for students only
  assert.equal((await addMember(1, { ...adult, name: 'Orig M', mobile: '9876500041', maritalStatus: '', isMarried: true })).status, 200); // an older form
  assert.equal(familyStore.find((m) => m.Name === 'Orig M').MaritalStatus, 'Married');

  // A child is not asked for marital status or email, so none is kept
  await addMember(1, { name: 'Orig C', relation: 'Son', dob: '2015-01-01', maritalStatus: 'Married', email: 'c@example.com' });
  const c = familyStore.find((m) => m.Name === 'Orig C');
  assert.equal(c.MaritalStatus, '');
  assert.equal(c.Email, '');

  // A student's details: from the lists, result 0 to 100, all optional
  const student = { name: 'Orig S', relation: 'Son', dob: '2009-01-01', occupation: 'Student', schoolCollege: 'Shree School', education: 'Class 11 Science' };
  assert.equal((await addMember(1, { ...student, board: 'Some board' })).status, 400);
  assert.equal((await addMember(1, { ...student, educationLevel: '11th Std', stream: 'Magic' })).status, 400);
  assert.equal((await addMember(1, { ...student, educationLevel: '11th Std', stream: 'Others' })).status, 400); // Others needs the name typed
  assert.equal((await addMember(1, { ...student, lastResultPct: '101' })).status, 400);
  assert.equal((await addMember(1, { ...student, board: 'CBSE', educationLevel: '11th Std', stream: 'Science', lastResultPct: '82.5', inHostel: true })).status, 200);
  const s = familyStore.find((m) => m.Name === 'Orig S');
  assert.equal(s.Board, 'CBSE');
  assert.equal(s.LastResultPct, 82.5);
  assert.equal(s.InHostel, true);
  assert.equal((await addMember(1, { ...student, name: 'Orig T', dob: '2009-03-03' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Orig T').LastResultPct, null); // left empty, never guessed
});

test('the original form\'s details of a person cannot be changed by another family', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  await addMember(1, { name: 'Orig P', relation: 'Aunt', dob: '1975-01-01', mobile: '9876500042', email: 'p@example.com' });
  const p = familyStore.find((m) => m.Name === 'Orig P');
  const r = await call('PUT', `/api/family/${p.FamilyMemberID}`, { headers: asUser(2), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', ...BASICS, name: 'Orig P', relation: 'Aunt', dob: '1975-01-01', mobile: '9876500042', email: 'other@example.com' } });
  assert.equal(r.status, 404);
  assert.equal(familyStore.find((m) => m.Name === 'Orig P').Email, 'p@example.com');
});

test('status is optional and checked, and the family form never keeps an Aadhaar number', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const base = { name: 'Aad A', relation: 'Uncle', dob: '1980-01-01', mobile: '9876500050' };
  assert.equal((await addMember(1, { ...base, lifeStatus: 'Sleeping' })).status, 400);
  const r = await addMember(1, { ...base, aadhaarNumber: '123456789012', aadhaarFirstName: 'Aad', lifeStatus: 'Earning' });
  assert.equal(r.status, 200);
  const saved = familyStore.find((m) => m.Name === 'Aad A');
  assert.equal(saved.AadhaarNumber, undefined); // removed from the family form (owner, 22 Nov 2026)
  assert.equal(saved.AadhaarFirstName, undefined);
  assert.equal(JSON.stringify(saved).includes('123456789012'), false);
  assert.equal(saved.LifeStatus, 'Earning');
});

test('the family details are saved with the home address, checked, and only for that family', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const put = (user, body) => call('PUT', '/api/family/address', { headers: asUser(user), body });
  assert.equal((await put(1, { ...HOME, businessType: 'Space travel' })).status, 400);
  assert.equal((await put(1, { ...HOME, memberCount: '0' })).status, 400);
  assert.equal((await put(1, { ...HOME, rationCard: 'Green (BPL)', businessType: 'Farming', businessAddress: 'Field near the river', memberCount: '5' })).status, 200);
  assert.equal(households['FAM-A'].RationCard, ''); // no longer asked (owner, 24 Dec 2026)
  assert.equal(households['FAM-A'].MemberCount, 5);
  const mine = await call('GET', '/api/family/address', { headers: asUser(1) });
  assert.equal(mine.json.family.businessType, 'Farming');
  const other = await call('GET', '/api/family/address', { headers: asUser(2) });
  assert.equal(mine.json.family.rationCard, undefined);
  assert.notEqual(other.json.family.businessType, 'Farming'); // another family never sees it
});

test('an address needs the city and the state from the list', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const base = { name: 'City A', relation: 'Son', dob: '2015-05-05', sameAddress: false };
  const away = { house: '4', street: 'College Road', area: 'Bhuj', landmark: 'Near the bus stand', city: 'Bhuj', state: 'Gujarat', pincode: '370001' };
  assert.equal((await addMember(1, { ...base, address: { ...away, city: ' ' } })).status, 400);
  assert.equal((await addMember(1, { ...base, address: { ...away, state: '' } })).status, 400);
  assert.equal((await addMember(1, { ...base, address: { ...away, state: 'Atlantis' } })).status, 400);
  assert.equal((await addMember(1, { ...base, address: away })).status, 200);
  const saved = familyStore.find((m) => m.Name === 'City A');
  assert.equal(saved.Address.City, 'Bhuj');
  assert.equal(saved.Address.State, 'Gujarat');
});

test('a temporary or correspondence address is optional, but needs every part when given, and Yes then No clears it', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const base = { name: 'Temp A', relation: 'Son' }; // each one gets its own date of birth
  const temp = { house: '7, Shanti Flats', street: 'Ring Road', area: 'Ahmedabad', landmark: 'Near the mall', city: 'Ahmedabad', state: 'Gujarat', pincode: '380001' };

  assert.equal((await addMember(1, base)).status, 200); // nothing asked
  assert.equal(familyStore.find((m) => m.Name === 'Temp A').HasTempAddress, false);

  assert.equal((await addMember(1, { ...base, name: 'Temp B', hasTempAddress: true })).status, 400); // Yes needs an address
  for (const missing of ['house', 'street', 'area', 'pincode']) {
    assert.equal((await addMember(1, { ...base, name: 'Temp B', hasTempAddress: true, tempAddress: { ...temp, [missing]: ' ' } })).status, 400, missing);
  }
  assert.equal((await addMember(1, { ...base, name: 'Temp B', hasTempAddress: true, tempAddress: { ...temp, pincode: '12' } })).status, 400);
  assert.equal((await addMember(1, { ...base, name: 'Temp B', hasTempAddress: true, tempAddress: 'nonsense' })).status, 400);
  assert.equal((await addMember(1, { ...base, name: 'Temp B', hasTempAddress: 'yes', tempAddress: temp })).status, 200); // only a real true counts
  assert.equal(familyStore.find((m) => m.Name === 'Temp B').HasTempAddress, false);

  assert.equal((await addMember(1, { ...base, name: 'Temp C', hasTempAddress: true, tempAddress: temp })).status, 200);
  const saved = familyStore.find((m) => m.Name === 'Temp C');
  assert.equal(saved.HasTempAddress, true);
  assert.equal(saved.TempAddress.House, '7, Shanti Flats');
  assert.equal(saved.SameAddress, true); // it never replaces the home address

  // the person marked Self can have one too
  assert.equal((await addMember(1, { name: 'Head T', relation: 'Self', dob: '1980-01-01', mobile: '9876500031', hasTempAddress: true, tempAddress: temp })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Head T').TempAddress.Pincode, '380001');

  const back = await call('PUT', `/api/family/${saved.FamilyMemberID}`, { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', ...BASICS, ...base, dob: saved.DOB, name: 'Temp C', hasTempAddress: false } });
  assert.equal(back.status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Temp C').HasTempAddress, false);
  assert.equal(familyStore.find((m) => m.Name === 'Temp C').TempAddress.House, '');
});

test('the Verifier sees a temporary address on the family page, and only where one was given', async () => {
  waiting();
  familyStore.push({ FamilyMemberID: 72, FamilyID: 'FAM-W', Name: 'Temp W', Relation: 'Son', DOB: '2005-01-01', HasTempAddress: true, TempAddress: { House: '7', Street: 'Ring Road', Area: 'Ahmedabad', Landmark: 'Near the mall', Pincode: '380001' } });
  const { people } = (await call('GET', '/api/officer/families/FAM-W', { headers: asUser(3) })).json;
  assert.equal(people.find((p) => p.Name === 'Temp W').TempAddress.Street, 'Ring Road');
  assert.equal(people.find((p) => p.Name === 'Wita W').TempAddress, null);
  for (const user of [1, 4, 5]) assert.equal((await call('GET', '/api/officer/families/FAM-W', { headers: asUser(user) })).status, 403);
});

test('the Verifier sees the own address of someone who lives elsewhere', async () => {
  waiting();
  familyStore.push({ FamilyMemberID: 71, FamilyID: 'FAM-W', Name: 'Elsewhere W', Relation: 'Son', DOB: '2005-01-01', SameAddress: false, Address: { House: 'Room 9', Street: 'Hostel Road', Area: 'Bhuj', Landmark: 'Near college', Pincode: '370001' } });
  const { people } = (await call('GET', '/api/officer/families/FAM-W', { headers: asUser(3) })).json;
  assert.equal(people.find((p) => p.Name === 'Elsewhere W').OwnAddress.House, 'Room 9');
  assert.equal(people.find((p) => p.Name === 'Wita W').OwnAddress, null);
});

// ── Recording payments, and the overview ────────────────────────

const iso = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
const goodPayment = { amount: 10000, paidOn: iso(0), method: 'Bank transfer', reference: 'UTR123456', paidTo: 'Shree Bharapar Vidyalaya' };
const pay = (user, appId, body) => call('POST', `/api/officer/applications/${appId}/payments`, { headers: asUser(user), body });

// ── Notices for the applicant, in the portal (spec R29, R44, §12.1) ──
const noticesOf = async (user) => (await call('GET', '/api/notices', { headers: asUser(user) })).json;

test('the applicant is told when it is sent back, not approved, approved in the end, or paid in full; and only then', async () => {
  // Passed on by the committee to the Trustee: not yet decided, so no notice
  assert.equal((await review(4, 12, { action: 'approve', approvedAmount: 40000 })).status, 200);
  assert.equal(noticeStore.length, 0);
  // Final approval
  await review(5, 13, { action: 'approve', approvedAmount: 40000 });
  // Part of the payment: no notice; the rest: paid
  await pay(5, 14, goodPayment);
  assert.equal(noticeStore.length, 1);
  await pay(5, 14, { ...goodPayment, amount: 30000, reference: 'UTR999' });
  // Sent back, and not approved
  await review(3, 5, { action: 'return', remarks: 'The marksheet is blurred.' });
  Object.assign(allApps.find((a) => a.AppID === 12), { HeldBy: 5, HeldByName: 'Tara Trustee' });
  await review(5, 12, { action: 'reject', remarks: 'Income above the limit.' });
  assert.deepEqual(noticeStore.map((n) => [n.AppID, n.Kind]), [[13, 'approved'], [14, 'paid'], [5, 'returned'], [12, 'not approved']]);
  assert.ok(noticeStore.every((n) => n.MemberID === 2 && n.FamilyID === 'FAM-B')); // the applicant, never the family head by default
});

test("the answer after a decision or a payment holds only what that role sees: never the income or the later stages' notes", async () => {
  // Details staff are never sent: the income (123456 in every test application), the answers as first sent, the consent,
  // and a Committee note the Verifier must not read
  for (const a of allApps) Object.assign(a, { CommitteeRemarks: 'Committee only: keep it under 30k', Previous: { Details: { answers: { fatherMonthlyIncome: 654321 } } }, Consent: { ByName: 'Bharat B' } });
  const leaks = (json) => ['123456', '654321', 'fatherMonthlyIncome', '"Details"', '"Previous"', '"Consent"'].filter((w) => JSON.stringify(json).includes(w));
  const verifier = await review(3, 5, { action: 'return', remarks: 'The marksheet is blurred.' });
  assert.equal(verifier.status, 200);
  assert.deepEqual(leaks(verifier.json), []);
  assert.equal(JSON.stringify(verifier.json).includes('Committee only'), false);
  assert.equal(verifier.json.application.Status, 'Returned for corrections'); // what the screen may need is still there
  const committee = await review(4, 12, { action: 'approve', approvedAmount: 40000 });
  assert.equal(committee.status, 200);
  assert.deepEqual(leaks(committee.json), []);
  const trustee = await review(5, 13, { action: 'approve', approvedAmount: 40000 });
  assert.deepEqual(leaks(trustee.json), []);
  assert.equal(trustee.json.application.ApprovedAmount, 40000);
  const paid = await pay(5, 14, { ...goodPayment, reference: 'UTR777' });
  assert.equal(paid.status, 200);
  assert.deepEqual(leaks(paid.json), []);
  assert.equal(paid.json.application.PaidAmount, 10000);
});

test('a person sees and marks only their own notices, which never hold the amount or the reason', async () => {
  await review(3, 5, { action: 'return', remarks: 'The marksheet is blurred.' });
  await review(5, 13, { action: 'approve', approvedAmount: 40000 });
  const mine = await noticesOf(2);
  assert.equal(mine.unread, 2);
  assert.deepEqual(mine.notices.map((n) => n.Kind), ['approved', 'returned']); // newest first
  assert.equal(JSON.stringify(mine).includes('blurred') || JSON.stringify(mine).includes('40000'), false);
  // Another family, someone else in the same household, and staff see none of it
  for (const user of [1, 7, 3, 5]) assert.deepEqual((await noticesOf(user)).notices, []);
  // Marking someone else's notices does nothing to them
  assert.equal((await call('POST', '/api/notices/read', { headers: asUser(1), body: { appId: 5 } })).status, 200);
  assert.equal((await noticesOf(2)).unread, 2);
  // Opening one application marks its notices; then all
  await call('POST', '/api/notices/read', { headers: asUser(2), body: { appId: 5 } });
  assert.equal((await noticesOf(2)).unread, 1);
  await call('POST', '/api/notices/read', { headers: asUser(2), body: {} });
  assert.equal((await noticesOf(2)).unread, 0);
  assert.equal((await call('POST', '/api/notices/read', { headers: asUser(2), body: { appId: 'x' } })).status, 400);
  assert.equal((await call('GET', '/api/notices')).status, 401);
  assert.equal((await call('POST', '/api/notices/read', { body: {} })).status, 401);
});

test('staff are told about new work for their role, families about their registration and requests; nobody else (§12.2)', async () => {
  // A new application: each Verifier is told; not the family, not the other roles
  assert.equal((await submitApp(1, { studentId: 10, category: 'Scholarship', answers })).status, 200);
  const verifier = await noticesOf(3);
  assert.deepEqual(verifier.notices.map((n) => n.Kind), ['new application']);
  assert.equal(verifier.notices[0].AppID, createdApps[0].AppID);
  for (const user of [1, 7, 2, 4, 5, 6]) assert.deepEqual((await noticesOf(user)).notices, [], `user ${user}`);

  // A data request: each Administrator is told its kind, never its text
  noticeStore = [];
  privacyStore();
  assert.equal((await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'erasure', text: 'Please delete our data.' } })).status, 200);
  const admin = await noticesOf(6);
  assert.deepEqual(admin.notices.map((n) => [n.Kind, n.Detail]), [['new request', 'erasure']]);
  assert.equal(JSON.stringify(admin).includes('Please delete'), false);
  for (const user of [1, 3, 4, 5]) assert.deepEqual((await noticesOf(user)).notices, [], `user ${user}`);

  // An Administrator's own family's request goes to the other Administrators only (here: none)
  noticeStore = [];
  assert.equal((await call('POST', '/api/family/requests', { headers: asUser(6), body: { kind: 'complaint', text: 'Mine' } })).status, 200);
  assert.equal(noticeStore.length, 0);

  // A family accepted: every sign-in account of that family, not the Verifier's own family or anyone else
  noticeStore = [];
  waiting();
  MEMBERS.push({ MemberID: 30, Name: 'Wita W', FamilyID: 'FAM-W', Role: 'Member' });
  try {
    assert.equal((await decide(3, 'FAM-W', { decision: 'accept' })).status, 200);
    assert.deepEqual(noticeStore.map((n) => [n.MemberID, n.Kind]), [[30, 'family accepted']]);
  } finally { MEMBERS.pop(); }

  // A request answered: the family is told
  noticeStore = [];
  const rows = privacyStore();
  rows.push({ RequestID: 9, FamilyID: 'FAM-A', ByName: 'Asha A', Kind: 'complaint', Text: 'Why?', Status: 'Open', save: async () => {} });
  assert.equal((await call('POST', '/api/admin/requests/9/decision', { headers: asUser(6), body: { decision: 'not done', reply: 'Because.' } })).status, 200);
  assert.deepEqual(noticeStore.map((n) => [n.MemberID, n.Kind]).sort(), [[1, 'request answered'], [7, 'request answered']]);

  // One notice is marked read by its id, and only by the person it is for
  const first = (await noticesOf(1)).notices[0];
  assert.equal((await call('POST', '/api/notices/read', { headers: asUser(7), body: { noticeId: first.NoticeID } })).status, 200);
  assert.equal((await noticesOf(1)).unread, 1);
  assert.equal((await call('POST', '/api/notices/read', { headers: asUser(1), body: { noticeId: first.NoticeID } })).status, 200);
  assert.equal((await noticesOf(1)).unread, 0);
  assert.equal((await call('POST', '/api/notices/read', { headers: asUser(1), body: { noticeId: { $ne: 'x' } } })).status, 400);
  assert.equal((await call('POST', '/api/notices/read', { headers: asUser(1), body: { noticeId: 'abc' } })).status, 400); // not an id: refused, not a crash
});

test('only the Trustee / Treasurer can record a payment', async () => {
  for (const user of [1, 2, 3, 4, 6]) assert.equal((await pay(user, 14, goodPayment)).status, 403, `user ${user}`);
  assert.equal((await call('POST', '/api/officer/applications/14/payments', { body: goodPayment })).status, 401);
  assert.equal(paymentStore.length, 0);
});

test('a payment needs a real amount, method, date, reference and payee, and never more than is unpaid', async () => {
  const bad = async (change, why) => {
    assert.equal((await pay(5, 14, { ...goodPayment, ...change })).status, 400, why);
    assert.equal(paymentStore.length, 0, why);
  };
  await bad({ amount: 0 }, 'zero');
  await bad({ amount: -5 }, 'negative');
  await bad({ amount: 1.5 }, 'not whole rupees');
  await bad({ amount: 'lots' }, 'not a number');
  await bad({ amount: 40001 }, 'more than approved');
  await bad({ method: 'Cash in a bag' }, 'unknown method');
  await bad({ paidOn: '2999-01-01' }, 'in the future');
  await bad({ paidOn: iso(30) }, 'before the application was sent');
  await bad({ paidOn: '31-02-2026' }, 'not a date');
  await bad({ reference: '  ' }, 'no reference');
  await bad({ paidTo: '' }, 'nobody paid');
});

// What the database says when someone else saved the same application a moment earlier
const savedMeanwhile = () => { const e = new Error('No matching document found'); e.name = 'VersionError'; throw e; };

test('two saves of one application at once: the second is refused instead of overwriting the first', () => {
  assert.equal(Application.schema.options.optimisticConcurrency, true);
});

test('a payment recorded twice at the same moment is taken back, so nothing is paid twice', async () => {
  const app = allApps.find((a) => a.AppID === 14);
  app.save = async () => savedMeanwhile();
  const steps = [];
  WorkflowStep.updateOne.mock.mockImplementation(async (q, u) => { steps.push([q, u]); return {}; });
  const r = await pay(5, 14, { ...goodPayment, amount: 40000 });
  assert.equal(r.status, 409);
  assert.match(r.json.message, /Someone else changed this application/);
  assert.equal(paymentStore.length, 0);
  assert.equal(steps.length, 0);
  assert.equal(auditStore.filter((e) => e.Action === 'payment recorded').length, 0);
});

test('two staff deciding at the same moment: the second is refused and leaves the stage trail alone', async () => {
  allApps.find((a) => a.AppID === 12).save = async () => savedMeanwhile();
  const steps = [];
  WorkflowStep.updateOne.mock.mockImplementation(async (q, u) => { steps.push([q, u]); return {}; });
  const r = await review(4, 12, { action: 'approve', approvedAmount: 40000 });
  assert.equal(r.status, 409);
  assert.equal(steps.length, 0);
});

test('a payment can be made in parts; the application is Paid only when the whole amount is paid', async () => {
  const app = allApps.find((a) => a.AppID === 14); // approved for 40,000, waiting for payment
  const first = await pay(5, 14, goodPayment);
  assert.equal(first.status, 200);
  assert.equal(app.Status, 'Approved'); // still waiting for the rest
  assert.equal(app.PaidAmount, 10000);
  assert.equal(app.History.at(-1).Action, 'part paid');
  assert.equal((await pay(5, 14, { ...goodPayment, amount: 30001 })).status, 400); // only 30,000 is left

  const last = await pay(5, 14, { ...goodPayment, amount: 30000, reference: 'UTR999' });
  assert.equal(last.status, 200);
  assert.equal(app.Status, 'Paid');
  assert.equal(app.PaidAmount, 40000);
  assert.equal(app.History.at(-1).Action, 'paid');
  assert.equal(paymentStore.length, 2);
  assert.equal((await pay(5, 14, goodPayment)).status, 409); // nothing left to pay

  // who, when and how much is on the audit log
  const entry = auditStore.at(-1);
  assert.equal(entry.Action, 'payment recorded');
  assert.equal(entry.ByMemberID, 5);
  assert.equal(entry.Detail.paidInFull, true);
});

test("only an approved application waiting for payment can be paid, never a loan yet, and never the treasurer's own family", async () => {
  assert.equal((await pay(5, 12, goodPayment)).status, 409); // still with the committee
  assert.equal((await pay(5, 13, goodPayment)).status, 409); // waiting for financial approval
  assert.equal((await pay(5, 999, goodPayment)).status, 404);
  assert.equal((await pay(5, 'abc', goodPayment)).status, 400);

  allApps.find((a) => a.AppID === 14).Category = 'Education Loan';
  const loan = await pay(5, 14, goodPayment);
  assert.equal(loan.status, 409); // loan offers are not built yet (R26 is on hold)
  assert.match(loan.json.message, /loan offer/i);

  allApps.push({ AppID: 90, AppUID: 'APP-90', FamilyID: 'FAM-T', MemberID: 5, Category: 'Scholarship', CurrentStep: 4, Status: 'Approved', ApprovedAmount: 5000, SubmittedDate: new Date(Date.now() - 86400000), History: [], save: async () => {} });
  assert.equal((await pay(5, 90, goodPayment)).status, 404); // their own household's application
  assert.equal(paymentStore.length, 0);
});

test('the family sees the payments on its own application, and nobody else does', async () => {
  await pay(5, 14, goodPayment);
  const own = await call('GET', '/api/applications/14', { headers: asUser(2) });
  assert.equal(own.status, 200);
  assert.equal(own.json.payments.length, 1);
  assert.equal(own.json.payments[0].Amount, 10000);
  assert.equal(own.json.payments[0].Reference, 'UTR123456');
  assert.equal((await call('GET', '/api/applications/14', { headers: asUser(1) })).status, 404); // another family

  // staff: the treasurer and administrator see the payments; the committee does not need them
  const treasurer = await call('GET', '/api/officer/applications/14', { headers: asUser(5) });
  assert.equal(treasurer.json.payments.length, 1);
  assert.equal((await call('GET', '/api/officer/applications/14', { headers: asUser(6) })).json.payments.length, 1);
  assert.equal((await call('GET', '/api/officer/applications/14', { headers: asUser(4) })).json.payments.length, 0);
});

test('the Overview payment list is for the trustee and administrator roles, not the committee', async () => {
  await pay(5, 14, goodPayment);
  for (const user of [5, 6]) {
    const r = await call('GET', '/api/officer/payments', { headers: asUser(user) });
    assert.equal(r.status, 200);
    assert.equal(r.json.payments[0].Amount, 10000);
    assert.equal(r.json.payments[0].PaidTo, 'Shree Bharapar Vidyalaya');
  }
  for (const user of [1, 3, 4]) assert.equal((await call('GET', '/api/officer/payments', { headers: asUser(user) })).status, 403);
  assert.equal((await call('GET', '/api/officer/payments')).status, 401);
});

test('the overview gives totals only: people from accepted households, applications and money', async () => {
  households['FAM-W'] = { FamilyID: 'FAM-W', Status: 'Pending' };
  households['FAM-X'] = { FamilyID: 'FAM-X', Status: 'Draft' };
  familyStore.push(
    { FamilyMemberID: 80, FamilyID: 'FAM-A', Name: 'Grown A', Relation: 'Self', DOB: '1980-01-01', Occupation: 'Business', AnnualIncome: 999111 },
    { FamilyMemberID: 81, FamilyID: 'FAM-W', Name: 'Waiting W', Relation: 'Self', DOB: '1980-01-01' },
  );
  await pay(5, 14, goodPayment);
  const r = await call('GET', '/api/officer/overview', { headers: asUser(5) });
  assert.equal(r.status, 200);
  assert.equal(r.json.households.accepted, 2);
  assert.equal(r.json.households.waiting, 1);
  assert.equal(r.json.households.notSent, 1);
  // FAM-A has Child A (a son, taken as a child) and Grown A; FAM-B has Child B
  assert.equal(r.json.people.confirmed, 3);
  assert.equal(r.json.people.adults, 1);
  assert.equal(r.json.people.children, 2);
  assert.equal(r.json.people.waiting, 1);
  assert.equal(r.json.money.paid, 10000);
  assert.equal(r.json.money.committed, 30000); // 40,000 approved, 10,000 paid
  // By kind, and month by month: this month has the payment just made
  const both = r.json.kinds.scholarship.paid + r.json.kinds.loan.paid;
  assert.equal(both, 10000);
  assert.equal(r.json.kinds.scholarship.stillToPay + r.json.kinds.loan.stillToPay, 30000);
  assert.equal(r.json.months.length, 12);
  assert.equal(r.json.months.at(-1).paid, 10000);
  assert.equal(JSON.stringify(r.json).includes('999111'), false); // totals only, never a family's details
  assert.equal((await call('GET', '/api/officer/overview', { headers: asUser(6) })).status, 200);
  // Not a family, a Verifier or the Committee (spec §14.3; owner, 25 Dec 2026)
  for (const user of [1, 3, 4]) assert.equal((await call('GET', '/api/officer/overview', { headers: asUser(user) })).status, 403);
  const committeeAccount = MEMBERS.find((m) => m.MemberID === 4);
  const previousRole = committeeAccount.Role;
  const previousActiveAt = committeeAccount.LastActiveAt;
  try {
    for (const role of COMMITTEE_ROLES) {
      committeeAccount.Role = role;
      committeeAccount.LastActiveAt = new Date(); // staff presence writes are unrelated to this access test
      assert.equal((await call('GET', '/api/officer/overview', { headers: asUser(4) })).status, 403, role);
      assert.equal((await call('GET', '/api/officer/payments', { headers: asUser(4) })).status, 403, role);
      assert.equal((await call('GET', '/api/entries', { headers: asUser(4) })).status, 403, role);
    }
  } finally { committeeAccount.Role = previousRole; committeeAccount.LastActiveAt = previousActiveAt; }
  assert.equal((await call('GET', '/api/officer/overview')).status, 401);
});

// ── The amount is decided, not assumed; and the committee can see how the policy amount was worked out ──

test('whoever sets the amount has to enter it: nothing is filled in on their behalf', async () => {
  for (const missing of [undefined, null, '']) {
    const r = await review(4, 12, { action: 'approve', approvedAmount: missing });
    assert.equal(r.status, 400);
    assert.match(r.json.message, /amount/i);
  }
  assert.equal(allApps.find((a) => a.AppID === 12).CurrentStep, 2); // nothing moved
  assert.equal((await review(5, 13, { action: 'approve' })).status, 400); // the Trustee as well
  assert.equal(allApps.find((a) => a.AppID === 13).CurrentStep, 3);
  assert.equal((await review(4, 12, { action: 'approve', approvedAmount: 40000 })).status, 200);
});

test('the committee sees how the policy amount was worked out; the Verifier does not see the policy amount or the working', async () => {
  allApps.find((a) => a.AppID === 12).Details.result = {
    documents: [], eligible: true, eligibleAmount: 31500, isSpecialCase: false,
    totalExpenses: 60000, otherScholarship: 10000, parentContrib: 15000, netExpenses: 35000,
    effectiveMaxGrant: 30000, baseGrant: 30000, requestedAmount: 40000, hostelAmount: 1500, hostelMonths: 1,
    info: ['Std 9–12: Base max ₹30,000/AY.', '📊 Calculation: min(35000, 30000, 40000) = 30000 + hostel 1500'],
  };
  const committee = await call('GET', '/api/officer/applications/12', { headers: asUser(4) });
  const how = committee.json.application.Eligibility.Calculation;
  assert.equal(how.netExpenses, 35000);
  assert.equal(how.policyLimit, 30000);
  assert.equal(how.requested, 40000);
  assert.equal(how.lowest, 30000); // the lowest of what needs covering, the policy limit and what was asked
  assert.equal(how.hostelAmount, 1500);
  assert.equal(how.eligibleAmount, 31500);
  assert.deepEqual(how.notes, ['Std 9–12: Base max ₹30,000/AY.']); // the rules in words, without the arithmetic line
  assert.equal(JSON.stringify(committee.json).includes('fatherMonthlyIncome'), false); // never the family's income

  const verifier = await call('GET', '/api/officer/applications/12', { headers: asUser(3) });
  assert.equal(verifier.json.application.Eligibility, undefined);
  assert.equal(JSON.stringify(verifier.json).includes('31500'), false);
});

test('the working shown to the committee never contains the family\'s income, even where the policy wording does', async () => {
  allApps.find((a) => a.AppID === 12).Details.result = {
    documents: [], eligible: false, eligibleAmount: 0, isSpecialCase: true,
    errors: ['Rule 15: Annual income ₹24,00,000 > ₹20L. Not eligible for scholarship.'],
    info: ['✅ Rule 14: Special case — income ₹35,000/mo, no property. Enhanced limits may apply.', 'Std 1–8: Max ₹20,000/AY.'],
  };
  for (const user of [4, 5, 6]) {
    const r = await call('GET', '/api/officer/applications/12', { headers: asUser(user) });
    const text = JSON.stringify(r.json);
    assert.equal(text.includes('24,00,000'), false, `user ${user}`);
    assert.equal(text.includes('35,000/mo'), false, `user ${user}`);
    assert.match(r.json.application.Eligibility.errors[0], /Rule 15/); // the rule is still named
    assert.ok(r.json.application.Eligibility.Calculation.notes.some((n) => /^Rule 14/.test(n)));
  }
});

test('the queue shows how far each application has got, and where the signed-in person left off', async () => {
  docStore.push(
    { DocID: 800, AppID: 5, FamilyID: 'FAM-B', DocType: 'Income Certificate', FileName: 'a.pdf', Status: 'Uploaded' },
  );
  const queue = (user) => call('GET', '/api/officer/queue', { headers: asUser(user) }).then((r) => r.json.applications.find((a) => a.AppID === 5));

  const before = await queue(3);
  assert.equal(before.DocsRequired, 1);
  assert.equal(before.DocsAccepted, 0);
  assert.equal(before.CheckedByMe, false);
  assert.equal(before.LastCheckedAt, null);

  const flagged = await call('PATCH', '/api/applications/5/documents/800', { headers: asUser(3), body: { status: 'Needs another look', note: 'Blurred.' } });
  assert.equal(flagged.status, 200);
  const afterFlag = await queue(3);
  assert.equal(afterFlag.DocsFlagged, 1);
  assert.equal(afterFlag.CheckedByMe, true); // Vera has started on it
  assert.equal(afterFlag.LastCheckedBy, 'Vera Verifier');
  assert.ok(afterFlag.LastCheckedAt);

  await call('PATCH', '/api/applications/5/documents/800', { headers: asUser(3), body: { status: 'Accepted' } });
  const done = await queue(3);
  assert.equal(done.DocsAccepted, 1);
  assert.equal(done.DocsFlagged, 0);

  // someone else sees that it was checked, but it is not "theirs"
  const admin = await queue(6);
  assert.equal(admin.CheckedByMe, false);
  assert.equal(admin.LastCheckedBy, 'Vera Verifier');
});

// ── The family sees a figure only once the application is approved ──

test('until it is approved, the family is not shown what has been approved at any stage, or what the policy allows', async () => {
  const app = allApps.find((a) => a.AppID === 5); // Bharat's application, with the committee
  app.ApprovedAmount = 25000;
  app.Details.result = { documents: ['Income Certificate'], documentItems: [], eligible: true, eligibleAmount: 31500, baseGrant: 30000, info: ['Std 9–12: Base max ₹30,000/AY.'] };
  app.History = [
    { At: new Date(), By: 'Carl Committee', ByMemberID: 4, ByRole: 'Committee', Stage: 'Committee review', Action: 'approved', Amount: 25000 },
  ];
  for (const get of [() => call('GET', '/api/applications/5', { headers: asUser(2) }).then((r) => r.json.application), () => call('GET', '/api/applications', { headers: asUser(2) }).then((r) => r.json.applications.find((a) => a.AppID === 5))]) {
    const seen = await get();
    assert.equal(seen.ApprovedAmount, 0);
    assert.equal(seen.History[0].Amount, undefined);
    assert.equal(seen.Details.result.eligibleAmount, undefined); // never the policy amount
    assert.equal(seen.Details.result.baseGrant, undefined);
    assert.equal(seen.Details.result.info, undefined);
    assert.deepEqual(seen.Details.result.documents, ['Income Certificate']); // the document list stays
  }
  // the staff still see it
  assert.equal((await call('GET', '/api/officer/applications/5', { headers: asUser(4) })).json.application.ApprovedAmount, 25000);
});

test('once approved, the family sees the approved figure and the amounts in its history', async () => {
  const app = allApps.find((a) => a.AppID === 14); // approved for 40,000 at the final stage
  app.History = [{ At: new Date(), By: 'Tara Trustee', ByMemberID: 5, ByRole: 'Trustee', Stage: 'Financial approval', Action: 'approved', Amount: 40000 }];
  const seen = (await call('GET', '/api/applications/14', { headers: asUser(2) })).json.application;
  assert.equal(seen.ApprovedAmount, 40000);
  assert.equal(seen.History[0].Amount, 40000);
});

// Lets emails and other work started without waiting finish before checking
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

// ── Team chat (spec R62–R65) ───────────────────────────────────
const chatOf = (user) => call('GET', '/api/officer/chat', { headers: asUser(user) });
const chat = (user, body) => call('POST', '/api/officer/chat', { headers: asUser(user), body });
const summaryOf = async (user) => (await call('GET', '/api/officer/summary', { headers: asUser(user) })).json;

test('every staff role, the Administrator included, reads and writes the team chat, and who wrote it comes from the sign-in', async () => {
  for (const user of [3, 4, 5, 6]) assert.equal((await chat(user, { text: `hello from ${user}`, ByName: 'Someone Else', ByRole: 'Trustee', ByMemberID: 5 })).status, 200);
  for (const user of [3, 4, 5, 6]) {
    const { status, json } = await chatOf(user);
    assert.equal(status, 200);
    assert.deepEqual(json.messages.map((m) => [m.ByName, m.ByRole]), [['Vera Verifier', 'Verifier'], ['Carl Committee', 'Committee'], ['Tara Trustee', 'Trustee'], ['Ada Admin', 'Admin']]);
    assert.equal(json.messages.filter((m) => m.Mine).length, 1);
  }
});

test('a family never reaches the team chat or the team list, and signed-out visitors are refused', async () => {
  for (const user of [1, 2, 7]) {
    assert.equal((await chatOf(user)).status, 403);
    assert.equal((await chat(user, { text: 'hello' })).status, 403);
    assert.equal((await call('GET', '/api/officer/team', { headers: asUser(user) })).status, 403);
  }
  assert.equal((await call('GET', '/api/officer/chat')).status, 401);
  assert.equal((await call('POST', '/api/officer/chat', { headers: { 'Content-Type': 'application/json' }, body: { text: 'hi' } })).status, 401);
  assert.equal(teamStore.length, 0);
});

test('the team list is staff only, shows name, role, designation and whether they are around, and nothing private', async () => {
  MEMBERS.find((m) => m.MemberID === 4).Designation = 'Vice President, Education Committee';
  const { status, json } = await call('GET', '/api/officer/team', { headers: asUser(4) });
  assert.equal(status, 200);
  assert.deepEqual(json.team.map((t) => t.Name), ['Vera Verifier', 'Carl Committee', 'Tara Trustee', 'Ada Admin']);
  assert.equal(json.team[1].Designation, 'Vice President, Education Committee');
  for (const person of json.team) assert.deepEqual(Object.keys(person).sort(), ['Designation', 'MemberID', 'Name', 'Online', 'Presence', 'Role']);
  assert.ok(!JSON.stringify(json).includes('example.com'));
});

test('a team message needs text, has a length limit, and can mention only staff', async () => {
  assert.equal((await chat(4, { text: '   ' })).status, 400);
  assert.equal((await chat(4, {})).status, 400);
  assert.equal((await chat(4, { text: 'x'.repeat(1001) })).status, 400);
  assert.equal((await chat(4, { text: 'x'.repeat(1000) })).status, 200);
  // a family member, a person who does not exist, junk and too many are refused
  assert.equal((await chat(4, { text: 'hi @Asha', mentions: [1] })).status, 400);
  assert.equal((await chat(4, { text: 'hi', mentions: [999] })).status, 400);
  assert.equal((await chat(4, { text: 'hi', mentions: ['3'] })).status, 400);
  assert.equal((await chat(4, { text: 'hi', mentions: { 0: 3 } })).status, 200);
  assert.equal((await chat(4, { text: 'hi', mentions: Array.from({ length: 21 }, (_, i) => i + 1) })).status, 400);
  assert.equal((await chat(4, { text: 'hi @Vera Verifier @Vera Verifier @Carl Committee', mentions: [3, 3, 4] })).status, 200);
  // your own name is left out and repeats are counted once
  assert.deepEqual(teamStore.at(-1).Mentions, [3]);
});

test('unread and mention counts show on the summary and clear when the chat is opened', async () => {
  await chat(3, { text: 'Anyone about? @Carl Committee', mentions: [4] });
  await pause(); // so the next message is not in the same millisecond as when Vera last read
  await chat(5, { text: 'Hello all' });
  await pause();
  assert.deepEqual([(await summaryOf(4)).chatUnread, (await summaryOf(4)).chatMentions], [2, 1]);
  assert.deepEqual([(await summaryOf(6)).chatUnread, (await summaryOf(6)).chatMentions], [2, 0]);
  // your own messages are never unread for you
  assert.equal((await summaryOf(3)).chatUnread, 1);
  const first = await chatOf(4);
  assert.equal(first.json.lastReadAt, null);
  assert.equal(first.json.messages[0].MentionsMe, true);
  assert.equal(first.json.messages[1].MentionsMe, false);
  assert.deepEqual([(await summaryOf(4)).chatUnread, (await summaryOf(4)).chatMentions], [0, 0]);
  assert.equal((await summaryOf(6)).chatUnread, 2);
  await pause();
  await chat(5, { text: 'One more' });
  assert.equal((await summaryOf(4)).chatUnread, 1);
  assert.ok((await chatOf(4)).json.lastReadAt);
});

test('an application in a message shows its applicant and stage, but not to staff from that household, and never anything else', async () => {
  allApps.find((a) => a.AppID === 12).AppUID = 'APP-26-0012';
  allApps.find((a) => a.AppID === 6).AppUID = 'APP-26-0006';
  await chat(3, { text: 'Please see #APP-26-0012, and #APP-26-0006 which is mine, and #APP-26-9999 which is nobody\'s.' });
  const committee = (await chatOf(4)).json.cases;
  assert.deepEqual(Object.keys(committee).sort(), ['APP-26-0006', 'APP-26-0012']);
  assert.deepEqual(committee['APP-26-0012'], { AppID: 12, ApplicantName: 'Child B', Stage: 'Committee review' });
  // the Verifier lives in the household of application 6, so it is hidden from them
  const verifier = (await chatOf(3)).json.cases;
  assert.deepEqual(Object.keys(verifier), ['APP-26-0012']);
  // no income or other answers travel with a link
  assert.ok(!JSON.stringify(committee).includes('123456'));
});

test('posting to the team chat is recorded without its text', async () => {
  await chat(6, { text: 'private remark for @Vera Verifier and @Carl Committee', mentions: [3, 4] });
  const entry = auditStore.find((e) => e.Action === 'team message');
  assert.equal(entry.ByMemberID, 6);
  assert.equal(entry.Detail.mentions, 2);
  assert.ok(!JSON.stringify(entry).includes('private remark'));
});

// ── Team chat: earlier messages, light refreshes, reporting, hiding and mention emails (spec R66, R67) ──
const chatPage = (user, query = '') => call('GET', `/api/officer/chat${query}`, { headers: asUser(user) });
const report = (user, id) => call('POST', `/api/officer/chat/${id}/report`, { headers: asUser(user), body: {} });
const hide = (user, id) => call('POST', `/api/officer/chat/${id}/hide`, { headers: asUser(user), body: {} });
const fill = (count, over = () => ({})) => {
  for (let i = 1; i <= count; i += 1) teamStore.push({ MessageID: i, ByMemberID: 3, ByName: 'Vera Verifier', ByRole: 'Verifier', Text: `message ${i}`, Mentions: [], At: new Date(Date.now() - (count - i) * 1000), ...over(i) });
};

test('the chat opens with the latest 100 messages and older ones come 50 at a time', async () => {
  fill(180);
  const first = await chatPage(4);
  assert.equal(first.json.messages.length, 100);
  assert.deepEqual([first.json.messages[0].MessageID, first.json.messages.at(-1).MessageID], [81, 180]);
  assert.equal(first.json.hasMore, true);
  const older = await chatPage(4, '?before=81');
  assert.deepEqual([older.json.messages.length, older.json.messages[0].MessageID, older.json.messages.at(-1).MessageID], [50, 31, 80]);
  assert.equal(older.json.hasMore, true);
  const oldest = await chatPage(4, '?before=31');
  assert.deepEqual([oldest.json.messages.length, oldest.json.hasMore], [30, false]);
  const few = await chatPage(4, '?before=3');
  assert.deepEqual(few.json.messages.map((m) => m.MessageID), [1, 2]);
});

test('reading older messages does not count as reading the chat, and the parameters are checked', async () => {
  fill(60);
  await chatPage(4, '?before=40');
  assert.equal(readStore.filter((r) => r.MemberID === 4 && r.AppID === 0).length, 0);
  for (const bad of ['?after=abc', '?before=-1', '?before=1.5', '?after=1&before=9', '?after=']) {
    assert.equal((await chatPage(4, bad)).status, 400, bad);
  }
  assert.equal((await call('GET', '/api/officer/chat?before=5', { headers: asUser(1) })).status, 403);
});

test('a refresh asks only for what is new, and saves nothing when there is nothing new', async () => {
  fill(5);
  const first = await chatPage(4);
  const marker = readStore.find((r) => r.MemberID === 4 && r.AppID === 0);
  const savedAt = new Date(marker.ReadAt).getTime();
  await pause();
  const empty = await chatPage(4, `?after=5&since=${encodeURIComponent(first.json.now)}`);
  assert.deepEqual([empty.json.messages.length, empty.json.hidden], [0, []]);
  assert.equal(new Date(marker.ReadAt).getTime(), savedAt);
  await chat(3, { text: 'something new' });
  await pause();
  const fresh = await chatPage(4, '?after=5');
  assert.deepEqual(fresh.json.messages.map((m) => m.Text), ['something new']);
  assert.ok(new Date(marker.ReadAt).getTime() > savedAt);
  assert.equal(fresh.json.hasMore, false);
});

test('the badge counts come from a light call that does not mark anything as read', async () => {
  await chat(3, { text: 'hello @Carl Committee', mentions: [4] });
  await pause();
  const counts = await call('GET', '/api/officer/chat/unread', { headers: asUser(4) });
  assert.deepEqual([counts.json.chatUnread, counts.json.chatMentions], [1, 1]);
  assert.equal((await call('GET', '/api/officer/chat/unread', { headers: asUser(4) })).json.chatUnread, 1);
  assert.equal((await call('GET', '/api/officer/chat/unread', { headers: asUser(1) })).status, 403);
  assert.equal((await call('GET', '/api/officer/chat/unread')).status, 401);
});

test('staff can report a message from someone else, and only an Administrator sees the reports', async () => {
  fill(2, (i) => (i === 2 ? { ByMemberID: 5, ByName: 'Tara Trustee', ByRole: 'Trustee' } : {}));
  assert.equal((await report(4, 2)).status, 200);
  assert.equal((await report(4, 2)).status, 200);
  assert.equal((await report(3, 2)).status, 200);
  assert.deepEqual(teamStore[1].ReportedBy, [4, 3]);
  assert.equal((await report(5, 2)).status, 400);
  assert.equal((await report(4, 99)).status, 404);
  assert.equal((await report(4, 'x')).status, 400);
  for (const user of [1, 2, 7]) assert.equal((await report(user, 2)).status, 403);
  assert.equal((await call('POST', '/api/officer/chat/2/report', { headers: { 'Content-Type': 'application/json' }, body: {} })).status, 401);
  const asAdmin = (await chatPage(6)).json.messages.find((m) => m.MessageID === 2);
  assert.equal(asAdmin.Reports, 2);
  const asReporter = (await chatPage(4)).json.messages.find((m) => m.MessageID === 2);
  assert.deepEqual([asReporter.ReportedByMe, 'Reports' in asReporter], [true, false]);
  assert.equal((await chatPage(5)).json.messages.find((m) => m.MessageID === 2).ReportedByMe, false);
  // reporting the same message twice is recorded once
  assert.equal(auditStore.filter((e) => e.Action === 'team message reported').length, 2);
});

test('only an Administrator hides a message, and then nobody is sent its text', async () => {
  allApps.find((a) => a.AppID === 12).AppUID = 'APP-26-0012';
  fill(3, (i) => (i === 2 ? { Text: 'family income is 5 lakh #APP-26-0012', ByMemberID: 5, ByName: 'Tara Trustee', ByRole: 'Trustee' } : {}));
  await report(4, 2);
  for (const user of [3, 4, 5, 1]) assert.equal((await hide(user, 2)).status, 403);
  assert.equal(teamStore[1].HiddenAt, undefined);
  assert.equal((await hide(6, 99)).status, 404);
  assert.equal((await hide(6, 2)).status, 200);
  assert.equal((await hide(6, 2)).status, 200);
  assert.equal(auditStore.filter((e) => e.Action === 'team message hidden').length, 1);
  assert.ok(!JSON.stringify(auditStore).includes('5 lakh'));
  for (const user of [3, 4, 5, 6]) {
    const page = await chatPage(user);
    const gone = page.json.messages.find((m) => m.MessageID === 2);
    assert.deepEqual([gone.Hidden, gone.Text], [true, '']);
    assert.ok(!JSON.stringify(page.json).includes('5 lakh'));
    assert.deepEqual(page.json.cases, {});
    assert.ok(!JSON.stringify((await chatPage(user, '?before=3')).json).includes('5 lakh'));
  }
  assert.equal((await report(3, 2)).status, 409);
});

test('a refresh tells everyone about messages hidden since their last one', async () => {
  fill(3);
  const first = await chatPage(4);
  await pause();
  await hide(6, 2);
  const poll = await chatPage(4, `?after=3&since=${encodeURIComponent(first.json.now)}`);
  assert.deepEqual(poll.json.hidden, [2]);
  assert.equal((await chatPage(4, '?after=3')).json.hidden, undefined);
});

test('a mentioned colleague gets an email that says who mentioned them but not what was said', async () => {
  assert.equal((await chat(3, { text: 'The income for #APP-26-0001 is 90000 @Carl Committee', mentions: [4] })).status, 200);
  assert.equal(sentMail.length, 1);
  assert.equal(sentMail[0].to, 'carl@example.com');
  assert.match(sentMail[0].subject, /Vera Verifier mentioned you in the Team chat/);
  assert.match(sentMail[0].text, /\/team/);
  assert.ok(!JSON.stringify(sentMail).includes('90000'));
  // nobody else is emailed, and a message with no mention sends nothing
  await chat(3, { text: 'no one in particular' });
  assert.equal(sentMail.length, 1);
});

test('a person is emailed about mentions at most once every 15 minutes, and only if they have an email', async () => {
  await chat(3, { text: '@Carl Committee one', mentions: [4] });
  await pause();
  await chat(5, { text: '@Carl Committee two', mentions: [4] });
  assert.equal(sentMail.length, 1);
  MEMBERS.find((m) => m.MemberID === 4).ChatEmailedAt = new Date(Date.now() - 16 * 60 * 1000);
  await chat(5, { text: '@Carl Committee three', mentions: [4] });
  assert.equal(sentMail.length, 2);
  const tara = MEMBERS.find((m) => m.MemberID === 5);
  const email = tara.Email;
  tara.Email = '';
  try {
    await chat(3, { text: '@Tara Trustee hello', mentions: [5] });
    assert.equal(sentMail.length, 2);
  } finally { tara.Email = email; }
});

test('a failed email never stops the message from being sent', async () => {
  mock.method(mailer, 'sendMail', async () => { throw new Error('mail server down'); });
  assert.equal((await chat(3, { text: '@Carl Committee hi', mentions: [4] })).status, 200);
  assert.equal(teamStore.length, 1);
  // the 15 minutes start only when an email actually went, so the next mention tries again
  await pause();
  assert.equal(MEMBERS.find((m) => m.MemberID === 4).ChatEmailedAt, undefined);
});

test('two mentions a moment apart send only one email', async () => {
  await Promise.all([
    chat(3, { text: '@Carl Committee one', mentions: [4] }),
    chat(5, { text: '@Carl Committee two', mentions: [4] }),
  ]);
  await pause();
  assert.equal(sentMail.length, 1);
});

test('a message an Administrator removed no longer counts in the Team tab badge', async () => {
  await chat(3, { text: 'hello @Carl Committee', mentions: [4] });
  await chat(3, { text: 'and another' });
  await pause();
  await hide(6, teamStore[0].MessageID);
  const counts = await call('GET', '/api/officer/chat/unread', { headers: asUser(4) });
  assert.deepEqual([counts.json.chatUnread, counts.json.chatMentions], [1, 0]);
});

test('only colleagues really named in the message are told, so nobody can be notified without it showing', async () => {
  assert.equal((await chat(3, { text: 'no names here', mentions: [4, 5] })).status, 200);
  assert.deepEqual(teamStore.at(-1).Mentions, []);
  assert.equal(sentMail.length, 0);
  // a longer name is not mistaken for a shorter one inside it
  const tara = MEMBERS.find((m) => m.MemberID === 5);
  const name = tara.Name;
  tara.Name = 'Carl';
  try {
    await chat(3, { text: 'over to @Carl Committee', mentions: [4, 5] });
    assert.deepEqual(teamStore.at(-1).Mentions, [4]);
  } finally { tara.Name = name; }
});

test('when something breaks on the server, the browser is not told the technical details', async () => {
  mock.method(TeamMessage, 'create', async () => { throw new Error('E11000 duplicate key: vera@example.com'); });
  const r = await chat(3, { text: 'hello' });
  assert.equal(r.status, 500);
  assert.equal(r.json.message, 'Something went wrong. Please try again.');
  assert.ok(!JSON.stringify(r.json).includes('example.com'));
});

test('one staff member cannot flood the chat', async () => {
  for (let i = 0; i < 30; i += 1) assert.equal((await chat(6, { text: `note ${i}` })).status, 200);
  const r = await chat(6, { text: 'one too many' });
  assert.equal(r.status, 429);
  assert.match(r.json.message, /too quickly/);
  assert.ok(!teamStore.some((m) => m.Text === 'one too many'));
  // other people can still write
  assert.equal((await chat(4, { text: 'still fine' })).status, 200);
});

// ── Google sign-in ─────────────────────────────────────────────
test('Google sign-in is refused when Google has not verified the email, so nobody can take over an account by its address', async () => {
  const { OAuth2Client } = require('google-auth-library');
  const google = (payload) => mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => payload }));
  mock.method(Member, 'findOne', async () => MEMBERS.find((m) => m.MemberID === 3));
  const signIn = () => call('POST', '/api/auth/google', { headers: { 'Content-Type': 'application/json' }, body: { credential: 'x' } });
  for (const verified of [false, undefined, 'true']) {
    google({ email: 'vera@example.com', sub: 'someone-else', name: 'Not Vera', email_verified: verified });
    const r = await signIn();
    assert.equal(r.status, 401, `email_verified ${verified}`);
    assert.equal(r.json.token, undefined);
  }
  google({ email: 'vera@example.com', sub: 'g-3', name: 'Vera Verifier', email_verified: true });
  const ok = await signIn();
  assert.equal(ok.status, 200);
  assert.equal(ok.json.user.MemberID, 3);
});

test("a failed Google sign-in never writes the person's email or name to the server log", async () => {
  const { OAuth2Client } = require('google-auth-library');
  const logged = [];
  mock.method(console, 'error', (...args) => { logged.push(args.map(String).join(' ')); });
  const signIn = () => call('POST', '/api/auth/google', { headers: { 'Content-Type': 'application/json' }, body: { credential: 'x' } });
  // Google's library quotes the sign-in's contents in some errors, for example a pass used too late
  mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => { throw new Error('Token used too late, 1 > 0: {"email":"vera@example.com","name":"Vera Verifier"}'); });
  assert.equal((await signIn()).status, 401);
  // And an unexpected error after Google's check, whose message quotes the email
  mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => ({ email: 'vera@example.com', sub: 'g-x', name: 'Vera Verifier', email_verified: true }) }));
  mock.method(Member, 'findOne', async () => { throw new Error('E11000 duplicate key { Email: "vera@example.com" }'); });
  assert.equal((await signIn()).status, 500);
  assert.ok(logged.length >= 2);
  assert.equal(logged.some((line) => /vera@example\.com|Vera Verifier/.test(line)), false);
});

test('an account is found by its Google account, so another Google account with the same email cannot take it over', async () => {
  const { OAuth2Client } = require('google-auth-library');
  const vera = MEMBERS.find((m) => m.MemberID === 3);
  vera.GoogleId = 'g-3';
  // Found by Google's ID, or by email only while the account has no Google ID yet
  mock.method(Member, 'findOne', async (q) => MEMBERS.find((m) => (q.GoogleId !== undefined ? m.GoogleId === q.GoogleId : m.Email === q.Email)) || null);
  const signIn = (sub) => {
    mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => ({ email: 'vera@example.com', sub, name: 'Vera', email_verified: true }) }));
    return call('POST', '/api/auth/google', { headers: { 'Content-Type': 'application/json' }, body: { credential: 'x' } });
  };
  const r = await signIn('g-someone-else');
  assert.equal(r.status, 401);
  assert.match(r.json.message, /linked to a different Google account/);
  assert.equal(r.json.token, undefined);
  assert.equal((await signIn('g-3')).json.user.MemberID, 3);
  delete vera.GoogleId;
});

test('every answer carries the safety headers, so the API cannot be framed by another site or run as a page', async () => {
  const r = await fetch(`${base}/api/health`);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-powered-by'), null);
  // refused requests carry them too
  const refused = await fetch(`${base}/api/officer/chat`);
  assert.equal(refused.status, 401);
  assert.equal(refused.headers.get('x-frame-options'), 'DENY');
});

test('one person cannot flood the portal with changes, and others on the same internet address are not held back', async () => {
  const add = (user) => call('POST', '/api/family/add', { headers: asUser(user), body: {} });
  for (let i = 0; i < 30; i += 1) assert.notEqual((await add(1)).status, 429, `change ${i + 1}`);
  const blocked = await add(1);
  assert.equal(blocked.status, 429);
  assert.match(blocked.json.message, /too quickly/);
  // reading is counted separately, and a family member signed in on the same connection can still work
  assert.equal((await call('GET', '/api/family/address', { headers: asUser(1) })).status, 200);
  assert.notEqual((await add(7)).status, 429);
});

test('sending files is limited to 20 in 10 minutes, each counted once', async () => {
  const send = () => call('POST', '/api/applications/4/documents', { headers: asUser(1), body: {} });
  for (let i = 0; i < 20; i += 1) assert.notEqual((await send()).status, 429, `file ${i + 1}`);
  const blocked = await send();
  assert.equal(blocked.status, 429);
  assert.match(blocked.json.message, /a lot of files/);
});

// ── Who works on an application (spec §7.1.2, R68–R72) ─────────
// A second Verifier, for the length of one test
async function withColleague(over, fn) {
  const person = { MemberID: 8, Name: 'Vik Verifier', FamilyID: 'FAM-V', Role: 'Verifier', Email: 'vik@example.com', IsDemo: false, save: async () => {}, ...over };
  MEMBERS.push(person);
  try { await fn(person); } finally { MEMBERS.splice(MEMBERS.indexOf(person), 1); }
}
const appById = (id) => allApps.find((a) => a.AppID === id);
const free = (app) => Object.assign(app, { HeldBy: null, HeldByName: '', HeldSince: null, HeldActiveAt: null, ReleaseWarnedAt: null });

test('only the person holding an application acts on it; colleagues can read it and write in its discussion', async () => {
  await withColleague({}, async () => {
    const detail = await call('GET', '/api/officer/applications/5', { headers: asUser(8) });
    assert.equal(detail.status, 200);
    assert.equal(detail.json.canAct, false);
    assert.equal(detail.json.canTake, false);
    assert.equal(detail.json.hold.HeldByName, 'Vera Verifier');
    assert.equal(detail.json.hold.ReleasesOn, null, 'only the holder and the Administrator see when it goes back');
    for (const [method, path, body] of [
      ['POST', '/api/officer/applications/5/review', { action: 'return', remarks: 'Please add the certificate.' }],
      ['PATCH', '/api/applications/5/documents/1', { status: 'Accepted' }],
      ['POST', '/api/officer/applications/5/take', {}],
      ['POST', '/api/officer/applications/5/release', {}],
      ['POST', '/api/officer/applications/5/pass', { memberId: 8 }],
    ]) {
      const r = await call(method, path, { headers: asUser(8), body });
      assert.equal(r.status, 409, `${method} ${path}`);
    }
    assert.equal(appById(5).HeldBy, 3);
    assert.equal(appById(5).Status, 'Submitted');
    const mine = await call('GET', '/api/officer/applications/5', { headers: asUser(3) });
    assert.equal(mine.json.canAct, true);
    assert.ok(mine.json.hold.ReleasesOn);
    assert.deepEqual(mine.json.colleagues.map((c) => c.Name), ['Vik Verifier']);
  });
});

test('take one and hand it back; there is no "take the next one" (staff choose, R68)', async () => {
  free(appById(5));
  const take = await call('POST', '/api/officer/applications/5/take', { headers: asUser(3) });
  assert.equal(take.status, 200);
  assert.equal(appById(5).HeldBy, 3);
  assert.ok(auditStore.some((a) => a.Action === 'application taken' && a.ByMemberID === 3));
  assert.equal((await call('POST', '/api/officer/applications/5/take', { headers: asUser(3) })).status, 409);
  // The queue says who holds each one
  const queue = await call('GET', '/api/officer/queue', { headers: asUser(3) });
  assert.equal(queue.json.held, 1);
  assert.equal(queue.json.applications.find((a) => a.AppID === 5).Hold.HeldByMe, true);

  assert.equal((await call('POST', '/api/officer/applications/5/release', { headers: asUser(3) })).status, 200);
  assert.equal(appById(5).HeldBy, null);
  assert.ok(auditStore.some((a) => a.Action === 'application handed back'));

  // Nothing hands out the next one: the route is gone
  assert.equal((await call('POST', '/api/officer/queue/next', { headers: asUser(3) })).status, 404);
  assert.equal(appById(5).HeldBy, null);
});

test('a staff member never takes an application from their own household, or one for another role', async () => {
  assert.equal((await call('POST', '/api/officer/applications/6/take', { headers: asUser(3) })).status, 404);
  free(appById(12));
  assert.equal((await call('POST', '/api/officer/applications/12/take', { headers: asUser(3) })).status, 409);
  assert.equal(appById(12).HeldBy, null);
});

test('one person holds no more than the limit, which the Administrator sets', async () => {
  settingsStore.holdMax = 1;
  free(appById(5));
  createdApps.push({ ...appById(5), AppID: 50, AppUID: 'APP-26-0050', HeldBy: null });
  allApps.push(createdApps[createdApps.length - 1]);
  assert.equal((await call('POST', '/api/officer/applications/5/take', { headers: asUser(3) })).status, 200);
  const second = await call('POST', '/api/officer/applications/50/take', { headers: asUser(3) });
  assert.equal(second.status, 409);
  assert.match(second.json.message, /already have 1/);
});

test('the holder can pass an application only to a colleague with the same role, who is told by email', async () => {
  await withColleague({}, async () => {
    assert.equal((await call('POST', '/api/officer/applications/5/pass', { headers: asUser(3), body: { memberId: 4 } })).status, 400, 'the Committee does not check documents');
    assert.equal((await call('POST', '/api/officer/applications/5/pass', { headers: asUser(3), body: { memberId: 3 } })).status, 400, 'not to yourself');
    const r = await call('POST', '/api/officer/applications/5/pass', { headers: asUser(3), body: { memberId: 8 } });
    assert.equal(r.status, 200);
    assert.equal(appById(5).HeldBy, 8);
    await pause();
    assert.ok(sentMail.some((m) => m.to === 'vik@example.com' && !m.text.includes('Child B')), 'the email names the application number, not the family');
    assert.equal((await call('POST', '/api/officer/applications/5/review', { headers: asUser(3), body: { action: 'return', remarks: 'x' } })).status, 409);
  });
});

test('nobody is given an application from their own household', async () => {
  await withColleague({ FamilyID: 'FAM-B' }, async () => {
    assert.equal((await call('POST', '/api/officer/applications/5/pass', { headers: asUser(3), body: { memberId: 8 } })).status, 400);
    assert.equal((await call('POST', '/api/officer/applications/5/assign', { headers: asUser(6), body: { memberId: 8, reason: 'Vera is away' } })).status, 400);
    const detail = await call('GET', '/api/officer/applications/5', { headers: asUser(3) });
    assert.deepEqual(detail.json.colleagues, []);
  });
});

test('after the quiet days the holder is reminded once, then the application goes back to the shared list', async () => {
  const day = 86400000;
  appById(5).HeldActiveAt = new Date(Date.now() - 2.5 * day);
  await call('GET', '/api/officer/queue', { headers: asUser(3) });
  await pause();
  assert.equal(sentMail.filter((m) => m.to === 'vera@example.com').length, 1);
  assert.match(sentMail[0].subject, /goes back to the shared list tomorrow/);
  assert.equal(appById(5).HeldBy, 3, 'still held until the day itself');
  await call('GET', '/api/officer/queue', { headers: asUser(3) });
  await pause();
  assert.equal(sentMail.length, 1, 'reminded only once');

  appById(5).HeldActiveAt = new Date(Date.now() - 3.5 * day);
  await call('GET', '/api/officer/queue', { headers: asUser(4) });
  assert.equal(appById(5).HeldBy, null);
  assert.ok(auditStore.some((a) => a.Action === 'application back on the list (quiet)' && a.Target === appById(5).AppUID));
});

test('only the Administrator reassigns, always with a reason, and it is recorded', async () => {
  await withColleague({}, async () => {
    assert.equal((await call('POST', '/api/officer/applications/5/assign', { headers: asUser(4), body: { memberId: 4, reason: 'mine now' } })).status, 403);
    assert.equal((await call('POST', '/api/officer/applications/5/assign', { headers: asUser(6), body: { memberId: 8 } })).status, 400, 'a reason is needed');
    assert.equal((await call('POST', '/api/officer/applications/5/assign', { headers: asUser(6), body: { memberId: 4, reason: 'Vera is away' } })).status, 400, 'the stage needs a Verifier');
    const r = await call('POST', '/api/officer/applications/5/assign', { headers: asUser(6), body: { memberId: 8, reason: 'Vera is away this week' } });
    assert.equal(r.status, 200);
    assert.equal(appById(5).HeldBy, 8);
    const entry = auditStore.find((a) => a.Action === 'application reassigned');
    assert.deepEqual([entry.Detail.from, entry.Detail.to, entry.Detail.reason], [3, 8, 'Vera is away this week']);
    const back = await call('POST', '/api/officer/applications/5/assign', { headers: asUser(6), body: { memberId: null, reason: 'Anyone can pick it up' } });
    assert.equal(back.status, 200);
    assert.equal(appById(5).HeldBy, null);
  });
});

test('a decision that moves an application to another role frees it; the Trustee keeps it from approval to payment', async () => {
  const committee = await call('POST', '/api/officer/applications/12/review', { headers: asUser(4), body: { action: 'approve', approvedAmount: 40000 } });
  assert.equal(committee.status, 200);
  assert.equal(appById(12).CurrentStep, 3);
  assert.equal(appById(12).HeldBy, null);
  const trustee = await call('POST', '/api/officer/applications/13/review', { headers: asUser(5), body: { action: 'approve', approvedAmount: 40000 } });
  assert.equal(trustee.status, 200);
  assert.equal(appById(13).CurrentStep, 4);
  assert.equal(appById(13).HeldBy, 5);
  // Sent back to the family: nobody holds it
  assert.equal((await call('POST', '/api/officer/applications/5/review', { headers: asUser(3), body: { action: 'return', remarks: 'Please add the certificate.' } })).status, 200);
  assert.equal(appById(5).HeldBy, null);
});

test('the family never sees which staff member holds its application', async () => {
  const r = await call('GET', '/api/applications/5', { headers: asUser(2) });
  assert.equal(r.status, 200);
  for (const key of ['HeldBy', 'HeldByName', 'HeldSince', 'HeldActiveAt', 'ReleaseWarnedAt']) assert.equal(key in r.json.application, false, key);
  const list = await call('GET', '/api/applications', { headers: asUser(2) });
  assert.equal(JSON.stringify(list.json).includes('Vera'), false);
});

test("when someone's role changes, what they held goes back to the shared list", async () => {
  const vera = MEMBERS[2];
  households['FAM-S'] = { FamilyID: 'FAM-S', Status: 'Accepted' }; // a staff role needs an accepted family
  try {
    assert.equal((await call('PUT', '/api/admin/members/3/role', { headers: asUser(6), body: { role: 'Committee' } })).status, 200);
    assert.equal(appById(5).HeldBy, null);
    assert.equal(appById(12).HeldBy, 4, 'others keep theirs');
  } finally { vera.Role = 'Verifier'; }
});

test('the quiet days and the limit are settings only an Administrator changes, within sensible numbers', async () => {
  const get = await call('GET', '/api/admin/settings', { headers: asUser(6) });
  assert.deepEqual([get.json.settings.holdQuietDays, get.json.settings.holdMax], [3, 5]);
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(4), body: { holdMax: 9 } })).status, 403);
  for (const body of [{ holdQuietDays: 0 }, { holdQuietDays: 2.5 }, { holdMax: 'lots' }, { holdMax: 51 }]) {
    assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body })).status, 400, JSON.stringify(body));
  }
  const set = await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { holdQuietDays: 5 } });
  assert.equal(set.status, 200);
  assert.deepEqual([set.json.settings.holdQuietDays, set.json.settings.holdMax], [5, 5]);
  assert.ok(auditStore.some((a) => a.Action === 'setting changed' && a.Target === 'holdQuietDays' && a.Detail.to === 5));
  assert.equal('approvalThreshold' in settingsStore, false, 'settings not sent are left alone');
});

// ── Family data rights and the security additions (spec §13.4 and §13.5) ──
const { PrivacyRequest } = require('../models');

// Requests are kept in memory like the other stores
function privacyStore() {
  const rows = [];
  const pick = (q = {}) => rows.filter((r) => Object.entries(q).every(([k, v]) => r[k] === v));
  mock.method(PrivacyRequest, 'create', async (doc) => { const row = { Status: 'Open', Reply: '', At: new Date(), ...doc, save: async () => {} }; rows.push(row); return row; });
  mock.method(PrivacyRequest, 'find', (q) => ({ sort: () => ({ limit: async () => pick(q), then: (ok, fail) => Promise.resolve(pick(q)).then(ok, fail) }) }));
  mock.method(PrivacyRequest, 'findOne', async (q) => pick(q)[0] || null);
  mock.method(PrivacyRequest, 'countDocuments', async (q) => pick(q).length);
  return rows;
}

test('a family downloads only its own data, with who it is shared with, and never staff notes or other families', async () => {
  privacyStore();
  noteStore.push({ AppID: 4, Text: 'Staff only note', ByRole: 'Verifier' });
  draftStore['FAM-A'] = { FamilyID: 'FAM-A', Step: 2, Answers: { fatherIncome: '30000' }, SavedByName: 'Asha A' };
  draftStore['FAM-B'] = { FamilyID: 'FAM-B', Step: 1, Answers: { reason: 'Family B draft' }, SavedByName: 'Bharat B' };
  noticeStore.push({ MemberID: 1, FamilyID: 'FAM-A', AppID: 4, AppUID: 'APP-A-4', Kind: 'returned', At: new Date(), ReadAt: null },
    { MemberID: 2, FamilyID: 'FAM-B', AppID: 5, AppUID: 'APP-B-5', Kind: 'approved', At: new Date(), ReadAt: null },
    // The Verifier's notice about this family's new application stays in the office
    { MemberID: 3, FamilyID: 'FAM-A', AppID: 4, AppUID: 'APP-A-4', Kind: 'new application', At: new Date(), ReadAt: null });
  const r = await call('GET', '/api/family/my-data', { headers: asUser(1) });
  assert.equal(r.status, 200);
  const data = r.json.data;
  assert.equal(data.familyId, 'FAM-A');
  assert.deepEqual(data.people.map((p) => p.FamilyMemberID), [10]);
  assert.ok(data.applications.every((a) => a.FamilyID === 'FAM-A'));
  assert.ok(data.sharedWith.length >= 2);
  const text = JSON.stringify(data);
  assert.deepEqual(data.unsentApplication.Answers, { fatherIncome: '30000' }); // the half-filled form is theirs too
  assert.equal(text.includes('Child B'), false); // nothing of family B
  assert.equal(text.includes('Family B draft'), false);
  assert.deepEqual(data.notices.map((n) => [n.AppUID, n.Kind]), [['APP-A-4', 'returned']]); // its own notices only, not the office's
  assert.equal(text.includes('APP-B-5'), false);
  assert.equal(text.includes('Staff only note'), false);
  assert.equal(text.includes('HeldBy'), false); // who works on it stays in the office
  assert.equal((await call('GET', '/api/family/my-data')).status, 401);
});

test('a family sends requests about its own data only, and sees only its own', async () => {
  const rows = privacyStore();
  assert.equal((await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'hack', text: 'x' } })).status, 400);
  assert.equal((await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'complaint', text: '  ' } })).status, 400);
  // A correction can name only one of the family's own applications
  assert.equal((await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'correction', text: 'Fix it', appId: 5 } })).status, 400);
  const ok = await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'correction', text: 'The marks are wrong.', appId: 7, familyId: 'FAM-B' } });
  assert.equal(ok.status, 200);
  assert.equal(rows[0].FamilyID, 'FAM-A'); // from the session, never the browser
  assert.equal(rows[0].ByMemberID, 1);
  assert.equal((await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'erasure', text: 'Please delete our data.' } })).status, 200);
  assert.equal((await call('POST', '/api/family/requests', { headers: asUser(7), body: { kind: 'erasure', text: 'Again' } })).status, 400); // one open at a time
  const other = await call('GET', '/api/family/requests', { headers: asUser(2) });
  assert.deepEqual(other.json.requests, []);
  // At most 5 waiting at once, so one account cannot flood the office
  for (let i = 0; i < 3; i += 1) assert.equal((await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'complaint', text: `More ${i}` } })).status, 200);
  const sixth = await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'complaint', text: 'One too many' } });
  assert.equal(sixth.status, 400);
  assert.match(sixth.json.message, /5 requests waiting/);
  rows.forEach((r) => { r.Status = 'Done'; });
  assert.equal((await call('POST', '/api/family/requests', { headers: asUser(1), body: { kind: 'complaint', text: 'After answers' } })).status, 200); // answered ones do not count
});

test('only an Administrator decides requests, never for their own family, and "not done" needs a reason', async () => {
  const rows = privacyStore();
  rows.push({ RequestID: 1, FamilyID: 'FAM-A', ByName: 'Asha A', Kind: 'complaint', Text: 'Why?', Status: 'Open', save: async () => {} });
  rows.push({ RequestID: 2, FamilyID: 'FAM-AD', ByName: 'Ada Admin', Kind: 'complaint', Text: 'Mine', Status: 'Open', save: async () => {} });
  const decide = (user, id, body) => call('POST', `/api/admin/requests/${id}/decision`, { headers: asUser(user), body });
  for (const user of [1, 3, 4, 5]) assert.equal((await decide(user, 1, { decision: 'done' })).status, 403);
  assert.equal((await decide(6, 1, { decision: 'not done' })).status, 400);
  assert.equal((await decide(6, 2, { decision: 'done' })).status, 403); // own family
  const r = await decide(6, 1, { decision: 'not done', reply: 'This is how it works.' });
  assert.equal(r.status, 200);
  assert.equal(rows[0].Status, 'Not done');
  assert.equal(rows[0].DecidedBy, 6);
  assert.equal((await decide(6, 1, { decision: 'done' })).status, 409); // decided once only
  assert.ok(auditStore.some((e) => e.Action === 'privacy request decided' && e.Target === 'FAM-A'));
});

test("a family's data is not deleted while an application is going, and when deleted the paid records stay", async () => {
  const rows = privacyStore();
  rows.push({ RequestID: 3, FamilyID: 'FAM-A', ByName: 'Asha A', Kind: 'erasure', Text: 'Delete', Status: 'Open', save: async () => {} });
  const removed = {};
  mock.method(FamilyMember, 'deleteMany', async (q) => { removed.people = q; return {}; });
  mock.method(Household, 'deleteOne', async (q) => { removed.household = q; return {}; });
  mock.method(Member, 'deleteMany', async (q) => { removed.accounts = q; return {}; });
  mock.method(Application, 'deleteMany', async (q) => { removed.apps = q; return {}; });
  mock.method(StaffNote, 'deleteMany', async () => ({}));
  const decide = () => call('POST', '/api/admin/requests/3/decision', { headers: asUser(6), body: { decision: 'done' } });

  // Family A has application 7 still submitted
  const blocked = await decide();
  assert.equal(blocked.status, 409);
  assert.equal(removed.people, undefined);

  allApps.forEach((a) => { if (a.FamilyID === 'FAM-A') a.Status = a.AppID === 4 ? 'Paid' : 'Rejected'; });
  draftStore['FAM-A'] = { FamilyID: 'FAM-A', Step: 1, Answers: {} };
  noticeStore.push({ MemberID: 1, FamilyID: 'FAM-A', AppID: 4, Kind: 'paid', At: new Date(), ReadAt: null });
  const done = await decide();
  assert.equal(done.status, 200);
  assert.deepEqual(removed.people, { FamilyID: 'FAM-A' });
  assert.deepEqual(removed.accounts, { FamilyID: 'FAM-A' });
  assert.equal(draftStore['FAM-A'], undefined); // the half-filled form goes too
  assert.equal(noticeStore.some((n) => n.FamilyID === 'FAM-A'), false); // and the notices
  assert.deepEqual(removed.apps.AppID.$in, [7]); // the rejected one goes
  const paid = allApps.find((a) => a.AppID === 4);
  assert.deepEqual(paid.Details, { erased: true }); // the paid one stays, without its answers
  assert.ok(auditStore.some((e) => e.Action === 'family data erased' && e.Detail.applicationsKept === 1));
});

test('a paid-out loan, or a staff member in the family, stops the deletion', async () => {
  const rows = privacyStore();
  rows.push({ RequestID: 4, FamilyID: 'FAM-A', Kind: 'erasure', Text: 'Delete', Status: 'Open', save: async () => {} });
  rows.push({ RequestID: 5, FamilyID: 'FAM-S', Kind: 'erasure', Text: 'Delete', Status: 'Open', save: async () => {} });
  allApps.forEach((a) => { if (a.FamilyID === 'FAM-A') { a.Status = 'Paid'; a.Category = 'Education Loan'; } });
  const loan = await call('POST', '/api/admin/requests/4/decision', { headers: asUser(6), body: { decision: 'done' } });
  assert.equal(loan.status, 409);
  assert.match(loan.json.message, /loan/);
  allApps.forEach((a) => { if (a.FamilyID === 'FAM-S') a.Status = 'Rejected'; });
  const staff = await call('POST', '/api/admin/requests/5/decision', { headers: asUser(6), body: { decision: 'done' } });
  assert.equal(staff.status, 409);
  assert.match(staff.json.message, /staff role/);
});

test('an approved loan, at any step after approval, stops the deletion and the removal of the student', async () => {
  const rows = privacyStore();
  rows.push({ RequestID: 6, FamilyID: 'FAM-A', Kind: 'erasure', Text: 'Delete', Status: 'Open', save: async () => {} });
  const deleted = [];
  for (const [model, method] of [[Application, 'deleteMany'], [FamilyMember, 'deleteMany'], [Household, 'deleteOne'], [Member, 'deleteMany']]) {
    mock.method(model, method, async () => { deleted.push(method); return {}; });
  }
  for (const status of ['Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned']) {
    allApps.forEach((a) => { if (a.FamilyID === 'FAM-A') { a.Status = status; a.Category = 'Education Loan'; } });
    const erase = await call('POST', '/api/admin/requests/6/decision', { headers: asUser(6), body: { decision: 'done' } });
    assert.equal(erase.status, 409, status);
    assert.match(erase.json.message, /loan has been approved/, status);
    const remove = await call('DELETE', '/api/family/10', { headers: asUser(1) });
    assert.equal(remove.status, 409, status);
    assert.ok(familyStore.some((m) => m.FamilyMemberID === 10), status);
  }
  assert.deepEqual(deleted, []);
  assert.equal(rows[0].Status, 'Open');
});

test('the privacy contact is set by an Administrator only, and families see it', async () => {
  privacyStore();
  const put = (user, body) => call('PUT', '/api/admin/settings', { headers: asUser(user), body });
  assert.equal((await put(1, { privacyContact: { name: 'X', contact: 'y' } })).status, 403);
  assert.equal((await put(6, { privacyContact: { name: 'Only a name' } })).status, 400);
  assert.equal((await put(6, { privacyContact: { name: 'Mandal office', contact: 'office@example.com' } })).status, 200);
  const seen = await call('GET', '/api/family/requests', { headers: asUser(1) });
  assert.deepEqual(seen.json.privacyContact, { name: 'Mandal office', contact: 'office@example.com' });
});

test('staff opening an application or a family is recorded, without the personal data', async () => {
  assert.equal((await call('GET', '/api/officer/applications/5', { headers: asUser(3) })).status, 200);
  const opened = auditStore.find((e) => e.Action === 'application opened');
  assert.equal(opened.ByMemberID, 3);
  assert.equal(opened.Detail.appId, 5);
  assert.equal(JSON.stringify(opened).includes('123456'), false); // never the income or other details
  households['FAM-W'] = { FamilyID: 'FAM-W', Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Wita W' };
  await call('GET', '/api/officer/families/FAM-W', { headers: asUser(3) });
  assert.ok(auditStore.some((e) => e.Action === 'family opened' && e.ByMemberID === 3));
});

test('only an Administrator reads the activity log', async () => {
  mock.method(AuditLog, 'find', () => ({ sort: () => ({ skip: () => ({ limit: async () => auditStore }) }) }));
  mock.method(AuditLog, 'countDocuments', async () => auditStore.length);
  mock.method(AuditLog, 'distinct', async () => ['role changed']);
  for (const user of [1, 3, 4, 5]) assert.equal((await call('GET', '/api/admin/activity', { headers: asUser(user) })).status, 403);
  auditStore.push({ At: new Date(), ByName: 'Ada Admin', ByMemberID: 6, Action: 'role changed', Target: 'X', Detail: {} });
  const r = await call('GET', '/api/admin/activity', { headers: asUser(6) });
  assert.equal(r.status, 200);
  assert.equal(r.json.entries[0].Action, 'role changed');
});

test('the activity log filters by person, by day (Indian time) and for the live view, and a name is never a pattern', async () => {
  let seen = null;
  let skipped = null;
  let limited = null;
  mock.method(AuditLog, 'find', (q) => { seen = q; return { sort: () => ({ skip: (n) => { skipped = n; return { limit: async (m) => { limited = m; return []; } }; } }) }; });
  mock.method(AuditLog, 'countDocuments', async () => 312);
  mock.method(AuditLog, 'distinct', async () => []);
  const get = (qs) => call('GET', `/api/admin/activity?${qs}`, { headers: asUser(6) });

  assert.equal((await get('by=Vera')).status, 200);
  assert.equal(seen.ByName.$regex, 'Vera');
  assert.equal(seen.ByName.$options, 'i');
  await get(`by=${encodeURIComponent('.*(a+)+$')}`);
  assert.equal(seen.ByName.$regex, String.raw`\.\*\(a\+\)\+\$`); // taken as plain text, never as a pattern

  await get('from=2026-11-24&to=2026-11-24');
  assert.equal(seen.At.$gte.toISOString(), '2026-11-23T18:30:00.000Z'); // midnight in India
  assert.equal(seen.At.$lte.toISOString(), '2026-11-24T18:29:59.999Z');

  await get('after=2026-11-24T10:00:00.000Z');
  assert.equal(seen.At.$gt.toISOString(), '2026-11-24T10:00:00.000Z');

  await get('from=not-a-day&after=nonsense&action[$ne]=x');
  assert.equal(seen.At, undefined); // anything that is not a date or a day is ignored
  assert.equal(seen.Action, undefined);

  // Page by page, with the total; only the allowed page sizes; nonsense falls back to page 1 of 10
  const p3 = (await get('page=3&limit=25')).json;
  assert.deepEqual([skipped, limited, p3.total, p3.page, p3.limit, p3.pages], [50, 25, 312, 3, 25, 13]);
  const odd = (await get('page=-4&limit=9999')).json;
  assert.deepEqual([skipped, limited, odd.page, odd.limit], [0, 10, 1, 10]);
  assert.equal((await get('limit=50')).json.limit, 10); // only 10 or 25 a page
});

test('sign out everywhere ends older sign-ins, for yourself or by an Administrator', async () => {
  const person = MEMBERS.find((m) => m.MemberID === 1);
  const old = { Authorization: `Bearer ${jwt.sign({ memberID: 1, tv: 0 }, process.env.JWT_SECRET)}` };
  mock.method(Member, 'updateOne', async (q, update) => { const row = MEMBERS.find((m) => m.MemberID === q.MemberID); row.TokenVersion = (row.TokenVersion || 0) + (update.$inc?.TokenVersion || 0); return {}; });
  try {
    assert.equal((await call('GET', '/api/auth/me', { headers: old })).status, 200);
    assert.equal((await call('POST', '/api/auth/sign-out-everywhere', { headers: old })).status, 200);
    assert.equal((await call('GET', '/api/auth/me', { headers: old })).status, 401); // the old sign-in no longer works
    const fresh = { Authorization: `Bearer ${jwt.sign({ memberID: 1, tv: person.TokenVersion }, process.env.JWT_SECRET)}` };
    assert.equal((await call('GET', '/api/auth/me', { headers: fresh })).status, 200);
    // An Administrator can do it for anyone; nobody else can
    assert.equal((await call('POST', '/api/admin/members/1/sign-out', { headers: asUser(3) })).status, 403);
    assert.equal((await call('POST', '/api/admin/members/1/sign-out', { headers: asUser(6) })).status, 200);
    assert.equal((await call('GET', '/api/auth/me', { headers: fresh })).status, 401);
  } finally {
    person.TokenVersion = 0;
  }
});

test('sign out ends that sign-in on the server at once, refreshed passes included, and leaves other devices signed in', async () => {
  const pass = (sid) => ({ Authorization: `Bearer ${jwt.sign({ memberID: 1, tv: 0, ...(sid ? { sid } : {}) }, process.env.JWT_SECRET, { expiresIn: '32m' })}` });
  const phone = pass('a'.repeat(32));
  const laptop = pass('b'.repeat(32));
  const me = (headers) => call('GET', '/api/auth/me', { headers });
  // A fresh pass carries on the same sign-in
  const refreshed = await call('POST', '/api/auth/refresh', { headers: phone });
  assert.equal(refreshed.status, 200);
  assert.equal(jwt.decode(refreshed.json.token).sid, 'a'.repeat(32));
  const phoneNow = { Authorization: `Bearer ${refreshed.json.token}` };
  // Signing out on the phone ends it: the pass it used, and the older one too
  assert.equal((await call('POST', '/api/auth/sign-out', { headers: phoneNow })).status, 200);
  assert.equal((await me(phoneNow)).status, 401);
  assert.equal((await me(phone)).status, 401);
  assert.equal((await call('GET', '/api/family/FAM-A', { headers: phone })).status, 401);
  assert.equal((await call('POST', '/api/auth/refresh', { headers: phone })).status, 401); // cannot be renewed either
  // The laptop is another sign-in and stays signed in
  assert.equal((await me(laptop)).status, 200);
  // A pass from before this change (no sign-in name) still works, and its next fresh pass gets one
  const older = pass(null);
  assert.equal((await me(older)).status, 200);
  const named = await call('POST', '/api/auth/refresh', { headers: older });
  assert.match(jwt.decode(named.json.token).sid, /^[a-f0-9]{32}$/);
  // Signing in twice gives two different sign-ins
  testAccounts();
  process.env.DEV_LOGIN = 'true';
  try {
    const [x, y] = [await devLogin(1), await devLogin(1)];
    assert.notEqual(jwt.decode(x.json.token).sid, jwt.decode(y.json.token).sid);
  } finally {
    delete process.env.DEV_LOGIN;
  }
  // Nobody signs out without a sign-in
  assert.equal((await call('POST', '/api/auth/sign-out')).status, 401);
});

test('a staff member sets their own Busy or Away; colleagues see it in words, and it ends on its own', async () => {
  const { endOfIndiaDay } = require('../presence');
  const indiaDate = (n) => new Date(endOfIndiaDay(new Date(), n).getTime() + 330 * 60000).toISOString().slice(0, 10);
  const set = (user, body) => call('PUT', '/api/officer/status', { headers: asUser(user), body });
  const seenBy = async (user, id) => (await call('GET', '/api/officer/team', { headers: asUser(user) })).json.team.find((t) => t.MemberID === id);
  // Busy for an hour, then for the rest of today
  const busy = await set(3, { kind: 'Busy', for: '1h' });
  assert.equal(busy.status, 200);
  assert.match(busy.json.status.StatusText, /^Busy until \d{1,2}:\d{2} (am|pm)$/);
  const vera = await seenBy(4, 3);
  assert.equal(vera.Status, 'Busy');
  assert.equal(vera.StatusText, busy.json.status.StatusText);
  assert.ok(vera.Presence); // the automatic "Online now" / "Active today" still comes too
  assert.equal((await set(3, { kind: 'Busy', for: 'today' })).json.status.StatusText, 'Busy for the rest of today');
  // Away for 3 days, or until a date; their own page shows it too
  assert.match((await set(3, { kind: 'Away', days: 3 })).json.status.StatusText, /^Away until \d{1,2} [A-Z][a-z]{2}$/);
  const [y, mo, d] = indiaDate(10).split('-').map(Number);
  assert.equal((await set(3, { kind: 'Away', until: indiaDate(10) })).json.status.StatusText, `Away until ${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mo - 1]}`);
  assert.ok(y > 2000);
  assert.equal((await call('GET', '/api/officer/status', { headers: asUser(3) })).json.status.Status, 'Away');
  // It also comes with the top bar's regular check, for the dot on your own profile button (yours only)
  assert.equal((await call('GET', '/api/officer/summary', { headers: asUser(3) })).json.myStatus.Status, 'Away');
  assert.equal((await call('GET', '/api/officer/summary', { headers: asUser(4) })).json.myStatus, null);
  // Only the choices offered
  for (const body of [{ kind: 'Sleeping' }, { kind: 'Busy' }, { kind: 'Busy', for: '8h' }, { kind: 'Away', days: 30 }, { kind: 'Away', until: indiaDate(-1) },
    { kind: 'Away', until: indiaDate(32) }, { kind: 'Away', until: '2026-02-30' }, { kind: 'Away', until: 'soon' }]) {
    assert.equal((await set(3, body)).status, 400, JSON.stringify(body));
  }
  // Shown next to the name when passing an application to a colleague: a second Verifier, away, for the Administrator's
  // choice (Vera holds application 5 herself, so she is not offered it)
  MEMBERS.push({ MemberID: 8, Name: 'Vik Verifier', FamilyID: 'FAM-V', Role: 'Verifier', Email: 'vik@example.com', save: async () => {},
    Status: { Kind: 'Away', Until: endOfIndiaDay(new Date(), 3) } });
  const offered = (await call('GET', '/api/officer/applications/5', { headers: asUser(6) })).json.colleagues;
  assert.match(offered.find((c) => c.MemberID === 8).StatusText, /^Away until/);
  MEMBERS.pop();
  // Cleared early
  assert.equal((await set(3, { kind: null })).json.status, null);
  assert.equal((await seenBy(4, 3)).StatusText, undefined);
  // Ends on its own, and is then removed
  MEMBERS.find((m) => m.MemberID === 3).Status = { Kind: 'Busy', Until: new Date(Date.now() - 1000) };
  assert.equal((await seenBy(4, 3)).StatusText, undefined);
  assert.equal(MEMBERS.find((m) => m.MemberID === 3).Status, null);
  // Only your own: a member id in the request is ignored
  assert.equal((await set(4, { kind: 'Busy', for: '2h', memberId: 3 })).status, 200);
  assert.equal(MEMBERS.find((m) => m.MemberID === 3).Status, null);
  assert.equal(MEMBERS.find((m) => m.MemberID === 4).Status.Kind, 'Busy');
  // Staff only: families never set or see it, not even on the profile of the Verifier who decided their household
  MEMBERS.find((m) => m.MemberID === 3).Status = { Kind: 'Away', Until: endOfIndiaDay(new Date(), 3) };
  Object.assign(households['FAM-A'], { DecidedBy: 3, DecidedByName: 'Vera Verifier', DecidedAt: new Date() });
  const decider = await call('GET', '/api/family/people/3', { headers: asUser(1) });
  assert.equal(decider.status, 200);
  assert.equal(/Away|Busy|StatusText|"Status"/.test(JSON.stringify(decider.json)), false);
  const regStatus = await call('GET', '/api/family/registration/status', { headers: asUser(1) });
  assert.equal(/Away until|StatusText/.test(JSON.stringify(regStatus.json)), false);
  assert.equal((await set(1, { kind: 'Busy', for: '1h' })).status, 403);
  assert.equal((await call('GET', '/api/officer/status', { headers: asUser(1) })).status, 403);
  assert.equal((await call('GET', '/api/officer/team', { headers: asUser(1) })).status, 403);
  assert.equal((await call('PUT', '/api/officer/status', { body: { kind: 'Busy', for: '1h' } })).status, 401);
});

test('an Administrator chooses which staff roles may open documents; others are refused before anything is shown', async () => {
  docStore.push({ DocID: 900, AppID: 5, FamilyID: 'FAM-B', DocType: 'Income Certificate', FileName: 'a.pdf', StorageKey: 'missing-key', MimeType: 'application/pdf', Size: 3 });
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { documentRoles: ['Hacker'] } })).status, 400);
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { documentRoles: ['Committee'] } })).status, 200);
  const refused = await call('GET', '/api/applications/5/documents/900/file', { headers: asUser(3) });
  assert.equal(refused.status, 403);
  assert.equal(auditStore.some((e) => e.Action === 'document opened'), false);
  const allowed = await call('GET', '/api/applications/5/documents/900/file', { headers: asUser(4) });
  assert.notEqual(allowed.status, 403); // the Committee may (the test file itself is not there)
});

// ── The server's own 30-minute limit (spec A4) ─────────────────
test('a sign-in pass lasts about 30 minutes, is renewed only while it still works, and an expired one is refused', async () => {
  const fresh = await call('POST', '/api/auth/refresh', { headers: asUser(1) });
  assert.equal(fresh.status, 200);
  const { exp, iat, memberID } = jwt.decode(fresh.json.token);
  assert.equal(memberID, 1);
  assert.ok(exp - iat <= 32 * 60 && exp - iat >= 30 * 60); // never the old 7 or 30 days

  assert.equal((await call('POST', '/api/auth/refresh')).status, 401); // needs a sign-in
  const expired = jwt.sign({ memberID: 1, tv: 0, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET);
  assert.equal((await call('POST', '/api/auth/refresh', { headers: { Authorization: `Bearer ${expired}` } })).status, 401);
  assert.equal((await call('GET', '/api/auth/me', { headers: { Authorization: `Bearer ${expired}` } })).status, 401);

  // The test sign-in gives the same short pass
  testAccounts();
  process.env.DEV_LOGIN = 'true';
  try {
    const demo = await call('POST', '/api/auth/dev-login', { body: { memberId: 1 }, headers: { 'Content-Type': 'application/json' } });
    assert.equal(demo.status, 200);
    const t = jwt.decode(demo.json.token);
    assert.ok(t.exp - t.iat <= 32 * 60);
  } finally {
    process.env.DEV_LOGIN = 'false';
  }
});

// ── What staff see of the new answers (spec §5.3) ──────────────
test('the committee sees the family\'s reason, board and other new answers, but never the income, occupations or the student\'s mobile', async () => {
  const app = allApps.find((a) => a.AppID === 12); // at the committee
  app.Details.answers = {
    ...app.Details.answers, board: 'CBSE', courseYears: 3, reason: 'Fees are too high for us.', achievements: 'Chess winner',
    tuitionFees: 1500, dependents: 4, siblingsInCollege: 1, bpmYears: 3, resultStatus: 'known',
    fatherOccupation: 'Farming', motherOccupation: 'Homemaker', studentMobile: '9876543210',
  };
  const r = await call('GET', '/api/officer/applications/12', { headers: asUser(4) });
  assert.equal(r.status, 200);
  const seen = r.json.application;
  assert.equal(seen.About.reason, 'Fees are too high for us.');
  assert.equal(seen.About.board, 'CBSE');
  assert.equal(seen.Costs.tuitionFees, 1500);
  const text = JSON.stringify(r.json);
  for (const hidden of ['123456', 'Farming', 'Homemaker', '9876543210']) assert.equal(text.includes(hidden), false, hidden);

  // The Verifier is shown even less: none of it
  const v = await call('GET', '/api/officer/applications/5', { headers: asUser(3) });
  assert.equal(v.json.application.About, undefined);
});

// ── Email is required for adults (owner, 22 Nov 2026) ──────────
test('an adult must give an email address, a child is never asked, and registering waits for every adult\'s email', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const adult = { name: 'Mail A', relation: 'Brother', dob: '1990-01-01', mobile: '9876500060' };
  const none = await addMember(1, { ...adult, email: '' });
  assert.equal(none.status, 400);
  assert.match(none.json.message, /email/i);
  assert.equal((await addMember(1, { ...adult, email: 'not-an-email' })).status, 400);
  assert.equal((await addMember(1, { ...adult, email: 'shared@example.com' })).status, 200);
  assert.equal((await addMember(1, { name: 'Mail C', relation: 'Son', dob: '2015-01-01', email: '' })).status, 200); // a child

  // An older saved adult without an email holds up registering until it is added
  delete households['FAM-A'];
  familyStore.push({ FamilyMemberID: 61, FamilyID: 'FAM-A', Name: 'Self A', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876500061', EducationLevel: 'Graduation - 3rd year', Occupation: 'Business' });
  await call('PUT', '/api/family/address', { headers: asUser(1), body: HOME });
  const blocked = await register(1);
  assert.equal(blocked.status, 400);
  assert.match(blocked.json.message, /email address for Self A/);
});

// ── Replies in the Team chat ───────────────────────────────────
test('staff can reply to a message: the reply quotes it, and its writer is told like a mention', async () => {
  assert.equal((await chat(3, { text: 'Who can check APP-26-0005 today?' })).status, 200);
  const asked = teamStore[teamStore.length - 1];
  const r = await chat(4, { text: 'I can, after lunch.', replyTo: asked.MessageID });
  assert.equal(r.status, 200);
  const reply = teamStore[teamStore.length - 1];
  assert.equal(reply.ReplyTo, asked.MessageID);
  assert.ok(reply.Mentions.includes(3)); // Vera, who asked, is told

  const seen = (await chatOf(3)).json.messages.find((m) => m.MessageID === reply.MessageID);
  assert.equal(seen.ReplyTo.MessageID, asked.MessageID);
  assert.equal(seen.ReplyTo.ByName, 'Vera Verifier');
  assert.match(seen.ReplyTo.Text, /Who can check/);
  assert.equal(seen.MentionsMe, true);

  // Replying to your own message tells nobody extra
  assert.equal((await chat(4, { text: 'Done now.', replyTo: reply.MessageID })).status, 200);
  assert.deepEqual(teamStore[teamStore.length - 1].Mentions, []);
});

test('a reply must answer a message that is still there, and a removed message is never quoted', async () => {
  assert.equal((await chat(3, { text: 'x', replyTo: 999999 })).status, 400);
  assert.equal((await chat(3, { text: 'x', replyTo: 'abc' })).status, 400);
  assert.equal((await chat(3, { text: 'Private detail here' })).status, 200);
  const original = teamStore[teamStore.length - 1];
  assert.equal((await chat(4, { text: 'Noted', replyTo: original.MessageID })).status, 200);
  const reply = teamStore[teamStore.length - 1];
  original.HiddenAt = new Date(); // an Administrator removed it
  assert.equal((await chat(4, { text: 'Again', replyTo: original.MessageID })).status, 400);
  const seen = (await chatOf(5)).json.messages.find((m) => m.MessageID === reply.MessageID);
  assert.equal(seen.ReplyTo.Hidden, true);
  assert.equal(seen.ReplyTo.Text, '');
  assert.equal(JSON.stringify(seen).includes('Private detail'), false);
});

// ── Parent or guardian consent for children (spec P21) ─────────
test('a child is saved only with a parent or guardian consent, recorded from the sign-in and kept on later edits', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const child = { name: 'Little A', relation: 'Daughter', dob: '2016-03-03', gender: 'Female' };
  const without = await addMember(1, { ...child, guardianConsent: false });
  assert.equal(without.status, 400);
  assert.match(without.json.message, /parent or guardian/);
  assert.equal((await addMember(1, { ...child, guardianConsent: 'yes' })).status, 400); // only a real tick counts

  const ok = await addMember(1, { ...child, guardianConsent: true, GuardianConsent: { ByMemberID: 99, ByName: 'Someone Else' } });
  assert.equal(ok.status, 200);
  const saved = familyStore.find((m) => m.Name === 'Little A');
  assert.equal(saved.GuardianConsent.ByMemberID, 1); // from the sign-in, never the browser
  assert.equal(saved.GuardianConsent.ByName, 'Asha A');
  assert.ok(saved.GuardianConsent.At instanceof Date);
  assert.ok(saved.GuardianConsent.Version);
  const given = saved.GuardianConsent.At;

  // Editing later does not ask again, and does not change who agreed or when
  const edit = await call('PUT', `/api/family/${saved.FamilyMemberID}`, { headers: asUser(7), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '1990-01-01', gender: 'Male', ...BASICS, ...child, name: 'Little A', guardianConsent: false } });
  assert.equal(edit.status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Little A').GuardianConsent.At, given);

  // An adult is never asked, and Self must be an adult
  assert.equal((await addMember(1, { name: 'Grown A', relation: 'Brother', dob: '1990-01-01', mobile: '9876500070', guardianConsent: false })).status, 200);
  const young = await addMember(4, { name: 'Young Self', relation: 'Self', dob: '2012-01-01' });
  assert.equal(young.status, 400);
  assert.match(young.json.message, /18 or over/);
});

test('an older child record without consent holds up registering and applying until it is given', async () => {
  delete households['FAM-A'];
  familyStore.push({ FamilyMemberID: 81, FamilyID: 'FAM-A', Name: 'Self A', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876500081', Email: 'self@example.com', EducationLevel: 'Graduation - 3rd year', Occupation: 'Business' });
  familyStore.push({ FamilyMemberID: 82, FamilyID: 'FAM-A', Name: 'Old Child', Relation: 'Son', DOB: '2014-01-01', EducationLevel: '5th Std', Occupation: 'Student' });
  await call('PUT', '/api/family/address', { headers: asUser(1), body: HOME });
  const blocked = await register(1);
  assert.equal(blocked.status, 400);
  assert.match(blocked.json.message, /Old Child/);

  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Accepted' };
  const apply = await submitApp(1, { studentId: 82, category: 'Scholarship', answers, requestedAmount: 10000 });
  assert.equal(apply.status, 400);
  assert.match(apply.json.message, /parent or guardian/);
});

test('a family is sent to the office only when the person marked Self is 18 or over', async () => {
  delete households['FAM-A'];
  familyStore.push({ FamilyMemberID: 83, FamilyID: 'FAM-A', Name: 'Teen Self', Relation: 'Self', DOB: '2012-01-01', EducationLevel: '10th Std', Occupation: 'Student' }); // an older record
  await call('PUT', '/api/family/address', { headers: asUser(1), body: HOME });
  const r = await register(1);
  assert.equal(r.status, 400);
  assert.match(r.json.message, /18 or over/);
});

// ── The family's stated size and the people listed (spec R55a) ──
test('a family is sent to the office only when the number it gave matches the people listed', async () => {
  delete households['FAM-A'];
  familyStore.push({ FamilyMemberID: 91, FamilyID: 'FAM-A', Name: 'Count Self', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876500091', Email: 'count@example.com', EducationLevel: 'Graduation - 3rd year', Occupation: 'Business' });
  await call('PUT', '/api/family/address', { headers: asUser(1), body: HOME });

  const notSaid = await register(1);
  assert.equal(notSaid.status, 400);
  assert.match(notSaid.json.message, /how many people/);

  households['FAM-A'].MemberCount = 4; // two are listed: Child A and Count Self
  const missing = await register(1);
  assert.equal(missing.status, 400);
  assert.match(missing.json.message, /said 4 .* 2 are listed/);
  assert.equal(households['FAM-A'].Status, 'Draft');

  households['FAM-A'].MemberCount = 1;
  const extra = await register(1);
  assert.equal(extra.status, 400);
  assert.match(extra.json.message, /listed 2 people, but said 1/);
  assert.match(extra.json.message, /said 1 is in your family/); // not "1 are"
  // Tagged, so the Family Hub opens the box to correct the number at once (owner, 26 Dec 2026)
  assert.deepEqual([extra.json.code, extra.json.listed, extra.json.said], ['FAMILY_SIZE', 2, 1]);

  assert.equal((await call('PUT', '/api/family/member-count', { headers: asUser(1), body: { memberCount: 2 } })).status, 200);
  assert.equal((await register(1)).status, 200);
});

test('the number is checked, saved only for your own family, and sent back with the family status', async () => {
  registering(); // these edits save at once; an accepted family's wait for a Verifier (spec R73)
  const put = (user, body) => call('PUT', '/api/family/member-count', { headers: asUser(user), body });
  for (const bad of [0, -1, 31, 'five', 2.5]) assert.equal((await put(1, { memberCount: bad })).status, 400, String(bad));
  assert.equal((await put(1, { memberCount: 5, familyId: 'FAM-B' })).status, 200);
  assert.equal(households['FAM-A'].MemberCount, 5); // from the sign-in, never the browser
  assert.notEqual(households['FAM-B'].MemberCount, 5);
  assert.equal((await call('GET', '/api/family/registration/status', { headers: asUser(1) })).json.memberCount, 5);
  assert.equal((await call('PUT', '/api/family/member-count', { body: { memberCount: 3 } })).status, 401);
});

// ── Requests that are too big or not valid JSON are refused plainly, not treated as server faults ──

test('an oversized request is refused as too large, and broken JSON as invalid, never as a server fault', async () => {
  const send = (raw) => fetch(base + '/api/family/address', { method: 'PUT', headers: { ...asUser(1), 'Content-Type': 'application/json' }, body: raw });
  const big = await send(JSON.stringify({ house: 'x'.repeat(300000) }));
  assert.equal(big.status, 413);
  const broken = await send('{"house":');
  assert.equal(broken.status, 400);
  assert.doesNotMatch(await broken.text(), /SyntaxError|node_modules|at \w+ \(/);
});

// ── Payments for the Administrator, and the download for Excel ──

test('only an Administrator lists and downloads payments; the download is safe in Excel and is recorded', async () => {
  const orders = [];
  const rows = [
    { PaymentID: 2, AppID: 14, Amount: 40000, PaidOn: new Date('2026-11-20T06:00:00Z'), Method: 'Cheque', Reference: '=HYPERLINK("http://evil.example","Click")', PaidTo: 'Asha "A" Patel', RecordedByName: 'Tara Trustee', RecordedAt: new Date('2026-11-20T06:00:00Z') },
    { PaymentID: 1, AppID: 15, Amount: 25000, PaidOn: new Date('2026-11-10T06:00:00Z'), Method: 'Bank transfer', Reference: 'UTR123', PaidTo: 'Ravi B', RecordedByName: 'Tara Trustee', RecordedAt: new Date('2026-11-10T06:00:00Z') },
  ];
  const apps = [{ AppID: 14, AppUID: 'APP-26-0014', ApplicantName: 'Child A', Category: 'Scholarship' }, { AppID: 15, AppUID: 'APP-26-0015', ApplicantName: 'Child B', Category: 'Education Loan' }];
  const seen = [];
  mock.method(Payment, 'find', (q) => {
    seen.push(q);
    const list = q.AppID?.$in ? rows.filter((r) => q.AppID.$in.includes(r.AppID)) : rows;
    return { select: async () => list, sort: (order) => { orders.push(order); return { skip: () => ({ limit: async () => list }), then: (ok, fail) => Promise.resolve(list).then(ok, fail) }; } };
  });
  mock.method(Application, 'find', (q) => ({ select: async () => (q.Category ? apps.filter((a) => a.Category === q.Category) : apps.filter((a) => q.AppID.$in.includes(a.AppID))) }));

  for (const user of [1, 3, 4, 5]) {
    assert.equal((await call('GET', '/api/admin/payments', { headers: asUser(user) })).status, 403);
    assert.equal((await call('GET', '/api/admin/payments/export', { headers: asUser(user) })).status, 403);
  }

  const list = (await call('GET', '/api/admin/payments', { headers: asUser(6) })).json;
  assert.deepEqual(list.totals, { amount: 65000, count: 2, scholarship: 40000, loan: 25000 });
  assert.equal(list.payments[0].Kind, 'Scholarship');
  assert.equal(list.payments[1].Kind, 'Loan');

  // Filters: loans only, a method, and days in Indian time
  await call('GET', '/api/admin/payments?kind=loan&method=Cheque&from=2026-11-01&to=2026-11-30', { headers: asUser(6) });
  const f = seen.at(-1);
  assert.deepEqual(f.AppID.$in, [15]);
  assert.equal(f.Method, 'Cheque');
  assert.equal(f.PaidOn.$gte.toISOString(), '2026-10-31T18:30:00.000Z');
  await call('GET', '/api/admin/payments?method=Cash&kind=anything', { headers: asUser(6) });
  // The order: largest first when asked; anything unknown is newest first
  await call('GET', '/api/admin/payments?sort=high', { headers: asUser(6) });
  assert.deepEqual(orders.at(-1), { Amount: -1, PaidOn: -1 });
  await call('GET', '/api/admin/payments?sort=%24where', { headers: asUser(6) });
  assert.deepEqual(orders.at(-1), { PaidOn: -1, PaymentID: -1 });
  // Names built into every object are not orders or kinds: newest first, no crash
  assert.equal((await call('GET', '/api/admin/payments?sort=constructor', { headers: asUser(6) })).status, 200);
  assert.deepEqual(orders.at(-1), { PaidOn: -1, PaymentID: -1 });
  assert.equal((await call('GET', '/api/admin/payments?kind=constructor', { headers: asUser(6) })).status, 200);
  assert.equal(seen.at(-1).AppID, undefined);
  assert.equal(seen.at(-1).Method, undefined);
  assert.equal(seen.at(-1).AppID, undefined);

  const before = auditStore.length;
  const res = await fetch(base + '/api/admin/payments/export', { headers: asUser(6) });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  assert.match(res.headers.get('content-disposition'), /attachment; filename="bharapar-setu-payments-\d{4}-\d{2}-\d{2}\.csv"/);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]); // the UTF-8 mark, so Excel reads names and the rupee sign correctly
  const csv = bytes.subarray(3).toString('utf8');
  assert.match(csv, /"Payment no.","Paid on","Application"/);
  assert.match(csv, /"'=HYPERLINK/); // a formula is kept as plain text, never run
  assert.match(csv, /"Asha ""A"" Patel"/); // quotes inside a value are doubled
  assert.match(csv, /,40000,/); // amounts stay numbers, so Excel can add them up
  const entry = auditStore.slice(before).find((e) => e.Action === 'payments downloaded');
  assert.equal(entry.ByMemberID, 6);
  assert.equal(entry.Detail.rows, 2);
  assert.ok(!JSON.stringify(entry).includes('UTR123')); // the record says what was downloaded, not the data
});

test('Admin > Users: only an Administrator, no private details, with filters, order and pages', async () => {
  const accounts = [
    { MemberID: 1, Name: 'Asha A', Email: 'asha@x.test', FamilyID: 'FAM-A', Role: 'Member', AnnualIncome: 999111, Mobile: '9876500001', CreatedAt: new Date('2026-01-05') },
    { MemberID: 3, Name: 'Vera Verifier', Email: 'vera@x.test', FamilyID: 'FAM-S', Role: 'Verifier', Designation: 'Office volunteer', CreatedAt: new Date('2026-02-01') },
    { MemberID: 2, Name: 'Bharat B', Email: 'bharat@x.test', FamilyID: 'FAM-B', Role: 'Member', CreatedAt: new Date('2026-03-01') },
  ];
  let seen = null;
  const found = () => accounts.filter((m) => !seen?.Role || (seen.Role.$in ? seen.Role.$in.includes(m.Role) : seen.Role.$nin ? !seen.Role.$nin.includes(m.Role) : m.Role === seen.Role));
  mock.method(Member, 'countDocuments', async (q) => { seen = q; return found().length; });
  mock.method(Member, 'find', (q) => { seen = q; const rows = () => found().sort((a, b) => b.CreatedAt - a.CreatedAt);
    return { sort: () => ({ skip: (n) => ({ limit: async (m) => rows().slice(n, n + m) }), then: (ok, fail) => Promise.resolve(rows()).then(ok, fail) }) }; });
  mock.method(Household, 'find', async () => [{ FamilyID: 'FAM-A', Status: 'Accepted' }, { FamilyID: 'FAM-B', Status: 'Pending' }]);
  mock.method(Household, 'distinct', async () => ['FAM-A', 'FAM-B']);
  mock.method(FamilyMember, 'find', async () => [{ FamilyID: 'FAM-A' }, { FamilyID: 'FAM-A' }, { FamilyID: 'FAM-B' }]);
  mock.method(Application, 'find', async () => [{ FamilyID: 'FAM-A', Status: 'Paid' }, { FamilyID: 'FAM-A', Status: 'In Review' }, { FamilyID: 'FAM-B', Status: 'Submitted' }]);

  for (const user of [1, 3, 4, 5]) assert.equal((await call('GET', '/api/admin/users', { headers: asUser(user) })).status, 403);
  assert.equal((await call('GET', '/api/admin/users')).status, 401);

  const r = await call('GET', '/api/admin/users', { headers: asUser(6) });
  assert.equal(r.status, 200);
  assert.equal(r.json.total, 3);
  const asha = r.json.users.find((u) => u.MemberID === 1);
  assert.deepEqual([asha.FamilyStatus, asha.People, asha.Applications, asha.OpenApplications], ['Accepted', 2, 2, 1]);
  assert.equal(r.json.users.find((u) => u.MemberID === 3).FamilyStatus, 'none'); // not registered
  for (const secret of ['999111', '9876500001', 'AnnualIncome', 'Mobile', 'GoogleId']) assert.equal(JSON.stringify(r.json).includes(secret), false, secret);

  // The search is plain text; role and status narrow; nonsense is ignored
  await call('GET', `/api/admin/users?q=${encodeURIComponent('a.*(')}`, { headers: asUser(6) });
  assert.equal(seen.$or[0].Name.$regex, String.raw`a\.\*\(`);
  await call('GET', '/api/admin/users?role=staff', { headers: asUser(6) });
  assert.ok(seen.Role.$in.includes('Verifier'));
  await call('GET', '/api/admin/users?role=Trustee&status=Pending', { headers: asUser(6) });
  assert.equal(seen.Role, 'Trustee');
  assert.deepEqual(seen.FamilyID.$in, ['FAM-A', 'FAM-B']);
  await call('GET', '/api/admin/users?status=none', { headers: asUser(6) });
  assert.deepEqual(seen.FamilyID.$nin, ['FAM-A', 'FAM-B']);
  await call('GET', '/api/admin/users?role=God&status=x', { headers: asUser(6) });
  assert.equal(seen.Role, undefined);
  assert.equal(seen.FamilyID, undefined);

  // Most applications first, counted over everyone who matches; then pages
  const most = (await call('GET', '/api/admin/users?sort=apps', { headers: asUser(6) })).json;
  assert.equal(most.users[0].FamilyID, 'FAM-A');
  const paged = (await call('GET', '/api/admin/users?limit=10&page=2', { headers: asUser(6) })).json;
  assert.deepEqual([paged.page, paged.users.length, paged.pages], [2, 0, 1]);
  assert.equal((await call('GET', '/api/admin/users?limit=500', { headers: asUser(6) })).json.limit, 10);
});

test('Admin > Users > a person: only an Administrator, no private details, and the opening is recorded', async () => {
  mock.method(Household, 'findOne', async () => ({ FamilyID: 'FAM-A', Status: 'Accepted', RegisteredByName: 'Asha A', RegisteredAt: new Date('2026-01-05'), Address: { Street: 'Secret Street' } }));
  mock.method(FamilyMember, 'find', async () => [
    { FamilyMemberID: 10, FamilyID: 'FAM-A', Name: 'Child A', Relation: 'Son', DOB: '2010-06-01', Occupation: 'Student', Education: 'Class 11', SchoolCollege: 'Shree Bharapar Vidyalaya', AnnualIncome: 0, Mobile: '' },
    { FamilyMemberID: 11, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', DOB: '1980-01-01', Occupation: 'Salaried job', AnnualIncome: 999111, Mobile: '9876500001', BloodGroup: 'O+' },
  ]);
  mock.method(Application, 'find', async () => [{ AppID: 4, AppUID: 'APP-A-4', FamilyID: 'FAM-A', ApplicantName: 'Child A', Category: 'Scholarship', Status: 'In Review', CurrentStep: 2, AmountRequested: 40000, Details: { answers: { fatherMonthlyIncome: 77777 } } }]);
  const rows = privacyStore();
  rows.push({ RequestID: 1, FamilyID: 'FAM-A', Kind: 'complaint', Text: 'Private words', Status: 'Open', At: new Date() });
  mock.method(AuditLog, 'find', () => ({ sort: () => ({ limit: async () => [{ At: new Date(), Action: 'family member added', Target: 'FAM-A' }] }) }));

  for (const user of [1, 3, 4, 5]) assert.equal((await call('GET', '/api/admin/users/1', { headers: asUser(user) })).status, 403);
  assert.equal((await call('GET', '/api/admin/users/1')).status, 401);
  assert.equal((await call('GET', '/api/admin/users/abc', { headers: asUser(6) })).status, 400);
  assert.equal((await call('GET', '/api/admin/users/999', { headers: asUser(6) })).status, 404);

  const before = auditStore.length;
  const r = await call('GET', '/api/admin/users/1', { headers: asUser(6) });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.Name, 'Asha A');
  assert.equal(r.json.family.Status, 'Accepted');
  assert.deepEqual(r.json.people.map((p) => p.Name), ['Child A', 'Asha A']);
  assert.equal(r.json.people[0].Studying, 'Class 11, Shree Bharapar Vidyalaya');
  assert.equal(typeof r.json.people[0].Age, 'number');
  assert.equal(r.json.applications[0].AppUID, 'APP-A-4');
  assert.equal(r.json.requests[0].Kind, 'complaint');
  assert.equal(r.json.activity[0].Action, 'family member added');
  const text = JSON.stringify(r.json);
  for (const secret of ['999111', '9876500001', 'Secret Street', '1980-01-01', 'O+', '77777', 'Private words']) assert.equal(text.includes(secret), false, secret);
  const entry = auditStore.slice(before).find((e) => e.Action === 'user details opened');
  assert.deepEqual([entry.ByMemberID, entry.Target, entry.Detail.memberId], [6, 'FAM-A', 1]);
  // A staff member's own Busy or Away shows on their page; a family member has none
  const { endOfIndiaDay } = require('../presence');
  MEMBERS.find((m) => m.MemberID === 3).Status = { Kind: 'Away', Until: endOfIndiaDay(new Date(), 2) };
  MEMBERS.find((m) => m.MemberID === 1).Status = { Kind: 'Busy', Until: endOfIndiaDay(new Date()) }; // never set for a family; ignored if it were
  assert.match((await call('GET', '/api/admin/users/3', { headers: asUser(6) })).json.user.StatusText, /^Away until/);
  assert.equal((await call('GET', '/api/admin/users/1', { headers: asUser(6) })).json.user.StatusText, undefined);
});

test('only an Administrator downloads applications, families and the activity log; the files hold no income or private details', async () => {
  const csvOf = async (path) => {
    const res = await fetch(base + path, { headers: asUser(6) });
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    return bytes.subarray(3).toString('utf8');
  };
  for (const path of ['/api/admin/applications/export', '/api/admin/families/export', '/api/admin/activity/export']) {
    for (const user of [1, 3, 4, 5]) assert.equal((await call('GET', path, { headers: asUser(user) })).status, 403, `${path} as ${user}`);
    assert.equal((await call('GET', path)).status, 401);
  }

  // Applications: the numbers and where each stands, never the family's answers
  const apps = await csvOf('/api/admin/applications/export?year=2026-27&kind=loan');
  assert.match(apps, /^"Application","Family ID","Student","Kind"/);
  assert.equal(apps.includes('fatherMonthlyIncome'), false);
  let entry = auditStore.find((e) => e.Action === 'applications downloaded');
  assert.deepEqual([entry.ByMemberID, entry.Detail.year, entry.Detail.kind], [6, '2026-27', 'loan']);

  // Families: counts only, no income, jobs, numbers or address
  waiting();
  households['FAM-W'].Address = { Street: 'Main Road' };
  const fams = await csvOf('/api/admin/families/export?status=Pending');
  assert.match(fams, /"FAM-W","Waiting to be accepted","Wita W"/);
  assert.equal(fams.includes('FAM-A'), false); // only the status asked for
  for (const secret of ['999111', 'Secret job', 'Main Road']) assert.equal(fams.includes(secret), false, secret);
  entry = auditStore.find((e) => e.Action === 'families downloaded');
  assert.equal(entry.Detail.status, 'Pending');

  // The activity log: the same filters as the page; the record of the download does not repeat a searched name
  let seen = null;
  mock.method(AuditLog, 'find', (q) => { seen = q; return { sort: () => ({ skip: () => ({ limit: async () => [
    { At: new Date('2026-11-24T04:30:00Z'), ByName: 'Vera Verifier', Action: 'family accepted', Target: 'FAM-W', Detail: { reason: '' } },
  ] }) }) }; });
  const log = await csvOf('/api/admin/activity/export?action=family%20accepted&by=Vera&from=2026-11-01&before=2026-11-02T00:00:00Z');
  assert.equal(seen.Action, 'family accepted');
  assert.equal(seen.At.$lt, undefined); // paging is not part of a download
  assert.match(log, /"2026-11-24 10:00","Vera Verifier","family accepted","FAM-W"/);
  entry = auditStore.find((e) => e.Action === 'activity log downloaded');
  assert.equal(JSON.stringify(entry).includes('Vera'), false);
});

// ── The family reference, like BPM-NANDA-0001-2026 ──────────────

test('the reference uses the head\'s surname, a count for that surname, and the year accepted', async () => {
  const { headOf, surnameKey, format } = require('../familyRef');
  assert.equal(surnameKey('Rahul Raju Nanda'), 'NANDA');
  assert.equal(surnameKey('  asha  b. Shah-Patel '), 'SHAHPATEL');
  assert.equal(surnameKey(''), 'FAMILY');
  assert.equal(format('NANDA', 7), 'BPM-NANDA-0007');
  // The oldest adult is the head, whatever order the people were added in
  const people = [{ Name: 'Kid K Mange', Relation: 'Son', DOB: '2015-01-01' }, { Name: 'A B Nanda', Relation: 'Self', DOB: '1985-05-05' }, { Name: 'G H Mav', Relation: 'Father', DOB: '1955-02-02' }];
  assert.equal(headOf(people).Name, 'G H Mav');
});

test('accepting a family gives it a reference once; each surname counts on its own; the activity log never holds the surname', async () => {
  const { RefCounter } = require('../models');
  const counters = {};
  mock.method(RefCounter, 'findByIdAndUpdate', async (id) => { counters[id] = (counters[id] || 0) + 1; return { seq: counters[id] }; });
  waiting();
  households['FAM-W2'] = { FamilyID: 'FAM-W2', Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Nina N' };
  households['FAM-W3'] = { FamilyID: 'FAM-W3', Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Nari N' };
  familyStore.find((m) => m.FamilyID === 'FAM-W').Name = 'Wita Raj Nanda';
  familyStore.push({ FamilyMemberID: 33, FamilyID: 'FAM-W2', Name: 'Nina Raj Nanda', Relation: 'Self', DOB: '1975-01-01' });
  familyStore.push({ FamilyMemberID: 34, FamilyID: 'FAM-W3', Name: 'Nari Raj Mange', Relation: 'Self', DOB: '1975-01-01' });
  const before = auditStore.length;
  for (const id of ['FAM-W', 'FAM-W2', 'FAM-W3']) assert.equal((await decide(3, id, { decision: 'accept' })).status, 200);
  assert.equal(households['FAM-W'].FamilyRef, 'BPM-NANDA-0001');
  assert.ok(households['FAM-W'].JoinedAt instanceof Date); // the day they joined is saved
  assert.equal(households['FAM-W2'].FamilyRef, 'BPM-NANDA-0002');
  assert.equal(households['FAM-W3'].FamilyRef, 'BPM-MANGE-0001'); // another surname starts again at 1
  assert.equal(JSON.stringify(auditStore.slice(before)).includes('NANDA'), false);
  // Asking again never changes it or uses another number
  const { assignReference } = require('../familyRef');
  assert.equal(await assignReference(households['FAM-W']), 'BPM-NANDA-0001');
  assert.equal(counters.NANDA, 2);
  // A family sent back gets none
  households['FAM-W4'] = { FamilyID: 'FAM-W4', Status: 'Pending', RegisteredAt: new Date() };
  assert.equal((await decide(3, 'FAM-W4', { decision: 'not accept', reason: 'Please list your parents.' })).status, 200);
  assert.equal(households['FAM-W4'].FamilyRef, undefined);
});

test('a family sees only its own reference; staff can search by it', async () => {
  households['FAM-A'].FamilyRef = 'BPM-ASHA-0001';
  households['FAM-B'].FamilyRef = 'BPM-BHARAT-0001';
  assert.equal((await call('GET', '/api/family/registration/status', { headers: asUser(1) })).json.familyRef, 'BPM-ASHA-0001');
  assert.equal((await call('GET', '/api/family/registration/status', { headers: asUser(2) })).json.familyRef, 'BPM-BHARAT-0001');
  assert.deepEqual((await families(3, '?status=Accepted&q=BHARAT-0001')).json.families.map((f) => f.FamilyID), ['FAM-B']);
});

// ── The half-filled "add family member" form is kept ────────────

test('a half-filled form is saved for the household, read back, and kept only for the signed-in family', async () => {
  const draft = { form: { firstName: 'Neha', surnamePick: 'Mange', lastName: 'Mange' }, address: { house: '12' }, family: { memberCount: '4' }, own: {} };
  assert.equal((await call('GET', '/api/family/member-draft/0')).status, 401);
  assert.equal((await call('PUT', '/api/family/member-draft/0', { headers: asUser(1), body: { data: draft } })).status, 200);
  const mine = await call('GET', '/api/family/member-draft/0', { headers: asUser(1) });
  assert.equal(mine.json.draft.Data.form.firstName, 'Neha');
  assert.equal(mine.json.draft.SavedByName, 'Asha A'); // from the sign-in, never the browser
  // Another family sees nothing, and cannot reach this one's by sending its ID
  assert.equal((await call('GET', '/api/family/member-draft/0', { headers: asUser(2) })).json.draft, null);
  await call('PUT', '/api/family/member-draft/0', { headers: asUser(2), body: { familyId: 'FAM-A', data: { form: { firstName: 'Bob' } } } });
  assert.equal((await call('GET', '/api/family/member-draft/0', { headers: asUser(1) })).json.draft.Data.form.firstName, 'Neha');
  assert.equal(memberDraftStore['FAM-B:-2'].Data.form.firstName, 'Bob');
  // Deleting only removes the family's own
  assert.equal((await call('DELETE', '/api/family/member-draft/0', { headers: asUser(2) })).status, 200);
  assert.ok(memberDraftStore['FAM-A:-1'] && !memberDraftStore['FAM-B:-2']);
});

test('the half-filled form is checked: odd shapes are refused, the parent\'s consent is never kept, and only the family\'s own people can have one', async () => {
  const put = (id, data, user = 1) => call('PUT', `/api/family/member-draft/${id}`, { headers: asUser(user), body: { data } });
  for (const bad of [null, [], { other: {} }, { form: [] }, { form: { 'bad key!': 'x' } }, { form: { a: { nested: 1 } } }, { form: { a: 'x'.repeat(4001) } }, { $where: {} }]) {
    assert.equal((await put(0, bad)).status, 400);
  }
  assert.equal((await call('GET', '/api/family/member-draft/abc', { headers: asUser(1) })).status, 400);
  assert.equal((await call('GET', '/api/family/member-draft/-1', { headers: asUser(1) })).status, 400);
  assert.equal((await put(0, { form: { firstName: 'Neha' }, where: { step: 3 } })).status, 200); // the step they reached is kept too
  assert.equal(memberDraftStore['FAM-A:-1'].Data.where.step, 3);
  assert.equal((await put(0, { where: 3 })).status, 400);
  assert.equal((await put(0, { form: { firstName: 'Neha', guardianConsent: true } })).status, 200);
  assert.equal(memberDraftStore['FAM-A:-1'].Data.form.guardianConsent, undefined);
  assert.equal((await put(10, { form: { firstName: 'Child' } })).status, 200); // FAM-A's own person
  assert.equal((await put(20, { form: { firstName: 'Spy' } })).status, 404); // FAM-B's person
  assert.equal(memberDraftStore['FAM-A:20'], undefined);
});

test('saving the person removes the half-filled form; it is in the family\'s download', async () => {
  const body = { educationLevel: 'No schooling', occupation: 'Not working', name: 'New Baby', relation: 'Son', dob: '2025-01-01', gender: 'Male', guardianConsent: true };
  await call('PUT', '/api/family/member-draft/0', { headers: asUser(1), body: { data: { form: { firstName: 'New' } } } });
  const data = await call('GET', '/api/family/my-data', { headers: asUser(1) });
  assert.equal(data.json.data.unsentFamilyMembers[0].Data.form.firstName, 'New');
  assert.equal((await call('POST', '/api/family/add', { headers: asUser(1), body })).status, 200);
  assert.equal(memberDraftStore['FAM-A:-1'], undefined);
});

test('a family keeps only its latest half-filled form, and nobody is handed another person\'s new-person form', async () => {
  // Asha (1) and Arun (7) are both in FAM-A
  await call('PUT', '/api/family/member-draft/0', { headers: asUser(1), body: { data: { form: { firstName: 'Kiran' } } } });
  assert.equal((await call('GET', '/api/family/member-draft/0', { headers: asUser(7) })).json.draft, null); // Arun does not get Asha's
  // Arun starts one: it is the latest, so Asha's is removed
  await call('PUT', '/api/family/member-draft/0', { headers: asUser(7), body: { data: { form: { firstName: 'Meena' } } } });
  assert.equal((await call('GET', '/api/family/member-draft/0', { headers: asUser(1) })).json.draft, null);
  assert.deepEqual(Object.keys(memberDraftStore).filter((k) => k.startsWith('FAM-A:')), ['FAM-A:-7']);
  assert.deepEqual((await call('GET', '/api/family/member-drafts', { headers: asUser(7) })).json.drafts.map((d) => [d.PersonID, d.Name]), [[0, 'Meena']]);
  // A change to someone listed replaces it in turn, and says when someone else typed it
  await call('PUT', '/api/family/member-draft/10', { headers: asUser(1), body: { data: { form: { firstName: 'Child' } } } });
  assert.deepEqual(Object.keys(memberDraftStore).filter((k) => k.startsWith('FAM-A:')), ['FAM-A:10']);
  const shared = (await call('GET', '/api/family/member-draft/10', { headers: asUser(7) })).json.draft;
  assert.equal(shared.Mine, false);
  assert.equal(shared.SavedByName, 'Asha A');
  assert.equal((await call('GET', '/api/family/member-draft/10', { headers: asUser(1) })).json.draft.Mine, true);
  assert.deepEqual((await call('GET', '/api/family/member-drafts', { headers: asUser(7) })).json.drafts.map((d) => d.PersonID), [10]);
  // Another family's forms are never touched
  await call('PUT', '/api/family/member-draft/0', { headers: asUser(2), body: { data: { form: { firstName: 'Bob' } } } });
  assert.ok(memberDraftStore['FAM-A:10'] && memberDraftStore['FAM-B:-2']);
});

test('an edit made on a form opened before someone else changed the person is refused, so their change is not undone', async () => {
  registering(); // edits save at once before the family is accepted
  const opened = (await call('GET', '/api/family/FAM-A', { headers: asUser(1) })).json.members.find((p) => p.FamilyMemberID === 10);
  assert.match(opened.Version, /^[0-9a-f]{16}$/);
  const form = { educationLevel: '5th Std', occupation: 'Not working', name: 'Child A', relation: 'Son', dob: '2010-01-01', gender: 'Male', guardianConsent: true };
  // Arun saves first, from the same version
  const first = await call('PUT', '/api/family/10', { headers: asUser(7), body: { ...form, schoolCollege: 'Navjivan School', version: opened.Version } });
  assert.equal(first.status, 200, first.json?.message);
  // Asha's form was opened before: refused, and Arun's change stays
  const stale = await call('PUT', '/api/family/10', { headers: asUser(1), body: { ...form, educationLevel: '6th Std', version: opened.Version } });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'PERSON_CHANGED');
  assert.equal(childA().EducationLevel, '5th Std'); // Arun's save stands
  // Opened again, it saves
  const fresh = (await call('GET', '/api/family/FAM-A', { headers: asUser(1) })).json.members.find((p) => p.FamilyMemberID === 10);
  assert.notEqual(fresh.Version, opened.Version);
  assert.equal((await call('PUT', '/api/family/10', { headers: asUser(1), body: { ...form, schoolCollege: 'Navjivan School', educationLevel: '6th Std', version: fresh.Version } })).status, 200);
});

test('a change from a tab still showing a family the person has since left or joined is refused', async () => {
  const r = await call('POST', '/api/family/add', { headers: { ...asUser(1), 'X-Family-Shown': 'FAM-B' }, body: { name: 'Wrong Family', relation: 'Son' } });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'FAMILY_CHANGED');
  assert.ok(!familyStore.some((p) => p.Name === 'Wrong Family'));
});

test('the half-filled form is deleted after 6 months, like the apply form', () => {
  const ttl = MemberDraft.schema.indexes().find(([fields]) => fields.UpdatedAt === 1);
  assert.ok(ttl && ttl[1].expireAfterSeconds > 0);
});

test('the Family Hub reminder lists only the family\'s own half-filled forms, by first name and date, never the details', async () => {
  await call('PUT', '/api/family/member-draft/0', { headers: asUser(1), body: { data: { form: { firstName: 'Neha', annualIncome: '999111' } } } });
  await call('PUT', '/api/family/member-draft/0', { headers: asUser(2), body: { data: { form: { firstName: 'Bob' } } } });
  const r = await call('GET', '/api/family/member-drafts', { headers: asUser(1) });
  assert.deepEqual(r.json.drafts.map((d) => [d.PersonID, d.Name]), [[0, 'Neha']]);
  assert.equal(JSON.stringify(r.json).includes('999111'), false);
  assert.equal((await call('GET', '/api/family/member-drafts', { headers: asUser(2) })).json.drafts[0].Name, 'Bob');
});

// ── Current level of education, and faculty or field of study ───

test('the level of education is one list from school to a doctorate, and the faculty is asked from the 11th Std up', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', name: `${Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 6) || 'kid'} Bharat Mange`, relation: 'Son', dob: '1980-01-01', mobile: '9876500055', email: 'family@example.com', occupation: 'Not working', ...extra } }); // an adult, so any level is possible
  for (const level of ['No schooling', 'Playgroup or Nursery', 'Junior KG', 'Senior KG', '1st Std', '2nd Std', '3rd Std', '11th Std', '12th Std', 'Diploma or ITI - 3rd year', 'Graduation - 5th year', 'Masters - 2nd year', 'Doctorate']) {
    assert.equal((await add({ educationLevel: level })).status, 200, level);
  }
  for (const level of ['Std 1 to 4', '13th Std', 'Masters - 3rd year', 'Graduation', '']) assert.equal((await add({ educationLevel: level })).status, 400, level);

  const faculty = (extra) => add({ educationLevel: '12th Std', ...extra });
  assert.equal((await faculty({ stream: 'Magic' })).status, 400);
  assert.equal((await faculty({ stream: 'Others' })).status, 400); // Others needs the name typed
  assert.equal((await faculty({ stream: 'Others', streamOther: '   ' })).status, 400);
  const before = familyStore.length;
  assert.equal((await faculty({ stream: 'Others', streamOther: ' Animation and design ' })).status, 200);
  assert.equal(familyStore[before].Stream, 'Animation and design'); // the typed name is what is kept
  assert.equal((await faculty({ stream: 'Commerce' })).status, 200);
  assert.equal(familyStore[before + 1].Stream, 'Commerce');
  assert.equal((await faculty({})).status, 200); // optional
  assert.equal(familyStore[before + 2].Stream, '');
  // Below the 11th Std no faculty is asked, so none is kept
  assert.equal((await add({ educationLevel: '9th Std', stream: 'Science' })).status, 200);
  assert.equal(familyStore[before + 3].Stream, '');
});

test('no numbers in a name, half-brother and half-sister are no longer offered, and Playgroup to KG keep no results', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, gender: 'Male', relation: 'Son', dob: '2020-01-01', occupation: 'Student', schoolCollege: 'Little Steps', educationLevel: 'Junior KG', guardianConsent: true, ...extra } });
  assert.equal((await add({ name: 'Ra2j B Mange' })).status, 400);
  assert.equal((await add({ name: 'Raj B4 Mange' })).status, 400);
  assert.equal((await add({ name: 'Ravi B Mange', relation: 'Half-brother' })).status, 400);
  assert.equal((await add({ name: 'Riya B Mange', relation: 'Half-sister' })).status, 400);
  assert.equal((await add({ name: 'Kavi B Mange', resultStatus: 'Result known', lastResultPct: '90' })).status, 200);
  const kg = familyStore.find((m) => m.Name === 'Kavi B Mange');
  assert.equal(kg.ResultStatus, '');
  assert.equal(kg.LastResultPct, null);
});

test('gender is never assumed; a level or Retired the person is too young for is refused; no board or hostel for small children', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const kid = { name: 'Diya B Mange', relation: 'Daughter', dob: `${new Date().getFullYear() - 4}-01-01`, occupation: 'Student', schoolCollege: 'Little Steps', educationLevel: 'Junior KG', guardianConsent: true };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '1990-01-01', gender: 'Female', ...kid, ...extra } });
  assert.equal((await add({ gender: undefined })).status, 400); // no gender sent: refused, never saved as Male
  assert.equal((await add({ educationLevel: 'Masters - 2nd year' })).status, 400); // a 4-year-old in Masters
  assert.equal((await add({ board: 'CBSE', inHostel: true })).status, 200);
  const diya = familyStore.find((m) => m.Name === 'Diya B Mange');
  assert.equal(diya.Board, '');
  assert.equal(diya.InHostel, false);
  const adult = { name: 'Ravi B Mange', relation: 'Brother', dob: `${new Date().getFullYear() - 25}-01-01`, mobile: '9876500077', email: 'family@example.com', educationLevel: '12th Std', gender: 'Male' };
  const addAdult = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, dob: '1990-01-01', ...adult, ...extra } });
  assert.equal((await addAdult({ occupation: 'Retired' })).status, 400); // retired at 25
  assert.equal((await addAdult({ occupation: 'Business', annualIncome: 100000 })).status, 200);
  assert.equal((await addAdult({ name: 'Ravi C Mange', aadhaarName: 'Ravi 2 Mange', occupation: 'Business', annualIncome: 1 })).status, 400);
  assert.equal((await addAdult({ name: 'Ravi D Mange', relation: 'Other Dependent', occupation: 'Business', annualIncome: 1 })).status, 400);
});

test('a date of birth is required for everyone, and names have only letters', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const kid = { gender: 'Female', relation: 'Daughter', dob: '2015-01-01', educationLevel: '5th Std', occupation: 'Not working', guardianConsent: true };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, ...kid, ...extra } });
  assert.equal((await add({ name: 'Nita B Mange', dob: '' })).status, 400); // even for a child
  for (const name of ['Ni.ta B Mange', 'Nita_B Mange', 'Nita B Mange!', "Nita B Mange'", 'Nita B -Mange', 'Nita2 B Mange']) assert.equal((await add({ name })).status, 400, name);
  // A hyphen or apostrophe between letters is fine, and a phone's curly apostrophe is kept as a plain one
  assert.equal((await add({ name: "Ravi-Kumar B D'Souza", aadhaarName: 'Ravi-Kumar B D\u2019Souza' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === "Ravi-Kumar B D'Souza").AadhaarName, "Ravi-Kumar B D'Souza");
  assert.equal((await add({ name: 'Nita B Mange', aadhaarName: 'N. B. Mange' })).status, 400);
  assert.equal((await add({ name: 'Nita  Bharat   Mange', aadhaarName: 'Nita  Bharat Mange' })).status, 200);
  const nita = familyStore.find((m) => m.Name === 'Nita Bharat Mange'); // extra spaces are tidied
  assert.equal(nita.AadhaarName, 'Nita Bharat Mange');
});


test('an occupation of Other needs it typed in, and it is kept only then', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const y = new Date().getFullYear();
  const adult = { maritalStatus: 'Unmarried', gender: 'Male', relation: 'Brother', dob: `${y - 30}-01-01`, mobile: '9876500044', email: 'family@example.com', educationLevel: '12th Std', annualIncome: 100000 };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', bpmMember: false, bhanuLifeMember: false, bpmLifetimeMember: false, ...adult, ...extra } });
  assert.equal((await add({ name: 'Ravi B Mange', occupation: 'Other' })).status, 400);
  assert.equal((await add({ name: 'Ravi B Mange', occupation: 'Other', occupationOther: '   ' })).status, 400);
  assert.equal((await add({ name: 'Ravi B Mange', occupation: 'Other', occupationOther: ' Electrician ' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Ravi B Mange').OccupationOther, 'Electrician');
  assert.equal((await add({ name: 'Sunil B Mange', occupation: 'Business', occupationOther: 'Ignored' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Sunil B Mange').OccupationOther, '');
});

test('adults answer the membership question; children are never asked; a change waits for the Verifier', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const y = new Date().getFullYear();
  const adult = { gender: 'Male', name: 'Ravi B Mange', relation: 'Brother', dob: `${y - 30}-01-01`, mobile: '9876500033', email: 'family@example.com', educationLevel: '12th Std', occupation: 'Business', annualIncome: 100000 };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { ...adult, ...extra } });
  assert.equal((await add({})).status, 400); // the question must be answered
  assert.equal((await add({ bpmMember: 'yes' })).status, 400); // a real Yes or No
  const member = { maritalStatus: 'Unmarried', bpmMember: true, bpmDepartment: 'Accounts', bpmCommittee: false, bhanuLifeMember: false };
  // the BPM Lifetime question must be answered too, with a real Yes or No, never assumed
  let r = await add(member);
  assert.equal(r.status, 400);
  assert.match(r.json.message, /BPM Lifetime membership/);
  assert.equal((await add({ ...member, bpmLifetimeMember: 'yes' })).status, 400);
  assert.equal((await add({ ...member, bpmLifetimeMember: true })).status, 200);
  const ravi = familyStore.find((m) => m.Name === 'Ravi B Mange');
  assert.deepEqual([ravi.BpmMember, ravi.BhanuLifeMember, ravi.BpmLifetimeMember], [true, null, true]); // Bhanu Samaj is no longer kept
  // A child is not asked, and nothing sent for them is kept
  assert.equal((await call('POST', '/api/family/add', { headers: asUser(1), body: { maritalStatus: 'Unmarried', gender: 'Male', name: 'Om B Mange', relation: 'Son', dob: `${y - 10}-01-01`, educationLevel: '4th Std', occupation: 'Not working', guardianConsent: true, bpmMember: true, bhanuLifeMember: true, bpmLifetimeMember: true } })).status, 200);
  const om = familyStore.find((m) => m.Name === 'Om B Mange');
  assert.deepEqual([om.BpmMember, om.BhanuLifeMember, om.BpmLifetimeMember], [null, null, null]);
});

test('a Mandal member chooses a department from the list; Bhanushali is never a name part, but may be on the Aadhaar name', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const y = new Date().getFullYear();
  const adult = { maritalStatus: 'Unmarried', gender: 'Male', relation: 'Brother', dob: `${y - 30}-01-01`, mobile: '9876500022', email: 'family@example.com', educationLevel: '12th Std', occupation: 'Business', annualIncome: 100000, bhanuLifeMember: false, bpmLifetimeMember: false };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { ...adult, ...extra } });
  assert.equal((await add({ name: 'Ravi B Mange', bpmMember: true })).status, 400); // a member needs a department
  assert.equal((await add({ name: 'Ravi B Mange', bpmMember: true, bpmDepartment: 'Magic' })).status, 400);
  assert.equal((await add({ name: 'Ravi B Mange', bpmMember: true, bpmDepartment: 'Education', bpmCommittee: false })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Ravi B Mange').BpmDepartment, 'Education');
  assert.equal((await add({ name: 'Sunil B Mange', bpmMember: false, bpmDepartment: 'Education' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Sunil B Mange').BpmDepartment, ''); // not a member: none kept
  for (const name of ['Ravi B Bhanushali', 'Ravi Bhanusali Mange', 'Bhansali B Mange']) assert.equal((await add({ name, bpmMember: false })).status, 400, name);
  assert.equal((await add({ name: 'Kiran B Mange', aadhaarName: 'Kiran Bharat Bhanushali', bpmMember: false })).status, 200);
});

test('a committee member gives a position and a term from the lists; the term list follows the Administrator; too many claims are flagged', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const y = new Date().getFullYear();
  const adult = { maritalStatus: 'Unmarried', gender: 'Male', relation: 'Brother', dob: `${y - 40}-01-01`, mobile: '9876500011', email: 'family@example.com', educationLevel: '12th Std', occupation: 'Business', annualIncome: 100000, bhanuLifeMember: false, bpmLifetimeMember: false, bpmMember: true, bpmDepartment: 'Education' };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { ...adult, ...extra } });
  // The form's lists
  const lists = await call('GET', '/api/family/committee', { headers: asUser(1) });
  assert.deepEqual(lists.json.terms, ['2025-2028', '2022-2025', '2019-2022', '2016-2019', 'Earlier']);
  assert.equal(lists.json.positions.find((p) => p.name === 'Trustee').limit, 6);
  assert.equal((await call('GET', '/api/family/committee')).status, 401);
  // A member must say whether they are on the committee, and then give both from the lists
  assert.equal((await add({ name: 'Ravi B Mange' })).status, 400);
  assert.equal((await add({ name: 'Ravi B Mange', bpmCommittee: true, bpmPosition: 'King', bpmTerm: '2025-2028' })).status, 400);
  assert.equal((await add({ name: 'Ravi B Mange', bpmCommittee: true, bpmPosition: 'Trustee', bpmTerm: '2013-2016' })).status, 400);
  assert.equal((await add({ name: 'Ravi B Mange', bpmCommittee: true, bpmPosition: 'Trustee', bpmTerm: '2025-2028' })).status, 200);
  const ravi = familyStore.find((m) => m.Name === 'Ravi B Mange');
  assert.deepEqual([ravi.BpmCommittee, ravi.BpmPosition, ravi.BpmTerm], [true, 'Trustee', '2025-2028']);
  assert.equal((await add({ name: 'Sunil B Mange', bpmCommittee: false, bpmPosition: 'Trustee', bpmTerm: '2025-2028' })).status, 200);
  assert.deepEqual([familyStore.find((m) => m.Name === 'Sunil B Mange').BpmPosition, familyStore.find((m) => m.Name === 'Sunil B Mange').BpmTerm], ['', '']);

  // Only an Administrator moves the current term; the family's list follows
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(3), body: { committeeTermStart: 2028 } })).status, 403);
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { committeeTermStart: 1990 } })).status, 400);
  assert.equal((await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { committeeTermStart: 2022 } })).status, 200);
  assert.equal((await call('GET', '/api/family/committee', { headers: asUser(1) })).json.terms[0], '2022-2025');

  // The Verifier is told when more people claim a post than it allows (two VPs, where one is allowed)
  households['FAM-W'] = { FamilyID: 'FAM-W', Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Wita W' };
  familyStore.push({ FamilyMemberID: 71, FamilyID: 'FAM-W', Name: 'Wita W', Relation: 'Self', DOB: '1980-01-01', BpmMember: true, BpmCommittee: true, BpmPosition: 'VP', BpmTerm: '2025-2028' });
  familyStore.push({ FamilyMemberID: 72, FamilyID: 'FAM-B', Name: 'Other VP', Relation: 'Father', DOB: '1960-01-01', BpmMember: true, BpmCommittee: true, BpmPosition: 'VP', BpmTerm: '2025-2028' });
  const fam = await call('GET', '/api/officer/families/FAM-W', { headers: asUser(3) });
  assert.ok(fam.json.concerns.some((c) => /2 people say they are VP for 2025-2028, but the limit is 1/.test(c)), JSON.stringify(fam.json.concerns));
});

test('the Verifier sees when an accepted family last confirmed its details, beside a reference that never changes', async () => {
  households['FAM-B'] = { ...households['FAM-B'], FamilyRef: 'BPM-BHARAT-0001', DecidedAt: new Date('2026-03-01'), DetailsCheckedAt: new Date('2027-02-10') };
  const r = await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) });
  assert.equal(r.status, 200);
  assert.equal(r.json.family.FamilyRef, 'BPM-BHARAT-0001');
  assert.equal(new Date(r.json.family.LastConfirmedAt).toISOString().slice(0, 10), '2027-02-10');
});

test('the name as on Aadhaar needs a first and last name; the middle name may be missing from the card', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const kid = { gender: 'Female', relation: 'Daughter', dob: '2015-01-01', educationLevel: '5th Std', occupation: 'Not working', guardianConsent: true };
  const add = (extra) => call('POST', '/api/family/add', { headers: asUser(1), body: { ...kid, ...extra } });
  assert.equal((await add({ name: 'Nita B Mange', aadhaarName: 'Nita' })).status, 400);
  assert.equal((await add({ name: 'Nita B Mange', aadhaarName: 'Nita Bharat Mange' })).status, 200);
});

// ── Joining the family that added you, and one family per person (spec §4.1) ──

// Signing in with Google for the first time as `email`, with the accounts and people as they are in the stores
function googleSignIn(email, accounts) {
  const { OAuth2Client } = require('google-auth-library');
  mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => ({ email, sub: `g-${email}`, name: 'Hetal Mange', email_verified: true }) }));
  mock.method(Member, 'findOne', async (q) => accounts.find((m) => (q.$or || []).some((c) => (c.GoogleId && m.GoogleId === c.GoogleId) || (c.Email && m.Email === c.Email))) || null);
  mock.method(Member, 'create', async (doc) => { const row = { ...doc, save: async () => {} }; accounts.push(row); return row; });
  mock.method(require('mongoose').model('Counter'), 'findByIdAndUpdate', async () => ({ seq: 9000 + accounts.length }));
  mock.method(FamilyMember, 'updateOne', async (q, u) => {
    const row = familyStore.find((m) => m.FamilyMemberID === q.FamilyMemberID && (q.AccountID !== null || !m.AccountID));
    if (row) Object.assign(row, u.$set);
    return {};
  });
  return call('POST', '/api/auth/google', { headers: { 'Content-Type': 'application/json' }, body: { credential: 'x' } });
}
const hetal = (familyId, extra = {}) => ({ FamilyMemberID: 501, FamilyID: familyId, Name: 'Hetal Bharat Mange', Relation: 'Sister', DOB: '1995-04-04', Email: 'hetal@example.com', ...extra });

test('signing in never joins a family by email alone: a new account starts with an empty family of its own', async () => {
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077' }));
  const accounts = [...MEMBERS];
  const r = await googleSignIn('hetal@example.com', accounts);
  assert.equal(r.status, 200);
  assert.match(r.json.user.FamilyID, /^FAM-/);
  assert.notEqual(r.json.user.FamilyID, 'FAM-A');
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 501).AccountID, undefined); // nobody is linked yet
  assert.equal(auditStore.some((e) => e.Action === 'joined the family'), false);
});

// An account whose Google email the family recorded for Hetal, in an empty family of its own
const hetalAccount = (extra = {}) => {
  const row = { MemberID: 8, Name: 'Hetal Mange', Email: 'hetal@example.com', FamilyID: 'FAM-H', Role: 'Member', save: async () => {}, ...extra };
  MEMBERS.push(row);
  return row;
};
const joinOffer = (user) => call('GET', '/api/family/join', { headers: asUser(user) });
const joinNow = (user) => call('POST', '/api/family/join', { headers: asUser(user), body: {} });
const sendCode = (user, id) => call('POST', `/api/family/email-code/${id}/send`, { headers: asUser(user), body: {} });

test('while email codes are on hold, no code is emailed and a family is sent with its emails not verified', async () => {
  const was = process.env.EMAIL_CODES;
  delete process.env.EMAIL_CODES; // the live default: on hold
  try {
    registering();
    familyStore.push({ FamilyMemberID: 12, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876500081', Email: 'asha.hold@example.com', EducationLevel: '10th Std', Occupation: 'Farming' });
    const sent = mailer.sendMail.mock ? mailer.sendMail.mock.callCount() : 0;
    const code = await sendCode(1, 12);
    assert.equal(code.status, 409);
    assert.match(code.json.message, /paused/);
    assert.equal(mailer.sendMail.mock ? mailer.sendMail.mock.callCount() : 0, sent); // nothing emailed
    assert.equal((await call('GET', '/api/family/registration/status', { headers: asUser(1) })).json.emailCodes, false);
    assert.equal((await call('PUT', '/api/family/address', { headers: asUser(1), body: HOME })).status, 200);
    households['FAM-A'].MemberCount = familyStore.filter((p) => p.FamilyID === 'FAM-A').length;
    const r = await call('POST', '/api/family/register', { headers: asUser(1), body: { allListed: true, agreeNotice: true } });
    assert.equal(r.status, 200, r.json?.message);
    assert.ok(!familyStore.find((p) => p.FamilyMemberID === 12).EmailVerifiedAt); // still not verified
  } finally {
    process.env.EMAIL_CODES = was;
  }
});
const typeCode = (user, id, code) => call('POST', `/api/family/email-code/${id}/verify`, { headers: asUser(user), body: { code } });
const codeIn = (mail) => /\b(\d{6})\b/.exec(mail.text)[1];
const verified = (extra = {}) => ({ EmailVerifiedAt: new Date('2026-12-10'), EmailVerifiedBy: 1, EmailVerifiedByName: 'Asha A', ...extra });

test('an email is verified with a one-time code the family types in: sent only to the email on the entry, naming nobody, kept only scrambled', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077' }));
  assert.equal((await sendCode(2, 501)).status, 404); // another family's person
  assert.equal((await sendCode(1, 501)).status, 200);
  assert.equal(sentMail.length, 1);
  assert.equal(sentMail[0].to, 'hetal@example.com'); // the email on the entry, never one the browser sends
  const code = codeIn(sentMail[0]);
  assert.equal(/Hetal|Mange|Asha|FAM-A|Bharat/.test(sentMail[0].text + sentMail[0].html + sentMail[0].subject), false); // names nobody
  assert.equal(JSON.stringify(codeStore).includes(code), false); // only its scrambled form is kept
  assert.equal((await sendCode(1, 501)).status, 429); // a new one only after a minute
  const wrong = code === '000000' ? '111111' : '000000';
  let r = await typeCode(1, 501, wrong);
  assert.equal(r.status, 400);
  assert.match(r.json.message, /4 tries left/);
  assert.equal((await typeCode(2, 501, code)).status, 404); // another family cannot use it
  r = await typeCode(1, 501, code);
  assert.equal(r.status, 200);
  const hetalNow = familyStore.find((m) => m.FamilyMemberID === 501);
  assert.ok(hetalNow.EmailVerifiedAt);
  assert.equal(hetalNow.EmailVerifiedByName, 'Asha A'); // from the sign-in
  assert.ok(auditStore.some((e) => e.Action === 'email verified' && e.FamilyID === 'FAM-A' && e.Target === 'Hetal Bharat Mange'));
  assert.equal((await typeCode(1, 501, code)).status, 409); // already verified; the code is used up
  assert.equal(codeStore[0].CodeHash, '');
  assert.equal((await call('POST', '/api/family/email-code/501/send', { body: {} })).status, 401);
});

// A pretend seed process: we choose when it ends and how
function fakeSeed() {
  const { EventEmitter } = require('node:events');
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  const started = [];
  mock.method(require('node:child_process'), 'spawn', (cmd, args) => { started.push(args); return child; });
  return { child, started };
}
const seedCall = (method, path, user, body) => call(method, path, { headers: user ? asUser(user) : JSON_HEADERS, body });

test('test accounts can be created from the sign-in page only when there are none, and only on a development setup', async () => {
  const demoseed = require('../demoseed');
  demoseed.reset();
  const { child, started } = fakeSeed();
  const noDemo = () => mock.method(Member, 'countDocuments', async () => 0);
  mock.method(Member, 'countDocuments', async () => 3); // test accounts exist
  try {
    // Test sign-in off (a real server): nothing exists
    assert.equal((await seedCall('GET', '/api/auth/demo-seed')).status, 404);
    assert.equal((await seedCall('POST', '/api/auth/demo-seed', null, {})).status, 404);
    // Production mode with the flag on: still nothing
    const before = process.env.NODE_ENV;
    process.env.DEV_LOGIN = 'true';
    process.env.NODE_ENV = 'production';
    assert.equal((await seedCall('POST', '/api/auth/demo-seed', null, {})).status, 404);
    process.env.NODE_ENV = before;
    // Development setup, test accounts already there: shown as not creatable, and refused
    assert.equal((await seedCall('GET', '/api/auth/demo-seed')).json.canCreate, false);
    assert.equal((await seedCall('POST', '/api/auth/demo-seed', null, {})).status, 409);
    assert.equal(started.length, 0);
    // None yet: offered, started once, and not twice at the same time
    mock.restoreAll(); const again = fakeSeed(); noDemo(); // none exist now
    assert.equal((await seedCall('GET', '/api/auth/demo-seed')).json.canCreate, true);
    assert.equal((await seedCall('POST', '/api/auth/demo-seed', null, {})).status, 202);
    assert.equal(again.started.length, 1);
    assert.ok(again.started[0].includes('--hosted-test'));
    assert.equal(again.started[0].includes('--remove'), false);
    assert.equal((await seedCall('GET', '/api/auth/demo-seed')).json.state, 'running');
    assert.equal((await seedCall('GET', '/api/auth/demo-seed')).json.canCreate, false);
    assert.equal((await seedCall('POST', '/api/auth/demo-seed', null, {})).status, 409);
    again.child.emit('close', 0);
    assert.equal(demoseed.status().state, 'done');
  } finally {
    delete process.env.DEV_LOGIN;
    process.env.DEV_LOGIN = 'false';
    demoseed.reset();
  }
});

test('only an Administrator rebuilds or removes the test accounts, only on a development setup, and a failed run says why', async () => {
  const demoseed = require('../demoseed');
  demoseed.reset();
  const { child, started } = fakeSeed();
  mock.method(Member, 'countDocuments', async () => 3);
  try {
    // Off: not found, even for the Administrator
    assert.equal((await seedCall('GET', '/api/admin/demo-seed', 6)).status, 404);
    assert.equal((await seedCall('POST', '/api/admin/demo-seed', 6, { action: 'rebuild' })).status, 404);
    process.env.DEV_LOGIN = 'true';
    // Everyone else is refused
    for (const user of [1, 3, 4, 5]) assert.equal((await seedCall('POST', '/api/admin/demo-seed', user, { action: 'rebuild' })).status, 403);
    assert.equal((await seedCall('POST', '/api/admin/demo-seed', null, { action: 'rebuild' })).status, 401);
    assert.equal((await seedCall('POST', '/api/admin/demo-seed', 6, { action: 'burn it all' })).status, 400);
    // The Administrator: rebuild, recorded, one at a time, then it ends
    assert.equal((await seedCall('POST', '/api/admin/demo-seed', 6, { action: 'rebuild' })).status, 202);
    assert.equal(auditStore.some((e) => e.Action === 'test data rebuilt' && e.ByMemberID === 6), true);
    assert.equal((await seedCall('POST', '/api/admin/demo-seed', 6, { action: 'remove' })).status, 409);
    child.stderr.emit('data', Buffer.from('Refusing to seed demo data when NODE_ENV=production.\n'));
    child.emit('close', 1);
    const failed = (await seedCall('GET', '/api/admin/demo-seed', 6)).json;
    assert.equal(failed.state, 'error');
    assert.match(failed.message, /Refusing to seed demo data/);
    // The public answer never carries that text
    assert.equal(JSON.stringify((await seedCall('GET', '/api/auth/demo-seed')).json).includes('Refusing'), false);
    // Remove passes the flag, and the database name is passed for the script's own confirmation
    assert.equal((await seedCall('POST', '/api/admin/demo-seed', 6, { action: 'remove' })).status, 202);
    assert.ok(started.at(-1).includes('--remove') && started.at(-1).some((a) => a.startsWith('--confirm=')));
    child.emit('close', 0);
    assert.equal((await seedCall('GET', '/api/admin/demo-seed', 6)).json.message, 'The test accounts were removed.');
  } finally {
    process.env.DEV_LOGIN = 'false';
    demoseed.reset();
  }
});

test('the code is also shown on screen only on a development setup, never in production or with test sign-in off', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077' }));
  const before = process.env.NODE_ENV;
  const ask = async () => { codeStore.length = 0; return sendCode(1, 501); };
  try {
    // Test sign-in off (as on a real server): never
    let r = await ask();
    assert.equal(r.status, 200);
    assert.equal('debugCode' in r.json, false);
    // Test sign-in on in a development setup: shown, and it is the real code
    process.env.DEV_LOGIN = 'true';
    r = await ask();
    assert.match(r.json.debugCode, /^\d{6}$/);
    assert.equal((await typeCode(1, 501, r.json.debugCode)).status, 200);
    // Test sign-in on but NODE_ENV=production: never (the server would not even start like this)
    familyStore.find((m) => m.FamilyMemberID === 501).EmailVerifiedAt = null;
    process.env.NODE_ENV = 'production';
    r = await ask();
    assert.equal('debugCode' in r.json, false);
    assert.equal(JSON.stringify(r.json).includes(codeIn(sentMail.at(-1))), false);
    // The same for an email not saved yet
    process.env.NODE_ENV = before;
    const fresh = await call('POST', '/api/family/email-code/new/send', { headers: asUser(1), body: { email: 'new.person@example.com' } });
    assert.match(fresh.json.debugCode, /^\d{6}$/);
    process.env.DEV_LOGIN = 'false';
    assert.equal('debugCode' in (await call('POST', '/api/family/email-code/new/send', { headers: asUser(2), body: { email: 'other.person@example.com' } })).json, false);
  } finally {
    process.env.NODE_ENV = before;
    process.env.DEV_LOGIN = 'false';
  }
});

test('a code that could not be sent does not count towards the day\'s limit or the minute\'s wait; no email server is said plainly', async () => {
  registering();
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077' }));
  const failing = mock.method(mailer, 'sendMail', async () => { const e = new Error('connect timed out'); e.code = 'ETIMEDOUT'; throw e; });
  const quiet = mock.method(console, 'error', () => {});
  try {
    codeStore.length = 0;
    for (let i = 0; i < 7; i += 1) assert.equal((await sendCode(1, 501)).status, 502, `try ${i + 1}`); // never 429: none of them went out
    failing.mock.restore();
    assert.equal((await sendCode(1, 501)).status, 200); // and the next one, once the service works, goes at once
    // No email server at all on a live setup: refused plainly, never "sent"
    const host = process.env.SMTP_HOST;
    delete process.env.SMTP_HOST;
    codeStore.length = 0;
    const none = await sendCode(1, 501);
    process.env.SMTP_HOST = host;
    assert.equal(none.status, 503);
    assert.match(none.json.message, /Email is not set up/);
  } finally {
    failing.mock.restore();
    quiet.mock.restore();
  }
});

test('when the email service fails, a development setup still shows the code; a real server says it could not send', async () => {
  registering();
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077' }));
  const failing = mock.method(mailer, 'sendMail', async () => { const e = new Error('connect timed out'); e.code = 'ETIMEDOUT'; throw e; });
  const quiet = mock.method(console, 'error', () => {});
  try {
    codeStore.length = 0;
    let r = await sendCode(1, 501);
    assert.equal(r.status, 502);
    assert.equal('debugCode' in r.json, false);
    process.env.DEV_LOGIN = 'true';
    codeStore.length = 0;
    r = await sendCode(1, 501);
    assert.equal(r.status, 200);
    assert.match(r.json.debugCode, /^\d{6}$/);
    assert.equal((await typeCode(1, 501, r.json.debugCode)).status, 200);
    assert.ok(quiet.mock.calls.every((c) => !String(c.arguments[0]).includes(r.json.debugCode) && !String(c.arguments[0]).includes('@')));
  } finally {
    process.env.DEV_LOGIN = 'false';
    failing.mock.restore();
    quiet.mock.restore();
  }
});

test('a code lasts 10 minutes and 5 tries, at most 5 a day to one email; one code covers a shared email; the saver\'s own email needs none', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077' }), hetal('FAM-A', { FamilyMemberID: 502, Name: 'Kamla Bharat Mange', Relation: 'Mother', DOB: '1960-01-01' }));
  await sendCode(1, 501);
  const code = codeIn(sentMail[0]);
  codeStore[0].ExpiresAt = new Date(Date.now() - 1000);
  assert.equal((await typeCode(1, 501, code)).status, 410); // expired
  codeStore[0].SentAt = new Date(Date.now() - 120000);
  await sendCode(1, 501);
  const fresh = codeIn(sentMail[1]);
  const wrong = fresh === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) await typeCode(1, 501, wrong);
  assert.equal((await typeCode(1, 501, fresh)).status, 429); // too many wrong codes: even the right one needs a new code
  // At most 5 codes a day to one email
  for (let i = 0; i < 3; i += 1) { codeStore[0].SentAt = new Date(Date.now() - 120000); assert.equal((await sendCode(1, 501)).status, 200); }
  codeStore[0].SentAt = new Date(Date.now() - 120000);
  assert.match((await sendCode(1, 501)).json.message, /5 codes to this email today/);
  // One code verifies a shared email for everyone in the family who uses it
  codeStore[0].SentToday = 0;
  codeStore[0].SentAt = new Date(Date.now() - 120000);
  await sendCode(1, 502);
  assert.equal((await typeCode(1, 502, codeIn(sentMail.at(-1)))).status, 200);
  assert.ok(familyStore.find((m) => m.FamilyMemberID === 501).EmailVerifiedAt);
  // The email the saver signs in with is verified at once, and so is one already verified in the family
  assert.equal((await addMember(1, { name: 'Self Asha Mange', relation: 'Spouse (Husband / Wife)', mobile: '9876500071', email: 'asha@example.com' })).status, 200);
  assert.ok(familyStore.find((m) => m.Name === 'Self Asha Mange').EmailVerifiedAt);
  assert.equal((await addMember(1, { name: 'Nita Bharat Mange', relation: 'Sister', mobile: '9876500072', email: 'hetal@example.com' })).status, 200);
  assert.ok(familyStore.find((m) => m.Name === 'Nita Bharat Mange').EmailVerifiedAt);
  // A new email waits for a code; a changed email waits again
  assert.equal((await addMember(1, { name: 'Ravi Bharat Mange', relation: 'Brother', mobile: '9876500073', email: 'ravi@example.com' })).status, 200);
  const ravi = familyStore.find((m) => m.Name === 'Ravi Bharat Mange');
  assert.equal(ravi.EmailVerifiedAt, null);
  const body = { ...BASICS, gender: 'Female', name: 'Nita Bharat Mange', relation: 'Sister', dob: familyStore.find((m) => m.Name === 'Nita Bharat Mange').DOB, mobile: '9876500072' };
  const nitaId = familyStore.find((m) => m.Name === 'Nita Bharat Mange').FamilyMemberID;
  assert.equal((await call('PUT', `/api/family/${nitaId}`, { headers: asUser(1), body: { ...body, email: 'nita@example.com' } })).status, 200);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === nitaId).EmailVerifiedAt, null);
});

test('a family is sent to the office only when every email in it is verified', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  households['FAM-A'] = { ...households['FAM-A'], MemberCount: 2, Address: { House: '1', Street: 'Main Road', Area: 'Bharapar', Landmark: 'Temple', City: 'Bhuj', State: 'Gujarat', Pincode: '370001' } };
  familyStore.push({ FamilyMemberID: 40, FamilyID: 'FAM-A', Name: 'Asha A Mange', Relation: 'Self', DOB: '1980-01-01', EducationLevel: '12th Std', Occupation: 'Homemaker', Mobile: '9876500001', Email: 'family@example.com' });
  const send = () => call('POST', '/api/family/register', { headers: asUser(1), body: { allListed: true, agreeNotice: true } });
  const r = await send();
  assert.equal(r.status, 400);
  assert.match(r.json.message, /verify the email for Asha A Mange/);
  familyStore.find((m) => m.FamilyMemberID === 40).EmailVerifiedAt = new Date();
  assert.equal((await send()).status, 200);
});

test('someone whose email the family verified joins with one tap, and sees nothing of the family before', async () => {
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077' }));
  const account = hetalAccount();
  // Added, but the email is not verified yet: nothing is offered
  assert.equal((await joinOffer(8)).json.offer, 'none');
  assert.equal((await joinNow(8)).status, 404);
  assert.equal(account.FamilyID, 'FAM-H');
  // Verified by the family: offered, with only the name of who verified it, and nothing moves until they tap Join
  Object.assign(familyStore.find((m) => m.FamilyMemberID === 501), verified());
  const offer = await joinOffer(8);
  assert.equal(offer.json.offer, 'join');
  assert.equal(offer.json.byName, 'Asha A');
  assert.equal(/FAM-A|Mange|Hetal|9876500077/.test(JSON.stringify(offer.json)), false);
  assert.equal(account.FamilyID, 'FAM-H');
  assert.equal((await call('GET', '/api/family/FAM-A', { headers: asUser(8) })).status, 403);
  assert.equal((await joinNow(8)).status, 200);
  assert.equal(account.FamilyID, 'FAM-A');
  assert.ok(account.JoinedByEmailAt);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 501).AccountID, 8); // "This is you"
  assert.equal((await call('GET', '/api/family/FAM-A', { headers: asUser(8) })).status, 200);
  assert.ok(auditStore.some((e) => e.Action === 'joined the family' && e.FamilyID === 'FAM-A' && e.ByMemberID === 8));
  assert.ok(noticeStore.some((n) => n.Kind === 'family member joined' && n.FamilyID === 'FAM-A'));
  assert.equal(noticeStore.some((n) => n.Kind === 'family member joined' && n.MemberID === 8), false); // not told about herself
  // Once in, nothing more is offered, and the browser cannot say which family to join
  assert.equal((await joinOffer(8)).json.offer, 'none');
  assert.equal((await call('POST', '/api/family/join', { headers: asUser(8), body: { familyId: 'FAM-B' } })).status, 404);
  assert.equal((await call('POST', '/api/family/join', { body: {} })).status, 401);
});

test('nothing is offered when the email is verified in two families, on a child, on someone already linked, or to an account that started its own family', async () => {
  hetalAccount();
  familyStore.push(hetal('FAM-A', verified()), hetal('FAM-B', verified({ FamilyMemberID: 502 })));
  assert.equal((await joinOffer(8)).json.offer, 'office');
  assert.equal((await joinNow(8)).status, 409);
  // A child is never matched
  familyStore = familyStore.filter((m) => m.FamilyMemberID < 500);
  familyStore.push(hetal('FAM-A', verified({ Relation: 'Daughter', DOB: '2015-01-01' })));
  assert.equal((await joinOffer(8)).json.offer, 'none');
  // A person already linked to an account is never taken over
  familyStore = familyStore.filter((m) => m.FamilyMemberID < 500);
  familyStore.push(hetal('FAM-A', verified({ AccountID: 77 })));
  assert.equal((await joinOffer(8)).json.offer, 'none');
  assert.equal((await joinNow(8)).status, 404);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 501).AccountID, 77);
  // An account whose own family has people in it stays where it is (Asha, whose email another family verified)
  familyStore = familyStore.filter((m) => m.FamilyMemberID < 500);
  familyStore.push(hetal('FAM-B', verified({ Email: 'asha@example.com' })));
  assert.equal((await joinOffer(1)).json.offer, 'none');
  assert.equal((await joinNow(1)).status, 404);
  assert.equal(MEMBERS.find((m) => m.MemberID === 1).FamilyID, 'FAM-A');
});

test('Self is linked to the account only when it is the email they sign in with', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  // A son recording his father as Self is never linked to him
  assert.equal((await addMember(2, { name: 'Devji K Mav', relation: 'Self', mobile: '9876500065', email: 'devji@example.com' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Devji K Mav').AccountID, undefined);
  // Bharat adding himself as Self, with the email he signs in with, is linked
  familyStore = familyStore.filter((m) => m.Name !== 'Devji K Mav');
  assert.equal((await addMember(2, { name: 'Bharat B Mav', relation: 'Self', mobile: '9876500066', email: 'bharat@example.com' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Bharat B Mav').AccountID, 2);
});

test('only the person themselves changes the email of someone who signs in; a removed person leaves the family at once', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const account = hetalAccount({ FamilyID: 'FAM-A' });
  const body = { ...BASICS, gender: 'Female', name: 'Hetal Bharat Mange', relation: 'Sister', dob: '1995-04-04', mobile: '9876500077', email: 'hetal@example.com' };
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077', AccountID: 8, ...verified() }));
  // Asha cannot change it, so nobody else can take Hetal's place
  const r = await call('PUT', '/api/family/501', { headers: asUser(1), body: { ...body, email: 'someone.else@example.com' } });
  assert.equal(r.status, 400);
  assert.equal(r.json.field, 'email');
  assert.match(r.json.message, /Only Hetal can change this email/);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 501).Email, 'hetal@example.com');
  // Asha can still save Hetal's other details
  assert.equal((await call('PUT', '/api/family/501', { headers: asUser(1), body })).status, 200);
  assert.ok(familyStore.find((m) => m.FamilyMemberID === 501).EmailVerifiedAt); // unchanged email stays verified
  // Hetal changes her own: she stays, and the new email waits for a code
  assert.equal((await call('PUT', '/api/family/501', { headers: asUser(8), body: { ...body, email: 'hetal.new@example.com' } })).status, 200);
  assert.equal(account.FamilyID, 'FAM-A');
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 501).AccountID, 8);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 501).EmailVerifiedAt, null);
  // Removed: her sign-in leaves at once
  assert.equal((await call('DELETE', '/api/family/501', { headers: asUser(1) })).status, 200);
  assert.notEqual(account.FamilyID, 'FAM-A');
  assert.equal((await call('GET', '/api/family/FAM-A', { headers: asUser(8) })).status, 403);
});

const VERIFY_FIRST_WORDS = 'This person may already be registered on the portal. Verify their email to add them. If they started a family of their own that was not sent to the Mandal, it will be closed.';
// Hetal started her own family (FAM-H) before Asha's family added her
const hetalsOwnFamily = (household = { Status: 'Draft' }, selfAccount = 8) => {
  households['FAM-H'] = { FamilyID: 'FAM-H', ...household };
  familyStore.push(
    { FamilyMemberID: 601, FamilyID: 'FAM-H', Name: 'Hetal Bharat Mange', Relation: 'Self', DOB: '1995-04-04', AccountID: selfAccount, Mobile: '9876500077', Email: 'hetal@example.com', EmailVerifiedAt: new Date('2026-12-01') },
    { FamilyMemberID: 602, FamilyID: 'FAM-H', Name: 'Pooja Hetal Mange', Relation: 'Daughter', DOB: '2015-01-01' },
  );
};
const addHetal = (extra = {}) => addMember(1, { name: 'Hetal Bharat Mange', relation: 'Sister', dob: '1995-04-04', mobile: '9876500077', email: 'hetal@example.com', ...extra });

test('verifying an email closes the family its owner started, without asking, when it was never sent and has no applications', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const account = hetalAccount();
  hetalsOwnFamily();
  // Saved like any email, not yet verified: nothing is said about her own family and nothing counts (owner, 25 Dec 2026)
  let r = await addHetal();
  assert.equal(r.status, 200, r.json?.message);
  assert.equal(/another family|registered|FAM-H/.test(JSON.stringify(r.json)), false);
  assert.equal(refusalStore.length, 0);
  const entry = familyStore.find((m) => m.FamilyID === 'FAM-A' && m.Name === 'Hetal Bharat Mange');
  assert.ok(!entry.EmailVerifiedAt);
  // The code goes to her email, and says what giving it does: join, a move if she is in a family, closing one she started
  assert.equal((await sendCode(1, entry.FamilyMemberID)).status, 200);
  assert.equal(sentMail[0].to, 'hetal@example.com');
  assert.match(sentMail[0].text, /closes any family you started yourself/);
  assert.match(sentMail[0].text, /move you to theirs/);
  assert.equal((await typeCode(2, entry.FamilyMemberID, codeIn(sentMail[0]))).status, 404); // not Bharat's family's person
  r = await typeCode(1, entry.FamilyMemberID, codeIn(sentMail[0]));
  assert.equal(r.status, 200, r.json?.message);
  // Her family is closed: everyone in it and its household are gone, with one line in the log and no names
  assert.equal(familyStore.some((m) => m.FamilyID === 'FAM-H'), false);
  assert.equal(households['FAM-H'], undefined);
  const closed = auditStore.find((e) => e.Action === 'family closed' && e.FamilyID === 'FAM-H');
  assert.ok(closed);
  assert.equal(/Hetal|Pooja/.test(JSON.stringify(closed.Detail)), false);
  // She is verified here, no move was needed, and she joins with one tap
  assert.ok(entry.EmailVerifiedAt);
  assert.equal(moveStore.length, 0);
  assert.equal((await joinOffer(8)).json.offer, 'join');
  assert.equal((await joinNow(8)).status, 200);
  assert.equal(account.FamilyID, 'FAM-A');
});

test('a family is never closed once sent to the office, with an application, or when the owner of the email did not start it: her code asks the office to move her', async () => {
  const setups = [
    () => hetalsOwnFamily({ Status: 'Pending' }),
    () => { hetalsOwnFamily(); allApps.push({ AppID: 99, FamilyID: 'FAM-H', MemberID: 8, StudentID: 602, Status: 'Submitted', History: [] }); },
    () => hetalsOwnFamily({ Status: 'Draft' }, 77), // someone else's sign-in started it
  ];
  for (const setup of setups) {
    registering();
    familyStore = familyStore.filter((m) => m.FamilyMemberID < 500);
    allApps = allApps.filter((a) => a.AppID !== 99);
    codeStore = [];
    sentMail = [];
    moveStore.length = 0;
    refusalStore = []; // each setup starts a new day's count
    MEMBERS.length = 7;
    hetalAccount();
    setup();
    // Exactly the same answer as for anyone else, so nothing shows before she gives the code
    let r = await addHetal();
    assert.equal(r.status, 200);
    assert.equal(r.json.message, 'Family member added successfully');
    const entry = familyStore.find((m) => m.FamilyID === 'FAM-A' && m.Name === 'Hetal Bharat Mange');
    await sendCode(1, entry.FamilyMemberID);
    assert.match(sentMail.at(-1).text, /move you to theirs/);
    // Her code is checked before anything changes: her family stays, and the move waits for the office
    r = await typeCode(1, entry.FamilyMemberID, codeIn(sentMail.at(-1)));
    assert.equal(r.status, 200, r.json?.message);
    assert.match(r.json.message, /office will check the move/);
    assert.equal(r.json.move, true); // so the screen says so, not "Email verified"
    assert.equal(/FAM-H/.test(r.json.message), false);
    assert.equal(familyStore.filter((m) => m.FamilyID === 'FAM-H').length, 2);
    assert.ok(!entry.EmailVerifiedAt);
    assert.equal(entry.MoveWaiting, true);
    assert.deepEqual(moveStore.map((m) => [m.FromFamilyID, m.ToFamilyID, m.Status]), [['FAM-H', 'FAM-A', 'Waiting']]);
    // Sending the family says what she waits for, not "verify the email"
    const send = await call('POST', '/api/family/register', { headers: asUser(1), body: { allListed: true, agreeNotice: true } });
    assert.equal(send.status, 400);
    assert.match(send.json.message, /still checking the move of Hetal Bharat Mange/);
  }
});

test('a Gmail address is the same mailbox with or without dots, capitals or a "+" part; other providers are compared as typed', () => {
  assert.equal(emailKey('Ravi.Mange@gmail.com'), 'ravimange@gmail.com');
  assert.equal(emailKey('ravimange+bpm@googlemail.com'), 'ravimange@gmail.com');
  assert.equal(emailKey(' r.a.v.i.mange@GMAIL.com '), 'ravimange@gmail.com');
  assert.equal(emailKey('ravi.kumar@yahoo.com'), 'ravi.kumar@yahoo.com'); // a dot can be another person elsewhere
  assert.notEqual(emailKey('ravi.kumar@yahoo.com'), emailKey('ravikumar@yahoo.com'));
});

test('joining, verifying and Self work whichever way a Gmail address was typed, and it is shown as typed', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  // Hetal signs in as hetal.mange@gmail.com; Asha typed it without the dot
  const account = hetalAccount({ Email: 'hetal.mange@gmail.com' });
  assert.equal((await addMember(1, { name: 'Hetal Bharat Mange', relation: 'Sister', mobile: '9876500077', email: 'HetalMange@gmail.com' })).status, 200);
  const entry = familyStore.find((m) => m.Name === 'Hetal Bharat Mange');
  assert.equal(entry.Email, 'hetalmange@gmail.com'); // kept as typed (without capitals)
  await sendCode(1, entry.FamilyMemberID);
  assert.equal(sentMail[0].to, 'hetalmange@gmail.com'); // Gmail delivers it to the same mailbox
  assert.equal((await typeCode(1, entry.FamilyMemberID, codeIn(sentMail[0]))).status, 200);
  assert.equal((await joinOffer(8)).json.offer, 'join');
  assert.equal((await joinNow(8)).status, 200);
  assert.equal(account.FamilyID, 'FAM-A');
  // Another member typing the dotted version for Hetal is no change, so it is not refused; a different mailbox is
  const body = { ...BASICS, gender: 'Female', name: 'Hetal Bharat Mange', relation: 'Sister', dob: entry.DOB, mobile: '9876500077' };
  assert.equal((await call('PUT', `/api/family/${entry.FamilyMemberID}`, { headers: asUser(1), body: { ...body, email: 'hetal.mange@gmail.com' } })).status, 200);
  assert.equal((await call('PUT', `/api/family/${entry.FamilyMemberID}`, { headers: asUser(1), body: { ...body, email: 'hetal.other@gmail.com' } })).status, 400);
  // The saver's own Gmail, typed with dots, counts as verified at once, and links Self
  assert.equal((await addMember(2, { name: 'Bharat B Mav', relation: 'Self', mobile: '9876500066', email: 'b.h.a.r.a.t@gmail.com' })).status, 200);
  MEMBERS.find((m) => m.MemberID === 2).Email = 'bharat@gmail.com';
  familyStore = familyStore.filter((m) => m.Name !== 'Bharat B Mav');
  assert.equal((await addMember(2, { name: 'Bharat B Mav', relation: 'Self', mobile: '9876500066', email: 'b.h.a.r.a.t@gmail.com' })).status, 200);
  const bharat = familyStore.find((m) => m.Name === 'Bharat B Mav');
  assert.ok(bharat.EmailVerifiedAt);
  assert.equal(bharat.AccountID, 2);
  MEMBERS.find((m) => m.MemberID === 2).Email = 'bharat@example.com';
});

test('Self cannot be changed to another relation once anyone else is recorded from them; alone, it can', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  familyStore = familyStore.filter((m) => m.FamilyID !== 'FAM-B');
  familyStore.push({ FamilyMemberID: 701, FamilyID: 'FAM-B', Name: 'Suraj K Mange', Relation: 'Self', DOB: '1984-01-15', Mobile: '9876500004', Email: 'bharat@example.com', AccountID: 2 });
  const body = { ...BASICS, name: 'Suraj K Mange', dob: '1984-01-15', mobile: '9876500004', email: 'bharat@example.com' };
  // Alone in the family: fine
  assert.equal((await call('PUT', '/api/family/701', { headers: asUser(2), body: { ...body, relation: 'Brother' } })).status, 200);
  familyStore.find((m) => m.FamilyMemberID === 701).Relation = 'Self';
  // Once Meena is recorded from him, his relation stays Self, whoever asks
  familyStore.push({ FamilyMemberID: 702, FamilyID: 'FAM-B', Name: 'Meena S Mange', Relation: 'Spouse (Husband / Wife)', RelationTo: null, DOB: '1987-05-09' });
  const r = await call('PUT', '/api/family/701', { headers: asUser(2), body: { ...body, relation: 'Brother' } });
  assert.equal(r.status, 400);
  assert.equal(r.json.field, 'relation');
  assert.match(r.json.message, /Suraj is marked Self/);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 701).Relation, 'Self');
  // His other details still save
  assert.equal((await call('PUT', '/api/family/701', { headers: asUser(2), body: { ...body, relation: 'Self', occupation: 'Business', annualIncome: 100000 } })).status, 200);
});

test('a child already in another family is saved without telling the family; the Verifier sees a note on both families', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  familyStore.push({ FamilyMemberID: 801, FamilyID: 'FAM-B', Name: 'Rohan Suraj Mange', AadhaarName: 'Rohan Suraj Mange', Relation: 'Son', DOB: '2012-06-30' });
  const kid = { relation: 'Son', dob: '2012-06-30', educationLevel: '5th Std', occupation: 'Not working', guardianConsent: true };
  // The same child, typed a little differently (Asha), and exactly the same (Carl's family): saved, and nothing said
  // about another family
  for (const [user, name] of [[1, 'Rohan S Mange'], [4, 'Rohan Suraj Mange']]) {
    const r = await addMember(user, { ...kid, name });
    assert.equal(r.status, 200, name);
    assert.equal(/another family|FAM-B|registered/.test(JSON.stringify(r.json)), false);
  }
  // Another child with a different name but the same Aadhaar name and birthday is caught too; a different child is not
  await addMember(1, { ...kid, name: 'Ronak Kumar Mav', aadhaarName: 'Rohan Suraj Mange' });
  await addMember(1, { ...kid, name: 'Meet Hiren Mav' });
  households['FAM-A'] = { ...households['FAM-A'], Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Asha A' };
  // Bharat's and Carl's families are still being filled in, so they count for nothing yet
  assert.deepEqual((await call('GET', '/api/officer/families/FAM-A', { headers: asUser(3) })).json.sameElsewhere, []);
  households['FAM-B'] = { ...households['FAM-B'], Status: 'Accepted' };
  households['FAM-C'] = { FamilyID: 'FAM-C', Status: 'Accepted' };
  const view = (await call('GET', '/api/officer/families/FAM-A', { headers: asUser(3) })).json;
  // Rohan matches Bharat's family's Rohan and Carl's family's; Ronak matches by his Aadhaar name
  assert.deepEqual(view.sameElsewhere.map((x) => `${x.Person} / ${x.OtherFamilyID}`).sort(), ['Rohan S Mange / FAM-B', 'Rohan S Mange / FAM-C', 'Ronak Kumar Mav / FAM-B']);
  // The families list counts it among the things to check
  const listed = (await call('GET', '/api/officer/families', { headers: asUser(3) })).json.families.find((f) => f.FamilyID === 'FAM-A');
  assert.ok(listed.Concerns >= 2);
  assert.equal(view.canClearSame, true);
  // The other family shows it too
  households['FAM-B'] = { ...households['FAM-B'], Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Bharat B' };
  assert.equal((await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json.sameElsewhere.length, 3);
});

test('the Families list checks a whole page of waiting families in one go, and still finds what to check', async () => {
  const waiting = (id, name) => ({ FamilyID: id, Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: name });
  const listed = async () => {
    const before = FamilyMember.find.mock.callCount();
    const r = await call('GET', '/api/officer/families', { headers: asUser(3) });
    assert.equal(r.status, 200);
    return { searches: FamilyMember.find.mock.callCount() - before, concerns: Object.fromEntries(r.json.families.map((f) => [f.FamilyID, f.Concerns])) };
  };
  // One waiting family on its own
  familyStore = [{ FamilyMemberID: 901, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876500001' }];
  households = { 'FAM-A': waiting('FAM-A', 'Asha A') };
  const one = await listed();
  assert.equal(one.concerns['FAM-A'], 1); // only the address is missing
  // Three waiting families: Asha's and Bharat's share a number and list the same child; Carl's shares nothing
  familyStore.push(
    { FamilyMemberID: 902, FamilyID: 'FAM-A', Name: 'Rohan Suraj Mange', Relation: 'Son', DOB: '2012-06-30' },
    { FamilyMemberID: 903, FamilyID: 'FAM-B', Name: 'Bharat B', Relation: 'Self', DOB: '1978-01-01', Mobile: '9876500001' },
    { FamilyMemberID: 904, FamilyID: 'FAM-B', Name: 'Rohan Suraj Mange', Relation: 'Nephew', DOB: '2012-06-30' },
    { FamilyMemberID: 905, FamilyID: 'FAM-C', Name: 'Carl C', Relation: 'Self', DOB: '1975-01-01', Mobile: '9876500003' },
  );
  households['FAM-B'] = waiting('FAM-B', 'Bharat B');
  households['FAM-C'] = waiting('FAM-C', 'Carl C');
  const three = await listed();
  // The address, the shared number and the same child, for each of the two; only the address for Carl's
  assert.deepEqual(three.concerns, { 'FAM-A': 3, 'FAM-B': 3, 'FAM-C': 1 });
  // As many searches of the people for three families as for one
  assert.equal(three.searches, one.searches);
});

test("the family's own pages never carry the office's same-person checks, only the note it is meant to see", async () => {
  // A Verifier compared Child A with someone in another family (person 20, Bharat's), decided, and held this entry
  Object.assign(childA(), {
    NotSameAs: [20], SameAs: [], HeldAsDuplicate: new Date('2026-12-15'),
    SameChecks: [{ OtherID: 20, Same: true, Kept: false, ByMemberID: 3, ByName: 'Vera Verifier', At: new Date('2026-12-15') }],
  });
  const officeOnly = (json) => /NotSameAs|"SameAs"|SameChecks|Vera Verifier/.test(JSON.stringify(json));
  const list = await call('GET', '/api/family/FAM-A', { headers: asUser(1) });
  assert.equal(list.status, 200);
  assert.equal(officeOnly(list.json), false);
  const person = await call('GET', '/api/family/member/10', { headers: asUser(1) });
  assert.equal(officeOnly(person.json), false);
  assert.ok(person.json.member.HeldAsDuplicate); // "registered in another family" still shows on the person
  const mine = await call('GET', '/api/family/my-data', { headers: asUser(1) });
  assert.equal(mine.status, 200);
  assert.equal(officeOnly(mine.json), false);
  // Nor the answer after saving a change
  registering();
  const saved = await editChild(1, { education: 'Class 7' });
  assert.equal(saved.status, 200);
  assert.equal(officeOnly(saved.json), false);
  // The checks themselves are kept for the office
  assert.deepEqual(childA().NotSameAs, [20]);
});

test('nothing for a possible duplicate is approved or paid until a Verifier marks them not the same person', async () => {
  // Child B (FAM-B) has applications; someone in FAM-A has the same name and birthday
  familyStore.push({ FamilyMemberID: 802, FamilyID: 'FAM-A', Name: 'Child B', Relation: 'Nephew', DOB: '2015-01-01' });
  let r = await call('POST', '/api/officer/applications/12/review', { headers: asUser(4), body: { action: 'approve', approvedAmount: 40000 } });
  assert.equal(r.status, 409);
  assert.match(r.json.message, /may be the same person as someone in another family/);
  assert.equal(appById(12).CurrentStep, 2);
  r = await call('POST', '/api/officer/applications/14/payments', { headers: asUser(5), body: goodPayment });
  assert.equal(r.status, 409);
  assert.match(r.json.message, /may be the same person/);
  assert.equal((await call('GET', '/api/officer/applications/12', { headers: asUser(4) })).json.application.SameElsewhere, true);
  // Only a Verifier clears it, and only for two people shown as possibly the same
  assert.equal((await call('POST', '/api/officer/people/20/not-same', { headers: asUser(4), body: { otherId: 802 } })).status, 403);
  assert.equal((await call('POST', '/api/officer/people/20/not-same', { headers: asUser(3), body: { otherId: 10 } })).status, 400);
  assert.equal((await call('POST', '/api/officer/people/20/not-same', { headers: asUser(3), body: { otherId: 802 } })).status, 200);
  const logged = auditStore.find((e) => e.Action === 'checked: not the same person');
  assert.ok(logged);
  assert.equal(/Child/.test(JSON.stringify(logged)), false); // no names in the log
  // Now it goes on, and the note is gone
  assert.equal((await call('POST', '/api/officer/applications/12/review', { headers: asUser(4), body: { action: 'approve', approvedAmount: 40000 } })).status, 200);
  assert.equal((await call('GET', '/api/officer/applications/14', { headers: asUser(5) })).json.application.SameElsewhere, false);
});

test('in an accepted family, the removed person leaves when the Verifier accepts the removal', async () => {
  const account = hetalAccount({ FamilyID: 'FAM-A' });
  familyStore.push(hetal('FAM-A', { Mobile: '9876500077', AccountID: 8 }));
  assert.equal((await call('DELETE', '/api/family/501', { headers: asUser(1) })).json.pending, true);
  assert.equal(account.FamilyID, 'FAM-A'); // nothing changes until the Verifier accepts
  const fam = (await call('GET', '/api/officer/household-changes', { headers: asUser(3) })).json.families.find((f) => f.FamilyID === 'FAM-A');
  assert.equal((await call('POST', '/api/officer/household-changes/FAM-A/decision', { headers: asUser(3), body: { decision: 'accept', version: fam.Version } })).status, 200);
  assert.equal(familyStore.some((m) => m.FamilyMemberID === 501), false);
  assert.notEqual(account.FamilyID, 'FAM-A');
});

test('a mobile number belongs to a family only once it is sent to the office; another sent family\'s is saved and says nothing, and is not owned twice', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  assert.equal((await addMember(1, { name: 'Ravi Bharat Mange', relation: 'Brother', mobile: '9876500055' })).status, 200);
  // Asha's family is not sent yet, so it holds no number: a typo or a stranger cannot block anyone
  assert.equal((await addMember(2, { name: 'Ravi B Mav', relation: 'Brother', mobile: '9876500055' })).status, 200);
  assert.equal(refusalStore.length, 0);
  familyStore = familyStore.filter((m) => m.Name !== 'Ravi B Mav');
  // Once it is sent, the number is its own. Another family typing it is not refused and told nothing (owner, 25 Dec
  // 2026): it is saved, not owned, and checked when that family is sent
  households['FAM-A'].Status = 'Pending';
  assert.deepEqual(await numbers.claimNumbers('FAM-A'), []);
  const ravi = familyStore.find((m) => m.Name === 'Ravi Bharat Mange');
  assert.equal(ravi.MobileOwned, true);
  let r = await addMember(2, { name: 'Ravi B Mav', relation: 'Brother', mobile: '9876500055' });
  assert.equal(r.status, 200);
  assert.equal(/another family|registered/.test(JSON.stringify(r.json)), false);
  assert.equal(familyStore.find((m) => m.Name === 'Ravi B Mav').MobileOwned, false);
  assert.equal(refusalStore.length, 0);
  familyStore = familyStore.filter((m) => m.Name !== 'Ravi B Mav');
  // In the same family, the same number is that person's phone, shared, and not owned twice
  assert.equal((await addMember(1, { name: 'Kamla Bharat Mange', relation: 'Mother', mobile: '9876500055' })).status, 200);
  const kamla = familyStore.find((m) => m.Name === 'Kamla Bharat Mange');
  assert.deepEqual([kamla.MobileShared, kamla.MobileOwned], [true, false]);
  // Someone new in a family already sent owns their number at once
  assert.equal((await addMember(1, { name: 'Sunil Bharat Mange', relation: 'Brother', mobile: '9876500044' })).status, 200);
  assert.equal(familyStore.find((m) => m.Name === 'Sunil Bharat Mange').MobileOwned, true);
  // An edit that keeps the number needs no new look-up; changing it to a sent family's saves it, but never owned twice
  familyStore.push({ FamilyMemberID: 504, FamilyID: 'FAM-B', Name: 'Bharat B', Relation: 'Self', DOB: '1970-01-01', Mobile: '9876500099', MobileOwned: true });
  const edit = { ...BASICS, name: 'Ravi Bharat Mange', relation: 'Brother', dob: ravi.DOB, email: 'family@example.com' };
  assert.equal((await call('PUT', `/api/family/${ravi.FamilyMemberID}`, { headers: asUser(1), body: { ...edit, mobile: '9876500055' } })).status, 200);
  assert.equal(ravi.MobileOwned, true);
  assert.equal((await call('PUT', `/api/family/${ravi.FamilyMemberID}`, { headers: asUser(1), body: { ...edit, mobile: '9876500099' } })).status, 200);
  assert.equal(ravi.MobileOwned, false);
  // The Verifier is not shown refused numbers
  households['FAM-B'] = { ...households['FAM-B'], Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Bharat B' };
  const concerns = (await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json.concerns;
  assert.equal(concerns.some((c) => /Tried to add|00055/.test(c)), false);
  // Two families saving the same number at the same moment: the database refuses the second, with the same message
  mock.method(FamilyMember, 'create', async () => { throw Object.assign(new Error('E11000 duplicate key'), { code: 11000, keyPattern: { Mobile: 1 } }); });
  r = await addMember(1, { name: 'Mohan Bharat Mange', relation: 'Brother', mobile: '9876500033' });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /already registered in another family/);
});

test('when a family is sent, its numbers are checked again; one not accepted gives them up; an accepted change is checked again', async () => {
  // Two unsent families typed the same number; the first is sent and owns it
  familyStore.push(
    { FamilyMemberID: 901, FamilyID: 'FAM-A', Name: 'Ravi Bharat Mange', Relation: 'Brother', DOB: '1990-01-01', Mobile: '9876500055' },
    { FamilyMemberID: 902, FamilyID: 'FAM-B', Name: 'Ravi B Mav', Relation: 'Brother', DOB: '1991-01-01', Mobile: '9876500055' },
  );
  assert.deepEqual(await numbers.claimNumbers('FAM-A'), []);
  // The second cannot be sent with it, and nothing of its own is marked
  assert.deepEqual((await numbers.claimNumbers('FAM-B')).map((m) => m.Name), ['Ravi B Mav']);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 902).MobileOwned, undefined);
  // The Verifier does not accept the first: its numbers are free until it is sent again
  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Pending' };
  assert.equal((await call('POST', '/api/officer/households/FAM-A/decision', { headers: asUser(3), body: { decision: 'not accept', reason: 'Please list your parents.' } })).status, 200);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 901).MobileOwned, false);
  assert.deepEqual(await numbers.claimNumbers('FAM-B'), []);
  // An accepted family's held change to that number is checked again when the Verifier accepts it
  households['FAM-A'] = { FamilyID: 'FAM-A', Status: 'Accepted', Proposal: { ByMemberID: 1, ByName: 'Asha A', At: new Date(), Items: [{ Kind: 'edit', PersonID: 901, Person: 'Ravi Bharat Mange', Set: { Name: 'Ravi Bharat Mange', Mobile: '9876500055', MobileShared: false, MobileOwned: true }, Changes: [] }] } };
  const fam = (await call('GET', '/api/officer/household-changes', { headers: asUser(3) })).json.families.find((f) => f.FamilyID === 'FAM-A');
  const r = await call('POST', '/api/officer/household-changes/FAM-A/decision', { headers: asUser(3), body: { decision: 'accept', version: fam.Version } });
  assert.equal(r.status, 409);
  assert.match(r.json.message, /now registered in another family/);
});

test('a person cannot be added twice to a family; in another family a matching name and birthday is saved and nothing is said', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const y = new Date().getFullYear();
  const person = { maritalStatus: 'Unmarried', gender: 'Female', relation: 'Sister', dob: '1995-04-04', mobile: '9876500088', email: 'family@example.com', educationLevel: '12th Std', occupation: 'Homemaker', bpmMember: false, bpmLifetimeMember: false };
  const add = (user, extra) => call('POST', '/api/family/add', { headers: asUser(user), body: { ...person, ...extra } });
  assert.equal((await add(1, { name: 'Hetal Bharat Mange' })).status, 200);
  let r = await add(1, { name: 'hetal bharat mange' }); // the same name, other capitals
  assert.equal(r.status, 400);
  assert.equal(r.json.field, 'firstName');
  assert.match(r.json.message, /is already in your family/);
  r = await add(1, { name: 'Hetal B Mange' }); // the same first name and date of birth
  assert.equal(r.status, 400);
  assert.equal((await add(1, { name: 'Hetal B Mange', dob: '1997-07-07' })).status, 200); // another Hetal, born another day
  // Another family adding her (same full name and date of birth) is told nothing: she is saved, and nothing is counted
  for (const [user, email] of [[2, 'someone@example.com'], [4, 'family@example.com']]) {
    r = await add(user, { name: 'Hetal Bharat Mange', mobile: `987650008${user + 5}`, email });
    assert.equal(r.status, 200);
    assert.equal(/another family|FAM-A|registered/.test(JSON.stringify(r.json)), false);
  }
  assert.equal(refusalStore.length, 0);
  // The Verifier sees the note for families sent to the office only
  households['FAM-B'] = { ...households['FAM-B'], Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Bharat B' };
  const sameOf = async () => [...new Set((await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json.sameElsewhere.map((x) => x.OtherFamilyID))].sort();
  assert.deepEqual(await sameOf(), []); // Asha's and Carl's families are still being filled in
  households['FAM-A'].Status = 'Pending';
  households['FAM-C'] = { FamilyID: 'FAM-C', Status: 'Accepted' };
  assert.deepEqual(await sameOf(), ['FAM-A', 'FAM-C']);
  // A shared email or number alone never blocks
  assert.equal((await add(1, { name: 'Kavita Bharat Mange', dob: `${y - 40}-02-02` })).status, 200);
});

test('one family per email: one verified in another family is saved and needs its owner\'s code, which asks for a move; one only typed there blocks nobody', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const hetalIn = (familyId, extra = {}) => familyStore.push({ FamilyMemberID: 950 + familyStore.length, FamilyID: familyId, Name: 'Hetal Bharat Mange', Relation: 'Sister', DOB: '1995-04-04', Email: 'hetal@example.com', ...extra });
  // Carl's family typed Hetal's email but never verified it: it blocks nobody
  hetalIn('FAM-C');
  let r = await addMember(1, { name: 'Hetal Bharat Mange', relation: 'Sister', mobile: '9876500077', email: 'Hetal@Example.com' });
  assert.equal(r.status, 200);
  const entry = familyStore.find((m) => m.FamilyID === 'FAM-A' && m.Name === 'Hetal Bharat Mange');
  assert.equal(entry.EmailVerifiedAt, null);
  // Asha's family verifies it with Hetal's code: now it is Asha's family's
  await sendCode(1, entry.FamilyMemberID);
  assert.equal((await typeCode(1, entry.FamilyMemberID, codeIn(sentMail.at(-1)))).status, 200);
  assert.deepEqual(ownerStore.map((o) => [o.EmailKey, o.FamilyID]), [['hetal@example.com', 'FAM-A']]);
  // Carl's family can verify it only by moving her: her code asks the office, and nothing about Asha's family shows
  const carls = familyStore.find((m) => m.FamilyID === 'FAM-C' && m.Name === 'Hetal Bharat Mange');
  await sendCode(4, carls.FamilyMemberID);
  r = await typeCode(4, carls.FamilyMemberID, codeIn(sentMail.at(-1)));
  assert.equal(r.status, 200);
  assert.match(r.json.message, /office will check the move/);
  assert.equal(/FAM-A|Asha/.test(r.json.message), false);
  assert.equal(carls.EmailVerifiedAt, undefined);
  assert.equal(carls.MoveWaiting, true);
  // Bharat's family typing it: saved like any email, nothing said and nothing counted (owner, 25 Dec 2026)
  r = await addMember(2, { name: 'Hetal B Mav', relation: 'Sister', mobile: '9876500078', email: 'hetal@example.com' });
  assert.equal(r.status, 200);
  assert.equal(/another family|registered/.test(JSON.stringify(r.json)), false);
  assert.equal(refusalStore.filter((x) => x.Email).length, 0);
  // Changing someone's email to it is saved the same way
  const bharat = familyStore.find((m) => m.FamilyID === 'FAM-B' && m.Name === 'Child B');
  bharat.DOB = '1980-01-01'; bharat.Relation = 'Brother'; bharat.Mobile = '9876500079';
  const body = { ...BASICS, name: 'Child B', relation: 'Brother', dob: '1980-01-01', mobile: '9876500079' };
  assert.equal((await call('PUT', `/api/family/${bharat.FamilyMemberID}`, { headers: asUser(2), body: { ...body, email: 'hetal@example.com' } })).status, 200);
  // An email the person saving signs in with counts as verified at once, so it is refused straight away if taken: it is
  // their own email, so this tells them nothing new
  MEMBERS.find((m) => m.MemberID === 2).Email = 'hetal@example.com';
  r = await addMember(2, { name: 'Bharat B Mav', relation: 'Self', mobile: '9876500066', email: 'hetal@example.com' });
  assert.equal(r.status, 400);
  assert.equal(r.json.field, 'email');
  assert.match(r.json.message, /already registered in another family/);
  MEMBERS.find((m) => m.MemberID === 2).Email = 'bharat@example.com';
  // People in one family may share an email
  assert.equal((await addMember(1, { name: 'Kamla Bharat Mange', relation: 'Mother', mobile: '9876500076', email: 'hetal@example.com' })).status, 200);
});

test('her own family is not closed when her email is also verified in a third family: everything is checked first', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  hetalAccount();
  hetalsOwnFamily(); // closable on its own
  familyStore.push({ FamilyMemberID: 960, FamilyID: 'FAM-C', Name: 'Hetal Bharat Mange', Relation: 'Daughter', DOB: '1995-04-04', Email: 'hetal@example.com', EmailVerifiedAt: new Date() });
  assert.equal((await addHetal()).status, 200); // saved like any email, nothing said (owner, 25 Dec 2026)
  await call('POST', '/api/family/email-code/new/send', { headers: asUser(1), body: { email: 'hetal@example.com' } });
  const r = await call('POST', '/api/family/email-code/new/verify', { headers: asUser(1), body: { email: 'hetal@example.com', code: codeIn(sentMail.at(-1)) } });
  assert.equal(r.status, 409);
  assert.equal(familyStore.filter((m) => m.FamilyID === 'FAM-H').length, 2); // nothing was deleted
  assert.equal(households['FAM-H'].Status, 'Draft');
});

test('two families verifying the same email at the same moment: only one gets it', async () => {
  const results = await Promise.all([emailcodes.claim('ravi@example.com', 'FAM-A'), emailcodes.claim('ravi@example.com', 'FAM-B')]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(ownerStore.filter((o) => o.EmailKey === 'ravi@example.com').length, 1);
  // A family that no longer uses an email it once had gives it up to the next family that verifies it
  ownerStore[0].At = new Date('2026-01-01');
  const other = ownerStore[0].FamilyID === 'FAM-A' ? 'FAM-B' : 'FAM-A';
  assert.equal(await emailcodes.claim('ravi@example.com', other), true);
});

test('typing a number another family sent saves it and says nothing; it is checked when the family is sent', async () => {
  registering();
  familyStore.push({ FamilyMemberID: 971, FamilyID: 'FAM-C', Name: 'Holder One', Relation: 'Cousin', DOB: '1970-01-01', Mobile: '9876500061', MobileOwned: true });
  const r = await addMember(1, { name: 'Other O Mange', relation: 'Cousin', mobile: '9876500061' });
  assert.equal(r.status, 200, r.json?.message);
  assert.equal(/another family|registered/.test(JSON.stringify(r.json)), false);
  const saved = familyStore.find((m) => m.Name === 'Other O Mange');
  assert.equal(saved.Mobile, '9876500061');
  assert.equal(saved.MobileOwned, false); // not this family's yet
  assert.equal(refusalStore.length, 0);
  // Sending the family checks it: the number is still another family's, so it says so for that person
  assert.deepEqual((await numbers.claimNumbers('FAM-A')).map((p) => p.Name), ['Other O Mange']);
});

test('the same person is also found with a name spelled a little differently or a date of birth mixed up, and held the same way', () => {
  const { looksSame } = require('../duplicates');
  const same = (a, b, da, db = da) => looksSame({ Name: a, DOB: da }, { Name: b, DOB: db });
  assert.match(same('Hetal Bharat Mange', 'Hetel Bharat Mange', '1995-04-04'), /spelled a little differently/);
  assert.match(same('Kiran Ramesh Bhadra', 'Kiran R Bhadhra', '2001-08-15'), /spelled a little differently/);
  assert.match(same('Priya Mehul Mav', 'Priya M Mav', '2005-04-03', '2005-03-04'), /day and month of birth swapped/);
  assert.match(same('Kiran Ramesh Mav', 'Kiran R Mav', '2001-08-15', '2002-08-15'), /year of birth one apart/);
  assert.match(same('Yash Dinesh Gajra', 'Yash Dinesh Gajra', '2006-01-10', '2006-02-22'), /father’s name and surname; born within 4 months/);
  // Not the same: clearly different names, the same name years apart, both parts of the name spelled differently
  assert.equal(same('Rohan Suraj Mange', 'Rohit Suraj Mange', '2012-06-30'), null);
  assert.equal(same('Meena Kanji Mange', 'Meena Kanji Mange', '1980-05-01', '1992-05-01'), null);
  assert.equal(same('Hetal Mange', 'Hetel Mangi', '1995-04-04'), null);
  assert.equal(same('Child A', 'Child B', '2015-01-01'), null); // short words must match exactly
});

test('a Verifier can mark the same person and choose their family; the other entry is held for good and that family is told', async () => {
  // Child B (FAM-B, applying) and a Child B in Asha's family born a year later: possibly the same person
  familyStore.push({ FamilyMemberID: 803, FamilyID: 'FAM-A', Name: 'Child B', Relation: 'Nephew', DOB: '2016-01-01' });
  let r = await call('POST', '/api/officer/applications/12/review', { headers: asUser(4), body: { action: 'approve', approvedAmount: 40000 } });
  assert.equal(r.status, 409);
  const view = (await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json;
  assert.deepEqual(view.sameElsewhere.map((x) => [x.Person, x.PersonDOB, x.OtherName, x.DOB, x.Why]), [['Child B', '2015-01-01', 'Child B', '2016-01-01', 'Same name; year of birth one apart']]);
  // Only a Verifier, only for two people shown as possibly the same, and only choosing one of the two
  assert.equal((await call('POST', '/api/officer/people/20/same', { headers: asUser(4), body: { otherId: 803, keep: 803 } })).status, 403);
  assert.equal((await call('POST', '/api/officer/people/20/same', { headers: asUser(3), body: { otherId: 10, keep: 10 } })).status, 400);
  assert.equal((await call('POST', '/api/officer/people/20/same', { headers: asUser(3), body: { otherId: 803, keep: 99 } })).status, 400);
  // They belong to Asha's family: Child B in Bharat's family is held for good
  r = await call('POST', '/api/officer/people/20/same', { headers: asUser(3), body: { otherId: 803, keep: 803 } });
  assert.equal(r.status, 200);
  const logged = auditStore.find((e) => e.Action === 'checked: the same person');
  assert.equal(logged.Target, 'kept in FAM-A, held in FAM-B');
  assert.equal(/Child/.test(JSON.stringify(logged)), false); // no names in the log
  r = await call('POST', '/api/officer/applications/12/review', { headers: asUser(4), body: { action: 'approve', approvedAmount: 40000 } });
  assert.equal(r.status, 409);
  assert.match(r.json.message, /found by the office to be registered in another family/);
  assert.match((await call('GET', '/api/officer/applications/12', { headers: asUser(4) })).json.application.SameHeldWhy, /registered in another family/);
  // The note is gone from both families, the Verifier sees why on the person, and Bharat's family is told on the person
  assert.deepEqual((await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json.sameElsewhere, []);
  assert.deepEqual((await call('GET', '/api/officer/families/FAM-A', { headers: asUser(3) })).json.sameElsewhere, []);
  assert.equal((await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json.people.find((p) => p.FamilyMemberID === 20).RegisteredElsewhere, true);
  assert.ok((await call('GET', '/api/family/member/20', { headers: asUser(2) })).json.member.HeldAsDuplicate);
  // Asha's family's Child B is not held
  assert.equal((await call('GET', '/api/family/member/803', { headers: asUser(1) })).json.member.HeldAsDuplicate, undefined);
});

test('the Verifier sees both entries to compare, what was decided and by whom, and can undo it; undoing holds the person again', async () => {
  familyStore.push({ FamilyMemberID: 804, FamilyID: 'FAM-A', Name: 'Child B', AadhaarName: 'Child B', Relation: 'Nephew', Gender: 'Male', DOB: '2016-01-01' });
  const familyB = async () => (await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json;
  // Side by side: both entries, their families and how many applications each has
  const [x] = (await familyB()).sameElsewhere;
  assert.deepEqual([x.Person, x.PersonDOB, x.OtherName, x.DOB, x.OtherAadhaar, x.OtherGender, x.OtherRelation, x.OtherFamilyID, x.OtherFamilyStatus, x.OtherApps],
    ['Child B', '2015-01-01', 'Child B', '2016-01-01', 'Child B', 'Male', 'Nephew', 'FAM-A', 'Accepted', 0]);
  assert.ok(x.PersonApps > 0);
  // Not the same person: listed under what was decided, on both families, with who decided
  assert.equal((await call('POST', '/api/officer/people/20/not-same', { headers: asUser(3), body: { otherId: 804 } })).status, 200);
  let view = await familyB();
  assert.deepEqual(view.sameElsewhere, []);
  assert.deepEqual(view.checked.map((c) => [c.Person, c.OtherFamilyID, c.Same, c.ByName]), [['Child B', 'FAM-A', false, 'Vera Verifier']]);
  assert.equal((await call('GET', '/api/officer/families/FAM-A', { headers: asUser(3) })).json.checked.length, 1);
  // Only a Verifier undoes it; then the note is back
  assert.equal((await call('POST', '/api/officer/people/20/undo-check', { headers: asUser(4), body: { otherId: 804 } })).status, 403);
  assert.equal((await call('POST', '/api/officer/people/20/undo-check', { headers: asUser(3), body: { otherId: 804 } })).status, 200);
  view = await familyB();
  assert.equal(view.sameElsewhere.length, 1);
  assert.deepEqual(view.checked, []);
  // The same person, kept in Asha's family: undone by mistake, Child B here is held again only as possibly the same
  assert.equal((await call('POST', '/api/officer/people/20/same', { headers: asUser(3), body: { otherId: 804, keep: 804 } })).status, 200);
  view = await familyB();
  assert.deepEqual(view.checked.map((c) => [c.Same, c.KeptHere]), [[true, false]]);
  assert.deepEqual((await call('GET', '/api/officer/families/FAM-A', { headers: asUser(3) })).json.checked.map((c) => [c.Same, c.KeptHere]), [[true, true]]);
  assert.match((await call('POST', '/api/officer/applications/12/review', { headers: asUser(4), body: { action: 'approve', approvedAmount: 40000 } })).json.message, /found by the office/);
  assert.equal((await call('POST', '/api/officer/people/804/undo-check', { headers: asUser(3), body: { otherId: 20 } })).status, 200);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 20).HeldAsDuplicate, null);
  assert.deepEqual(familyStore.find((m) => m.FamilyMemberID === 20).SameChecks, []);
  const r = await call('POST', '/api/officer/applications/12/review', { headers: asUser(4), body: { action: 'approve', approvedAmount: 40000 } });
  assert.equal(r.status, 409);
  assert.match(r.json.message, /may be the same person/);
  assert.ok(auditStore.some((e) => e.Action === 'checked: decision undone' && !/Child/.test(JSON.stringify(e))));
  // Nothing to undo
  assert.equal((await call('POST', '/api/officer/people/20/undo-check', { headers: asUser(3), body: { otherId: 804 } })).status, 400);
});

// ── Corrections by the Verifier (spec §4.5; owner, 16 Dec 2026) ──
const hetelInB = (extra = {}) => {
  households['FAM-B'] = { FamilyID: 'FAM-B', Status: 'Pending' };
  const row = { FamilyMemberID: 610, FamilyID: 'FAM-B', Name: 'Hetel Ramesh Mav', NameParts: { First: 'Hetel', Middle: 'Ramesh', Last: 'Mav' }, AadhaarName: 'Hetel Ramesh Mav',
    Relation: 'Sister', DOB: '1995-04-04', Gender: 'Female', Mobile: '9876500071', MobileOwned: true, EducationLevel: '12th Std', Occupation: 'Homemaker', ...extra };
  familyStore.push(row);
  return row;
};
const hetalFix = { firstName: 'Hetal', middleName: 'Ramesh', lastName: 'Mav', aadhaarFirst: 'Hetal', aadhaarMiddle: 'Ramesh', aadhaarLast: 'Mav', relation: 'Sister', gender: 'Female', dob: '1995-04-04', mobile: '9876500071' };
const correct = (user, body, familyId = 'FAM-B', id = 610) => call('PUT', `/api/officer/families/${familyId}/people/${id}/correction`, { headers: asUser(user), body });

test('only a Verifier corrects a person, never in their own family, and only while the family is waiting', async () => {
  hetelInB();
  assert.equal((await correct(4, hetalFix)).status, 403); // the committee
  assert.equal((await correct(2, hetalFix)).status, 403); // the family itself
  assert.equal((await correct(3, hetalFix, 'FAM-S')).status, 403); // the Verifier's own family
  households['FAM-B'].Status = 'Accepted'; // an accepted family's changes go through R73
  assert.equal((await correct(3, hetalFix)).status, 409);
  households['FAM-B'].Status = 'Draft';
  assert.equal((await correct(3, hetalFix)).status, 409);
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 610).Name, 'Hetel Ramesh Mav');
});

test('a spelling fix needs no reason; the family is told with old and new values, and the log keeps no values', async () => {
  hetelInB();
  const r = await correct(3, hetalFix);
  assert.equal(r.status, 200);
  const hetal = familyStore.find((m) => m.FamilyMemberID === 610);
  assert.deepEqual([hetal.Name, hetal.AadhaarName, hetal.NameParts.First], ['Hetal Ramesh Mav', 'Hetal Ramesh Mav', 'Hetal']);
  // Kept with the family, old and new
  const [kept] = households['FAM-B'].Corrections;
  assert.deepEqual(kept.Changes.map((c) => [c.What, c.Old, c.New]), [['Name', 'Hetel Ramesh Mav', 'Hetal Ramesh Mav'], ['Name as on Aadhaar', 'Hetel Ramesh Mav', 'Hetal Ramesh Mav']]);
  assert.equal(kept.ByName, 'Vera Verifier');
  // The activity log: who, when, which details, never the values
  const logged = auditStore.find((e) => e.Action === 'family member corrected by Verifier');
  assert.deepEqual(logged.Detail.fields, ['Name', 'Name as on Aadhaar']);
  assert.equal(/Hetel/.test(JSON.stringify(logged)), false);
  // The family: a notice, and the change in Recent changes with what changed
  assert.ok(noticeStore.some((n) => n.MemberID === 2 && n.Kind === 'details corrected' && n.Detail === 'Hetal Ramesh Mav'));
  const change = (await call('GET', '/api/family/changes', { headers: asUser(2) })).json.changes.find((c) => c.Action === 'details corrected by the office');
  assert.equal(change.By, 'Vera Verifier (Mandal office)');
  assert.match(change.Detail, /Name: Hetel Ramesh Mav → Hetal Ramesh Mav/);
  // It is in the family's own data download too
  assert.equal((await call('GET', '/api/family/my-data', { headers: asUser(2) })).json.data.family.CorrectionsByOffice[0].Person, 'Hetal Ramesh Mav');
  // Another family does not see it
  assert.equal((await call('GET', '/api/family/changes', { headers: asUser(1) })).json.changes.some((c) => c.Action === 'details corrected by the office'), false);
});

test('the date of birth, relation and mobile number need a reason, and the reason is shown to the family', async () => {
  hetelInB();
  let r = await correct(3, { ...hetalFix, dob: '1995-04-05' });
  assert.equal(r.status, 400);
  assert.equal(r.json.field, 'reason');
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 610).DOB, '1995-04-04');
  r = await correct(3, { ...hetalFix, dob: '1995-04-05', reason: 'Something made up' });
  assert.equal(r.status, 400);
  r = await correct(3, { ...hetalFix, dob: '1995-04-05', reason: 'Checked on the Aadhaar card' });
  assert.equal(r.status, 200);
  const change = (await call('GET', '/api/family/changes', { headers: asUser(2) })).json.changes[0];
  assert.match(change.Detail, /Date of birth: 4 Apr 1995 → 5 Apr 1995/);
  assert.match(change.Detail, /\(checked on the Aadhaar card\)/);
  assert.equal(auditStore.find((e) => e.Action === 'family member corrected by Verifier').Detail.reason, 'Checked on the Aadhaar card');
});

test('a correction follows the family form: names, Aadhaar name, age, someone already in the family, numbers, child or adult', async () => {
  hetelInB();
  const refused = async (body, field) => {
    const r = await correct(3, { ...hetalFix, reason: 'Confirmed with the family on the call', ...body });
    assert.ok([400, 409].includes(r.status), JSON.stringify(body));
    if (field) assert.equal(r.json.field, field, JSON.stringify(body));
  };
  await refused({ firstName: 'Het4l' });
  await refused({ lastName: 'Bhanushali' });
  await refused({ aadhaarFirst: '', aadhaarMiddle: '', aadhaarLast: '' }, 'aadhaarName'); // cannot be removed
  await refused({ aadhaarLast: '' }); // first and last are needed
  await refused({ dob: '2014-01-01' }, 'dob'); // 12th Std is not possible at that age
  await refused({ firstName: 'Child', middleName: '', lastName: 'B', aadhaarFirst: 'Child', aadhaarMiddle: 'X', aadhaarLast: 'B' }, 'name'); // already in the family
  familyStore.push({ FamilyMemberID: 611, FamilyID: 'FAM-C', Name: 'Other Person', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876500072', MobileOwned: true });
  await refused({ mobile: '9876500072' }, 'mobile'); // another sent family's number
  await refused({ relation: 'Daughter', dob: '2012-01-01' }); // would make her a child
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 610).Name, 'Hetel Ramesh Mav'); // nothing changed
  assert.equal(households['FAM-B'].Corrections, undefined);
  // A number already in the family is saved as shared, not owned twice
  familyStore.push({ FamilyMemberID: 612, FamilyID: 'FAM-B', Name: 'Ramesh K Mav', Relation: 'Father', DOB: '1965-01-01', Mobile: '9876500073', MobileOwned: true });
  assert.equal((await correct(3, { ...hetalFix, mobile: '9876500073', reason: 'Confirmed with the family on the call' })).status, 200);
  const hetel = familyStore.find((m) => m.FamilyMemberID === 610);
  assert.deepEqual([hetel.Mobile, hetel.MobileShared, hetel.MobileOwned], ['9876500073', true, false]);
});

test('after a name or date of birth is corrected, earlier same-person decisions about that person are cleared', async () => {
  hetelInB({ NotSameAs: [620], SameAs: [621], HeldAsDuplicate: new Date(), SameChecks: [{ OtherID: 620, Same: false }, { OtherID: 621, Same: true, Kept: false }] });
  familyStore.push(
    { FamilyMemberID: 620, FamilyID: 'FAM-C', Name: 'Hetal R Mav', Relation: 'Daughter', DOB: '1995-04-04', NotSameAs: [610], SameChecks: [{ OtherID: 610, Same: false }] },
    { FamilyMemberID: 621, FamilyID: 'FAM-A', Name: 'Hetal Ramesh Mav', Relation: 'Daughter', DOB: '1995-04-04', SameAs: [610], SameChecks: [{ OtherID: 610, Same: true, Kept: true }] },
  );
  assert.equal((await correct(3, hetalFix)).status, 200);
  const [hetel, c620, c621] = [610, 620, 621].map((id) => familyStore.find((m) => m.FamilyMemberID === id));
  assert.deepEqual([hetel.NotSameAs, hetel.SameAs, hetel.SameChecks, hetel.HeldAsDuplicate], [[], [], [], null]);
  assert.deepEqual([c620.NotSameAs, c620.SameChecks], [[], []]);
  assert.deepEqual([c621.SameAs, c621.SameChecks], [[], []]);
  // Only gender or blood group corrected: nothing about the same person changes
  familyStore.find((m) => m.FamilyMemberID === 610).NotSameAs = [620];
  assert.equal((await correct(3, { ...hetalFix, gender: 'Other' })).status, 200);
  assert.deepEqual(familyStore.find((m) => m.FamilyMemberID === 610).NotSameAs, [620]);
});

test('the family page offers the correction form only to a Verifier or an Administrator, only while the family is waiting', async () => {
  hetelInB();
  let view = (await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json;
  assert.ok(view.correction.reasons.includes('Checked on the Aadhaar card'));
  assert.ok(view.correction.relations.includes('Sister'));
  assert.deepEqual(view.people.find((p) => p.FamilyMemberID === 610).NameParts, { First: 'Hetel', Middle: 'Ramesh', Last: 'Mav' });
  households['FAM-B'].Status = 'Accepted';
  view = (await call('GET', '/api/officer/families/FAM-B', { headers: asUser(3) })).json;
  assert.equal(view.correction, null);
  households['FAM-B'].Status = 'Pending';
  assert.notEqual((await call('GET', '/api/officer/families/FAM-B', { headers: asUser(6) })).json.correction, null); // an Administrator corrects too (owner, 26 Dec 2026)
  assert.equal((await call('GET', '/api/officer/families/FAM-B', { headers: asUser(4) })).status, 403); // other roles never see it
});

test('the household: the address spelling needs no reason; city, PIN, business and size need one; the family is told', async () => {
  const home = { House: '12, Shivam Society', Street: 'Station Rd', Area: 'Bharapar', Landmark: 'Near the temple', City: 'Bharapar', State: 'Gujarat', Pincode: '370165' };
  households['FAM-B'] = { FamilyID: 'FAM-B', Status: 'Pending', Address: { ...home }, RationCard: 'Green (BPL)', BusinessType: '', MemberCount: 3 };
  const body = { house: home.House, street: home.Street, area: home.Area, landmark: home.Landmark, city: home.City, state: home.State, pincode: home.Pincode, rationCard: 'Green (BPL)', memberCount: 3 };
  const fix = (user, extra, familyId = 'FAM-B') => call('PUT', `/api/officer/families/${familyId}/household/correction`, { headers: asUser(user), body: { ...body, ...extra } });
  // Only a Verifier, never their own family, only while waiting
  assert.equal((await fix(4, { street: 'Station Road' })).status, 403);
  assert.equal((await fix(3, { street: 'Station Road' }, 'FAM-S')).status, 403);
  households['FAM-B'].Status = 'Accepted';
  assert.equal((await fix(3, { street: 'Station Road' })).status, 409);
  households['FAM-B'].Status = 'Pending';
  // The family address form's rules
  assert.equal((await fix(3, { pincode: '3701' })).status, 400);
  assert.equal((await fix(3, { memberCount: 40, reason: 'Confirmed with the family on the call' })).status, 400);
  // A spelling fix in the street: no reason
  assert.equal((await fix(3, { street: 'Station Road' })).status, 200);
  assert.equal(households['FAM-B'].Address.Street, 'Station Road');
  // The number of people and the business: a reason is needed
  let r = await fix(3, { street: 'Station Road', memberCount: 4, businessType: 'Farming' });
  assert.equal(r.status, 400);
  assert.equal(r.json.field, 'reason');
  assert.equal(households['FAM-B'].MemberCount, 3);
  r = await fix(3, { street: 'Station Road', memberCount: 4, businessType: 'Farming', reason: 'Checked on the ration card' });
  assert.equal(r.status, 200);
  assert.deepEqual([households['FAM-B'].MemberCount, households['FAM-B'].BusinessType, households['FAM-B'].RationCard], [4, 'Farming', 'Green (BPL)']);
  // Kept with the family, old and new; the log has no values; the family is told
  assert.deepEqual(households['FAM-B'].Corrections.at(-1).Changes.map((c) => [c.What, c.Old, c.New]), [['Business or work', '', 'Farming'], ['Number of people in the family', '3', '4']]);
  const logged = auditStore.filter((e) => e.Action === 'household corrected by Verifier');
  assert.equal(logged.length, 2);
  assert.equal(/Farming|Station/.test(JSON.stringify(logged)), false);
  assert.ok(noticeStore.some((n) => n.MemberID === 2 && n.Kind === 'details corrected' && n.Detail === ''));
  const changes = (await call('GET', '/api/family/changes', { headers: asUser(2) })).json.changes.filter((c) => c.Action === 'details corrected by the office');
  assert.equal(changes[0].Person, '');
  assert.match(changes[0].Detail, /Business or work: not given → Farming; Number of people in the family: 3 → 4 \(checked on the ration card\)/);
  assert.match(changes[1].Detail, /Street: Station Rd → Station Road/);
  // Nothing changed
  assert.equal((await fix(3, { street: 'Station Road', memberCount: 4, businessType: 'Farming' })).status, 400);
});

// ── Who is around (spec R74) ──
test('who is around is said in words, by the day in India', () => {
  const { presenceOf } = require('../presence');
  const now = new Date('2026-12-16T10:00:00+05:30');
  const ago = (ms) => new Date(now.getTime() - ms);
  assert.deepEqual(presenceOf(null, now), { Online: false, Presence: 'Not active yet' });
  assert.deepEqual(presenceOf(ago(2 * 60000), now), { Online: true, Presence: 'Online now' });
  assert.equal(presenceOf(ago(6 * 60000), now).Presence, 'Active today');
  assert.equal(presenceOf(new Date('2026-12-16T00:30:00+05:30'), now).Presence, 'Active today'); // after midnight in India
  assert.equal(presenceOf(new Date('2026-12-15T23:30:00+05:30'), now).Presence, 'Active yesterday');
  assert.equal(presenceOf(new Date('2026-12-13T12:00:00+05:30'), now).Presence, 'Active 3 days ago');
});

test('only staff are noted as active, at most once a minute, and the Team list never sends the time', async () => {
  const vera = MEMBERS.find((m) => m.MemberID === 3);
  const asha = MEMBERS.find((m) => m.MemberID === 1);
  delete vera.LastActiveAt; delete asha.LastActiveAt;
  await call('GET', '/api/family/address', { headers: asUser(1) }); // a family member
  await call('GET', '/api/officer/team', { headers: asUser(3) }); // a Verifier
  await new Promise((r) => setImmediate(r));
  assert.equal(asha.LastActiveAt, undefined); // nothing is kept about families
  const first = vera.LastActiveAt;
  assert.ok(first instanceof Date);
  await call('GET', '/api/officer/team', { headers: asUser(3) });
  await new Promise((r) => setImmediate(r));
  assert.equal(vera.LastActiveAt, first); // not written again within a minute
  // Carl was here yesterday; Tara never: only words go out, never the time
  MEMBERS.find((m) => m.MemberID === 4).LastActiveAt = new Date(Date.now() - 86400000 - 3600000);
  const r = await call('GET', '/api/officer/team', { headers: asUser(3) });
  const of = (id) => r.json.team.find((t) => t.MemberID === id);
  assert.deepEqual([of(3).Online, of(3).Presence], [true, 'Online now']); // yourself
  assert.match(of(4).Presence, /^Active (yesterday|2 days ago)$/);
  assert.equal(of(5).Presence, 'Not active yet');
  assert.equal(/LastActiveAt|T\d{2}:\d{2}/.test(JSON.stringify(r.json)), false);
  // Families cannot see the Team list
  assert.equal((await call('GET', '/api/officer/team', { headers: asUser(1) })).status, 403);
  delete vera.LastActiveAt; delete MEMBERS.find((m) => m.MemberID === 4).LastActiveAt;
});

test('Rule 15: a high income rules out only a scholarship with costs up to ₹5 lakh; a loan is still worked out, and above that the committee decides', () => {
  const rich = { eduLevel: 'graduation', stream: 'science', fatherMonthlyIncome: 200000, parentContrib: 200000, requestedAmount: 100000, ownsProperty: true, termAhead: true, bpmYears: 3 };
  const run = (appType, totalExpenses) => checkPolicy({ ...rich, appType, totalExpenses });
  const scholarship = run('Scholarship', 300000);
  assert.equal(scholarship.eligible, false);
  assert.equal(scholarship.eligibleAmount, 0);
  const loan = run('Loan', 300000);
  assert.deepEqual([loan.eligible, loan.eligibleAmount, loan.emi.emi], [true, 100000, 3000]);
  const costly = run('Scholarship', 600000);
  assert.deepEqual([costly.eligible, costly.eligibleAmount], [true, 100000]);
  assert.ok(costly.warnings.some((w) => /Education Committee decides/.test(w)));
});

test('every loan asks for post-dated cheques, whatever the level (Rule 16(iii))', () => {
  for (const eduLevel of ['std9to12', 'diploma', 'graduation', 'pg']) {
    const loan = checkPolicy({ eduLevel, appType: 'Loan', totalExpenses: 100000 });
    assert.equal(loan.documents.filter((d) => /post-dated/i.test(d)).length, 1, eduLevel);
  }
  assert.equal(checkPolicy({ eduLevel: 'graduation', appType: 'Scholarship', totalExpenses: 100000 }).documents.some((d) => /post-dated/i.test(d)), false);
});

test('a landmark is optional and any state or union territory is accepted', async () => {
  const r = await call('PUT', '/api/family/address', { headers: asUser(1), body: { house: '4', street: 'MG Road', area: 'Indiranagar', landmark: '', city: 'Kochi', state: 'Kerala', pincode: '682001' } });
  assert.equal(r.status, 200);
  assert.equal((await call('PUT', '/api/family/address', { headers: asUser(1), body: { house: '4', street: 'MG Road', area: 'A', city: 'C', state: 'Narnia', pincode: '682001' } })).status, 400);
});

test('staff deciding the amount see what the same student was already given this year; the Verifier does not (R75)', async () => {
  const year = appById(12).AcademicYear;
  allApps.push(
    { AppID: 90, AppUID: 'APP-26-0090', FamilyID: appById(12).FamilyID, StudentID: appById(12).StudentID, Category: appById(12).Category, AcademicYear: year, Status: 'Paid', ApprovedAmount: 30000, History: [] },
    { AppID: 91, AppUID: 'APP-26-0091', FamilyID: appById(12).FamilyID, StudentID: appById(12).StudentID, Category: appById(12).Category, AcademicYear: '1999-00', Status: 'Paid', ApprovedAmount: 50000, History: [] },
    { AppID: 92, AppUID: 'APP-26-0092', FamilyID: appById(12).FamilyID, StudentID: appById(12).StudentID, Category: appById(12).Category, AcademicYear: year, Status: 'Rejected', ApprovedAmount: 0, History: [] },
  );
  const given = (await call('GET', '/api/officer/applications/12', { headers: asUser(4) })).json.application.GivenThisYear;
  // The paid one this year and the one already approved (APP 14), not another year's and not a refused one
  assert.equal(given.Amount, 30000 + appById(14).ApprovedAmount);
  assert.deepEqual(given.Applications.map((a) => a.AppID).sort(), [14, 90]);
  assert.equal((await call('GET', '/api/officer/applications/5', { headers: asUser(3) })).json.application.GivenThisYear, undefined);
});

test('an older person saved without a mailbox key is still marked verified, with everyone sharing the email', async () => {
  registering();
  familyStore.push(
    { FamilyMemberID: 1201, FamilyID: 'FAM-A', Name: 'Old Entry Mange', Relation: 'Brother', DOB: '1980-01-01', Email: 'Old.Entry@Example.com' },
    { FamilyMemberID: 1202, FamilyID: 'FAM-A', Name: 'Old Wife Mange', Relation: 'Sister-in-law', DOB: '1982-01-01', Email: 'old.entry@example.com' },
  );
  assert.equal((await sendCode(1, 1201)).status, 200);
  assert.equal((await typeCode(1, 1201, codeIn(sentMail.at(-1)))).status, 200);
  for (const id of [1201, 1202]) {
    const p = familyStore.find((m) => m.FamilyMemberID === id);
    assert.ok(p.EmailVerifiedAt, String(id));
    assert.equal(p.EmailKey, 'old.entry@example.com');
  }
});

// ── Policy document alignment: Rules 4, 5, 7A, 7B(i), 7D, 14, 15 and the mandatory policy cap ──

test('Rules 4 and 5: nothing is accepted after 15 days of paying the fees, or for a finished term', async () => {
  const { feeDeadlineError } = require('../routes/eligibility');
  const now = new Date('2026-12-17T10:00:00Z');
  const fee = (date) => feeDeadlineError({ feesPaid: true, feePaymentDate: date }, now);
  assert.equal(fee('2026-12-02'), ''); // exactly 15 days: allowed
  assert.match(fee('2026-12-01'), /15 days/); // 16 days: refused
  assert.match(fee('2026-12-18'), /future/);
  assert.match(fee(''), /enter the date/);
  assert.equal(feeDeadlineError({ feesPaid: false }, now), '');
  // When it is being corrected, the 15 days count to the day it was first sent, not to today (owner, 19 Dec 2026)
  const sentOn = new Date('2026-11-10T09:00:00Z');
  const later = (date) => feeDeadlineError({ feesPaid: true, feePaymentDate: date }, now, sentOn);
  assert.equal(later('2026-11-01'), ''); // paid 9 days before it was sent: still in time, 46 days on
  assert.match(later('2026-10-20'), /15 days/); // paid 21 days before it was sent: was late then too
  assert.equal(later('2026-11-20'), ''); // paid after it was sent (applying first is preferred)
  assert.match(later('2026-12-18'), /future/); // a date in the future is still checked against today

  // Through the server: a family that applied in time can save corrections weeks after paying
  const a4 = allApps.find((a) => a.AppID === 4);
  const before = { SubmittedDate: a4.SubmittedDate, Status: a4.Status };
  const paidDay = isoDay(new Date(Date.now() - 40 * 86400000)); // the date in India, as the server counts it
  Object.assign(a4, { Status: 'Returned for corrections', SubmittedDate: new Date(Date.now() - 31 * 86400000) }); // sent 9 days after paying
  const fix = (extra) => call('PUT', '/api/applications/4/answers', { headers: asUser(1), body: { category: 'Scholarship', answers: { ...answers, ...extra }, courseName: 'Class 11', institutionName: 'New School' } });
  const corrected = await fix({ feesPaid: true, feePaymentDate: paidDay });
  assert.equal(corrected.status, 200, corrected.json.message);
  // ...but one that was already late when it was sent is still refused
  a4.SubmittedDate = new Date(Date.now() - 20 * 86400000); // sent 20 days after paying
  assert.equal((await fix({ feesPaid: true, feePaymentDate: paidDay })).status, 400);
  Object.assign(a4, before);

  const day = (n) => isoDay(new Date(Date.now() - n * 86400000));
  const submit = (extra) => submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, ...extra } });
  assert.equal((await submit({ feesPaid: true, feePaymentDate: day(15) })).status, 200);
  const late = await submit({ feesPaid: true, feePaymentDate: day(16) });
  assert.equal(late.status, 400);
  assert.match(late.json.message, /Rule 4/);
  assert.equal((await submit({ feesPaid: true, feePaymentDate: day(-1) })).status, 400);
  assert.equal((await submit({ feesPaid: true, feePaymentDate: '' })).status, 400);
  const pastTerm = await submit({ termAhead: false });
  assert.equal(pastTerm.status, 400);
  assert.match(pastTerm.json.message, /Rule 5/);
  const direct = checkPolicy({ eduLevel: 'std9to12', currentStd: 11, totalExpenses: 40000, eligibleExpenses: 40000, fatherMonthlyIncome: 60000, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true, termAhead: false, bpmYears: 3 });
  assert.equal(direct.eligible, false);
  assert.ok(direct.errors.some((e) => /Rule 5/.test(e)));
});

test('Rule 7A: only school fees, bus, uniform and (Std 9-12) tuition count; costs above the total or missing costs are refused', async () => {
  const common = { termAhead: true, bpmYears: 3, fatherMonthlyIncome: 60000, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true };
  const std1 = checkPolicy({ ...common, eduLevel: 'std1to8', currentStd: 6, totalExpenses: 50000, eligibleExpenses: 20000 });
  assert.equal(std1.eligible, true);
  assert.equal(std1.netExpenses, 20000);
  assert.equal(std1.eligibleAmount, 20000);
  const std11 = checkPolicy({ ...common, eduLevel: 'std9to12', currentStd: 11, totalExpenses: 100000, eligibleExpenses: 25000 });
  assert.equal(std11.eligible, true);
  assert.equal(std11.netExpenses, 25000);
  assert.equal(std11.eligibleAmount, 25000); // non-school costs do not count towards the scholarship
  const over = checkPolicy({ ...common, eduLevel: 'std1to8', currentStd: 6, totalExpenses: 20000, eligibleExpenses: 30000 });
  assert.equal(over.eligible, false);
  assert.ok(over.errors.some((e) => /cannot be more than the total/.test(e)));
  const missing = checkPolicy({ ...common, eduLevel: 'std1to8', currentStd: 6, totalExpenses: 20000 });
  assert.equal(missing.eligible, false);
  assert.ok(missing.errors.some((e) => /Rule 7A/.test(e)));

  const overSchool = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, eduLevel: 'std1to8', currentStd: 6, totalExpenses: 20000, eligibleExpenses: 30000 } });
  assert.equal(overSchool.status, 400);
  assert.match(overSchool.json.message, /cannot be more than the total/);
  const noCosts = { ...answers, eduLevel: 'std1to8', currentStd: 6, totalExpenses: 20000 };
  delete noCosts.eligibleExpenses;
  const missingSchool = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: noCosts });
  assert.equal(missingSchool.status, 400);
  assert.match(missingSchool.json.message, /Rule 7A/);
});

test('Rule 7B(i): the family pays at least 25% of total costs, rounded up, and only a special case may be let off', () => {
  const base = { eduLevel: 'graduation', stream: 'commerce', termAhead: true, bpmYears: 3, fatherMonthlyIncome: 60000, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true };
  const ok = checkPolicy({ ...base, totalExpenses: 100000, otherScholarship: 10000, parentContrib: 25000 });
  assert.equal(ok.eligible, true);
  assert.equal(ok.requiredParentContrib, 25000);
  assert.equal(ok.netExpenses, 65000); // 1,00,000 - 25,000 family - 10,000 other scholarship
  const rounded = checkPolicy({ ...base, totalExpenses: 100001, parentContrib: 25000 });
  assert.equal(rounded.eligible, false); // 25% of 1,00,001 is 25,000.25, so 25,001 is needed
  assert.equal(rounded.requiredParentContrib, 25001);
  const roundedOk = checkPolicy({ ...base, totalExpenses: 100001, parentContrib: 25001 });
  assert.equal(roundedOk.eligible, true);
  const school = checkPolicy({ eduLevel: 'std9to12', currentStd: 11, totalExpenses: 40000, eligibleExpenses: 40000, parentContrib: 0, termAhead: true, bpmYears: 3, fatherMonthlyIncome: 60000, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true });
  assert.equal(school.eligible, true); // the 25% minimum is for Diploma, Graduation and PG only
});

test('Rule 14: special case is strictly below the income limit and any one of the three conditions; missing answers are refused', async () => {
  const grad = { eduLevel: 'graduation', stream: 'commerce', totalExpenses: 100000, parentContrib: 1000, termAhead: true, bpmYears: 3 };
  const withProps = (props, extra = {}) => ({ ...grad, ...props, ...extra });
  const waives = (r) => r.eligible && r.warnings.some((w) => /may let you off/i.test(w));
  // Non-metro: below ₹50,000 only. Exactly ₹50,000 is not a special case and the short parent share is refused.
  const otherBelow = checkPolicy(withProps({ ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true }, { fatherMonthlyIncome: 49999 }));
  assert.equal(otherBelow.isSpecialCase, true);
  assert.equal(waives(otherBelow), true);
  const otherAt = checkPolicy(withProps({ ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true }, { fatherMonthlyIncome: 50000 }));
  assert.equal(otherAt.isSpecialCase, false);
  assert.equal(otherAt.eligible, false);
  assert.ok(otherAt.errors.some((e) => /Rule 7B\(i\)/.test(e)));
  // Metro: below ₹75,000 only.
  const metroBelow = checkPolicy(withProps({ ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true }, { fatherMonthlyIncome: 74999, isMetroCity: true }));
  assert.equal(metroBelow.isSpecialCase, true);
  assert.equal(metroBelow.eligible, true);
  const metroAt = checkPolicy(withProps({ ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true }, { fatherMonthlyIncome: 75000, isMetroCity: true }));
  assert.equal(metroAt.isSpecialCase, false);
  assert.equal(metroAt.eligible, false);
  // Any one of the three policy conditions is enough.
  const low = { fatherMonthlyIncome: 20000, parentContrib: 25000 };
  const cond = (props) => checkPolicy(withProps(props, low)).isSpecialCase;
  assert.equal(cond({ ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true }), true);
  assert.equal(cond({ ownsFourWheeler: true, ownsHouseProperty: false, bigAgriculture: true }), true);
  assert.equal(cond({ ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: false }), true);
  assert.equal(cond({ ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true }), false);
  // An older client sending the combined answer still works.
  assert.equal(cond({ ownsProperty: false }), true);
  assert.equal(cond({ ownsProperty: true }), false);
  // Missing or partial answers are refused when the income is within the limit.
  const noProps = { ...grad, fatherMonthlyIncome: 20000 };
  const missing = checkPolicy(noProps);
  assert.equal(missing.isSpecialCase, false);
  assert.ok(missing.errors.some((e) => /Rule 14/.test(e)));
  const partial = { ...noProps, ownsFourWheeler: false, ownsHouseProperty: true };
  assert.ok(checkPolicy(partial).errors.some((e) => /Rule 14/.test(e)));
  // At the limit, the property answers make no difference, so they are not asked for.
  const atLimit = checkPolicy({ ...grad, fatherMonthlyIncome: 50000 });
  assert.equal(atLimit.errors.some((e) => /Rule 14/.test(e)), false);

  // Direct submission skips the form: the server still refuses the missing answers.
  const direct = { ...answers, fatherMonthlyIncome: 20000 };
  delete direct.ownsFourWheeler; delete direct.ownsHouseProperty; delete direct.bigAgriculture;
  const r = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: direct });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /Rule 14/);
});

test('Rule 7A(iii): hostel allowance is the lower of ₹1,500 and the actual monthly cost, and needs that cost', async () => {
  const base = { eduLevel: 'std9to12', currentStd: 11, totalExpenses: 40000, eligibleExpenses: 40000, termAhead: true, bpmYears: 3, studyingRemote: true, hostelMonths: 10, fatherMonthlyIncome: 60000, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true };
  const low = checkPolicy({ ...base, hostelMonthlyCost: 1200 });
  assert.equal(low.eligible, true);
  assert.equal(low.hostelRate, 1200);
  assert.equal(low.hostelAmount, 12000);
  assert.ok(low.documents.includes('Hostel / Accommodation Receipt'));
  const high = checkPolicy({ ...base, hostelMonthlyCost: 2000 });
  assert.equal(high.hostelRate, 1500);
  assert.equal(high.hostelAmount, 15000);
  const missing = checkPolicy({ ...base });
  assert.equal(missing.eligible, false);
  assert.ok(missing.errors.some((e) => /Rule 7A\(iii\)/.test(e)));
  // Std 1-8 below the 7th Std: no hostel allowance and no receipt.
  const young = checkPolicy({ ...base, eduLevel: 'std1to8', currentStd: 5, hostelMonthlyCost: 1200 });
  assert.equal(young.eligible, true);
  assert.equal(young.hostelAmount, 0);
  assert.equal(young.documents.includes('Hostel / Accommodation Receipt'), false);
  const older = checkPolicy({ ...base, eduLevel: 'std1to8', currentStd: 7, hostelMonthlyCost: 1000 });
  assert.equal(older.hostelRate, 1000);
  assert.equal(older.hostelAmount, 10000);

  // What the family sees: costs still to be covered including the hostel allowance, never the policy amount.
  const preview = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { ...base, hostelMonthlyCost: 1200 } });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.stillToCover, 52000);
  assert.equal('eligibleAmount' in preview.json, false);

  // Direct submission without the actual cost is refused.
  const sent = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, studyingRemote: true, hostelMonths: 10, hostelMonthlyCost: 0 } });
  assert.equal(sent.status, 400);
  assert.match(sent.json.message, /Rule 7A\(iii\)/);
});

test('Rules 7A(iv), 7B(iii) and 7D: results must be strictly above 80%, and the enhanced school grant is Std 10-12 only', () => {
  const special = { fatherMonthlyIncome: 20000, ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true, termAhead: true, bpmYears: 3 };
  const above = [81, 81, 81];
  const atEdge = [81, 80, 81];
  const std = (n, pcts) => checkPolicy({ eduLevel: 'std9to12', currentStd: n, lastResultPct: 85, last3YearPcts: pcts, totalExpenses: 100000, eligibleExpenses: 100000, ...special });
  assert.equal(std(10, above).effectiveMaxGrant, 75000);
  assert.equal(std(12, above).effectiveMaxGrant, 75000);
  assert.equal(std(10, atEdge).effectiveMaxGrant, 30000);
  assert.equal(std(9, above).effectiveMaxGrant, 30000); // Std 9 stays on the base grant
  const diploma = { eduLevel: 'diploma', totalExpenses: 200000, parentContrib: 50000, ...special };
  assert.equal(checkPolicy({ ...diploma, last3YearPcts: above }).effectiveMaxGrant, 75000);
  assert.equal(checkPolicy({ ...diploma, last3YearPcts: atEdge }).effectiveMaxGrant, 50000);
  const sci = { eduLevel: 'graduation', stream: 'science', totalExpenses: 400000, parentContrib: 100000, ...special };
  assert.equal(checkPolicy({ ...sci, last3YearPcts: above }).effectiveMaxGrant, 150000);
  assert.equal(checkPolicy({ ...sci, last3YearPcts: atEdge }).effectiveMaxGrant, 100000);
  // Rule 7D: the conversion notice appears only with a last result strictly above 80%.
  const pg = { eduLevel: 'pg', appType: 'Loan', totalExpenses: 300000, parentContrib: 75000, ...special };
  assert.equal(checkPolicy({ ...pg, lastResultPct: 80 }).warnings.some((w) => /Rule 7D/.test(w)), false);
  assert.equal(checkPolicy({ ...pg, lastResultPct: 81 }).warnings.some((w) => /Rule 7D/.test(w)), true);
});

test('Rule 15 boundaries: strictly above ₹20 lakh a year, and costs of exactly ₹5 lakh still refuse a scholarship', () => {
  const base = { eduLevel: 'graduation', stream: 'commerce', totalExpenses: 500000, parentContrib: 200000, termAhead: true, bpmYears: 3, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true, appType: 'Scholarship' };
  const below = checkPolicy({ ...base, fatherMonthlyIncome: 166666 }); // 19,99,992 a year
  assert.equal(below.errors.some((e) => /Rule 15/.test(e)), false);
  assert.equal(below.eligible, true);
  const atCut = checkPolicy({ ...base, fatherMonthlyIncome: 166667 }); // 20,00,004 a year
  assert.equal(atCut.eligible, false);
  assert.ok(atCut.errors.some((e) => /Rule 15/.test(e)));
  const over = checkPolicy({ ...base, totalExpenses: 500001, fatherMonthlyIncome: 166667 });
  assert.equal(over.eligible, true);
  assert.ok(over.warnings.some((w) => /Rule 15/.test(w)) && !over.errors.some((e) => /Rule 15/.test(e)));
});

const addPolicyApp = (id, {
  step = 2, category = 'Scholarship', requested = 40000, result = {}, answers = {},
  heldBy = 4, heldByName = 'Carl Committee',
} = {}) => {
  const app = {
    AppID: id, AppUID: `APP-26-${id}`, FamilyID: 'FAM-B', MemberID: 2, StudentID: 20, ApplicantName: 'Child B',
    Category: category, CurrentStep: step, Status: step === 1 ? 'Submitted' : 'In Review',
    AmountRequested: requested, ApprovedAmount: 0, History: [],
    SubmittedDate: new Date(Date.now() - 86400000), HeldBy: heldBy, HeldByName: heldByName, MarksPercent: 85,
    Details: {
      answers: { eduLevel: 'std9to12', lastResultPct: 85, termAhead: true, ...answers },
      result: {
        documents: [], eligible: true, eligibleAmount: 30000, isSpecialCase: false, loanOnly: false, loanMax: 0,
        baseGrant: 30000, effectiveMaxGrant: 30000, netExpenses: 40000, totalExpenses: 40000, requestedAmount: requested,
        info: [], warnings: [], errors: [], ...result,
      },
    },
    save: async () => {},
  };
  allApps.push(app);
  return app;
};

test('Rule 7D: only the Education Committee at Committee review may convert an eligible PG loan to a scholarship', async () => {
  settingsStore.approvalThreshold = 500000; // so a Committee approval is final and easy to check
  settingsStore.budget = {};
  const pgLoan = (over = {}) => ({
    category: 'Education Loan', requested: 100000,
    answers: { eduLevel: 'pg', lastResultPct: 85 },
    result: { eligibleAmount: 100000, loanOnly: true, loanMax: 200000, isSpecialCase: true, baseGrant: 0, effectiveMaxGrant: 0 },
    ...over,
  });
  addPolicyApp(401, pgLoan());
  const ok = await review(4, 401, { action: 'approve', approvedAmount: 100000, convertLoan: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.application.Category, 'Scholarship');
  assert.ok(ok.json.application.History.some((h) => h.Action === 'loan converted to scholarship' && h.Stage === 'Committee review'));

  const at80 = addPolicyApp(402, pgLoan({ answers: { eduLevel: 'pg', lastResultPct: 80 } }));
  const r80 = await review(4, 402, { action: 'approve', approvedAmount: 100000, convertLoan: true });
  assert.equal(r80.status, 400);
  assert.match(r80.json.message, /above 80%/);
  assert.equal(at80.Category, 'Education Loan');

  const notSpecial = addPolicyApp(403, pgLoan({ result: { eligibleAmount: 100000, loanOnly: true, loanMax: 200000, isSpecialCase: false, baseGrant: 0, effectiveMaxGrant: 0 } }));
  assert.equal((await review(4, 403, { action: 'approve', approvedAmount: 100000, convertLoan: true })).status, 400);
  assert.equal(notSpecial.Category, 'Education Loan');

  const scholarship = addPolicyApp(404, { category: 'Scholarship', requested: 30000, answers: { eduLevel: 'pg', lastResultPct: 85 }, result: { eligibleAmount: 30000, loanOnly: true, loanMax: 200000, isSpecialCase: true } });
  const wrongKind = await review(4, 404, { action: 'approve', approvedAmount: 30000, convertLoan: true });
  assert.equal(wrongKind.status, 400);
  assert.match(wrongKind.json.message, /Only a post-graduation/);
  assert.equal(scholarship.Category, 'Scholarship');

  const notPg = addPolicyApp(405, pgLoan({ answers: { eduLevel: 'graduation', lastResultPct: 85 } }));
  assert.equal((await review(4, 405, { action: 'approve', approvedAmount: 100000, convertLoan: true })).status, 400);
  assert.equal(notPg.Category, 'Education Loan');

  // The Trustee at Financial approval cannot convert it, even for an otherwise eligible loan.
  const trustee = addPolicyApp(406, pgLoan({ step: 3, heldBy: 5, heldByName: 'Tara Trustee' }));
  const byTrustee = await review(5, 406, { action: 'approve', approvedAmount: 100000, convertLoan: true });
  assert.equal(byTrustee.status, 400);
  assert.match(byTrustee.json.message, /Only the Education Committee/);
  assert.equal(trustee.Category, 'Education Loan');

  // Without the checkbox the loan stays a loan.
  const plain = addPolicyApp(407, pgLoan());
  assert.equal((await review(4, 407, { action: 'approve', approvedAmount: 100000 })).status, 200);
  assert.equal(plain.Category, 'Education Loan');
});

test('the policy amount is a hard cap on approvals for both scholarship and loan, at Committee and Trustee stage', async () => {
  settingsStore.approvalThreshold = 500000;
  settingsStore.budget = {};
  const scholarship = addPolicyApp(411, { requested: 40000, result: { eligibleAmount: 31500, effectiveMaxGrant: 30000, netExpenses: 40000, totalExpenses: 40000, loanOnly: false, loanMax: 0 } });
  const over = await review(4, 411, { action: 'approve', approvedAmount: 40000, remarks: 'Wanted full costs.' });
  assert.equal(over.status, 400);
  assert.match(over.json.message, /policy allows at most ₹31,500/);
  assert.equal(scholarship.ApprovedAmount, 0);
  assert.equal(scholarship.Status, 'In Review');
  assert.equal(scholarship.History.length, 0); // nothing recorded when refused
  const within = await review(4, 411, { action: 'approve', approvedAmount: 31500, remarks: 'Capped by policy.' });
  assert.equal(within.status, 200);
  assert.equal(within.json.application.ApprovedAmount, 31500);

  const none = addPolicyApp(412, { requested: 20000, result: { eligibleAmount: 0, effectiveMaxGrant: 0, netExpenses: 20000, totalExpenses: 20000, loanOnly: false, loanMax: 0 } });
  const zero = await review(4, 412, { action: 'approve', approvedAmount: 1000, remarks: 'Try.' });
  assert.equal(zero.status, 400);
  assert.match(zero.json.message, /does not allow a scholarship/);
  assert.equal(none.ApprovedAmount, 0);

  const trusteeApp = addPolicyApp(413, { step: 3, heldBy: 5, heldByName: 'Tara Trustee', requested: 40000, result: { eligibleAmount: 25000, effectiveMaxGrant: 30000, netExpenses: 40000, totalExpenses: 40000, loanOnly: false, loanMax: 0 } });
  const trusteeOver = await review(5, 413, { action: 'approve', approvedAmount: 30000, remarks: 'More.' });
  assert.equal(trusteeOver.status, 400);
  assert.match(trusteeOver.json.message, /policy allows at most ₹25,000/);
  assert.equal(trusteeApp.ApprovedAmount, 0);

  const loan = addPolicyApp(414, { step: 3, heldBy: 5, heldByName: 'Tara Trustee', category: 'Education Loan', requested: 250000, answers: { eduLevel: 'pg', lastResultPct: 70 }, result: { eligibleAmount: 200000, loanOnly: true, loanMax: 200000, netExpenses: 250000, totalExpenses: 250000 } });
  const loanOver = await review(5, 414, { action: 'approve', approvedAmount: 200001, remarks: 'More than the limit.' });
  assert.equal(loanOver.status, 400);
  assert.match(loanOver.json.message, /loan of at most ₹2,00,000/);
  assert.equal(loan.ApprovedAmount, 0);
  const loanOk = await review(5, 414, { action: 'approve', approvedAmount: 200000, remarks: 'At the limit.' });
  assert.equal(loanOk.status, 200);
  assert.equal(loanOk.json.application.ApprovedAmount, 200000);
});

test('staff see the new policy answers and how the amount was worked out, without the family income', async () => {
  addPolicyApp(420, {
    answers: { eduLevel: 'std9to12', currentStd: 11, lastResultPct: 85, totalExpenses: 40000, eligibleExpenses: 30000, fatherMonthlyIncome: 12345, termAhead: true, feesPaid: true, feePaymentDate: '2026-12-10', studyingRemote: true, hostelMonths: 10, hostelMonthlyCost: 1200, last3YearPcts: [85, 82, 90], promoted_atkt: true, ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true },
    result: { eligibleAmount: 31500, hostelAmount: 12000, hostelMonths: 10, hostelRate: 1200, eligibleExpenses: 30000, totalExpenses: 40000, netExpenses: 40000, effectiveMaxGrant: 30000, baseGrant: 30000, specialGrant: null, isSpecialCase: false, loanOnly: false, loanMax: 0, requestedAmount: 40000, info: [] },
  });
  const r = await call('GET', '/api/officer/applications/420', { headers: asUser(4) });
  assert.equal(r.status, 200);
  const view = r.json.application;
  assert.equal(view.Costs.eligibleExpenses, 30000);
  assert.equal(view.Costs.feePaymentDate, '2026-12-10');
  assert.equal(view.Costs.feesPaid, true);
  assert.equal(view.Costs.hostelMonthlyCost, 1200);
  assert.deepEqual(view.About.last3YearPcts, [85, 82, 90]);
  assert.equal(view.About.promoted_atkt, true);
  assert.equal(view.About.ownsFourWheeler, false);
  assert.equal(view.Eligibility.Calculation.eligibleExpenses, 30000);
  assert.equal(view.Eligibility.Calculation.hostelRate, 1200);
  assert.equal(JSON.stringify(r.json).includes('12345'), false);
  assert.equal(JSON.stringify(r.json).includes('fatherMonthlyIncome'), false);
});

test('Rule 1: a parent must have been a Mandal member for at least 2 years; missing or short answers are refused by the server', async () => {
  const base = { eduLevel: 'std9to12', currentStd: 11, totalExpenses: 40000, eligibleExpenses: 40000, fatherMonthlyIncome: 60000, termAhead: true, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true };
  for (const bpmYears of [undefined, 0, 1, -1, '', 'abc']) {
    const r = checkPolicy({ ...base, ...(bpmYears === undefined ? {} : { bpmYears }) });
    assert.equal(r.eligible, false, String(bpmYears));
    assert.ok(r.errors.some((e) => /Rule 1/.test(e)), String(bpmYears));
  }
  const two = checkPolicy({ ...base, bpmYears: 2 });
  assert.equal(two.eligible, true);
  assert.equal(two.bpmYears, 2);
  assert.equal(two.errors.some((e) => /Rule 1/.test(e)), false);
  assert.equal(two.eligibleAmount, 30000);
  const three = checkPolicy({ ...base, bpmYears: '3' });
  assert.equal(three.eligible, true);
  assert.equal(three.bpmYears, 3);
  assert.ok(three.info.some((line) => /Rule 1/.test(line)));

  // Rule 1 applies to every level and to loans too.
  const loan = checkPolicy({ eduLevel: 'pg', appType: 'Loan', totalExpenses: 200000, parentContrib: 50000, fatherMonthlyIncome: 60000, termAhead: true, ownsFourWheeler: true, ownsHouseProperty: true, bigAgriculture: true, bpmYears: 1 });
  assert.equal(loan.eligible, false);
  assert.ok(loan.errors.some((e) => /Rule 1/.test(e)));

  // The family's preview rejects a short answer too.
  const preview = await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: { ...base, bpmYears: 1 } });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.eligible, false);
  assert.ok(preview.json.errors.some((e) => /Rule 1/.test(e)));

  // Direct submission skips the form: the server still refuses missing or short answers and saves nothing.
  const before = createdApps.length;
  const missing = { ...answers };
  delete missing.bpmYears;
  const missingRes = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: missing });
  assert.equal(missingRes.status, 400);
  assert.match(missingRes.json.message, /Rule 1/);
  const shortRes = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, bpmYears: 1 } });
  assert.equal(shortRes.status, 400);
  assert.match(shortRes.json.message, /Rule 1/);
  const loanRes = await submitApp(1, { studentId: 10, category: 'Loan', answers: { ...answers, eduLevel: 'pg', totalExpenses: 300000, tuitionFees: 200000, parentContrib: 75000, bpmYears: 0, feesPaid: false, studyingRemote: false, motherMonthlyIncome: 0, otherMonthlyIncome: 0, isMetroCity: false, fatherOccupation: 'Business', motherOccupation: 'Homemaker' }, requestedAmount: 100000 });
  assert.equal(loanRes.status, 400);
  assert.match(loanRes.json.message, /Rule 1/);
  assert.equal(createdApps.length, before);

  // Exactly 2 years is enough.
  const ok = await submitApp(1, { studentId: 10, category: 'Scholarship', answers: { ...answers, bpmYears: 2 } });
  assert.equal(ok.status, 200);
  assert.equal(createdApps.at(-1).Details.answers.bpmYears, 2);
  assert.equal(createdApps.at(-1).Details.result.eligible, true);
  assert.equal(createdApps.at(-1).Details.result.bpmYears, 2);
});

test('multi-level review workflow: Committee options, Trustee options, amount revision consent, Loan & Scholarship, and authorization', async () => {
  // Helper to advance an app from Step 1 (Verifier) to Step 2 (Committee)
  const makeApp = async (category = 'Scholarship') => {
    const isLoan = category === 'Loan';
    const r = await submitApp(1, {
      studentId: 10,
      category,
      requestedAmount: isLoan ? 100000 : 15000,
      answers: {
        eduLevel: isLoan ? 'pg' : 'graduation',
        board: 'Mumbai University',
        streamDetail: isLoan ? 'Engineering / Tech (B.E./B.Tech/M.E./M.Tech)' : 'Commerce (Std 11 to 12, B.Com)',
        courseYears: 2,
        resultStatus: 'known',
        lastResultPct: 82,
        bpmYears: 5,
        totalExpenses: isLoan ? 150000 : 120000,
        tuitionFees: isLoan ? 80000 : 0,
        tuitionFees: 80000,
        parentContrib: isLoan ? 37500 : 30000,
        otherScholarship: 0,
        fatherMonthlyIncome: 20000,
        fatherOccupation: 'Business',
        motherOccupation: 'Homemaker',
        isMetro: false,
        ownsFourWheeler: false,
        ownsHouseProperty: false,
        bigAgriculture: false,
        feesPaid: false,
        studyingRemote: false,
        motherMonthlyIncome: 0,
        otherMonthlyIncome: 0,
        isMetroCity: false,
        termAhead: true,
        reason: 'Need support for higher education.',
        requestedAmount: isLoan ? 100000 : 15000,
      },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const app = createdApps.at(-1);
    // This suite section exercises the retained four-stage path for applications already in progress before v2.
    app.WorkflowVersion = 1;
    app.AssignedRole = '';
    app.save = async () => app;
    app.toObject = () => ({ ...app });
    return app;
  };
  const takeAndReview = async (userId, appId, body) => {
    if (userId === 3 && body.action === 'approve') {
      docStore.filter((d) => d.AppID === appId).forEach((d) => { d.Status = 'Accepted'; });
    }
    await call('POST', `/api/officer/applications/${appId}/take`, { headers: asUser(userId) });
    return call('POST', `/api/officer/applications/${appId}/review`, { headers: asUser(userId), body });
  };
  // Use in-memory createdApps for findOne during this test
  mock.method(Application, 'findOne', async (q) => createdApps.find((a) => a.AppID === q.AppID) || null);

  // 1 & 13. Scholarship: Verifier (3) -> Committee (4) (Approve & Forward) -> Trustee (5) (Final Approval)
  const sch = await makeApp('Scholarship');
  assert.equal((await takeAndReview(4, sch.AppID, { action: 'approve', approvedAmount: 10000 })).status, 403); // Wrong stage
  assert.equal((await takeAndReview(1, sch.AppID, { action: 'approve' })).status, 403); // Unauthorized student
  assert.equal((await takeAndReview(4, sch.AppID, { action: 'return_to_committee', remarks: 'nope' })).status, 403); // Trustee-only action

  assert.equal((await takeAndReview(3, sch.AppID, { action: 'approve' })).status, 200);
  assert.equal(sch.CurrentStep, 2);
  // Student cannot modify submitted application
  assert.equal((await call('PUT', `/api/applications/${sch.AppID}/answers`, { headers: asUser(1), body: { totalExpenses: 50000 } })).status, 409);

  const comFwd = await takeAndReview(4, sch.AppID, { action: 'approve', approvedAmount: 12000, remarks: 'Verified by committee' });
  assert.equal(comFwd.status, 200);
  assert.equal(sch.CurrentStep, 3);
  assert.equal(sch.SubStatus, 'Forwarded to Trustee');
  assert.equal(sch.CommitteeRemarks, 'Verified by committee');

  // 2. Committee requests missing documents -> Student resubmits -> returns directly to Committee (Step 2)
  const docApp = await makeApp('Scholarship');
  await takeAndReview(3, docApp.AppID, { action: 'approve' });
  const reqDocs = await takeAndReview(4, docApp.AppID, { action: 'request_docs', missingDocs: ['Income Certificate'], remarks: 'Upload latest income certificate.' });
  assert.equal(reqDocs.status, 200);
  assert.equal(docApp.Status, 'Returned for corrections');
  assert.equal(docApp.SubStatus, 'Missing Documents');
  assert.deepEqual(docApp.MissingDocs, ['Income Certificate']);
  assert.equal(docApp.ReturnToStep, 2);
  assert.ok(noticeStore.some((n) => n.MemberID === 1 && n.Kind === 'returned' && n.Detail === 'Missing Documents'));

  // The income certificate sent the first time does not count: it has to be uploaded again, whatever the family writes
  const tooSoon = await call('POST', `/api/applications/${docApp.AppID}/resubmit`, { headers: asUser(1), body: { clarification: 'Uploaded certificate.' } });
  assert.equal(tooSoon.status, 400);
  assert.match(tooSoon.json.message, /Income Certificate/);
  assert.equal(docApp.Status, 'Returned for corrections');
  docStore.push({ DocID: 99001, AppID: docApp.AppID, FamilyID: 'FAM-A', DocType: 'Income Certificate', FileName: 'new.pdf', Status: 'Uploaded', UploadedAt: new Date(Date.now() + 1000) });
  const resubDoc = await call('POST', `/api/applications/${docApp.AppID}/resubmit`, { headers: asUser(1), body: { clarification: 'Uploaded certificate.' } });
  assert.equal(resubDoc.status, 200);
  // A new document starts it again at Document check, so the Verifier checks it before the Committee sees it again
  assert.equal(docApp.CurrentStep, 1);
  assert.equal(docApp.Status, 'Submitted');
  assert.ok(noticeStore.some((n) => n.MemberID === 3 && n.Kind === 'sent in again' && n.AppID === docApp.AppID));
  assert.ok(!noticeStore.some((n) => n.MemberID === 4 && n.Kind === 'sent in again' && n.AppID === docApp.AppID));
  assert.match(resubDoc.json.message, /from the start/);

  // 3. Committee identifies document discrepancy -> Student clarifies -> returns to Committee
  const discApp = await makeApp('Scholarship');
  await takeAndReview(3, discApp.AppID, { action: 'approve' });
  const discRes = await takeAndReview(4, discApp.AppID, { action: 'discrepancy', discrepancyType: 'Income certificate mismatch', remarks: 'Income figure differs.' });
  assert.equal(discRes.status, 200);
  assert.equal(discApp.SubStatus, 'Document Discrepancy');
  assert.equal(discApp.Discrepancy.Type, 'Income certificate mismatch');
  // Nothing fixed, or a word or two, is not enough: a corrected document or a short explanation is
  assert.equal((await call('POST', `/api/applications/${discApp.AppID}/resubmit`, { headers: asUser(1), body: {} })).status, 400);
  assert.equal((await call('POST', `/api/applications/${discApp.AppID}/resubmit`, { headers: asUser(1), body: { clarification: 'ok' } })).status, 400);
  assert.equal((await call('POST', `/api/applications/${discApp.AppID}/resubmit`, { headers: asUser(1), body: { clarification: 'Confirmed annual vs monthly figure.' } })).status, 200);
  assert.equal(discApp.CurrentStep, 2);
  assert.ok(discApp.History.some((h) => h.Action === 'discrepancy found' && h.Comment === 'Income figure differs.'));
  assert.ok(discApp.History.some((h) => h.Action === 'sent in again' && h.Comment === 'Confirmed annual vs monthly figure.'));

  // A changed answer also starts it again at Document check, even with no new document
  const chgApp = await makeApp('Scholarship');
  await takeAndReview(3, chgApp.AppID, { action: 'approve' });
  assert.equal((await takeAndReview(4, chgApp.AppID, { action: 'request_clarification', remarks: 'Is the fee for one year?' })).status, 200);
  assert.equal(chgApp.ReturnToStep, 2);
  // What saving changed answers does (PUT /answers): keep a copy of what was sent, then the new answers
  chgApp.Previous = { Category: chgApp.Category, CourseName: chgApp.CourseName, InstitutionName: chgApp.InstitutionName, MarksPercent: chgApp.MarksPercent, AmountRequested: chgApp.AmountRequested, Details: chgApp.Details };
  chgApp.AmountRequested += 5000;
  assert.equal((await call('POST', `/api/applications/${chgApp.AppID}/resubmit`, { headers: asUser(1), body: { clarification: 'Yes, and the costs were higher.' } })).status, 200);
  assert.equal(chgApp.CurrentStep, 1);
  assert.equal(chgApp.Status, 'Submitted');

  // 4. Committee rejects -> status Rejected by Committee, never reaches Trustee
  const rejCom = await makeApp('Loan');
  await takeAndReview(3, rejCom.AppID, { action: 'approve' });
  const r4 = await takeAndReview(4, rejCom.AppID, { action: 'reject', remarks: 'Not eligible under policy.' });
  assert.equal(r4.status, 200);
  assert.equal(rejCom.Status, 'Rejected');
  assert.equal(rejCom.RejectedByRole, 'Committee');
  assert.equal(rejCom.SubStatus, 'Rejected by Committee');
  assert.equal((await takeAndReview(5, rejCom.AppID, { action: 'approve', approvedAmount: 50000 })).status, 409);

  // 5, 6, 7, 8, 9. Trustee actions on Loan application (Clarification, Return to Committee, Amount Revision + Consent, Final Approval, Reject)
  const loanApp = await makeApp('Loan');
  await takeAndReview(3, loanApp.AppID, { action: 'approve' });
  await takeAndReview(4, loanApp.AppID, { action: 'approve', approvedAmount: 90000, remarks: 'Committee recommends 90k' });

  // 5. Trustee requests clarification -> Student clarifies -> returns to Trustee (Step 3)
  const clarRes = await takeAndReview(5, loanApp.AppID, { action: 'request_clarification', remarks: 'Confirm hostel fee breakdown.' });
  assert.equal(clarRes.status, 200);
  assert.equal(loanApp.ReturnToStep, 3);
  // A question needs an answer; a new upload alone does not answer it
  docStore.push({ DocID: 99002, AppID: loanApp.AppID, FamilyID: 'FAM-A', DocType: 'Income Certificate', FileName: 'again.pdf', Status: 'Uploaded', UploadedAt: new Date(Date.now() + 1000) });
  assert.equal((await call('POST', `/api/applications/${loanApp.AppID}/resubmit`, { headers: asUser(1), body: {} })).status, 400);
  // The family takes that upload away again and only answers: nothing the office relies on changed, so it goes straight
  // back to the Trustee who asked
  docStore = docStore.filter((d) => d.DocID !== 99002);
  assert.equal((await call('POST', `/api/applications/${loanApp.AppID}/resubmit`, { headers: asUser(1), body: { clarification: 'Hostel is 4000/month.' } })).status, 200);
  assert.equal(loanApp.CurrentStep, 3);

  // 6. Trustee returns to Committee -> Committee re-approves -> back to Trustee
  const retCom = await takeAndReview(5, loanApp.AppID, { action: 'return_to_committee', remarks: 'Re-verify admission letter.' });
  assert.equal(retCom.status, 200);
  assert.equal(loanApp.CurrentStep, 2);
  assert.equal(loanApp.SubStatus, 'Returned to Committee');
  // Only the Committee member who approved it is told it came back
  assert.ok(noticeStore.some((n) => n.MemberID === 4 && n.Kind === 'returned_to_committee' && n.AppID === loanApp.AppID));
  assert.equal((await takeAndReview(4, loanApp.AppID, { action: 'approve', approvedAmount: 90000, remarks: 'Re-verified' })).status, 200);
  assert.equal(loanApp.CurrentStep, 3);
  // While it waits for the Trustee, the family does not see the Committee's note (it names an amount not yet decided)
  const waitingView = await call('GET', `/api/applications/${loanApp.AppID}`, { headers: asUser(1) });
  assert.equal(waitingView.status, 200);
  assert.equal(loanApp.CommitteeRemarks, 'Re-verified'); // it is saved for the office...
  assert.equal(waitingView.json.application.CommitteeRemarks, ''); // ...but not sent to the family yet

  // 7. The Trustee proposing an amount for the family to accept or decline is switched off (on hold, spec R26, Q19):
  // the Trustee approves less, with a reason the family reads, as before
  assert.equal((await takeAndReview(5, loanApp.AppID, { action: 'revise_amount', revisedAmount: 75000, remarks: 'Budget limit adjustment' })).status, 400);
  assert.equal(loanApp.RevisionConsentStatus || '', '');
  assert.equal((await call('POST', `/api/applications/${loanApp.AppID}/revision-consent`, { headers: asUser(1), body: { decision: 'accept' } })).status, 409);

  const finalApp = await takeAndReview(5, loanApp.AppID, { action: 'approve', approvedAmount: 75000, remarks: 'Within this year’s budget' });
  assert.equal(finalApp.status, 200);
  assert.equal(loanApp.Status, 'Approved');

  // 8. Trustee Rejects while preserving Committee recommendation
  const truRejApp = await makeApp('Scholarship');
  await takeAndReview(3, truRejApp.AppID, { action: 'approve' });
  await takeAndReview(4, truRejApp.AppID, { action: 'approve', approvedAmount: 15000, remarks: 'Committee recommends 15k' });
  const r8 = await takeAndReview(5, truRejApp.AppID, { action: 'reject', remarks: 'Trustee policy check failed.' });
  assert.equal(r8.status, 200);
  assert.equal(truRejApp.Status, 'Rejected');
  assert.equal(truRejApp.RejectedByRole, 'Trustee');
  assert.equal(truRejApp.CommitteeRemarks, 'Committee recommends 15k');
  assert.equal(truRejApp.TrusteeRemarks, 'Trustee policy check failed.');
  assert.ok(noticeStore.some((n) => n.MemberID === 1 && n.Kind === 'not approved' && n.Detail === 'Trustee' && n.AppID === truRejApp.AppID));
  // Once decided, the family sees the reviewers' notes
  const decidedView = await call('GET', `/api/applications/${truRejApp.AppID}`, { headers: asUser(1) });
  assert.equal(decidedView.json.application.CommitteeRemarks, 'Committee recommends 15k');
});

test('the Overview lists applications and family totals for the trustee and administrator roles, not the committee, and no contact details or income', async () => {
  const rows = [
    { AppID: 801, AppUID: 'T-801', FamilyID: 'FAM-A', ApplicantName: 'Asha A', Category: 'Scholarship', Status: 'Paid', AmountRequested: 1000, ApprovedAmount: 800, PaidAmount: 800, SubmittedDate: new Date('2026-01-10'), Details: { answers: { eduLevel: 'graduation', fatherMonthlyIncome: 50000 } } },
    { AppID: 802, AppUID: 'T-802', FamilyID: 'FAM-B', ApplicantName: 'Bharat B', Category: 'Education Loan', Status: 'Approved', AmountRequested: 2000, ApprovedAmount: 1500, PaidAmount: 400, SubmittedDate: new Date('2026-01-11'), Details: { answers: { eduLevel: 'pg' } } },
    { AppID: 803, AppUID: 'T-803', FamilyID: 'FAM-A', ApplicantName: 'Asha A', Category: 'Scholarship', Status: 'Rejected', AmountRequested: 3000, ApprovedAmount: 2500, PaidAmount: 0, SubmittedDate: new Date('2026-01-12'), Details: { answers: { eduLevel: 'graduation' } } },
  ];
  // Like the database: kind, status and level are filtered there
  const fits = (a, q) => (!q.Category || (q.Category.$in ? q.Category.$in.includes(a.Category) : a.Category === q.Category))
    && (!q.Status || q.Status.$in.includes(a.Status))
    && (!q['Details.answers.eduLevel'] || a.Details.answers.eduLevel === q['Details.answers.eduLevel']);
  const chain = (value) => ({ select: () => chain(value), sort: () => chain(value), lean: async () => value });
  mock.method(Application, 'find', (q) => chain(rows.filter((a) => fits(a, q))));
  mock.method(Household, 'find', () => chain([{ FamilyID: 'FAM-A', FamilyRef: 'BPM-AAA-0001', RegisteredByName: 'Asha A' }, { FamilyID: 'FAM-B', FamilyRef: 'BPM-BBB-0001', RegisteredByName: 'Bharat B' }]));
  const result = await call('GET', '/api/entries', { headers: asUser(6) });
  assert.equal(result.status, 200);
  assert.equal((await call('GET', '/api/entries', { headers: asUser(5) })).status, 200);
  for (const user of [1, 3, 4]) assert.equal((await call('GET', '/api/entries', { headers: asUser(user) })).status, 403);
  assert.equal((await call('GET', '/api/entries')).status, 401);
  for (const user of [1, 3, 4]) assert.equal((await call('GET', '/api/entries/export', { headers: asUser(user) })).status, 403);
  assert.equal((await call('GET', '/api/entries/export', { headers: asUser(5) })).status, 200);
  assert.equal(result.json.total, 3);
  assert.deepEqual(result.json.totals, { requested: 6000, approved: 2300, paid: 1200, stillToPay: 1100 }); // not approved counts nothing
  const asha = result.json.applications.find((a) => a.AppID === 801);
  assert.equal(asha.Payment, 'paid');
  assert.equal(asha.FamilyRef, 'BPM-AAA-0001');
  assert.equal(result.json.applications.find((a) => a.AppID === 802).Payment, 'part');
  assert.equal(result.json.applications.find((a) => a.AppID === 803).Approved, 0);
  // Never the income, contact details, remarks or history
  const text = JSON.stringify(result.json);
  for (const word of ['fatherMonthlyIncome', '50000', 'Email', 'Mobile', 'History', 'Remarks']) assert.ok(!text.includes(word), word);
  assert.equal(result.json.families.total, 2);
  assert.equal(result.json.families.rows.find((f) => f.FamilyID === 'FAM-A').Paid, 800);
  // Filters, search and pages
  const loans = await call('GET', '/api/entries?kind=loan', { headers: asUser(5) });
  assert.equal(loans.json.total, 1);
  assert.equal(loans.json.applications[0].FamilyID, 'FAM-B');
  assert.equal((await call('GET', '/api/entries?q=bpm-aaa', { headers: asUser(5) })).json.total, 2);
  assert.equal((await call('GET', '/api/entries?payment=part', { headers: asUser(5) })).json.total, 1);
  assert.equal((await call('GET', '/api/entries?q=.*', { headers: asUser(5) })).json.total, 0); // plain text, never a pattern
  const paged = await call('GET', '/api/entries?limit=10&page=9', { headers: asUser(5) });
  assert.equal(paged.json.page, 1); // past the end lands on the last page
  assert.equal(paged.json.applications.length, 3);
  // The download holds what the list shows, and is recorded
  const file = await call('GET', '/api/entries/export', { headers: asUser(5) });
  assert.equal(file.status, 200);
  assert.ok(auditStore.some((e) => e.Action === 'applications downloaded' && e.Detail.rows === 3));
  const committeeAccount = MEMBERS.find((m) => m.MemberID === 4);
  const previousRole = committeeAccount.Role;
  try {
    // Every trustee role sees it; no committee role does (spec §14.3; owner, 25 Dec 2026)
    for (const role of [...COMMITTEE_ROLES, ...TRUSTEE_ROLES]) {
      committeeAccount.Role = role;
      const want = TRUSTEE_ROLES.includes(role) ? 200 : 403;
      assert.equal((await call('GET', '/api/entries', { headers: asUser(4) })).status, want, role);
      assert.equal((await call('GET', '/api/entries/export', { headers: asUser(4) })).status, want, role);
      assert.equal((await call('GET', '/api/entries/families/export', { headers: asUser(4) })).status, want, role);
    }
  } finally { committeeAccount.Role = previousRole; }
});

// The database keeps only the kinds of notice it knows: a kind the server sends but the list lacks is refused, and the
// notice is lost without a word (notices.js only logs it). The other tests stand in for the database, so check the real list.
test('every kind of notice the server sends is one the database accepts', async () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const files = ['routes', '.'].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.js')).map((f) => path.join(root, d, f)));
  const kinds = new Set();
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const m of source.matchAll(/notify(?:Applicant|Family)\([^,]+,\s*'([^']+)'|notifyStaff\([\s\S]{0,160}?kind:\s*'([^']+)'/g)) kinds.add(m[1] || m[2]);
  }
  for (const k of ['amount_revision', 'revision consent', 'returned_to_committee', 'returned', 'approved']) assert.ok(kinds.has(k), `found ${k}`);
  for (const kind of kinds) {
    let problem = null;
    try { await new Notice({ MemberID: 1, FamilyID: 'FAM-A', Kind: kind }).validate(); } catch (e) { problem = e.message; }
    assert.equal(problem, null, `the database refuses the notice kind "${kind}"`);
  }
});

test('Applications filters and XLSX export remain scoped to the signed-in household for family and staff accounts', async () => {
  const ExcelJS = require('exceljs');
  const JSZip = require('jszip');
  const rows = [
    { AppID: 910, AppUID: 'APP-910', MemberID: 1, StudentID: 10, FamilyID: 'FAM-A', ApplicantName: 'Asha A', Category: 'Scholarship', Status: 'Approved', AmountRequested: 1000, ApprovedAmount: 800, PaidAmount: 0, SubmittedDate: new Date('2026-12-10'), Details: { answers: {}, result: {} } },
    { AppID: 911, AppUID: 'APP-911', MemberID: 2, StudentID: 20, FamilyID: 'FAM-B', ApplicantName: 'Bharat B', Category: 'Education Loan', Status: 'Paid', AmountRequested: 5000, ApprovedAmount: 4000, PaidAmount: 4000, SubmittedDate: new Date('2026-12-15'), Details: { answers: {}, result: {} } },
  ];
  const chain = (value) => ({ sort() { return this; }, select() { return this; }, lean: async () => value, then: (ok, fail) => Promise.resolve(value).then(ok, fail) });
  mock.method(Application, 'find', (query) => chain(rows.filter((a) => (!query.FamilyID || a.FamilyID === query.FamilyID) && (!query.Category || a.Category === query.Category) && (!query.AmountRequested || (a.AmountRequested >= (query.AmountRequested.$gte ?? -Infinity) && a.AmountRequested <= (query.AmountRequested.$lte ?? Infinity))) && (!query.SubmittedDate || a.SubmittedDate >= (query.SubmittedDate.$gte ?? new Date(0)) && a.SubmittedDate <= (query.SubmittedDate.$lte ?? new Date(8640000000000000))))));
  mock.method(ApplicationDocument, 'find', () => chain([]));
  mock.method(Household, 'find', () => chain([{ FamilyID: 'FAM-A', FamilyRef: 'BPM-A-001', RegisteredByName: 'Asha A' }, { FamilyID: 'FAM-B', FamilyRef: 'BPM-B-002', RegisteredByName: 'Bharat B' }]));
  mock.method(FamilyMember, 'find', () => chain([{ FamilyID: 'FAM-A', Relation: 'Self', NameParts: { Last: 'Alpha' } }, { FamilyID: 'FAM-B', Relation: 'Self', NameParts: { Last: 'Beta' } }]));
  mock.method(Payment, 'find', () => chain([{ AppID: 911, Amount: 1500, PaidOn: new Date('2026-12-01') }, { AppID: 911, Amount: 2500, PaidOn: new Date('2026-12-20') }]));

  const familyResult = await call('GET', '/api/applications?type=loan&familyName=Beta', { headers: asUser(1) });
  assert.equal(familyResult.status, 200);
  assert.equal(familyResult.json.applications.length, 0);
  const staffResult = await call('GET', '/api/applications?type=loan&familyName=Beta', { headers: asUser(3) });
  assert.deepEqual(staffResult.json.applications, []); // FAM-S has no records; staff-wide access is in Review, not Applications
  assert.deepEqual((await call('GET', '/api/applications?type=scholarship', { headers: asUser(1) })).json.applications.map((a) => a.AppID), [910]);
  assert.deepEqual((await call('GET', '/api/applications?type=loan&familyName=Beta', { headers: asUser(2) })).json.applications.map((a) => a.AppID), [911]);
  assert.equal((await call('GET', '/api/applications?type=all', { headers: asUser(2) })).json.applications.length, 1);
  assert.deepEqual((await call('GET', '/api/applications?familyName=Alpha&minAmount=900&maxAmount=1500', { headers: asUser(1) })).json.applications.map((a) => a.AppID), [910]);
  assert.deepEqual((await call('GET', '/api/applications?payment=paid', { headers: asUser(2) })).json.applications.map((a) => a.AppID), [911]);
  assert.equal((await call('GET', '/api/applications?date=custom&fromDate=2026-12-01&toDate=2026-12-31', { headers: asUser(2) })).json.applications.length, 1);
  const fileResponse = await fetch(`${base}/api/applications/export.xlsx?type=loan&familyName=Beta`, { headers: asUser(2) });
  assert.equal(fileResponse.status, 200);
  assert.match(fileResponse.headers.get('content-type'), /spreadsheetml\.sheet/);
  const workbook = Buffer.from(await fileResponse.arrayBuffer());
  assert.equal(workbook.readUInt32LE(0), 0x04034B50);
  const archive = await JSZip.loadAsync(workbook);
  const worksheet = await archive.file('xl/worksheets/sheet1.xml').async('string');
  assert.equal((worksheet.match(/<row /g) || []).length, 2); // one header and one matching application row
  assert.equal((worksheet.match(/<\?xml/g) || []).length, 1); // a single declaration keeps the sheet XML valid
  const parsed = new ExcelJS.Workbook();
  await parsed.xlsx.load(workbook);
  const values = [];
  parsed.getWorksheet('Applications').eachRow((row) => values.push(row.values.slice(1)));
  assert.equal(values.length, 2);
  assert.deepEqual(values[0], ['Application ID', 'Family ID', 'Family Name', 'Applicant Name', 'Application Type', 'Application Date', 'Requested Amount', 'Approved Amount', 'Application Status', 'Payment Status', 'Payment Amount', 'Payment Date']);
  assert.ok(values[1].includes('APP-911') && values[1].includes('Beta') && values[1].includes('Bharat B'));
  assert.equal(values[1][0], 'APP-911');
  assert.equal(values[1][4], 'Loan');
  assert.equal(values[1][10], 4000);
  assert.equal(values[1][11], '2026-12-01, 2026-12-20');
  const allExport = await fetch(`${base}/api/applications/export.xlsx`, { headers: asUser(2) });
  const allWorkbook = new ExcelJS.Workbook();
  await allWorkbook.xlsx.load(Buffer.from(await allExport.arrayBuffer()));
  assert.equal(allWorkbook.getWorksheet('Applications').rowCount, 2); // header + Family B's one application
  const scholarshipExport = await fetch(`${base}/api/applications/export.xlsx?type=scholarship`, { headers: asUser(2) });
  assert.equal(scholarshipExport.status, 404); // Family B has only a loan
  const familyAScholarshipExport = await fetch(`${base}/api/applications/export.xlsx?type=scholarship`, { headers: asUser(1) });
  const scholarshipBook = new ExcelJS.Workbook();
  await scholarshipBook.xlsx.load(Buffer.from(await familyAScholarshipExport.arrayBuffer()));
  assert.equal(scholarshipBook.getWorksheet('Applications').rowCount, 2); // header + Family A's scholarship
  const emptyExport = await call('GET', '/api/applications/export.xlsx?type=scholarship&familyName=not-a-family', { headers: asUser(2) });
  assert.equal(emptyExport.status, 404);
  assert.equal(emptyExport.json.message, 'No application records available to export.');
  const familyAExport = await fetch(`${base}/api/applications/export.xlsx`, { headers: asUser(1) });
  const familyAWorkbook = new ExcelJS.Workbook();
  await familyAWorkbook.xlsx.load(Buffer.from(await familyAExport.arrayBuffer()));
  assert.equal(familyAWorkbook.getWorksheet('Applications').rowCount, 2);
  assert.equal(familyAWorkbook.getWorksheet('Applications').getRow(2).getCell(1).value, 'APP-910');
  const scoped = await call('GET', '/api/applications?familyName=Beta&familyId=FAM-B&role=Admin', { headers: asUser(1) });
  assert.equal(scoped.json.applications.length, 0);
});

// ── The four named roles: stored, assignable and equivalent to their base roles ──────────

test('the four named roles are stored exactly and inherit their base role permissions', () => {
  assert.deepEqual(NEW_ROLES.slice().sort(), ['Education Committee Member', 'Education Trustee', 'Account Committee Member', 'Account Trustee'].sort());
  for (const role of NEW_ROLES) assert.ok(ALL_ROLES.includes(role), role);
  assert.deepEqual(COMMITTEE_ROLES, ['Committee', 'Education Committee Member', 'Account Committee Member']);
  assert.deepEqual(TRUSTEE_ROLES, ['Trustee', 'Education Trustee', 'Account Trustee']);
  for (const role of COMMITTEE_ROLES) {
    assert.ok(isCommittee(role), role);
    assert.equal(isTrustee(role), false, role);
    assert.ok(canReviewStage(role, 'Committee'), role);
    assert.equal(canReviewStage(role, 'Trustee'), false, role);
  }
  for (const role of TRUSTEE_ROLES) {
    assert.ok(isTrustee(role), role);
    assert.equal(isCommittee(role), false, role);
    assert.ok(canReviewStage(role, 'Trustee'), role);
    assert.equal(canReviewStage(role, 'Committee'), false, role);
  }
  const roleEnum = Member.schema.path('Role').enumValues;
  const askEnum = StaffNote.schema.path('AskRole').enumValues;
  for (const role of NEW_ROLES) {
    assert.ok(roleEnum.includes(role), role);
    assert.ok(askEnum.includes(role), role);
  }
});

test('the Administrator can save each named role and a fresh session reads it back', async () => {
  const person = MEMBERS.find((m) => m.MemberID === 2);
  const original = person.Role;
  let previous = original;
  try {
    for (const role of NEW_ROLES) {
      const given = await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role } });
      assert.equal(given.status, 200, `${role}: ${JSON.stringify(given.json)}`);
      assert.equal(given.json.member.Role, role);
      assert.equal(person.Role, role);
      const me = await call('GET', '/api/auth/me', { headers: asUser(2) });
      assert.equal(me.status, 200, role);
      assert.equal(me.json.user.Role, role, role);
      const change = auditStore.filter((e) => e.Action === 'role changed').at(-1);
      assert.deepEqual(change.Detail, { from: previous, to: role });
      previous = role;
    }
    const bad = await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Education Committee' } });
    assert.equal(bad.status, 400);
  } finally {
    person.Role = original;
  }
});

test('Admin People and Users list the named roles as staff and filter by them', async () => {
  const added = NEW_ROLES.map((role, i) => ({ MemberID: 50 + i, Name: `Named ${i}`, Email: `named${i}@x.test`, FamilyID: `FAM-N${i}`, Role: role, save: async () => {} }));
  MEMBERS.push(...added);
  const rowsFor = (q) => MEMBERS.filter((m) => {
    if (q?.Role?.$in) return q.Role.$in.includes(m.Role);
    if (q?.Role?.$nin) return !q.Role.$nin.includes(m.Role);
    if (q?.Role) return m.Role === q.Role;
    return true;
  });
  const page = (q) => ({ sort: () => ({ skip: (n) => ({ limit: async (m) => rowsFor(q).slice(n, n + m) }), then: (ok, fail) => Promise.resolve(rowsFor(q)).then(ok, fail) }) });
  mock.method(Member, 'find', (q) => page(q));
  mock.method(Member, 'countDocuments', async (q) => rowsFor(q).length);
  const staff = await call('GET', '/api/admin/members?kind=staff', { headers: asUser(6) });
  assert.equal(staff.status, 200);
  assert.deepEqual(staff.json.members.filter((m) => NEW_ROLES.includes(m.Role)).map((m) => m.Role).sort(), NEW_ROLES.slice().sort());
  assert.equal(staff.json.counts.staff, MEMBERS.filter((m) => STAFF_ROLES.includes(m.Role)).length);
  const families = await call('GET', '/api/admin/members?kind=family', { headers: asUser(6) });
  assert.ok(families.json.members.every((m) => !STAFF_ROLES.includes(m.Role)));
  for (const role of NEW_ROLES) {
    const r = await call('GET', `/api/admin/users?role=${encodeURIComponent(role)}`, { headers: asUser(6) });
    assert.equal(r.status, 200, role);
    assert.ok(r.json.users.every((u) => u.Role === role), role);
  }
});

test('a named committee member reviews at the committee stage, checks documents and reads reports', async () => {
  const person = MEMBERS.find((m) => m.MemberID === 4);
  const original = person.Role;
  const stage = allApps.find((a) => a.AppID === 12);
  const colleague = { MemberID: 51, Name: 'Committee Colleague', Email: 'committee-colleague@x.test', FamilyID: 'FAM-COL', Role: COMMITTEE_ROLES[1], save: async () => {} };
  MEMBERS.push(colleague);
  try {
    for (const role of COMMITTEE_ROLES.slice(1)) {
      person.Role = role;
      colleague.Role = role;
      Object.assign(stage, { CurrentStep: 2, Status: 'In Review', ApprovedAmount: 0, SubStatus: '', HeldBy: 4, HeldByName: person.Name, HeldSince: new Date(), HeldActiveAt: new Date(), ReleaseWarnedAt: null });
      const queue = await call('GET', '/api/officer/queue', { headers: asUser(4) });
      assert.equal(queue.status, 200, role);
      assert.deepEqual(queue.json.applications.map((a) => a.AppID), [12], role);
      const detail = await call('GET', '/api/officer/applications/12', { headers: asUser(4) });
      assert.equal(detail.json.canAct, true, role);
      assert.equal(detail.json.waitingFor, 'Committee', role);
      assert.deepEqual(detail.json.payments, [], role);
      assert.ok(detail.json.colleagues.some((p) => p.MemberID === colleague.MemberID), role);
      assert.equal((await call('GET', '/api/applications?type=all', { headers: asUser(4) })).status, 200, role);
      const exported = await fetch(`${base}/api/applications/export.xlsx?type=all`, { headers: asUser(4) });
      assert.equal(exported.status, 404, role); // applications export stays family-scoped; the application remains in the staff Review queue
      const docId = 600 + COMMITTEE_ROLES.indexOf(role);
      docStore.push({ DocID: docId, AppID: 12, FamilyID: 'FAM-B', DocType: 'Income Certificate', FileName: 'a.pdf', Status: 'Uploaded' });
      const checked = await call('PATCH', `/api/applications/12/documents/${docId}`, { headers: asUser(4), body: { status: 'Accepted' } });
      assert.equal(checked.status, 200, role);
      const decided = await review(4, 12, { action: 'approve', approvedAmount: 30000, remarks: 'Fees are lower.' });
      assert.equal(decided.status, 200, `${role}: ${JSON.stringify(decided.json)}`);
      assert.equal(decided.json.application.CurrentStep, 3, role);
      assert.equal(decided.json.application.History.at(-1).ByRole, role, role);
    }
  } finally {
    person.Role = original;
  }
});

test('a named trustee approves, pays, and sees the overview, entries and reports', async () => {
  const person = MEMBERS.find((m) => m.MemberID === 5);
  const original = person.Role;
  const approvalApp = allApps.find((a) => a.AppID === 13);
  const paymentApp = allApps.find((a) => a.AppID === 14);
  const colleague = { MemberID: 52, Name: 'Trustee Colleague', Email: 'trustee-colleague@x.test', FamilyID: 'FAM-COL', Role: TRUSTEE_ROLES[1], save: async () => {} };
  MEMBERS.push(colleague);
  const restore = () => {
    Object.assign(approvalApp, { CurrentStep: 3, Status: 'In Review', ApprovedAmount: 40000, PaidAmount: 0, SubStatus: '', HeldBy: 5, HeldByName: person.Name, HeldSince: new Date(), HeldActiveAt: new Date(), ReleaseWarnedAt: null });
    Object.assign(paymentApp, { CurrentStep: 4, Status: 'Approved', ApprovedAmount: 40000, PaidAmount: 0, SubStatus: '', HeldBy: 5, HeldByName: person.Name, HeldSince: new Date(), HeldActiveAt: new Date(), ReleaseWarnedAt: null });
  };
  try {
    for (const role of TRUSTEE_ROLES.slice(1)) {
      person.Role = role;
      colleague.Role = role;
      restore();
      const queue = await call('GET', '/api/officer/queue', { headers: asUser(5) });
      assert.equal(queue.status, 200, role);
      assert.deepEqual(queue.json.applications.map((a) => a.AppID).sort(), [13, 14], role);
      const detail = await call('GET', '/api/officer/applications/14', { headers: asUser(5) });
      assert.equal(detail.json.canAct, true, role);
      assert.equal(detail.json.waitingFor, 'Trustee', role);
      assert.ok('BudgetLeft' in detail.json.application, role);
      assert.ok(detail.json.colleagues.some((p) => p.MemberID === colleague.MemberID), role);
      assert.equal((await call('GET', '/api/officer/payments', { headers: asUser(5) })).status, 200, role);
      assert.equal((await call('GET', '/api/officer/overview', { headers: asUser(5) })).status, 200, role);
      assert.equal((await call('GET', '/api/entries', { headers: asUser(5) })).status, 200, role);
      assert.equal((await call('GET', '/api/entries/export', { headers: asUser(5) })).status, 200, role);
      const decided = await review(5, 13, { action: 'approve', approvedAmount: 40000 });
      assert.equal(decided.status, 200, `${role}: ${JSON.stringify(decided.json)}`);
      assert.equal(decided.json.application.CurrentStep, 4, role);
      assert.equal(decided.json.application.History.at(-1).ByRole, role, role);
      const paid = await pay(5, 14, goodPayment);
      assert.equal(paid.status, 200, `${role}: ${JSON.stringify(paid.json)}`);
      assert.equal(paid.json.application.History.at(-1).ByRole, role, role);
    }
  } finally {
    person.Role = original;
  }
});

test('document access for a named role follows the base role chosen by the Administrator', async () => {
  docStore.push({ DocID: 950, AppID: 5, FamilyID: 'FAM-B', DocType: 'Income Certificate', FileName: 'a.pdf', StorageKey: 'missing-key', MimeType: 'application/pdf', Size: 3 });
  const set = await call('PUT', '/api/admin/settings', { headers: asUser(6), body: { documentRoles: ['Committee', 'Trustee'] } });
  assert.equal(set.status, 200);
  const committee = MEMBERS.find((m) => m.MemberID === 4);
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const committeeBefore = committee.Role;
  const trusteeBefore = trustee.Role;
  try {
    for (const [id, role] of [[4, NEW_ROLES[0]], [5, NEW_ROLES[1]]]) {
      MEMBERS.find((m) => m.MemberID === id).Role = role;
      const r = await call('GET', '/api/applications/5/documents/950/file', { headers: asUser(id) });
      assert.notEqual(r.status, 403, `${role}: ${JSON.stringify(r.json)}`);
      assert.ok(auditStore.some((e) => e.Action === 'document opened' && e.Detail?.role === role), role);
    }
  } finally {
    committee.Role = committeeBefore;
    trustee.Role = trusteeBefore;
  }
});

test('notices for a base role reach the named roles as well', async () => {
  const committee = MEMBERS.find((m) => m.MemberID === 4);
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const committeeBefore = committee.Role;
  const trusteeBefore = trustee.Role;
  try {
    committee.Role = 'Education Committee Member';
    await notifyStaff(['Committee'], { familyId: 'FAM-NOTICE', kind: 'new application' });
    assert.ok(noticeStore.some((n) => n.MemberID === 4));
    committee.Role = committeeBefore;
    trustee.Role = 'Account Trustee';
    await notifyStaff(['Trustee'], { familyId: 'FAM-NOTICE', kind: 'revision consent' });
    assert.ok(noticeStore.some((n) => n.MemberID === 5));
  } finally {
    committee.Role = committeeBefore;
    trustee.Role = trusteeBefore;
  }
});

test('family members still have no staff or admin access after the named roles were added', async () => {
  for (const path of ['/api/officer/queue', '/api/officer/payments', '/api/officer/overview', '/api/entries', '/api/admin/members']) {
    assert.equal((await call('GET', path, { headers: asUser(1) })).status, 403, path);
  }
});

test('five-step path: sent back to the Committee, it waits for the Education Committee and the note stays in the office', async () => {
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const committee = MEMBERS.find((m) => m.MemberID === 4);
  const before = [trustee.Role, committee.Role];
  const now = new Date();
  const application = {
    AppID: 992, AppUID: 'APP-26-0992', MemberID: 1, FamilyID: 'FAM-A', StudentID: 10,
    ApplicantName: 'Child A', Category: 'Scholarship', WorkflowVersion: 2, CurrentStep: 3,
    AssignedRole: 'Education Trustee', Status: 'In Review', HeldBy: 5, HeldByName: trustee.Name, HeldSince: now, HeldActiveAt: now,
    AmountRequested: 20000, ApprovedAmount: 15000, PaidAmount: 0, SubmittedDate: now, Remarks: '', TrusteeRemarks: '',
    Details: { answers: {}, result: { eligibleAmount: 20000 } },
    History: [{ At: now, ByMemberID: 4, ByRole: 'Education Committee Member', Stage: 'Education Committee review', Action: 'approved', Amount: 15000 }],
    save: async () => application, toObject() { return { ...this }; },
  };
  allApps.push(application);
  try {
    trustee.Role = 'Education Trustee';
    committee.Role = 'Education Committee Member';
    const sent = await call('POST', '/api/officer/applications/992/review', { headers: asUser(5), body: { action: 'return_to_committee', remarks: 'OFFICE ONLY: check the marksheet.' } });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    assert.equal(application.CurrentStep, 2);
    assert.equal(application.AssignedRole, 'Education Committee Member');
    assert.equal(application.HeldBy, null);
    assert.ok(noticeStore.some((n) => n.MemberID === 4 && n.Kind === 'returned_to_committee' && n.AppID === 992));
    // The family is not shown the note; the office reads it in the history
    const family = await call('GET', '/api/applications/992', { headers: asUser(1) });
    assert.equal(family.status, 200);
    assert.equal(JSON.stringify(family.json).includes('OFFICE ONLY'), false);
    assert.ok(application.History.some((h) => h.Action === 'returned to committee' && h.Comment.startsWith('OFFICE ONLY')));
    // The Committee finds it, takes it and passes it on again
    const queue = await call('GET', '/api/officer/queue', { headers: asUser(4) });
    assert.ok(queue.json.applications.some((a) => a.AppID === 992));
    assert.equal((await call('POST', '/api/officer/applications/992/take', { headers: asUser(4) })).status, 200);
    assert.equal((await call('POST', '/api/officer/applications/992/review', { headers: asUser(4), body: { action: 'approve', approvedAmount: 15000, remarks: 'Checked again.' } })).status, 200);
    assert.equal(application.CurrentStep, 3);
    assert.equal(application.AssignedRole, 'Education Trustee');
  } finally {
    [trustee.Role, committee.Role] = before;
    allApps.splice(allApps.indexOf(application), 1);
  }
});

test('applications already lost by the old send-back are put back in front of the Education Committee', async () => {
  const { repairSentBack, roleWaitedFor } = require('../workflow');
  const lost = { AppID: 993, WorkflowVersion: 2, CurrentStep: 2, Status: 'In Review', AssignedRole: 'Education Trustee', Remarks: 'note', TrusteeRemarks: 'note', __v: 0 };
  const calls = [];
  const model = { updateMany: async (filter, update) => {
    calls.push(filter);
    if (Object.entries(filter).every(([k, v]) => lost[k] === v)) { Object.assign(lost, update.$set); return { modifiedCount: 1 }; }
    return { modifiedCount: 0 };
  } };
  assert.equal(roleWaitedFor(lost), null);
  assert.equal(await repairSentBack(model), 1);
  assert.equal(roleWaitedFor(lost), 'Education Committee Member');
  assert.equal(lost.Remarks, '');
  assert.equal(lost.TrusteeRemarks, '');
  assert.equal(await repairSentBack(model), 0); // safe to run on every start
});

test('a test account stops working as soon as test sign-in is off, even if it is already signed in', async () => {
  const demo = MEMBERS.find((m) => m.MemberID === 5);
  const oldDemo = demo.IsDemo;
  const oldEnv = [process.env.DEV_LOGIN, process.env.NODE_ENV];
  const set = (name, value) => { if (value === undefined) delete process.env[name]; else process.env[name] = value; };
  try {
    demo.IsDemo = true;
    process.env.DEV_LOGIN = 'true';
    const signedIn = await call('POST', '/api/auth/dev-login', { headers: { 'Content-Type': 'application/json' }, body: { memberId: 5 } });
    assert.equal(signedIn.status, 200, JSON.stringify(signedIn.json));
    const headers = { Authorization: `Bearer ${signedIn.json.token}`, 'Content-Type': 'application/json' };
    assert.equal((await call('GET', '/api/auth/me', { headers })).status, 200);
    for (const [devLogin, nodeEnv] of [['false', oldEnv[1]], [undefined, oldEnv[1]], ['true', 'production']]) {
      set('DEV_LOGIN', devLogin);
      set('NODE_ENV', nodeEnv);
      assert.equal((await call('GET', '/api/auth/me', { headers })).status, 401, `DEV_LOGIN=${devLogin} NODE_ENV=${nodeEnv}`);
      assert.equal((await call('POST', '/api/auth/refresh', { headers })).status, 401, `DEV_LOGIN=${devLogin} NODE_ENV=${nodeEnv}`);
      assert.equal((await call('GET', '/api/auth/me', { headers: asUser(1) })).status, 200); // real accounts are not touched
    }
  } finally {
    demo.IsDemo = oldDemo;
    set('DEV_LOGIN', oldEnv[0]);
    set('NODE_ENV', oldEnv[1]);
  }
});

test('"today" is the date in India, also between midnight and 5:30 am', async (t) => {
  // 00:30 on 24 December in India, which is still 23 December in UTC
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-23T19:00:00Z') });
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const oldRole = trustee.Role;
  const application = {
    AppID: 994, AppUID: 'APP-26-0994', MemberID: 1, FamilyID: 'FAM-A', StudentID: 10, ApplicantName: 'Child A', Category: 'Scholarship',
    CurrentStep: 4, Status: 'Approved', AmountRequested: 10000, ApprovedAmount: 10000, PaidAmount: 0, SubmittedDate: new Date('2026-12-01T10:00:00Z'),
    HeldBy: 5, HeldByName: trustee.Name, HeldSince: new Date(), HeldActiveAt: new Date(), History: [],
    save: async () => application, toObject() { return { ...this }; },
  };
  allApps.push(application);
  try {
    // A scholarship payment dated today is taken; tomorrow is still the future
    const pay = (paidOn) => call('POST', '/api/officer/applications/994/payments', { headers: asUser(5), body: { amount: 100, method: 'Cheque', paidOn, reference: 'CHQ-994', paidTo: 'School' } });
    assert.match((await pay('2026-12-25')).json.message, /future/);
    const paid = await pay('2026-12-24');
    assert.ok(paid.status < 300, JSON.stringify(paid.json));

    // A loan transfer dated today passes the date check (there is no such loan, so it is refused for that instead)
    trustee.Role = 'Account Trustee';
    const transfer = (transferDate) => call('POST', '/api/officer/loan-disbursements/995/transfers', { headers: asUser(5), body: { amount: 100, transferDate, transactionReference: 'UTR-994-AA', method: 'NEFT' } });
    assert.equal((await transfer('2026-12-25')).status, 400);
    assert.notEqual((await transfer('2026-12-24')).status, 400);

    const { feeDeadlineError } = require('../routes/eligibility');
    assert.equal(feeDeadlineError({ feesPaid: true, feePaymentDate: '2026-12-24' }), '');
    assert.match(feeDeadlineError({ feesPaid: true, feePaymentDate: '2026-12-25' }), /future/);
    assert.equal(feeDeadlineError({ feesPaid: true, feePaymentDate: '2026-12-09' }), ''); // 15 days before today in India
    assert.match(feeDeadlineError({ feesPaid: true, feePaymentDate: '2026-12-08' }), /15 days/);
  } finally {
    trustee.Role = oldRole;
    allApps.splice(allApps.indexOf(application), 1);
  }
});

test('after bank details are returned, the family sends new ones and the loan is shown as needing them', async () => {
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const oldRole = trustee.Role;
  const application = {
    AppID: 996, AppUID: 'APP-26-0996', MemberID: 1, FamilyID: 'FAM-A', StudentID: 10, ApplicantName: 'Child A', Category: 'Education Loan',
    WorkflowVersion: 2, CurrentStep: 5, AssignedRole: 'Account Trustee', Status: 'Loan Approved', AmountRequested: 50000, ApprovedAmount: 46000,
    PaidAmount: 0, SubmittedDate: new Date(), Details: { answers: {}, result: { loanOnly: true, loanMax: 46000 } }, History: [],
    save: async () => application, toObject() { return { ...this }; },
  };
  allApps.push(application);
  const repayment = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  const send = (user, accountNumber) => call('POST', '/api/applications/996/loan-disbursement/bank-details', { headers: asUser(user), body: {
    bankName: 'State Bank of India', accountHolderName: 'Child A', accountNumber, confirmAccountNumber: accountNumber, ifsc: 'SBIN0000123', repaymentStartDate: repayment,
  } });
  const decide = (body) => call('POST', '/api/officer/loan-disbursements/996/decision', { headers: asUser(5), body });
  const inTab = async (tab) => (await call('GET', `/api/applications?tab=${tab}`, { headers: asUser(1) })).json.applications.some((a) => a.AppID === 996);
  try {
    trustee.Role = 'Account Trustee';
    assert.equal((await send(1, '123456789012')).status, 200);
    assert.equal((await decide({ action: 'return', comment: 'This is not your account.' })).status, 200);
    assert.equal(application.Status, 'Bank Details Returned');
    assert.equal(await inTab('attention'), true);
    assert.equal(await inTab('approved'), false);
    assert.equal((await send(2, '999999999999')).status, 404); // not another family
    const again = await send(1, '210987654321');
    assert.equal(again.status, 200, JSON.stringify(again.json));
    assert.equal(application.Status, 'Bank Details Submitted');
    assert.equal(application.History.at(-1).From, 'Bank Details Returned');
    const record = loanStore.find((r) => r.AppID === 996);
    assert.equal(record.AccountLast4, '4321');
    assert.equal(record.TrusteeDecision, '');
    assert.equal(record.TrusteeComment, '');
    assert.equal((await decide({ action: 'approve' })).status, 200);
    assert.equal(application.Status, 'Loan Sanctioned');
    assert.equal((await send(1, '111111111111')).status, 409); // once sanctioned, they cannot be changed
  } finally {
    trustee.Role = oldRole;
    allApps.splice(allApps.indexOf(application), 1);
  }
});

test('a loan whose bank details were rejected before rejecting was removed is returned to the family', async () => {
  const { returnRejected } = require('../loanDisbursement');
  const stuck = { Status: 'Bank Details Rejected', SubStatus: 'Bank details not accepted' };
  const model = { updateMany: async (filter, update) => {
    if (stuck.Status !== filter.Status) return { modifiedCount: 0 };
    Object.assign(stuck, update.$set);
    return { modifiedCount: 1 };
  } };
  assert.equal(await returnRejected(model), 1);
  assert.equal(stuck.Status, 'Bank Details Returned');
  assert.equal(await returnRejected(model), 0); // safe to run on every start
});

const budgetLoan = (extra) => {
  const year = require('../budget').currentAcademicYear();
  const app = {
    AppID: 997, AppUID: 'APP-26-0997', MemberID: 1, FamilyID: 'FAM-A', StudentID: 10, ApplicantName: 'Child A', Category: 'Education Loan',
    WorkflowVersion: 2, CurrentStep: 5, AssignedRole: 'Account Trustee', Status: 'Loan Approved', AmountRequested: 50000, ApprovedAmount: 46000,
    PaidAmount: 0, AcademicYear: year, SubmittedDate: new Date(), Details: { answers: {}, result: { loanOnly: true, loanMax: 46000 } }, History: [],
    save: async () => app, toObject() { return { ...this }; }, ...extra,
  };
  allApps.push(app);
  return app;
};

test('applications are closed until an Administrator opens them; family registration carries on', async () => {
  delete settingsStore.applicationsOpen; // as on a new server
  const closed = async (method, url, user = 1) => {
    const res = await call(method, url, { headers: asUser(user), body: {} });
    assert.equal(res.status, 403, `${method} ${url}`);
    assert.equal(res.json.code, 'APPLICATIONS_CLOSED', `${method} ${url}`);
  };
  await closed('POST', '/api/applications/submit');
  await closed('PUT', '/api/applications/draft');
  await closed('POST', '/api/applications/100/resubmit');
  await closed('POST', '/api/applications/100/documents');
  await closed('POST', '/api/applications/100/loan-disbursement/bank-details');
  await closed('POST', '/api/eligibility/check-policy');
  await closed('POST', '/api/officer/applications/100/review', 4);
  await closed('POST', '/api/officer/applications/100/payments', 5);
  await closed('POST', '/api/officer/loan-disbursements/100/decision', 5);
  assert.equal(createdApps.length, 0);

  // Reading still works, and so does the family's own registration
  assert.equal((await call('GET', '/api/applications', { headers: asUser(1) })).status, 200);
  const status = () => call('GET', '/api/family/registration/status', { headers: asUser(1) });
  assert.equal((await status()).json.applicationsOpen, false);
  assert.equal((await call('PUT', '/api/family/member-count', { headers: asUser(1), body: { memberCount: 4 } })).status, 200);

  // Only an Administrator opens them, with a plain yes or no, and it is recorded
  const open = (user, value) => call('PUT', '/api/admin/settings', { headers: asUser(user), body: { applicationsOpen: value } });
  assert.equal((await open(1, true)).status, 403);
  assert.equal((await open(5, true)).status, 403);
  assert.equal((await open(6, 'true')).status, 400);
  assert.equal(settingsStore.applicationsOpen, undefined);
  const opened = await open(6, true);
  assert.equal(opened.status, 200);
  assert.equal(opened.json.settings.applicationsOpen, true);
  assert.equal(auditStore.some((a) => a.Target === 'applicationsOpen' && a.Detail.to === true), true);
  assert.equal((await status()).json.applicationsOpen, true);
  assert.notEqual((await call('POST', '/api/eligibility/check-policy', { headers: asUser(1), body: {} })).status, 403);
});

test('marital status is never guessed: an adult has to say it, a child is not asked', async () => {
  const adult = { bpmMember: false, bpmLifetimeMember: false, bhanuLifeMember: false, gender: 'Male', educationLevel: '12th Std', occupation: 'Business', name: 'Ravi B Mange', relation: 'Brother', dob: '1990-01-01', mobile: '9876500088', email: 'family@example.com', changeSet: 'marital' };
  const add = (body) => call('POST', '/api/family/add', { headers: asUser(1), body });
  const missing = await add(adult);
  assert.equal(missing.status, 400);
  assert.equal(missing.json.message, 'Please choose the marital status.');
  assert.equal((await add({ ...adult, maritalStatus: 'Complicated' })).status, 400);
  const saved = await add({ ...adult, maritalStatus: 'Widowed' });
  assert.equal(saved.status, 200, saved.json.message);
  const child = await add({ ...adult, name: 'Om B Mange', relation: 'Son', dob: '2018-01-01', educationLevel: '3rd Std', occupation: 'Not working', guardianConsent: true, mobile: '', email: '' });
  assert.equal(child.status, 200, child.json.message);
});

test('the account takes the name its owner gave themselves as Self, not the Google one; nobody else changes it', async () => {
  const account = { MemberID: 1, Name: 'Google Name', FamilyID: 'FAM-A', Role: 'Member', Email: 'asha@example.com' };
  const records = [{ Relation: 'Brother', Name: 'Someone Else', AccountID: 1 }];
  const renamed = [];
  mock.method(Member, 'findOne', () => ({ select: async () => account, then: (ok, fail) => Promise.resolve(account).then(ok, fail) }));
  mock.method(Member, 'updateOne', async (q, u) => { renamed.push([q.MemberID, u.$set.Name]); return {}; });
  mock.method(FamilyMember, 'find', async (q) => records.filter((p) => p.AccountID === q.AccountID));
  const me = async () => (await call('GET', '/api/auth/me', { headers: asUser(1) })).json.user.Name;
  assert.equal(await me(), 'Google Name'); // a linked record that is not Self
  records.push({ Relation: 'Self', Name: 'Devansh Amrit Mav', AccountID: 1 });
  assert.equal(await me(), 'Devansh Amrit Mav');
  assert.deepEqual(renamed, [[1, 'Devansh Amrit Mav']]); // saved once, on their own account only
  await me();
  assert.equal(renamed.length, 1);
});

test('a child with no Aadhaar card yet needs no name from it; anyone with a card gives first and last, middle if any', async () => {
  registering(); // these save at once; an accepted family's changes wait for a Verifier
  const y = new Date().getFullYear();
  const child = { relation: 'Son', dob: `${y - 3}-01-01`, guardianConsent: true, educationLevel: 'No schooling', occupation: 'Not working' };
  const none = await addMember(1, { ...child, name: 'Baby Kiran Mav', noAadhaar: true, aadhaarFirst: 'Typed', aadhaarLast: 'Earlier' });
  assert.equal(none.status, 200, none.json.message);
  const saved = familyStore.find((m) => m.Name === 'Baby Kiran Mav');
  assert.deepEqual([saved.NoAadhaar, saved.AadhaarName], [true, '']);
  const two = await addMember(1, { ...child, name: 'Twin Kiran Mav', dob: `${y - 4}-02-02`, aadhaarFirst: 'Twin', aadhaarLast: 'Mav' });
  assert.equal(two.status, 200, two.json.message);
  assert.equal(familyStore.find((m) => m.Name === 'Twin Kiran Mav').AadhaarName, 'Twin Mav'); // no middle name on the card
  assert.equal((await addMember(1, { ...child, name: 'Half Kiran Mav', dob: `${y - 5}-03-03`, aadhaarFirst: 'Half' })).status, 400);
  // an adult cannot say there is no card to get past the name
  const adult = await addMember(1, { name: 'Grown Kiran Mav', relation: 'Brother', dob: '1990-01-01', mobile: '9876500093', noAadhaar: true, aadhaarFirst: 'Grown' });
  assert.equal(adult.status, 400);
  assert.equal(adult.json.message, 'Please give the first and last name as on the Aadhaar card.');
});

test('loans come off the loan budget from final approval, and move to paid as money is sent', async () => {
  const { budgetSummary, currentAcademicYear } = require('../budget');
  settingsStore.budget = { [currentAcademicYear()]: { loan: 500000 } };
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const oldRole = trustee.Role;
  const application = budgetLoan();
  const loan = async () => (await budgetSummary()).loan;
  const entry = async () => (await call('GET', '/api/entries?q=APP-26-0997', { headers: asUser(6) })).json;
  const overview = async () => (await call('GET', '/api/officer/overview', { headers: asUser(6) })).json;
  const mine = async () => (await call('GET', '/api/applications', { headers: asUser(1) })).json.applications.find((a) => a.AppID === 997);
  try {
    for (const status of ['Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned']) {
      application.Status = status;
      assert.deepEqual(await loan(), { budget: 500000, committed: 46000, paid: 0, remaining: 454000 }, status);
      assert.equal((await entry()).totals.approved, 46000, status);
      assert.equal((await mine()).PaymentState, 'unpaid', status);
    }

    trustee.Role = 'Account Trustee';
    loanStore.push({ AppID: 997, FamilyID: 'FAM-A', ApprovedAmount: 46000, TrusteeDecision: 'approved', TransferStatus: 'Sanctioned - awaiting fund transfer', TransferredAmount: 0, History: [], save: async () => {} });
    const send = (amount, ref) => call('POST', '/api/officer/loan-disbursements/997/transfers', { headers: asUser(5), body: { amount, transferDate: '2026-12-01', transactionReference: ref, method: 'NEFT' } });
    assert.equal((await send(20000, 'UTR-BUDGET-1')).status, 200);
    assert.equal(application.PaidAmount, 20000);
    assert.deepEqual(await loan(), { budget: 500000, committed: 26000, paid: 20000, remaining: 454000 });
    const totals = (await entry()).totals;
    assert.deepEqual([totals.approved, totals.paid, totals.stillToPay], [46000, 20000, 26000]);
    const o = await overview();
    assert.deepEqual([o.kinds.loan.approved >= 46000, o.kinds.loan.paid >= 20000, o.budget.loan.paid], [true, true, 20000]);
    assert.equal(o.months.find((m) => m.month === '2026-12').paid >= 20000, true); // the month the money went
    assert.equal((await mine()).PaymentState, 'part');

    assert.equal((await send(26000, 'UTR-BUDGET-2')).status, 200);
    assert.deepEqual(await loan(), { budget: 500000, committed: 0, paid: 46000, remaining: 454000 });
    assert.equal((await mine()).PaymentState, 'paid');
  } finally {
    trustee.Role = oldRole;
    allApps.splice(allApps.indexOf(application), 1);
  }
});

test('approving a loan over the budget warns first, and a loan already given this year is shown', async () => {
  const { currentAcademicYear } = require('../budget');
  settingsStore.budget = { [currentAcademicYear()]: { loan: 40000 } };
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const oldRole = trustee.Role;
  const now = new Date();
  const application = budgetLoan({ Status: 'In Review', HeldBy: 5, HeldByName: trustee.Name, HeldSince: now, HeldActiveAt: now });
  const second = budgetLoan({ AppID: 998, AppUID: 'APP-26-0998', Status: 'In Review', CurrentStep: 2, AssignedRole: 'Education Committee Member' });
  try {
    trustee.Role = 'Account Trustee';
    const approve = (more) => call('POST', '/api/officer/applications/997/review', { headers: asUser(5), body: { action: 'approve', approvedAmount: 46000, remarks: 'Under policy.', ...more } });
    const warned = await approve();
    assert.equal(warned.status, 409, JSON.stringify(warned.json));
    assert.equal(warned.json.code, 'OVER_BUDGET');
    assert.equal(application.Status, 'In Review');
    assert.equal((await approve({ overBudget: true })).status, 200);
    assert.equal(application.Status, 'Loan Approved');
    const view = await call('GET', '/api/officer/applications/998', { headers: asUser(6) });
    assert.equal(view.json.application.GivenThisYear.Amount, 46000, JSON.stringify(view.json.application.GivenThisYear));
  } finally {
    trustee.Role = oldRole;
    for (const app of [application, second]) allApps.splice(allApps.indexOf(app), 1);
  }
});

test('transfers recorded before loans counted are put on their applications', async () => {
  const { recordPaidOnApplications } = require('../loanDisbursement');
  const app = { AppID: 1, FamilyID: 'F', PaidAmount: 0 };
  const loans = { find: async () => [{ AppID: 1, FamilyID: 'F', TransferredAmount: 20000 }] };
  const apps = { updateOne: async (q, update) => {
    const next = Math.max(app.PaidAmount, update.$max.PaidAmount);
    const changed = next !== app.PaidAmount && q.AppID === app.AppID && q.FamilyID === app.FamilyID;
    if (changed) app.PaidAmount = next;
    return { modifiedCount: changed ? 1 : 0 };
  } };
  assert.equal(await recordPaidOnApplications(loans, apps), 1);
  assert.equal(app.PaidAmount, 20000);
  assert.equal(await recordPaidOnApplications(loans, apps), 0); // safe to run on every start
});

test('loan bank details are encrypted, family-scoped, amount-locked, corrected, and sanctioned only by the Account Trustee', async () => {
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const oldRole = trustee.Role;
  const now = new Date();
  const repayment = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  const application = {
    AppID: 990, AppUID: 'APP-26-0990', MemberID: 1, FamilyID: 'FAM-A', StudentID: 10,
    ApplicantName: 'Child A', Category: 'Education Loan', WorkflowVersion: 2, CurrentStep: 5,
    AssignedRole: 'Account Trustee', Status: 'In Review', SubStatus: 'Forwarded to Account Trustee', HeldBy: 5, HeldByName: trustee.Name, HeldSince: now, HeldActiveAt: now,
    AmountRequested: 50000, ApprovedAmount: 46000, PaidAmount: 0, SubmittedDate: now,
    Details: { answers: {}, result: { eligibleAmount: 46000, loanOnly: true, loanMax: 46000 } }, History: [],
    save: async () => application, toObject() { return { ...this }; },
  };
  allApps.push(application);
  try {
    trustee.Role = 'Account Trustee';
    const finalApproval = await call('POST', '/api/officer/applications/990/review', { headers: asUser(5), body: { action: 'approve', approvedAmount: 46000, remarks: 'Approved amount under policy.' } });
    assert.equal(finalApproval.status, 200, JSON.stringify(finalApproval.json));
    assert.equal(application.Status, 'Loan Approved');
    assert.equal(sentMail.filter((mail) => /loan application has received final approval/i.test(mail.subject)).length, 1);
    assert.equal(noticeStore.filter((notice) => notice.AppID === 990 && notice.Kind === 'approved').length, 1);
    assert.equal(application.History.filter((entry) => entry.Action === 'approved').length, 1);
    assert.equal((await call('POST', '/api/officer/applications/990/review', { headers: asUser(5), body: { action: 'approve', approvedAmount: 46000 } })).status, 409);
    assert.equal((await call('POST', '/api/officer/loan-disbursements/990/decision', { headers: asUser(5), body: { action: 'approve' } })).status, 409); // cannot sanction before bank details are submitted
    assert.equal((await call('GET', '/api/applications/990/loan-disbursement', { headers: asUser(2) })).status, 404);
    assert.equal((await call('GET', '/api/applications/990/loan-disbursement', { headers: asUser(7) })).status, 404);
    assert.equal((await call('POST', '/api/applications/990/loan-disbursement/bank-details', { headers: asUser(1), body: {
      bankName: 'State Bank of India', accountHolderName: 'Child A', accountNumber: '123456789012', confirmAccountNumber: '123456789013', ifsc: 'SBIN0000123', repaymentStartDate: repayment,
    } })).status, 400);
    assert.equal((await call('POST', '/api/applications/990/loan-disbursement/bank-details', { headers: asUser(1), body: {
      bankName: 'State Bank of India', accountHolderName: 'Child A', accountNumber: '123456789012', confirmAccountNumber: '123456789012', ifsc: 'BADIFSC', repaymentStartDate: repayment,
    } })).status, 400);
    assert.equal((await call('POST', '/api/applications/990/loan-disbursement/bank-details', { headers: asUser(2), body: {
      bankName: 'State Bank of India', accountHolderName: 'Child A', accountNumber: '123456789012', confirmAccountNumber: '123456789012', ifsc: 'SBIN0000123', repaymentStartDate: repayment, amount: 1,
    } })).status, 404);
    assert.equal((await call('POST', '/api/applications/990/loan-disbursement/bank-details', { headers: asUser(7), body: {
      bankName: 'State Bank of India', accountHolderName: 'Child A', accountNumber: '123456789012', confirmAccountNumber: '123456789012', ifsc: 'SBIN0000123', repaymentStartDate: repayment,
    } })).status, 404);
    assert.equal((await call('POST', '/api/applications/990/loan-disbursement/bank-details', { headers: asUser(1), body: {} })).status, 400);
    const submitted = await call('POST', '/api/applications/990/loan-disbursement/bank-details', { headers: asUser(1), body: {
      bankName: 'State Bank of India', accountHolderName: 'Child A', accountNumber: '123456789012', confirmAccountNumber: '123456789012', ifsc: 'SBIN0000123', repaymentStartDate: repayment, amount: 1,
    } });
    assert.equal(submitted.status, 200, JSON.stringify(submitted.json));
    assert.equal(submitted.json.PDCRequired, 16);
    assert.equal(submitted.json.ApprovedAmount, 46000);
    assert.equal(application.Status, 'Bank Details Submitted');
    assert.equal(loanStore[0].BankDetails.AccountNumber, '123456789012'); // kept in the loan's record (owner, 25 Dec 2026)
    const ownView = await call('GET', '/api/applications/990/loan-disbursement', { headers: asUser(1) });
    assert.equal(ownView.status, 200);
    assert.equal(JSON.stringify(ownView.json).includes('123456789012'), false);
    assert.equal((await call('GET', '/api/officer/loan-disbursements', { headers: asUser(4) })).status, 403);
    assert.equal((await call('POST', '/api/officer/loan-disbursements/990/decision', { headers: asUser(4), body: { action: 'approve' } })).status, 403);

    const queue = await call('GET', '/api/officer/loan-disbursements', { headers: asUser(5) });
    assert.equal(queue.status, 200);
    assert.equal(queue.json.applications[0].bank.MaskedAccountNumber, '••••9012');
    assert.equal(queue.json.applications[0].bank.AccountNumber, undefined);
    const numberRoute = '/api/officer/loan-disbursements/990/account-number';
    const opened = () => auditStore.filter((e) => e.Action === 'bank account number opened');
    for (const other of [1, 3, 4, 6]) assert.equal((await call('GET', numberRoute, { headers: asUser(other) })).status, 403, `member ${other}`);
    assert.equal((await call('GET', numberRoute)).status, 401);
    const ownFamily = trustee.FamilyID;
    trustee.FamilyID = 'FAM-A'; // never their own household's
    assert.equal((await call('GET', numberRoute, { headers: asUser(5) })).status, 404);
    trustee.FamilyID = ownFamily;
    assert.equal(opened().length, 0);
    const full = await call('GET', numberRoute, { headers: asUser(5) });
    assert.equal(full.status, 200, JSON.stringify(full.json));
    assert.equal(full.json.AccountNumber, '123456789012');
    assert.equal(opened().length, 1);
    assert.equal(JSON.stringify(opened()).includes('123456789012'), false); // who and when, never the number
    // Details sealed with a key before 25 Dec 2026 cannot be read: the list still opens, and the loan cannot be sanctioned
    const saved = loanStore[0].BankDetails;
    loanStore[0].BankDetails = null;
    loanStore[0].EncryptedBankDetails = 'v2.old.sealed.value';
    const unreadable = await call('GET', '/api/officer/loan-disbursements', { headers: asUser(5) });
    assert.equal(unreadable.status, 200);
    assert.equal(unreadable.json.applications[0].BankUnreadable, true);
    assert.equal((await call('GET', numberRoute, { headers: asUser(5) })).status, 409);
    assert.equal((await call('POST', '/api/officer/loan-disbursements/990/decision', { headers: asUser(5), body: { action: 'approve' } })).status, 409);
    assert.equal((await call('GET', '/api/applications/990/loan-disbursement', { headers: asUser(1) })).status, 200);
    loanStore[0].BankDetails = saved;
    loanStore[0].EncryptedBankDetails = '';

    const noReason = await call('POST', '/api/officer/loan-disbursements/990/decision', { headers: asUser(5), body: { action: 'return' } });
    assert.equal(noReason.status, 400);
    const returned = await call('POST', '/api/officer/loan-disbursements/990/decision', { headers: asUser(5), body: { action: 'return', comment: 'Please check the IFSC.' } });
    assert.equal(returned.status, 200);
    assert.equal(application.Status, 'Bank Details Returned');
    const returnedView = await call('GET', '/api/applications/990/loan-disbursement', { headers: asUser(1) });
    assert.equal(returnedView.json.loan.Status, 'Bank Details Returned');
    assert.equal(returnedView.json.loan.TrusteeComment, 'Please check the IFSC.');
    assert.equal(noticeStore.filter((notice) => notice.AppID === 990 && notice.Kind === 'bank details returned').length, 1);
    const resubmitted = await call('POST', '/api/applications/990/loan-disbursement/bank-details', { headers: asUser(1), body: {
      bankName: 'HDFC Bank', accountHolderName: 'Child A', accountNumber: '987654321098', confirmAccountNumber: '987654321098', ifsc: 'HDFC0001234', repaymentStartDate: repayment,
    } });
    assert.equal(resubmitted.status, 200);
    assert.equal(application.Status, 'Bank Details Submitted');
    const sanctionAttempts = await Promise.all([
      call('POST', '/api/officer/loan-disbursements/990/decision', { headers: asUser(5), body: { action: 'approve' } }),
      call('POST', '/api/officer/loan-disbursements/990/decision', { headers: asUser(5), body: { action: 'approve' } }),
    ]);
    const sanctioned = sanctionAttempts.find((attempt) => attempt.status === 200);
    assert.equal(sanctioned.status, 200, JSON.stringify(sanctioned.json));
    assert.equal(sanctionAttempts.filter((attempt) => attempt.status === 409).length, 1);
    assert.equal(application.Status, 'Loan Sanctioned');
    assert.equal(application.History.filter((entry) => entry.Action === 'loan sanctioned').length, 1);
    assert.equal(loanStore[0].RepaymentStatus, 'Not confirmed complete');
    assert.equal(loanStore[0].RepaymentDeadline.toISOString().slice(0, 10), new Date(new Date(`${repayment}T00:00:00.000Z`).setUTCMonth(new Date(`${repayment}T00:00:00.000Z`).getUTCMonth() + 36)).toISOString().slice(0, 10));
    assert.equal((await call('POST', '/api/officer/loan-disbursements/990/decision', { headers: asUser(5), body: { action: 'approve' } })).status, 409);
    assert.equal(sentMail.filter((mail) => /sanctioned/i.test(mail.subject)).length, 1);
    assert.equal(noticeStore.filter((notice) => notice.AppID === 990 && notice.Kind === 'loan sanctioned').length, 1);

    const transferRoute = '/api/officer/loan-disbursements/990/transfers';
    const transferDate = new Date().toISOString().slice(0, 10);
    const transfer = { amount: 20000, transferDate, transactionReference: 'UTR-PARTIAL-990', method: 'NEFT', remarks: 'First instalment' };
    assert.equal((await call('POST', transferRoute, { headers: asUser(4), body: transfer })).status, 403);
    assert.equal((await call('POST', transferRoute, { headers: asUser(1), body: transfer })).status, 403);
    assert.equal((await call('POST', transferRoute, { headers: asUser(5), body: { ...transfer, amount: 46001 } })).status, 409);
    assert.equal((await call('POST', transferRoute, { headers: asUser(5), body: { ...transfer, transactionReference: '' } })).status, 400);
    const firstTransfer = await call('POST', transferRoute, { headers: asUser(5), body: transfer });
    assert.equal(firstTransfer.status, 200, JSON.stringify(firstTransfer.json));
    assert.equal(firstTransfer.json.TransferStatus, 'Partially Disbursed');
    assert.equal(firstTransfer.json.RemainingAmount, 26000);
    assert.equal((await call('POST', transferRoute, { headers: asUser(5), body: transfer })).status, 409);
    const familyTransferView = await call('GET', '/api/applications/990/loan-disbursement', { headers: asUser(1) });
    assert.equal(familyTransferView.json.loan.TransferredAmount, 20000);
    assert.ok(familyTransferView.json.loan.Transfers[0].TransactionReference.endsWith('990'));
    assert.equal((await call('GET', '/api/applications/990/loan-disbursement', { headers: asUser(2) })).status, 404);
    assert.equal(noticeStore.filter((notice) => notice.AppID === 990 && notice.Kind === 'loan transfer recorded').length, 1);
    const fullTransfer = await call('POST', transferRoute, { headers: asUser(5), body: { ...transfer, amount: 26000, transactionReference: 'UTR-FINAL-990', method: 'RTGS' } });
    assert.equal(fullTransfer.status, 200);
    assert.equal(fullTransfer.json.TransferStatus, 'Disbursed');
    assert.equal(fullTransfer.json.RemainingAmount, 0);
    assert.equal(loanStore[0].TransferStatus, 'Disbursed');
    // Nothing left to send, so the full number is not shown any more
    assert.equal((await call('GET', numberRoute, { headers: asUser(5) })).status, 409);
    assert.equal(loanStore[0].TransferredAmount, 46000);
    assert.equal(noticeStore.filter((notice) => notice.AppID === 990 && notice.Kind === 'loan transfer recorded').length, 2);
    assert.equal(noticeStore.filter((notice) => notice.AppID === 990 && notice.Kind === 'loan fully disbursed').length, 1);

    // A different approved loan exercises the terminal rejection path and ensures it cannot be resubmitted.
    const rejectedApplication = {
      AppID: 991, AppUID: 'APP-26-0991', MemberID: 1, FamilyID: 'FAM-A', StudentID: 10,
      ApplicantName: 'Child A', Category: 'Education Loan', WorkflowVersion: 2, CurrentStep: 5,
      AssignedRole: 'Account Trustee', Status: 'Loan Approved', ApprovedAmount: 3000, AmountRequested: 3000,
      Details: { answers: {}, result: { eligibleAmount: 3000, loanOnly: true, loanMax: 3000 } }, History: [],
      save: async () => rejectedApplication, toObject() { return { ...this }; },
    };
    allApps.push(rejectedApplication);
    assert.equal((await call('POST', '/api/applications/991/loan-disbursement/bank-details', { headers: asUser(1), body: {
      bankName: 'State Bank of India', accountHolderName: 'Child A', accountNumber: '123456789012', confirmAccountNumber: '123456789012', ifsc: 'SBIN0000123', repaymentStartDate: repayment,
    } })).status, 200);
    assert.equal((await call('POST', '/api/officer/loan-disbursements/991/decision', { headers: asUser(4), body: { action: 'return', comment: 'Returned by a non-Account Trustee.' } })).status, 403);
    assert.equal((await call('POST', '/api/officer/loan-disbursements/991/decision', { headers: asUser(5), body: { action: 'return' } })).status, 400); // a reason is needed
    // Rejecting bank details was removed: they are returned instead (owner asked, 23 Dec 2026)
    assert.equal((await call('POST', '/api/officer/loan-disbursements/991/decision', { headers: asUser(5), body: { action: 'reject', comment: 'No.' } })).status, 400);
    assert.equal(rejectedApplication.Status, 'Bank Details Submitted');
  } finally { trustee.Role = oldRole; }
});

// ── Registration helper (spec §4.7) ──
// Hema is a helper in her own accepted family. She enters families for others, and nothing else.
const asHelper = () => {
  MEMBERS.push({ MemberID: 8, Name: 'Hema Helper', FamilyID: 'FAM-H', Role: 'Registration helper', Email: 'hema@example.com', IsDemo: false, save: async () => {} });
  households['FAM-H'] = { FamilyID: 'FAM-H', Status: 'Accepted' };
  return MEMBERS.find((m) => m.MemberID === 8);
};

test('only a Registration helper can use the helper list, and starting a family opens it', async () => {
  for (const id of [1, 3, 6]) assert.equal((await call('GET', '/api/helper/families', { headers: asUser(id) })).status, 403);
  const hema = asHelper();
  const started = await call('POST', '/api/helper/families', { headers: asUser(8) });
  assert.equal(started.status, 200, started.json?.message);
  const id = started.json.familyId;
  assert.match(id, /^FAM-/);
  assert.equal(households[id].EnteredBy.MemberID, 8);
  assert.equal(hema.ActingFamilyID, id);
  // Her screens now show that family, with her own beside it
  const me = await call('GET', '/api/auth/me', { headers: asUser(8) });
  assert.equal(me.json.user.FamilyID, id);
  assert.equal(me.json.user.OwnFamilyID, 'FAM-H');
  assert.equal(me.json.user.ActingFor.FamilyID, id);
  // Starting again while that one is still empty opens it instead of making another
  assert.equal((await call('POST', '/api/helper/families', { headers: asUser(8) })).json.familyId, id);
  const list = await call('GET', '/api/helper/families', { headers: asUser(8) });
  assert.equal(list.json.families.length, 1);
  assert.equal(list.json.families[0].IsOpen, true);
  assert.equal(list.json.families[0].CanOpen, true);
  // Finished: back to her own family
  assert.equal((await call('POST', '/api/helper/close', { headers: asUser(8) })).status, 200);
  assert.equal((await call('GET', '/api/auth/me', { headers: asUser(8) })).json.user.FamilyID, 'FAM-H');
});

test('a helper adds people to the family they opened, never to their own, with consent given through them', async () => {
  asHelper();
  const id = (await call('POST', '/api/helper/families', { headers: asUser(8) })).json.familyId;
  const child = await addMember(8, { name: 'Ravi Kumar Patel', relation: 'Son', dob: '2016-01-01', guardianConsent: true });
  assert.equal(child.status, 200, child.json?.message);
  const saved = familyStore.find((p) => p.Name === 'Ravi Kumar Patel');
  assert.equal(saved.FamilyID, id);
  assert.equal(saved.GuardianConsent.Via, 'Registration helper');
  assert.equal(saved.GuardianConsent.ByName, 'Hema Helper');
  assert.ok(!familyStore.some((p) => p.FamilyID === 'FAM-H'));
  // Who did it is in the activity log, in her own name, against that family
  assert.ok(auditStore.some((e) => e.FamilyID === id && e.ByMemberID === 8 && e.Action === 'family member added'));
  // Sending it needs the family's agreement as well as the usual boxes
  const send = (body) => call('POST', '/api/family/register', { headers: asUser(8), body: { allListed: true, agreeNotice: true, ...body } });
  const noAgreement = await send({});
  assert.equal(noAgreement.status, 400);
  assert.match(noAgreement.json.message, /family agreed/);
  assert.doesNotMatch((await send({ familyAgreed: true })).json.message, /family agreed/); // on to the usual checks
});

test('only the Administrator downloads a full backup, locked with the password typed; it opens again only with that password', async () => {
  const { unlock } = require('../scripts/backupFile');
  const body = { password: 'a-long-backup-password' };
  for (const user of [1, 3, 4, 5]) assert.equal((await call('POST', '/api/admin/backup', { headers: asUser(user), body })).status, 403, String(user));
  assert.equal((await call('POST', '/api/admin/backup', { body })).status, 401);
  assert.equal((await call('POST', '/api/admin/backup', { headers: asUser(6), body: { password: 'short' } })).status, 400);
  // A stand-in database with two collections, and a system one that is left out
  const when = new Date('2026-12-01T10:00:00Z');
  const rows = { households: [{ _id: new mongoose.Types.ObjectId(), FamilyID: 'FAM-A', At: when }], members: [{ _id: 1, Name: 'Asha A' }, { _id: 2, Name: 'Arun A' }] };
  const fakeDb = {
    databaseName: 'TestDB',
    listCollections: () => ({ toArray: async () => [{ name: 'members' }, { name: 'households' }, { name: 'system.views' }] }),
    collection: (name) => ({ find: () => ({ toArray: async () => rows[name] || [] }) }),
  };
  const was = Object.getOwnPropertyDescriptor(mongoose.connection, 'db');
  Object.defineProperty(mongoose.connection, 'db', { value: fakeDb, configurable: true, writable: true });
  try {
    const res = await fetch(base + '/api/admin/backup', { method: 'POST', headers: asUser(6), body: JSON.stringify(body) });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /attachment; filename="bharapar-setu-backup-\d{4}-\d{2}-\d{2}\.setubak"/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.includes('Asha A'), false); // locked, not readable
    assert.throws(() => unlock(bytes, 'the-wrong-password'), /password is wrong/);
    const back = unlock(bytes, body.password);
    assert.deepEqual(Object.keys(back.collections), ['households', 'members']);
    assert.equal(back.collections.members[1].Name, 'Arun A');
    assert.equal(back.collections.households[0].At.getTime(), when.getTime()); // dates come back as dates
    assert.ok(back.collections.households[0]._id instanceof mongoose.mongo.ObjectId);
    assert.equal(Number(back.meta.records), 3); // numbers keep their exact database type
    const entry = auditStore.find((e) => e.Action === 'database backup downloaded');
    assert.deepEqual([entry.ByMemberID, entry.Detail.records], [6, 3]);
    assert.equal(JSON.stringify(entry).includes(body.password), false); // the password is never kept
  } finally {
    if (was) Object.defineProperty(mongoose.connection, 'db', was); else delete mongoose.connection.db;
  }
});

test('a Registration helper sends a family without the email codes; the emails stay not verified; a family sending itself still needs them', async () => {
  asHelper();
  const id = (await call('POST', '/api/helper/families', { headers: asUser(8) })).json.familyId;
  const head = await addMember(8, { name: 'Hari Kanji Mange', relation: 'Self', dob: '1980-01-01', mobile: '9876500079', email: 'hari.unverified@example.com', maritalStatus: 'Married', educationLevel: '10th Std', occupation: 'Farming' });
  assert.equal(head.status, 200, head.json?.message);
  assert.equal((await call('PUT', '/api/family/address', { headers: asUser(8), body: { ...HOME, memberCount: 1 } })).status, 200);
  households[id].MemberCount = 1;
  const sent = await call('POST', '/api/family/register', { headers: asUser(8), body: { allListed: true, agreeNotice: true, familyAgreed: true } });
  assert.equal(sent.status, 200, sent.json?.message);
  assert.equal(households[id].Status, 'Pending');
  const hari = familyStore.find((p) => p.FamilyID === id && p.Name === 'Hari Kanji Mange');
  assert.ok(!hari.EmailVerifiedAt); // still not verified: confirmed when he first signs in
  // A family sending itself still needs every code
  registering();
  familyStore.push({ FamilyMemberID: 12, FamilyID: 'FAM-A', Name: 'Asha A', Relation: 'Self', DOB: '1980-01-01', Mobile: '9876500080', Email: 'asha.unverified@example.com', EducationLevel: '10th Std', Occupation: 'Farming' });
  assert.equal((await call('PUT', '/api/family/address', { headers: asUser(1), body: HOME })).status, 200);
  households['FAM-A'].MemberCount = familyStore.filter((p) => p.FamilyID === 'FAM-A').length;
  const own = await call('POST', '/api/family/register', { headers: asUser(1), body: { allListed: true, agreeNotice: true } });
  assert.equal(own.status, 400);
  assert.match(own.json.message, /verify the email for/, own.json.message);
});

test('the Administrator downloads the families Registration helpers entered, one row each, with nothing private; nobody else can', async () => {
  asHelper();
  const id = (await call('POST', '/api/helper/families', { headers: asUser(8) })).json.familyId;
  assert.equal((await addMember(8, { name: 'Hari Kanji Mange', relation: 'Self', dob: '1980-01-01', mobile: '9876500078', email: 'hari@example.com', maritalStatus: 'Married', educationLevel: '10th Std', occupation: 'Farming' })).status, 200);
  for (const user of [1, 3, 4, 5, 8]) assert.equal((await call('GET', '/api/admin/helper-families/export', { headers: asUser(user) })).status, 403, String(user));
  assert.equal((await call('GET', '/api/admin/helper-families/export')).status, 401);
  const res = await fetch(base + '/api/admin/helper-families/export', { headers: asUser(6) });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  const text = Buffer.from(await res.arrayBuffer()).subarray(3).toString('utf8');
  assert.match(text, /^"Family ID","Reference","Head of the family","People","Status","Entered by \(Registration helper\)"/);
  const lines = text.trim().split(/\r?\n/);
  assert.equal(lines.length, 2); // only the family the helper entered, not every family
  assert.ok(lines[1].includes(id) && lines[1].includes('Hari Kanji Mange') && lines[1].includes('Hema Helper') && lines[1].includes('Being entered'));
  assert.equal(/9876500078|hari@example\.com/.test(text), false); // no numbers or emails
  const entry = auditStore.find((e) => e.Action === 'helper families downloaded');
  assert.deepEqual([entry.ByMemberID, entry.Detail.rows], [6, 1]);
  // The status filter
  const sent = Buffer.from(await (await fetch(base + '/api/admin/helper-families/export?status=Accepted', { headers: asUser(6) })).arrayBuffer()).subarray(3).toString('utf8');
  assert.equal(sent.trim().split(/\r?\n/).length, 1);
});

test('helper-entered families nobody signed in to two weeks on are marked to phone, in the helper\'s list and the Administrator\'s download', async () => {
  asHelper();
  const ago = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const entered = (id, days, extra = {}) => { households[id] = { FamilyID: id, Status: 'Pending', EnteredBy: { MemberID: 8, Name: 'Hema Helper', At: ago(days) }, ...extra }; };
  entered('FAM-OLD1', 20); // nobody signed in, 20 days: to phone
  entered('FAM-NEW1', 5); // only 5 days
  entered('FAM-JOIN', 30); // someone signed in
  entered('FAM-SHUT', 30, { ClosedAt: ago(1) }); // closed
  MEMBERS.push({ MemberID: 81, Name: 'Joined Person', FamilyID: 'FAM-JOIN', Role: 'Member', save: async () => {} });
  const list = await call('GET', '/api/helper/families', { headers: asUser(8) });
  assert.equal(list.status, 200, list.json?.message);
  assert.equal(list.json.notSignedInDays, 14);
  const mark = Object.fromEntries(list.json.families.map((x) => [x.FamilyID, x.NotSignedIn]));
  assert.deepEqual([mark['FAM-OLD1'], mark['FAM-NEW1'], mark['FAM-JOIN'], mark['FAM-SHUT']], [true, false, false, false]);
  assert.equal(list.json.families.find((x) => x.FamilyID === 'FAM-OLD1').DaysSinceEntered, 20);
  // The Administrator's download, only the ones to phone
  const text = Buffer.from(await (await fetch(base + '/api/admin/helper-families/export?status=not-signed-in', { headers: asUser(6) })).arrayBuffer()).subarray(3).toString('utf8');
  const lines = text.trim().split(/\r?\n/);
  assert.match(lines[0], /"Days since entered".*"To phone: not signed in"/);
  assert.deepEqual(lines.slice(1).map((l) => l.split(',')[0].replace(/"/g, '')), ['FAM-OLD1']);
  assert.ok(lines[1].includes('Yes, 14+ days'));
  assert.equal(auditStore.filter((e) => e.Action === 'helper families downloaded').pop().Detail.status, 'not-signed-in');
});

test('a family a helper sends is the family\'s own: named after its head, with the helper kept as who entered it', async () => {
  asHelper();
  const id = (await call('POST', '/api/helper/families', { headers: asUser(8) })).json.familyId;
  const head = await addMember(8, { name: 'Hari Kanji Mange', relation: 'Self', dob: '1980-01-01', mobile: '9876500077', maritalStatus: 'Married', educationLevel: '10th Std', occupation: 'Farming' });
  assert.equal(head.status, 200, head.json?.message);
  const home = await call('PUT', '/api/family/address', { headers: asUser(8), body: { ...HOME, memberCount: 1 } });
  assert.equal(home.status, 200, home.json?.message);
  households[id].MemberCount = 1;
  verifyEveryEmail();
  const r = await call('POST', '/api/family/register', { headers: asUser(8), body: { allListed: true, agreeNotice: true, familyAgreed: true } });
  assert.equal(r.status, 200, r.json?.message);
  assert.equal(households[id].RegisteredByName, 'Hari Kanji Mange');
  assert.notEqual(households[id].RegisteredBy, 8);
  assert.equal(households[id].EnteredBy.Name, 'Hema Helper');
  assert.equal(households[id].Consent.Via, 'Registration helper');
});

test('a change from a helper\'s screen showing another family is refused: it never lands in the wrong family', async () => {
  asHelper();
  const first = (await call('POST', '/api/helper/families', { headers: asUser(8) })).json.familyId;
  assert.equal((await addMember(8, { name: 'First Family Child', relation: 'Son', dob: '2016-01-01', guardianConsent: true })).status, 200);
  const second = (await call('POST', '/api/helper/families', { headers: asUser(8) })).json.familyId;
  assert.notEqual(first, second);
  // Another tab still shows the first family: its save is refused, and nothing is added anywhere
  const before = familyStore.length;
  const stale = await addMember(8, { name: 'Wrong Place', relation: 'Son', dob: '2016-01-01', guardianConsent: true }, { 'X-Family-Shown': first });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'FAMILY_CHANGED');
  assert.equal(familyStore.length, before);
  // The tab showing the family that is open saves as usual
  assert.equal((await addMember(8, { name: 'Right Place', relation: 'Son', dob: '2016-01-01', guardianConsent: true }, { 'X-Family-Shown': second })).status, 200);
  assert.equal(familyStore.find((p) => p.Name === 'Right Place').FamilyID, second);
  // A helper's change that does not say which family it is for is refused
  const bare = { ...asUser(8) }; delete bare['X-Family-Shown'];
  assert.equal((await call('POST', '/api/family/add', { headers: bare, body: { name: 'No Header', relation: 'Son' } })).status, 409);
  // Closed, back to her own family: a screen still showing the family is refused too
  await call('POST', '/api/helper/close', { headers: asUser(8) });
  assert.equal((await addMember(8, { name: 'Own By Mistake', relation: 'Son', dob: '2016-01-01', guardianConsent: true }, { 'X-Family-Shown': second })).status, 409);
  assert.ok(!familyStore.some((p) => p.Name === 'Own By Mistake'));
});

test('while entering a family, the helper reaches nothing else: no applications, data download, requests, joining or office pages', async () => {
  asHelper();
  await call('POST', '/api/helper/families', { headers: asUser(8) });
  for (const [method, path] of [
    ['GET', '/api/family/my-data'], ['GET', '/api/family/requests'], ['POST', '/api/family/requests'], ['POST', '/api/family/join'],
    ['GET', '/api/applications'], ['POST', '/api/applications/submit'], ['GET', '/api/officer/queue'], ['GET', '/api/admin/settings'],
  ]) {
    const r = await call(method, path, { headers: asUser(8), body: method === 'POST' ? {} : undefined });
    assert.equal(r.status, 403, `${method} ${path}`);
  }
  // Another family's people cannot be read by naming it
  assert.equal((await call('GET', '/api/family/FAM-A', { headers: asUser(8) })).status, 403);
});

test('a helper opens only families they entered, and only until the family joins or is accepted', async () => {
  const hema = asHelper();
  // Not hers: an ordinary family, and one another helper started
  households['FAM-X'] = { FamilyID: 'FAM-X', Status: 'Draft', EnteredBy: { MemberID: 99, Name: 'Other Helper', At: new Date() } };
  for (const id of ['FAM-A', 'FAM-X', 'not-a-family']) {
    const r = await call('POST', `/api/helper/families/${id}/open`, { headers: asUser(8) });
    assert.ok([400, 403].includes(r.status), id);
  }
  // Her family, once someone in it has signed in and joined, is theirs: it closes for her on the next request
  const id = (await call('POST', '/api/helper/families', { headers: asUser(8) })).json.familyId;
  MEMBERS.push({ MemberID: 9, Name: 'Ravi Patel', FamilyID: id, Role: 'Member', Email: 'ravi@example.com', IsDemo: false, save: async () => {} });
  assert.equal((await call('GET', '/api/auth/me', { headers: asUser(8) })).json.user.FamilyID, 'FAM-H');
  assert.equal(hema.ActingFamilyID, null);
  assert.equal((await call('POST', `/api/helper/families/${id}/open`, { headers: asUser(8) })).status, 403);
  assert.equal((await call('GET', '/api/helper/families', { headers: asUser(8) })).json.families[0].TakenOver, true);
  // And a family the Verifier accepted
  MEMBERS.length = 8;
  households[id].Status = 'Accepted';
  assert.equal((await call('POST', `/api/helper/families/${id}/open`, { headers: asUser(8) })).status, 403);
});

test('only an Administrator gives the Registration helper role, to someone whose family is accepted; taking it away closes any open family', async () => {
  assert.equal((await call('PUT', '/api/admin/members/1/role', { headers: asUser(3), body: { role: 'Registration helper' } })).status, 403);
  const asha = MEMBERS.find((m) => m.MemberID === 1);
  const given = await call('PUT', '/api/admin/members/1/role', { headers: asUser(6), body: { role: 'Registration helper' } });
  assert.equal(given.status, 200, given.json?.message);
  assert.equal(asha.Role, 'Registration helper');
  asha.ActingFamilyID = 'FAM-SOMETHING';
  assert.equal((await call('PUT', '/api/admin/members/1/role', { headers: asUser(6), body: { role: 'Member' } })).status, 200);
  assert.equal(asha.Role, 'Member');
  assert.equal(asha.ActingFamilyID, null);
  // Not before their family is accepted
  households['FAM-B'].Status = 'Pending';
  assert.equal((await call('PUT', '/api/admin/members/2/role', { headers: asUser(6), body: { role: 'Registration helper' } })).status, 400);
});

// ── The history says which details an edit changed, by name only (owner, 25 Dec 2026) ──
test('an edit records which details changed, never the values, and a save that changed nothing records nothing', async () => {
  registering(); // saved at once while the family is being filled in
  const first = await editChild(1);
  assert.equal(first.status, 200, first.json?.message);
  auditStore.length = 0;
  // The same save again changes nothing, so nothing is recorded
  assert.equal((await editChild(1)).status, 200);
  assert.equal(auditStore.filter((e) => e.Action === 'family member edited').length, 0);
  // A new school and date of birth: both named, the values nowhere in the log
  const r = await editChild(1, { schoolCollege: 'Navjivan School', dob: '2010-02-03' });
  assert.equal(r.status, 200, r.json?.message);
  const row = auditStore.find((e) => e.Action === 'family member edited');
  assert.deepEqual(row.Detail.fields.sort(), ['Date of birth', 'School or college']);
  assert.equal(row.Target, 'Child A');
  assert.equal(/Navjivan|2010/.test(JSON.stringify(row)), false);
  // The family's Recent changes say from what to what (owner, 25 Dec 2026); the values are kept with the family
  const mine = (await call('GET', '/api/family/changes', { headers: asUser(1) })).json.changes.find((c) => c.Action === 'family member edited');
  assert.match(mine.Detail, /Date of birth: 1 Jan 2010 → 3 Feb 2010/);
  assert.match(mine.Detail, /School or college: Shree Vidyalaya → Navjivan School/);
  assert.equal(households['FAM-A'].EditHistory.at(-1).Person, 'Child A');
  // So does the Verifier's view of the family
  households['FAM-A'] = { ...households['FAM-A'], Status: 'Pending', RegisteredAt: new Date(), RegisteredByName: 'Asha A' };
  const view = (await call('GET', '/api/officer/families/FAM-A', { headers: asUser(3) })).json;
  const seen = view.history.find((h) => h.Action === 'family member edited');
  assert.deepEqual([...seen.Changed].sort(), ['Date of birth', 'School or college']);
  assert.match(seen.Values, /School or college: Shree Vidyalaya → Navjivan School/);
  // Unmarried to married is noted too
  const adult = { ...BASICS, name: 'Kiran Bharat Mange', relation: 'Brother', dob: '1990-01-01', mobile: '9876500012' };
  households['FAM-A'].Status = 'Draft';
  assert.equal((await addMember(1, adult)).status, 200);
  const kiran = familyStore.find((m) => m.Name === 'Kiran Bharat Mange');
  assert.equal((await call('PUT', `/api/family/${kiran.FamilyMemberID}`, { headers: asUser(1), body: { ...adult, maritalStatus: 'Married' } })).status, 200);
  const married = (await call('GET', '/api/family/changes', { headers: asUser(1) })).json.changes.find((c) => c.Action === 'family member edited' && c.Person === 'Kiran Bharat Mange');
  assert.equal(married.Detail, 'Marital status: Unmarried → Married');
});

// ── A move between families, decided by a Verifier (spec §4.8; owner, 25 Dec 2026) ──
test('a Verifier accepts a move: the person leaves her old family, which closes when empty, and joins the new one; or declines it with a reason', async () => {
  registering();
  const account = hetalAccount();
  // Hetal alone in her own family, already sent to the office
  households['FAM-H'] = { FamilyID: 'FAM-H', Status: 'Pending', FamilyRef: '' };
  familyStore.push({ FamilyMemberID: 601, FamilyID: 'FAM-H', Name: 'Hetal Bharat Mange', Relation: 'Self', DOB: '1995-04-04', AccountID: 8, Mobile: '9876500077', Email: 'hetal@example.com', EmailVerifiedAt: new Date('2026-12-01') });
  ownerStore.push({ EmailKey: 'hetal@example.com', FamilyID: 'FAM-H', At: new Date('2026-12-01') });
  await addHetal();
  const entry = familyStore.find((m) => m.FamilyID === 'FAM-A' && m.Name === 'Hetal Bharat Mange');
  await sendCode(1, entry.FamilyMemberID);
  await typeCode(1, entry.FamilyMemberID, codeIn(sentMail.at(-1)));
  const move = moveStore[0];
  assert.equal(move.Status, 'Waiting');
  // Only staff who look after families see it; only a Verifier decides; never on their own family
  assert.equal((await call('GET', '/api/officer/moves', { headers: asUser(1) })).status, 403);
  assert.equal((await call('GET', '/api/officer/moves', { headers: asUser(4) })).status, 403);
  const seen = await call('GET', '/api/officer/moves', { headers: asUser(3) });
  assert.equal(seen.json.moves.length, 1);
  assert.deepEqual([seen.json.moves[0].From.FamilyID, seen.json.moves[0].To.FamilyID], ['FAM-H', 'FAM-A']);
  assert.equal((await call('POST', `/api/officer/moves/${move.MoveID}`, { headers: asUser(4), body: { decision: 'accept' } })).status, 403); // only a Verifier or an Administrator
  // Accepted: out of FAM-H, which is closed and kept; the email is FAM-A's and verified there; she may join
  const r = await call('POST', `/api/officer/moves/${move.MoveID}`, { headers: asUser(3), body: { decision: 'accept' } });
  assert.equal(r.status, 200, r.json?.message);
  assert.equal(familyStore.some((m) => m.FamilyID === 'FAM-H'), false);
  assert.ok(households['FAM-H'].ClosedAt);
  assert.equal(households['FAM-H'].Status, 'Pending'); // kept for its records
  assert.deepEqual(ownerStore.filter((o) => o.EmailKey === 'hetal@example.com').map((o) => o.FamilyID), ['FAM-A']);
  assert.ok(entry.EmailVerifiedAt);
  assert.equal(entry.MoveWaiting, false);
  assert.notEqual(account.FamilyID, 'FAM-H'); // her sign-in left the closed family
  assert.equal((await joinOffer(8)).json.offer, 'join');
  assert.equal((await joinNow(8)).status, 200);
  assert.equal(account.FamilyID, 'FAM-A');
  // The family she left is told she left, never where
  const left = auditStore.find((e) => e.Action === 'family member moved away' && e.FamilyID === 'FAM-H');
  assert.ok(left);
  assert.equal(/FAM-A|Asha/.test(JSON.stringify(left)), false);
  // A decided move is not decided again
  assert.equal((await call('POST', `/api/officer/moves/${move.MoveID}`, { headers: asUser(3), body: { decision: 'decline', reason: 'x' } })).status, 409);

  // Declined: a reason is needed; the person stays not verified in the family that asked
  moveStore.push({ MoveID: 2, Status: 'Waiting', EmailKey: 'ravi@example.com', ToFamilyID: 'FAM-B', ToPersonID: 20, ToPersonName: 'Child B', FromFamilyID: 'FAM-A', FromPersonID: 10, FromPersonName: 'Child A', At: new Date() });
  familyStore.find((m) => m.FamilyMemberID === 20).MoveWaiting = true;
  assert.equal((await call('POST', '/api/officer/moves/2', { headers: asUser(3), body: { decision: 'decline' } })).status, 400);
  const no = await call('POST', '/api/officer/moves/2', { headers: asUser(3), body: { decision: 'decline', reason: 'Please call us first.' } });
  assert.equal(no.status, 200);
  assert.equal(moveStore[1].Status, 'Declined');
  assert.equal(familyStore.find((m) => m.FamilyMemberID === 20).MoveWaiting, false);
  assert.ok(familyStore.some((m) => m.FamilyMemberID === 10)); // nothing left FAM-A
});

test('a move waits while the person has an application in progress, or is the one others in the family are recorded from', async () => {
  registering();
  hetalAccount();
  hetalsOwnFamily({ Status: 'Accepted' }); // Hetal (Self) and her daughter Pooja
  ownerStore.push({ EmailKey: 'hetal@example.com', FamilyID: 'FAM-H', At: new Date('2026-12-01') });
  await addHetal();
  const entry = familyStore.find((m) => m.FamilyID === 'FAM-A' && m.Name === 'Hetal Bharat Mange');
  await sendCode(1, entry.FamilyMemberID);
  await typeCode(1, entry.FamilyMemberID, codeIn(sentMail.at(-1)));
  const r = await call('POST', `/api/officer/moves/${moveStore[0].MoveID}`, { headers: asUser(3), body: { decision: 'accept' } });
  assert.equal(r.status, 409);
  assert.match(r.json.message, /cannot leave their family yet/);
  assert.equal(familyStore.filter((m) => m.FamilyID === 'FAM-H').length, 2); // nothing changed
  assert.equal(moveStore[0].Status, 'Waiting');
});

test('a family everyone moved out of leaves the Waiting list and count, and shows on its own Closed tab', async () => {
  households['FAM-W'] = { FamilyID: 'FAM-W', Status: 'Pending', RegisteredAt: new Date('2026-12-20'), RegisteredByName: 'Wena W', ClosedAt: new Date('2026-12-25'), ClosedReason: 'Everyone moved to another family' };
  households['FAM-P'] = { FamilyID: 'FAM-P', Status: 'Pending', RegisteredAt: new Date('2026-12-21'), RegisteredByName: 'Prem P' };
  const list = (status) => call('GET', `/api/officer/families${status ? `?status=${encodeURIComponent(status)}` : ''}`, { headers: asUser(3) });
  const waiting = (await list('')).json;
  assert.deepEqual(waiting.families.map((f) => f.FamilyID), ['FAM-P']);
  assert.equal(waiting.counts.Pending, 1);
  assert.equal(waiting.counts.Closed, 1);
  const closed = (await list('Closed')).json;
  assert.deepEqual(closed.families.map((f) => f.FamilyID), ['FAM-W']);
  // The Verifier's own count of families waiting leaves it out too
  const summary = (await call('GET', '/api/officer/summary', { headers: asUser(3) })).json;
  assert.equal(summary.householdsWaiting, 1);
});

// ── An Account Trustee never handles their own household's loan (R25) ──
test('an Account Trustee neither sees, verifies nor pays a loan from their own household', async () => {
  const trustee = MEMBERS.find((m) => m.MemberID === 5); // in FAM-T
  const oldRole = trustee.Role;
  const own = (AppID, Status) => ({ AppID, AppUID: `APP-T-${AppID}`, FamilyID: 'FAM-T', MemberID: 5, StudentID: 50, ApplicantName: 'Tanu T', Category: 'Education Loan', WorkflowVersion: 2, Status, ApprovedAmount: 30000, AmountRequested: 30000, SubmittedDate: new Date(), History: [], save: async () => {} });
  allApps.push(own(970, 'Bank Details Submitted'), own(971, 'Loan Sanctioned'));
  loanStore.push(
    { AppID: 970, FamilyID: 'FAM-T', ApprovedAmount: 30000, PDCRequired: 10, BankDetails: { BankName: 'State Bank of India', AccountHolderName: 'Tanu T', AccountNumber: '123456789012', IFSC: 'SBIN0000123' }, History: [] },
    { AppID: 971, FamilyID: 'FAM-T', ApprovedAmount: 30000, PDCRequired: 10, TrusteeDecision: 'approved', TransferStatus: 'Sanctioned - awaiting fund transfer', TransferredAmount: 0, History: [] },
  );
  try {
    trustee.Role = 'Account Trustee';
    // Not on their list
    const list = await call('GET', '/api/officer/loan-disbursements', { headers: asUser(5) });
    assert.equal(list.status, 200);
    assert.equal(list.json.applications.some((x) => x.application.FamilyID === 'FAM-T' || [970, 971].includes(x.application.AppID)), false);
    // Cannot verify or return its bank details, nor record money sent to it: as if it were not there
    for (const action of ['approve', 'return']) {
      const r = await call('POST', '/api/officer/loan-disbursements/970/decision', { headers: asUser(5), body: { action, comment: 'x' } });
      assert.equal(r.status, 404, action);
    }
    const paid = await call('POST', '/api/officer/loan-disbursements/971/transfers', { headers: asUser(5), body: { amount: 100, transferDate: '2026-12-01', transactionReference: 'UTR-971-AA', method: 'NEFT' } });
    assert.equal(paid.status, 404);
    assert.equal(transferStore.some((t) => t.AppID === 971), false);
    assert.equal(allApps.find((a) => a.AppID === 970).Status, 'Bank Details Submitted');
  } finally { trustee.Role = oldRole; }
});

test('the family that asked for a move sees the office\'s answer, with its reason, in Recent changes; the family left is not told where', async () => {
  registering();
  moveStore.push({ MoveID: 5, Status: 'Waiting', EmailKey: 'ravi@example.com', ToFamilyID: 'FAM-B', ToPersonID: 20, ToPersonName: 'Child B', FromFamilyID: 'FAM-A', FromPersonID: 10, FromPersonName: 'Child A', At: new Date() });
  await call('POST', '/api/officer/moves/5', { headers: asUser(3), body: { decision: 'decline', reason: 'Please visit the office first.' } });
  const theirs = (await call('GET', '/api/family/changes', { headers: asUser(2) })).json.changes.find((c) => c.Action === 'move not accepted');
  assert.equal(theirs.Person, 'Child B');
  assert.equal(theirs.Detail, 'Reason: Please visit the office first.');
  assert.match(theirs.By, /\(Mandal office\)$/);
  // Nothing about it reaches the other family
  const other = (await call('GET', '/api/family/changes', { headers: asUser(1) })).json.changes;
  assert.equal(other.some((c) => /move/.test(c.Action)), false);
});

test('a helper who adds herself to a family she is entering is never tied to it: her email waits for a code and her sign-in is not linked', async () => {
  const hema = asHelper();
  await call('POST', '/api/helper/families', { headers: asUser(8) });
  const r = await addMember(8, { name: 'Hema Self Helper', relation: 'Self', dob: '1980-01-01', gender: 'Female', mobile: '9876500088', email: 'hema@example.com' });
  assert.equal(r.status, 200, r.json?.message);
  const entry = familyStore.find((m) => m.Name === 'Hema Self Helper');
  assert.ok(!entry.EmailVerifiedAt); // not verified at once, though it is her own sign-in email
  assert.ok(!entry.AccountID); // and her sign-in is not linked to it
  assert.equal(hema.Name, 'Hema Helper');
  assert.equal((await call('GET', '/api/auth/me', { headers: asUser(8) })).json.user.Name, 'Hema Helper');
});

test('a loan transfer receipt opens for the family and the Account Trustee only, and each look by the office is recorded', async () => {
  const trustee = MEMBERS.find((m) => m.MemberID === 5);
  const oldRole = trustee.Role;
  const storage = require('../storage');
  mock.method(storage, 'open', () => require('stream').Readable.from([Buffer.from('%PDF-1.4 receipt')]));
  const mongooseId = new mongoose.Types.ObjectId();
  allApps.push({ AppID: 980, AppUID: 'APP-980', FamilyID: 'FAM-A', MemberID: 1, StudentID: 10, Category: 'Education Loan', WorkflowVersion: 2, Status: 'Loan Sanctioned', History: [] });
  mock.method(LoanFundTransfer, 'findOne', async (q) => (String(q._id) === String(mongooseId) && q.AppID === 980 && q.FamilyID === 'FAM-A'
    ? { _id: mongooseId, AppID: 980, FamilyID: 'FAM-A', ReceiptStorageKey: 'k', ReceiptMimeType: 'application/pdf', ReceiptFileName: 'r.pdf' } : null));
  const path = `/api/applications/980/loan-disbursement/transfers/${mongooseId}/receipt`;
  try {
    // Another family, a Verifier, the Committee: not found
    for (const id of [2, 3, 4]) assert.equal((await call('GET', path, { headers: asUser(id) })).status, 404, `member ${id}`);
    // The family: opens, nothing recorded
    const fam = await fetch(base + path, { headers: asUser(1) });
    assert.equal(fam.status, 200);
    assert.equal(fam.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(auditStore.filter((e) => e.Action === 'loan receipt opened').length, 0);
    // The Account Trustee: opens, and the look is recorded (who and which loan, never the file)
    trustee.Role = 'Account Trustee';
    assert.equal((await fetch(base + path, { headers: asUser(5) })).status, 200);
    const seen = auditStore.filter((e) => e.Action === 'loan receipt opened');
    assert.deepEqual(seen.map((e) => [e.ByMemberID, e.FamilyID, e.Target]), [[5, 'FAM-A', 'APP-980']]);
  } finally { trustee.Role = oldRole; }
});
