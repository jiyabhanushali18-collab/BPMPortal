const test = require('node:test');
const assert = require('node:assert/strict');
const { Application, LoanDisbursement, Member } = require('../models');
const mailer = require('../mailer');
const { runLoanRepaymentReminders } = require('../loanReminders');

function installReminderFakes(t, { loans, applications, members, deliveries }) {
  const kind = '30-day repayment completion';
  const dueRows = (now, until) => loans.filter((row) => row.RepaymentDeadline > now && row.RepaymentDeadline <= until
    && row.RepaymentStatus === 'Not confirmed complete' && !row.ReminderHistory.some((item) => item.Kind === kind));
  t.mock.method(LoanDisbursement, 'find', (query) => ({
    limit: async () => dueRows(query.RepaymentDeadline.$gt, query.RepaymentDeadline.$lte).slice(0, 250),
  }));
  t.mock.method(LoanDisbursement, 'findOneAndUpdate', async (query, update) => {
    const row = loans.find((item) => item.AppID === query.AppID && item.RepaymentStatus === query.RepaymentStatus
      && !item.ReminderHistory.some((history) => history.Kind === kind));
    if (!row) return null;
    row.ReminderHistory.push({ ...update.$push.ReminderHistory });
    return row;
  });
  t.mock.method(LoanDisbursement, 'updateOne', async (query, update) => {
    const row = loans.find((item) => item.AppID === query.AppID);
    const reminder = row?.ReminderHistory.find((item) => item.Kind === query['ReminderHistory.Kind']);
    if (reminder) reminder.EmailStatus = update.$set['ReminderHistory.$.EmailStatus'];
    return { modifiedCount: reminder ? 1 : 0 };
  });
  t.mock.method(Application, 'findOne', async (query) => applications.find((app) => app.AppID === query.AppID
    && app.FamilyID === query.FamilyID && app.Category === query.Category && app.Status === query.Status) || null);
  t.mock.method(Member, 'findOne', (query) => ({ select: async () => members.find((member) => member.MemberID === query.MemberID) || null }));
  t.mock.method(mailer, 'sendMail', async (message) => { deliveries.push(message); return { messageId: `test-${deliveries.length}` }; });
}

test('reminder sends at the 30-day pre-deadline boundary to the application owner, only once across scheduler restarts', async (t) => {
  const now = new Date('2026-12-21T00:00:00.000Z');
  const loans = [{ AppID: 901, FamilyID: 'FAM-901', RepaymentDeadline: new Date('2027-01-20T00:00:00.000Z'), RepaymentStatus: 'Not confirmed complete', ReminderHistory: [] }];
  const applications = [{ AppID: 901, FamilyID: 'FAM-901', MemberID: 91, AppUID: 'APP-26-0901', ApplicantName: 'Applicant', Category: 'Education Loan', Status: 'Loan Sanctioned' }];
  const members = [{ MemberID: 91, Name: 'Applicant', Email: 'applicant@example.test' }, { MemberID: 92, Name: 'Other', Email: 'other@example.test' }];
  const deliveries = [];
  installReminderFakes(t, { loans, applications, members, deliveries });

  assert.equal(await runLoanRepaymentReminders(new Date('2026-12-20T23:59:59.999Z')), 0); // 30 days and one millisecond away
  assert.equal(deliveries.length, 0);
  assert.equal(await runLoanRepaymentReminders(now), 1);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].to, 'applicant@example.test');
  assert.match(deliveries[0].text, /APP-26-0901/);
  assert.equal(loans[0].RepaymentStatus, 'Not confirmed complete');
  assert.equal(loans[0].ReminderHistory[0].EmailStatus, 'sent');

  // A restarted scheduler run sees the persistent reminder-history claim and does not resend.
  assert.equal(await runLoanRepaymentReminders(now), 0);
  assert.equal(deliveries.length, 1);
});

test('repaid loans and loans outside the configured reminder window are not sent reminders', async (t) => {
  const now = new Date('2026-12-21T00:00:00.000Z');
  const loans = [
    { AppID: 902, FamilyID: 'FAM-902', RepaymentDeadline: new Date('2027-01-10T00:00:00.000Z'), RepaymentStatus: 'Confirmed complete', ReminderHistory: [] },
    { AppID: 903, FamilyID: 'FAM-903', RepaymentDeadline: new Date('2027-01-21T00:00:00.000Z'), RepaymentStatus: 'Not confirmed complete', ReminderHistory: [] },
  ];
  const applications = [902, 903].map((AppID) => ({ AppID, FamilyID: `FAM-${AppID}`, MemberID: AppID, AppUID: `APP-${AppID}`, Category: 'Education Loan', Status: 'Loan Sanctioned' }));
  const members = [902, 903].map((MemberID) => ({ MemberID, Email: `member${MemberID}@example.test` }));
  const deliveries = [];
  installReminderFakes(t, { loans, applications, members, deliveries });

  assert.equal(await runLoanRepaymentReminders(now), 0);
  assert.equal(deliveries.length, 0);
  assert.equal(loans[0].ReminderHistory.length, 0);
  assert.equal(loans[1].ReminderHistory.length, 0);
});

test('sanctioned loans without an eligible applicant email are recorded without sending or changing repayment status', async (t) => {
  const now = new Date('2026-12-21T00:00:00.000Z');
  const loans = [{ AppID: 904, FamilyID: 'FAM-904', RepaymentDeadline: new Date('2027-01-10T00:00:00.000Z'), RepaymentStatus: 'Not confirmed complete', ReminderHistory: [] }];
  const applications = [{ AppID: 904, FamilyID: 'FAM-904', MemberID: 94, AppUID: 'APP-904', Category: 'Education Loan', Status: 'Loan Sanctioned' }];
  const deliveries = [];
  installReminderFakes(t, { loans, applications, members: [{ MemberID: 94, Email: '' }], deliveries });

  assert.equal(await runLoanRepaymentReminders(now), 1);
  assert.equal(deliveries.length, 0);
  assert.equal(loans[0].ReminderHistory[0].EmailStatus, 'not_configured');
  assert.equal(loans[0].RepaymentStatus, 'Not confirmed complete');
});
