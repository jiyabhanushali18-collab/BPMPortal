// routes/documents.js — Documents attached to an application
// A family can add and remove its own documents while the application is open.
// Staff can read documents of other families' applications (never their own family's).
const express = require('express');
const { isCommittee, isTrustee } = require('../roles');
const multer = require('multer');
const router = express.Router();
const { Application, ApplicationDocument, AuditLog, getNextSequence } = require('../models');
const { getSetting, DOCUMENT_ROLES, DOCUMENT_ROLES_DEFAULT } = require('../settings');
const { isStaff } = require('../middleware/auth');
const storage = require('../storage');
const { isInPerson } = require('./eligibility');
const { MAX_BYTES, MAX_PER_TYPE, MAX_PER_APPLICATION, sniffType } = require('../documentRules');
const { serverError } = require('../serverError');
const { holds, touch } = require('../holds');

// A setting may name a base role (Committee or Trustee); the new named roles have the same access.
function allowedForRole(role, allowed) {
  if (!Array.isArray(allowed)) return false;
  return allowed.some((r) => r === role || (r === 'Committee' && isCommittee(role)) || (r === 'Trustee' && isTrustee(role)));
}

// A submitted application is locked. Its documents can change only while the office has sent it back for corrections.
const EDITABLE_STATUS = 'Returned for corrections';
const LOCKED_MESSAGE = 'This application has been sent to the office, so it cannot be changed. If the office needs something, it will send the application back to you.';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 4 } });

const describe = (d) => ({
  DocID: d.DocID,
  DocType: d.DocType,
  FileName: d.FileName,
  MimeType: d.MimeType,
  Size: d.Size,
  Status: d.Status,
  Note: d.Note,
  UploadedAt: d.UploadedAt,
});

// Find the application, only if it belongs to the caller's family (or the caller is staff in another family)
async function loadApplication(req, res) {
  const appId = parseInt(req.params.id);
  if (Number.isNaN(appId)) {
    res.status(400).json({ success: false, message: 'Invalid application' });
    return null;
  }
  const app = await Application.findOne({ AppID: appId });
  const own = Boolean(app) && app.FamilyID === req.user.familyId;
  const staff = Boolean(app) && !own && isStaff(req.user.role);
  if (!app || !(own || staff)) {
    res.status(404).json({ success: false, message: 'Application not found' });
    return null;
  }
  return { app, own };
}

router.get('/:id/documents', async (req, res) => {
  try {
    const found = await loadApplication(req, res);
    if (!found) return;
    const documents = await ApplicationDocument.find({ AppID: found.app.AppID }).sort({ DocID: 1 });
    res.json({
      success: true,
      checklist: (found.app.Details?.result?.documents || []).map((name) => ({
        name,
        inPerson: isInPerson(name),
        handIn: (found.app.Details?.handIn || []).includes(name),
      })),
      documents: documents.map(describe),
      canChange: found.own && found.app.Status === EDITABLE_STATUS,
    });
  } catch (e) { serverError(res, e); }
});

const readFile = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'This file is larger than 5 MB.' : 'We could not read this file.';
    res.status(400).json({ success: false, message });
  });
};

router.post('/:id/documents', readFile, async (req, res) => {
  try {
    if (!storage.isConfigured()) {
      return res.status(503).json({ success: false, message: 'Document upload is not set up yet. Please try again later.' });
    }
    const found = await loadApplication(req, res);
    if (!found) return;
    if (!found.own) return res.status(403).json({ success: false, message: 'Only the family can add documents.' });
    if (found.app.Status !== EDITABLE_STATUS) {
      return res.status(409).json({ success: false, message: LOCKED_MESSAGE });
    }

    const docType = typeof req.body.docType === 'string' ? req.body.docType : '';
    const checklist = found.app.Details?.result?.documents || [];
    if (!checklist.includes(docType) || isInPerson(docType)) {
      return res.status(400).json({ success: false, message: 'That document is not on the list for this application.' });
    }
    if (!req.file) return res.status(400).json({ success: false, message: 'Please choose a file.' });

    const type = sniffType(req.file.buffer);
    if (!type) return res.status(400).json({ success: false, message: 'Please upload a PDF, JPG or PNG file.' });

    const existing = await ApplicationDocument.find({ AppID: found.app.AppID });
    if (existing.filter((d) => d.DocType === docType).length >= MAX_PER_TYPE) {
      return res.status(400).json({ success: false, message: `You can add up to ${MAX_PER_TYPE} files for each document.` });
    }
    if (existing.length >= MAX_PER_APPLICATION) {
      return res.status(400).json({ success: false, message: 'This application has reached the limit of files.' });
    }

    const key = storage.newKey(found.app.AppID, type.ext);
    await storage.save(key, req.file.buffer);
    try {
      const doc = await ApplicationDocument.create({
        DocID: await getNextSequence('documentId'),
        AppID: found.app.AppID,
        FamilyID: found.app.FamilyID,
        DocType: docType,
        FileName: String(req.file.originalname || 'document').slice(0, 120),
        StorageKey: key,
        MimeType: type.mime,
        Size: req.file.size,
        UploadedBy: req.user.memberID,
      });
      res.json({ success: true, document: describe(doc) });
    } catch (err) {
      await storage.remove(key); // don't leave a file with no record
      throw err;
    }
  } catch (e) { serverError(res, e); }
});

router.get('/:id/documents/:docId/file', async (req, res) => {
  try {
    const found = await loadApplication(req, res);
    if (!found) return;
    const doc = await ApplicationDocument.findOne({ DocID: parseInt(req.params.docId), AppID: found.app.AppID });
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    // Staff opening a family's document is always recorded, before it is shown (spec R27, P4).
    // If the record cannot be saved, the document is not shown. The family opening its own is not recorded.
    if (!found.own) {
      // Only the staff roles the Administrator allows may open documents (spec P18)
      const allowed = await getSetting(DOCUMENT_ROLES, DOCUMENT_ROLES_DEFAULT);
      if (!allowedForRole(req.user.role, allowed)) {
        return res.status(403).json({ success: false, message: 'Your role cannot open documents. Ask the Administrator if you need to.' });
      }
      await AuditLog.create({
        ByMemberID: req.user.memberID, ByName: req.user.name, Action: 'document opened',
        Target: found.app.AppUID || String(found.app.AppID),
        Detail: { appId: found.app.AppID, docId: doc.DocID, docType: doc.DocType, role: req.user.role },
      });
    }

    const stream = storage.open(doc.StorageKey);
    stream.on('error', () => {
      if (!res.headersSent) res.status(404).json({ success: false, message: 'Document not found' });
      else res.destroy();
    });
    res.set({
      'Content-Type': doc.MimeType,
      'Content-Disposition': `inline; filename="${doc.FileName.replace(/[^\w.\- ]/g, '_')}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    stream.pipe(res);
  } catch (e) { serverError(res, e); }
});

router.delete('/:id/documents/:docId', async (req, res) => {
  try {
    const found = await loadApplication(req, res);
    if (!found) return;
    if (!found.own) return res.status(403).json({ success: false, message: 'Only the family can remove documents.' });
    if (found.app.Status !== EDITABLE_STATUS) {
      return res.status(409).json({ success: false, message: LOCKED_MESSAGE });
    }
    const doc = await ApplicationDocument.findOne({ DocID: parseInt(req.params.docId), AppID: found.app.AppID });
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });
    if (doc.Status === 'Accepted') {
      return res.status(409).json({ success: false, message: 'The office has accepted this document, so it cannot be removed.' });
    }
    await storage.remove(doc.StorageKey);
    await ApplicationDocument.deleteOne({ DocID: doc.DocID });
    res.json({ success: true });
  } catch (e) { serverError(res, e); }
});

// The office checks each document: accepted, or "Needs another look" with a note the family can read.
// Only the Verifier, Committee and Trustee do this, and never for their own household.
router.patch('/:id/documents/:docId', async (req, res) => {
  try {
    const found = await loadApplication(req, res);
    if (!found) return;
    if (found.own || !(req.user.role === 'Verifier' || isCommittee(req.user.role) || isTrustee(req.user.role))) {
      return res.status(403).json({ success: false, message: 'Only the office can check documents.' });
    }
    if (!['Submitted', 'In Review'].includes(found.app.Status)) {
      return res.status(409).json({ success: false, message: 'This application is not with the office right now.' });
    }
    // Only the person working on it checks its documents (spec R68)
    if (!holds(found.app, req.user)) {
      return res.status(409).json({ success: false, message: found.app.HeldBy != null ? `${found.app.HeldByName || 'A colleague'} is working on this application.` : 'Please take this application first.' });
    }
    const { status } = req.body;
    const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 300) : '';
    if (!['Accepted', 'Needs another look'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Please choose Accepted or Needs another look.' });
    }
    if (status === 'Needs another look' && !note) {
      return res.status(400).json({ success: false, message: 'Please say what is wrong, so the family can fix it.' });
    }
    const doc = await ApplicationDocument.findOne({ DocID: parseInt(req.params.docId), AppID: found.app.AppID });
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

    const saved = { Status: status, Note: status === 'Accepted' ? '' : note };
    await ApplicationDocument.updateOne({ DocID: doc.DocID }, { ...saved, CheckedBy: req.user.memberID, CheckedByName: req.user.name, CheckedAt: new Date() });
    await touch(found.app, req.user);
    res.json({ success: true, document: { ...describe(doc), ...saved } });
  } catch (e) { serverError(res, e); }
});

module.exports = router;
