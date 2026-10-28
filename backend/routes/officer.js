// routes/officer.js — MongoDB / Mongoose Version
const express = require('express');
const router  = express.Router();
const { Application, WorkflowStep, Member } = require('../models');

router.get('/applications', async (req, res) => {
  try {
    const apps = await Application.find().sort({ AppID: -1 });
    res.json({ success: true, applications: apps });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// Staff only (checked where this router is mounted).
router.post('/applications/:id/review', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    const { action, remarks, approvedAmount, extraGrantAmt, extraGrantReason } = req.body;
    const officerName = req.user.name;
    if (Number.isNaN(appId) || !['approve', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Invalid request' });
    }

    const app = await Application.findOne({ AppID: appId });
    if (!app) return res.status(404).json({ success: false, message: 'Application not found' });
    // Staff never act on their own family's application
    if (app.FamilyID === req.user.familyId) {
      return res.status(403).json({ success: false, message: 'You cannot review your own family\'s application.' });
    }

    if (action === 'approve') {
      const step = app.CurrentStep;
      await WorkflowStep.updateOne(
        { AppID: appId, StepNumber: step },
        { Status: 'Approved', ActionBy: officerName || 'Officer', ActionDate: new Date(), Comments: remarks || '' }
      );

      if (step < 4) {
        app.CurrentStep += 1;
        app.Status = 'In Review';
        await WorkflowStep.updateOne(
          { AppID: appId, StepNumber: app.CurrentStep },
          { Status: 'In Progress' }
        );
      } else {
        app.Status = 'Approved';
        app.ApprovedAmount = parseFloat(approvedAmount) || app.AmountRequested;
        app.ExtraGrantAmt = parseFloat(extraGrantAmt) || 0;
        app.ExtraGrantReason = extraGrantReason || '';
      }
    } else if (action === 'reject') {
      app.Status = 'Rejected';
      await WorkflowStep.updateOne(
        { AppID: appId, StepNumber: app.CurrentStep },
        { Status: 'Rejected', ActionBy: officerName || 'Officer', ActionDate: new Date(), Comments: remarks || '' }
      );
    }

    app.Remarks = remarks || app.Remarks;
    app.UpdatedAt = new Date();
    await app.save();

    res.json({ success: true, application: app, message: `Application ${action}d successfully` });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/stats', async (req, res) => {
  try {
    const totalApps = await Application.countDocuments();
    const approved = await Application.countDocuments({ Status: 'Approved' });
    const pending = await Application.countDocuments({ Status: { $in: ['Submitted', 'In Review'] } });
    const rejected = await Application.countDocuments({ Status: 'Rejected' });
    const totalMembers = await Member.countDocuments();

    res.json({
      success: true,
      stats: { totalApps, approved, pending, rejected, totalMembers }
    });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
