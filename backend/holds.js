// holds.js — One staff member works on an application at a time (spec §7.1.2, R68–R72)
//
// A staff member of the stage's role takes an application from the shared list, and only they act on it.
// It leaves them only when they hand it back or pass it to a colleague of the same role, when it has been quiet
// for the set number of days (they are emailed the day before), or when the Administrator reassigns it.
// Every change of holder also bumps the application's version, so a decision saved from an older copy is refused.
const { Application, Member, AuditLog } = require('./models');
const { getSetting, HOLD_QUIET_DAYS, HOLD_MAX, HOLD_DEFAULTS } = require('./settings');
const mailer = require('./mailer');

const DAY = 86400000;

const FREE = { HeldBy: null, HeldByName: '', HeldSince: null, HeldActiveAt: null, ReleaseWarnedAt: null };
const heldBy = (person, now = new Date()) => ({ HeldBy: person.MemberID, HeldByName: person.Name, HeldSince: now, HeldActiveAt: now, ReleaseWarnedAt: null });

async function holdSettings() {
  return {
    quietDays: await getSetting(HOLD_QUIET_DAYS, HOLD_DEFAULTS[HOLD_QUIET_DAYS]),
    maxHeld: await getSetting(HOLD_MAX, HOLD_DEFAULTS[HOLD_MAX]),
  };
}

const holds = (app, user) => app.HeldBy != null && app.HeldBy === user.memberID;

// When the application goes back to the list if nobody works on it
const releasesOn = (app, quietDays) => (app.HeldActiveAt ? new Date(new Date(app.HeldActiveAt).getTime() + quietDays * DAY) : null);

const heldCount = (memberId) => Application.countDocuments({ HeldBy: memberId });

const record = (by, action, app, detail = {}) => AuditLog.create({
  ByMemberID: by.memberID ?? 0, ByName: by.name || 'Portal', Action: action, Target: app.AppUID, Detail: { appId: app.AppID, ...detail },
});

// Change the holder only if the application is still as it was read: same holder, same stage.
// Returns true if this change won.
async function changeHolder(app, set) {
  const r = await Application.updateOne(
    { AppID: app.AppID, HeldBy: app.HeldBy ?? null, CurrentStep: app.CurrentStep, Status: app.Status },
    { $set: set, $inc: { __v: 1 } },
  );
  return r.modifiedCount === 1;
}

// The holder worked on it, so the quiet days start again
const touch = (app, user) => Application.updateOne(
  { AppID: app.AppID, HeldBy: user.memberID },
  { $set: { HeldActiveAt: new Date(), ReleaseWarnedAt: null } },
);

// Put quiet applications back on the list, and email the holders of those that go back tomorrow.
// Run every hour by the server, and before the queue is shown, so nothing waits on the timer.
async function sweep() {
  const { quietDays } = await holdSettings();
  const now = Date.now();
  const quiet = await Application.find({ HeldBy: { $ne: null }, HeldActiveAt: { $lt: new Date(now - quietDays * DAY) } });
  for (const app of quiet) {
    const from = app.HeldBy;
    const r = await Application.updateOne(
      { AppID: app.AppID, HeldBy: from, HeldActiveAt: app.HeldActiveAt },
      { $set: FREE, $inc: { __v: 1 } },
    );
    if (r.modifiedCount === 1) await record({}, 'application back on the list (quiet)', app, { from, quietDays });
  }
  const soon = await Application.find({ HeldBy: { $ne: null }, ReleaseWarnedAt: null, HeldActiveAt: { $lt: new Date(now - (quietDays - 1) * DAY) } });
  for (const app of soon) {
    const claimed = await Application.updateOne({ AppID: app.AppID, HeldBy: app.HeldBy, ReleaseWarnedAt: null }, { $set: { ReleaseWarnedAt: new Date() } });
    if (claimed.modifiedCount !== 1) continue;
    warn(app).catch((e) => console.error('Hold reminder email failed:', e.code || e.name));
  }
}

// Only the application number goes in the email, never the family's details
async function warn(app) {
  const person = await Member.findOne({ MemberID: app.HeldBy });
  if (!person || !person.Email) return;
  const link = `${process.env.FRONTEND_URL || 'https://bpmportal-frontend.vercel.app'}/review/${app.AppID}`;
  await mailer.sendMail({
    to: person.Email,
    subject: `${app.AppUID} goes back to the shared list tomorrow`,
    text: `Hello ${person.Name},\n\nYou have not worked on application ${app.AppUID} for a while. Unless you do, it goes back to the shared list tomorrow so a colleague can pick it up.\n\nOpen it here:\n${link}\n\nIf you cannot get to it, you can hand it back or pass it to a colleague yourself.`,
  });
}

module.exports = { FREE, heldBy, holdSettings, holds, releasesOn, heldCount, record, changeHolder, touch, sweep };
