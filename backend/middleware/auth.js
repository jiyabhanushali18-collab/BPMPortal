// middleware/auth.js — session checks shared by every protected route
const jwt = require('jsonwebtoken');
const { Member, Household, RevokedSession } = require('../models');
const { noteActive } = require('../presence');
const devMode = require('../devmode');

const { STAFF_ROLES, isStaff, isAdmin } = require('../roles');
const { actingFamilyOf } = require('../registrationHelper');

// Identity comes from the signed token only. Family and role are re-read from the
// database, so nothing the browser sends can change who the caller is.
async function verifyToken(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ success: false, message: 'Please sign in.' });

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ success: false, message: 'Session expired. Please sign in again.' });
  }

  try {
    const sid = typeof payload.sid === 'string' ? payload.sid : '';
    const [member, revoked] = await Promise.all([
      Member.findOne({ MemberID: payload.memberID }).select('MemberID Name FamilyID Role TokenVersion LastActiveAt IsDemo ActingFamilyID'),
      // Signed out on this device: the server stops this sign-in too, not only the browser (P17)
      sid ? RevokedSession.exists({ Sid: sid }) : null,
    ]);
    if (!member) return res.status(401).json({ success: false, message: 'Please sign in again.' });
    // A test account works only while test sign-in is on. Turning it off also ends sign-ins made before.
    if (member.IsDemo && !devMode.enabled()) return res.status(401).json({ success: false, message: 'Please sign in again.' });
    // After "sign out everywhere", sign-ins made before it no longer work (spec P17)
    if (revoked || (payload.tv || 0) !== (member.TokenVersion || 0)) {
      return res.status(401).json({ success: false, message: 'You were signed out. Please sign in again.' });
    }
    // Which sign-in this is, so "Sign out" can end it and a fresh pass continues it (routes/auth.js)
    req.signIn = { sid };
    req.user = {
      memberID: member.MemberID,
      name: member.Name,
      familyId: member.FamilyID,
      role: member.Role || 'Member',
    };
    // A Registration helper working on a family they entered (spec §4.7): the family's own screens and rules apply to
    // that family. Checked here on every request; their own family is kept beside it.
    const acting = await actingFamilyOf(member);
    if (acting) {
      req.user.ownFamilyId = member.FamilyID;
      req.user.familyId = acting;
      req.user.actingFor = acting;
    }
    if (isStaff(req.user.role)) noteActive(member); // who is around, staff only (spec R74)
    next();
  } catch (err) {
    next(err);
  }
}

function requireStaff(req, res, next) {
  if (!isStaff(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'You do not have access to this.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'You do not have access to this.' });
  }
  next();
}

// A family sees and does nothing here until the office has accepted its household (spec R55).
// The household screens (list, add, register) are the only way in before that. Staff are not held back.
async function requireAcceptedHousehold(req, res, next) {
  if (isStaff(req.user?.role)) return next();
  try {
    const household = await Household.findOne({ FamilyID: req.user.familyId });
    if (!household || household.Status !== 'Accepted') {
      return res.status(403).json({ success: false, code: 'HOUSEHOLD_NOT_ACCEPTED', message: 'Your family has not been accepted by the Mandal yet.' });
    }
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { verifyToken, requireAcceptedHousehold, requireStaff, requireAdmin, isStaff, STAFF_ROLES };
