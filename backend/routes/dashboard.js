// routes/dashboard.js — MongoDB / Mongoose Version
// A member can only see their own dashboard.
const express = require('express');
const router  = express.Router();
const { Member, FamilyMember, Application } = require('../models');
const { serverError } = require('../serverError');

router.get('/:memberId', async (req, res) => {
  try {
    const memberId = parseInt(req.params.memberId);
    if (memberId !== req.user.memberID) {
      return res.status(403).json({ success: false, message: 'You do not have access to this dashboard.' });
    }
    const member = await Member.findOne({ MemberID: memberId }).select('-PasswordHash');
    if (!member) return res.status(404).json({ success: false, message: 'Member not found' });

    const familyCount = await FamilyMember.countDocuments({ FamilyID: member.FamilyID });
    const applicationCount = await Application.countDocuments({ MemberID: memberId });
    const pendingCount = await Application.countDocuments({ MemberID: memberId, Status: { $in: ['Submitted', 'In Review'] } });

    res.json({
      success: true,
      stats: {
        familyMembersCount: familyCount,
        applicationsCount: applicationCount,
        pendingCount: pendingCount
      },
      member
    });
  } catch(e) { serverError(res, e); }
});

module.exports = router;
