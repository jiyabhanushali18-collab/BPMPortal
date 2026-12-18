// Rebuild the local development demo as one predictable, scenario-based set.
// `--remove` deletes only demo records. By default it runs only against a MongoDB on this computer. A hosted database
// that is NOT live can be filled on purpose: `--hosted-test --confirm=<the database name>` (see README). Never a live one.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const {
  Member, FamilyMember, Household, Application, ApplicationDocument, WorkflowStep, Payment,
  Setting, PrivacyRequest, Notice, ApplicationDraft, MemberDraft, EmailCode, EmailOwner,
  NumberRefusal, TeamMessage, StaffNote, NoteRead, getNextSequence, NOTICE_VERSION,
} = require('../models');
const storage = require('../storage');
const numbers = require('../numbers');
const { emailKey } = require('../people');
const { checkPolicy, cleanInput, isInPerson } = require('../routes/eligibility');

const REMOVE_ONLY = process.argv.includes('--remove');
// A hosted database is allowed only on purpose, and only one that is NOT live: `--hosted-test --confirm=<its name>`
const HOSTED = process.argv.includes('--hosted-test');
// Extra made-up families that only fill the lists (DEMO-B…), 3 applications each: --many=N (default 30, 0 for none)
const manyArg = process.argv.find((a) => a.startsWith('--many'));
const MANY = manyArg ? (Number(manyArg.split('=')[1]) || (manyArg === '--many' ? 30 : 0)) : 30;
const CONFIRM = (process.argv.find((a) => a.startsWith('--confirm=')) || '').slice('--confirm='.length);
const URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/KutumbSevaDB';
const DEMO_FAMILY = /^DEMO-/;
const DEMO_APPROVAL_LIMIT = 50000;
const THRESHOLD_BACKUP = 'seedDemoApprovalThresholdBackup';
const DAYS = 86400000;
const daysAgo = (n) => new Date(Date.now() - n * DAYS);
const home = { House: '12, Shivam Society', Street: 'Station Road', Area: 'Bharapar', Landmark: 'Near the library', City: 'Bharapar', State: 'Gujarat', Pincode: '370165' };
let phone = 9876500000;
const familyAccounts = new Map();

const isLocal = () => /^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(URI);
// The database name written at the end of the address, before any "?"
const nameInAddress = () => { try { return decodeURIComponent(new URL(URI).pathname.replace(/^\//, '')); } catch { return ''; } };

function refuseIfUnsafe() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data when NODE_ENV=production.');
  if (isLocal()) return;
  if (!HOSTED) {
    throw new Error('MONGODB_URI is not on this computer, so nothing was changed.\n'
      + 'If this hosted database is NOT live and holds test data only, add: --hosted-test --confirm=<the database name>');
  }
  const name = nameInAddress();
  if (!name) throw new Error('The MongoDB address must end with the database name (…mongodb.net/NAME?…), so it can be confirmed.');
  if (CONFIRM !== name) {
    throw new Error(`Hosted database "${name}". Nothing was changed. To go on, add --confirm=${name}\nDo this only if this database is NOT live.`);
  }
}

// Once connected to a hosted database: say what it holds. Real-looking data is left alone; only demo data is touched.
async function describeHosted() {
  if (isLocal()) return;
  if (mongoose.connection.name !== CONFIRM) throw new Error(`Connected to "${mongoose.connection.name}", not "${CONFIRM}". Nothing was changed.`);
  const [families, accounts] = await Promise.all([
    Household.countDocuments({ FamilyID: { $not: DEMO_FAMILY } }),
    Member.countDocuments({ IsDemo: { $ne: true } }),
  ]);
  console.log(`\nHosted database "${mongoose.connection.name}" on ${mongoose.connection.host}`);
  console.log(`  It already holds ${families} families and ${accounts} accounts that are not demo data. They are left alone.`);
  console.log(`  Demo accounts and families (DEMO-…) are rebuilt. The approval limit is set to ₹${DEMO_APPROVAL_LIMIT.toLocaleString('en-IN')} (your old value is saved and restored by --remove).\n`);
}

function samplePdf(title) {
  const safe = title.replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '');
  const stream = `BT /F1 16 Tf 50 780 Td (${safe}) Tj ET\nBT /F1 11 Tf 50 750 Td (Made-up sample document for local testing.) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n'; const offsets = [];
  objects.forEach((body, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}

async function removeDemo() {
  const apps = await Application.find({ FamilyID: DEMO_FAMILY }).select('AppID');
  const appIds = apps.map((a) => a.AppID);
  const docs = await ApplicationDocument.find({ AppID: { $in: appIds } }).select('StorageKey');
  for (const doc of docs) await storage.remove(doc.StorageKey);
  const demoMembers = (await Member.find({ IsDemo: true }).select('MemberID')).map((m) => m.MemberID);
  await TeamMessage.deleteMany({ ByMemberID: { $in: demoMembers } });
  await Promise.all([
    ApplicationDocument.deleteMany({ AppID: { $in: appIds } }), WorkflowStep.deleteMany({ AppID: { $in: appIds } }),
    Payment.deleteMany({ FamilyID: DEMO_FAMILY }), Application.deleteMany({ FamilyID: DEMO_FAMILY }),
    FamilyMember.deleteMany({ FamilyID: DEMO_FAMILY }), Household.deleteMany({ FamilyID: DEMO_FAMILY }),
    PrivacyRequest.deleteMany({ FamilyID: DEMO_FAMILY }), ApplicationDraft.deleteMany({ FamilyID: DEMO_FAMILY }),
    MemberDraft.deleteMany({ FamilyID: DEMO_FAMILY }), EmailCode.deleteMany({ FamilyID: DEMO_FAMILY }),
    EmailOwner.deleteMany({ FamilyID: DEMO_FAMILY }), NumberRefusal.deleteMany({ FamilyID: DEMO_FAMILY }),
    TeamMessage.deleteMany({ FamilyID: DEMO_FAMILY }), StaffNote.deleteMany({ FamilyID: DEMO_FAMILY }),
  ]);
  const demos = await Member.find({ IsDemo: true }).select('MemberID');
  const memberIds = demos.map((m) => m.MemberID);
  await NoteRead.deleteMany({ $or: [{ AppID: { $in: appIds } }, { MemberID: { $in: memberIds } }] });
  await Notice.deleteMany({ $or: [{ FamilyID: DEMO_FAMILY }, { MemberID: { $in: memberIds } }] });
  await Member.deleteMany({ IsDemo: true });
  const backup = await Setting.findOne({ Key: THRESHOLD_BACKUP });
  if (backup) {
    if (backup.Value?.exists) await Setting.updateOne({ Key: 'approvalThreshold' }, { $set: { Value: backup.Value.value } });
    else await Setting.deleteOne({ Key: 'approvalThreshold' });
    await Setting.deleteOne({ Key: THRESHOLD_BACKUP });
  }
  return { applications: appIds.length, documents: docs.length };
}

async function makeAccount(name, role, familyId, group, note, designation = '') {
  const MemberID = await getNextSequence('memberId');
  const Email = `${name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@demo.test`;
  const member = await Member.create({ MemberID, Name: name, Email, EmailKey: emailKey(Email), FamilyID: familyId,
    Role: role, IsDemo: true, DemoNote: `${group} · ${note}`, Designation: designation });
  familyAccounts.set(familyId, member);
  return member;
}

function adultEmail(name, suffix) { return `${name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}.${suffix}@example.com`; }

async function addPerson(familyId, { name, relation, dob, gender = 'Male', occupation = 'Not working', email, verified = true,
  account = null, mobile = true, shared = false, set = {} }) {
  const adult = (Date.now() - new Date(`${dob}T00:00:00Z`).getTime()) / (365.25 * DAYS) >= 18;
  const addressFields = { SameAddress: true, Address: {}, HasTempAddress: false, TempAddress: {} };
  const Mobile = adult && mobile ? String(++phone) : '';
  const Email = adult ? (email || adultEmail(name, phone)) : '';
  const FamilyMemberID = await getNextSequence('familyMemberId');
  const linkedSelf = relation.toLowerCase() === 'self' ? null : await FamilyMember.findOne({ FamilyID: familyId, Relation: /^self$/i }).select('FamilyMemberID');
  const verifiedAt = adult && verified ? daysAgo(1) : null;
  const data = {
    FamilyMemberID, FamilyID: familyId, AccountID: relation.toLowerCase() === 'self' ? (account?.MemberID || null) : null,
    RelationTo: linkedSelf?.FamilyMemberID || null,
    Name: name, Relation: relation, DOB: dob, Gender: gender, Occupation: occupation,
    EducationLevel: adult ? '12th Std' : '10th Std', LifeStatus: occupation === 'Student' ? 'Studying' : 'Earning',
    MaritalStatus: adult ? 'Unmarried' : '', IsMarried: false, Mobile, MobileShared: shared,
    MobileOwned: false, Email, EmailKey: Email ? emailKey(Email) : '',
    EmailVerifiedAt: verifiedAt, EmailVerifiedBy: verifiedAt ? (account?.MemberID || familyAccounts.get(familyId)?.MemberID) : null,
    EmailVerifiedByName: verifiedAt ? (account?.Name || familyAccounts.get(familyId)?.Name || '') : '',
    UID: `DEMO-UID-${FamilyMemberID}`, GuardianConsent: adult ? null : { ByMemberID: account?.MemberID || 0, ByName: account?.Name || 'Demo family', At: daysAgo(30), Version: NOTICE_VERSION },
    ...addressFields, ...set,
  };
  const person = await FamilyMember.create(data);
  if (verifiedAt && Email) await EmailOwner.updateOne({ EmailKey: person.EmailKey }, { $set: { FamilyID: familyId, At: verifiedAt } }, { upsert: true });
  return person;
}

async function createFamily(account, status = 'Accepted', { count, address = home, oldCheck = false, proposal = null } = {}) {
  const people = await FamilyMember.find({ FamilyID: account.FamilyID });
  await Household.create({ FamilyID: account.FamilyID, RegisteredBy: account.MemberID, RegisteredByName: account.Name,
    RegisteredAt: daysAgo(45), Status: status, Address: address, MemberCount: count ?? people.length,
    BusinessType: 'Small business', RationCard: 'White', DetailsCheckedAt: oldCheck ? daysAgo(400) : daysAgo(45),
    DetailsCheckedBy: account.MemberID, DetailsCheckedByName: account.Name,
    ...(status === 'Accepted' ? { DecidedBy: verifierId, DecidedByName: 'Vera Verifier', DecidedAt: daysAgo(40) } : {}),
    ...(proposal ? { Proposal: proposal } : {}),
  });
}

let verifierId;
async function makeStudent(familyId, account, name, dob, { gender = 'Female', course = 'Class 10', school = 'Bharapar Test School' } = {}) {
  return addPerson(familyId, { name, relation: 'Daughter', dob, gender, occupation: 'Student', account,
    set: { Education: course, EducationLevel: course.toLowerCase().includes('mba') ? 'Masters - 1st year' : '11th Std', SchoolCollege: school,
      Board: 'Gujarat Board', Stream: 'Science', ResultStatus: 'Result known', LastResultPct: 82 } });
}

function answers(level = 'std9to12', expenses = 50000, parent = 10000, pct = 75) {
  const school = level === 'std1to8' || level === 'std9to12';
  const common = { eduLevel: level, lastResultPct: pct, totalExpenses: expenses, eligibleExpenses: school ? expenses : 0, parentContrib: parent,
    fatherMonthlyIncome: 25000, motherMonthlyIncome: 10000, resultStatus: 'known', termAhead: true, bpmYears: 3,
    ownsFourWheeler: false, ownsHouseProperty: true, bigAgriculture: true, tuitionFees: Math.min(expenses, expenses * 0.7),
    reason: 'Made-up example for testing the education support workflow.' };
  if (level === 'pg') return { ...common, streamDetail: 'MBA or PGDM', courseYears: 2, dependents: 3, siblingsInCollege: 1 };
  if (level === 'std1to8') return { ...common, currentStd: 8 };
  if (level === 'graduation') return { ...common, stream: 'commerce', streamDetail: 'Commerce', courseYears: 3 };
  return { ...common, currentStd: 11, board: 'Gujarat Board' };
}

let sharedSample = null; // the one sample file that light applications (the bulk lists) all point to
async function addApplication({ account, student, category = 'Scholarship', level = 'std9to12', expenses = 50000, parent = 10000,
  status = 'Submitted', step = 1, approved = 0, days = 4, remarks = '', history = [], needsLook = false, requested, light = false }) {
  const input = { ...cleanInput(answers(level, expenses, parent)), appType: category === 'Loan' ? 'Loan' : 'Scholarship' };
  const probe = checkPolicy({ ...input, requestedAmount: 0 });
  const needed = (probe.netExpenses || 0) + (probe.hostelAmount || 0);
  const amount = category === 'Loan' ? Math.min(requested ?? needed, needed) : needed;
  const result = checkPolicy({ ...input, requestedAmount: amount });
  const appId = await getNextSequence('appId');
  const uploaded = result.documents.filter((name) => !isInPerson(name));
  const inHand = uploaded.slice(-2);
  const forUpload = uploaded.slice(0, Math.max(0, uploaded.length - inHand.length));
  const app = await Application.create({ AppID: appId, AppUID: `APP-${String(new Date().getFullYear()).slice(-2)}-${String(appId).padStart(4, '0')}`,
    MemberID: account.MemberID, FamilyID: account.FamilyID, StudentID: student.FamilyMemberID, ApplicantName: student.Name,
    Category: category === 'Loan' ? 'Education Loan' : 'Scholarship', AcademicYear: '2026-27', CourseName: level === 'pg' ? 'MBA' : 'Class 11',
    InstitutionName: 'Bharapar Test College', MarksPercent: input.lastResultPct, AmountRequested: amount, ApprovedAmount: approved,
    PaidAmount: 0, Status: status, CurrentStep: step, Remarks: remarks, SubmittedDate: daysAgo(days),
    Consent: { ByMemberID: account.MemberID, ByName: account.Name, At: daysAgo(days), Version: NOTICE_VERSION },
    Details: { answers: input, result, handIn: inHand },
    History: [{ At: daysAgo(days), By: account.Name, ByMemberID: account.MemberID, ByRole: 'Family', Stage: 'Submitted', Action: 'submitted', To: 'Submitted' }, ...history],
  });
  const stepNames = ['Document check', 'Committee review', 'Financial approval', 'Disbursement'];
  await WorkflowStep.insertMany(stepNames.map((StepName, i) => ({ AppID: appId, StepNumber: i + 1, StepName,
    Status: i + 1 < step ? 'Approved' : i + 1 === step ? (status === 'Returned for corrections' ? 'Returned' : status === 'Rejected' ? 'Rejected' : 'In Progress') : 'Pending' })));
  for (const [index, DocType] of forUpload.entries()) {
    let key; let size;
    if (light && sharedSample) ({ key, size } = sharedSample);
    else {
      key = storage.newKey(appId, '.pdf'); const file = samplePdf(`${DocType} · ${student.Name}`);
      await storage.save(key, file); size = file.length;
      if (light) sharedSample = { key, size };
    }
    await ApplicationDocument.create({ DocID: await getNextSequence('documentId'), AppID: appId, FamilyID: account.FamilyID,
      DocType, FileName: `${DocType.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`, StorageKey: key, MimeType: 'application/pdf', Size: size,
      UploadedBy: account.MemberID, Status: needsLook && index === 0 ? 'Needs another look' : index === 0 ? 'Accepted' : 'Uploaded',
      Note: needsLook && index === 0 ? 'Please check this sample again.' : '', UploadedAt: daysAgo(days) });
  }
  return app;
}

async function setPaid(app, amount, account) {
  await Payment.create({ PaymentID: await getNextSequence('paymentId'), AppID: app.AppID, FamilyID: app.FamilyID,
    Amount: amount, PaidOn: daysAgo(3), Method: 'Bank transfer', Reference: `DEMO-${app.AppID}`, PaidTo: 'Made-up student account',
    RecordedBy: account.MemberID, RecordedByName: account.Name, RecordedAt: daysAgo(3) });
  const from = app.Status;
  app.PaidAmount = amount; if (amount >= app.ApprovedAmount) app.Status = 'Paid';
  app.History.push({ At: daysAgo(3), By: account.Name, ByMemberID: account.MemberID, ByRole: account.Role,
    Stage: 'Disbursement', Action: app.Status === 'Paid' ? 'paid' : 'part paid', From: from, To: app.Status, Amount: amount });
  await app.save();
  if (app.Status === 'Paid') await WorkflowStep.updateOne({ AppID: app.AppID, StepNumber: 4 },
    { $set: { Status: 'Approved', ActionBy: account.Name, ActionDate: daysAgo(3), Comments: 'Paid in full' } });
}

async function catchUpCounters() {
  const counters = mongoose.connection.collection('counters');
  for (const [name, model, field] of [['appId', Application, 'AppID'], ['documentId', ApplicationDocument, 'DocID'],
    ['familyMemberId', FamilyMember, 'FamilyMemberID'], ['memberId', Member, 'MemberID'], ['paymentId', Payment, 'PaymentID']]) {
    const row = await model.findOne().sort({ [field]: -1 }).select(field);
    await counters.updateOne({ _id: name }, { $max: { seq: row?.[field] || 0 } }, { upsert: true });
  }
}

async function createDemo() {
  const oldThreshold = await Setting.findOne({ Key: 'approvalThreshold' });
  await Setting.updateOne({ Key: THRESHOLD_BACKUP }, { $set: { Value: { exists: Boolean(oldThreshold), value: oldThreshold?.Value } } }, { upsert: true });
  await Setting.updateOne({ Key: 'approvalThreshold' }, { $set: { Value: DEMO_APPROVAL_LIMIT } }, { upsert: true });

  const staff = {};
  const staffSpecs = [
    ['vera', 'Vera Verifier', 'Verifier', 'Staff · Accept clean families, send back incomplete ones, and check the possible same person.'],
    ['vikram', 'Vikram Verifier', 'Verifier', 'Staff · Compare the same person in two families and try the verifier decisions.'],
    ['carl', 'Carl Committee', 'Committee', 'Staff · Review applications; your own family’s application must not appear in your queue.'],
    ['chitra', 'Chitra Committee', 'Committee', 'Staff · Review a separate committee queue and try setting a lower amount.'],
    ['tara', 'Tara Trustee', 'Trustee', 'Staff · Approve over-limit requests and record scholarship payments.'],
    ['ada', 'Ada Admin', 'Admin', 'Staff · Review settings, accounts, and the approval limit.'],
  ];
  for (const [key, name, role, note] of staffSpecs) {
    const familyId = `DEMO-STAFF-${key.toUpperCase()}`;
    staff[key] = await makeAccount(name, role, familyId, note.split(' · ')[0], note.split(' · ')[1], role === 'Admin' ? 'Portal administrator' : 'Office volunteer');
    if (key === 'vera') verifierId = staff[key].MemberID;
    const p = await addPerson(familyId, { name, relation: 'Self', dob: '1980-01-01', occupation: 'Salaried job', account: staff[key], email: staff[key].Email });
    await createFamily(staff[key], 'Accepted', { count: 1 });
    await FamilyMember.updateOne({ FamilyMemberID: p.FamilyMemberID }, { $set: { MobileOwned: true } });
  }

  // 15 scenario accounts and their family records, created in the requested visual group order.
  const acc = {};
  const createAcc = async (key, name, family, group, note) => { acc[key] = await makeAccount(name, 'Member', family, group, note); return acc[key]; };
  // The scholarship household is family 15 and is created first for its join-email and duplicate-person cases.
  const scholarships = await createAcc('scholarships', 'Sana Patel', 'DEMO-F15-SCHOLARSHIPS', 'Scholarships', 'Open six scholarships across all stages: document check, committee, over-limit financial approval, waiting for payment, paid, and part paid.');
  const head = await addPerson(scholarships.FamilyID, { name: scholarships.Name, relation: 'Self', dob: '1980-04-12', occupation: 'Business', account: scholarships, email: scholarships.Email });
  const learner = await makeStudent(scholarships.FamilyID, scholarships, 'Mira Patel', '2008-05-09');
  const joiningPerson = await addPerson(scholarships.FamilyID, { name: 'Juno Joiner', relation: 'Daughter', dob: '1999-06-11', occupation: 'Salaried job', email: 'juno.joiner@demo.test', verified: true });
  const otherScholarStudents = [];
  for (const [name, dob] of [['Ria Patel', '2007-06-12'], ['Nia Patel', '2006-07-13'], ['Sia Patel', '2005-08-14'], ['Pia Patel', '2004-09-15'], ['Tia Patel', '2003-10-16']]) {
    otherScholarStudents.push(await makeStudent(scholarships.FamilyID, scholarships, name, dob));
  }
  await FamilyMember.updateOne({ FamilyMemberID: joiningPerson.FamilyMemberID }, { $set: { MobileOwned: true } });
  await createFamily(scholarships, 'Accepted', { count: 8 });

  const corrections = await createAcc('corrections', 'Nila Gami', 'DEMO-F16-CORRECTIONS', 'Scholarships', 'Open the returned, not approved, and withdrawn applications and check the document marked Needs another look.');
  await addPerson(corrections.FamilyID, { name: corrections.Name, relation: 'Self', dob: '1982-02-12', occupation: 'Business', account: corrections, email: corrections.Email });
  const correctionStudents = [];
  for (const [name, dob] of [['Asha Gami', '2007-04-16'], ['Ena Gami', '2008-02-19'], ['Uma Gami', '2009-03-21']]) correctionStudents.push(await makeStudent(corrections.FamilyID, corrections, name, dob));
  await createFamily(corrections, 'Accepted', { count: 4 });

  const duplicate = await createAcc('duplicate', 'Ravi Shah', 'DEMO-F17-DUPLICATES', 'Scholarships', 'Compare two same-year applications for one student, then resume the half-filled scholarship draft.');
  await addPerson(duplicate.FamilyID, { name: duplicate.Name, relation: 'Self', dob: '1981-02-12', occupation: 'Business', account: duplicate, email: duplicate.Email });
  const repeatStudent = await makeStudent(duplicate.FamilyID, duplicate, 'Tara Shah', '2009-08-21'); await createFamily(duplicate, 'Accepted');

  const loans = await createAcc('loans', 'Mina Desai', 'DEMO-F18-LOANS', 'Loans', 'Review loan document check, committee, sent back, not approved, and approved stages; all loans stop at Approved with R26 on hold.');
  await addPerson(loans.FamilyID, { name: loans.Name, relation: 'Self', dob: '1980-02-12', occupation: 'Business', account: loans, email: loans.Email });
  const loanStudents = [];
  for (const [name, dob] of [['Rina Desai', '2003-07-04'], ['Mira Desai', '2002-06-04'], ['Lina Desai', '2001-05-04'], ['Nina Desai', '2000-04-04'], ['Sita Desai', '1999-03-04'], ['Tara Desai', '1998-02-04']]) loanStudents.push(await makeStudent(loans.FamilyID, loans, name, dob, { course: 'MBA first year' }));
  await createFamily(loans, 'Accepted', { count: 7 });

  // Staff families: each is accepted; Carl's son has one application for the conflict-of-interest check.
  const carlChild = await addPerson(staff.carl.FamilyID, { name: 'Nikhil Committee', relation: 'Son', dob: '2010-01-05', occupation: 'Student', account: staff.carl });
  await FamilyMember.updateOne({ FamilyID: staff.carl.FamilyID }, { $set: { MobileOwned: true } });

  // Pending families for Vera.
  const pending = await createAcc('clean', 'Pia Joshi', 'DEMO-F7-CLEAN-PENDING', 'Families', 'Accept this complete family in Vera’s Families page.');
  const cleanSelf = await addPerson(pending.FamilyID, { name: pending.Name, relation: 'Self', dob: '1984-03-02', gender: 'Female', occupation: 'Business', account: pending, email: pending.Email });
  await addPerson(pending.FamilyID, { name: 'Kavi Joshi', relation: 'Son', dob: '2010-09-02', occupation: 'Student' });
  await createFamily(pending, 'Pending', { count: 2 });

  const mismatch = await createAcc('mismatch', 'Omi Kerai', 'DEMO-F8-MISMATCH', 'Families', 'See that the household says five people while only four are listed.');
  await addPerson(mismatch.FamilyID, { name: mismatch.Name, relation: 'Self', dob: '1979-01-12', occupation: 'Business', account: mismatch, email: mismatch.Email });
  for (const [name, dob, gender] of [['Lea Kerai', '1982-02-02', 'Female'], ['Sam Kerai', '2006-03-02', 'Male'], ['Nia Kerai', '2012-04-02', 'Female']]) await addPerson(mismatch.FamilyID, { name, relation: 'Daughter', dob, gender, occupation: 'Student' });
  await createFamily(mismatch, 'Pending', { count: 5 });

  const incomplete = await createAcc('incomplete', 'Zara Vora', 'DEMO-F9-INCOMPLETE', 'Families', 'Find the incomplete home address and the adult without a mobile number.');
  await addPerson(incomplete.FamilyID, { name: incomplete.Name, relation: 'Self', dob: '1978-10-12', occupation: 'Business', account: incomplete, email: incomplete.Email });
  await addPerson(incomplete.FamilyID, { name: 'Uma Vora', relation: 'Spouse (Husband / Wife)', dob: '1980-11-14', gender: 'Female', occupation: 'Homemaker', mobile: false, email: 'uma.vora@demo.test' });
  await createFamily(incomplete, 'Pending', { count: 2, address: { House: '7, Vora Street', Street: 'Main Road', Area: 'Bharapar', Landmark: '', City: '', State: 'Gujarat', Pincode: '370165' } });

  const same = await createAcc('same', 'Ira Rathod', 'DEMO-F10-SAME-PERSON', 'Families', 'Check the child whose spelling differs from Mira Patel but whose birthday is the same.');
  await addPerson(same.FamilyID, { name: same.Name, relation: 'Self', dob: '1983-10-10', gender: 'Female', occupation: 'Business', account: same, email: same.Email });
  const doppel = await makeStudent(same.FamilyID, same, 'Myra Patel', '2008-05-09'); await createFamily(same, 'Pending');

  // Empty account, unverified family email, and two distinct sign-in states for Join.
  await createAcc('new', 'Eli Newbury', 'DEMO-F11-NEW', 'Not sent', 'Start registration from the first empty Family Hub screen.');
  const unverifiedFamily = await createAcc('unverifiedFamily', 'Noa Unverified', 'DEMO-F12-UNVERIFIED', 'Not sent', 'Verify the adult email before sending this family to the office.');
  await addPerson(unverifiedFamily.FamilyID, { name: unverifiedFamily.Name, relation: 'Self', dob: '1986-05-02', gender: 'Female', occupation: 'Business', account: unverifiedFamily, email: unverifiedFamily.Email });
  const hintAddress = await addPerson(unverifiedFamily.FamilyID, { name: 'Uma Joiner', relation: 'Spouse (Husband / Wife)', dob: '1988-03-03', gender: 'Female', occupation: 'Salaried job', email: 'uma.hint@demo.test', verified: false });
  await createFamily(unverifiedFamily, 'Draft', { count: 2 });
  const joinVerified = await createAcc('joinVerified', 'Juno Joiner', 'DEMO-F13-JOIN-VERIFIED', 'Joining', 'Sign in, see “has added you”, and tap Join my family.');
  const joinHint = await createAcc('joinHint', 'Uma Joiner', 'DEMO-F14-JOIN-HINT', 'Joining', 'See the hint because this email appears in a family but has not been verified there.');
  // These empty accounts need email keys for the join prompt lookup.
  await Member.updateOne({ MemberID: joinVerified.MemberID }, { $set: { Email: 'juno.joiner@demo.test', EmailKey: emailKey('juno.joiner@demo.test') } });
  await Member.updateOne({ MemberID: joinHint.MemberID }, { $set: { Email: 'uma.hint@demo.test', EmailKey: emailKey('uma.hint@demo.test') } });

  // Special cases: proposal awaiting a verifier, due yearly check, and Carl's own application.
  const change = await createAcc('change', 'Tia Mehta', 'DEMO-F19-CHANGE-WAITING', 'Special cases', 'Open the accepted family with a new person and a changed mobile number waiting for the Verifier.');
  const changeSelf = await addPerson(change.FamilyID, { name: change.Name, relation: 'Self', dob: '1980-02-22', gender: 'Female', occupation: 'Business', account: change, email: change.Email });
  const changedNumber = await addPerson(change.FamilyID, { name: 'Uma Mehta', relation: 'Spouse (Husband / Wife)', dob: '1982-01-11', gender: 'Female', occupation: 'Business', email: 'uma.mehta@demo.test' });
  const proposalNewId = await getNextSequence('familyMemberId');
  const newPerson = { Name: 'Nia Mehta', Relation: 'Daughter', DOB: '2010-06-08', Gender: 'Female', Occupation: 'Student', UID: `DEMO-UID-${proposalNewId}`, GuardianConsent: { ByMemberID: change.MemberID, ByName: change.Name, At: daysAgo(3), Version: '2026-12-08' } };
  await createFamily(change, 'Accepted', { count: 2, proposal: { SetID: 'demo-change-set', At: daysAgo(1), ByMemberID: change.MemberID, ByName: change.Name,
    Items: [{ Kind: 'add', PersonID: proposalNewId, Person: 'Nia Mehta', Set: newPerson, Changes: [{ What: 'New family member', Old: '', New: 'Nia Mehta' }] },
      { Kind: 'edit', PersonID: changedNumber.FamilyMemberID, Person: 'Uma Mehta', Set: { Mobile: String(++phone) }, Changes: [{ What: 'Mobile number', Old: changedNumber.Mobile, New: String(phone) }] }] } });
  await FamilyMember.updateOne({ FamilyMemberID: changedNumber.FamilyMemberID }, { $set: { MobileOwned: true } });

  const due = await createAcc('due', 'Ari Devani', 'DEMO-F20-YEARLY-DUE', 'Special cases', 'Open the family whose yearly details confirmation is overdue.');
  await addPerson(due.FamilyID, { name: due.Name, relation: 'Self', dob: '1977-04-03', occupation: 'Business', account: due, email: due.Email });
  await createFamily(due, 'Accepted', { count: 1, oldCheck: true });

  // Finish the accepted scholarship / duplicate families once their student and members exist.
  // Additional scholarship cases and coherent payment records.
  const scholarshipSpecs = [
    { status: 'Submitted', step: 1, days: 2 },
    { status: 'In Review', step: 2, days: 5, history: [{ At: daysAgo(4), By: 'Vera Verifier', ByMemberID: staff.vera.MemberID, ByRole: 'Verifier', Stage: 'Document check', Action: 'approved', From: 'Submitted', To: 'In Review' }] },
    { status: 'In Review', step: 3, approved: 75000, days: 9, history: [{ At: daysAgo(7), By: 'Carl Committee', ByMemberID: staff.carl.MemberID, ByRole: 'Committee', Stage: 'Committee review', Action: 'approved', From: 'In Review', To: 'In Review', Amount: 75000, Comment: 'Over the configured approval limit; sent to the Trustee.' }] },
    { status: 'Approved', step: 4, approved: 30000, days: 14, history: [{ At: daysAgo(12), By: 'Carl Committee', ByMemberID: staff.carl.MemberID, ByRole: 'Committee', Stage: 'Committee review', Action: 'approved', From: 'In Review', To: 'Approved', Amount: 30000 }] },
    { status: 'Approved', step: 4, approved: 30000, days: 25 },
    { status: 'Approved', step: 4, approved: 30000, days: 28 },
  ];
  const scholarApps = [];
  for (const [index, spec] of scholarshipSpecs.entries()) {
    const large = index < 3;
    scholarApps.push(await addApplication({ account: scholarships, student: index === 0 ? learner : otherScholarStudents[index - 1],
      expenses: large ? 100000 : 40000, parent: large ? 25000 : 10000, ...spec }));
  }
  await setPaid(scholarApps[4], 30000, staff.tara);
  await setPaid(scholarApps[5], 12000, staff.tara);

  await addApplication({ account: corrections, student: correctionStudents[0], expenses: 60000, parent: 15000, status: 'Returned for corrections', step: 1, needsLook: true,
    remarks: 'Please upload a clearer sample marksheet.', history: [{ At: daysAgo(2), By: 'Vera Verifier', ByMemberID: staff.vera.MemberID, ByRole: 'Verifier', Stage: 'Document check', Action: 'sent back', To: 'Returned for corrections', Comment: 'Please upload a clearer sample marksheet.' }] });
  await addApplication({ account: corrections, student: correctionStudents[1], expenses: 60000, parent: 15000, status: 'Rejected', step: 2, remarks: 'Not approved after committee review in this made-up case. The family can read this reason.', history: [{ At: daysAgo(5), By: 'Carl Committee', ByMemberID: staff.carl.MemberID, ByRole: 'Committee', Stage: 'Committee review', Action: 'not approved', To: 'Rejected', Comment: 'Not approved after committee review in this made-up case.' }] });
  await addApplication({ account: corrections, student: correctionStudents[2], expenses: 60000, parent: 15000, status: 'Withdrawn', step: 2, remarks: 'Withdrawn by the family.', history: [{ At: daysAgo(7), By: corrections.Name, ByMemberID: corrections.MemberID, ByRole: 'Family', Stage: 'Family', Action: 'withdrawn', To: 'Withdrawn', Comment: 'Changed plans.' }] });

  await addApplication({ account: duplicate, student: repeatStudent, expenses: 40000, parent: 10000, status: 'Submitted', step: 1, days: 3 });
  await addApplication({ account: duplicate, student: repeatStudent, expenses: 45000, parent: 12000, status: 'Submitted', step: 1, days: 1 });
  await ApplicationDraft.create({ FamilyID: duplicate.FamilyID, Step: 2, SavedBy: duplicate.MemberID, SavedByName: duplicate.Name, UpdatedAt: daysAgo(1),
    Answers: { studentId: repeatStudent.FamilyMemberID, category: 'Scholarship', eduLevel: 'std9to12', currentStd: 11, totalExpenses: 45000 } });

  // Loan amounts obey the PG cap and the current workflow: R26 is on hold, so no loan is paid or offered.
  await addApplication({ account: loans, student: loanStudents[0], category: 'Loan', level: 'pg', expenses: 300000, parent: 100000, requested: 200000, status: 'Submitted', step: 1 });
  await addApplication({ account: loans, student: loanStudents[1], category: 'Loan', level: 'pg', expenses: 300000, parent: 100000, requested: 200000, status: 'In Review', step: 2,
    history: [{ At: daysAgo(4), By: 'Vera Verifier', ByMemberID: staff.vera.MemberID, ByRole: 'Verifier', Stage: 'Document check', Action: 'approved', To: 'In Review' }] });
  await addApplication({ account: loans, student: loanStudents[2], category: 'Loan', level: 'pg', expenses: 300000, parent: 100000, requested: 200000, approved: 150000, status: 'In Review', step: 3,
    remarks: 'The committee recommends ₹1,50,000 of the ₹2,00,000 requested. Trustee approval is still needed.',
    history: [{ At: daysAgo(5), By: 'Vera Verifier', ByMemberID: staff.vera.MemberID, ByRole: 'Verifier', Stage: 'Document check', Action: 'approved', To: 'In Review' },
      { At: daysAgo(3), By: 'Carl Committee', ByMemberID: staff.carl.MemberID, ByRole: 'Committee', Stage: 'Committee review', Action: 'approved', To: 'In Review', Amount: 150000, Comment: 'Recommended less than requested; above the approval limit, so Trustee approval remains.' }] });
  await addApplication({ account: loans, student: loanStudents[3], category: 'Loan', level: 'pg', expenses: 300000, parent: 100000, requested: 200000, status: 'Returned for corrections', step: 1, remarks: 'Please add the missing admission letter.' });
  await addApplication({ account: loans, student: loanStudents[4], category: 'Loan', level: 'pg', expenses: 300000, parent: 100000, requested: 200000, status: 'Rejected', step: 2, remarks: 'Not approved after committee review in this made-up case. The family can read this reason.' });
  await addApplication({ account: loans, student: loanStudents[5], category: 'Loan', level: 'pg', expenses: 50000, parent: 10000, requested: 40000, approved: 40000, status: 'Approved', step: 4,
    history: [{ At: daysAgo(6), By: 'Carl Committee', ByMemberID: staff.carl.MemberID, ByRole: 'Committee', Stage: 'Committee review', Action: 'approved', To: 'Approved', Amount: 40000 }] });

  // Person-matching candidate must be in a sent family; the pending duplicate stays unowned by mobile.
  await FamilyMember.updateMany({ FamilyID: scholarships.FamilyID }, { $set: { MobileOwned: true } });
  await FamilyMember.updateMany({ FamilyID: same.FamilyID }, { $set: { MobileOwned: false } });
  await FamilyMember.updateOne({ FamilyMemberID: head.FamilyMemberID }, { $set: { MobileOwned: true } });
  await FamilyMember.updateOne({ FamilyMemberID: cleanSelf.FamilyMemberID }, { $set: { MobileOwned: false } });
  await addApplication({ account: staff.carl, student: carlChild, expenses: 40000, parent: 10000, status: 'In Review', step: 2,
    history: [{ At: daysAgo(2), By: 'Vera Verifier', ByMemberID: staff.vera.MemberID, ByRole: 'Verifier', Stage: 'Document check', Action: 'approved', To: 'In Review' }] });

  // The larger set: many more accounts and situations, in demo-more.js
  await require('./demo-more')({
    Member, FamilyMember, Household, Application, PrivacyRequest, Notice, TeamMessage, getNextSequence,
    makeAccount, addPerson, createFamily, addApplication, setPaid, staff, daysAgo, home, emailKey,
    nextPhone: () => String(++phone), many: MANY,
  });

  // These sign-ins are empty by design; their placeholder FamilyID is only a sandbox identifier.
  const emptyIds = [acc.new, acc.joinVerified, acc.joinHint];
  for (const member of emptyIds) await Household.deleteOne({ FamilyID: member.FamilyID });
  // Don't persist the unverified account's email as an EmailOwner.
  await EmailOwner.deleteOne({ EmailKey: hintAddress.EmailKey });
  await catchUpCounters();
  await numbers.ownSentNumbers();

  const accounts = await Member.find({ IsDemo: true, FamilyID: { $not: /^DEMO-B/ } }).sort({ MemberID: 1 });
  console.log(`\nDemo data ready. ${accounts.length} test accounts (DEV_LOGIN=true), plus ${MANY} extra families that only fill the lists:\n`);
  for (const account of accounts) console.log(`  ${account.Name} — ${account.Role} — ${account.DemoNote}`);
  console.log(`\nDemo approval limit: ₹${DEMO_APPROVAL_LIMIT.toLocaleString('en-IN')}. It is restored when --remove runs.\n`);
}

(async () => {
  refuseIfUnsafe();
  await mongoose.connect(URI);
  await describeHosted();
  await numbers.moveToSentOnly();
  await require('../emailKeys').fillMissingEmailKeys();
  const removed = await removeDemo();
  console.log(`Removed prior demo data (${removed.applications} applications, ${removed.documents} documents).`);
  if (REMOVE_ONLY) console.log('Demo data removed. Nothing else was touched.');
  else {
    if (!storage.isConfigured()) throw new Error('Local document storage is not configured.');
    await catchUpCounters();
    await createDemo();
  }
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error(err.message || err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
