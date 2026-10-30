// src/hooks/useReviewSummary.js — How many applications are waiting for the signed-in reviewer
//
//   const summary = useReviewSummary(user, activeTab);
//   summary?.waiting, summary?.oldestWaitingDays, summary?.canDecide, summary?.forPayment
//
//   summary?.chatUnread, summary?.chatMentions: messages in the team chat you have not opened yet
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
    // Colleagues write while this page is open, so the counts are refreshed now and then
    const timer = setInterval(() => {
      if (document.hidden) return;
      fetchSummary().then((s) => { if (!ignore) setSummary(s); }).catch(() => {});
    }, 60000);
    return () => { ignore = true; clearInterval(timer); };
  }, [staff, refreshKey]);

  return staff ? summary : null;
}
