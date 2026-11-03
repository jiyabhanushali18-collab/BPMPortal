// routes/applications.js — MongoDB / Mongoose Version
const express = require('express');
const router  = express.Router();
const { Application, WorkflowStep, getNextSequence } = require('../models');

router.get('/member/:memberId', async (req, res) => {
  try {
    const memberId = parseInt(req.params.memberId);
    const applications = await Application.find({ MemberID: memberId }).sort({ AppID: -1 });
    res.json({ success: true, applications });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.post('/submit', async (req, res) => {
  try {
    const { memberId, familyId, applicantName, category, subCategory, academicYear, courseName, institutionName, marksPercent, amountRequested, remarks } = req.body;
    if (!memberId || !applicantName || !category || !amountRequested) {
      return res.status(400).json({ success: false, message: 'Required fields missing' });
    }

    const appId = await getNextSequence('appId');
    const appUid = 'APP-24-' + String(appId).padStart(4, '0');

    const app = await Application.create({
      AppID: appId,
      AppUID: appUid,
      MemberID: memberId,
      FamilyID: familyId || 'FAM-DEFAULT',
      ApplicantName: applicantName,
      Category: category,
      SubCategory: subCategory || '',
      AcademicYear: academicYear || '2023-24',
      CourseName: courseName || '',
      InstitutionName: institutionName || '',
      MarksPercent: parseFloat(marksPercent) || 0,
      AmountRequested: parseFloat(amountRequested),
      ApprovedAmount: 0,
      Status: 'Submitted',
      CurrentStep: 1,
      Remarks: remarks || ''
    });

    const steps = [
      { AppID: appId, StepNumber: 1, StepName: 'Document & Initial Review', Status: 'In Progress' },
      { AppID: appId, StepNumber: 2, StepName: 'Committee Evaluation', Status: 'Pending' },
      { AppID: appId, StepNumber: 3, StepName: 'Financial Approval', Status: 'Pending' },
      { AppID: appId, StepNumber: 4, StepName: 'Disbursement', Status: 'Pending' }
    ];
    await WorkflowStep.insertMany(steps);

    res.json({ success: true, application: app, message: `Application ${appUid} submitted successfully!` });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/:id/workflow', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    const steps = await WorkflowStep.find({ AppID: appId }).sort({ StepNumber: 1 });
    res.json({ success: true, steps });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
