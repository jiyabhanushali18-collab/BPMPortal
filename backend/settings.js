// settings.js — Settings the Administrator can change
const { Setting } = require('./models');

// The amount up to which the committee can approve on its own. Above it, the Trustee / Treasurer decides.
// There is no default: until the Mandal decides, it is not set, and every amount goes to the Trustee / Treasurer.
const APPROVAL_THRESHOLD = 'approvalThreshold';

async function getSetting(key, fallback = null) {
  const row = await Setting.findOne({ Key: key });
  return row && row.Value !== undefined ? row.Value : fallback;
}

async function setSetting(key, value) {
  await Setting.updateOne({ Key: key }, { Key: key, Value: value }, { upsert: true });
}

module.exports = { APPROVAL_THRESHOLD, getSetting, setSetting };
