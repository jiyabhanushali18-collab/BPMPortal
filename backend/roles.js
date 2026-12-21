const ROLE_GROUPS = {
  Committee: ['Committee', 'Education Committee Member', 'Account Committee Member'],
  Trustee: ['Trustee', 'Education Trustee', 'Account Trustee'],
};

const ALL_ROLES = ['Member', 'Verifier', 'Committee', 'Education Committee Member', 'Account Committee Member', 'Trustee', 'Education Trustee', 'Account Trustee', 'Admin'];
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

function isAdmin(role) {
  return role === 'Admin';
}

function canReviewStage(role, stageRole) {
  return hasRole(role, stageRole);
}

function baseRole(role) {
  if (isCommittee(role)) return 'Committee';
  if (isTrustee(role)) return 'Trustee';
  return role;
}

module.exports = {
  ALL_ROLES,
  STAFF_ROLES,
  COMMITTEE_ROLES,
  TRUSTEE_ROLES,
  DECIDING_ROLES,
  isStaff,
  hasRole,
  isCommittee,
  isTrustee,
  isAdmin,
  canReviewStage,
  baseRole,
};
