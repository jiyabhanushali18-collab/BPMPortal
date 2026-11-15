// routes/admin.js — Administrator only (checked where this router is mounted)
// Staff roles can be given only here, and every change is written to the audit log.
const express = require('express');
const router  = express.Router();
const { Member, Application, AuditLog } = require('../models');
const { getSetting, setSetting, APPROVAL_THRESHOLD, HOLD_QUIET_DAYS, HOLD_MAX, HOLD_DEFAULTS } = require('../settings');
const { FREE } = require('../holds');
const { serverError } = require('../serverError');

const ROLES = ['Member', 'Verifier', 'Committee', 'Trustee', 'Admin'];
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const describe = (m) => ({ MemberID: m.MemberID, Name: m.Name, Email: m.Email, Role: m.Role, Designation: m.Designation || '', FamilyID: m.FamilyID });

router.get('/members', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const filter = q ? { $or: [{ Name: { $regex: escapeRegex(q), $options: 'i' } }, { Email: { $regex: escapeRegex(q), $options: 'i' } }] } : {};
    const members = await Member.find(filter).sort({ MemberID: 1 }).limit(50);
    res.json({ success: true, members: members.map(describe) });
  } catch(e) { serverError(res, e); }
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
    // What they were working on goes back to the shared list, since their new role may not act on it
    if (before !== role) await Application.updateMany({ HeldBy: member.MemberID }, { $set: FREE, $inc: { __v: 1 } });
    res.json({ success: true, member: describe(member) });
  } catch(e) { serverError(res, e); }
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
  } catch(e) { serverError(res, e); }
});

const currentSettings = async () => ({
  approvalThreshold: await getSetting(APPROVAL_THRESHOLD, null),
  holdQuietDays: await getSetting(HOLD_QUIET_DAYS, HOLD_DEFAULTS[HOLD_QUIET_DAYS]),
  holdMax: await getSetting(HOLD_MAX, HOLD_DEFAULTS[HOLD_MAX]),
});

router.get('/settings', async (req, res) => {
  try {
    res.json({ success: true, settings: await currentSettings() });
  } catch(e) { serverError(res, e); }
});

// Whole numbers within sensible limits for the two "who works on it" settings (spec R72)
const HOLD_LIMITS = { [HOLD_QUIET_DAYS]: [1, 30, 'quiet days'], [HOLD_MAX]: [1, 50, 'applications one person may hold'] };

// Only the settings sent are changed; each change is written to the audit log
router.put('/settings', async (req, res) => {
  try {
    const changes = [];
    if ('approvalThreshold' in req.body) {
      const raw = req.body.approvalThreshold;
      const value = raw === null || raw === '' ? null : Number(raw);
      if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 1e9)) {
        return res.status(400).json({ success: false, message: 'Please enter an amount of 0 or more, or leave it empty.' });
      }
      changes.push([APPROVAL_THRESHOLD, value, null]);
    }
    for (const [key, [min, max, words]] of Object.entries(HOLD_LIMITS)) {
      if (!(key in req.body)) continue;
      const value = Number(req.body[key]);
      if (!Number.isInteger(value) || value < min || value > max) {
        return res.status(400).json({ success: false, message: `Please enter ${min} to ${max} for the ${words}.` });
      }
      changes.push([key, value, HOLD_DEFAULTS[key]]);
    }
    for (const [key, value, fallback] of changes) {
      const before = await getSetting(key, fallback);
      await setSetting(key, value);
      await AuditLog.create({
        ByMemberID: req.user.memberID,
        ByName: req.user.name,
        Action: 'setting changed',
        Target: key,
        Detail: { from: before, to: value },
      });
    }
    res.json({ success: true, settings: await currentSettings() });
  } catch(e) { serverError(res, e); }
});

module.exports = router;
