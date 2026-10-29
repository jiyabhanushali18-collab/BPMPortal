// routes/documents.js — Documents attached to an application
// A family can add and remove its own documents while the application is open.
// Staff can read documents of other families' applications (never their own family's).
const express = require('express');
const multer = require('multer');
const router = express.Router();
const { Application, ApplicationDocument, getNextSequence } = require('../models');
const { isStaff } = require('../middleware/auth');
const storage = require('../storage');
const { isInPerson } = require('./eligibility');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PER_TYPE = 5;
const MAX_PER_APPLICATION = 40;
// Documents can be added or removed only while the application is still open
const OPEN_STATUSES = ['Submitted', 'In Review'];

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 4 } });

// Decide the file type from its first bytes, not from the name or type the browser claims
function sniffType(buf) {
  if (buf.length >= 4 && buf.subarray(0, 4).toString('latin1') === '%PDF') return { mime: 'application/pdf', ext: '.pdf' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: '.png' };
  }
  return null;
}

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
      checklist: (found.app.Details?.result?.documents || []).map((name) => ({ name, inPerson: isInPerson(name) })),
      documents: documents.map(describe),
      canChange: found.own && OPEN_STATUSES.includes(found.app.Status),
    });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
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
    if (!OPEN_STATUSES.includes(found.app.Status)) {
      return res.status(409).json({ success: false, message: 'This application is closed, so documents can no longer be added.' });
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
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.get('/:id/documents/:docId/file', async (req, res) => {
  try {
    const found = await loadApplication(req, res);
    if (!found) return;
    const doc = await ApplicationDocument.findOne({ DocID: parseInt(req.params.docId), AppID: found.app.AppID });
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });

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
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

router.delete('/:id/documents/:docId', async (req, res) => {
  try {
    const found = await loadApplication(req, res);
    if (!found) return;
    if (!found.own) return res.status(403).json({ success: false, message: 'Only the family can remove documents.' });
    if (!OPEN_STATUSES.includes(found.app.Status)) {
      return res.status(409).json({ success: false, message: 'This application is closed, so documents can no longer be changed.' });
    }
    const doc = await ApplicationDocument.findOne({ DocID: parseInt(req.params.docId), AppID: found.app.AppID });
    if (!doc) return res.status(404).json({ success: false, message: 'Document not found' });
    if (doc.Status === 'Accepted') {
      return res.status(409).json({ success: false, message: 'The office has accepted this document, so it cannot be removed.' });
    }
    await storage.remove(doc.StorageKey);
    await ApplicationDocument.deleteOne({ DocID: doc.DocID });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
