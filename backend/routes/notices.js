// routes/notices.js — Each signed-in person's own notices (spec R29). Nobody reads or marks anyone else's.
const express = require('express');
const router  = express.Router();
const { Notice } = require('../models');
const { serverError } = require('../serverError');

const SHOWN = 30;
const forPerson = (n) => ({ NoticeID: String(n._id), AppID: n.AppID, AppUID: n.AppUID, StudentName: n.StudentName, Kind: n.Kind, Detail: n.Detail || '', At: n.At, Read: !!n.ReadAt });

// The newest notices, and how many are not read yet
router.get('/', async (req, res) => {
  try {
    const mine = { MemberID: req.user.memberID };
    const [notices, unread] = await Promise.all([
      Notice.find(mine).sort({ At: -1 }).limit(SHOWN),
      Notice.countDocuments({ ...mine, ReadAt: null }),
    ]);
    res.json({ success: true, notices: notices.map(forPerson), unread });
  } catch(e) { serverError(res, e); }
});

// Mark as read: everything, the notices about one application (when the person opens it), or one notice
router.post('/read', async (req, res) => {
  try {
    const query = { MemberID: req.user.memberID, ReadAt: null };
    if (req.body?.noticeId !== undefined) {
      if (typeof req.body.noticeId !== 'string' || !/^[a-f0-9]{24}$/i.test(req.body.noticeId)) return res.status(400).json({ success: false, message: 'Invalid notice' });
      query._id = req.body.noticeId;
    } else if (req.body?.appId !== undefined) {
      const appId = Number(req.body.appId);
      if (!Number.isInteger(appId) || appId < 1) return res.status(400).json({ success: false, message: 'Invalid application' });
      query.AppID = appId;
    }
    await Notice.updateMany(query, { $set: { ReadAt: new Date() } });
    res.json({ success: true });
  } catch(e) { serverError(res, e); }
});

module.exports = router;
