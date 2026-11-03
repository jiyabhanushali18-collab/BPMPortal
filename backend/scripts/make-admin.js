// scripts/make-admin.js — Give someone the Administrator role. The first Administrator is made this way;
// after that, Administrators give roles from the portal.
// Usage: node scripts/make-admin.js their-google-email@example.com
// The person must have signed in to the portal once, so they have an account.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const { Member } = require('../models');

(async () => {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email) {
    console.error('Usage: node scripts/make-admin.js their-google-email@example.com');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/KutumbSevaDB');
  const member = await Member.findOne({ Email: email });
  if (!member) {
    console.error(`No account found for ${email}. Ask them to sign in to the portal once, then run this again.`);
    process.exit(1);
  }
  member.Role = 'Admin';
  await member.save();
  console.log(`${member.Name} (${email}) is now an Administrator.`);
  await mongoose.disconnect();
})().catch((err) => { console.error(err.message); process.exit(1); });
