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

// ── Busy or Away, set by the person (spec R74; owner, 20 Dec 2026) ──
// It only says so to colleagues: no rule changes with it. It always ends on its own.
const BUSY_HOURS = { '1h': 1, '2h': 2, '4h': 4 };
const AWAY_DAYS = [1, 3, 7];
const AWAY_MAX_DAYS = 31;
const IST_MS = 330 * 60000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The last moment of an India day, `n` days after today
const endOfIndiaDay = (now, n = 0) => new Date((indiaDay(now) + n + 1) * DAY_MS - IST_MS - 1);
const inIndia = (at) => new Date(new Date(at).getTime() + IST_MS);
const clock = (at) => {
  const t = inIndia(at);
  const h = t.getUTCHours();
  return `${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
const dayMonth = (at) => { const t = inIndia(at); return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`; };

// What the person chose, as { Kind, Until }, worked out here from the choice (never a time sent by the browser);
// or { error }. { kind: null } clears it.
function statusFrom(body = {}, now = new Date()) {
  if (body.kind === null || body.kind === '') return { value: null };
  if (body.kind === 'Busy') {
    if (body.for === 'today') return { value: { Kind: 'Busy', Until: endOfIndiaDay(now) } };
    const hours = Object.hasOwn(BUSY_HOURS, body.for) ? BUSY_HOURS[body.for] : null;
    if (!hours) return { error: 'Please choose for how long: 1 hour, 2 hours, 4 hours or the rest of today.' };
    return { value: { Kind: 'Busy', Until: new Date(now.getTime() + hours * 3600000) } };
  }
  if (body.kind === 'Away') {
    if (typeof body.until === 'string') {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(body.until);
      const day = m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS) : NaN;
      const ahead = day - indiaDay(now);
      if (!m || !Number.isFinite(ahead) || new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDate() !== +m[3]) return { error: 'Please choose the date you are back.' };
      if (ahead < 0) return { error: 'Please choose today or a later date.' };
      if (ahead > AWAY_MAX_DAYS) return { error: `Away can be set for up to ${AWAY_MAX_DAYS} days.` };
      return { value: { Kind: 'Away', Until: endOfIndiaDay(now, ahead) } };
    }
    if (!AWAY_DAYS.includes(body.days)) return { error: 'Please choose for how long: until tomorrow, 3 days, a week, or until a date.' };
    return { value: { Kind: 'Away', Until: endOfIndiaDay(now, body.days) } };
  }
  return { error: 'Please choose Busy or Away.' };
}

// The status in words, while it lasts: { Status, StatusText }, or null once it has ended (or none was set)
function statusOf(status, now = new Date()) {
  if (!status || !['Busy', 'Away'].includes(status.Kind) || !status.Until || new Date(status.Until) <= now) return null;
  const until = new Date(status.Until);
  const restOfToday = until.getTime() === endOfIndiaDay(now).getTime();
  const text = status.Kind === 'Busy'
    ? (restOfToday ? 'Busy for the rest of today' : `Busy until ${clock(until)}`)
    : (restOfToday ? 'Away for the rest of today' : `Away until ${dayMonth(until)}`);
  return { Status: status.Kind, StatusText: text };
}

module.exports = { presenceOf, noteActive, ONLINE_MS, statusFrom, statusOf, endOfIndiaDay, AWAY_MAX_DAYS };
