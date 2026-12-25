const ROLE_GROUPS = {
  Committee: ['Committee', 'Education Committee Member', 'Account Committee Member'],
  Trustee: ['Trustee', 'Education Trustee', 'Account Trustee'],
};

// A Registration helper enters families for them (spec §4.7). Not a staff role: no queue, no applications.
const HELPER_ROLE = 'Registration helper';
const ALL_ROLES = ['Member', HELPER_ROLE, 'Verifier', 'Committee', 'Education Committee Member', 'Account Committee Member', 'Trustee', 'Education Trustee', 'Account Trustee', 'Admin'];
const STAFF_ROLES = ['Verifier', 'Committee', 'Education Committee Member', 'Account Committee Member', 'Trustee', 'Education Trustee', 'Account Trustee', 'Admin'];
const COMMITTEE_ROLES = ROLE_GROUPS.Committee;
const TRUSTEE_ROLES = ROLE_GROUPS.Trustee;
const DECIDING_ROLES = [...COMMITTEE_ROLES, ...TRUSTEE_ROLES, 'Admin'];

function isStaff(role) {
  return STAFF_ROLES.includes(role);
}

function hasRole(role, base) {
  if (role === base) return true;
  return (ROLE_GROUPS[base] || []).includes(role);
}

function isCommittee(role) {
  return hasRole(role, 'Committee');
}

function isTrustee(role) {
  return hasRole(role, 'Trustee');
}

function isHelper(role) {
  return role === HELPER_ROLE;
}

function isAdmin(role) {
  return role === 'Admin';
}

function canReviewStage(role, stageRole) {
  return hasRole(role, stageRole);
}

module.exports = {
  ALL_ROLES,
  STAFF_ROLES,
  COMMITTEE_ROLES,
  TRUSTEE_ROLES,
  DECIDING_ROLES,
  HELPER_ROLE,
  isStaff,
  isHelper,
  hasRole,
  isCommittee,
  isTrustee,
  isAdmin,
  canReviewStage,
};
