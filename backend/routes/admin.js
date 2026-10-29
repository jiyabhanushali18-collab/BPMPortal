// routes/admin.js — Administrator only (checked where this router is mounted)
// Staff roles can be given only here, and every change is written to the audit log.
const express = require('express');
const router  = express.Router();
const { Member, AuditLog } = require('../models');
const { getSetting, setSetting, APPROVAL_THRESHOLD } = require('../settings');

const ROLES = ['Member', 'Verifier', 'Committee', 'Trustee', 'Admin'];
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const describe = (m) => ({ MemberID: m.MemberID, Name: m.Name, Email: m.Email, Role: m.Role, Designation: m.Designation || '', FamilyID: m.FamilyID });

router.get('/members', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const filter = q ? { $or: [{ Name: { $regex: escapeRegex(q), $options: 'i' } }, { Email: { $regex: escapeRegex(q), $options: 'i' } }] } : {};
    const members = await Member.find(filter).sort({ MemberID: 1 }).limit(50);
    res.json({ success: true, members: members.map(describe) });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/members/:id/role', async (req, res) => {
  try {
    const memberId = parseInt(req.params.id);
    const { role } = req.body;
    if (Number.isNaN(memberId) || !ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: 'Please choose a role from the list.' });
    }
    // Nobody changes their own role, so the last Administrator cannot lock everyone out by mistake
    if (memberId === req.user.memberID) {
      return res.status(400).json({ success: false, message: 'You cannot change your own role.' });
    }
    const member = await Member.findOne({ MemberID: memberId });
    if (!member) return res.status(404).json({ success: false, message: 'Person not found' });

    const before = member.Role;
    member.Role = role;
    await member.save();
    await AuditLog.create({
      ByMemberID: req.user.memberID,
      ByName: req.user.name,
      Action: 'role changed',
      Target: `${member.Name} (${member.MemberID})`,
      Detail: { from: before, to: role },
    });
    res.json({ success: true, member: describe(member) });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// What a staff member is called in the Mandal. Families see it on the profile of whoever decided on their application.
router.put('/members/:id/designation', async (req, res) => {
  try {
    const memberId = parseInt(req.params.id);
    const designation = typeof req.body.designation === 'string' ? req.body.designation.trim().slice(0, 100) : '';
    if (Number.isNaN(memberId)) return res.status(400).json({ success: false, message: 'Invalid person' });
    const member = await Member.findOne({ MemberID: memberId });
    if (!member) return res.status(404).json({ success: false, message: 'Person not found' });
    if (member.Role === 'Member') {
      return res.status(400).json({ success: false, message: 'Give them a role first. A designation is for people who work on applications.' });
    }

    const before = member.Designation || '';
    member.Designation = designation;
    await member.save();
    await AuditLog.create({
      ByMemberID: req.user.memberID,
      ByName: req.user.name,
      Action: 'designation changed',
      Target: `${member.Name} (${member.MemberID})`,
      Detail: { from: before, to: designation },
    });
    res.json({ success: true, member: describe(member) });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/settings', async (req, res) => {
  try {
    res.json({ success: true, settings: { approvalThreshold: await getSetting(APPROVAL_THRESHOLD, null) } });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.put('/settings', async (req, res) => {
  try {
    const raw = req.body.approvalThreshold;
    const value = raw === null || raw === '' ? null : Number(raw);
    if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 1e9)) {
      return res.status(400).json({ success: false, message: 'Please enter an amount of 0 or more, or leave it empty.' });
    }
    const before = await getSetting(APPROVAL_THRESHOLD, null);
    await setSetting(APPROVAL_THRESHOLD, value);
    await AuditLog.create({
      ByMemberID: req.user.memberID,
      ByName: req.user.name,
      Action: 'setting changed',
      Target: APPROVAL_THRESHOLD,
      Detail: { from: before, to: value },
    });
    res.json({ success: true, settings: { approvalThreshold: value } });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
