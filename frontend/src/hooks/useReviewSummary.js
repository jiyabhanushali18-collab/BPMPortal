// src/hooks/useReviewSummary.js — How many applications are waiting for the signed-in reviewer
//
//   const summary = useReviewSummary(user, activeTab);
//   summary?.waiting, summary?.oldestWaitingDays, summary?.canDecide, summary?.forPayment
//
//   summary?.chatUnread, summary?.chatMentions: messages in the team chat you have not opened yet
//   summary?.myStatus: your own Busy or Away while it lasts ({ Status, StatusText }), or null
//
// `refreshKey` is anything that changes when the number may have changed (for example the current tab),
// so the count is fresh after a decision. It is null for people who are not staff.

import { useState, useEffect } from 'react';
import { fetchSummary, fetchChatUnread, STATUS_CHANGED } from '../services/staffService';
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

  // Your own Busy or Away changed (Team list or Settings): the profile button shows it at once (spec R74)
  useEffect(() => {
    if (!staff) return undefined;
    const onChange = (e) => setSummary((prev) => ({ ...prev, myStatus: e.detail }));
    window.addEventListener(STATUS_CHANGED, onChange);
    return () => window.removeEventListener(STATUS_CHANGED, onChange);
  }, [staff]);

  // The Team tab's badge needs to be quicker than the rest, and its count is a light call
  useEffect(() => {
    if (!staff) return undefined;
    let ignore = false;
    const timer = setInterval(() => {
      if (document.hidden) return;
      fetchChatUnread()
        .then((c) => { if (!ignore) setSummary((prev) => ({ ...prev, chatUnread: c.chatUnread, chatMentions: c.chatMentions })); })
        .catch(() => {});
    }, 15000);
    return () => { ignore = true; clearInterval(timer); };
  }, [staff]);

  return staff ? summary : null;
}
