// routes/applications.js — MongoDB / Mongoose Version
// The applicant and family always come from the signed-in session, never from the request body.
const express = require('express');
const router  = express.Router();
const { Application, ApplicationDocument, FamilyMember, WorkflowStep, getNextSequence } = require('../models');
const { checkPolicy, cleanInput, isInPerson } = require('./eligibility');
const { isStaff } = require('../middleware/auth');

router.get('/member/:memberId', async (req, res) => {
  try {
    const memberId = parseInt(req.params.memberId);
    if (memberId !== req.user.memberID) {
      return res.status(403).json({ success: false, message: 'You do not have access to these applications.' });
    }
    const found = await Application.find({ MemberID: memberId }).sort({ AppID: -1 });
    const uploaded = await ApplicationDocument.find({ AppID: { $in: found.map((a) => a.AppID) } }).select('AppID DocType');
    res.json({ success: true, applications: found.map((a) => withDocumentCounts(a, uploaded)) });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// Add how many of the required documents have been uploaded (a document counts once, however many files it has)
function withDocumentCounts(app, uploaded) {
  const plain = typeof app.toObject === 'function' ? app.toObject() : app;
  const types = new Set(uploaded.filter((d) => d.AppID === plain.AppID).map((d) => d.DocType));
  const required = (plain.Details?.result?.documents || []).filter((name) => !isInPerson(name));
  return { ...plain, DocsRequired: required.length, DocsUploaded: required.filter((name) => types.has(name)).length };
}

// Academic year runs June to May, e.g. "2026-27"
function currentAcademicYear(now = new Date()) {
  const start = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

router.post('/submit', async (req, res) => {
  try {
    const { studentId, category, answers, requestedAmount, courseName, institutionName, remarks } = req.body;

    // The student must be someone in the caller's own household
    const student = await FamilyMember.findOne({ FamilyMemberID: parseInt(studentId), FamilyID: req.user.familyId });
    if (!student) {
      return res.status(400).json({ success: false, message: 'Please choose a student from your family.' });
    }

    // Work out the result on the server, so it never depends on what the browser says it is
    const input = { ...cleanInput(answers), appType: category === 'Loan' ? 'Loan' : 'Scholarship' };
    if (!(input.totalExpenses > 0)) {
      return res.status(400).json({ success: false, message: 'Please enter the total yearly costs.' });
    }
    const maximum = checkPolicy({ ...input, requestedAmount: 0 }).eligibleAmount;
    const asked = Math.max(parseFloat(requestedAmount) || 0, 0);
    const amount = maximum > 0 ? (asked > 0 ? Math.min(asked, maximum) : maximum) : asked;
    if (!(amount > 0)) {
      return res.status(400).json({ success: false, message: 'Please enter the amount you need.' });
    }
    const result = checkPolicy({ ...input, requestedAmount: amount });
    // Post-graduation is loan only, whatever was chosen
    const isLoan = result.loanOnly || input.appType === 'Loan';

    const appId = await getNextSequence('appId');
    const appUid = 'APP-' + String(new Date().getFullYear()).slice(2) + '-' + String(appId).padStart(4, '0');

    const app = await Application.create({
      AppID: appId,
      AppUID: appUid,
      MemberID: req.user.memberID,
      FamilyID: req.user.familyId,
      StudentID: student.FamilyMemberID,
      ApplicantName: student.Name,
      Category: isLoan ? 'Education Loan' : 'Scholarship',
      AcademicYear: currentAcademicYear(),
      CourseName: text(courseName),
      InstitutionName: text(institutionName),
      MarksPercent: input.lastResultPct,
      AmountRequested: amount,
      ApprovedAmount: 0,
      Status: 'Submitted',
      CurrentStep: 1,
      Remarks: text(remarks, 500),
      Details: { answers: input, result }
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

// One application, for its own page
router.get('/:id', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    const app = await Application.findOne({ AppID: appId });
    if (!app || (app.FamilyID !== req.user.familyId && !isStaff(req.user.role))) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    const uploaded = await ApplicationDocument.find({ AppID: appId }).select('AppID DocType');
    res.json({ success: true, application: withDocumentCounts(app, uploaded) });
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
