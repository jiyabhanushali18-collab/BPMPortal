// routes/members.js — MongoDB / Mongoose Version
// A member can only read their own profile.
const express = require('express');
const router  = express.Router();
const { Member } = require('../models');
const { serverError } = require('../serverError');

router.get('/:id', async (req, res) => {
  try {
    const memberID = parseInt(req.params.id);
    if (memberID !== req.user.memberID) {
      return res.status(403).json({ success: false, message: 'You do not have access to this profile.' });
    }
    const member = await Member.findOne({ MemberID: memberID }).select('-PasswordHash');
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });
    res.json({ success: true, member });
  } catch(e) { serverError(res, e); }
});

module.exports = router;
