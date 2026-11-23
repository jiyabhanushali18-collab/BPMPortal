// src/components/review/StaffDiscussion.jsx — The staff discussion on one application (spec R57–R61). Staff only; the family never sees it.

import { Fragment, useState, useEffect, useCallback, useRef } from 'react';
import { Lock, Send, MessageSquare, ChevronUp, Check, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { fetchNotes, sendNote } from '../../services/staffService';
import { ChatMessage } from './ChatMessage';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { Spinner } from '../common/Spinner';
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
    <section className="rounded-xl glass-panel p-5" aria-label="Staff discussion">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="flex items-center gap-2 text-base font-semibold text-white">
          <MessageSquare className="w-4 h-4 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
          Staff discussion
        </h3>
        {waitingForMe > 0
          ? <Badge variant="warning">{waitingForMe} waiting for your reply</Badge>
          : (
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <Lock className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
              Staff only. Families never see it.
            </p>
          )}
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
            <p className="mt-2 text-sm text-slate-400">
              {data.canWrite ? 'No messages yet. Ask a colleague about this application here.' : 'Nothing has been written about this application.'}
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
            <form onSubmit={send} className="mt-4 flex flex-col gap-2">
              <label htmlFor="discussion-text" className="sr-only">Write a message</label>
              {/* One box: the message, then who should answer and Send */}
              <div className="rounded-xl border border-slate-700 bg-slate-900 transition-colors duration-150 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/30">
                <textarea
                  id="discussion-text"
                  rows={2}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (wantsToSend(e)) { e.preventDefault(); send(); } }}
                  maxLength={MAX}
                  aria-describedby="discussion-hint"
                  placeholder="For example: the fee receipt is hard to read, please check the amount"
                  className="block w-full min-h-16 max-h-60 px-3 pt-3 pb-1 resize-y bg-transparent text-base sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-2 pb-2">
                  <fieldset className="min-w-0 flex flex-wrap items-center gap-1">
                    <legend className="sr-only">Ask for an answer from (optional)</legend>
                    <span className="px-1 text-xs text-slate-500" aria-hidden="true">Ask</span>
                    {ASK_ROLES.filter((r) => r !== role).map((r) => (
                      <button
                        key={r}
                        type="button"
                        aria-pressed={to === r}
                        onClick={() => setTo(to === r ? '' : r)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 min-h-11 [@media(hover:hover)]:min-h-8 text-xs cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                          to === r ? 'bg-brand-950 text-brand-300 font-medium' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                        }`}
                      >
                        {to === r && <Check className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />}
                        {ROLE_LABELS[r] || r}
                      </button>
                    ))}
                  </fieldset>
                  <Button type="submit" size="sm" icon={Send} isLoading={busy} disabled={!text.trim()} className="ml-auto">Send</Button>
                </div>
              </div>
              {problem && <Alert type="error">{problem}</Alert>}
              <p id="discussion-hint" className="flex items-start gap-1.5 text-xs text-slate-500">
                <ShieldAlert className="w-3.5 h-3.5 mt-px flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Never type the family’s income here: the committee does not see it. Messages cannot be edited or deleted, and they do not replace the written reason the family sees.
                  {text.length >= MAX - 200 && <span className="ml-1 tabular-nums text-slate-400">{text.length} / {MAX}</span>}
                </span>
              </p>
            </form>
          )}
        </>
      )}
    </section>
  );
}
