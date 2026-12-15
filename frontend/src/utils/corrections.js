// src/utils/corrections.js — Small helpers for the Verifier's correction forms (components/review; spec §4.5)

/** The text as the family would read it: trimmed, single spaces. */
export const plain = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');

/** The border of a box whose value differs from what was saved (with the "Was:" line under it, never colour alone). */
export const changedCls = ' !border-brand-500';
