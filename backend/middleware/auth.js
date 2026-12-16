// middleware/auth.js — session checks shared by every protected route
const jwt = require('jsonwebtoken');
const { Member, Household } = require('../models');
const { noteActive } = require('../presence');

const STAFF_ROLES = ['Verifier', 'Committee', 'Trustee', 'Admin'];
const isStaff = (role) => STAFF_ROLES.includes(role);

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
    const member = await Member.findOne({ MemberID: payload.memberID }).select('MemberID Name FamilyID Role TokenVersion LastActiveAt');
    if (!member) return res.status(401).json({ success: false, message: 'Please sign in again.' });
    // After "sign out everywhere", sign-ins made before it no longer work (spec P17)
    if ((payload.tv || 0) !== (member.TokenVersion || 0)) {
      return res.status(401).json({ success: false, message: 'You were signed out. Please sign in again.' });
    }
    req.user = {
      memberID: member.MemberID,
      name: member.Name,
      familyId: member.FamilyID,
      role: member.Role || 'Member',
    };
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
  if (req.user?.role !== 'Admin') {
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
