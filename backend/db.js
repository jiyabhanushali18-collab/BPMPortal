// db.js — KutumbSeva v4 MongoDB Connection
const mongoose = require('mongoose');
require('dotenv').config();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/KutumbSevaDB';

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(MONGODB_URI);
    console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    // Once: mobile numbers now belong only to families sent to the office (spec §4.1, 15 Dec 2026)
    try { await require('./numbers').moveToSentOnly(); } catch (e) { console.error('❌ Could not move the mobile number rule:', e.message); }
    // Once: older records with an email but no mailbox key get one, so verifying and joining can find them
    try { await require('./emailKeys').fillMissingEmailKeys(); } catch (e) { console.error('❌ Could not fill in the mailbox keys:', e.message); }
    // Once: applications lost by the old "Send back to the Committee" go back to the Education Committee (workflow.js)
    try {
      const count = await require('./workflow').repairSentBack(require('./models').Application);
      if (count) console.log(`Applications put back in front of the Education Committee: ${count}.`);
    } catch (e) { console.error('❌ Could not repair applications sent back to the Committee:', e.message); }
    try {
      const count = await require('./loanDisbursement').returnRejected(require('./models').Application);
      if (count) console.log(`Rejected bank details returned for correction instead: ${count}.`);
    } catch (e) { console.error('❌ Could not return rejected bank details:', e.message); }
    try {
      const { LoanDisbursement, Application } = require('./models');
      const count = await require('./loanDisbursement').recordPaidOnApplications(LoanDisbursement, Application);
      if (count) console.log(`Loan transfers added to their applications: ${count}.`);
    } catch (e) { console.error('❌ Could not add loan transfers to their applications:', e.message); }
    return conn;
  } catch (err) {
    console.error('❌ MongoDB Connection Error:', err.message);
    process.exit(1);
  }
};

module.exports = connectDB;
