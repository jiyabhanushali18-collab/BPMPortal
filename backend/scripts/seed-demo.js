// scripts/seed-demo.js — Fill the database with made-up families, staff and applications, so every screen and role can be tried.
//
//   npm run seed:demo              (re)create the demo data
//   npm run seed:demo -- --remove  remove the demo data and nothing else
//   npm run seed:demo -- --many    the demo, plus 200 more applications over every stage (or --many=500)
//
// It only ever touches its own data (test accounts, households starting with "DEMO-", and their applications),
// so running it again starts the demo over without touching anything real. It refuses to run in production
// or against a remote database unless you add --allow-remote.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const {
  Member, FamilyMember, Household, Application, ApplicationDocument, WorkflowStep, Setting, PrivacyRequest, Notice, getNextSequence,
} = require('../models');
const storage = require('../storage');
const numbers = require('../numbers');
const { checkPolicy, cleanInput, isInPerson } = require('../routes/eligibility');

const REMOVE_ONLY = process.argv.includes('--remove');
const URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/KutumbSevaDB';
const DEMO_FAMILY = /^DEMO-/;

// The amount up to which the committee approves on its own, for the demo
const DEMO_APPROVAL_LIMIT = 50000;

// ── Safety ────────────────────────────────────────────────────
function refuseIfUnsafe() {
  if (process.env.NODE_ENV === 'production') {
    console.error('❌ This fills the database with made-up data, so it will not run when NODE_ENV=production.');
    process.exit(1);
  }
  const local = /^mongodb:\/\/(localhost|127\.0\.0\.1)/.test(URI);
  if (!local && !process.argv.includes('--allow-remote')) {
    console.error('❌ The database is not on this computer, so nothing was changed.\n   Add --allow-remote if you really mean to fill it with demo data.');
    process.exit(1);
  }
}

// ── A small real PDF, so "View" opens something ───────────────
function demoPdf(title) {
  const clean = (t) => t.replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '');
  const stream = `BT /F1 22 Tf 60 780 Td (${clean(title)}) Tj ET\nBT /F1 12 Tf 60 750 Td (Sample document for testing only. Not a real record.) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

// Every demo household lives at the same made-up address, and every adult gets a made-up number
const DEMO_ADDRESS = { House: '12, Shivam Society', Street: 'Station Road', Area: 'Bharapar', Landmark: 'Near the temple', City: 'Bharapar', State: 'Gujarat', Pincode: '370165' };
let phoneSeq = 9876500000;
const isAdultDob = (dob) => Boolean(dob) && (Date.now() - new Date(dob).getTime()) / 31557600000 >= 18;

const daysAgo = (n) => new Date(Date.now() - n * 86400000);

// ── Remove earlier demo data ──────────────────────────────────
async function removeDemo() {
  const apps = await Application.find({ FamilyID: DEMO_FAMILY });
  const ids = apps.map((a) => a.AppID);
  const docs = await ApplicationDocument.find({ AppID: { $in: ids } });
  for (const d of docs) await storage.remove(d.StorageKey);
  await ApplicationDocument.deleteMany({ AppID: { $in: ids } });
  await WorkflowStep.deleteMany({ AppID: { $in: ids } });
  await Application.deleteMany({ FamilyID: DEMO_FAMILY });
  await FamilyMember.deleteMany({ FamilyID: DEMO_FAMILY });
  await Household.deleteMany({ FamilyID: DEMO_FAMILY });
  await PrivacyRequest.deleteMany({ FamilyID: DEMO_FAMILY });
  // The bell: notices about demo families, and those for demo accounts about anyone
  const demoIds = (await Member.find({ IsDemo: true })).map((m) => m.MemberID);
  await Notice.deleteMany({ $or: [{ FamilyID: DEMO_FAMILY }, { MemberID: { $in: demoIds } }] });
  await Member.deleteMany({ IsDemo: true });
  return { applications: ids.length, documents: docs.length };
}

// ── Building blocks ───────────────────────────────────────────
async function makeLogin({ name, role = 'Member', familyId, note, designation = '' }) {
  const slug = name.toLowerCase().replace(/[^a-z]+/g, '.');
  return Member.create({
    MemberID: await getNextSequence('memberId'),
    Name: name,
    Email: `${slug}@demo.test`,
    FamilyID: familyId,
    Role: role,
    IsDemo: true,
    DemoNote: note,
    Designation: designation,
  });
}

// What the form now asks for: an occupation from the list, and the highest education level completed
function occupationFor(text) {
  const t = (text || '').toLowerCase();
  if (/student/.test(t)) return 'Student';
  if (/homemaker/.test(t)) return 'Homemaker';
  if (/retired/.test(t)) return 'Retired';
  if (/teacher|accountant/.test(t)) return 'Salaried job';
  if (/shop|business|contractor|tailor/.test(t)) return 'Business';
  return 'Not working';
}
const nth = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
const stdLevel = (n) => (n <= 0 ? 'No schooling' : `${nth(Math.min(n, 12))} Std`);
// The level they are at now (a student), or the last one they studied (everyone else), from the written education
function educationLevelFor(education) {
  const t = (education || '').toLowerCase();
  const cls = /(?:class|std)\s*(\d{1,2})/.exec(t);
  if (cls) return stdLevel(+cls[1]);
  const year = /(\d)(?:st|nd|rd|th)\s*year/.exec(t);
  if (/diploma|iti/.test(t)) return `Diploma or ITI - ${nth(year ? +year[1] : 3)} year`;
  if (/mba|m\.?com|m\.?ed|m\.?sc|master/.test(t)) return `Masters - ${nth(year ? Math.min(+year[1], 2) : 2)} year`;
  if (/b\.?tech|b\.?e|b\.?com|b\.?ed|b\.?sc|degree/.test(t)) return `Graduation - ${nth(year ? +year[1] : 3)} year`;
  if (/hsc/.test(t)) return '12th Std';
  return '10th Std';
}

async function addPerson(familyId, p) {
  const occupation = occupationFor(p.occupation);
  const student = occupation === 'Student';
  const earns = ['Salaried job', 'Business', 'Farming', 'Daily wage or labour', 'Retired'].includes(occupation);
  return FamilyMember.create({
    FamilyMemberID: await getNextSequence('familyMemberId'),
    FamilyID: familyId,
    Name: p.name,
    Relation: p.relation,
    DOB: p.dob || '',
    Gender: p.gender || 'Male',
    BloodGroup: p.blood || '',
    EducationLevel: educationLevelFor(p.education),
    Education: student ? p.education || '' : '',
    SchoolCollege: student ? p.school || '' : '',
    Occupation: occupation,
    AnnualIncome: earns ? p.income || 0 : 0,
    IsMarried: Boolean(p.married),
    MaritalStatus: isAdultDob(p.dob) ? (p.married ? 'Married' : 'Unmarried') : '',
    Mobile: isAdultDob(p.dob) ? String(++phoneSeq) : '',
    Email: isAdultDob(p.dob) ? `${p.name.split(' ')[0].toLowerCase()}.${phoneSeq}@example.com` : '', // made up, like the numbers
    // A child's parent or guardian consent (spec P21), as if the family's Self gave it when adding them
    GuardianConsent: isAdultDob(p.dob) ? null : { ByMemberID: 0, ByName: 'The family (demo)', At: daysAgo(40), Version: '2026-11-22' },
    UID: 'UID-' + Math.random().toString(36).substring(2, 8).toUpperCase(),
    // Anything else from the form (spec §4.2), and overrides like a shared or missing number, own or temporary address
    ...(p.set || {}),
  });
}

// Which stage each of the four steps is in, for an application at `step` with `status`
function stepStates(status, step, skippedFinancial) {
  return [1, 2, 3, 4].map((n) => {
    if (skippedFinancial && n === 3) return 'Skipped';
    if (n < step) return 'Approved';
    if (n === step) return status === 'Returned for corrections' ? 'Returned' : status === 'Rejected' ? 'Rejected' : 'In Progress';
    return 'Pending';
  });
}

// One application, with its documents, steps and history
async function addApplication(spec, people) {
  const input = { ...cleanInput(spec.answers), appType: spec.category === 'Loan' ? 'Loan' : 'Scholarship' };
  // The saved amount, as the real form works it out (routes/applications.js): for a scholarship the family names no
  // amount and it is the costs still to cover (spec §5.3); a loan is what the family asks to borrow, up to that
  const probe = checkPolicy({ ...input, requestedAmount: 0 });
  const stillNeeded = (probe.netExpenses || 0) + (probe.hostelAmount || 0);
  const isLoan = probe.loanOnly || input.appType === 'Loan';
  const amount = isLoan && spec.requested ? Math.min(spec.requested, stillNeeded) : stillNeeded;
  const result = checkPolicy({ ...input, requestedAmount: amount });

  const uploadable = result.documents.filter((name) => !isInPerson(name));
  const handInCount = spec.handIn ?? 2;
  const handIn = uploadable.slice(uploadable.length - handInCount);
  const toUpload = uploadable.slice(0, uploadable.length - handInCount);

  const appId = await getNextSequence('appId');
  const acceptedCount = spec.accepted === 'all' ? toUpload.length : spec.accepted || 0;

  const historyFor = (spec.history || []).map((h) => ({
    At: daysAgo(h.daysAgo),
    By: people[h.by].Name,
    ByMemberID: people[h.by].MemberID,
    ByRole: h.by === 'family' ? 'Family' : people[h.by].Role,
    Stage: h.stage,
    Action: h.action,
    From: h.from || '',
    To: h.to || '',
    Amount: h.amount,
    Comment: h.comment || '',
  }));

  const app = await Application.create({
    AppID: appId,
    AppUID: 'APP-' + String(new Date().getFullYear()).slice(2) + '-' + String(appId).padStart(4, '0'),
    MemberID: spec.login.MemberID,
    FamilyID: spec.login.FamilyID,
    StudentID: spec.student.FamilyMemberID,
    ApplicantName: spec.student.Name,
    Category: isLoan ? 'Education Loan' : 'Scholarship',
    AcademicYear: '2026-27',
    CourseName: spec.course,
    InstitutionName: spec.institution,
    MarksPercent: input.lastResultPct,
    AmountRequested: amount,
    ApprovedAmount: spec.approved || 0,
    Status: spec.status,
    CurrentStep: spec.step,
    Remarks: spec.remarks || '',
    SubmittedDate: daysAgo(spec.daysAgo),
    Details: { answers: input, result, handIn },
    // Who is working on it (spec §7.1.2): `heldBy` is a staff member, `heldDaysAgo` when they last worked on it
    ...(spec.heldBy ? {
      HeldBy: spec.heldBy.MemberID, HeldByName: spec.heldBy.Name,
      HeldSince: daysAgo(spec.heldDaysAgo ?? 0), HeldActiveAt: daysAgo(spec.heldDaysAgo ?? 0),
    } : {}),
    History: [
      { At: daysAgo(spec.daysAgo), By: spec.login.Name, ByMemberID: spec.login.MemberID, ByRole: 'Family', Stage: 'Submitted', Action: 'submitted', From: '', To: 'Submitted' },
      ...historyFor,
    ],
  });

  const states = stepStates(spec.status, spec.step, spec.skippedFinancial);
  const names = ['Document check', 'Committee review', 'Financial approval', 'Disbursement'];
  await WorkflowStep.insertMany(names.map((name, i) => ({ AppID: appId, StepNumber: i + 1, StepName: name, Status: states[i] })));

  for (let i = 0; i < toUpload.length; i += 1) {
    const name = toUpload[i];
    const key = storage.newKey(appId, '.pdf');
    await storage.save(key, demoPdf(`${name} - ${spec.student.Name}`));
    const needs = spec.needsAnotherLook && spec.needsAnotherLook.type === name;
    await ApplicationDocument.create({
      DocID: await getNextSequence('documentId'),
      AppID: appId,
      FamilyID: spec.login.FamilyID,
      DocType: name,
      FileName: `${name.replace(/[^A-Za-z0-9]+/g, '-').replace(/-+$/, '')}.pdf`,
      StorageKey: key,
      MimeType: 'application/pdf',
      Size: demoPdf(name).length,
      UploadedBy: spec.login.MemberID,
      Status: needs ? 'Needs another look' : i < acceptedCount ? 'Accepted' : 'Uploaded',
      Note: needs ? spec.needsAnotherLook.note : '',
      UploadedAt: daysAgo(spec.daysAgo),
    });
  }
  return app;
}

// ── The demo ──────────────────────────────────────────────────
async function createDemo() {
  await Setting.updateOne({ Key: 'approvalThreshold' }, { Key: 'approvalThreshold', Value: DEMO_APPROVAL_LIMIT }, { upsert: true });
  if (!(await Setting.findOne({ Key: 'privacyContact' }))?.Value) {
    await Setting.updateOne({ Key: 'privacyContact' }, { Key: 'privacyContact', Value: { name: 'Mandal office (demo)', contact: 'privacy@demo.test' } }, { upsert: true });
  }

  // Staff, each in a household of their own
  const staff = {};
  staff.verifier = await makeLogin({ name: 'Vera Verifier', role: 'Verifier', designation: 'Office volunteer, document checks', familyId: 'DEMO-S1', note: 'Checks documents. Has applications waiting at Document check.' });
  staff.committee = await makeLogin({ name: 'Carl Committee', role: 'Committee', designation: 'Vice President, Education Committee', familyId: 'DEMO-S2', note: 'Reviews applications and sets amounts. His own family has an application that does not appear in his queue.' });
  staff.trustee = await makeLogin({ name: 'Tara Trustee', role: 'Trustee', designation: 'Trustee and Treasurer', familyId: 'DEMO-S3', note: 'Final approval above the limit, and payments. Has applications at Financial approval and approved ones waiting for payment.' });
  staff.admin = await makeLogin({ name: 'Ada Admin', role: 'Admin', designation: 'Portal administrator', familyId: 'DEMO-S4', note: 'Gives roles and sets the approval limit. Sees everything that is open, and can reassign who works on what.' });
  // A second person for each role, so sharing the work can be tried: taking, passing and seeing who has what
  staff.verifier2 = await makeLogin({ name: 'Vikram Verifier', role: 'Verifier', designation: 'Office volunteer, document checks', familyId: 'DEMO-S5', note: 'A second Verifier. Holds one application he has not touched for a few days, so it is about to go back to the shared list.' });
  staff.committee2 = await makeLogin({ name: 'Chitra Committee', role: 'Committee', designation: 'Member, Education Committee', familyId: 'DEMO-S6', note: 'A second Committee member. Holds Riya Patel\'s application, so Carl sees it as "With Chitra".' });
  staff.trustee2 = await makeLogin({ name: 'Tushar Trustee', role: 'Trustee', designation: 'Trustee', familyId: 'DEMO-S7', note: 'A second Trustee / Treasurer. Nothing held yet: open one from the list and take it.' });
  staff.verifier3 = await makeLogin({ name: 'Vanita Verifier', role: 'Verifier', designation: 'Office volunteer, document checks', familyId: 'DEMO-S8', note: 'A third Verifier, with nothing held. Good for trying "Pass it to a colleague".' });

  // Family 1: Patel
  const ramesh = await makeLogin({ name: 'Ramesh Patel', familyId: 'DEMO-F1', note: 'Two applications: one waiting at Document check, one with the committee. Good for trying the apply flow, and the yearly check of the family’s details is due.' });
  const rameshPerson = await addPerson('DEMO-F1', { name: 'Ramesh Patel', relation: 'Self', dob: '1974-03-12', occupation: 'Shop owner', education: 'B.Com', income: 540000, blood: 'B+', married: true, set: {
    LifeStatus: 'Earning', LifeInsuranceAmount: 1000000, MedInsurance: true, MedInsuranceType: 'Private policy', MedInsuranceDetails: 'Star Health family floater', MedInsuranceAmount: 500000,
    Hobby: 'Cricket',
  } });
  await addPerson('DEMO-F1', { name: 'Kanta Patel', relation: 'Spouse (Husband / Wife)', dob: '1978-07-02', gender: 'Female', occupation: 'Homemaker', education: 'HSC', blood: 'O+' });
  const yash = await addPerson('DEMO-F1', { name: 'Yash Patel', relation: 'Son', dob: '2005-11-20', education: 'B.Tech (2nd year)', school: 'Government Engineering College, Bhuj', occupation: 'Student', blood: 'B+', set: {
    Board: 'GTU', Stream: 'Engineering', ResultStatus: 'Result known', LastResultPct: 81.5, InHostel: true, LifeStatus: 'Studying',
    Hobby: 'Robotics', Ambition: 'Civil engineer',
    HasTempAddress: true, TempAddress: { House: 'Room 214, Boys Hostel', Street: 'College Road', Area: 'Mirzapar', Landmark: 'Opposite the college gate', City: 'Bhuj', State: 'Gujarat', Pincode: '370001' },
  } });
  const riya = await addPerson('DEMO-F1', { name: 'Riya Patel', relation: 'Daughter', dob: '2009-04-15', gender: 'Female', education: 'Class 11 Science', school: 'Shree Bharapar Vidyalaya', occupation: 'Student', blood: 'A+', set: {
    Board: 'GSEB (Gujarat State Board)', Stream: 'Science', ResultStatus: 'Result known', LastResultPct: 85, LifeStatus: 'Studying',
    Hobby: 'Drawing', Ambition: 'Doctor',
  } });
  await addPerson('DEMO-F1', { name: 'Devji Patel', relation: 'Father', dob: '1948-01-05', occupation: 'Retired', blood: 'AB+' });

  // Family 2: Shah
  const sunita = await makeLogin({ name: 'Sunita Shah', familyId: 'DEMO-F2', note: 'A loan at Financial approval, a scholarship approved and waiting for payment, and a new one at Document check.' });
  await addPerson('DEMO-F2', { name: 'Sunita Shah', relation: 'Self', dob: '1982-02-18', gender: 'Female', occupation: 'Teacher', education: 'B.Ed', income: 420000 });
  await addPerson('DEMO-F2', { name: 'Mehul Shah', relation: 'Spouse (Husband / Wife)', dob: '1979-09-09', occupation: 'Accountant', education: 'M.Com', income: 300000 });
  const priya = await addPerson('DEMO-F2', { name: 'Priya Shah', relation: 'Daughter', dob: '2000-06-30', gender: 'Female', education: 'MBA (1st year)', school: 'Institute of Management, Ahmedabad', occupation: 'Student' });
  const aarav = await addPerson('DEMO-F2', { name: 'Aarav Shah', relation: 'Son', dob: '2013-08-21', education: 'Class 8', school: 'Shree Bharapar Vidyalaya', occupation: 'Student' });

  // Family 3: Gami
  const mahesh = await makeLogin({ name: 'Mahesh Gami', familyId: 'DEMO-F3', note: 'One application sent back by the office (try Change my answers and resubmit), and one not approved.' });
  await addPerson('DEMO-F3', { name: 'Mahesh Gami', relation: 'Self', dob: '1970-10-02', occupation: 'Contractor', education: 'Diploma Civil', income: 2400000 });
  await addPerson('DEMO-F3', { name: 'Hema Gami', relation: 'Spouse (Husband / Wife)', dob: '1974-12-12', gender: 'Female', occupation: 'Homemaker' });
  const kiran = await addPerson('DEMO-F3', { name: 'Kiran Gami', relation: 'Son', dob: '2004-01-25', education: 'Diploma in Civil Engineering', school: 'Government Polytechnic, Bhuj', occupation: 'Student' });
  const jiya = await addPerson('DEMO-F3', { name: 'Jiya Gami', relation: 'Daughter', dob: '2008-05-14', gender: 'Female', education: 'Class 12 Commerce', school: 'Shree Bharapar Vidyalaya', occupation: 'Student' });

  // Families 1 to 3 have finished registering. Family 4 has not, so the first-time screen can be tried.
  const familyDetails = {
    // Family 1 last checked its details 13 months ago, so the yearly check-up (spec R14) shows before it applies
    'DEMO-F1': { BusinessType: 'Retail shop or kirana', BusinessAddress: 'Patel General Store, Main Bazaar, Bharapar', RationCard: 'Yellow (APL)', MemberCount: 5, DetailsCheckedAt: daysAgo(395), DetailsCheckedByName: 'Ramesh Patel' },
    'DEMO-F2': { BusinessType: 'Private job', RationCard: 'White', MemberCount: 4 },
    'DEMO-F3': { BusinessType: 'Self-employed', BusinessAddress: 'Gami Construction, Station Road, Bhuj', RationCard: 'White', MemberCount: 4 },
  };
  for (const [familyId, login] of [['DEMO-F1', ramesh], ['DEMO-F2', sunita], ['DEMO-F3', mahesh]]) {
    await Household.create({
      FamilyID: familyId, RegisteredBy: login.MemberID, RegisteredByName: login.Name,
      Address: DEMO_ADDRESS, Status: 'Accepted', DecidedBy: staff.verifier.MemberID, DecidedByName: staff.verifier.Name, DecidedAt: daysAgo(30),
      ...familyDetails[familyId],
    });
  }

  // Family 5 has registered and is waiting for the Verifier to accept it
  const kavita = await makeLogin({ name: 'Kavita Joshi', familyId: 'DEMO-F5', note: 'Registered and waiting to be accepted. Sign in as Vera (Verifier) to accept or not accept it; this family sees nothing until then.' });
  await addPerson('DEMO-F5', { name: 'Kavita Joshi', relation: 'Self', dob: '1985-05-05', gender: 'Female', occupation: 'Tailor', education: 'HSC' });
  await addPerson('DEMO-F5', { name: 'Hiren Joshi', relation: 'Son', dob: '2011-09-09', education: 'Class 7', school: 'Shree Bharapar Vidyalaya', occupation: 'Student' });
  await Household.create({ FamilyID: 'DEMO-F5', Status: 'Pending', RegisteredBy: kavita.MemberID, RegisteredByName: kavita.Name, RegisteredAt: daysAgo(2), Address: DEMO_ADDRESS,
    BusinessType: 'Self-employed', RationCard: 'Green (BPL)', MemberCount: 2 });

  // Family 6: says 5 people live in the home but lists 4; a son studies away from home
  const bhavesh = await makeLogin({ name: 'Bhavesh Mange', familyId: 'DEMO-F6', note: 'Waiting to be accepted. Said 5 people live in the home but listed 4, so the Verifier review flags it. A son lives at a hostel.' });
  await addPerson('DEMO-F6', { name: 'Bhavesh Mange', relation: 'Self', dob: '1976-08-14', occupation: 'Shop owner', education: 'HSC', income: 360000, married: true });
  await addPerson('DEMO-F6', { name: 'Jyoti Mange', relation: 'Spouse (Husband / Wife)', dob: '1980-03-03', gender: 'Female', occupation: 'Homemaker', education: 'Class 10', married: true });
  await addPerson('DEMO-F6', { name: 'Ravi Mange', relation: 'Son', dob: '2006-12-01', education: 'B.Com (1st year)', school: 'Lalan College, Bhuj', occupation: 'Student', set: {
    SameAddress: false, Address: { House: 'Room 7, Shanti Boys Hostel', Street: 'Hospital Road', Area: 'Bhuj', Landmark: 'Near Lalan College', City: 'Bhuj', State: 'Gujarat', Pincode: '370001' },
  } });
  await addPerson('DEMO-F6', { name: 'Nisha Mange', relation: 'Daughter', dob: '2012-02-20', gender: 'Female', education: 'Class 9', school: 'Shree Bharapar Vidyalaya', occupation: 'Student' });
  await Household.create({ FamilyID: 'DEMO-F6', Status: 'Pending', RegisteredBy: bhavesh.MemberID, RegisteredByName: bhavesh.Name, RegisteredAt: daysAgo(4), Address: DEMO_ADDRESS,
    BusinessType: 'Retail shop or kirana', RationCard: 'Yellow (APL)', MemberCount: 5 });

  // Family 7: several things to check: an older address with no city or state, an adult with no number,
  // a number that is also in the Patel family, and a grandmother who uses her son's number
  const lalji = await makeLogin({ name: 'Lalji Kataria', familyId: 'DEMO-F7', note: 'Waiting to be accepted, with several things to check: incomplete address, an adult with no number, and a number also used by another family. Try sending it back with a reason.' });
  const laljiPerson = await addPerson('DEMO-F7', { name: 'Lalji Kataria', relation: 'Self', dob: '1968-06-21', occupation: 'Business', education: 'Class 10', income: 300000, married: true });
  await addPerson('DEMO-F7', { name: 'Savita Kataria', relation: 'Spouse (Husband / Wife)', dob: '1972-01-11', gender: 'Female', occupation: 'Homemaker', married: true, set: { Mobile: '', Email: '' } });
  await addPerson('DEMO-F7', { name: 'Manish Kataria', relation: 'Son', dob: '1996-04-30', occupation: 'Business', education: 'B.Com', income: 240000, set: { Mobile: rameshPerson.Mobile } });
  await addPerson('DEMO-F7', { name: 'Valbai Kataria', relation: 'Mother', dob: '1945-09-15', gender: 'Female', occupation: 'Retired', set: { Mobile: laljiPerson.Mobile, MobileShared: true } });
  await Household.create({ FamilyID: 'DEMO-F7', Status: 'Pending', RegisteredBy: lalji.MemberID, RegisteredByName: lalji.Name, RegisteredAt: daysAgo(6),
    Address: { House: '4, Kataria Vas', Street: 'Darbar Road', Area: 'Bharapar', Landmark: 'Behind the school', Pincode: '370165' }, // saved before city and state were asked
    BusinessType: 'Wholesale trading', RationCard: 'White', MemberCount: 4 });

  // Family 8: nothing to flag, but waiting the longest
  const meena = await makeLogin({ name: 'Meena Hurbada', familyId: 'DEMO-F8', note: 'Waiting to be accepted for 9 days, with nothing to flag. A clean family to accept.' });
  await addPerson('DEMO-F8', { name: 'Meena Hurbada', relation: 'Self', dob: '1984-11-02', gender: 'Female', occupation: 'Daily wage worker', education: 'Class 8', set: { Occupation: 'Daily wage or labour', AnnualIncome: 96000, MaritalStatus: 'Widowed', LifeStatus: 'Earning', MedInsurance: true, MedInsuranceType: 'Ayushman Bharat (government)', MedInsuranceDetails: 'Ayushman Bharat card' } });
  await addPerson('DEMO-F8', { name: 'Pooja Hurbada', relation: 'Daughter', dob: '2010-07-07', gender: 'Female', education: 'Class 10', school: 'Shree Bharapar Vidyalaya', occupation: 'Student' });
  await addPerson('DEMO-F8', { name: 'Raju Hurbada', relation: 'Son', dob: '2015-01-19', education: 'Class 5', school: 'Shree Bharapar Primary School', occupation: 'Student' });
  await Household.create({ FamilyID: 'DEMO-F8', Status: 'Pending', RegisteredBy: meena.MemberID, RegisteredByName: meena.Name, RegisteredAt: daysAgo(9), Address: DEMO_ADDRESS,
    BusinessType: 'Other', RationCard: 'Green (BPL)', MemberCount: 3 });

  // Family 4: Desai, brand new
  await makeLogin({ name: 'Nirali Desai', familyId: 'DEMO-F4', note: 'A brand new family that has not registered. Good for trying registration, then "Add family member", from the start.' });

  // Carl's own household, so the conflict-of-interest rule can be seen
  await addPerson('DEMO-S2', { name: 'Carl Committee', relation: 'Self', dob: '1975-04-04', occupation: 'Businessman', education: 'B.Com' });
  const dev = await addPerson('DEMO-S2', { name: 'Dev Committee', relation: 'Son', dob: '2010-05-05', education: 'Class 10', school: 'Shree Bharapar Vidyalaya', occupation: 'Student' });

  const people = { ...staff, family: ramesh };
  const verifierApproved = (d, comment = 'All documents checked.') => ({ by: 'verifier', daysAgo: d, stage: 'Document check', action: 'approved', from: 'Submitted', to: 'In Review', comment });

  // 1. Waiting for the Verifier, nothing checked yet
  await addApplication({
    login: ramesh, student: yash, category: 'Scholarship', course: 'B.Tech (2nd year)', institution: 'Government Engineering College, Bhuj',
    answers: { eduLevel: 'graduation', stream: 'science', totalExpenses: 120000, parentContrib: 30000, fatherMonthlyIncome: 45000,
      board: 'GTU', streamDetail: 'Engineering (B.Tech, B.E.)', courseYears: 4, resultStatus: 'known', lastResultPct: 81.5, tuitionFees: 85000,
      reason: 'The college fees went up this year and the shop income has not.', fatherOccupation: 'Retail shop or kirana', motherOccupation: 'Homemaker',
      studyingRemote: true, hostelMonths: 10, bpmYears: 6 },
    status: 'Submitted', step: 1, daysAgo: 2,
    // Vikram took it and has not worked on it since, so it goes back to the shared list soon
    heldBy: staff.verifier2, heldDaysAgo: 2.5,
  }, people);

  // 2. With the committee, a special case with 85% results
  await addApplication({
    login: ramesh, student: riya, category: 'Scholarship', course: 'Class 11 Science', institution: 'Shree Bharapar Vidyalaya',
    answers: { eduLevel: 'std9to12', currentStd: 11, lastResultPct: 85, totalExpenses: 40000, fatherMonthlyIncome: 30000,
      board: 'GSEB (Gujarat State Board)', streamDetail: 'Science (PCB: Physics, Chemistry, Biology)', resultStatus: 'known', tuitionFees: 22000,
      achievements: 'First in the district science olympiad, Class 10', reason: 'Riya wants to study medicine. The coaching and books for Class 11 Science cost more than we can pay alone.',
      fatherOccupation: 'Retail shop or kirana', motherOccupation: 'Homemaker', bpmYears: 6 },
    status: 'In Review', step: 2, daysAgo: 6, accepted: 'all', history: [verifierApproved(4)],
    heldBy: staff.committee2, heldDaysAgo: 1,
  }, people);

  // 3. A loan waiting for the Trustee / Treasurer (above the approval limit)
  await addApplication({
    login: sunita, student: priya, category: 'Loan', requested: 150000, course: 'MBA (1st year)', institution: 'Institute of Management, Ahmedabad',
    answers: { eduLevel: 'pg', lastResultPct: 72, totalExpenses: 300000, fatherMonthlyIncome: 25000, motherMonthlyIncome: 35000,
      board: 'Gujarat University', streamDetail: 'MBA or PGDM', courseYears: 2, resultStatus: 'known', tuitionFees: 240000,
      fatherOccupation: 'Salaried job', motherOccupation: 'Teacher or professor', dependents: 4, siblingsInCollege: 1, studentMobile: '9876500099', bpmYears: 3 },
    status: 'In Review', step: 3, daysAgo: 11, accepted: 'all', approved: 150000,
    history: [
      verifierApproved(9),
      { by: 'committee', daysAgo: 6, stage: 'Committee review', action: 'approved', from: 'In Review', to: 'In Review', amount: 150000, comment: 'Above the approval limit, so it goes to the Trustee.' },
    ],
    heldBy: staff.trustee, heldDaysAgo: 1,
  }, people);

  // 4. Approved, waiting for payment (within the limit, so the committee's approval was final)
  await addApplication({
    login: sunita, student: aarav, category: 'Scholarship', course: 'Class 8', institution: 'Shree Bharapar Vidyalaya',
    answers: { eduLevel: 'std1to8', currentStd: 8, totalExpenses: 18000, fatherMonthlyIncome: 35000 },
    status: 'Approved', step: 4, daysAgo: 16, accepted: 'all', approved: 18000, skippedFinancial: true,
    history: [
      verifierApproved(14),
      { by: 'committee', daysAgo: 10, stage: 'Committee review', action: 'approved', from: 'In Review', to: 'Approved', amount: 18000, comment: 'Within the approval limit.' },
    ],
  }, people);

  // 5. A second one for the same student, partly checked
  await addApplication({
    login: sunita, student: aarav, category: 'Scholarship', course: 'Class 8 tuition', institution: 'Shree Bharapar Vidyalaya',
    answers: { eduLevel: 'std1to8', currentStd: 8, totalExpenses: 9000, fatherMonthlyIncome: 35000 },
    status: 'Submitted', step: 1, daysAgo: 1, accepted: 2,
    heldBy: staff.verifier, heldDaysAgo: 0,
  }, people);

  // 5a, 5b. Two at Document check that nobody has taken yet, to choose from the list
  await addApplication({
    login: ramesh, student: yash, category: 'Scholarship', course: 'B.Tech hostel fees', institution: 'Government Engineering College, Bhuj',
    answers: { eduLevel: 'graduation', stream: 'science', totalExpenses: 60000, parentContrib: 20000, fatherMonthlyIncome: 45000 },
    status: 'Submitted', step: 1, daysAgo: 5,
  }, people);
  await addApplication({
    login: ramesh, student: riya, category: 'Scholarship', course: 'Class 11 books and coaching', institution: 'Shree Bharapar Vidyalaya',
    answers: { eduLevel: 'std9to12', currentStd: 11, lastResultPct: 85, totalExpenses: 15000, fatherMonthlyIncome: 30000 },
    status: 'Submitted', step: 1, daysAgo: 3, accepted: 1,
  }, people);

  // 6. Sent back by the office, with a document that needs another look
  await addApplication({
    login: mahesh, student: kiran, category: 'Scholarship', course: 'Diploma in Civil Engineering', institution: 'Government Polytechnic, Bhuj',
    answers: { eduLevel: 'diploma', lastResultPct: 68, totalExpenses: 60000, parentContrib: 15000, fatherMonthlyIncome: 28000 },
    status: 'Returned for corrections', step: 1, daysAgo: 8, accepted: 3,
    remarks: 'The marksheet photo is blurred. Please upload a clear copy, and check the yearly costs.',
    needsAnotherLook: { type: 'Last 3 Year Marksheets', note: 'The photo is blurred. Please upload a clear copy.' },
    history: [{ by: 'verifier', daysAgo: 5, stage: 'Document check', action: 'sent back', from: 'Submitted', to: 'Returned for corrections', comment: 'The marksheet photo is blurred. Please upload a clear copy, and check the yearly costs.' }],
  }, people);

  // 7. Not approved, with the reason
  await addApplication({
    login: mahesh, student: jiya, category: 'Scholarship', requested: 30000, course: 'Class 12 Commerce', institution: 'Shree Bharapar Vidyalaya',
    answers: { eduLevel: 'std9to12', currentStd: 12, lastResultPct: 62, totalExpenses: 60000, fatherMonthlyIncome: 200000 },
    status: 'Rejected', step: 2, daysAgo: 20, accepted: 'all',
    remarks: 'The family income is above the limit for a scholarship (Rule 15). You may apply for a loan instead.',
    history: [
      verifierApproved(18),
      { by: 'committee', daysAgo: 14, stage: 'Committee review', action: 'not approved', from: 'In Review', to: 'Rejected', comment: 'The family income is above the limit for a scholarship (Rule 15). You may apply for a loan instead.' },
    ],
  }, people);

  // Requests about data: one of each kind waiting, one answered, and one from Ada's own family (she cannot decide it)
  const request = async (login, kind, text, extra = {}) => PrivacyRequest.create({
    RequestID: await getNextSequence('privacyRequestId'), FamilyID: login.FamilyID, ByMemberID: login.MemberID, ByName: login.Name, Kind: kind, Text: text, ...extra,
  });
  await request(ramesh, 'complaint', 'Why can the committee see how many people live in our home? Please explain who sees our details.', { At: daysAgo(1) });
  const priyaLoan = await Application.findOne({ FamilyID: 'DEMO-F2', Category: 'Education Loan' });
  await request(sunita, 'correction', 'Priya\'s course fees were written as 3,00,000 but the college letter says 2,80,000. Please correct it.', { AppID: priyaLoan ? priyaLoan.AppID : null, At: daysAgo(2) });
  await request(mahesh, 'erasure', 'We do not want to use the portal any more. Please delete our family\'s data.', { At: daysAgo(3) });
  await request(sunita, 'complaint', 'I could not download our data on my phone.', {
    At: daysAgo(10), Status: 'Done', Reply: 'Fixed. Please try "Download our data" again on the Family Hub.', DecidedBy: staff.admin.MemberID, DecidedByName: staff.admin.Name, DecidedAt: daysAgo(8),
  });
  await request(staff.admin, 'complaint', 'Test request from the Administrator\'s own family.', { At: daysAgo(1) });

  // 8. Carl's own family's application: at the committee, but not in Carl's queue
  await addApplication({
    login: await Member.findOne({ MemberID: staff.committee.MemberID }), student: dev, category: 'Scholarship', course: 'Class 10', institution: 'Shree Bharapar Vidyalaya',
    answers: { eduLevel: 'std9to12', currentStd: 10, lastResultPct: 78, totalExpenses: 25000, fatherMonthlyIncome: 70000 },
    status: 'In Review', step: 2, daysAgo: 4, accepted: 'all', history: [verifierApproved(3)],
  }, people);
}

// ── Many applications, to see how the screens hold up with a full year's intake (--many, or --many=300) ──
// Made-up families "DEMO-B1", "DEMO-B2"…, each accepted, with one application per student, spread over every stage.
// The same run always makes the same data (a fixed random seed), and --remove takes it away with the rest of the demo.
const MANY = (() => {
  const arg = process.argv.find((a) => a === '--many' || a.startsWith('--many='));
  if (!arg) return 0;
  const n = parseInt(arg.split('=')[1], 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 1000) : 200;
})();

function seededRandom(seed) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

const BULK_SURNAMES = ['Kerai', 'Varsani', 'Hirani', 'Pindoria', 'Vekaria', 'Bhudia', 'Halai', 'Kanani', 'Ramani', 'Raghvani', 'Gorasia', 'Vaghjiani', 'Pokar', 'Dhanani', 'Patel', 'Gami', 'Rabadia', 'Senghani', 'Limbani', 'Bhanderi'];
const BULK_PARENTS = ['Ramji', 'Karsan', 'Naran', 'Shamji', 'Velji', 'Premji', 'Devraj', 'Kanji', 'Hasmukh', 'Jayesh', 'Dinesh', 'Mukesh', 'Haresh', 'Bharat', 'Vinod'];
const BULK_SONS = ['Aryan', 'Dhruv', 'Harsh', 'Jay', 'Karan', 'Meet', 'Neel', 'Om', 'Parth', 'Rahul', 'Smit', 'Tirth', 'Vatsal', 'Yug', 'Kishan', 'Hemal'];
const BULK_DAUGHTERS = ['Aditi', 'Bhumi', 'Disha', 'Esha', 'Hetal', 'Isha', 'Janvi', 'Khushi', 'Mansi', 'Nidhi', 'Pooja', 'Riddhi', 'Sneha', 'Tanvi', 'Vidhi', 'Zeel'];

// What a student studies, and the answers that go with it. `big` ones are usually above the approval limit.
const BULK_COURSES = [
  { course: (r) => `Class ${3 + Math.floor(r() * 6)}`, school: 'Shree Bharapar Primary School', category: 'Scholarship',
    answers: (r) => ({ eduLevel: 'std1to8', currentStd: 3 + Math.floor(r() * 6), totalExpenses: 6000 + Math.round(r() * 14) * 1000, fatherMonthlyIncome: 15000 + Math.round(r() * 30) * 1000 }) },
  { course: (r) => `Class ${9 + Math.floor(r() * 4)}`, school: 'Shree Bharapar Vidyalaya', category: 'Scholarship',
    answers: (r) => ({ eduLevel: 'std9to12', currentStd: 9 + Math.floor(r() * 4), lastResultPct: 55 + Math.round(r() * 40), totalExpenses: 15000 + Math.round(r() * 25) * 1000, fatherMonthlyIncome: 18000 + Math.round(r() * 40) * 1000, board: 'GSEB (Gujarat State Board)', resultStatus: 'known' }) },
  { course: () => 'B.Com', school: 'Lalan College, Bhuj', category: 'Scholarship',
    answers: (r) => ({ eduLevel: 'graduation', stream: 'commerce', lastResultPct: 55 + Math.round(r() * 35), totalExpenses: 30000 + Math.round(r() * 30) * 1000, fatherMonthlyIncome: 20000 + Math.round(r() * 40) * 1000, board: 'Kachchh University', courseYears: 3, resultStatus: 'known' }) },
  { course: () => 'B.Tech', school: 'Government Engineering College, Bhuj', category: 'Scholarship', big: true,
    answers: (r) => ({ eduLevel: 'graduation', stream: 'science', lastResultPct: 60 + Math.round(r() * 35), totalExpenses: 90000 + Math.round(r() * 60) * 1000, parentContrib: 20000, fatherMonthlyIncome: 30000 + Math.round(r() * 30) * 1000, board: 'GTU', streamDetail: 'Engineering (B.Tech, B.E.)', courseYears: 4, resultStatus: 'known', studyingRemote: r() < 0.4, hostelMonths: 10 }) },
  { course: () => 'MBA', school: 'Institute of Management, Ahmedabad', category: 'Loan', big: true,
    answers: (r) => ({ eduLevel: 'pg', lastResultPct: 60 + Math.round(r() * 30), totalExpenses: 200000 + Math.round(r() * 100) * 1000, fatherMonthlyIncome: 25000 + Math.round(r() * 40) * 1000, board: 'Gujarat University', streamDetail: 'MBA or PGDM', courseYears: 2, resultStatus: 'known' }) },
];

async function addMany(count, staff) {
  const r = seededRandom(20261124);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const people = { ...staff };
  const verifierApproved = (d) => ({ by: 'verifier', daysAgo: d, stage: 'Document check', action: 'approved', from: 'Submitted', to: 'In Review', comment: 'All documents checked.' });
  const committeeApproved = (d, amount) => ({ by: 'committee', daysAgo: d, stage: 'Committee review', action: 'approved', from: 'In Review', to: 'In Review', amount });
  // Some held by the staff who have room, so "With" and "Yours" have something to show
  const holders = [staff.verifier3, staff.verifier3, staff.trustee2];
  let made = 0;
  let family = 0;
  while (made < count) {
    family += 1;
    const familyId = `DEMO-B${family}`;
    const surname = pick(BULK_SURNAMES);
    const parent = `${pick(BULK_PARENTS)} ${surname}`;
    const login = await Member.create({
      MemberID: await getNextSequence('memberId'), Name: parent, Email: `bulk.${family}@demo.test`, FamilyID: familyId,
      Role: 'Member', IsDemo: true, DemoNote: 'One of the many made-up families (--many).',
    });
    await addPerson(familyId, { name: parent, relation: 'Self', dob: `${1965 + Math.floor(r() * 20)}-0${1 + Math.floor(r() * 9)}-1${Math.floor(r() * 9)}`, occupation: pick(['Shop owner', 'Business', 'Farming', 'Teacher']), income: 120000 + Math.round(r() * 60) * 10000, married: true });
    await Household.create({ FamilyID: familyId, RegisteredBy: login.MemberID, RegisteredByName: parent, Address: DEMO_ADDRESS, Status: 'Accepted',
      DecidedBy: staff.verifier.MemberID, DecidedByName: staff.verifier.Name, DecidedAt: daysAgo(60), RationCard: pick(['White', 'Yellow (APL)', 'Green (BPL)']), MemberCount: 4 });

    const students = 1 + Math.floor(r() * 4);
    for (let s = 0; s < students && made < count; s += 1) {
      const girl = r() < 0.5;
      const kind = pick(BULK_COURSES);
      const course = kind.course(r);
      const student = await addPerson(familyId, {
        name: `${pick(girl ? BULK_DAUGHTERS : BULK_SONS)} ${surname}`, relation: girl ? 'Daughter' : 'Son', gender: girl ? 'Female' : 'Male',
        dob: `${2004 + Math.floor(r() * 14)}-0${1 + Math.floor(r() * 9)}-2${Math.floor(r() * 8)}`, education: course, school: kind.school, occupation: 'Student',
      });
      const days = 1 + Math.floor(r() * 45);
      const roll = r();
      const spec = { login, student, category: kind.category, course, institution: kind.school, answers: kind.answers(r), daysAgo: days, handIn: 2 };
      if (roll < 0.45) {
        // With the Verifier: some untouched, some part checked, a few with a document that needs another look
        Object.assign(spec, { status: 'Submitted', step: 1, accepted: Math.floor(r() * 5) });
        if (r() < 0.1) spec.needsAnotherLook = { type: 'Income Certificate', note: 'The stamp cannot be read. Please upload a clearer copy.' };
      } else if (roll < 0.7) {
        Object.assign(spec, { status: 'In Review', step: 2, accepted: 'all', history: [verifierApproved(Math.max(0, days - 2))] });
      } else if (roll < 0.8 && kind.big) {
        Object.assign(spec, { status: 'In Review', step: 3, accepted: 'all', approvedFromAsked: true,
          history: [verifierApproved(Math.max(0, days - 2)), committeeApproved(Math.max(0, days - 4), null)] });
      } else if (roll < 0.92) {
        Object.assign(spec, { status: 'Approved', step: 4, accepted: 'all', approvedFromAsked: true, skippedFinancial: !kind.big,
          history: [verifierApproved(Math.max(0, days - 2)), committeeApproved(Math.max(0, days - 4), null)] });
      } else {
        Object.assign(spec, { status: 'Returned for corrections', step: 1, accepted: 1,
          history: [{ by: 'verifier', daysAgo: Math.max(0, days - 1), stage: 'Document check', action: 'sent back', from: 'Submitted', to: 'Returned for corrections', comment: 'Please upload a clear copy of the fee receipt.' }] });
      }
      if (spec.status !== 'Returned for corrections' && made % 23 === 5 && holders.length > 0) {
        const holder = holders.shift();
        // Only hold what that person's stage works on
        if ((holder.Role === 'Verifier' && spec.step === 1) || (holder.Role === 'Trustee' && spec.step >= 3)) { spec.heldBy = holder; spec.heldDaysAgo = 1; } else holders.unshift(holder);
      }
      const app = await addApplication(spec, people);
      // Approved amounts follow what was asked, as the committee would usually set them
      if (spec.approvedFromAsked) {
        const approved = app.AmountRequested;
        await Application.updateOne({ AppID: app.AppID }, {
          ApprovedAmount: approved,
          $set: { 'History.$[h].Amount': approved },
        }, { arrayFilters: [{ 'h.Stage': 'Committee review' }] });
      }
      made += 1;
    }
  }
  return { applications: made, families: family };
}

// Numbers are handed out by counters. If the counters are behind what is already saved (for example after data was
// copied in), the next number would clash, so move each one past the highest number in use. They only ever go up.
async function catchUpCounters() {
  const counters = mongoose.connection.collection('counters');
  const highest = async (model, field) => ((await model.findOne().sort({ [field]: -1 }).select(field)) || {})[field] || 0;
  for (const [name, model, field] of [
    ['appId', Application, 'AppID'], ['documentId', ApplicationDocument, 'DocID'],
    ['familyMemberId', FamilyMember, 'FamilyMemberID'], ['memberId', Member, 'MemberID'],
  ]) {
    await counters.updateOne({ _id: name }, { $max: { seq: await highest(model, field) } }, { upsert: true });
  }
}

(async () => {
  refuseIfUnsafe();
  await mongoose.connect(URI);
  await numbers.moveToSentOnly();
  const removed = await removeDemo();
  if (removed.applications > 0) console.log(`Removed the earlier demo data (${removed.applications} applications, ${removed.documents} documents).`);
  if (REMOVE_ONLY) {
    console.log('Demo data removed. Nothing else was touched.');
  } else {
    if (!storage.isConfigured()) {
      console.error('❌ Document storage is not set up (STORAGE_DRIVER), so the sample documents cannot be saved.');
      process.exit(1);
    }
    await catchUpCounters();
    await createDemo();
    if (MANY > 0) {
      const staff = Object.fromEntries((await Member.find({ IsDemo: true, Role: { $ne: 'Member' } })).map((m) => [m.Name, m]));
      const many = await addMany(MANY, {
        verifier: staff['Vera Verifier'], committee: staff['Carl Committee'], trustee: staff['Tara Trustee'],
        verifier3: staff['Vanita Verifier'], trustee2: staff['Tushar Trustee'],
      });
      console.log(`Added ${many.applications} more applications from ${many.families} more families (DEMO-B1 to DEMO-B${many.families}).`);
    }
    await numbers.ownSentNumbers(); // numbers of the demo families sent to the office are theirs (spec §4.1)
    const accounts = await Member.find({ IsDemo: true, FamilyID: { $not: /^DEMO-B/ } }).sort({ MemberID: 1 });
    console.log('\nDemo data is ready. Test accounts (sign in from the sign-in page when DEV_LOGIN=true):\n');
    for (const a of accounts) console.log(`  ${a.Name.padEnd(16)} ${(a.Role === 'Member' ? 'Family' : a.Role).padEnd(10)} ${a.FamilyID}`);
    console.log(`\nApproval limit for the demo: ₹${DEMO_APPROVAL_LIMIT.toLocaleString('en-IN')} (change it in the Admin tab).`);
    console.log('Run `npm run seed:demo` again any time to start the demo over, or `npm run seed:demo -- --remove` to remove it.\n');
  }
  await mongoose.disconnect();
})().catch((err) => { console.error(err); process.exit(1); });
