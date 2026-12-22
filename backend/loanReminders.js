const { Application, LoanDisbursement, Member } = require('./models');
const mailer = require('./mailer');
const { REPAID_REMINDER_DAYS } = require('./loanDisbursement');

async function runLoanRepaymentReminders(now = new Date()) {
  const until = new Date(now.getTime() + REPAID_REMINDER_DAYS * 24 * 60 * 60 * 1000);
  const records = await LoanDisbursement.find({
    RepaymentDeadline: { $gt: now, $lte: until }, RepaymentStatus: 'Not confirmed complete',
    ReminderHistory: { $not: { $elemMatch: { Kind: '30-day repayment completion' } } },
  }).limit(250);
  let attempted = 0;
  for (const record of records) {
    const app = await Application.findOne({ AppID: record.AppID, FamilyID: record.FamilyID, Category: 'Education Loan', Status: 'Loan Sanctioned' });
    if (!app) continue;
    const claimed = await LoanDisbursement.findOneAndUpdate({
      AppID: record.AppID, RepaymentStatus: 'Not confirmed complete',
      ReminderHistory: { $not: { $elemMatch: { Kind: '30-day repayment completion' } } },
    }, { $push: { ReminderHistory: { Kind: '30-day repayment completion', At: now, EmailStatus: 'sending' } } }, { new: true });
    if (!claimed) continue;
    attempted += 1;
    const member = await Member.findOne({ MemberID: app.MemberID }).select('Name Email');
    let emailStatus = 'not_configured';
    if (member?.Email) {
      const deadline = new Date(record.RepaymentDeadline).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
      const url = `${(process.env.PORTAL_URL || process.env.FRONTEND_URL || 'https://bpmportal-frontend.vercel.app').replace(/\/$/, '')}/login`;
      try {
        const result = await mailer.sendMail({
          to: member.Email,
          subject: 'Your loan repayment period is nearing completion – Bharapar SETU',
          text: `Dear ${member.Name || app.ApplicantName},\n\nThe repayment period for loan ${app.AppUID} is due to finish on ${deadline}. Please complete repayment according to the agreed loan terms and sign in to review your loan information: ${url}\n\nThis is a reminder only. The portal has not marked the loan repaid.\n\nBharapar SETU Team`,
          html: `<p>Dear ${String(member.Name || app.ApplicantName).replace(/[&<>"']/g, '')},</p><p>The repayment period for loan <strong>${app.AppUID}</strong> is due to finish on <strong>${deadline}</strong>. Please complete repayment according to the agreed loan terms and sign in to review your loan information: <a href="${url}">Bharapar SETU</a>.</p><p>This is a reminder only. Repayment has not been marked complete.</p><p>Bharapar SETU Team</p>`,
        });
        emailStatus = String(result?.messageId || '').startsWith('console-') ? 'not_configured' : 'sent';
      } catch (error) {
        emailStatus = 'failed';
        console.error('Loan repayment reminder failed:', error?.code || error?.name || 'Error');
      }
    }
    await LoanDisbursement.updateOne({ AppID: record.AppID, 'ReminderHistory.Kind': '30-day repayment completion' }, { $set: { 'ReminderHistory.$.EmailStatus': emailStatus } });
  }
  return attempted;
}

module.exports = { runLoanRepaymentReminders };
