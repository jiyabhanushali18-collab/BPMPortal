// src/utils/routes.js — The address of each tab, and which tab an address belongs to

import { i18nT } from '../i18n';

export const TAB_PATHS = {
  home: '/',
  family: '/family',
  applications: '/applications',
  review: '/review',
  families: '/families',
  team: '/team',
  overview: '/overview',
  admin: '/admin',
  privacy: '/account/privacy', // Settings, Privacy; '/privacy' still leads there
  account: '/account',
  helper: '/helper', // a Registration helper's families (spec §4.7)
};

// '/applications/7/edit' belongs to the Applications tab, '/family/members/3' to the Family Hub, and so on
export function tabOfPath(pathname) {
  const first = (pathname || '/').split('/')[1] || '';
  return first && TAB_PATHS[first] ? first : 'home';
}

const TITLES = {
  home: 'Dashboard',
  family: 'Family Hub',
  applications: 'Applications',
  review: 'Review',
  families: 'Families',
  team: 'Team',
  overview: 'Overview',
  admin: 'Admin',
  privacy: 'Your data',
  account: 'Settings',
  helper: 'Families you entered',
};

export const titleOfPath = (pathname) => `${i18nT(TITLES[tabOfPath(pathname)])} · Bharapar SETU`;

export const applicationPath = (appId) => `/applications/${appId}`;
export const reviewPath = (appId) => `/review/${appId}`;
export const memberPath = (memberId) => `/family/members/${memberId}`;
