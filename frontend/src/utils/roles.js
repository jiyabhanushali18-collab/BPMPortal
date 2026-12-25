// src/utils/roles.js - Roles, in plain words
// New committee/trustee roles share the same permissions as their original roles.

export const ROLE_LABELS = {
  Member: 'Family member',
  'Registration helper': 'Registration helper',
  Verifier: 'Verifier',
  Committee: 'Committee member',
  'Education Committee Member': 'Education Committee Member',
  'Account Committee Member': 'Account Committee Member',
  Trustee: 'Trustee / Treasurer',
  'Education Trustee': 'Education Trustee',
  'Account Trustee': 'Account Trustee',
  Admin: 'Administrator',
};

export const COMMITTEE_ROLES = ['Committee', 'Education Committee Member', 'Account Committee Member'];
export const TRUSTEE_ROLES = ['Trustee', 'Education Trustee', 'Account Trustee'];
export const STAFF_ROLES = ['Verifier', ...COMMITTEE_ROLES, ...TRUSTEE_ROLES, 'Admin'];
// Enters families for those who cannot register themselves (spec §4.7). Not a staff role.
export const HELPER_ROLE = 'Registration helper';
export const ASSIGNABLE_ROLES = ['Member', HELPER_ROLE, 'Verifier', ...COMMITTEE_ROLES, ...TRUSTEE_ROLES, 'Admin'];

export const isStaffRole = (role) => STAFF_ROLES.includes(role);
export const isHelperRole = (role) => role === HELPER_ROLE;
export const isCommitteeRole = (role) => COMMITTEE_ROLES.includes(role);
export const isTrusteeRole = (role) => TRUSTEE_ROLES.includes(role);
// The Overview: the Trustee / Treasurer and the Administrator, not the Committee (spec §14.3; owner, 25 Dec 2026)
export const canOverviewRole = (role) => isTrusteeRole(role) || role === 'Admin';

// What each role does, shown on the work queue
export const ROLE_JOBS = {
  Verifier: 'You accept new families, check the documents, then pass each application to the committee.',
  Committee: 'You review each application and set the amount.',
  'Education Committee Member': 'You review each application and set the amount.',
  'Account Committee Member': 'You review each application and set the amount.',
  Trustee: 'You give final approval where it is needed, and record payments.',
  'Education Trustee': 'You give final approval where it is needed, and record payments.',
  'Account Trustee': 'You give final approval where it is needed, and record payments.',
  Admin: 'You can see everything that is open. Decisions are made by the other roles.',
};
