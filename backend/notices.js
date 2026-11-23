// notices.js — Telling the applicant that something happened to their application, inside the portal (spec R29, R44).
// One place that makes the notices, so email (or WhatsApp) can later be sent from here too.
const { Notice } = require('./models');
const { logError } = require('./serverError');

// A notice never stops the decision or the payment it is about: if it cannot be saved, that is logged and the work goes on
async function notifyApplicant(app, kind) {
  try {
    await Notice.create({ MemberID: app.MemberID, FamilyID: app.FamilyID, AppID: app.AppID, AppUID: app.AppUID || '', StudentName: app.ApplicantName || '', Kind: kind });
  } catch (e) {
    logError(e);
  }
}

module.exports = { notifyApplicant };
