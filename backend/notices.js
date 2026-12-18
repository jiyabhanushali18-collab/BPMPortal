// notices.js — Telling people inside the portal that something happened (spec R29, R44, §12.2): a family about its
// applications, its registration and its data requests; staff about new work for their role.
// One place that makes the notices, so email (or WhatsApp) can later be sent from here too.
const { Notice, Member } = require('./models');
const { logError } = require('./serverError');

// A notice never stops the decision or the payment it is about: if it cannot be saved, that is logged and the work goes on
async function notifyApplicant(app, kind, detail = '') {
  try {
    await Notice.create({ MemberID: app.MemberID, FamilyID: app.FamilyID, AppID: app.AppID, AppUID: app.AppUID || '', StudentName: app.ApplicantName || '', Kind: kind, Detail: detail });
  } catch (e) {
    logError(e);
  }
}

// Every sign-in account of a family: the family's registration was decided, or the office answered its data request
async function notifyFamily(familyId, kind, detail = '') {
  try {
    const logins = await Member.find({ FamilyID: familyId });
    if (logins.length > 0) await Notice.insertMany(logins.map((m) => ({ MemberID: m.MemberID, FamilyID: familyId, Kind: kind, Detail: detail })));
  } catch (e) {
    logError(e);
  }
}

// Each staff member with one of `roles`. Never someone from the family it is about: staff do not act on their own
// household, so they are not told about it either.
async function notifyStaff(roles, { familyId, kind, app = null, detail = '' }) {
  try {
    const staff = (await Member.find({ Role: { $in: roles } })).filter((m) => m.FamilyID !== familyId);
    if (staff.length === 0) return;
    await Notice.insertMany(staff.map((m) => ({
      MemberID: m.MemberID, FamilyID: familyId, Kind: kind, Detail: detail,
      ...(app ? { AppID: app.AppID, AppUID: app.AppUID || '', StudentName: app.ApplicantName || '' } : {}),
    })));
  } catch (e) {
    logError(e);
  }
}

module.exports = { notifyApplicant, notifyFamily, notifyStaff };
