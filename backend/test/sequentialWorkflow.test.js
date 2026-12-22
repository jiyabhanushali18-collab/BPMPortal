const test = require('node:test');
const assert = require('node:assert/strict');
const { V2_STAGE_ROLE, roleWaitedFor, afterApproval } = require('../workflow');

test('version 2 routes applications through each assigned role in order and never skips for threshold', () => {
  const expectedRoles = ['Verifier', 'Education Committee Member', 'Education Trustee', 'Account Committee Member', 'Account Trustee'];
  const app = { WorkflowVersion: 2, Category: 'Education Loan', CurrentStep: 1, Status: 'Submitted', AssignedRole: expectedRoles[0] };

  for (let step = 1; step < 5; step += 1) {
    assert.equal(roleWaitedFor(app), expectedRoles[step - 1]);
    const next = afterApproval(app, 1, 0); // even an amount under a zero threshold cannot bypass either trustee or account stage
    assert.equal(next.CurrentStep, step + 1);
    assert.equal(next.AssignedRole, expectedRoles[step]);
    assert.equal(next.Status, 'In Review');
    Object.assign(app, next);
  }

  assert.equal(roleWaitedFor(app), 'Account Trustee');
  const final = afterApproval(app, 1, 0);
  assert.deepEqual(final, { CurrentStep: 5, Status: 'Loan Approved', AssignedRole: 'Account Trustee' });
  Object.assign(app, final);
  assert.equal(roleWaitedFor(app), null); // approval has ended; the Account Trustee acts again only after bank details arrive
  assert.equal(V2_STAGE_ROLE[5], 'Account Trustee');
});

test('version 2 never lets a mismatched assigned role action the current stage', () => {
  assert.equal(roleWaitedFor({ WorkflowVersion: 2, CurrentStep: 2, Status: 'In Review', AssignedRole: 'Account Trustee' }), null);
  assert.equal(roleWaitedFor({ WorkflowVersion: 2, CurrentStep: 4, Status: 'In Review', AssignedRole: 'Account Committee Member' }), 'Account Committee Member');
  assert.equal(roleWaitedFor({ WorkflowVersion: 2, CurrentStep: 5, Status: 'Loan Approved', AssignedRole: 'Account Trustee' }), null);
});
