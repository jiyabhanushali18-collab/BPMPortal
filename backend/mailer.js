// mailer.js — Bharapar SETU — sends email (printed to the console when no SMTP server is set)
const nodemailer = require('nodemailer');

let transporter = null;
function getTransporter() {
  if(transporter) return transporter;
  if(!process.env.SMTP_HOST) return null;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: parseInt(process.env.SMTP_PORT)||587,
    secure: process.env.SMTP_SECURE==='true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporter;
}

async function sendMail({ to, subject, html, text }) {
  const t = getTransporter();
  if(!t) {
    console.log('\n📧 EMAIL (console mode):');
    console.log(`  To: ${to}\n  Subject: ${subject}\n  Body: ${text||subject}\n`);
    return { messageId:'console-'+Date.now() };
  }
  return t.sendMail({
    from: process.env.FROM_EMAIL||'"Bharapar SETU" <no-reply@bharaparsetu.org>',
    to, subject, html, text,
  });
}

module.exports = { sendMail };
