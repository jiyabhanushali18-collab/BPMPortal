// routes/auth.js — v3: Mobile + Password + Address Cascade + Language
const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const { sql, poolPromise } = require('../db');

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
    // Normalize mobile: strip non-digits, remove leading 91/+91
    let normalMobile = String(mobile).replace(/\D/g,'');
    if(normalMobile.startsWith('91') && normalMobile.length > 10) normalMobile = normalMobile.slice(2);
    normalMobile = normalMobile.slice(-10); // take last 10 digits
    const pool = await poolPromise;
    const r = await pool.request().input('m',sql.NVarChar(15),normalMobile)
      .query("SELECT MemberID,Name FROM Members WHERE LTRIM(RTRIM(Mobile))=@m OR LTRIM(RTRIM(Mobile))=@m OR RIGHT(LTRIM(RTRIM(Mobile)),10)=@m");
    res.json({ success:true, exists:r.recordset.length>0, memberName:r.recordset[0]?.Name });
  } catch(e){ res.status(500).json({success:false,message:e.message}); }
});

router.post('/login', async (req, res) => {
  try {
    const { mobile, password, rememberMe } = req.body;
    if (!mobile || !password) return res.status(400).json({success:false,message:'Mobile and password required'});
    // Normalize mobile
    let normalMobile = String(mobile).replace(/\D/g,'');
    if(normalMobile.startsWith('91') && normalMobile.length > 10) normalMobile = normalMobile.slice(2);
    normalMobile = normalMobile.slice(-10);
    const pool = await poolPromise;
    const r = await pool.request().input('m',sql.NVarChar(15),normalMobile)
      .query(`SELECT MemberID,Name,Mobile,Role,FamilyID,Gender,Occupation,AnnualIncome,
              PasswordHash,PreferredLanguage,
              IsBPMMember,BPMDept,BPMPosition
              FROM Members WHERE LTRIM(RTRIM(Mobile))=@m OR RIGHT(LTRIM(RTRIM(Mobile)),10)=@m`);
    if (!r.recordset.length) return res.json({success:false,newUser:true,message:'Not registered. Please sign up.'});
    const member = r.recordset[0];
    if (!member.PasswordHash) return res.status(400).json({success:false,message:'No password set. Contact admin.'});
    const ok = await bcrypt.compare(password, member.PasswordHash);
    if (!ok) return res.status(401).json({success:false,message:'Incorrect password. Please try again.'});
    const expiry = rememberMe ? (process.env.JWT_EXPIRY_REMEMBER||'30d') : (process.env.JWT_EXPIRY||'7d');
    // FIX 2: Auto-upgrade to Approver if BPM Education committee / VP / AVP / Trustee
    let effectiveRole = member.Role || 'Member';
    // Auto-upgrade to Approver if BPM Active Committee Member in qualifying dept/position
    if (effectiveRole === 'Member' && member.IsBPMMember) {
      const dept = (member.BPMDept||'').toLowerCase();
      const pos  = (member.BPMPosition||'').toLowerCase();
      const isApproverPosition =
        // Education department — can review scholarship/loan applications
        dept.includes('education') ||
        // Technology department — system administrators
        dept.includes('technology') ||
        // Senior positions in any department
        pos.includes('trustee') ||
        pos.includes('vp') ||
        pos.includes('avp') ||
        pos.includes('vice president') ||
        pos.includes('asst. vice president') ||
        pos.includes('minister') ||
        pos.includes('committee member');
      if (isApproverPosition) effectiveRole = 'Approver';
    }
    const token = jwt.sign({memberID:member.MemberID,mobile:member.Mobile,role:effectiveRole}, process.env.JWT_SECRET, {expiresIn:expiry});
    delete member.PasswordHash;
    res.json({success:true,token,user:member,message:`Welcome back, ${member.Name}!`});
  } catch(e){ console.error(e); res.status(500).json({success:false,message:e.message}); }
});

router.post('/register', async (req, res) => {
  try {
    const { mobile,name,password,confirmPassword,dob,gender,street,city,state,country,pincode,address,occupation,annualIncome,aadhaar,preferredLanguage } = req.body;
    if (!mobile||!name||!password) return res.status(400).json({success:false,message:'Mobile, name and password required'});
    if (!/^\d{10}$/.test(mobile)) return res.status(400).json({success:false,message:'Enter valid 10-digit mobile'});
    if (password.length < 6) return res.status(400).json({success:false,message:'Password must be at least 6 characters'});
    if (confirmPassword && password!==confirmPassword) return res.status(400).json({success:false,message:'Passwords do not match'});
    const pool = await poolPromise;
    const exists = await pool.request().input('m',sql.NVarChar(15),mobile).query('SELECT MemberID FROM Members WHERE Mobile=@m');
    if (exists.recordset.length) return res.status(400).json({success:false,message:'Mobile already registered. Please login.'});
    const hash  = await bcrypt.hash(password, 10);
    const famId = 'FAM-' + Date.now().toString(36).toUpperCase();
    const fullAddr = address || [street,city,state,pincode,country].filter(Boolean).join(', ');
    const result = await pool.request()
      .input('m',sql.NVarChar(15),mobile).input('n',sql.NVarChar(100),name.trim())
     .input('h',sql.NVarChar(255),hash).input('dob',sql.Date,dob||null)
      .input('g',sql.NVarChar(10),gender||null).input('street',sql.NVarChar(200),street||null)
      .input('city',sql.NVarChar(100),city||null).input('state',sql.NVarChar(100),state||null)
      .input('country',sql.NVarChar(100),country||null).input('pin',sql.NVarChar(20),pincode||null)
      .input('addr',sql.NVarChar(500),fullAddr||null).input('occ',sql.NVarChar(100),occupation||null)
      .input('inc',sql.Decimal(12,2),annualIncome||0).input('aad',sql.NVarChar(20),aadhaar||null)
      .input('fam',sql.NVarChar(50),famId).input('lang',sql.NVarChar(10),preferredLanguage||'en')
      .query(`INSERT INTO Members (Mobile,Name,PasswordHash,DOB,Gender,Street,City,State,Country,Pincode,Address,Occupation,AnnualIncome,AadhaarNo,FamilyID,PreferredLanguage,IsVerified)
              OUTPUT INSERTED.MemberID
              VALUES (@m,@n,@h,@dob,@g,@street,@city,@state,@country,@pin,@addr,@occ,@inc,@aad,@fam,@lang,1)`);
    const memberID = result.recordset[0].MemberID;
    const token = jwt.sign({memberID,mobile,role:'Member'}, process.env.JWT_SECRET, {expiresIn:process.env.JWT_EXPIRY||'7d'});
    res.json({success:true,memberID,familyId:famId,token,
      user:{MemberID:memberID,Name:name.trim(),Mobile:mobile,Role:'Member',FamilyID:famId,PreferredLanguage:preferredLanguage||'en'},
      message:`Account created! Welcome to KutumbSeva, ${name.trim()}!`});
  } catch(e){ console.error(e); res.status(500).json({success:false,message:e.message}); }
});

router.post('/change-password', verifyToken, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;
    if (!currentPassword||!newPassword) return res.status(400).json({success:false,message:'All fields required'});
    if (newPassword.length<6) return res.status(400).json({success:false,message:'Min 6 characters'});
    if (newPassword!==confirmPassword) return res.status(400).json({success:false,message:'Passwords do not match'});
    if (currentPassword===newPassword) return res.status(400).json({success:false,message:'New password must be different'});
    const pool = await poolPromise;
    const r = await pool.request().input('id',sql.Int,req.user.memberID).query('SELECT PasswordHash FROM Members WHERE MemberID=@id');
    if (!r.recordset.length) return res.status(404).json({success:false,message:'User not found'});
    const ok = await bcrypt.compare(currentPassword, r.recordset[0].PasswordHash);
    if (!ok) return res.status(401).json({success:false,message:'Current password is incorrect'});
    const hash = await bcrypt.hash(newPassword, 10);
    await pool.request().input('id',sql.Int,req.user.memberID).input('h',sql.NVarChar(255),hash)
      .query('UPDATE Members SET PasswordHash=@h WHERE MemberID=@id');
    res.json({success:true,message:'Password changed successfully!'});
  } catch(e){ res.status(500).json({success:false,message:e.message}); }
});

router.get('/me', verifyToken, async (req, res) => {
  try {
    const pool = await poolPromise;
    const r = await pool.request().input('id',sql.Int,req.user.memberID)
      .query('SELECT MemberID,Name,Mobile,Role,FamilyID,Gender,Occupation,AnnualIncome,PreferredLanguage,CreatedAt FROM Members WHERE MemberID=@id');
    if (!r.recordset.length) return res.status(404).json({success:false,message:'User not found'});
    res.json({success:true,user:r.recordset[0]});
  } catch(e){ res.status(500).json({success:false,message:e.message}); }
});

module.exports = router;