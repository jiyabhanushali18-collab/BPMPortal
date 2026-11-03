// src/utils/roles.js — Roles, in plain words

export const ROLE_LABELS = {
  Member: 'Family member',
  Verifier: 'Verifier',
  Committee: 'Committee member',
  Trustee: 'Trustee / Treasurer',
  Admin: 'Administrator',
};

export const STAFF_ROLES = ['Verifier', 'Committee', 'Trustee', 'Admin'];

export const isStaffRole = (role) => STAFF_ROLES.includes(role);

// What each role does, shown on the work queue
export const ROLE_JOBS = {
  Verifier: 'You accept new households, check the documents, then pass each application to the committee.',
  Committee: 'You review each application and set the amount.',
  Trustee: 'You give final approval where it is needed, and record payments.',
  Admin: 'You can see everything that is open. Decisions are made by the other roles.',
};
