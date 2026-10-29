// src/hooks/useReviewSummary.js — How many applications are waiting for the signed-in reviewer
//
//   const summary = useReviewSummary(user, activeTab);
//   summary?.waiting, summary?.oldestWaitingDays, summary?.canDecide, summary?.forPayment
//
// `refreshKey` is anything that changes when the number may have changed (for example the current tab),
// so the count is fresh after a decision. It is null for people who are not staff.

import { useState, useEffect } from 'react';
import { fetchSummary } from '../services/staffService';
import { isStaffRole } from '../utils/roles';

export function useReviewSummary(user, refreshKey) {
  const [summary, setSummary] = useState(null);
  const staff = isStaffRole(user?.Role);

  useEffect(() => {
    if (!staff) return undefined;
    let ignore = false;
    fetchSummary()
      .then((s) => { if (!ignore) setSummary(s); })
      .catch(() => { /* the count is a convenience; the queue still works */ });
    return () => { ignore = true; };
  }, [staff, refreshKey]);

  return staff ? summary : null;
}
