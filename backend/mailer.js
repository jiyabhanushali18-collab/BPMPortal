// mailer.js — Bharapar SETU — Full workflow notifications (Email + SMS stub)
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

// ── SMS stub (wire to Twilio / MSG91 / Fast2SMS in .env) ──────
async function sendSMS({ to, message }) {
  if(!process.env.SMS_API_KEY) {
    console.log(`\n📱 SMS (console mode):\n  To: ${to}\n  Msg: ${message}\n`);
    return { sid: 'console-sms-'+Date.now() };
  }
  // Fast2SMS example (replace with your provider)
  try {
    const fetch = require('node-fetch');
    await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method:'POST',
      headers:{ authorization: process.env.SMS_API_KEY, 'Content-Type':'application/json' },
      body: JSON.stringify({ route:'q', message, language:'english', flash:0, numbers: to.replace(/[^0-9]/g,'').slice(-10) })
    });
  } catch(e){ console.error('SMS error:', e.message); }
}

// ── BASE TEMPLATE ─────────────────────────────────────────────
function baseEmail(headerBg, headerColor, title, subtitle, bodyContent) {
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#f8fafc;padding:20px">
  <div style="background:${headerBg};padding:20px 24px;border-radius:10px 10px 0 0;text-align:center">
    <h2 style="color:${headerColor};margin:0;font-size:20px">Bharapar SETU</h2>
    <p style="color:${headerColor}99;margin:4px 0 0;font-size:12px">${subtitle}</p>
  </div>
  <div style="background:#fff;padding:24px;border-radius:0 0 10px 10px;border:1px solid #e2e8f0">
    <h3 style="color:${headerBg};margin:0 0 16px">${title}</h3>
    ${bodyContent}
    <hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0"/>
    <p style="font-size:11px;color:#94a3b8;margin:0">Bharapar Pragati Mandal — Education Committee<br>
    This is an automated notification. Do not reply to this email.</p>
  </div>
</div>`;
}

function appRow(label, value) {
  return `<tr><td style="padding:6px 0;color:#64748b;width:45%;font-size:13px">${label}</td>
  <td style="font-size:13px;font-weight:600">${value||'—'}</td></tr>`;
}
function appTable(rows) {
  return `<table style="width:100%;border-collapse:collapse;margin:12px 0">${rows}</table>`;
}

// ── TEMPLATES ─────────────────────────────────────────────────

// 1. Submission confirmation to applicant
function submissionMemberHTML(app, member) {
  return baseEmail('#0f4c81','#fff','✅ Application Received','Services for Education, Tracking & Upliftment',`
    <p style="color:#334155;font-size:14px">Dear <strong>${member.Name}</strong>,</p>
    <p style="color:#334155;font-size:14px">Your <strong>${app.AppType}</strong> application has been submitted successfully.</p>
    <div style="background:#eff6ff;border-left:4px solid #0f4c81;padding:14px 18px;border-radius:0 8px 8px 0;margin:16px 0">
      <div style="font-size:11px;color:#64748b">Application ID</div>
      <div style="font-size:24px;font-weight:700;color:#0f4c81;letter-spacing:2px;font-family:monospace">${app.AppUID}</div>
    </div>
    ${appTable(appRow('Student',app.StudentName)+appRow('Course',app.CourseName)+appRow('College',app.CollegeName)+appRow('Academic Year',app.AcademicYear)+appRow('Amount Requested','₹'+Number(app.RequestedAmount||app.MaxLoanAmount||0).toLocaleString('en-IN')))}
    <div style="background:#fef9c3;border:1px solid #fde047;border-radius:8px;padding:12px 16px;font-size:13px;color:#713f12;margin:12px 0">
      📋 <strong>What happens next?</strong><br>
      Your application is now with the Education Committee. You will receive an email notification when:<br>
      • The committee begins review (Status: Under Review)<br>
      • A decision is made (Status: Approved or Rejected)<br>
      • Amount is disbursed (Status: Disbursed)
    </div>`);
}

// 2. New application alert to approvers
function submissionApproverHTML(app, member, approverName) {
  return baseEmail('#065f46','#fff',`⏳ Action Required: ${app.AppUID}`,`New ${app.AppType} Application`,`
    <p style="color:#334155;font-size:14px">Dear <strong>${approverName}</strong>,</p>
    <p style="color:#334155;font-size:14px">A new <strong>${app.AppType}</strong> application has been submitted and requires your review.</p>
    ${appTable(appRow('App ID',`<code>${app.AppUID}</code>`)+appRow('Applicant',`${member.Name} (${member.Mobile})`)+appRow('Student',app.StudentName)+appRow('Course',app.CourseName)+appRow('College',app.CollegeName)+appRow('Amount','₹'+Number(app.RequestedAmount||app.MaxLoanAmount||0).toLocaleString('en-IN'))+appRow('Academic Year',app.AcademicYear))}
    <div style="background:#fef9c3;border:1px solid #fde047;border-radius:8px;padding:12px 16px;font-size:13px;color:#713f12;margin:12px 0">
      ⚠ Applications are reviewed on First Come First Served basis (Rule 13). Please review promptly.<br>
      Login to <strong>Bharapar SETU Portal</strong> → Approver Panel → ⏳ Pending Review.
    </div>`);
}

// 3. Status update to applicant (Under Review / Approved / Rejected / Disbursed)
function statusUpdateHTML(app, member, status, officerNote, approvedAmount) {
  const configs = {
    'Under Review': { bg:'#1e40af', icon:'🔄', msg:'Your application is currently under review by the Education Committee. We will notify you once a decision is made.', extra:'' },
    'Approved':     { bg:'#065f46', icon:'✅', msg:`Congratulations! Your application has been <strong>approved</strong>.${approvedAmount?` Approved amount: <strong>₹${Number(approvedAmount).toLocaleString('en-IN')}</strong>.`:''}`, extra:`<div style="background:#f0fdf4;border:1px solid #86efac;border-radius:8px;padding:12px 16px;font-size:13px;color:#166534;margin:12px 0">Next step: The approved amount will be processed. If a loan, please submit post-dated cheques (PDCs) to the committee.</div>` },
    'Rejected':     { bg:'#991b1b', icon:'❌', msg:'Your application has been <strong>rejected</strong> by the Education Committee.', extra:`<div style="background:#fef2f2;border:1px solid #fca5a5;border-radius:8px;padding:12px 16px;font-size:13px;color:#991b1b;margin:12px 0">You may reapply after addressing the rejection reason(s). Contact the Education Committee for further guidance.</div>` },
    'Disbursed':    { bg:'#6b21a8', icon:'💸', msg:'Your approved amount has been <strong>disbursed</strong>.', extra:`<div style="background:#fdf4ff;border:1px solid #d8b4fe;border-radius:8px;padding:12px 16px;font-size:13px;color:#6b21a8;margin:12px 0">Please check your registered bank account. For loan repayments, EMI starts as per schedule.</div>` },
  };
  const cfg = configs[status] || { bg:'#374151', icon:'ℹ', msg:`Application status updated to: ${status}`, extra:'' };

  return baseEmail(cfg.bg,'#fff',`${cfg.icon} Application ${status}`,'Education Committee Decision',`
    <p style="color:#334155;font-size:14px">Dear <strong>${member.Name}</strong>,</p>
    <div style="background:#f8fafc;border-left:4px solid ${cfg.bg};padding:14px 18px;border-radius:0 8px 8px 0;margin:12px 0">
      <div style="font-size:11px;color:#64748b">Application</div>
      <div style="font-size:18px;font-weight:700;color:${cfg.bg};font-family:monospace">${app.AppUID}</div>
    </div>
    <p style="color:#334155;font-size:14px">${cfg.msg}</p>
    ${officerNote ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin:12px 0">
      <div style="font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Committee Note</div>
      <div style="font-size:13px;color:#334155;white-space:pre-line">${officerNote}</div>
    </div>` : ''}
    ${cfg.extra}`);
}

// 4. Decision summary to approver (confirmation of their action)
function decisionConfirmApproverHTML(app, approverName, status, officerNote) {
  return baseEmail('#374151','#fff',`✔ Decision Recorded: ${status}`,'Bharapar SETU — Approver Confirmation',`
    <p style="color:#334155;font-size:14px">Dear <strong>${approverName}</strong>,</p>
    <p style="color:#334155;font-size:14px">Your decision on application <strong>${app.AppUID}</strong> has been recorded.</p>
    ${appTable(appRow('App ID',app.AppUID)+appRow('Student',app.StudentName)+appRow('Decision',status)+appRow('Decided by',approverName))}
    ${officerNote ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;margin:12px 0;font-size:13px"><strong>Note:</strong> ${officerNote}</div>` : ''}
    <p style="font-size:12px;color:#64748b">The applicant has been notified of this decision.</p>`);
}

// ── WORKFLOW FUNCTIONS ─────────────────────────────────────────

async function notifySubmission(app, member, approvers) {
  const promises = [];
  // To applicant
  if(member.Email) {
    promises.push(sendMail({
      to: member.Email,
      subject: `Bharapar SETU: Application ${app.AppUID} Received ✅`,
      html: submissionMemberHTML(app, member),
      text: `Your ${app.AppType} application ${app.AppUID} has been submitted. Student: ${app.StudentName}. You will be notified of the decision.`,
    }));
  }
  if(member.Mobile) {
    promises.push(sendSMS({ to: member.Mobile,
      message: `Bharapar SETU: Your ${app.AppType} application ${app.AppUID} for ${app.StudentName} has been submitted. Track status on the portal.`
    }));
  }
  // To all qualifying approvers
  for(const approver of approvers) {
    if(approver.Email) {
      promises.push(sendMail({
        to: approver.Email,
        subject: `[ACTION REQUIRED] New ${app.AppType} Application — ${app.AppUID}`,
        html: submissionApproverHTML(app, member, approver.Name),
        text: `New ${app.AppType} application ${app.AppUID} from ${member.Name} for ${app.StudentName} requires your review.`,
      }));
    }
  }
  await Promise.allSettled(promises);
}

async function notifyStatusChange(app, member, approver, status, officerNote, approvedAmount) {
  const promises = [];
  // To applicant
  if(member.Email) {
    promises.push(sendMail({
      to: member.Email,
      subject: `Bharapar SETU: Application ${app.AppUID} — ${status}`,
      html: statusUpdateHTML(app, member, status, officerNote, approvedAmount),
      text: `Your application ${app.AppUID} status is now: ${status}. ${officerNote||''}`,
    }));
  }
  if(member.Mobile) {
    const smsMap = {
      'Under Review': `Bharapar SETU: Application ${app.AppUID} is now Under Review by the committee.`,
      'Approved':     `Bharapar SETU: Application ${app.AppUID} APPROVED! Amount: Rs.${Number(approvedAmount||0).toLocaleString('en-IN')}. Check portal for details.`,
      'Rejected':     `Bharapar SETU: Application ${app.AppUID} was Rejected. Check portal or contact committee for details.`,
      'Disbursed':    `Bharapar SETU: Application ${app.AppUID} - Amount Disbursed! Check your bank account.`,
    };
    if(smsMap[status]) {
      promises.push(sendSMS({ to: member.Mobile, message: smsMap[status] }));
    }
  }
  // Confirmation to approver
  if(approver && approver.Email) {
    promises.push(sendMail({
      to: approver.Email,
      subject: `[Confirmed] Decision on ${app.AppUID}: ${status}`,
      html: decisionConfirmApproverHTML(app, approver.Name, status, officerNote),
      text: `Your decision (${status}) on application ${app.AppUID} has been recorded.`,
    }));
  }
  await Promise.allSettled(promises);
}

// Legacy compat
async function notifyDecision(app, member, status, officerNote) {
  await notifyStatusChange(app, member, null, status, officerNote, null);
}

module.exports = { notifySubmission, notifyStatusChange, notifyDecision, sendMail, sendSMS };
