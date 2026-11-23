// With no email server set, the log says an email was skipped but never shows who it was for or what it said
const { test, mock } = require('node:test');
const assert = require('node:assert');

test('a skipped email leaves no personal data in the log', async () => {
  delete process.env.SMTP_HOST;
  const { sendMail } = require('../mailer');
  const log = mock.method(console, 'log', () => {});
  try {
    await sendMail({ to: 'asha@example.com', subject: 'Ravi gave you application BPM-1', text: 'Hello Asha Patel' });
  } finally { log.mock.restore(); }
  const printed = log.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
  assert.ok(printed.includes('Email not sent'));
  for (const secret of ['asha@example.com', 'Ravi', 'Asha', 'BPM-1']) assert.equal(printed.includes(secret), false, secret);
});
