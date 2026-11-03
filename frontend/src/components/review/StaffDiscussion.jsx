// src/components/review/StaffDiscussion.jsx — The staff discussion on one application (spec R57–R61). Staff only; the family never sees it.

import { Fragment, useState, useEffect, useCallback, useRef } from 'react';
import { Lock, Send, MessageSquare, ChevronUp, AlertTriangle } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { fetchNotes, sendNote } from '../../services/staffService';
import { ChatMessage } from './ChatMessage';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { Spinner } from '../common/Spinner';
import { fieldCls, labelCls } from '../../utils/formFields';
import { formatDate } from '../../utils/applications';
import { ROLE_LABELS } from '../../utils/roles';
import { dayLabel, followsOn, wantsToSend } from '../../utils/chat';

const ASK_ROLES = ['Verifier', 'Committee', 'Trustee'];
const MAX = 1000;
const REFRESH_MS = 30000;
const SHOWN = 6; // the latest messages; earlier ones open on request

export function StaffDiscussion({ appId }) {
  const { user } = useAuth();
  const role = user?.Role;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [all, setAll] = useState(false);
  // What was already read when this page was opened, so new messages can be marked
  const openedWith = useRef(undefined);

  const load = useCallback(async () => {
    try {
      const res = await fetchNotes(appId);
      if (!res?.success) throw new Error(res?.message || 'The discussion could not be loaded.');
      if (openedWith.current === undefined) openedWith.current = res.lastReadAt ? new Date(res.lastReadAt).getTime() : 0;
      setData(res);
      setError(null);
    } catch (err) {
      setError(err.message || 'The discussion could not be loaded.');
    }
  }, [appId]);

  useEffect(() => {
    openedWith.current = undefined;
    load();
    // Other staff may write while this page is open
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const send = async (e) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await sendNote(appId, { text: body, askRole: to });
      if (!res?.success) throw new Error(res?.message || 'The message could not be sent. Please try again.');
      setText('');
      setTo('');
      await load();
    } catch (err) {
      setProblem(err.message || 'The message could not be sent. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const notes = data?.notes || [];
  const waitingForMe = notes.filter((n) => n.AskRole === role && !n.AnsweredAt && !n.Mine).length;
  const hiddenCount = all ? 0 : Math.max(0, notes.length - SHOWN);
  const shown = hiddenCount > 0 ? notes.slice(hiddenCount) : notes;
  const readUpTo = openedWith.current || 0;
  const firstNew = shown.findIndex((n) => !n.Mine && new Date(n.At).getTime() > readUpTo);
  let lastDay = '';

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6" aria-label="Staff discussion">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
            <MessageSquare className="w-5 h-5 text-brand-300" aria-hidden="true" />
            Staff discussion
          </h3>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-300">
            <Lock className="w-4 h-4 flex-shrink-0 text-slate-400" aria-hidden="true" />
            About this application only. Families never see it.
          </p>
        </div>
        {waitingForMe > 0 && <Badge variant="warning">{waitingForMe} waiting for your reply</Badge>}
      </div>

      {!data && !error && (
        <div className="mt-6 flex flex-col items-center gap-3" role="status">
          <Spinner />
          <p className="text-sm text-slate-300">Loading the discussion…</p>
        </div>
      )}
      {error && (
        <div className="mt-4">
          <Alert type="error">
            {data ? 'The discussion could not be refreshed. What you see may be out of date.' : error}{' '}
            <button type="button" onClick={load} className="underline cursor-pointer font-medium">Try again</button>
          </Alert>
        </div>
      )}

      {data && (
        <>
          {notes.length === 0 ? (
            <p className="mt-5 rounded-lg border border-dashed border-slate-700 px-4 py-5 text-center text-sm text-slate-300">
              <span className="block font-medium text-white">No messages yet</span>
              {data.canWrite ? 'Use this to ask a colleague about this application.' : 'Nothing has been written about this application.'}
            </p>
          ) : (
            <>
              {hiddenCount > 0 && (
                <div className="mt-5">
                  <Button variant="outline" size="sm" icon={ChevronUp} onClick={() => setAll(true)}>
                    Show {hiddenCount} earlier {hiddenCount === 1 ? 'message' : 'messages'}
                  </Button>
                </div>
              )}
              <ol className="mt-5 flex flex-col gap-4" aria-label="Messages">
                {shown.map((n, i) => {
                  const dayKey = formatDate(n.At);
                  const day = dayLabel(n.At);
                  const heading = dayKey !== lastDay && (i === 0 || shown.length > 1);
                  lastDay = dayKey;
                  const prev = shown[i - 1];
                  const waiting = n.AskRole === role && !n.AnsweredAt && !n.Mine;
                  const joined = !heading && i !== firstNew && !!prev && followsOn({ name: prev.ByName, role: prev.ByRole, at: prev.At }, { name: n.ByName, role: n.ByRole, at: n.At }) && !prev.AskRole;
                  return (
                    <Fragment key={n.NoteID}>
                      {heading && (
                        <li className="flex items-center gap-3 text-xs font-medium text-slate-400">
                          <span className="h-px flex-1 bg-slate-800" />{day}<span className="h-px flex-1 bg-slate-800" />
                        </li>
                      )}
                      {i === firstNew && (i > 0 || hiddenCount > 0) && (
                        <li className="flex items-center gap-3 text-xs font-semibold text-warning-300">
                          <span className="h-px flex-1 bg-warning-700" />New messages<span className="h-px flex-1 bg-warning-700" />
                        </li>
                      )}
                      <ChatMessage
                        name={n.ByName}
                        role={n.ByRole}
                        at={n.At}
                        mine={n.Mine}
                        tone={waiting ? 'mention' : n.Mine ? 'mine' : 'other'}
                        followsOn={joined}
                        label={
                          n.AskRole
                            ? waiting
                              ? 'Waiting for your reply'
                              : n.AnsweredAt
                                ? `For the ${ROLE_LABELS[n.AskRole] || n.AskRole}. Answered by ${n.AnsweredByName}`
                                : `For the ${ROLE_LABELS[n.AskRole] || n.AskRole}. Not answered yet`
                            : undefined
                        }
                      >
                        {n.Text}
                      </ChatMessage>
                    </Fragment>
                  );
                })}
              </ol>
            </>
          )}

          {data.closed && (
            <p className="mt-5 rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-3 text-sm text-slate-300">
              This application is closed, so no new messages can be added.
            </p>
          )}

          {!data.canWrite && !data.closed && (
            <p className="mt-5 rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-3 text-sm text-slate-300">
              You can read this discussion. Only the Verifier, the committee and the Trustee can write in it.
            </p>
          )}

          {data.canWrite && (
            <form onSubmit={send} className="mt-5 border-t border-slate-800 pt-5 flex flex-col gap-3">
              <div>
                <label htmlFor="discussion-text" className={labelCls}>Write a message</label>
                <p className="mb-2 flex items-start gap-2 text-sm font-medium text-warning-300">
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
                  Do not type the family’s income here. The committee does not see it.
                </p>
                <textarea
                  id="discussion-text"
                  rows={3}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (wantsToSend(e)) { e.preventDefault(); send(); } }}
                  maxLength={MAX}
                  aria-describedby="discussion-hint"
                  placeholder="For example: the fee receipt is hard to read, please check the amount."
                  className={`${fieldCls} !h-auto min-h-24 py-2.5 resize-y`}
                />
              </div>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <fieldset className="min-w-0">
                  <legend className="text-xs text-slate-400 mb-1.5">Ask for an answer from (optional)</legend>
                  <div className="flex flex-wrap gap-2">
                    {ASK_ROLES.filter((r) => r !== role).map((r) => (
                      <button
                        key={r}
                        type="button"
                        aria-pressed={to === r}
                        onClick={() => setTo(to === r ? '' : r)}
                        className={`rounded-full border px-4 min-h-11 text-sm cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                          to === r ? 'border-brand-500 bg-brand-950/60 text-brand-200 font-medium' : 'border-slate-700 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {to === r ? '✓ ' : ''}{ROLE_LABELS[r] || r}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <Button type="submit" icon={Send} isLoading={busy} disabled={!text.trim()} className="w-full sm:w-auto">Send</Button>
              </div>
              {problem && <Alert type="error">{problem}</Alert>}
              <p id="discussion-hint" className="text-xs text-slate-400">
                Messages cannot be edited or deleted, and they do not replace the written reason the family sees when an application is sent back or not approved.
                {text.length >= MAX - 200 && <span className="ml-1 tabular-nums">{text.length} / {MAX}</span>}
              </p>
            </form>
          )}
        </>
      )}
    </section>
  );
}
