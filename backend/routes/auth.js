const express = require('express');
const router  = express.Router();
const jwt     = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { Member, getNextSequence } = require('../models');
const { verifyToken } = require('../middleware/auth');

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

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
    FamilyID: member.FamilyID,
    PreferredLanguage: member.PreferredLanguage || 'en',
    IsBPMMember: member.IsBPMMember,
    BPMDept: member.BPMDept,
    BPMPosition: member.BPMPosition,
    Avatar: member.Avatar || avatar
  };
}

// ── Google OAuth Sign-In ──────────────────────────────────────
router.post('/google', async (req, res) => {
  try {
    const { credential, rememberMe } = req.body;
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
      const familyId = 'FAM-' + Math.random().toString(36).substring(2, 10).toUpperCase();

      member = await Member.create({
        MemberID: memberID,
        Name: name,
        Email: email,
        GoogleId: googleId,
        Avatar: avatar,
        FamilyID: familyId,
        Role: 'Member',
        PreferredLanguage: 'en'
      });
    }

    // The role always comes from the database; it is never worked out from profile fields.
    const expiry = rememberMe ? (process.env.JWT_EXPIRY_REMEMBER || '30d') : (process.env.JWT_EXPIRY || '7d');
    const token = jwt.sign({ memberID: member.MemberID }, process.env.JWT_SECRET, { expiresIn: expiry });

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

// ── Current Authenticated User ────────────────────────────────
router.get('/me', verifyToken, async (req, res) => {
  try {
    const member = await Member.findOne({ MemberID: req.user.memberID }).select('-PasswordHash');
    if (!member) return res.status(404).json({ success: false, message: 'User not found' });
    res.json({ success: true, user: userPayload(member) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
