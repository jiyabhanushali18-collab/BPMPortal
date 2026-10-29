// routes/applications.js — MongoDB / Mongoose Version
// The applicant and family always come from the signed-in session, never from the request body.
const express = require('express');
const router  = express.Router();
const multer = require('multer');
const { Application, ApplicationDocument, FamilyMember, WorkflowStep, getNextSequence } = require('../models');
const storage = require('../storage');
const { MAX_BYTES, MAX_PER_TYPE, MAX_PER_APPLICATION, sniffType } = require('../documentRules');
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

// Documents the family has to upload: everything on the list except what is handed in at the office
function requiredDocuments(app) {
  const handIn = app.Details?.handIn || [];
  return (app.Details?.result?.documents || []).filter((name) => !isInPerson(name) && !handIn.includes(name));
}

// Add how many of the required documents have been uploaded (a document counts once, however many files it has)
function withDocumentCounts(app, uploaded) {
  const plain = typeof app.toObject === 'function' ? app.toObject() : app;
  const types = new Set(uploaded.filter((d) => d.AppID === plain.AppID).map((d) => d.DocType));
  const required = requiredDocuments(plain);
  return { ...plain, DocsRequired: required.length, DocsUploaded: required.filter((name) => types.has(name)).length };
}

// Academic year runs June to May, e.g. "2026-27"
function currentAcademicYear(now = new Date()) {
  const start = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const STEPS = ['Document check', 'Committee review', 'Financial approval', 'Disbursement'];

// Checks the student and works out the result and the amount, on the server, from the answers given.
// Used when an application is sent in and when a returned application is corrected.
async function computeApplication(body, familyId) {
  const { studentId, category, answers, requestedAmount } = body;

  // The student must be someone in the caller's own household
  const student = await FamilyMember.findOne({ FamilyMemberID: parseInt(studentId), FamilyID: familyId });
  if (!student) return { error: { status: 400, message: 'Please choose a student from your family.' } };

  // Work out the result on the server, so it never depends on what the browser says it is
  const input = { ...cleanInput(answers), appType: category === 'Loan' ? 'Loan' : 'Scholarship' };
  if (!(input.totalExpenses > 0)) return { error: { status: 400, message: 'Please enter the total yearly costs.' } };
  const maximum = checkPolicy({ ...input, requestedAmount: 0 }).eligibleAmount;
  const asked = Math.max(parseFloat(requestedAmount) || 0, 0);
  const amount = maximum > 0 ? (asked > 0 ? Math.min(asked, maximum) : maximum) : asked;
  if (!(amount > 0)) return { error: { status: 400, message: 'Please enter the amount you need.' } };
  const result = checkPolicy({ ...input, requestedAmount: amount });
  // Post-graduation is loan only, whatever was chosen
  const isLoan = result.loanOnly || input.appType === 'Loan';
  return { student, input, amount, result, isLoan };
}

// The application and its documents are sent together, in one request, and are locked from then on.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: MAX_PER_APPLICATION, fields: 4 } });
const readSubmission = (req, res, next) => {
  upload.array('files', MAX_PER_APPLICATION)(req, res, (err) => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'One of the files is larger than 5 MB.' : 'We could not read the files.';
    res.status(400).json({ success: false, message });
  });
};

router.post('/submit', readSubmission, async (req, res) => {
  const savedKeys = [];
  let appId = null;
  try {
    let body;
    try { body = JSON.parse(req.body.payload); } catch { body = null; }
    if (!body || typeof body !== 'object') return res.status(400).json({ success: false, message: 'Invalid request' });
    const { courseName, institutionName, remarks } = body;
    const files = req.files || [];
    const docTypes = Array.isArray(body.docTypes) ? body.docTypes : [];

    const worked = await computeApplication(body, req.user.familyId);
    if (worked.error) return res.status(worked.error.status).json({ success: false, message: worked.error.message });
    const { student, input, amount, result, isLoan } = worked;

    // Documents: every one on the list must be uploaded, or marked to be handed in at the office
    const uploadable = result.documents.filter((name) => !isInPerson(name));
    const handIn = [...new Set(Array.isArray(body.handIn) ? body.handIn : [])].filter((name) => uploadable.includes(name));
    if (docTypes.length !== files.length || docTypes.some((t) => !uploadable.includes(t))) {
      return res.status(400).json({ success: false, message: 'Some documents are not on the list for this application.' });
    }
    const missing = uploadable.filter((name) => !docTypes.includes(name) && !handIn.includes(name));
    if (missing.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Please add every document, or choose to hand it in at the office. Still missing: ${missing.join(', ')}.`,
      });
    }
    const types = files.map((file) => sniffType(file.buffer));
    if (types.some((t) => !t)) {
      return res.status(400).json({ success: false, message: 'Please upload PDF, JPG or PNG files only.' });
    }
    if (uploadable.some((name) => docTypes.filter((t) => t === name).length > MAX_PER_TYPE)) {
      return res.status(400).json({ success: false, message: `You can add up to ${MAX_PER_TYPE} files for each document.` });
    }
    if (files.length > 0 && !storage.isConfigured()) {
      return res.status(503).json({ success: false, message: 'Document upload is not set up yet. Please try again later.' });
    }

    appId = await getNextSequence('appId');
    const appUid = 'APP-' + String(new Date().getFullYear()).slice(2) + '-' + String(appId).padStart(4, '0');

    // Save the files first; if anything fails below, they are removed again
    const stored = [];
    for (let i = 0; i < files.length; i += 1) {
      const key = storage.newKey(appId, types[i].ext);
      await storage.save(key, files[i].buffer);
      savedKeys.push(key);
      stored.push({ key, type: types[i], file: files[i], docType: docTypes[i] });
    }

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
      Details: { answers: input, result, handIn },
      History: [{ At: new Date(), By: req.user.name, ByMemberID: req.user.memberID, ByRole: 'Family', Stage: 'Submitted', Action: 'submitted', From: '', To: 'Submitted' }]
    });

    for (const item of stored) {
      await ApplicationDocument.create({
        DocID: await getNextSequence('documentId'),
        AppID: appId,
        FamilyID: req.user.familyId,
        DocType: item.docType,
        FileName: String(item.file.originalname || 'document').slice(0, 120),
        StorageKey: item.key,
        MimeType: item.type.mime,
        Size: item.file.size,
        UploadedBy: req.user.memberID,
      });
    }

    await WorkflowStep.insertMany(STEPS.map((name, i) => ({
      AppID: appId, StepNumber: i + 1, StepName: name, Status: i === 0 ? 'In Progress' : 'Pending',
    })));

    res.json({ success: true, application: app, message: `Application ${appUid} submitted successfully!` });
  } catch(e) {
    // Leave nothing half-made behind
    await Promise.all(savedKeys.map((key) => storage.remove(key).catch(() => {})));
    if (appId !== null) {
      await Application.deleteOne({ AppID: appId }).catch(() => {});
      await ApplicationDocument.deleteMany({ AppID: appId }).catch(() => {});
      await WorkflowStep.deleteMany({ AppID: appId }).catch(() => {});
    }
    res.status(500).json({ success: false, message: e.message });
  }
});

// After the office sends an application back, the family fixes it and sends it in again
router.post('/:id/resubmit', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID !== req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    if (app.Status !== 'Returned for corrections') {
      return res.status(409).json({ success: false, message: 'This application has not been sent back to you.' });
    }
    const uploaded = await ApplicationDocument.find({ AppID: appId }).select('AppID DocType');
    const have = new Set(uploaded.map((d) => d.DocType));
    const missing = requiredDocuments(app).filter((name) => !have.has(name));
    if (missing.length > 0) {
      return res.status(400).json({ success: false, message: `Please add every document first. Still missing: ${missing.join(', ')}.` });
    }

    // It goes back to the start, to Document check
    const from = app.Status;
    app.Status = 'Submitted';
    app.CurrentStep = 1;
    app.History = [...(app.History || []), { At: new Date(), By: req.user.name, ByMemberID: req.user.memberID, ByRole: 'Family', Stage: 'Submitted', Action: 'sent in again', From: from, To: 'Submitted' }];
    app.UpdatedAt = new Date();
    await app.save();
    await WorkflowStep.updateMany({ AppID: appId, StepNumber: { $gt: 1 } }, { Status: 'Pending' });
    await WorkflowStep.updateOne({ AppID: appId, StepNumber: 1 }, { Status: 'In Progress', Comments: '' });

    res.json({ success: true, application: app, message: 'Application sent in again.' });
  } catch(e) { res.status(500).json({ success: false, message: e.message }); }
});

// While the office has sent an application back, the family can correct the answers as well as the documents.
// The student cannot be changed. The result, the amount and the document list are worked out again.
router.put('/:id/answers', async (req, res) => {
  try {
    const appId = parseInt(req.params.id);
    if (Number.isNaN(appId)) return res.status(400).json({ success: false, message: 'Invalid application' });
    const app = await Application.findOne({ AppID: appId });
    if (!app || app.FamilyID !== req.user.familyId) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }
    if (app.Status !== 'Returned for corrections') {
      return res.status(409).json({ success: false, message: 'This application has been sent to the office, so it cannot be changed.' });
    }

    const worked = await computeApplication({ ...req.body, studentId: app.StudentID }, req.user.familyId);
    if (worked.error) return res.status(worked.error.status).json({ success: false, message: worked.error.message });
    const { input, amount, result, isLoan } = worked;

    // Documents the family chose to hand in stay that way only if they are still on the list
    const uploadable = result.documents.filter((name) => !isInPerson(name));
    const handIn = (app.Details?.handIn || []).filter((name) => uploadable.includes(name));

    app.Category = isLoan ? 'Education Loan' : 'Scholarship';
    app.CourseName = text(req.body.courseName);
    app.InstitutionName = text(req.body.institutionName);
    app.MarksPercent = input.lastResultPct;
    app.AmountRequested = amount;
    app.Details = { answers: input, result, handIn };
    app.markModified?.('Details');
    app.UpdatedAt = new Date();
    await app.save();

    res.json({ success: true, application: app, message: 'Your changes are saved.' });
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
