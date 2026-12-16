// db.js — KutumbSeva v4 MongoDB Connection
const mongoose = require('mongoose');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

function getMongoUri() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error('MONGODB_URI is missing. Set it in backend/.env (on your own computer: mongodb://localhost:27017/KutumbSevaDB); there is no fallback.');
  }
  if (!/^mongodb(?:\+srv)?:\/\//i.test(uri)) {
    throw new Error('MONGODB_URI is invalid. It must start with mongodb:// or mongodb+srv://.');
  }
  return uri;
}

const connectDB = async () => {
  const uri = getMongoUri();
  try {
    const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    console.log(`✅ MongoDB connected${uri.startsWith('mongodb+srv://') ? ' (Atlas)' : ''}.`);
    // Once: mobile numbers now belong only to families sent to the office (spec §4.1, 15 Dec 2026)
    try { await require('./numbers').moveToSentOnly(); } catch (e) { console.error('❌ Could not move the mobile number rule:', e.message); }
    return conn;
  } catch (err) {
    const safeMessage = String(err.message || err.name || 'Unknown error')
      .replace(/mongodb(?:\+srv)?:\/\/[^\s'"<>]+/gi, '[redacted MongoDB URI]');
    throw new Error(`MongoDB connection failed: ${safeMessage}`);
  }
};

module.exports = connectDB;
