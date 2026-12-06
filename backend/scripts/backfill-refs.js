// scripts/backfill-refs.js — Give every accepted family a reference (like BPM-NANDA-0001) and the date they joined.
//
//   npm run backfill:refs     do it
//
// Families are numbered in the order they were accepted. The date they joined is the day they were accepted.
// Safe to run again: a family that already has a reference is left alone, and numbers are never reused.
// A reference made earlier with a year on the end (BPM-NANDA-0001-2026) loses the year, and its joining date is saved.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const { Household } = require('../models');
const { assignReference } = require('../familyRef');

const URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/KutumbSevaDB';
const joinedOn = (h) => h.DecidedAt || h.RegisteredAt || new Date();

async function main() {
  await mongoose.connect(URI);
  const accepted = await Household.find({ Status: 'Accepted' });
  let tidied = 0;
  for (const h of accepted.filter((x) => x.FamilyRef)) {
    const ref = h.FamilyRef.replace(/^(BPM-[A-Z0-9]+-\d{4})-\d{4}$/, '$1');
    if (ref !== h.FamilyRef || !h.JoinedAt) {
      await Household.updateOne({ FamilyID: h.FamilyID }, { $set: { FamilyRef: ref, JoinedAt: h.JoinedAt || joinedOn(h) } });
      tidied += 1;
    }
  }
  const waiting = accepted.filter((x) => !x.FamilyRef).sort((a, b) => new Date(joinedOn(a)) - new Date(joinedOn(b)));
  for (const h of waiting) await assignReference(h, joinedOn(h));
  console.log(`Gave ${waiting.length} accepted ${waiting.length === 1 ? 'family' : 'families'} a reference; tidied ${tidied} that had one.`);
  await mongoose.disconnect();
}

main().catch(() => { console.error('Could not finish. Nothing wrong was saved; run it again.'); process.exit(1); });
