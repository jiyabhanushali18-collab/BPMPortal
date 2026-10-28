// routes/applications.js — MongoDB / Mongoose Version
// The applicant and family always come from the signed-in session, never from the request body.
const express = require('express');
const router  = express.Router();
const { Application, WorkflowStep, getNextSequence } = require('../models');
const { isStaff } = require('../middleware/auth');

router.get('/member/:memberId', async (req, res) => {
  try {
    const memberId = parseInt(req.params.memberId);
    if (memberId !== req.user.memberID) {
      return res.status(403).json({ success: false, message: 'You do not have access to these applications.' });
    }
    const applications = await Application.find({ MemberID: memberId }).sort({ AppID: -1 });
    res.json({ success: true, applications });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/submit', async (req, res) => {
  try {
    const { applicantName, category, subCategory, academicYear, courseName, institutionName, marksPercent, amountRequested, remarks } = req.body;
    const amount = parseFloat(amountRequested);
    if (typeof applicantName !== 'string' || !applicantName.trim() || typeof category !== 'string' || !category.trim() || !(amount > 0)) {
      return res.status(400).json({ success: false, message: 'Required fields missing' });
    }

    const appId = await getNextSequence('appId');
    const appUid = 'APP-24-' + String(appId).padStart(4, '0');

    const app = await Application.create({
      AppID: appId,
      AppUID: appUid,
      MemberID: req.user.memberID,
      FamilyID: req.user.familyId,
      ApplicantName: applicantName.trim(),
      Category: category,
      SubCategory: subCategory || '',
      AcademicYear: academicYear || '2023-24',
      CourseName: courseName || '',
      InstitutionName: institutionName || '',
      MarksPercent: parseFloat(marksPercent) || 0,
      AmountRequested: amount,
      ApprovedAmount: 0,
      Status: 'Submitted',
      CurrentStep: 1,
      Remarks: remarks || ''
    });

    const steps = [
      { AppID: appId, StepNumber: 1, StepName: 'Document check', Status: 'In Progress' },
      { AppID: appId, StepNumber: 2, StepName: 'Committee review', Status: 'Pending' },
      { AppID: appId, StepNumber: 3, StepName: 'Financial approval', Status: 'Pending' },
      { AppID: appId, StepNumber: 4, StepName: 'Disbursement', Status: 'Pending' }
    ];
    await WorkflowStep.insertMany(steps);

    res.json({ success: true, application: app, message: `Application ${appUid} submitted successfully!` });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/:id/workflow', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });

    const app = await Application.findOne({ AppID: appId });
    if (!app || (app.FamilyID !== req.user.familyId && !isStaff(req.user.role))) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    const steps = await WorkflowStep.find({ AppID: appId }).sort({ StepNumber: 1 });
    res.json({ success: true, steps });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
