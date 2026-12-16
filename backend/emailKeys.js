// emailKeys.js — Fill in the mailbox key (people.js emailKey) where an older record has an email but no key.
// The key was added on 10 Dec 2026. Records saved before then had none, so verifying their email marked nobody, and
// the one-family-per-email checks and joining could not see them. Safe to run on every start.
const { FamilyMember, Member } = require('./models');
const { emailKey } = require('./people');

async function fillMissingEmailKeys() {
  let filled = 0;
  for (const model of [FamilyMember, Member]) {
    const missing = await model.find({ Email: { $gt: '' }, $or: [{ EmailKey: { $exists: false } }, { EmailKey: '' }] }).select('_id Email');
    for (const row of missing) {
      await model.updateOne({ _id: row._id }, { $set: { EmailKey: emailKey(row.Email) } });
      filled += 1;
    }
  }
  if (filled > 0) console.log(`Filled in the mailbox key for ${filled} older records.`);
  return filled;
}

module.exports = { fillMissingEmailKeys };
