const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { Member, getNextSequence } = require('../models');

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

async function verifyGoogleCredential(credential) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const ticket = await googleClient.verifyIdToken({
    idToken: credential,
    audience: clientId && clientId !== 'your_google_client_id_here' ? clientId : undefined
  });
  return ticket.getPayload();
}

const verifyToken = (req, res, next) => {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ success: false, message: 'No token provided' });
  try { req.user = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { res.status(403).json({ success: false, message: 'Session expired. Please login again.' }); }
};
module.exports.verifyToken = verifyToken;

router.post('/check-mobile', async (req, res) => {
  try {
    const { mobile } = req.body;
    if (!mobile || !/^\d{10}$/.test(mobile)) return res.status(400).json({ success:false, message:'Invalid mobile' });
    let normalMobile = String(mobile).replace(/\D/g,'').slice(-10);
    const member = await Member.findOne({ Mobile: normalMobile }).select('MemberID Name');
    res.json({ success: true, exists: !!member, memberName: member?.Name });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/login', async (req, res) => {
  try {
    const { mobile, password, rememberMe } = req.body;
    if (!mobile || !password) return res.status(400).json({ success: false, message: 'Mobile and password required' });
    let normalMobile = String(mobile).replace(/\D/g,'').slice(-10);
    
    const member = await Member.findOne({ Mobile: normalMobile });
    if (!member) return res.json({ success: false, newUser: true, message: 'Not registered. Please sign up.' });
    if (!member.PasswordHash) return res.status(400).json({ success: false, message: 'No password set. Contact admin.' });
    
    const ok = await bcrypt.compare(password, member.PasswordHash);
    if (!ok) return res.status(401).json({ success: false, message: 'Incorrect password. Please try again.' });
    
    const expiry = rememberMe ? (process.env.JWT_EXPIRY_REMEMBER || '30d') : (process.env.JWT_EXPIRY || '7d');
    
    let effectiveRole = member.Role || 'Member';
    if (effectiveRole === 'Member' && member.IsBPMMember) {
      const dept = (member.BPMDept || '').toLowerCase();
      const pos  = (member.BPMPosition || '').toLowerCase();
      if (dept.includes('education') || dept.includes('technology') || pos.includes('president') || pos.includes('trustee')) {
        effectiveRole = 'Approver';
      }
    }
    
    const token = jwt.sign(
      { memberID: member.MemberID, mobile: member.Mobile, role: effectiveRole },
      process.env.JWT_SECRET || 'secret',
      { expiresIn: expiry }
    );
    
    res.json({
      success: true,
      token,
      user: {
        MemberID: member.MemberID,
        Name: member.Name,
        Mobile: member.Mobile,
        Role: effectiveRole,
        FamilyID: member.FamilyID,
        PreferredLanguage: member.PreferredLanguage || 'en',
        IsBPMMember: member.IsBPMMember,
        BPMDept: member.BPMDept,
        BPMPosition: member.BPMPosition
      }
    });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/register', async (req, res) => {
  try {
    const { name, mobile, password } = req.body;
    if (!name || !mobile || !password) return res.status(400).json({ success: false, message: 'All fields required' });
    let normalMobile = String(mobile).replace(/\D/g,'').slice(-10);
    
    const exists = await Member.findOne({ Mobile: normalMobile });
    if (exists) return res.status(400).json({ success: false, message: 'Mobile already registered. Please login.' });
    
    const hash = await bcrypt.hash(password, 10);
    const memberID = await getNextSequence('memberId');
    const familyId = 'FAM-' + Math.random().toString(36).substring(2, 10).toUpperCase();
    
    const newMember = await Member.create({
      MemberID: memberID,
      Name: name,
      Mobile: normalMobile,
      PasswordHash: hash,
      FamilyID: familyId,
      Role: 'Member'
    });
    
    const token = jwt.sign(
      { memberID: newMember.MemberID, mobile: newMember.Mobile, role: newMember.Role },
      process.env.JWT_SECRET || 'secret',
      { expiresIn: '7d' }
    );
    
    res.json({
      success: true,
      memberID: newMember.MemberID,
      familyId: newMember.FamilyID,
      token,
      user: {
        MemberID: newMember.MemberID,
        Name: newMember.Name,
        Mobile: newMember.Mobile,
        Role: newMember.Role,
        FamilyID: newMember.FamilyID,
        PreferredLanguage: 'en'
      },
      message: `Account created! Welcome to KutumbSeva, ${newMember.Name}!`
    });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// ── Google OAuth Sign-In ──────────────────────────────────────
router.post('/google', async (req, res) => {
  try {
    const { credential, rememberMe } = req.body;
    if (!credential) {
      return res.status(400).json({ success: false, message: 'Google credential is required' });
    }

    let payload;
    try {
      payload = await verifyGoogleCredential(credential);
    } catch (err) {
      console.error('Google token verification failed:', err.message);
      return res.status(401).json({
        success: false,
        message: 'Google authentication failed: ' + err.message
      });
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

    let effectiveRole = member.Role || 'Member';
    if (effectiveRole === 'Member' && member.IsBPMMember) {
      const dept = (member.BPMDept || '').toLowerCase();
      const pos  = (member.BPMPosition || '').toLowerCase();
      if (dept.includes('education') || dept.includes('technology') || pos.includes('president') || pos.includes('trustee')) {
        effectiveRole = 'Approver';
      }
    }

    const expiry = rememberMe ? (process.env.JWT_EXPIRY_REMEMBER || '30d') : (process.env.JWT_EXPIRY || '7d');
    const token = jwt.sign(
      { memberID: member.MemberID, mobile: member.Mobile, email: member.Email, role: effectiveRole },
      process.env.JWT_SECRET || 'secret',
      { expiresIn: expiry }
    );

    res.json({
      success: true,
      token,
      user: {
        MemberID: member.MemberID,
        Name: member.Name,
        Email: member.Email,
        Mobile: member.Mobile || '',
        Role: effectiveRole,
        FamilyID: member.FamilyID,
        PreferredLanguage: member.PreferredLanguage || 'en',
        IsBPMMember: member.IsBPMMember,
        BPMDept: member.BPMDept,
        BPMPosition: member.BPMPosition,
        Avatar: member.Avatar || avatar
      },
      message: `Welcome, ${member.Name}!`
    });
  } catch (e) {
    console.error('Google auth error:', e);
    res.status(500).json({ success: false, message: e.message || 'Authentication error' });
  }
});

// ── Current Authenticated User ────────────────────────────────
router.get('/me', verifyToken, async (req, res) => {
  try {
    const member = await Member.findOne({ MemberID: req.user.memberID }).select('-PasswordHash');
    if (!member) return res.status(404).json({ success: false, message: 'User not found' });

    let effectiveRole = member.Role || 'Member';
    if (effectiveRole === 'Member' && member.IsBPMMember) {
      const dept = (member.BPMDept || '').toLowerCase();
      const pos  = (member.BPMPosition || '').toLowerCase();
      if (dept.includes('education') || dept.includes('technology') || pos.includes('president') || pos.includes('trustee')) {
        effectiveRole = 'Approver';
      }
    }

    res.json({
      success: true,
      user: {
        MemberID: member.MemberID,
        Name: member.Name,
        Email: member.Email,
        Mobile: member.Mobile || '',
        Role: effectiveRole,
        FamilyID: member.FamilyID,
        PreferredLanguage: member.PreferredLanguage || 'en',
        IsBPMMember: member.IsBPMMember,
        BPMDept: member.BPMDept,
        BPMPosition: member.BPMPosition,
        Avatar: member.Avatar || ''
      }
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;