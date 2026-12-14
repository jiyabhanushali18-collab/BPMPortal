// emailcodes.js — Verifying an email in a family with a one-time code (spec §4.1)
// A family member asks for a code; it is emailed to the email on that person's entry (from the database, never from the
// browser). The owner of the email reads it to the family member, who types it in. So a mistyped email is never
// verified: its owner does not know the family. One code verifies the email for everyone in the family who uses it.
// The email names nobody. Only a scrambled form of the code is kept, and it is never written to a log.

const crypto = require('crypto');
const { EmailCode, FamilyMember, Member, AuditLog } = require('./models');
const mailer = require('./mailer');
const signins = require('./signins');
const { emailKey, keyOf } = require('./people');

const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const WAIT_SECONDS = 60;
const MAX_PER_EMAIL_DAY = 5;
const MAX_PER_FAMILY_DAY = 20;
// Said in every code email: giving the code is agreeing to join, and closes a family they started (owner, 10 Dec 2026)
const WARNING = 'Giving it lets them add you to their family, and closes any family you started yourself on Bharapar SETU that was not sent to the Mandal.';

const NOT_VERIFIED = { EmailVerifiedAt: null, EmailVerifiedBy: null, EmailVerifiedByName: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KEEP_VERIFIED_HOURS = 24; // an email verified before its person is saved counts for a day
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
  const account = await Member.findOne({ MemberID: req.user.memberID });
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
async function sendTo(familyId, key, email) {
  const now = new Date();
  const day = indiaDay(now);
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
    await EmailCode.updateOne({ FamilyID: familyId, Email: key }, { $set: { CodeHash: '', ExpiresAt: null, SentAt: null } });
    return { status: 502, error: 'We could not send the email just now. Please try again in a few minutes.' };
  }
  return { message: `We sent a code to ${email}. Ask them for it and type it here.` };
}

// Every try counts before the code is looked at, so tries made at the same moment cannot get round the limit
async function verifyCode(req, personId, typed) {
  const found = await personFor(req, personId);
  if (found.error) return found;
  const person = found.person;
  const checked = await checkCode(req, person.FamilyID, keyOf(person), typed);
  if (checked.error) return checked;
  const at = new Date();
  await FamilyMember.updateMany(
    { FamilyID: person.FamilyID, EmailKey: keyOf(person) },
    { $set: { EmailVerifiedAt: at, EmailVerifiedBy: req.user.memberID, EmailVerifiedByName: req.user.name } }
  );
  await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: person.FamilyID, Action: 'email verified', Target: person.Name });
  await closeTheirOwnFamily(req, person.Email);
  return { message: 'The email is verified.' };
}

// The code for an email whose person is not saved yet: kept as verified for a day, so saving them finds it
async function verifyCodeForEmail(req, typedEmail, typed) {
  const email = String(typedEmail || '').trim().toLowerCase().slice(0, 120);
  if (!EMAIL.test(email)) return { status: 400, error: 'Please enter a correct email address.' };
  const checked = await checkCode(req, req.user.familyId, emailKey(email), typed);
  if (checked.error) return checked;
  await EmailCode.updateOne(
    { FamilyID: req.user.familyId, Email: emailKey(email) },
    { $set: { VerifiedAt: new Date(), VerifiedBy: req.user.memberID, VerifiedByName: req.user.name } }
  );
  await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: req.user.familyId, Action: 'email verified', Target: '' });
  await closeTheirOwnFamily(req, email);
  return { message: 'The email is verified. You can save them now.' };
}

// The owner of the email gave the code, so a family they started themselves (not sent to the office, no applications)
// is closed at once, without asking (owner, 10 Dec 2026)
async function closeTheirOwnFamily(req, email) {
  const closable = await signins.closableFamilyOf(email, req.user.familyId);
  if (closable) await signins.closeFamily(closable, req);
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

module.exports = { NOT_VERIFIED, verificationFor, sendCode, verifyCode, sendCodeToEmail, verifyCodeForEmail };
