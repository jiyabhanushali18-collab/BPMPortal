// presence.js — Who is around, for the Team list (spec R74; owner, 16 Dec 2026)
// For staff only, the server keeps the latest time each one used the portal, updated at most once a minute, never a
// history. The Team list shows it only in words ("Online now", "Active yesterday"): the time itself is never sent.
// Nothing is kept about families.
const { Member } = require('./models');

const ONLINE_MS = 5 * 60 * 1000; // used the portal in the last 5 minutes
const NOTE_EVERY_MS = 60 * 1000; // at most one write a minute for each person
const DAY_MS = 86400000;
// The day in India, where the team is, as a number of days
const indiaDay = (at) => Math.floor((new Date(at).getTime() + 330 * 60000) / DAY_MS);

// How recently someone used the portal, in plain words only
function presenceOf(lastActiveAt, now = new Date()) {
  if (!lastActiveAt) return { Online: false, Presence: 'Not active yet' };
  if (now - new Date(lastActiveAt) < ONLINE_MS) return { Online: true, Presence: 'Online now' };
  const days = indiaDay(now) - indiaDay(lastActiveAt);
  if (days <= 0) return { Online: false, Presence: 'Active today' };
  if (days === 1) return { Online: false, Presence: 'Active yesterday' };
  return { Online: false, Presence: `Active ${days} days ago` };
}

// Note that a staff member is using the portal. Never waits for, or fails, the request it rides on.
function noteActive(member, now = new Date()) {
  if (member.LastActiveAt && now - new Date(member.LastActiveAt) < NOTE_EVERY_MS) return;
  Member.updateOne({ MemberID: member.MemberID }, { $set: { LastActiveAt: now } }).catch(() => {});
}

module.exports = { presenceOf, noteActive, ONLINE_MS };
