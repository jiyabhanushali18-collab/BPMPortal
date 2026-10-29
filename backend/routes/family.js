// routes/family.js — MongoDB / Mongoose Version
// A signed-in user can only see and change their own household (req.user.familyId).
// Anyone in the household can add, edit and remove its members, within the rules below.
const express = require('express');
const router  = express.Router();
const { FamilyMember, Application, Household, Member, getNextSequence } = require('../models');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// What can be chosen. Keep the relations in step with the list in the Add member form.
const RELATIONS = [
  'Self', 'Spouse (Husband / Wife)', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister',
  'Grandfather', 'Grandmother', 'Grandson', 'Granddaughter', 'Daughter-in-law', 'Other Dependent',
];
const GENDERS = ['Male', 'Female', 'Other'];
// Keep these lists in step with frontend/src/utils/education.js (spec section 4.2)
const EDUCATION_LEVELS = ['No schooling', 'Std 1 to 4', 'Std 5 to 7', 'Std 8', 'Std 9 to 10', 'Std 11 to 12', 'Diploma or ITI', 'Graduation', 'Post-graduation', 'Doctorate'];
const OCCUPATIONS = ['Student', 'Salaried job', 'Business', 'Farming', 'Daily wage or labour', 'Homemaker', 'Retired', 'Not working'];
const EARNERS = ['Salaried job', 'Business', 'Farming', 'Daily wage or labour', 'Retired'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
// Applications that are still going: a person with one of these cannot be removed
const OPEN_STATUSES = ['Submitted', 'In Review', 'Returned for corrections', 'Approved'];

const CHILD_RELATIONS = ['Son', 'Daughter', 'Grandson', 'Granddaughter'];
const MOBILE = /^[6-9]\d{9}$/;
const PINCODE = /^\d{6}$/;

// 18 or over by date of birth; with no date of birth, by relation (a son or daughter is taken as a child)
function isAdult(dob, relation) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || '');
  if (!match) return !CHILD_RELATIONS.includes(relation);
  const today = new Date();
  let age = today.getFullYear() - +match[1];
  if (today.getMonth() + 1 < +match[2] || (today.getMonth() + 1 === +match[2] && today.getDate() < +match[3])) age -= 1;
  return age >= 18;
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isSelf = (relation) => /^self/i.test(relation || '');

// Check what was sent and tidy it up. `currentRelation` lets an older saved relation stay as it is when someone is edited.
function cleanDetails(body, currentRelation = null) {
  const name = text(body.name, 100);
  if (!name) return { error: 'Please enter a name.' };

  const relation = typeof body.relation === 'string' ? body.relation : '';
  if (!RELATIONS.includes(relation) && relation !== currentRelation) {
    return { error: 'Please choose a relation from the list.' };
  }

  const gender = body.gender || 'Male';
  if (!GENDERS.includes(gender)) return { error: 'Please choose Male, Female or Other.' };

  const bloodGroup = body.bloodGroup || '';
  if (bloodGroup && !BLOOD_GROUPS.includes(bloodGroup)) return { error: 'Please choose a blood group from the list.' };

  let dob = '';
  if (body.dob) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(body.dob));
    const date = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
    if (!date || Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1900) return { error: 'Please enter a valid date of birth.' };
    if (date.getTime() > Date.now()) return { error: 'The date of birth cannot be in the future.' };
    dob = `${match[1]}-${match[2]}-${match[3]}`;
  }

  const educationLevel = typeof body.educationLevel === 'string' ? body.educationLevel : '';
  if (!EDUCATION_LEVELS.includes(educationLevel)) return { error: 'Please choose the highest education level.' };

  const occupation = typeof body.occupation === 'string' ? body.occupation : '';
  if (!OCCUPATIONS.includes(occupation)) return { error: 'Please choose an occupation from the list.' };

  // Only a student has a school or college and something they are studying now
  const isStudent = occupation === 'Student';
  const schoolCollege = isStudent ? text(body.schoolCollege, 150) : '';
  const studyingNow = isStudent ? text(body.education, 100) : '';
  if (isStudent && !schoolCollege) return { error: 'Please enter the school or college.' };
  if (isStudent && !studyingNow) return { error: 'Please enter what they are studying now, for example Class 11 Science.' };

  // Only someone who earns has a yearly income; it is 0 for everyone else
  let income = 0;
  if (EARNERS.includes(occupation)) {
    income = body.annualIncome === '' || body.annualIncome === undefined || body.annualIncome === null ? NaN : Number(body.annualIncome);
    if (!Number.isFinite(income) || income < 0 || income > 1e9) return { error: 'Please enter the yearly income.' };
  }

  const medInsurance = body.medInsurance === true;
  const medInsuranceDetails = medInsurance ? text(body.medInsuranceDetails, 200) : '';
  if (medInsurance && !medInsuranceDetails) return { error: 'Please enter the insurance company or scheme.' };

  return {
    value: {
      Name: name,
      Relation: relation,
      DOB: dob,
      Gender: gender,
      BloodGroup: bloodGroup,
      EducationLevel: educationLevel,
      Education: studyingNow,
      SchoolCollege: schoolCollege,
      IsMarried: !!body.isMarried,
      MedInsurance: medInsurance,
      MedInsuranceDetails: medInsuranceDetails,
      Occupation: occupation,
      AnnualIncome: income,
    },
  };
}

// Mobile number rules (spec §4.2). Children are not asked. An adult gives their own 10-digit number, or
// says they use another family member's, which must be a number already in the household.
async function mobileFor(body, details, familyId, selfId = null) {
  if (!isAdult(details.DOB, details.Relation)) return { value: { Mobile: '', MobileShared: false } };
  const mobile = typeof body.mobile === 'string' ? body.mobile.replace(/\s+/g, '') : '';
  if (!MOBILE.test(mobile)) return { error: 'Please enter a 10-digit mobile number.' };
  if (body.mobileShared === true) {
    const others = await FamilyMember.find({ FamilyID: familyId });
    if (!others.some((m) => m.FamilyMemberID !== selfId && m.Mobile === mobile && !m.MobileShared)) {
      return { error: 'Please choose a number that belongs to someone in your family.' };
    }
    return { value: { Mobile: mobile, MobileShared: true } };
  }
  return { value: { Mobile: mobile, MobileShared: false } };
}

const sameName = (familyId, name) => ({
  FamilyID: familyId,
  Name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
});

// Why this person cannot be removed right now, or null if they can
async function removalBlock(member, familyId) {
  const open = await Application.find({ FamilyID: familyId, StudentID: member.FamilyMemberID, Status: { $in: OPEN_STATUSES } });
  if (open.length > 0) {
    return `${member.Name} has an application in progress, so cannot be removed until it is finished.`;
  }
  if (isSelf(member.Relation)) {
    const others = await FamilyMember.find({ FamilyID: familyId });
    if (others.some((m) => m.FamilyMemberID !== member.FamilyMemberID)) {
      return 'The person who registered the family cannot be removed while others are still in it, because the other relations are recorded from them.';
    }
  }
  return null;
}

const ROLE_TITLE = { Verifier: 'Verifier', Committee: 'Committee member', Trustee: 'Trustee / Treasurer', Admin: 'Administrator' };
// Applications: only these actions carry a reason the family may read (same rule as the application history)
const REASON_ACTIONS = ['sent back', 'not approved', 'withdrawn'];

// Who decided on a household, as the family may see them: a name, a role and a designation. Never contact details.
async function deciderOf(household) {
  if (!household || !household.DecidedBy) return null;
  const person = await Member.findOne({ MemberID: household.DecidedBy }).select('Name Role Designation');
  return {
    MemberID: household.DecidedBy,
    Name: (person && person.Name) || household.DecidedByName || 'Mandal office',
    RoleTitle: ROLE_TITLE[person && person.Role] || 'Office',
    Designation: (person && person.Designation) || '',
  };
}

// Where this household stands: None (not registered), Pending, Accepted or Not accepted (with the reason)
router.get('/registration/status', async (req, res) => {
  try {
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    res.json({
      success: true,
      status: household && household.Status !== 'Draft' ? household.Status : 'None',
      reason: household && household.Status === 'Not accepted' ? household.Reason : '',
      // Who decided, and when, once it has been decided
      decidedBy: household && ['Accepted', 'Not accepted'].includes(household.Status) ? await deciderOf(household) : null,
      decidedAt: household && ['Accepted', 'Not accepted'].includes(household.Status) ? household.DecidedAt || null : null,
    });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// The profile of the person who decided on this household: what they decided for this family, and nothing else about them.
// A family can open only the profile of someone who decided on its own household.
router.get('/people/:memberId', async (req, res) => {
  try {
    const memberId = parseInt(req.params.memberId);
    if (Number.isNaN(memberId)) return res.status(400).json({ success: false, message: 'Invalid request' });
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    if (!household || household.DecidedBy !== memberId || !['Accepted', 'Not accepted'].includes(household.Status)) {
      return res.status(404).json({ success: false, message: 'Person not found' });
    }
    const decisions = [{
      Kind: 'household',
      Action: household.Status === 'Accepted' ? 'accepted' : 'not accepted',
      At: household.DecidedAt,
      Comment: household.Status === 'Not accepted' ? household.Reason : '',
    }];
    // Anything else this person decided for this family's applications
    for (const a of await Application.find({ FamilyID: req.user.familyId }).sort({ AppID: -1 })) {
      for (const h of a.History || []) {
        if (h.ByMemberID === memberId && h.ByRole !== 'Family') {
          decisions.push({
            Kind: 'application', AppID: a.AppID, AppUID: a.AppUID, ApplicantName: a.ApplicantName, Category: a.Category,
            Stage: h.Stage, Action: h.Action, At: h.At, Amount: h.Amount, Comment: REASON_ACTIONS.includes(h.Action) ? h.Comment : '',
          });
        }
      }
    }
    decisions.sort((x, y) => new Date(y.At) - new Date(x.At));
    res.json({ success: true, person: await deciderOf(household), decisions });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// The household's one home address. Any member can read and change it; it is asked once, with the first person added.
const ADDRESS_PARTS = [
  ['house', 'House', 'house or flat number', 100],
  ['street', 'Street', 'street', 100],
  ['area', 'Area', 'area', 100],
  ['landmark', 'Landmark', 'landmark', 100],
];
const addressOf = (household) => {
  const a = (household && household.Address) || {};
  return { house: a.House || '', street: a.Street || '', area: a.Area || '', landmark: a.Landmark || '', pincode: a.Pincode || '' };
};
const addressComplete = (a) => Object.values(a).every(Boolean);

// Check an address sent by the browser: every part is needed and the PIN code is 6 digits
function cleanAddress(raw) {
  const body = raw && typeof raw === 'object' ? raw : {};
  const value = {};
  for (const [key, field, label, max] of ADDRESS_PARTS) {
    const part = text(body[key], max);
    if (!part) return { error: `Please enter the ${label}.` };
    value[field] = part;
  }
  const pincode = typeof body.pincode === 'string' ? body.pincode.replace(/\s+/g, '') : '';
  if (!PINCODE.test(pincode)) return { error: 'Please enter the 6-digit PIN code.' };
  value.Pincode = pincode;
  return { value };
}

// Whether this person lives at the household's address. If not, they give their own.
// The person marked Self is the one who gives the household's address, so they always live there.
const NO_ADDRESS = { House: '', Street: '', Area: '', Landmark: '', Pincode: '' };
function addressChoice(body, details) {
  if (isSelf(details.Relation) || body.sameAddress !== false) return { value: { SameAddress: true, Address: NO_ADDRESS } };
  const own = cleanAddress(body.address);
  return own.error ? { error: own.error } : { value: { SameAddress: false, Address: own.value } };
}

router.get('/address', async (req, res) => {
  try {
    res.json({ success: true, address: addressOf(await Household.findOne({ FamilyID: req.user.familyId })) });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/address', async (req, res) => {
  try {
    const cleaned = cleanAddress(req.body);
    if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
    const set = Object.fromEntries(Object.entries(cleaned.value).map(([field, value]) => [`Address.${field}`, value]));
    await Household.updateOne({ FamilyID: req.user.familyId }, { $set: set }, { upsert: true });
    res.json({ success: true, message: 'The home address was saved.' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// The family says everyone who lives in the home is listed, and sends the household to the office to be accepted.
// Anyone in the household can do this. After a "Not accepted" it is sent again the same way.
router.post('/register', async (req, res) => {
  try {
    if (req.body.allListed !== true) {
      return res.status(400).json({ success: false, message: 'Please tick the box to say everyone who lives in your home is listed.' });
    }
    const familyId = req.user.familyId;
    const existing = await Household.findOne({ FamilyID: familyId });
    if (existing && !['Not accepted', 'Draft'].includes(existing.Status)) {
      return res.json({ success: true, status: existing.Status, message: 'Your household is already sent to the Mandal.' });
    }
    const people = await FamilyMember.find({ FamilyID: familyId });
    if (people.length === 0) {
      return res.status(400).json({ success: false, message: 'Please add yourself and the people who live in your home first.' });
    }
    if (!people.some((m) => isSelf(m.Relation))) {
      return res.status(400).json({ success: false, message: 'Please add yourself to the family first (relation “Self”).' });
    }
    if (!addressComplete(addressOf(existing))) {
      return res.status(400).json({ success: false, message: 'Please add your home address first.' });
    }
    const incomplete = people.filter((m) => !EDUCATION_LEVELS.includes(m.EducationLevel) || !OCCUPATIONS.includes(m.Occupation));
    if (incomplete.length > 0) {
      return res.status(400).json({ success: false, message: `Please add the education level and occupation for ${incomplete.map((m) => m.Name).join(', ')}.` });
    }
    const noPhone = people.filter((m) => isAdult(m.DOB, m.Relation) && !m.Mobile);
    if (noPhone.length > 0) {
      return res.status(400).json({ success: false, message: `Please add a mobile number for ${noPhone.map((m) => m.Name).join(', ')}.` });
    }
    await Household.updateOne(
      { FamilyID: familyId },
      { $set: { Status: 'Pending', Reason: '', RegisteredAt: new Date(), RegisteredBy: req.user.memberID, RegisteredByName: req.user.name } },
      { upsert: true }
    );
    res.json({ success: true, status: 'Pending', message: 'Your household was sent to the Mandal. You can use the portal once it is accepted.' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/:familyId', async (req, res) => {
  try {
    const { familyId } = req.params;
    if (familyId !== req.user.familyId) {
      return res.status(403).json({ success: false, message: 'You do not have access to this family.' });
    }
    const members = await FamilyMember.find({ FamilyID: familyId }).sort({ FamilyMemberID: 1 });
    res.json({ success: true, members });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// One person: their details, the applications made for them, and whether they can be removed
router.get('/member/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;
    const member = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    const applications = await Application.find({ FamilyID: familyId, StudentID: id }).sort({ AppID: -1 });
    const reason = await removalBlock(member, familyId);
    res.json({
      success: true,
      member,
      applications: applications.map((a) => ({
        AppID: a.AppID, AppUID: a.AppUID, Category: a.Category, CourseName: a.CourseName, Status: a.Status,
        AmountRequested: a.AmountRequested, SubmittedDate: a.SubmittedDate, CurrentStep: a.CurrentStep,
      })),
      removal: { allowed: reason === null, reason },
    });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/add', async (req, res) => {
  try {
    const cleaned = cleanDetails(req.body);
    if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
    const details = cleaned.value;
    const familyId = req.user.familyId;
    const phone = await mobileFor(req.body, details, familyId);
    if (phone.error) return res.status(400).json({ success: false, message: phone.error });
    Object.assign(details, phone.value);
    const where = addressChoice(req.body, details);
    if (where.error) return res.status(400).json({ success: false, message: where.error });
    Object.assign(details, where.value);

    if (await FamilyMember.findOne(sameName(familyId, details.Name))) {
      return res.status(400).json({ success: false, message: 'Family member with this name already exists in family' });
    }
    if (isSelf(details.Relation) && await FamilyMember.findOne({ FamilyID: familyId, Relation: /^self/i })) {
      return res.status(400).json({ success: false, message: 'Someone in this family is already marked as Self.' });
    }

    const newMember = await FamilyMember.create({
      FamilyMemberID: await getNextSequence('familyMemberId'),
      FamilyID: familyId,
      UID: 'UID-' + Math.random().toString(36).substring(2, 8).toUpperCase(),
      ...details,
    });
    res.json({ success: true, member: newMember, message: 'Family member added successfully' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;

    const existing = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!existing) return res.status(404).json({ success: false, message: 'Member not found' });

    const cleaned = cleanDetails(req.body, existing.Relation);
    if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
    const details = cleaned.value;
    const phone = await mobileFor(req.body, details, familyId, id);
    if (phone.error) return res.status(400).json({ success: false, message: phone.error });
    Object.assign(details, phone.value);
    const where = addressChoice(req.body, details);
    if (where.error) return res.status(400).json({ success: false, message: where.error });
    Object.assign(details, where.value);

    if (await FamilyMember.findOne({ ...sameName(familyId, details.Name), FamilyMemberID: { $ne: id } })) {
      return res.status(400).json({ success: false, message: 'Family member with this name already exists in family' });
    }
    if (isSelf(details.Relation) && !isSelf(existing.Relation)
        && await FamilyMember.findOne({ FamilyID: familyId, Relation: /^self/i, FamilyMemberID: { $ne: id } })) {
      return res.status(400).json({ success: false, message: 'Someone in this family is already marked as Self.' });
    }

    const member = await FamilyMember.findOneAndUpdate(
      { FamilyMemberID: id, FamilyID: familyId },
      { $set: details },
      { new: true }
    );
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    res.json({ success: true, member, message: 'Family member updated' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid member' });
    const familyId = req.user.familyId;

    const member = await FamilyMember.findOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    // Someone with an application in progress stays until it is finished (spec R12)
    const reason = await removalBlock(member, familyId);
    if (reason) return res.status(409).json({ success: false, message: reason });

    const result = await FamilyMember.deleteOne({ FamilyMemberID: id, FamilyID: familyId });
    if (!result.deletedCount) return res.status(404).json({ success: false, message: 'Member not found' });
    res.json({ success: true, message: 'Member deleted' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
