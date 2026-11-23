// settings.js — Settings the Administrator can change
const { Setting } = require('./models');

// The amount up to which the committee can approve on its own. Above it, the Trustee / Treasurer decides.
// There is no default: until the Mandal decides, it is not set, and every amount goes to the Trustee / Treasurer.
const APPROVAL_THRESHOLD = 'approvalThreshold';
// Who works on an application (spec R72). Starting values until the Mandal decides (Q27, Q28).
const HOLD_QUIET_DAYS = 'holdQuietDays'; // days with no work before an application goes back to the shared list
const HOLD_MAX = 'holdMax'; // how many applications one person may hold at once
const HOLD_DEFAULTS = { [HOLD_QUIET_DAYS]: 3, [HOLD_MAX]: 5 };
// Who answers families' privacy questions (spec P13): { name, contact }. Not set until the Mandal names someone.
const PRIVACY_CONTACT = 'privacyContact';
// Which staff roles may open uploaded documents (spec P18). Until the Mandal decides (§7.1.1), every staff role may.
const DOCUMENT_ROLES = 'documentRoles';
const DOCUMENT_ROLES_DEFAULT = ['Verifier', 'Committee', 'Trustee', 'Admin'];

// The yearly budget (spec R32): { "2026-27": { scholarship, loan } }. No amounts until the Mandal decides them (Q7).
const BUDGET = 'budget';

async function getSetting(key, fallback = null) {
  const row = await Setting.findOne({ Key: key });
  return row && row.Value !== undefined ? row.Value : fallback;
}

async function setSetting(key, value) {
  await Setting.updateOne({ Key: key }, { Key: key, Value: value }, { upsert: true });
}

module.exports = { BUDGET, APPROVAL_THRESHOLD, HOLD_QUIET_DAYS, HOLD_MAX, HOLD_DEFAULTS, PRIVACY_CONTACT, DOCUMENT_ROLES, DOCUMENT_ROLES_DEFAULT, getSetting, setSetting };
