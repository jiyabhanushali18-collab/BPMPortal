// mailer.js — Bharapar SETU — sends email (skipped, with a note in the log, when no SMTP server is set)
const nodemailer = require('nodemailer');

let transporter = null;
function getTransporter() {
  if(transporter) return transporter;
  if(!process.env.SMTP_HOST) return null;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: parseInt(process.env.SMTP_PORT)||587,
    secure: process.env.SMTP_SECURE==='true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    // Give up within seconds when the email server cannot be reached (a blocked port waits minutes otherwise), so the
    // family is told it failed before their page gives up, and a failed code is not counted (26 Dec 2026)
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  });
  return transporter;
}

async function sendMail({ to, subject, html, text }) {
  const t = getTransporter();
  if(!t) {
    // Never print the address, subject or text: they hold people's names and emails
    console.log('📧 Email not sent: no SMTP server is set (SMTP_HOST).');
    return { messageId:'console-'+Date.now() };
  }
  return t.sendMail({
    from: process.env.FROM_EMAIL||'"Bharapar SETU" <no-reply@bharaparsetu.org>',
    to, subject, html, text,
  });
}

// Whether an email server is set, so a code is never said to be sent when it cannot be
const isConfigured = () => Boolean(process.env.SMTP_HOST);

module.exports = { sendMail, isConfigured };
