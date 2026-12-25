const express = require('express');
const router  = express.Router();
const jwt     = require('jsonwebtoken');
const crypto  = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const { Member, FamilyMember, RevokedSession, getNextSequence } = require('../models');
const { newFamilyId } = require('../signins');
const { familyName } = require('../registrationHelper');
const { emailKey } = require('../people');
const { verifyToken } = require('../middleware/auth');
const { serverError, logError } = require('../serverError');

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// A sign-in pass lasts 32 minutes. While the person is using the portal, the browser swaps it for a fresh one
// every couple of minutes (POST /refresh), so a device left alone stops working about 30 minutes later (spec A4).
const SESSION_LENGTH = '32m';
// `sid` names this one sign-in on this device: new at sign-in, kept by every fresh pass, so "Sign out" ends them all
const sessionFor = (member, sid = crypto.randomBytes(16).toString('hex')) => jwt.sign({ memberID: member.MemberID, tv: member.TokenVersion || 0, sid }, process.env.JWT_SECRET, { expiresIn: SESSION_LENGTH });

async function verifyGoogleCredential(credential) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('Google sign-in is not configured');
  const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: clientId });
  return ticket.getPayload();
}

// Once someone has added themselves as Self, the account is called what they wrote there, not what Google sent
// (owner, 24 Dec 2026). Only the record linked to their own account counts.
async function takeOwnName(member) {
  const own = (await FamilyMember.find({ AccountID: member.MemberID }))
    .find((p) => p.AccountID === member.MemberID && /^self/i.test(p.Relation || ''));
  if (!own || !own.Name || own.Name === member.Name) return;
  member.Name = own.Name;
  await Member.updateOne({ MemberID: member.MemberID }, { $set: { Name: own.Name } });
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
      // Never the message: Google's library quotes the sign-in's contents (email, name) in some of them
      console.error('Google token verification failed:', err?.name || 'Error');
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

    // The account is the Google account itself (spec A1): found by Google's own ID. The email only finds an account made
    // before its first Google sign-in; one already linked to a different Google account is not taken over.
    let member = await Member.findOne({ GoogleId: googleId });
    if (!member) {
      member = await Member.findOne({ Email: email });
      if (member && member.GoogleId && member.GoogleId !== googleId) {
        return res.status(401).json({ success: false, message: 'This email is linked to a different Google account. Please call the Mandal office.' });
      }
    }

    if (member) {
      let changed = false;
      if (!member.GoogleId) { member.GoogleId = googleId; changed = true; }
      if (!member.Email) { member.Email = email; changed = true; }
      if (!member.Avatar && avatar) { member.Avatar = avatar; changed = true; }
      if (member.EmailKey !== emailKey(member.Email)) { member.EmailKey = emailKey(member.Email); changed = true; }
      // A fresh sign-in starts in the person's own family: a helper opens a family again from their list (spec §4.7)
      if (member.ActingFamilyID) { member.ActingFamilyID = null; changed = true; }
      if (changed) await member.save();
    } else {
      // A new account starts with an empty family of its own. One that a family has added joins that family by giving
      // its own mobile number (spec §4.1; POST /api/family/join), never by its email alone.
      const memberID = await getNextSequence('memberId');
      member = await Member.create({
        MemberID: memberID,
        Name: name,
        Email: email,
        EmailKey: emailKey(email),
        GoogleId: googleId,
        Avatar: avatar,
        FamilyID: newFamilyId(),
        Role: 'Member',
        PreferredLanguage: 'en',
      });
    }

    await takeOwnName(member);

    // The role always comes from the database; it is never worked out from profile fields.
    const token = sessionFor(member);

    res.json({
      success: true,
      token,
      user: userPayload(member, avatar),
      message: `Welcome, ${member.Name}!`
    });
  } catch (e) {
    // Only the kind of error and where: its message can quote the person's email (serverError.js)
    logError(e);
    res.status(500).json({ success: false, message: 'Sign-in error. Please try again.' });
  }
});

// ── Test sign-in (development only) ───────────────────────────
// Lets someone try the portal as each family or staff role without a Google account.
// It exists only when DEV_LOGIN=true, never when NODE_ENV=production, and only for the test accounts
// made by `npm run seed:demo`. It gives the same session as Google sign-in, so every permission rule still applies.
const devLoginEnabled = require('../devmode').enabled;
const demoseed = require('../demoseed');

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

// The test accounts, created from the sign-in page when there are none yet (development setup only, like the test
// sign-in). Pressing it can wipe nothing: it works only while no test account exists. After that, an Administrator
// rebuilds or removes them from the Admin page.
router.get('/demo-seed', async (req, res) => {
  if (!devLoginEnabled()) return res.status(404).json({ success: false, message: 'Not found' });
  try {
    const { state } = demoseed.status();
    res.json({ success: true, state, canCreate: state !== 'running' && !(await demoseed.hasDemoAccounts()) });
  } catch (e) { serverError(res, e); }
});

router.post('/demo-seed', async (req, res) => {
  if (!devLoginEnabled()) return res.status(404).json({ success: false, message: 'Not found' });
  try {
    if (await demoseed.hasDemoAccounts()) {
      return res.status(409).json({ success: false, message: 'Test accounts already exist. Sign in as the Administrator to rebuild them.' });
    }
    const started = demoseed.start('rebuild');
    if (started.error) return res.status(started.status).json({ success: false, message: started.error });
    res.status(202).json({ success: true, message: 'Creating the test accounts. This can take a minute.' });
  } catch (e) { serverError(res, e); }
});

router.post('/dev-login', async (req, res) => {
  if (!devLoginEnabled()) return res.status(404).json({ success: false, message: 'Not found' });
  try {
    const memberId = Number(req.body.memberId);
    if (!Number.isInteger(memberId) || memberId < 1) return res.status(404).json({ success: false, message: 'That is not a test account.' });
    const member = await Member.findOne({ MemberID: memberId, IsDemo: true });
    if (!member) return res.status(404).json({ success: false, message: 'That is not a test account.' });
    if (member.ActingFamilyID) await Member.updateOne({ MemberID: member.MemberID }, { $set: { ActingFamilyID: null } }); // spec §4.7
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
    // The same sign-in continues (a pass from before this change gets a name now)
    res.json({ success: true, token: sessionFor(member, req.signIn?.sid || undefined) });
  } catch (e) {
    serverError(res, e);
  }
});

// ── Sign out on this device (spec P17) ────────────────────────
// Ends this sign-in on the server too, so a copy of its pass stops working at once instead of when it runs out.
// The browser forgets it as well. Other devices stay signed in ("Sign out everywhere" ends those).
router.post('/sign-out', verifyToken, async (req, res) => {
  try {
    const sid = req.signIn?.sid;
    if (sid) {
      // Every pass of this sign-in was made by now, so each has run out 32 minutes from now: kept a minute longer
      const until = new Date(Date.now() + 33 * 60 * 1000);
      await RevokedSession.updateOne({ Sid: sid }, { $setOnInsert: { Sid: sid, ExpiresAt: until } }, { upsert: true });
    }
    res.json({ success: true, message: 'You are signed out.' });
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
    await takeOwnName(member);
    const user = userPayload(member);
    // A Registration helper working on a family they entered sees that family's screens (spec §4.7)
    if (req.user.actingFor) {
      Object.assign(user, { FamilyID: req.user.actingFor, OwnFamilyID: member.FamilyID, ActingFor: { FamilyID: req.user.actingFor, Name: await familyName(req.user.actingFor) } });
    }
    res.json({ success: true, user });
  } catch (e) {
    serverError(res, e);
  }
});

module.exports = router;
