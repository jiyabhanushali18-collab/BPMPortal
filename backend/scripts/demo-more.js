// scripts/demo-more.js — The larger set of made-up test accounts and situations, added by seed-demo.js after its first
// ones. Test data only: every account is IsDemo, every family starts with "DEMO-" (the bulk ones with "DEMO-B", which the
// Test accounts box does not list), emails are @demo.test or @example.com, numbers are made up. Everything it needs comes
// in `c`, so it can be checked without a database (test/demoMore.test.js).
//
// Rules it follows: staff families are accepted; an email is verified by whoever entered it; a number is owned only by a
// family sent to the office (seed-demo.js does that last); loans stop at Approved (R26 is on hold).

const SHARED_NOTE = 'Made-up example for testing.';

module.exports = async function addMore(c) {
  const { Member, FamilyMember, Household, Application, PrivacyRequest, Notice, TeamMessage, getNextSequence,
    makeAccount, addPerson, createFamily, addApplication, setPaid, staff, daysAgo, home, emailKey, nextPhone, many } = c;
  const created = { accounts: 0, applications: 0 };
  const married = { MaritalStatus: 'Married', IsMarried: true };
  const verifierSays = (extra) => ({ ByMemberID: staff.vera.MemberID, ByName: staff.vera.Name, ...extra });

  // ── Small helpers ─────────────────────────────────────────────
  const member = async (key, name, group, note) => { created.accounts += 1; return makeAccount(name, 'Member', `DEMO-X-${key}`, group, note); };
  const self = (a, dob, extra = {}) => addPerson(a.FamilyID, { name: a.Name, relation: 'Self', dob, gender: extra.gender || 'Male',
    occupation: extra.occupation || 'Business', account: a, email: a.Email, verified: extra.verified !== false, set: extra.set || {} });
  const person = (a, p) => addPerson(a.FamilyID, { account: a, ...p });
  const kid = (a, name, dob, { level = '11th Std', course = 'Class 11', gender = 'Female', relation } = {}) => addPerson(a.FamilyID, {
    name, relation: relation || (gender === 'Female' ? 'Daughter' : 'Son'), dob, gender, occupation: 'Student', account: a,
    set: { Education: course, EducationLevel: level, SchoolCollege: 'Bharapar Test School', Board: 'Gujarat Board', Stream: 'Science', ResultStatus: 'Result known', LastResultPct: 78 },
  });
  const sent = async (a, status, o = {}) => {
    await createFamily(a, status, o);
    if (status === 'Pending') await Household.updateOne({ FamilyID: a.FamilyID }, { $set: { RegisteredAt: daysAgo(o.waiting ?? 3) } });
    if (status === 'Not accepted') {
      await Household.updateOne({ FamilyID: a.FamilyID }, { $set: { Reason: o.reason, DecidedBy: staff.vera.MemberID, DecidedByName: staff.vera.Name, DecidedAt: daysAgo(2) } });
    }
  };

  // ── Staff: more people to hand work to, and one whose own family is still waiting ──
  const staffAccount = async (key, name, role, note, status = 'Accepted') => {
    created.accounts += 1;
    const familyId = `DEMO-STAFF-${key.toUpperCase()}`;
    const a = await makeAccount(name, role, familyId, 'Staff', note, role === 'Admin' ? 'Portal administrator' : 'Office volunteer');
    const p = await addPerson(familyId, { name, relation: 'Self', dob: '1980-01-01', occupation: 'Salaried job', account: a, email: a.Email });
    await createFamily(a, status, { count: 1 });
    if (status === 'Accepted') await FamilyMember.updateOne({ FamilyMemberID: p.FamilyMemberID }, { $set: { MobileOwned: true } });
    return a;
  };
  const vanita = await staffAccount('vanita', 'Vanita Verifier', 'Verifier', 'A third Verifier with nothing held. Good for trying “Pass it to a colleague”.');
  const chetan = await staffAccount('chetan', 'Chetan Committee', 'Committee', 'Holds a Committee application that has been quiet for six days, so it is about to go back to the shared list.');
  const tushar = await staffAccount('tushar', 'Tushar Trustee', 'Trustee', 'A second Trustee / Treasurer with nothing held. Open one from the list and take it.');
  await staffAccount('sagar', 'Sagar Sevak', 'Committee', 'His own family has not been accepted yet. See what a staff member sees until a Verifier accepts it.', 'Pending');

  // ── Registration: families at every point, and the problems the Verifier looks for ──
  const g = 'Registration';
  const draftBasic = await member('draft-basic', 'Dev Rathi', g, 'Only you are listed so far. Add the rest of the family, then send it to the office.');
  await self(draftBasic, '1983-05-17');
  await sent(draftBasic, 'Draft', { count: 4 });

  const noConsent = await member('no-consent', 'Kinjal Thakkar', g, 'A child has no parent confirmation yet. Open the child and confirm you are the parent before sending.');
  await self(noConsent, '1986-09-09', { gender: 'Female' });
  await kid(noConsent, 'Yash Thakkar', '2014-03-12', { level: '7th Std', course: 'Class 7', gender: 'Male' }).then((k) => FamilyMember.updateOne({ FamilyMemberID: k.FamilyMemberID }, { $set: { GuardianConsent: null } }));
  await sent(noConsent, 'Draft', { count: 2 });

  const countOff = await member('count-off', 'Bhumi Trivedi', g, 'The family says 4 people but only 3 are listed. Fix the number or add the missing person before sending.');
  await self(countOff, '1981-11-23', { gender: 'Female' });
  await person(countOff, { name: 'Ketan Trivedi', relation: 'Spouse (Husband / Wife)', dob: '1979-01-30', set: married });
  await kid(countOff, 'Jhanvi Trivedi', '2011-08-05', { level: '9th Std', course: 'Class 9' });
  await sent(countOff, 'Draft', { count: 4 });

  const noEmail = await member('no-email', 'Jatin Solanki', g, 'Your spouse has no email yet. Add it, then verify it with the code before sending.');
  await self(noEmail, '1980-02-02');
  await person(noEmail, { name: 'Dipti Solanki', relation: 'Spouse (Husband / Wife)', dob: '1982-06-18', gender: 'Female', occupation: 'Homemaker', verified: false, set: { ...married, Email: '', EmailKey: '' } });
  await sent(noEmail, 'Draft', { count: 2 });

  const large = await member('large', 'Rekha Naik', g, 'A large household of eleven. Open it as the Verifier and check how a long list reads.');
  await self(large, '1975-04-04', { gender: 'Female' });
  await person(large, { name: 'Mohan Naik', relation: 'Spouse (Husband / Wife)', dob: '1973-12-20', set: married });
  await person(large, { name: 'Savitri Naik', relation: 'Mother', dob: '1950-03-03', gender: 'Female', occupation: 'Retired', set: { LifeStatus: 'Retired' } });
  await person(large, { name: 'Gopal Naik', relation: 'Father', dob: '1948-07-07', occupation: 'Retired', set: { LifeStatus: 'Retired' } });
  await person(large, { name: 'Anil Naik', relation: 'Brother', dob: '1978-09-09' });
  await person(large, { name: 'Sheela Naik', relation: 'Sister-in-law', dob: '1980-10-10', gender: 'Female', occupation: 'Homemaker', set: married });
  for (const [n, d, gen] of [['Pari Naik', '2005-02-14', 'Female'], ['Raj Naik', '2008-05-19', 'Male'], ['Tanu Naik', '2011-11-11', 'Female'], ['Kush Naik', '2013-01-01', 'Male'], ['Veer Naik', '2016-06-06', 'Male']]) {
    await kid(large, n, d, { gender: gen, level: d < '2007' ? 'Graduation - 1st year' : d < '2012' ? '9th Std' : '4th Std', course: d < '2007' ? 'B.Com' : 'School' });
  }
  await sent(large, 'Pending', { count: 11, waiting: 5 });

  const sharedPhone = await member('shared-phone', 'Sunil Barot', g, 'Your spouse uses your phone number. The Verifier sees it marked as a shared number.');
  const sunil = await self(sharedPhone, '1982-08-08');
  await person(sharedPhone, { name: 'Leena Barot', relation: 'Spouse (Husband / Wife)', dob: '1984-02-02', gender: 'Female', occupation: 'Homemaker', mobile: true, shared: true, set: { ...married, Mobile: sunil.Mobile } });
  await kid(sharedPhone, 'Hetvi Barot', '2012-07-07', { level: '8th Std', course: 'Class 8' });
  await sent(sharedPhone, 'Pending', { count: 3, waiting: 2 });

  const twoAddresses = await member('two-addresses', 'Hiral Kothari', g, 'The family has a temporary address, and one member lives at a different address from the home.');
  await self(twoAddresses, '1979-03-03', { gender: 'Female', set: { HasTempAddress: true, TempAddress: { House: '21, Rose Park', Street: 'Ring Road', Area: 'Navrangpura', Landmark: 'Near the bank', City: 'Ahmedabad', State: 'Gujarat', Pincode: '380009' } } });
  await kid(twoAddresses, 'Mahir Kothari', '2004-08-18', { gender: 'Male', level: 'Graduation - 2nd year', course: 'B.Sc', relation: 'Son' }).then((k) => FamilyMember.updateOne({ FamilyMemberID: k.FamilyMemberID },
    { $set: { SameAddress: false, Address: { House: 'Hostel 4', Street: 'University Road', Area: 'Vallabh Vidyanagar', Landmark: 'Hostel block', City: 'Anand', State: 'Gujarat', Pincode: '388120' } } }));
  await sent(twoAddresses, 'Pending', { count: 2, waiting: 4 });

  const widow = await member('widow', 'Anjana Vyas', g, 'A widow who heads the household, with her retired mother-in-law and a student. Check the retired and widowed answers.');
  await self(widow, '1972-01-15', { gender: 'Female', set: { MaritalStatus: 'Widowed', IsMarried: false } });
  await person(widow, { name: 'Kusum Vyas', relation: 'Mother-in-law', dob: '1945-05-05', gender: 'Female', occupation: 'Retired', set: { LifeStatus: 'Retired', MaritalStatus: 'Widowed' } });
  await kid(widow, 'Nidhi Vyas', '2007-10-10', { level: 'Graduation - 1st year', course: 'B.A.' });
  await sent(widow, 'Pending', { count: 3, waiting: 6 });

  const justTurned = await member('just-turned', 'Falguni Chauhan', g, 'A child has just turned 18, so now needs a phone number and an email. Find who is missing them.');
  await self(justTurned, '1978-12-12', { gender: 'Female' });
  const lad = await kid(justTurned, 'Bhargav Chauhan', '2008-12-01', { gender: 'Male', level: '12th Std', course: 'Class 12', relation: 'Son' });
  await FamilyMember.updateOne({ FamilyMemberID: lad.FamilyMemberID }, { $set: { Mobile: '', MobileShared: false, Email: '', EmailKey: '', EmailVerifiedAt: null } });
  await sent(justTurned, 'Pending', { count: 2, waiting: 1 });

  const notAccepted = await member('not-accepted', 'Dilip Makwana', g, 'The office did not accept this family and gave a reason. Fix it and send it again.');
  await self(notAccepted, '1976-06-06');
  await person(notAccepted, { name: 'Nayna Makwana', relation: 'Spouse (Husband / Wife)', dob: '1978-04-04', gender: 'Female', occupation: 'Homemaker', set: married });
  await sent(notAccepted, 'Not accepted', { count: 4, reason: 'You said four people live in the home but only two are listed. Please add the others, or change the number, then send it again.' });

  const committeeMember = await member('mandal-member', 'Kalpana Gohil', g, 'A Mandal member who holds a committee position. The Verifier can see the position and term.');
  await self(committeeMember, '1970-09-19', { gender: 'Female', set: { BpmMember: true, BpmLifetimeMember: true, BpmDepartment: 'Education', BpmCommittee: true, BpmPosition: 'Committee Member', BpmTerm: '2025-2028' } });
  await kid(committeeMember, 'Sarthak Gohil', '2009-03-03', { gender: 'Male', level: '10th Std', course: 'Class 10' });
  await sent(committeeMember, 'Pending', { count: 2, waiting: 7 });

  const corrected = await member('corrected', 'Nirav Dave', g, 'The office corrected a date of birth on the call. See the “office corrected” line in Recent changes.');
  await self(corrected, '1980-04-14');
  const dave = await kid(corrected, 'Mansi Dave', '2009-04-04', { level: '10th Std', course: 'Class 10' });
  await sent(corrected, 'Accepted', { count: 2 });
  await Household.updateOne({ FamilyID: corrected.FamilyID }, { $set: { Corrections: [{ PersonID: dave.FamilyMemberID, Person: dave.Name,
    Changes: [{ What: 'Date of birth', Old: '3 Apr 2009', New: '4 Apr 2009' }], Reason: 'Checked on the Aadhaar card', ...verifierSays({ At: daysAgo(2) }) }] } });
  await Notice.create({ MemberID: corrected.MemberID, FamilyID: corrected.FamilyID, Kind: 'details corrected', Detail: 'The office corrected Mansi’s date of birth.' });

  const alone = await member('alone', 'Yatri Oza', g, 'A family of one adult, already accepted.');
  await self(alone, '1990-10-10');
  await sent(alone, 'Accepted', { count: 1 });

  const threeGen = await member('three-generations', 'Harish Doshi', g, 'Three generations in one accepted home: grandparents, parents and children.');
  await self(threeGen, '1974-01-01');
  await person(threeGen, { name: 'Jaya Doshi', relation: 'Spouse (Husband / Wife)', dob: '1976-02-02', gender: 'Female', occupation: 'Homemaker', set: married });
  await person(threeGen, { name: 'Chandrakant Doshi', relation: 'Father', dob: '1946-03-03', occupation: 'Retired', set: { LifeStatus: 'Retired' } });
  await person(threeGen, { name: 'Pushpa Doshi', relation: 'Mother', dob: '1949-04-04', gender: 'Female', occupation: 'Retired', set: { LifeStatus: 'Retired' } });
  await kid(threeGen, 'Esha Doshi', '2008-06-06', { level: '11th Std', course: 'Class 11' });
  await kid(threeGen, 'Rudra Doshi', '2013-09-09', { gender: 'Male', level: '5th Std', course: 'Class 5' });
  await sent(threeGen, 'Accepted', { count: 6 });

  // ── Joining a family, and starting one that must be closed ──
  const j = 'Joining';
  // A member who joined by verified email and applies for their own child
  const hari = await member('joined-head', 'Hari Dholakia', j, 'The head of a family that Jaya joined. Add or change people, and see her join in Recent changes.');
  await self(hari, '1979-07-07');
  const jaya = await member('joined', 'Jaya Dholakia', j, 'Joined Hari’s family by verified email. Apply for your own child.');
  await Member.updateOne({ MemberID: jaya.MemberID }, { $set: { FamilyID: hari.FamilyID, JoinedByEmailAt: daysAgo(10) } });
  jaya.FamilyID = hari.FamilyID;
  await addPerson(hari.FamilyID, { name: 'Jaya Dholakia', relation: 'Spouse (Husband / Wife)', dob: '1981-09-09', gender: 'Female', occupation: 'Homemaker', account: hari, email: jaya.Email, set: { ...married, AccountID: jaya.MemberID } });
  const dholakiaKid = await kid(hari, 'Zoya Dholakia', '2009-05-25', { level: '10th Std', course: 'Class 10' });
  await sent(hari, 'Accepted', { count: 3 });
  await apply(jaya, dholakiaKid, 'hs', 'doc', { days: 3 });

  // An email that two families have verified: the office has to sort it out
  const twiceA = await member('twice-a', 'Bipin Karia', j, 'Adds Vimal Twice with an email another family has also verified.');
  await self(twiceA, '1977-03-03');
  await person(twiceA, { name: 'Vimal Twice', relation: 'Brother', dob: '1981-01-01', email: 'vimal.twice@demo.test' });
  await sent(twiceA, 'Accepted', { count: 2 });
  const twiceB = await member('twice-b', 'Charu Karia', j, 'Also adds Vimal Twice with the same verified email.');
  await self(twiceB, '1978-04-04', { gender: 'Female' });
  await person(twiceB, { name: 'Vimal Twice', relation: 'Cousin', dob: '1981-01-01', email: 'vimal.twice@demo.test' });
  await sent(twiceB, 'Accepted', { count: 2 });
  const twice = await member('twice', 'Vimal Twice', j, 'Empty account. Two families verified your email, so you are told to contact the office.');
  await Member.updateOne({ MemberID: twice.MemberID }, { $set: { Email: 'vimal.twice@demo.test', EmailKey: emailKey('vimal.twice@demo.test') } });

  // Two adults sharing one verified mailbox: the account joins the family without being linked to either
  const mailbox = await member('shared-mailbox', 'Mehul Zaveri', j, 'Two adults here share one email. Zeel signs in with it and joins the family without being linked to either person.');
  await self(mailbox, '1980-08-08');
  await person(mailbox, { name: 'Bina Zaveri', relation: 'Spouse (Husband / Wife)', dob: '1982-02-02', gender: 'Female', occupation: 'Homemaker', email: 'zaveri.family@demo.test', set: married });
  await person(mailbox, { name: 'Nitin Zaveri', relation: 'Brother', dob: '1985-05-05', email: 'zaveri.family@demo.test' });
  await sent(mailbox, 'Accepted', { count: 3 });
  const zeel = await member('zeel', 'Zeel Zaveri', j, 'Empty account whose email is shared by two adults in a family. Join it.');
  await Member.updateOne({ MemberID: zeel.MemberID }, { $set: { Email: 'zaveri.family@demo.test', EmailKey: emailKey('zaveri.family@demo.test') } });

  // Someone nobody has added: only the hint
  await member('nobody', 'Neel Nobody', j, 'Empty account that no family has added. You only see what to ask your family.');

  // A family started by mistake, closed when the real family verifies the email
  const qadir = await member('closer', 'Qadir Hosting', j, 'Your family added Pooja, but her email is not verified. Verify it with the on-screen code: the family she started herself is closed.');
  await self(qadir, '1976-12-12');
  await person(qadir, { name: 'Pooja Starter', relation: 'Sister', dob: '1984-04-24', gender: 'Female', email: 'pooja.starter@demo.test', verified: false });
  await sent(qadir, 'Accepted', { count: 2 });
  const pooja = await member('starter', 'Pooja Starter', j, 'Started her own family by mistake, never sent. Qadir’s family verifying your email closes it.');
  await self(pooja, '1984-04-24', { gender: 'Female', verified: false });
  await kid(pooja, 'Riya Starter', '2016-02-02', { level: '3rd Std', course: 'Class 3' });
  await sent(pooja, 'Draft', { count: 2 });
  await Member.updateOne({ MemberID: pooja.MemberID }, { $set: { Email: 'pooja.starter@demo.test', EmailKey: emailKey('pooja.starter@demo.test') } });

  // ── The same person in two families ──
  const sp = 'Same person';
  const binaA = await member('cousins-a', 'Bina Mistry', sp, 'Accepted family. Five students here also appear, a little differently, in Reena Mistry’s family.');
  await self(binaA, '1980-01-01', { gender: 'Female' });
  const cousins = {};
  for (const [key, name, dob] of [['swapped', 'Rohan Mistry', '2009-04-03'], ['year', 'Tanvi Mistry', '2008-09-21'], ['near', 'Jiya Ramesh Mistry', '2010-02-10'], ['spelling', 'Hetal Mistry', '2009-01-15'], ['twin', 'Jay Mistry', '2011-07-07']]) {
    cousins[key] = await kid(binaA, name, dob, { gender: key === 'swapped' || key === 'twin' ? 'Male' : 'Female', level: '9th Std', course: 'Class 9' });
  }
  await sent(binaA, 'Accepted', { count: 6 });
  await apply(binaA, cousins.swapped, 'hs', 'committee', { days: 6 });
  const reena = await member('cousins-b', 'Reena Mistry', sp, 'Waiting to be accepted. Each student matches one in Bina’s family: day and month swapped, a year apart, born within 4 months, spelled differently, and twins.');
  await self(reena, '1981-02-02', { gender: 'Female' });
  for (const [name, dob, gender] of [['Rohan Mistry', '2009-03-04', 'Male'], ['Tanvi Mistry', '2009-09-21', 'Female'], ['Jiya Ramesh Mistry', '2010-05-25', 'Female'], ['Hetel Mistry', '2009-01-15', 'Female'], ['Jai Mistry', '2011-07-07', 'Male']]) {
    await kid(reena, name, dob, { gender, level: '9th Std', course: 'Class 9' });
  }
  await sent(reena, 'Pending', { count: 6, waiting: 4 });

  const dineshA = await member('adult-a', 'Dinesh Parekh', sp, 'Accepted. An adult with your name and birthday is also listed in Kamal Parekh’s family.');
  await self(dineshA, '1985-03-02');
  await sent(dineshA, 'Accepted', { count: 1 });
  const kamal = await member('adult-b', 'Kamal Parekh', sp, 'Waiting to be accepted. Your brother Dinesh may be the same adult who heads another family.');
  await self(kamal, '1983-06-06');
  await person(kamal, { name: 'Dinesh Parekh', relation: 'Brother', dob: '1985-03-02' });
  await sent(kamal, 'Pending', { count: 2, waiting: 3 });

  // Already decided: the same person (held in one family), and two different people
  const sapna = await member('held-kept', 'Sapna Vaidya', sp, 'The office decided Parth belongs to your family. See “Already checked”, and try Undo as the Verifier.');
  await self(sapna, '1979-05-05', { gender: 'Female' });
  const parthKept = await kid(sapna, 'Parth Vaidya', '2010-01-20', { gender: 'Male', level: '9th Std', course: 'Class 9' });
  await sent(sapna, 'Accepted', { count: 2 });
  const tarun = await member('held-wrong', 'Tarun Vaidya', sp, 'The office found Parth is registered in another family. Nothing can be approved or paid for him here; the application waits.');
  await self(tarun, '1978-03-03');
  const parthHeld = await kid(tarun, 'Parth Vaidya', '2010-01-20', { gender: 'Male', level: '9th Std', course: 'Class 9' });
  await sent(tarun, 'Accepted', { count: 2 });
  const heldApp = await apply(tarun, parthHeld, 'hs', 'committee', { days: 5 });
  const check = (other, same, kept) => ({ OtherID: other, Same: same, Kept: kept, ...verifierSays({ At: daysAgo(2) }) });
  await FamilyMember.updateOne({ FamilyMemberID: parthHeld.FamilyMemberID }, { $set: { HeldAsDuplicate: daysAgo(2), SameAs: [parthKept.FamilyMemberID], SameChecks: [check(parthKept.FamilyMemberID, true, false)] } });
  await FamilyMember.updateOne({ FamilyMemberID: parthKept.FamilyMemberID }, { $set: { SameAs: [parthHeld.FamilyMemberID], SameChecks: [check(parthHeld.FamilyMemberID, true, true)] } });
  if (heldApp) created.heldApp = heldApp.AppID;

  const lata = await member('different-a', 'Lata Joshi', sp, 'The office checked that Om in your family and Om in Mukesh Joshi’s family are different people. Try Undo as the Verifier.');
  await self(lata, '1980-02-02', { gender: 'Female' });
  const omA = await kid(lata, 'Om Joshi', '2010-03-03', { gender: 'Male', level: '9th Std', course: 'Class 9' });
  await sent(lata, 'Accepted', { count: 2 });
  const mukesh = await member('different-b', 'Mukesh Joshi', sp, 'The other Om Joshi: a different boy with the same name and birthday. Already checked.');
  await self(mukesh, '1979-04-04');
  const omB = await kid(mukesh, 'Om Joshi', '2010-03-03', { gender: 'Male', level: '9th Std', course: 'Class 9' });
  await sent(mukesh, 'Accepted', { count: 2 });
  await FamilyMember.updateOne({ FamilyMemberID: omA.FamilyMemberID }, { $set: { NotSameAs: [omB.FamilyMemberID], SameChecks: [check(omB.FamilyMemberID, false, null)] } });
  await FamilyMember.updateOne({ FamilyMemberID: omB.FamilyMemberID }, { $set: { NotSameAs: [omA.FamilyMemberID], SameChecks: [check(omA.FamilyMemberID, false, null)] } });

  // ── Scholarships and loans, at every stage and every level ──
  const sc = 'Scholarships';
  const school = await member('school', 'Chirag Bhatt', sc, 'Class 1 to 8 scholarships: one at Document check and one with the Committee, for two children.');
  await self(school, '1981-01-01');
  const aarav = await kid(school, 'Aarav Bhatt', '2016-05-01', { gender: 'Male', level: '5th Std', course: 'Class 5' });
  const ananya = await kid(school, 'Ananya Bhatt', '2013-09-01', { level: '8th Std', course: 'Class 8' });
  await sent(school, 'Accepted', { count: 3 });
  await apply(school, aarav, 'std5small', 'doc', { days: 2 });
  await apply(school, ananya, 'std8', 'committee', { days: 6 });

  const college = await member('college', 'Dolly Menon', sc, 'Graduation scholarships: Document check, waiting for payment, and one where the Committee recommended less than was asked.');
  await self(college, '1978-02-02', { gender: 'Female' });
  const kabir = await kid(college, 'Kabir Menon', '2005-06-01', { gender: 'Male', level: 'Graduation - 2nd year', course: 'B.Com' });
  const diya = await kid(college, 'Diya Menon', '2004-03-01', { level: 'Graduation - 3rd year', course: 'B.Sc' });
  const aisha = await kid(college, 'Aisha Menon', '2003-11-01', { level: 'Graduation - 3rd year', course: 'B.A.' });
  await sent(college, 'Accepted', { count: 4 });
  await apply(college, kabir, 'grad', 'doc', { days: 1 });
  await apply(college, diya, 'grad', 'waiting', { days: 14 });
  await apply(college, aisha, 'gradBig', 'lessThanAsked', { days: 9 });

  const both = await member('both', 'Ela Fernandes', sc, 'One student with a paid scholarship and a loan with the Committee in the same year.');
  await self(both, '1976-03-03', { gender: 'Female' });
  const noah = await kid(both, 'Noah Fernandes', '2001-02-01', { gender: 'Male', level: 'Masters - 1st year', course: 'MBA' });
  await sent(both, 'Accepted', { count: 2 });
  await apply(both, noah, 'pgScholarship', 'paid', { days: 30 });
  await apply(both, noah, 'pgLoan', 'committee', { days: 4 });

  const resent = await member('resent', 'Gaurav Sheth', sc, 'Sent back once, corrected by the family, and sent in again.');
  await self(resent, '1980-05-05');
  const resentKid = await kid(resent, 'Mitali Sheth', '2008-02-02', { level: '11th Std', course: 'Class 11' });
  await sent(resent, 'Accepted', { count: 2 });
  await apply(resent, resentKid, 'hs', 'resent', { days: 8 });

  const many2 = await member('many-students', 'Pranav Kansara', sc, 'Four students, four situations: not approved, withdrawn, part paid and paid in full.');
  await self(many2, '1975-05-05');
  const k1 = await kid(many2, 'Aditi Kansara', '2009-01-01', { level: '10th Std', course: 'Class 10' });
  const k2 = await kid(many2, 'Bhavin Kansara', '2010-02-02', { gender: 'Male', level: '9th Std', course: 'Class 9' });
  const k3 = await kid(many2, 'Charvi Kansara', '2011-03-03', { level: '8th Std', course: 'Class 8' });
  const k4 = await kid(many2, 'Dhruv Kansara', '2012-04-04', { gender: 'Male', level: '7th Std', course: 'Class 7' });
  await sent(many2, 'Accepted', { count: 5 });
  await apply(many2, k1, 'hs', 'rejected', { days: 12 });
  await apply(many2, k2, 'hs', 'withdrawn', { days: 10 });
  await apply(many2, k3, 'std8', 'part', { days: 20 });
  await apply(many2, k4, 'std5small', 'paid', { days: 25 });

  const needsLook = await member('needs-look', 'Heena Lakhani', sc, 'A document is marked “Needs another look”. Upload it again and send the corrections.');
  await self(needsLook, '1982-02-02', { gender: 'Female' });
  const heenaKid = await kid(needsLook, 'Ishaan Lakhani', '2009-09-09', { gender: 'Male', level: '10th Std', course: 'Class 10' });
  await sent(needsLook, 'Accepted', { count: 2 });
  await apply(needsLook, heenaKid, 'hs', 'returned', { days: 4, needsLook: true });

  const financial = await member('financial', 'Ishwar Gadhia', sc, 'Two over-limit scholarships waiting for the Trustee / Treasurer, and one just under the limit.');
  await self(financial, '1974-04-04');
  const g1 = await kid(financial, 'Janvi Gadhia', '2007-01-01', { level: 'Graduation - 1st year', course: 'B.Tech' });
  const g2 = await kid(financial, 'Kunal Gadhia', '2008-02-02', { gender: 'Male', level: '12th Std', course: 'Class 12' });
  const g3 = await kid(financial, 'Lipi Gadhia', '2009-03-03', { level: '10th Std', course: 'Class 10' });
  await sent(financial, 'Accepted', { count: 4 });
  await apply(financial, g1, 'gradBig', 'financial', { days: 10 });
  await apply(financial, g2, 'hsBig', 'financial', { days: 8 });
  await apply(financial, g3, 'hs', 'waiting', { days: 6 });

  const ln = 'Loans';
  const loanDesk = await member('loan-desk', 'Manoj Rupani', ln, 'A loan waiting for the Trustee and a smaller loan approved and waiting. Loans stop at Approved: the offer step is on hold.');
  await self(loanDesk, '1972-02-02');
  const l1 = await kid(loanDesk, 'Nisha Rupani', '2001-05-05', { level: 'Masters - 1st year', course: 'MBA' });
  const l2 = await kid(loanDesk, 'Omkar Rupani', '2000-06-06', { gender: 'Male', level: 'Masters - 2nd year', course: 'M.Tech' });
  const l3 = await kid(loanDesk, 'Payal Rupani', '2002-07-07', { level: 'Masters - 1st year', course: 'M.Com' });
  await sent(loanDesk, 'Accepted', { count: 4 });
  await apply(loanDesk, l1, 'pgLoan', 'financial', { days: 12 });
  await apply(loanDesk, l2, 'pgSmallLoan', 'waiting', { days: 18 });
  await apply(loanDesk, l3, 'pgLoan', 'returned', { days: 3 });

  // ── The office desk: held work, data requests, bell messages, team chat ──
  const quiet = (app, holder, daysQuiet, warned = false) => Application.updateOne({ AppID: app.AppID }, { $set: {
    HeldBy: holder.MemberID, HeldByName: holder.Name, HeldSince: daysAgo(daysQuiet + 1), HeldActiveAt: daysAgo(daysQuiet), ReleaseWarnedAt: warned ? daysAgo(1) : null } });
  const heldA = await Application.findOne({ FamilyID: school.FamilyID, StudentID: aarav.FamilyMemberID });
  const heldB = await Application.findOne({ FamilyID: school.FamilyID, StudentID: ananya.FamilyMemberID });
  if (heldA) await quiet(heldA, staff.vikram, 6, true); // Vikram has not touched it for six days
  if (heldB) await quiet(heldB, chetan, 6);
  const heldC = await Application.findOne({ FamilyID: college.FamilyID, StudentID: kabir.FamilyMemberID });
  if (heldC) await quiet(heldC, vanita, 0); // held and active today

  const ask = async (family, by, kind, text, extra = {}) => PrivacyRequest.create({ RequestID: await getNextSequence('privacyRequestId'), FamilyID: family.FamilyID,
    ByMemberID: by.MemberID, ByName: by.Name, Kind: kind, Text: text, At: daysAgo(extra.days ?? 2), ...extra.rest });
  const sheth = await Application.findOne({ FamilyID: resent.FamilyID });
  await ask(resent, resent, 'correction', 'The student’s date of birth is wrong on her application. Please correct it.', { rest: { AppID: sheth?.AppID ?? null } });
  await ask(alone, alone, 'erasure', 'Please delete our family’s details. We no longer want to use the portal.', { days: 1 });
  await ask(notAccepted, notAccepted, 'complaint', 'We were not told why the family was not accepted. Please explain.', { days: 3 });
  await ask(corrected, corrected, 'correction', 'Please correct the spelling of our surname.', { days: 12, rest: { Status: 'Done', Reply: 'Corrected. Please check the Family Hub.', DecidedBy: staff.ada.MemberID, DecidedByName: staff.ada.Name, DecidedAt: daysAgo(10) } });

  // Messages in the bell, some unread
  const bell = async (account, kind, app, detail = '') => Notice.create({ MemberID: account.MemberID, FamilyID: account.FamilyID, AppID: app?.AppID ?? null,
    AppUID: app?.AppUID || '', StudentName: app?.ApplicantName || '', Kind: kind, Detail: detail, At: daysAgo(1) });
  const collegeApp = await Application.findOne({ FamilyID: college.FamilyID, StudentID: diya.FamilyMemberID });
  const returnedApp = await Application.findOne({ FamilyID: needsLook.FamilyID });
  const rejectedApp = await Application.findOne({ FamilyID: many2.FamilyID, StudentID: k1.FamilyMemberID });
  if (collegeApp) await bell(college, 'approved', collegeApp);
  if (returnedApp) await bell(needsLook, 'returned', returnedApp);
  if (rejectedApp) await bell(many2, 'not approved', rejectedApp);
  await bell(notAccepted, 'family not accepted', null);
  await bell(hari, 'family member joined', null, 'Jaya Dholakia');

  // The staff Team chat, with a mention and a reply
  const say = async (by, role, text, extra = {}) => TeamMessage.create({ MessageID: await getNextSequence('TeamMessage'), ByMemberID: by.MemberID, ByName: by.Name,
    ByRole: role, Text: text, Mentions: extra.mentions || [], ReplyTo: extra.replyTo ?? null, At: daysAgo(extra.days ?? 1) });
  const first = await say(staff.vera, 'Verifier', `Good morning. Three families are waiting, and one has a possible same person. @Vikram Verifier could you take a look?`, { mentions: [staff.vikram.MemberID], days: 2 });
  await say(staff.vikram, 'Verifier', 'Yes, I will take the Mistry families after lunch.', { mentions: [staff.vera.MemberID], replyTo: first.MessageID, days: 2 });
  await say(staff.carl, 'Committee', 'Two applications are waiting for the Trustee. @Tara Trustee please check the over-limit ones.', { mentions: [staff.tara.MemberID], days: 1 });
  await say(tushar, 'Trustee', 'I can take the loan waiting for approval.', { days: 1 });
  await say(staff.ada, 'Admin', 'A family asked for its data to be deleted. I will answer it today.', { days: 0 });

  // ── Many more families, only to fill the lists (not shown in the Test accounts box) ──
  const firsts = ['Aman', 'Bela', 'Chetna', 'Darshan', 'Esha', 'Falak', 'Gopi', 'Hemal', 'Ila', 'Jignesh', 'Kajal', 'Lalit', 'Meera', 'Nilesh', 'Opal', 'Parul', 'Quincy', 'Rajan', 'Sejal', 'Tejas'];
  const lasts = ['Shukla', 'Bhimani', 'Gandhi', 'Haria', 'Jani', 'Kotak', 'Lodha', 'Modi', 'Nandu', 'Pujara', 'Raja', 'Sanghvi', 'Thakar', 'Udeshi', 'Vira'];
  const kidFirsts = ['Aarna', 'Bhavya', 'Charu', 'Dev', 'Eva', 'Farhan', 'Gauri', 'Harsh', 'Isha', 'Jash', 'Krisha', 'Laksh', 'Mihir', 'Nandini', 'Ojas', 'Pranjal', 'Rhea', 'Sanya', 'Tisha', 'Utsav',
    'Vedant', 'Wriddhi', 'Yuvraj', 'Zaina', 'Advait', 'Binita', 'Chaitya', 'Dhara', 'Eshan', 'Fenil', 'Garv', 'Heer', 'Inaya', 'Jinal', 'Karan', 'Lavya', 'Mehek', 'Naman', 'Oviya', 'Parth'];
  const stages = ['doc', 'committee', 'financial', 'waiting', 'paid', 'rejected', 'returned', 'part'];
  const kinds = ['hs', 'hsBig', 'grad', 'std8', 'std5small', 'gradBig'];
  // Names are made of letters only and never repeat (an email is made from the name), so no two families look alike
  for (let i = 1; i <= many; i += 1) {
    const last = lasts[Math.floor((i - 1) / firsts.length) % lasts.length];
    created.accounts += 1;
    const a = await makeAccount(`${firsts[(i - 1) % firsts.length]} ${last}`, 'Member', `DEMO-B${String(i).padStart(3, '0')}`, 'Bulk', 'One of the many extra families that only fill the lists.');
    await addPerson(a.FamilyID, { name: a.Name, relation: 'Self', dob: '1978-01-01', account: a, email: a.Email });
    const students = [];
    for (let s = 0; s < 2; s += 1) {
      const dob = new Date(Date.UTC(2009 + s, 0, 1 + ((i * 3 + s * 11) % 300))).toISOString().slice(0, 10);
      students.push(await kid(a, `${kidFirsts[(2 * (i - 1) + s) % kidFirsts.length]} ${last}`, dob, { level: '10th Std', course: 'Class 10' }));
    }
    await sent(a, 'Accepted', { count: 3 });
    for (let n = 0; n < 3; n += 1) {
      await apply(a, students[n % 2], kinds[(i + n) % kinds.length], stages[(i * 3 + n) % stages.length], { days: 2 + ((i * 5 + n * 3) % 40), light: true });
    }
  }

  // ── What an application at each stage looks like (kept at the end so the helpers above can use it) ──
  function KIND(kind) {
    return ({
      std5small: { level: 'std1to8', expenses: 15000, parent: 5000 },
      std8: { level: 'std1to8', expenses: 40000, parent: 10000 },
      hs: { level: 'std9to12', expenses: 40000, parent: 10000 },
      hsBig: { level: 'std9to12', expenses: 100000, parent: 25000 },
      grad: { level: 'graduation', expenses: 80000, parent: 20000 },
      gradBig: { level: 'graduation', expenses: 150000, parent: 30000 },
      pgLoan: { level: 'pg', category: 'Loan', expenses: 300000, parent: 100000, requested: 200000 },
      pgSmallLoan: { level: 'pg', category: 'Loan', expenses: 50000, parent: 10000, requested: 40000 },
      pgScholarship: { level: 'pg', expenses: 300000, parent: 100000 },
    })[kind];
  }

  // `stage`: doc, committee, financial (over the limit, waiting for the Trustee), waiting (approved, waiting for payment),
  // paid, part, returned, rejected, withdrawn, lessThanAsked, resent
  async function apply(account, student, kind, stage, { days = 5, needsLook = false, light = false } = {}) {
    const k = KIND(kind);
    const at = (d) => daysAgo(Math.max(0, days - d));
    const by = (who, role, stageName, action, to, d, extra = {}) => ({ At: at(d), By: who.Name, ByMemberID: who.MemberID, ByRole: role, Stage: stageName, Action: action, From: extra.from || '', To: to, ...extra.more });
    const verified = by(staff.vera, 'Verifier', 'Document check', 'approved', 'In Review', 1, { from: 'Submitted' });
    const plan = {
      doc: { status: 'Submitted', step: 1 },
      committee: { status: 'In Review', step: 2 },
      financial: { status: 'In Review', step: 3 },
      lessThanAsked: { status: 'In Review', step: 3 },
      waiting: { status: 'Approved', step: 4 },
      paid: { status: 'Approved', step: 4 },
      part: { status: 'Approved', step: 4 },
      returned: { status: 'Returned for corrections', step: 1, remarks: 'Please upload a clearer copy of the marksheet.' },
      resent: { status: 'Submitted', step: 1 },
      rejected: { status: 'Rejected', step: 2, remarks: 'Not approved after committee review in this made-up case. The family can read this reason.' },
      withdrawn: { status: 'Withdrawn', step: 2, remarks: 'Withdrawn by the family.' },
    }[stage];
    const app = await addApplication({ account, student, category: k.category === 'Loan' ? 'Loan' : 'Scholarship', level: k.level, expenses: k.expenses, parent: k.parent,
      requested: k.requested, days, needsLook, light, ...plan });
    created.applications += 1;
    const amount = app.AmountRequested || 0;
    const approve = (ratio) => { app.ApprovedAmount = Math.round(amount * ratio); };
    if (['committee', 'financial', 'lessThanAsked', 'waiting', 'paid', 'part', 'rejected'].includes(stage)) app.History.push(verified);
    if (stage === 'financial') { approve(1); app.History.push(by(staff.carl, 'Committee', 'Committee review', 'approved', 'In Review', 3, { from: 'In Review', more: { Amount: app.ApprovedAmount, Comment: 'Over the approval limit; sent to the Trustee.' } })); }
    if (stage === 'lessThanAsked') { approve(0.6); app.History.push(by(staff.carl, 'Committee', 'Committee review', 'approved', 'In Review', 3, { from: 'In Review', more: { Amount: app.ApprovedAmount, Comment: 'Approved less than asked: only part of the costs are eligible.' } })); }
    if (['waiting', 'paid', 'part'].includes(stage)) { approve(1); app.History.push(by(staff.carl, 'Committee', 'Committee review', 'approved', 'Approved', 3, { from: 'In Review', more: { Amount: app.ApprovedAmount } })); }
    if (stage === 'returned') app.History.push(by(staff.vera, 'Verifier', 'Document check', 'sent back', 'Returned for corrections', 2, { from: 'Submitted', more: { Comment: 'Please upload a clearer copy of the marksheet.' } }));
    if (stage === 'resent') {
      app.History.push(by(staff.vera, 'Verifier', 'Document check', 'sent back', 'Returned for corrections', 2, { from: 'Submitted', more: { Comment: 'The yearly costs do not add up. Please check them.' } }));
      app.History.push(by(account, 'Family', 'Submitted', 'sent in again', 'Submitted', 5, { from: 'Returned for corrections' }));
    }
    if (stage === 'rejected') app.History.push(by(staff.carl, 'Committee', 'Committee review', 'not approved', 'Rejected', 3, { from: 'In Review', more: { Comment: app.Remarks } }));
    if (stage === 'withdrawn') app.History.push(by(account, 'Family', 'Family', 'withdrawn', 'Withdrawn', 3, { from: 'Submitted', more: { Comment: 'Changed plans.' } }));
    await app.save();
    if (stage === 'paid') await setPaid(app, app.ApprovedAmount, staff.tara);
    if (stage === 'part') await setPaid(app, Math.round(app.ApprovedAmount * 0.4), staff.tara);
    return app;
  }

  void SHARED_NOTE; void home; void nextPhone; void FamilyMember; void created;
  return created;
};
