// notices.js — Telling people inside the portal that something happened (spec R29, R44, §12.2): a family about its
// applications, its registration and its data requests; staff about new work for their role.
// One place that makes the notices, so email (or WhatsApp) can later be sent from here too.
const { Notice, Member } = require('./models');
const { logError } = require('./serverError');
const { COMMITTEE_ROLES, TRUSTEE_ROLES } = require('./roles');

function expandRoles(roles) {
  const out = new Set();
  for (const r of roles || []) {
    if (r === 'Committee') COMMITTEE_ROLES.forEach((x) => out.add(x));
    else if (r === 'Trustee') TRUSTEE_ROLES.forEach((x) => out.add(x));
    else out.add(r);
  }
  return [...out];
}

// A notice never stops the decision or the payment it is about: if it cannot be saved, that is logged and the work goes on
async function notifyApplicant(app, kind, detail = '') {
  try {
    await Notice.create({ MemberID: app.MemberID, FamilyID: app.FamilyID, AppID: app.AppID, AppUID: app.AppUID || '', StudentName: app.ApplicantName || '', Kind: kind, Detail: detail });
  } catch (e) {
    logError(e);
  }
}

// Every sign-in account of a family: the family's registration was decided, or the office answered its data request
// `except`: someone not told, because it is about what they just did themselves (joining)
async function notifyFamily(familyId, kind, detail = '', except = null) {
  try {
    const logins = (await Member.find({ FamilyID: familyId })).filter((m) => m.MemberID !== except);
    if (logins.length > 0) await Notice.insertMany(logins.map((m) => ({ MemberID: m.MemberID, FamilyID: familyId, Kind: kind, Detail: detail })));
  } catch (e) {
    logError(e);
  }
}

// Each staff member with one of `roles`. Never someone from the family it is about: staff do not act on their own
// household, so they are not told about it either. `only` narrows it to these MemberIDs, when they still have the role
// (for example the Committee member who handled an application); when none of them does, everyone with the role is told.
async function notifyStaff(roles, { familyId, kind, app = null, detail = '', only = null }) {
  try {
    const all = (await Member.find({ Role: { $in: expandRoles(roles) } })).filter((m) => m.FamilyID !== familyId);
    const chosen = Array.isArray(only) ? all.filter((m) => only.includes(m.MemberID)) : [];
    const staff = chosen.length > 0 ? chosen : all;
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
