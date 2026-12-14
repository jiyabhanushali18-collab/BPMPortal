// scripts/make-admin.js — Set up the very first staff, from the server. The first Administrator is made this way, and
// also the first Verifier: in the portal a staff role needs a family a Verifier has accepted (owner, 10 Dec 2026), and
// a Verifier never decides their own family, so the first one cannot be given the role there. After that,
// Administrators give roles from the portal, and the first staff's families are accepted by another Verifier.
// Usage: node scripts/make-admin.js their-google-email@example.com [Admin|Verifier]
// The person must have signed in to the portal once, so they have an account.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const { Member } = require('../models');

(async () => {
  const email = (process.argv[2] || '').trim().toLowerCase();
  const role = process.argv[3] || 'Admin';
  if (!email || !['Admin', 'Verifier'].includes(role)) {
    console.error('Usage: node scripts/make-admin.js their-google-email@example.com [Admin|Verifier]');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/KutumbSevaDB');
  const member = await Member.findOne({ Email: email });
  if (!member) {
    console.error(`No account found for ${email}. Ask them to sign in to the portal once, then run this again.`);
    process.exit(1);
  }
  member.Role = role;
  await member.save();
  console.log(`${member.Name} (${email}) is now ${role === 'Admin' ? 'an Administrator' : 'a Verifier'}.`);
  await mongoose.disconnect();
})().catch((err) => { console.error(err.message); process.exit(1); });
