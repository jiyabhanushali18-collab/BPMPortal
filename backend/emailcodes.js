// emailcodes.js — Verifying an email in a family with a one-time code (spec §4.1)
// A family member asks for a code; it is emailed to the email on that person's entry (from the database, never from the
// browser). The owner of the email reads it to the family member, who types it in. So a mistyped email is never
// verified: its owner does not know the family. One code verifies the email for everyone in the family who uses it.
// The email names nobody. Only a scrambled form of the code is kept, and it is never written to a log.

const crypto = require('crypto');
const { EmailCode, EmailOwner, FamilyMember, Member, AuditLog } = require('./models');
const mailer = require('./mailer');
const signins = require('./signins');
const devmode = require('./devmode');
const { emailKey, keyOf } = require('./people');

const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const WAIT_SECONDS = 60;
const MAX_PER_EMAIL_DAY = 5;
const MAX_PER_FAMILY_DAY = 20;
// Said in every code email, the same words for everyone: giving the code is agreeing to join, asks the office to move
// someone already in a family, and closes a family they started (owner, 10 and 25 Dec 2026; spec §4.8)
const WARNING = 'Giving it lets them add you to their family. If you are already in a family on Bharapar SETU, it asks the Mandal office to move you to theirs; the office checks it first. It also closes any family you started yourself on Bharapar SETU that was not sent to the Mandal.';

const NOT_VERIFIED = { EmailVerifiedAt: null, EmailVerifiedBy: null, EmailVerifiedByName: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KEEP_VERIFIED_HOURS = 24; // an email verified before its person is saved counts for a day
const CLAIM_FRESH_MINUTES = 60; // a family that has just claimed an email is saving it, so it keeps it meanwhile
const EMAIL_TAKEN = 'This email is already registered in another family. Please check the email, or use another one. If this person lives with you, call the Mandal office.';
// The day in India (where the families are), so daily limits start at midnight there
const indiaDay = (at) => new Date(at.getTime() + 330 * 60000).toISOString().slice(0, 10);
const scramble = (familyId, email, code) =>
  crypto.createHash('sha256').update(`${process.env.JWT_SECRET}:${familyId}:${email}:${code}`).digest();

// Whether an email saved on a person counts as verified, worked out on the server when the person is saved:
// unchanged keeps what it was; the email the saver signs in with is theirs (Google proved it); one already verified for
// someone else in this family stays verified. Anything else waits for a code.
async function verificationFor(req, email, familyId, existing = null) {
  if (!email) return { ...NOT_VERIFIED };
  const key = emailKey(email);
  if (existing && keyOf(existing) === key) {
    return { EmailVerifiedAt: existing.EmailVerifiedAt || null, EmailVerifiedBy: existing.EmailVerifiedBy ?? null, EmailVerifiedByName: existing.EmailVerifiedByName || '' };
  }
  // A Registration helper entering a family for someone is not that family's person: her own email waits for a code
  // like anyone's there (spec §4.7)
  const account = req.user.actingFor ? null : await Member.findOne({ MemberID: req.user.memberID });
  if (account && keyOf(account) === key) {
    return { EmailVerifiedAt: new Date(), EmailVerifiedBy: req.user.memberID, EmailVerifiedByName: req.user.name };
  }
  const same = (await FamilyMember.find({ FamilyID: familyId, EmailKey: key }))
    .find((p) => p.FamilyID === familyId && keyOf(p) === key && p.EmailVerifiedAt);
  if (same) return { EmailVerifiedAt: same.EmailVerifiedAt, EmailVerifiedBy: same.EmailVerifiedBy ?? null, EmailVerifiedByName: same.EmailVerifiedByName || '' };
  // Verified before the person was saved (their own family had to be closed first)
  const early = await EmailCode.findOne({ FamilyID: familyId, Email: key });
  if (early && early.VerifiedAt && Date.now() - new Date(early.VerifiedAt) < KEEP_VERIFIED_HOURS * 3600000) {
    return { EmailVerifiedAt: early.VerifiedAt, EmailVerifiedBy: early.VerifiedBy ?? null, EmailVerifiedByName: early.VerifiedByName || '' };
  }
  return { ...NOT_VERIFIED };
}

// ── One family per email (spec §4.1; owner, 15 Dec 2026) ──
// An email belongs to the family it is verified in (EmailOwner, one per mailbox). A copy typed in another family and
// never verified there blocks nobody: whoever the owner gives the code to has it.

// Whether another family has this email verified for someone (`except`: a family the owner started, that may be closed)
async function verifiedElsewhere(key, familyId, except = null) {
  return (await FamilyMember.find({ EmailKey: key }))
    .some((p) => keyOf(p) === key && p.EmailVerifiedAt && p.FamilyID !== familyId && p.FamilyID !== except);
}

// Whether a family still uses the email it owns: someone there has it verified, it was verified there for someone not
// saved yet, or the family claimed it just now and is saving it
async function holds(familyId, key, claimedAt) {
  if (claimedAt && Date.now() - new Date(claimedAt) < CLAIM_FRESH_MINUTES * 60000) return true;
  if ((await FamilyMember.find({ FamilyID: familyId, EmailKey: key })).some((p) => p.FamilyID === familyId && keyOf(p) === key && p.EmailVerifiedAt)) return true;
  const early = await EmailCode.findOne({ FamilyID: familyId, Email: key });
  return Boolean(early && early.VerifiedAt && Date.now() - new Date(early.VerifiedAt) < KEEP_VERIFIED_HOURS * 3600000);
}

// Whether another family has this email, before any code: then the family is asked to verify it first
async function heldElsewhere(key, familyId) {
  if (await verifiedElsewhere(key, familyId)) return true;
  const owner = await EmailOwner.findOne({ EmailKey: key });
  return Boolean(owner && owner.FamilyID !== familyId && await holds(owner.FamilyID, key, owner.At));
}

// Make the email this family's. The database allows one owner per mailbox, so of two families claiming it at the same
// moment only one gets it. It is taken over only from a family that no longer uses it, or from `except`.
async function claim(key, familyId, except = null) {
  if (await verifiedElsewhere(key, familyId, except)) return false;
  for (let i = 0; i < 3; i += 1) {
    const owner = await EmailOwner.findOne({ EmailKey: key });
    if (!owner) {
      try {
        await EmailOwner.create({ EmailKey: key, FamilyID: familyId, At: new Date() });
        return true;
      } catch (e) {
        if (e.code !== 11000) throw e;
        continue; // claimed at the same moment by someone else: look again
      }
    }
    if (owner.FamilyID === familyId) return true;
    if (owner.FamilyID !== except && await holds(owner.FamilyID, key, owner.At)) return false;
    if (await EmailOwner.findOneAndUpdate({ EmailKey: key, FamilyID: owner.FamilyID }, { $set: { FamilyID: familyId, At: new Date() } })) return true;
  }
  return false;
}

// The owner of the email gave the code. Everything is checked before anything changes: the email becomes this
// family's only if no other family has it, apart from a family the owner started themselves that may be closed, and
// only then is that family closed (owner, 10 and 15 Dec 2026). Otherwise nothing changes.
async function takeEmail(req, key, email) {
  const closable = await signins.closableFamilyOf(email, req.user.familyId);
  if (!(await claim(key, req.user.familyId, closable ? closable.familyId : null))) return { status: 409, error: EMAIL_TAKEN };
  if (closable) await signins.closeFamily(closable, req);
  return { ok: true };
}

// The person, in the caller's own family, whose email is to be verified; or why not
async function personFor(req, personId) {
  const person = await FamilyMember.findOne({ FamilyMemberID: personId, FamilyID: req.user.familyId });
  if (!person) return { status: 404, error: 'Member not found' };
  if (!person.Email) return { status: 400, error: 'There is no email to verify. Please add one first.' };
  if (person.EmailVerifiedAt) return { status: 409, error: 'This email is already verified.' };
  return { person };
}

async function sendCode(req, personId) {
  const found = await personFor(req, personId);
  if (found.error) return found;
  return sendTo(found.person.FamilyID, keyOf(found.person), found.person.Email);
}

// An email for someone not saved yet: when they started a family of their own, it is verified first (spec §4.1)
async function sendCodeToEmail(req, typed) {
  const email = String(typed || '').trim().toLowerCase().slice(0, 120);
  if (!EMAIL.test(email)) return { status: 400, error: 'Please enter a correct email address.' };
  return sendTo(req.user.familyId, emailKey(email), email);
}

// `key` is the mailbox the code is kept under; `email` is where it is sent, as typed
// Email codes are ON HOLD (owner, 26 Dec 2026; MASTER_SPEC §0.1): no code is emailed, and an email need not be verified
// before a family is sent. EMAIL_CODES=on (server setting) turns them back on, unchanged.
const enabled = () => process.env.EMAIL_CODES === 'on';

async function sendTo(familyId, key, email) {
  if (!enabled()) return { status: 409, error: 'Email codes are paused for now. Nothing needs to be verified: the family can be sent as it is.' };
  const now = new Date();
  const day = indiaDay(now);
  // No email server on a live setup: say so, rather than claim a code was sent, and count nothing (26 Dec 2026)
  if (!mailer.isConfigured() && !devmode.enabled()) {
    console.error('📧 Email code not sent: no SMTP server is set (SMTP_HOST)');
    return { status: 503, error: 'Email is not set up on the portal yet, so the code cannot be sent. Please tell the Mandal office.' };
  }
  const waiting = await EmailCode.findOne({ FamilyID: familyId, Email: key });
  if (waiting && waiting.SentAt && now - new Date(waiting.SentAt) < WAIT_SECONDS * 1000) {
    return { status: 429, error: 'A code was sent just now. Please wait a minute before sending another.' };
  }
  const sentToday = waiting && waiting.Day === day ? waiting.SentToday || 0 : 0;
  if (sentToday >= MAX_PER_EMAIL_DAY) {
    return { status: 429, error: `We have sent ${MAX_PER_EMAIL_DAY} codes to this email today. Please try again tomorrow.` };
  }
  const familyToday = (await EmailCode.find({ FamilyID: familyId }))
    .filter((c) => c.FamilyID === familyId && c.Day === day).reduce((n, c) => n + (c.SentToday || 0), 0);
  if (familyToday >= MAX_PER_FAMILY_DAY) {
    return { status: 429, error: 'Your family has sent many codes today. Please try again tomorrow.' };
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await EmailCode.updateOne(
    { FamilyID: familyId, Email: key },
    { $set: {
      CodeHash: scramble(familyId, key, code).toString('hex'), ExpiresAt: new Date(now.getTime() + CODE_MINUTES * 60000),
      Tries: 0, SentAt: now, SentToday: sentToday + 1, Day: day, DeleteAt: new Date(now.getTime() + 24 * 3600000),
    } },
    { upsert: true }
  );
  try {
    await mailer.sendMail({
      to: email,
      subject: 'Your Bharapar SETU code',
      text: `Your Bharapar SETU code is ${code}.\n\nGive it only to the family member who is adding you on Bharapar SETU. ${WARNING} It works for ${CODE_MINUTES} minutes.\n\nIf you do not know why you got this, ignore this email.`,
      html: `<p>Your Bharapar SETU code is <strong style="font-size:20px;letter-spacing:2px">${code}</strong>.</p>`
        + `<p>Give it only to the family member who is adding you on Bharapar SETU. ${WARNING} `
        + `It works for ${CODE_MINUTES} minutes.</p><p>If you do not know why you got this, ignore this email.</p>`,
    });
  } catch (e) {
    // Only the kind of failure (for example ETIMEDOUT, or EAUTH for a wrong password), never the address or the code
    console.error(`📧 Email code not sent: ${e.code || e.responseCode || 'error'}`);
    // On a development setup the code still works and is shown on screen, so testing is not stopped by the email service
    if (devmode.enabled()) return { message: 'Test mode: the email could not be sent, so use the code shown here.', debugCode: code };
    // A code that never went out does not count towards the day's limit, nor make anyone wait a minute (26 Dec 2026)
    await EmailCode.updateOne({ FamilyID: familyId, Email: key }, { $set: { CodeHash: '', ExpiresAt: null, SentAt: null, SentToday: sentToday, Day: day } });
    return { status: 502, error: 'We could not send the email just now. Please try again in a few minutes.' };
  }
  // On a development setup only (test sign-in on, never production), the code is also shown on screen, so the flow can
  // be tried without an email service (spec §4.1)
  return { message: `We sent a code to ${email}. Ask them for it and type it here.`, ...(devmode.enabled() ? { debugCode: code } : {}) };
}

// Every try counts before the code is looked at, so tries made at the same moment cannot get round the limit
async function verifyCode(req, personId, typed) {
  const found = await personFor(req, personId);
  if (found.error) return found;
  const person = found.person;
  const checked = await checkCode(req, person.FamilyID, keyOf(person), typed);
  if (checked.error) return checked;
  const taken = await takeEmail(req, keyOf(person), person.Email);
  if (taken.error) {
    // The owner gave the code, but they are in another family: a move waits for the office (spec §4.8)
    const moved = await require('./moves').request(req, person, keyOf(person));
    return moved || taken;
  }
  const at = new Date();
  // Everyone in the family with this mailbox, found by the email itself too, so a record saved without a key is not missed
  const key = keyOf(person);
  const sharing = (await FamilyMember.find({ FamilyID: person.FamilyID })).filter((p) => p.FamilyID === person.FamilyID && keyOf(p) === key);
  await FamilyMember.updateMany(
    { FamilyID: person.FamilyID, FamilyMemberID: { $in: sharing.map((p) => p.FamilyMemberID) } },
    { $set: { EmailKey: key, EmailVerifiedAt: at, EmailVerifiedBy: req.user.memberID, EmailVerifiedByName: req.user.name } }
  );
  await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: person.FamilyID, Action: 'email verified', Target: person.Name });
  return { message: 'The email is verified.' };
}

// The code for an email whose person is not saved yet: kept as verified for a day, so saving them finds it
async function verifyCodeForEmail(req, typedEmail, typed) {
  const email = String(typedEmail || '').trim().toLowerCase().slice(0, 120);
  if (!EMAIL.test(email)) return { status: 400, error: 'Please enter a correct email address.' };
  const checked = await checkCode(req, req.user.familyId, emailKey(email), typed);
  if (checked.error) return checked;
  const taken = await takeEmail(req, emailKey(email), email);
  if (taken.error) return taken;
  await EmailCode.updateOne(
    { FamilyID: req.user.familyId, Email: emailKey(email) },
    { $set: { VerifiedAt: new Date(), VerifiedBy: req.user.memberID, VerifiedByName: req.user.name } }
  );
  await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: req.user.familyId, Action: 'email verified', Target: '' });
  return { message: 'The email is verified. You can save them now.' };
}

async function checkCode(req, familyId, key, typed) {
  const email = key; // codes are kept under the mailbox
  const code = String(typed || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(code)) return { status: 400, error: 'Please enter the 6-digit code.' };
  const waiting = await EmailCode.findOne({ FamilyID: familyId, Email: email });
  if (!waiting || !waiting.CodeHash) return { status: 400, error: 'Please send a code first.' };
  if (!waiting.ExpiresAt || new Date(waiting.ExpiresAt) < new Date()) return { status: 410, error: 'This code has expired. Please send a new one.' };
  const counted = await EmailCode.findOneAndUpdate(
    { FamilyID: familyId, Email: email, Tries: { $lt: MAX_TRIES } },
    { $inc: { Tries: 1 } },
    { new: true }
  );
  if (!counted || counted.CodeHash !== waiting.CodeHash) return { status: 429, error: 'Too many wrong codes. Please send a new one.' };
  const right = crypto.timingSafeEqual(Buffer.from(counted.CodeHash, 'hex'), scramble(familyId, email, code));
  if (!right) {
    const left = MAX_TRIES - counted.Tries;
    if (left <= 0) return { status: 429, error: 'Too many wrong codes. Please send a new one.' };
    return { status: 400, error: `That code is not right. Please check it. ${left} ${left === 1 ? 'try' : 'tries'} left.` };
  }
  await EmailCode.updateOne({ FamilyID: familyId, Email: email }, { $set: { CodeHash: '', ExpiresAt: null } });
  return { ok: true };
}

module.exports = { enabled, NOT_VERIFIED, EMAIL_TAKEN, verificationFor, heldElsewhere, claim, sendCode, verifyCode, sendCodeToEmail, verifyCodeForEmail };
