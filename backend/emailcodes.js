// emailcodes.js — Verifying an email in a family with a one-time code (spec §4.1)
// A family member asks for a code; it is emailed to the email on that person's entry (from the database, never from the
// browser). The owner of the email reads it to the family member, who types it in. So a mistyped email is never
// verified: its owner does not know the family. One code verifies the email for everyone in the family who uses it.
// The email names nobody. Only a scrambled form of the code is kept, and it is never written to a log.

const crypto = require('crypto');
const { EmailCode, FamilyMember, Member, AuditLog } = require('./models');
const mailer = require('./mailer');

const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const WAIT_SECONDS = 60;
const MAX_PER_EMAIL_DAY = 5;
const MAX_PER_FAMILY_DAY = 20;

const NOT_VERIFIED = { EmailVerifiedAt: null, EmailVerifiedBy: null, EmailVerifiedByName: '' };
// The day in India (where the families are), so daily limits start at midnight there
const indiaDay = (at) => new Date(at.getTime() + 330 * 60000).toISOString().slice(0, 10);
const scramble = (familyId, email, code) =>
  crypto.createHash('sha256').update(`${process.env.JWT_SECRET}:${familyId}:${email}:${code}`).digest();

// Whether an email saved on a person counts as verified, worked out on the server when the person is saved:
// unchanged keeps what it was; the email the saver signs in with is theirs (Google proved it); one already verified for
// someone else in this family stays verified. Anything else waits for a code.
async function verificationFor(req, email, familyId, existing = null) {
  if (!email) return { ...NOT_VERIFIED };
  if (existing && existing.Email === email) {
    return { EmailVerifiedAt: existing.EmailVerifiedAt || null, EmailVerifiedBy: existing.EmailVerifiedBy ?? null, EmailVerifiedByName: existing.EmailVerifiedByName || '' };
  }
  const account = await Member.findOne({ MemberID: req.user.memberID });
  if (account && account.Email && account.Email === email) {
    return { EmailVerifiedAt: new Date(), EmailVerifiedBy: req.user.memberID, EmailVerifiedByName: req.user.name };
  }
  const same = (await FamilyMember.find({ FamilyID: familyId, Email: email }))
    .find((p) => p.FamilyID === familyId && p.Email === email && p.EmailVerifiedAt);
  if (same) return { EmailVerifiedAt: same.EmailVerifiedAt, EmailVerifiedBy: same.EmailVerifiedBy ?? null, EmailVerifiedByName: same.EmailVerifiedByName || '' };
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
  const { FamilyID: familyId, Email: email } = found.person;
  const now = new Date();
  const day = indiaDay(now);
  const waiting = await EmailCode.findOne({ FamilyID: familyId, Email: email });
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
    { FamilyID: familyId, Email: email },
    { $set: {
      CodeHash: scramble(familyId, email, code).toString('hex'), ExpiresAt: new Date(now.getTime() + CODE_MINUTES * 60000),
      Tries: 0, SentAt: now, SentToday: sentToday + 1, Day: day, DeleteAt: new Date(now.getTime() + 24 * 3600000),
    } },
    { upsert: true }
  );
  try {
    await mailer.sendMail({
      to: email,
      subject: 'Your Bharapar SETU code',
      text: `Your Bharapar SETU code is ${code}.\n\nGive it only to the family member who is adding you on Bharapar SETU. Giving it lets them add you to their family. It works for ${CODE_MINUTES} minutes.\n\nIf you do not know why you got this, ignore this email.`,
      html: `<p>Your Bharapar SETU code is <strong style="font-size:20px;letter-spacing:2px">${code}</strong>.</p>`
        + '<p>Give it only to the family member who is adding you on Bharapar SETU. Giving it lets them add you to their family. '
        + `It works for ${CODE_MINUTES} minutes.</p><p>If you do not know why you got this, ignore this email.</p>`,
    });
  } catch (e) {
    await EmailCode.updateOne({ FamilyID: familyId, Email: email }, { $set: { CodeHash: '', ExpiresAt: null, SentAt: null } });
    return { status: 502, error: 'We could not send the email just now. Please try again in a few minutes.' };
  }
  return { message: `We sent a code to ${email}. Ask them for it and type it here.` };
}

// Every try counts before the code is looked at, so tries made at the same moment cannot get round the limit
async function verifyCode(req, personId, typed) {
  const found = await personFor(req, personId);
  if (found.error) return found;
  const person = found.person;
  const { FamilyID: familyId, Email: email } = person;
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
  const at = new Date();
  await FamilyMember.updateMany(
    { FamilyID: familyId, Email: email },
    { $set: { EmailVerifiedAt: at, EmailVerifiedBy: req.user.memberID, EmailVerifiedByName: req.user.name } }
  );
  await AuditLog.create({ ByMemberID: req.user.memberID, ByName: req.user.name, FamilyID: familyId, Action: 'email verified', Target: person.Name });
  return { message: 'The email is verified.' };
}

module.exports = { NOT_VERIFIED, verificationFor, sendCode, verifyCode };
