const express = require('express');
const router  = express.Router();
const jwt     = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { Member, FamilyMember, AuditLog, getNextSequence } = require('../models');
const { isAdult } = require('../people');
const { notifyFamily } = require('../notices');
const { verifyToken } = require('../middleware/auth');
const { serverError } = require('../serverError');

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// A sign-in pass lasts 32 minutes. While the person is using the portal, the browser swaps it for a fresh one
// every couple of minutes (POST /refresh), so a device left alone stops working about 30 minutes later (spec A4).
const SESSION_LENGTH = '32m';
const sessionFor = (member) => jwt.sign({ memberID: member.MemberID, tv: member.TokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: SESSION_LENGTH });

async function verifyGoogleCredential(credential) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('Google sign-in is not configured');
  const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: clientId });
  return ticket.getPayload();
}

function userPayload(member, avatar = '') {
  return {
    MemberID: member.MemberID,
    Name: member.Name,
    Email: member.Email,
    Mobile: member.Mobile || '',
    Role: member.Role || 'Member',
    Designation: member.Designation || '', // what a staff member is called in the Mandal, set by an Administrator
    FamilyID: member.FamilyID,
    PreferredLanguage: member.PreferredLanguage || 'en',
    IsBPMMember: member.IsBPMMember,
    BPMDept: member.BPMDept,
    BPMPosition: member.BPMPosition,
    Avatar: member.Avatar || avatar,
    JoinedByEmailAt: member.JoinedByEmailAt || null, // joined a family that had added them (spec §4.1)
    InManyFamilies: Boolean(member.InManyFamilies),
    IsDemo: Boolean(member.IsDemo)
  };
}

// ── Google OAuth Sign-In ──────────────────────────────────────
router.post('/google', async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({ success: false, message: 'Google credential is required' });
    }

    let payload;
    try {
      payload = await verifyGoogleCredential(credential);
    } catch (err) {
      console.error('Google token verification failed:', err.message);
      return res.status(401).json({ success: false, message: 'Google sign-in failed. Please try again.' });
    }

    if (!payload || !payload.email) {
      return res.status(400).json({ success: false, message: 'Invalid Google token: email not found' });
    }
    // An existing account is found by its email, so only an email Google has confirmed belongs to this person is trusted
    if (payload.email_verified !== true) {
      return res.status(401).json({ success: false, message: 'Please use a Google account whose email address has been verified.' });
    }

    const email = payload.email.toLowerCase();
    const googleId = payload.sub;
    const name = payload.name || payload.given_name || email.split('@')[0];
    const avatar = payload.picture || '';

    // Find member by GoogleId or Email
    let member = await Member.findOne({
      $or: [
        { GoogleId: googleId },
        { Email: email }
      ]
    });

    if (member) {
      let changed = false;
      if (!member.GoogleId) { member.GoogleId = googleId; changed = true; }
      if (!member.Email) { member.Email = email; changed = true; }
      if (!member.Avatar && avatar) { member.Avatar = avatar; changed = true; }
      if (changed) await member.save();
    } else {
      const memberID = await getNextSequence('memberId');
      // A family may already have added this person with this email (spec §4.1, owner 7 Dec 2026). Only adults not yet
      // linked to an account count; found in exactly one family, the new account joins it, with no confirmation.
      const listed = (await FamilyMember.find({ Email: email, AccountID: null }))
        .filter((p) => p.Email === email && !p.AccountID && isAdult(p.DOB, p.Relation));
      const families = [...new Set(listed.map((p) => p.FamilyID))];
      const joins = families.length === 1;
      const familyId = joins ? families[0] : 'FAM-' + Math.random().toString(36).substring(2, 10).toUpperCase();

      if (joins) await notifyFamily(familyId, 'family member joined', name); // everyone already signed in to that family
      member = await Member.create({
        MemberID: memberID,
        Name: name,
        Email: email,
        GoogleId: googleId,
        Avatar: avatar,
        FamilyID: familyId,
        Role: 'Member',
        PreferredLanguage: 'en',
        JoinedByEmailAt: joins ? new Date() : null,
        InManyFamilies: families.length > 1,
      });
      if (joins) {
        // Linked to that person only when exactly one has this email; a person already linked is never taken over
        if (listed.length === 1) await FamilyMember.updateOne({ FamilyMemberID: listed[0].FamilyMemberID, AccountID: null }, { $set: { AccountID: memberID } });
        await AuditLog.create({ ByMemberID: memberID, ByName: name, FamilyID: familyId, Action: 'joined the family', Target: listed.length === 1 ? listed[0].Name : name });
      }
    }

    // The role always comes from the database; it is never worked out from profile fields.
    const token = sessionFor(member);

    res.json({
      success: true,
      token,
      user: userPayload(member, avatar),
      message: `Welcome, ${member.Name}!`
    });
  } catch (e) {
    console.error('Google auth error:', e);
    res.status(500).json({ success: false, message: 'Sign-in error. Please try again.' });
  }
});

// ── Test sign-in (development only) ───────────────────────────
// Lets someone try the portal as each family or staff role without a Google account.
// It exists only when DEV_LOGIN=true, never when NODE_ENV=production, and only for the test accounts
// made by `npm run seed:demo`. It gives the same session as Google sign-in, so every permission rule still applies.
const devLoginEnabled = () => process.env.DEV_LOGIN === 'true' && process.env.NODE_ENV !== 'production';

router.get('/dev-accounts', async (req, res) => {
  if (!devLoginEnabled()) return res.status(404).json({ success: false, message: 'Not found' });
  try {
    // The many made-up families from `seed:demo -- --many` (DEMO-B…) only fill the queues, so they are not listed
    const members = await Member.find({ IsDemo: true, FamilyID: { $not: /^DEMO-B/ } }).sort({ MemberID: 1 }).limit(100);
    res.json({
      success: true,
      accounts: members.map((m) => ({ MemberID: m.MemberID, Name: m.Name, Role: m.Role || 'Member', FamilyID: m.FamilyID, Note: m.DemoNote || '' })),
    });
  } catch (e) { serverError(res, e); }
});

router.post('/dev-login', async (req, res) => {
  if (!devLoginEnabled()) return res.status(404).json({ success: false, message: 'Not found' });
  try {
    const memberId = Number(req.body.memberId);
    if (!Number.isInteger(memberId) || memberId < 1) return res.status(404).json({ success: false, message: 'That is not a test account.' });
    const member = await Member.findOne({ MemberID: memberId, IsDemo: true });
    if (!member) return res.status(404).json({ success: false, message: 'That is not a test account.' });
    const token = sessionFor(member);
    res.json({ success: true, token, user: userPayload(member), message: `Signed in as ${member.Name} (test account)` });
  } catch (e) { serverError(res, e); }
});

// ── A fresh pass while the person is using the portal (spec A4) ─
// Only a pass that still works can be swapped, so after 30 minutes away the person has to sign in again.
router.post('/refresh', verifyToken, async (req, res) => {
  try {
    const member = await Member.findOne({ MemberID: req.user.memberID });
    if (!member) return res.status(401).json({ success: false, message: 'Please sign in again.' });
    res.json({ success: true, token: sessionFor(member) });
  } catch (e) {
    serverError(res, e);
  }
});

// ── Sign out everywhere (spec P17) ─────────────────────────────
// Ends every sign-in of the caller, on every device, including this one.
router.post('/sign-out-everywhere', verifyToken, async (req, res) => {
  try {
    await Member.updateOne({ MemberID: req.user.memberID }, { $inc: { TokenVersion: 1 } });
    res.json({ success: true, message: 'You are now signed out on every device.' });
  } catch (e) {
    serverError(res, e);
  }
});

// ── Current Authenticated User ────────────────────────────────
router.get('/me', verifyToken, async (req, res) => {
  try {
    const member = await Member.findOne({ MemberID: req.user.memberID }).select('-PasswordHash');
    if (!member) return res.status(404).json({ success: false, message: 'User not found' });
    res.json({ success: true, user: userPayload(member) });
  } catch (e) {
    serverError(res, e);
  }
});

module.exports = router;
