// src/pages/ReviewPage.jsx — A staff member looks at one application and decides.
// The work (documents, the application, what has happened) on the left; one rail on the right with the amount, who has it
// and the decision, which stays in view on a wide screen.

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { FormPage } from '../components/layout/FormPage';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { SelectBox } from '../components/common/FormControls';
import { useDocumentViewer } from '../hooks/useDocumentViewer';
import { fetchDocuments, fetchDocumentFile } from '../services/applicationService';
import { fetchStaffApplication, reviewApplication, checkDocument, retryLoanEmail } from '../services/staffService';
import { HoldPanel } from '../components/review/HoldPanel';
import { statusVariant, statusLabel, formatAmount, formatDate, isLoanApp, neededLabel } from '../utils/applications';
import { formatSize } from '../utils/files';
import { ROLE_LABELS, isCommitteeRole, isTrusteeRole } from '../utils/roles';
import { PaymentPanel } from '../components/review/PaymentPanel';
import { FileText, Check, CheckCircle2, AlertCircle, AlertTriangle, CircleDashed, Hand, Eye, ChevronDown, Send, Undo2, XCircle, Banknote, Info } from 'lucide-react';

const fieldCls =
  'w-full px-3 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100' +
  ' placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:border-brand-500';

const FILE_STATE = {
  Accepted: { label: 'Accepted', variant: 'success' },
  'Needs another look': { label: 'Needs another look', variant: 'danger' },
  Uploaded: { label: 'Not checked yet', variant: 'brand' },
};

// Where a document stands, in words and an icon (never colour alone)
const DOC_STATE = {
  accepted: { label: 'Accepted', Icon: CheckCircle2, tone: 'text-success-400' },
  problem: { label: 'Needs another look', Icon: AlertCircle, tone: 'text-danger-400' },
  tocheck: { label: 'Not checked yet', Icon: CircleDashed, tone: 'text-brand-300' },
  missing: { label: 'Missing', Icon: AlertCircle, tone: 'text-warning-400' },
  handin: { label: 'To be handed in', Icon: Hand, tone: 'text-slate-400' },
};

const stateOf = (item, files) => {
  if (item.inPerson || item.handIn) return 'handin';
  if (files.length === 0) return 'missing';
  if (files.some((f) => f.Status === 'Needs another look')) return 'problem';
  if (files.every((f) => f.Status === 'Accepted')) return 'accepted';
  return 'tocheck';
};

const smallBtn = 'px-2.5 h-8 inline-flex items-center gap-1.5 rounded-lg border text-sm font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:opacity-50 disabled:cursor-not-allowed';

// The documents the family sent, as a checklist. The office can accept each one, or say what is wrong with it.
function StaffDocuments({ appId, checklist, documents, canCheck, onChanged, bare = false }) {
  const { open: openViewer, viewer } = useDocumentViewer();
  const [problem, setProblem] = useState(null); // { docId, note } while a note is being written
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const run = async (docId, body) => {
    setBusy(docId);
    setError(null);
    try {
      const res = await checkDocument(appId, docId, body);
      onChanged(res.document);
      setProblem(null);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(null);
    }
  };

  const view = (file) => {
    setError(null);
    openViewer(file.FileName, () => fetchDocumentFile(appId, file.DocID));
  };

  const items = checklist.map((item) => {
    const files = documents.filter((d) => d.DocType === item.name);
    return { ...item, files, state: stateOf(item, files) };
  });
  const needed = items.filter((i) => i.state !== 'handin');
  const accepted = needed.filter((i) => i.state === 'accepted').length;
  const toCheck = needed.filter((i) => i.state === 'tocheck').length;
  const missing = needed.filter((i) => i.state === 'missing').length;
  const problems = needed.filter((i) => i.state === 'problem').length;

  return (
    <section className={bare ? '' : 'rounded-xl glass-panel p-5 sm:p-6'}>
      {viewer}
      {!bare && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-base font-semibold text-white">Documents</h3>
          {needed.length > 0 && (
            <p className="text-sm text-slate-300 tabular-nums">
              <span className="font-semibold text-white">{accepted}</span> of {needed.length} accepted
            </p>
          )}
        </div>
      )}
      {needed.length > 0 && (
        <>
          <div
            className={`${bare ? '' : 'mt-3 '}h-1.5 rounded-full bg-slate-800 overflow-hidden`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={needed.length}
            aria-valuenow={accepted}
            aria-label="Documents accepted"
          >
            <div className="h-full bg-success-500" style={{ width: `${(accepted / needed.length) * 100}%` }} />
          </div>
          {(toCheck > 0 || missing > 0 || problems > 0) && (
            <p className="mt-2 text-xs text-slate-400">
              {[toCheck > 0 && `${toCheck} to check`, problems > 0 && `${problems} need another look`, missing > 0 && `${missing} missing`].filter(Boolean).join(' · ')}
            </p>
          )}
        </>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-danger-400">{error}</p>}
      {checklist.length === 0 && <p className="mt-3 text-sm text-slate-400">This application has no document list.</p>}

      <ul className="mt-4 divide-y divide-slate-800 border-t border-slate-800">
        {items.filter((i) => i.state !== 'handin').map(({ name, files, state }) => {
          const { label, Icon, tone } = DOC_STATE[state];
          const single = files.length === 1;
          // View, Accept and "Needs another look" for one file, on the same line as the document
          const actions = (file) => {
            const writing = problem?.docId === file.DocID;
            return (
              <span className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                <button type="button" onClick={() => view(file)} aria-label={`View ${file.FileName}`} className={`${smallBtn} border-transparent text-slate-300 hover:text-white hover:bg-slate-800 focus-visible:ring-brand-400`}>
                  <Eye className="w-4 h-4" aria-hidden="true" /> View
                </button>
                {canCheck && file.Status !== 'Accepted' && (
                  <button type="button" disabled={busy === file.DocID} onClick={() => run(file.DocID, { status: 'Accepted' })} className={`${smallBtn} border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800 hover:border-success-700 focus-visible:ring-success-400`}>
                    <Check className="w-4 h-4 text-success-400" aria-hidden="true" /> Accept
                  </button>
                )}
                {canCheck && file.Status !== 'Needs another look' && !writing && (
                  <button type="button" onClick={() => setProblem({ docId: file.DocID, note: '' })} className={`${smallBtn} border-transparent text-slate-400 hover:text-danger-300 hover:bg-slate-800 focus-visible:ring-danger-400`} aria-label={`${file.FileName} needs another look`}>
                    <span className="sm:hidden" aria-hidden="true">Another look</span><span className="hidden sm:inline">Needs another look</span>
                  </button>
                )}
              </span>
            );
          };
          return (
            <li key={name} className="py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="flex items-center gap-3 min-w-0 flex-1 basis-56">
                  <Icon className={`w-4 h-4 flex-shrink-0 ${tone}`} strokeWidth={1.75} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm text-slate-100 truncate" title={single ? files[0].FileName : undefined}>{name}</span>
                    <span className={`block text-xs ${tone}`}>
                      {label}
                      {single && <span className="text-slate-500 tabular-nums"> · {formatSize(files[0].Size)}</span>}
                    </span>
                  </span>
                </span>
                {single && <span className="-ml-2.5 sm:ml-0">{actions(files[0])}</span>}
              </div>

              {files.length > 0 && (
                <ul className={`flex flex-col gap-2 pl-7 ${single ? '' : 'mt-2'}`}>
                  {files.map((file) => {
                    const writing = problem?.docId === file.DocID;
                    return (
                      <li key={file.DocID} className="text-sm">
                        {!single && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="flex items-center gap-2 min-w-0 flex-1">
                              <FileText className="w-4 h-4 flex-shrink-0 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
                              <span className="min-w-0 truncate text-slate-400">{file.FileName}</span>
                              <span className="text-xs text-slate-500 tabular-nums flex-shrink-0">{formatSize(file.Size)}</span>
                            </span>
                            {actions(file)}
                          </div>
                        )}
                        {file.Status === 'Needs another look' && file.Note && (
                          <p className="mt-1.5 text-sm text-danger-400">“{file.Note}”</p>
                        )}
                        {writing && (
                          <div className="mt-2 flex flex-col gap-2">
                            <label htmlFor={`note-${file.DocID}`} className="text-xs text-slate-400">
                              What is wrong? The family will read this.
                            </label>
                            <input
                              id={`note-${file.DocID}`}
                              type="text"
                              maxLength={300}
                              autoFocus
                              value={problem.note}
                              onChange={(e) => setProblem({ docId: file.DocID, note: e.target.value })}
                              className={`${fieldCls} h-10`}
                              placeholder="For example: the page is blurred"
                            />
                            <div className="flex gap-2">
                              <Button size="sm" variant="secondary" disabled={!problem.note.trim()} isLoading={busy === file.DocID} onClick={() => run(file.DocID, { status: 'Needs another look', note: problem.note })}>
                                Save
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setProblem(null)}>Cancel</Button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {items.some((i) => i.state === 'handin') && (
        <p className="mt-3 pt-3 border-t border-slate-800 text-xs text-slate-500">
          <span className="text-slate-400">The family hands these in at the office:</span>{' '}
          {items.filter((i) => i.state === 'handin').map((i) => i.name).join(', ')}
        </p>
      )}
    </section>
  );
}

const docCounts = (checklist, documents) => {
  const needed = checklist.filter((item) => !(item.inPerson || item.handIn));
  const accepted = needed.filter((item) => stateOf(item, documents.filter((d) => d.DocType === item.name)) === 'accepted').length;
  return { needed: needed.length, accepted };
};

// What a person did, in plain words, for the office (the family's own wording is on their page)
function staffPhrase(h) {
  const amount = h.Amount ? ` ${formatAmount(h.Amount)}` : '';
  switch (h.Action) {
    case 'submitted': return 'sent in the application';
    case 'sent in again': return 'sent the application in again';
    case 'withdrawn': return 'withdrew the application';
    case 'sent back': return 'sent it back to the family';
    case 'documents requested': return `sent it back for documents${Array.isArray(h.RequestedDocuments) && h.RequestedDocuments.length ? ` (${h.RequestedDocuments.join(', ')})` : ''}`;
    case 'discrepancy found': return 'sent it back to fix a problem with a document';
    case 'clarification requested': return 'sent it back with a question';
    case 'returned to committee': return 'sent it back to the Committee';
    case 'not approved': return 'did not approve it';
    case 'paid': return `paid${amount}, which completes the payment`;
    case 'part paid': return `paid${amount}, part of the amount`;
    case 'approved': {
      // An approval made knowing it went over the year's budget says so (spec R34)
      const over = h.OverBudget ? ', over the budget' : '';
      if (h.Stage === 'Document check') return 'checked the documents and passed it to the committee';
      if (h.Stage === 'Committee review') return `approved${amount}${over}`;
      if (h.Stage === 'Financial approval') return `gave final approval for${amount}${over}`;
      return `approved${amount}${over}`;
    }
    default: return h.Action;
  }
}

// What the family changed when correcting the application after it was sent back (spec R8). The server only sends
// changes to what this role may see.
const RESULT_WORDS_SHORT = { known: 'Result known', awaited: 'Result awaited', first: 'First year, no earlier result' };
function changeValue(c, v) {
  if (v === null || v === undefined) return 'Not given';
  if (c.kind === 'money') return formatAmount(v) || '₹0';
  if (c.kind === 'percent') return `${v}%`;
  if (c.label === 'Result') return RESULT_WORDS_SHORT[v] || String(v);
  return String(v);
}

function ChangesCard({ changes }) {
  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6" aria-labelledby="changes-title">
      <h3 id="changes-title" className="text-base font-semibold text-white">What the family changed</h3>
      <p className="mt-1 text-sm text-slate-400">Since it was sent back to them.</p>
      {changes.length === 0 ? (
        <p className="mt-3 text-sm text-slate-300">No answers were changed. Check the documents and the reason it was sent back.</p>
      ) : (
        <dl className="mt-3 divide-y divide-slate-800 text-sm">
          {changes.map((c) => (
            <div key={c.label} className="py-2.5 first:pt-0 last:pb-0">
              <dt className="text-xs text-slate-500">{c.label}</dt>
              <dd className="mt-0.5 break-words">
                <span className="text-slate-400 line-through decoration-slate-600">{changeValue(c, c.from)}</span>
                <span className="sr-only"> changed to </span>
                <span className="text-slate-500" aria-hidden="true"> → </span>
                <span className="font-medium text-white">{changeValue(c, c.to)}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

const TIMELINE_ICON = {
  submitted: { Icon: Send, tone: 'text-brand-300' },
  'sent in again': { Icon: Send, tone: 'text-brand-300' },
  approved: { Icon: CheckCircle2, tone: 'text-success-400' },
  paid: { Icon: Banknote, tone: 'text-success-400' },
  'part paid': { Icon: Banknote, tone: 'text-success-400' },
  'sent back': { Icon: Undo2, tone: 'text-warning-400' },
  'not approved': { Icon: XCircle, tone: 'text-danger-400' },
  withdrawn: { Icon: XCircle, tone: 'text-slate-400' },
};

// Who did what, newest first. `bare`: one line each, as a section of a larger card.
function Timeline({ history, title = 'What has happened', bare = false }) {
  if (history.length === 0) return null;
  const roleOf = (h) => (h.ByRole === 'Family' ? 'family' : ROLE_LABELS[h.ByRole] || h.ByRole);
  if (bare) {
    return (
      <div>
        <h3 className="text-base font-semibold text-white">{title}</h3>
        <ol className="mt-4 flex flex-col gap-4">
          {[...history].reverse().map((h, i) => {
            const { Icon, tone } = TIMELINE_ICON[h.Action] || { Icon: CircleDashed, tone: 'text-slate-400' };
            return (
              <li key={`${h.At}-${i}`} className="flex gap-3 text-sm">
                <span className="hidden sm:block w-24 shrink-0 text-xs leading-5 text-slate-500 tabular-nums">{formatDate(h.At)}</span>
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${tone}`} aria-hidden="true" />
                <p className="min-w-0 text-slate-300">
                  <span className="text-white">{h.By}</span> <span className="text-slate-500">({roleOf(h)})</span> {staffPhrase(h)}
                  {h.Comment && <span className="block text-slate-400">“{h.Comment}”</span>}
                  <span className="sm:hidden block text-xs text-slate-500">{formatDate(h.At)}</span>
                </p>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }
  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <ol className="mt-4 flex flex-col">
        {[...history].reverse().map((h, i, all) => {
          const { Icon, tone } = TIMELINE_ICON[h.Action] || { Icon: CircleDashed, tone: 'text-slate-400' };
          return (
            <li key={`${h.At}-${i}`} className="relative flex gap-3 pb-5 last:pb-0">
              {i < all.length - 1 && <span className="absolute left-[0.6875rem] top-6 bottom-0 w-px bg-slate-800" aria-hidden="true" />}
              <span className="relative z-10 mt-0.5 flex-shrink-0 w-6 h-6 rounded-full bg-slate-900 flex items-center justify-center">
                <Icon className={`w-4 h-4 ${tone}`} aria-hidden="true" />
              </span>
              <div className="min-w-0 text-sm">
                <p className="text-slate-200">
                  <span className="font-medium text-white">{h.By}</span>{' '}
                  <span className="text-slate-500">({roleOf(h)})</span>{' '}
                  {staffPhrase(h)}
                </p>
                {h.Comment && <p className="mt-0.5 text-slate-400">“{h.Comment}”</p>}
                <p className="mt-0.5 text-xs text-slate-500">{formatDate(h.At)}{h.Stage && h.Action !== 'submitted' && h.Action !== 'sent in again' ? ` · ${h.Stage}` : ''}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// How the policy amount was worked out, for the people who decide the amount. The policy amount is a hard cap: they enter the amount
// themselves. A tight ledger: each line a label and an amount, the total as the last line, the rules folded away.
function Step({ label, hint, value, sign, strong }) {
  return (
    <li className="py-2 flex items-baseline justify-between gap-4">
      <span className="min-w-0">
        <span className={strong ? 'text-sm font-medium text-white' : 'text-sm text-slate-300'}>{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      <span className={`flex-shrink-0 text-sm tabular-nums ${strong ? 'font-medium text-white' : 'text-slate-200'}`}>
        {sign}{value}
      </span>
    </li>
  );
}

// "More details" and "How it was worked out": a quiet line that opens what most people do not need every time
function Fold({ label, children }) {
  return (
    <details className="group mt-5">
      <summary className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-slate-200 cursor-pointer list-none rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
        {label}
        <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

// For a scholarship the family names no amount (spec §5.3), so there is no "asked" line: the costs still to cover
// are already in the working. A loan shows the amount the family asked to borrow.
function CalculationCard({ how, asked, loan }) {
  const money = (n) => formatAmount(n) || '₹0';
  const covers = how.netExpenses > 0;
  const countedPart = how.eligibleExpenses > 0 && how.eligibleExpenses !== how.totalExpenses;
  return (
    <div>
      <h3 className="text-base font-semibold text-white">Policy amount</h3>
      <p className="mt-3 text-3xl font-semibold text-white tabular-nums">{money(how.eligibleAmount)}</p>
      <p className="mt-1 text-sm text-slate-400">The most the Mandal’s policy allows. An approval cannot be more than this.</p>

      <Fold label="How it was worked out">
        <ol className="max-w-md divide-y divide-slate-800">
          {!how.loanOnly && (
            <>
              <Step label="Costs for the year" value={money(how.totalExpenses)} />
              {countedPart && <Step label="of which school costs counted (Rule 7A)" value={money(how.eligibleExpenses)} />}
              {how.otherScholarship > 0 && <Step label="Other scholarships (Rule 11)" value={money(how.otherScholarship)} sign="− " />}
              {how.parentContrib > 0 && <Step label="The family’s own contribution" value={money(how.parentContrib)} sign="− " />}
              <Step label="Still needs covering" value={covers ? money(how.netExpenses) : '₹0'} strong />
            </>
          )}
          <Step
            label={how.loanOnly ? 'Loan limit for this course' : 'Policy limit for this course'}
            hint={how.specialLimit ? 'The higher limit for a special case with good results' : undefined}
            value={how.policyLimit > 0 ? money(how.policyLimit) : 'No limit set'}
          />
          {loan && <Step label="Asked to borrow" value={money(asked)} />}
          {how.hostelAmount > 0 && (
            <Step
              label={`Hostel allowance, ${how.hostelMonths} ${how.hostelMonths === 1 ? 'month' : 'months'} (Rule 7A(iii))`}
              hint={how.hostelRate > 0 ? `${money(how.hostelRate)} a month, up to ₹1,500 or the actual cost if lower` : undefined}
              value={money(how.hostelAmount)}
              sign="+ "
            />
          )}
          <Step label={`The lowest of those${how.hostelAmount > 0 ? ', with the hostel allowance' : ''}`} value={money(how.eligibleAmount)} strong />
        </ol>
        {how.notes.length > 0 && (
          <>
            <h4 className="mt-5 text-sm text-slate-400">Rules that applied</h4>
            <ul className="mt-2 max-w-prose flex flex-col gap-1.5 text-sm text-slate-300 list-disc pl-5">
              {how.notes.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </>
        )}
      </Fold>
    </div>
  );
}

export function ReviewPage({ appId, onBack, onDone, backLabel = 'Back to the queue' }) {
  const { user } = useAuth();
  const [detail, setDetail] = useState(null);
  const [docs, setDocs] = useState({ checklist: [], documents: [] });
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);
  // The server's warning that this approval goes over the year's budget; the person can still approve (spec R34)
  const [budgetWarning, setBudgetWarning] = useState(null);
  const [paidMessage, setPaidMessage] = useState(null);
  const [emailRetrying, setEmailRetrying] = useState('');
  const [emailRetryMessage, setEmailRetryMessage] = useState('');
  const [convertLoan, setConvertLoan] = useState(false);
  const [mode, setMode] = useState(null); // while a reason is being written: 'return', 'reject' or 'return_to_committee'
  // Sending back is one choice with a reason: what the family needs to do (owner, 19 Dec 2026)
  const [sendKind, setSendKind] = useState('return'); // 'return' | 'request_docs' | 'discrepancy' | 'request_clarification'
  const [missingDocs, setMissingDocs] = useState([]);
  const [discrepancyType, setDiscrepancyType] = useState('Name mismatch between documents');

  const load = useCallback(async () => {
    try {
      const [d, documentData] = await Promise.all([fetchStaffApplication(appId), fetchDocuments(appId)]);
      setDetail(d);
      setDocs(documentData);
    } catch (err) {
      setError(err.message || 'We could not load this application.');
    }
  }, [appId]);

  const retryEmail = async (kind) => {
    setEmailRetrying(kind); setEmailRetryMessage('');
    try {
      const result = await retryLoanEmail(appId, kind);
      setEmailRetryMessage(result.message || 'Email retry finished.');
      await load();
    } catch (err) { setEmailRetryMessage(err.message || 'We could not retry this email.'); }
    finally { setEmailRetrying(''); }
  };

  useEffect(() => {
    load();
  }, [load]);

  if (error || !detail) {
    return (
      <FormPage backLabel={backLabel} onBack={onBack} title="Application">
        {error ? (
          <Alert type="error">{error}</Alert>
        ) : (
          <div className="py-16 flex flex-col items-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading the application…</p>
          </div>
        )}
      </FormPage>
    );
  }

  const { application: app, history, waitingFor, canAct } = detail;
  const payments = detail.payments || [];
  const role = user?.Role;
  const isVerifier = role === 'Verifier';
  const withOffice = app.Status === 'Submitted' || app.Status === 'In Review';
  // Only the person working on it checks documents (spec §7.1.2)
  const hold = detail.hold || {};
  const canCheck = (role === 'Verifier' || isCommitteeRole(role) || isTrusteeRole(role)) && withOffice && hold.HeldByMe;
  const decidesAmount = canAct && (app.WorkflowVersion === 2 ? app.CurrentStep >= 2 && app.CurrentStep <= 5 : app.CurrentStep === 2 || app.CurrentStep === 3);
  const lowerThanAsked = decidesAmount && Number(amount) > 0 && Number(amount) < app.AmountRequested;
  const policyAllows = !isVerifier && app.Eligibility?.Calculation ? Number(app.Eligibility.Calculation.eligibleAmount) || 0 : null;
  const overPolicy = decidesAmount && policyAllows !== null && Number(amount) > policyAllows;
  // Rule 7D: the Education Committee may convert a PG/professional loan to a scholarship for a special case with
  // a last result above 80%. The server checks the same conditions.
  const canConvertLoan = isCommitteeRole(role) && app.CurrentStep === 2 && app.Category === 'Education Loan'
    && app.Eligibility?.Calculation?.loanOnly && app.Eligibility?.specialCase && Number(app.MarksPercent) > 80;

  const act = async (chosen, { anyway = false } = {}) => {
    // "Send back" goes as the kind of sending back chosen, so the family is told exactly what is needed
    const action = chosen === 'return' ? sendKind : chosen;
    setActionError(null);
    setBudgetWarning(null);
    if (action === 'request_docs' && missingDocs.length === 0) {
      setActionError('Please tick at least one document the family needs to add.');
      return;
    }
    if (action !== 'approve' && !note.trim() && action !== 'request_docs') {
      setActionError(chosen === 'return' ? 'Please say what the family needs to do.'
        : action === 'return_to_committee' ? 'Please say what the Committee should look at again.'
          : 'Please give the reason. The family will read it.');
      return;
    }
    if (decidesAmount && action === 'approve' && !(Number(amount) > 0)) {
      setActionError('Please enter the amount you are approving.');
      return;
    }
    if (decidesAmount && action === 'approve' && policyAllows !== null && Number(amount) > policyAllows) {
      setActionError(`The policy allows at most ${formatAmount(policyAllows) || '₹0'} for this application.`);
      return;
    }
    if (lowerThanAsked && action === 'approve' && !note.trim()) {
      setActionError(isLoanApp(app) ? 'Please give a reason for approving less than was asked.' : 'Please give a reason for approving less than the costs still to cover.');
      return;
    }
    setBusy(chosen);
    try {
      const res = await reviewApplication(appId, {
        action,
        remarks: note,
        ...(action === 'request_docs' ? { missingDocs } : {}),
        ...(action === 'discrepancy' ? { discrepancyType } : {}),
        approvedAmount: decidesAmount && action === 'approve' ? Number(amount) : undefined,
        ...(convertLoan && action === 'approve' && canConvertLoan ? { convertLoan: true } : {}),
        ...(anyway ? { overBudget: true } : {}),
      });
      onDone(`${app.AppUID}: ${res.message}`);
    } catch (err) {
      if (err.data?.code === 'OVER_BUDGET') setBudgetWarning(err.message);
      else setActionError(err.message || 'We could not save your decision.');
    } finally {
      setBusy(null);
    }
  };

  const approveLabel = role === 'Verifier' ? 'Pass to the committee' : 'Approve';
  // The Verifier cannot pass an application on until every document is accepted (the server checks this too)
  const outstanding = canAct && app.CurrentStep === 1 ? Math.max(0, (app.DocsRequired || 0) - (app.DocsAccepted || 0)) : 0;
  // New applications are submitted at step 1; later workflow stages use In Review.
  // The verifier needs the decision controls here to pass the application to the committee.
  const showDecision = canAct && (app.WorkflowVersion === 2
    ? app.CurrentStep <= 5 && (app.CurrentStep === 1 ? app.Status === 'Submitted' : app.Status === 'In Review')
    : app.CurrentStep < 4);
  const about = app.About || {};
  const RESULT_WORDS = { known: 'Result known', awaited: 'Result awaited', first: 'First year, no earlier result' };
  const yesNo = (v) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : null);
  const facts = [
    ['Sent on', formatDate(app.SubmittedDate)],
    app.MarksPercent ? ['Last result', `${app.MarksPercent}%`] : null,
    about.resultStatus ? ['Result', RESULT_WORDS[about.resultStatus] || about.resultStatus] : null,
    about.promoted_atkt ? ['Promoted with pending subjects (ATKT)', 'Yes'] : null,
    app.CourseName ? ['Course', app.CourseName] : null,
    app.InstitutionName ? ['School or college', app.InstitutionName] : null,
    about.board ? ['Board', about.board] : null,
    about.streamDetail ? ['Stream or faculty', about.streamDetail] : null,
    about.courseYears ? ['Course length', `${about.courseYears} ${about.courseYears === 1 ? 'year' : 'years'}`] : null,
    Array.isArray(about.last3YearPcts) && about.last3YearPcts.length === 3
      ? ["Last 3 years' results", about.last3YearPcts.map((v) => `${v}%`).join(', ')]
      : null,
    yesNo(about.ownsFourWheeler) ? ['Owns a four-wheeler', yesNo(about.ownsFourWheeler)] : null,
    yesNo(about.ownsHouseProperty) ? ['Owns a house or property in the city', yesNo(about.ownsHouseProperty)] : null,
    yesNo(about.bigAgriculture) ? ['Large-scale farming', yesNo(about.bigAgriculture)] : null,
    about.dependents ? ['People depending on the income', String(about.dependents)] : null,
    about.siblingsInCollege ? ['Brothers or sisters in college', String(about.siblingsInCollege)] : null,
    about.bpmYears ? ['Years as a Mandal member', `${about.bpmYears} (as the family says; office checks membership)`] : null,
    // Only the Trustee / Treasurer and the Administrator are sent this (spec §7.1.1)
    'BudgetLeft' in app
      ? [`Left in the ${app.AcademicYear} ${app.Category === 'Education Loan' ? 'loan' : 'scholarship'} budget`,
        app.BudgetLeft === null ? 'No budget set' : app.BudgetLeft < 0 ? `${formatAmount(-app.BudgetLeft)} over` : formatAmount(app.BudgetLeft) || '₹0']
      : null,
  ].filter(Boolean);
  const budgetFact = facts.find(([label]) => label.startsWith('Left in the'));
  const lastResult = app.MarksPercent ? `${app.MarksPercent}%` : about.resultStatus ? RESULT_WORDS[about.resultStatus] || about.resultStatus : null;
  const keyFacts = [
    app.CourseName ? ['Course', app.CourseName] : null,
    app.InstitutionName ? ['School or college', app.InstitutionName] : null,
    lastResult ? ['Last result', lastResult] : null,
  ].filter(Boolean);
  const LEADING = ['Course', 'School or college', 'Last result', 'Result', 'Sent on'];
  const moreFacts = facts.filter(([label]) => !LEADING.includes(label) && label !== budgetFact?.[0]);
  // Longer answers in the family's own words
  const writings = [
    about.reason ? ['How this scholarship will help', about.reason] : null,
    about.achievements ? ['Special achievements or awards', about.achievements] : null,
  ].filter(Boolean);
  const costs = app.Costs || {};
  // School scholarships count only school fees/bus/uniform (and Std 9-12 tuition); other levels count all costs.
  const countedCosts = costs.eligibleExpenses > 0 && costs.eligibleExpenses < (costs.totalExpenses || 0)
    ? costs.eligibleExpenses
    : (costs.totalExpenses || 0);
  const toCover = Math.max(0, countedCosts - (costs.otherScholarship || 0) - (costs.parentContrib || 0));
  const policyLines = app.Eligibility ? [...app.Eligibility.errors, ...app.Eligibility.warnings] : [];
  const waiting = app.WaitingDays === 0 ? 'Since today' : `${app.WaitingDays} ${app.WaitingDays === 1 ? 'day' : 'days'} waiting`;

  const finalAmount = ['Approved', 'Paid'].includes(app.Status) && Number(app.ApprovedAmount) > 0;
  // What the same student already got this academic year, and what is left under the policy (spec R75)
  const given = app.GivenThisYear?.Amount > 0 ? app.GivenThisYear : null;
  const policyLeft = given && policyAllows !== null ? Math.max(policyAllows - given.Amount, 0) : null;
  const cancelMode = () => { setMode(null); setNote(''); setActionError(null); setMissingDocs([]); setSendKind('return'); };
  // What sending back can ask for at this stage (the server checks the same): documents at Document check and Committee
  // review, an explanation at Committee review and Financial approval, and anything else at any stage
  const sendKinds = [
    ...([1, 2].includes(app.CurrentStep) ? [['request_docs', 'Add missing documents'], ['discrepancy', 'Fix a problem with a document']] : []),
    ...([2, 3].includes(app.CurrentStep) ? [['request_clarification', 'Explain something']] : []),
    ['return', 'Fix something else'],
  ];
  const reasonLabel =
    mode === 'return'
      ? (sendKind === 'request_docs' ? 'Anything to add? (optional)'
        : sendKind === 'discrepancy' ? 'What is wrong with the document?'
          : sendKind === 'request_clarification' ? 'What should the family explain?'
            : 'What does the family need to fix?')
      : mode === 'return_to_committee' ? 'What should the Committee look at again?'
        : 'Why is it not approved?';
  // Who reads the note: the family, except when the Trustee sends it back to the Committee
  const noteReader = mode === 'return_to_committee' ? 'Only the office will read this.' : 'The family will read this.';

  // What the committee decided, for the Trustee's final approval
  const committeeDecision = [...history].reverse().find((h) => h.Action === 'approved' && h.Stage === 'Committee review');
  const finalPaymentStep = app.WorkflowVersion === 2 ? app.CurrentStep === 5 && app.Status === 'Approved' : app.CurrentStep === 4 && app.Status === 'Approved';
  const showPayment = (canAct && finalPaymentStep) || payments.length > 0 || app.Status === 'Paid';
  const showHold = detail.canTake || hold.HeldByMe || detail.canReassign;
  const counts = docCounts(docs.checklist, docs.documents);
  const onDocumentChanged = (updated) => {
    setDocs((prev) => ({ ...prev, documents: prev.documents.map((d) => (d.DocID === updated.DocID ? { ...d, ...updated } : d)) }));
    // The counts on this page follow the documents
    setDetail((prev) => prev && ({ ...prev }));
    load();
  };

  // The documents: open and first for the Verifier, whose job they are; folded away for the others
  const documentsBlock = isVerifier ? (
    <StaffDocuments appId={app.AppID} checklist={docs.checklist} documents={docs.documents} canCheck={canCheck} onChanged={onDocumentChanged} />
  ) : docs.checklist.length > 0 && (
    <details className="group">
      <summary className="cursor-pointer list-none px-5 sm:px-6 py-4 flex items-center justify-between gap-3 hover:bg-slate-800/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400">
        <span className="flex items-baseline gap-3">
          <span className="text-base font-semibold text-white">Documents</span>
          {counts.needed > 0 && <span className="text-sm text-slate-300 tabular-nums">{counts.accepted} of {counts.needed} accepted</span>}
        </span>
        <ChevronDown className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="px-5 sm:px-6 pb-5">
        <StaffDocuments bare appId={app.AppID} checklist={docs.checklist} documents={docs.documents} canCheck={canCheck} onChanged={onDocumentChanged} />
      </div>
    </details>
  );

  // What the application is about: the facts, the family's own words, the policy check and the costs
  const showCosts = costs.totalExpenses > 0 && !(!isVerifier && app.Eligibility?.Calculation);
  const aboutInner = (
    <>
      <h3 id="about-title" className="px-5 sm:px-6 pt-5 text-base font-semibold text-white">About the application</h3>

      {policyLines.length > 0 && (
        <ul className="mx-5 sm:mx-6 mt-3 rounded-lg border border-warning-800/60 bg-warning-950/30 px-3 py-2.5 flex flex-col gap-1.5 text-sm text-warning-300">
          {policyLines.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      )}

      {facts.length > 0 && (
        <dl className="px-5 sm:px-6 pt-4 pb-5 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="mt-0.5 text-slate-100 break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {writings.length > 0 && (
        <div className="px-5 sm:px-6 py-4 border-t border-slate-800 flex flex-col gap-4 text-sm">
          {writings.map(([label, text]) => (
            <div key={label}>
              <h4 className="text-xs text-slate-500">{label}</h4>
              <p className="mt-0.5 text-slate-100 whitespace-pre-line break-words max-w-prose">{text}</p>
            </div>
          ))}
        </div>
      )}

      {showCosts && (
        <div className="px-5 sm:px-6 py-4 border-t border-slate-800">
          <h4 className="text-xs text-slate-500">Costs for the year</h4>
          <dl className="mt-2 text-sm divide-y divide-slate-800 max-w-md">
            <div className="py-2 flex justify-between gap-4"><dt className="text-slate-300">Total costs</dt><dd className="text-slate-100 tabular-nums">{formatAmount(costs.totalExpenses)}</dd></div>
            {costs.eligibleExpenses > 0 && costs.eligibleExpenses !== costs.totalExpenses && (
              <div className="py-2 flex justify-between gap-4"><dt className="text-slate-400 pl-3">of which school costs counted</dt><dd className="text-slate-300 tabular-nums">{formatAmount(costs.eligibleExpenses)}</dd></div>
            )}
            {costs.tuitionFees > 0 && (
              <div className="py-2 flex justify-between gap-4"><dt className="text-slate-400 pl-3">of which tuition fees</dt><dd className="text-slate-300 tabular-nums">{formatAmount(costs.tuitionFees)}</dd></div>
            )}
            {typeof costs.feesPaid === 'boolean' && (
              <div className="py-2 flex justify-between gap-4">
                <dt className="text-slate-300">Fees already paid</dt>
                <dd className="text-slate-100">{costs.feesPaid ? `Yes${costs.feePaymentDate ? `, on ${formatDate(costs.feePaymentDate)}` : ''}` : 'No'}</dd>
              </div>
            )}
            {costs.termAhead === true && (
              <div className="py-2 flex justify-between gap-4"><dt className="text-slate-300">Current or coming term</dt><dd className="text-slate-100">Yes</dd></div>
            )}
            {costs.otherScholarship > 0 && (
              <div className="py-2 flex justify-between gap-4"><dt className="text-slate-300">Other scholarships</dt><dd className="text-slate-100 tabular-nums">− {formatAmount(costs.otherScholarship)}</dd></div>
            )}
            {costs.parentContrib > 0 && (
              <div className="py-2 flex justify-between gap-4"><dt className="text-slate-300">Family’s own contribution</dt><dd className="text-slate-100 tabular-nums">− {formatAmount(costs.parentContrib)}</dd></div>
            )}
            <div className="py-2 flex justify-between gap-4"><dt className="font-medium text-white">Left to cover</dt><dd className="font-semibold text-white tabular-nums">{formatAmount(toCover) || '₹0'}</dd></div>
            {costs.hostelMonths > 0 && (
              <div className="py-2 flex justify-between gap-4"><dt className="text-slate-300">Lives away from home</dt><dd className="text-slate-100">{costs.hostelMonths} {costs.hostelMonths === 1 ? 'month' : 'months'} of hostel</dd></div>
            )}
            {costs.hostelMonths > 0 && costs.hostelMonthlyCost > 0 && (
              <div className="py-2 flex justify-between gap-4"><dt className="text-slate-400 pl-3">Hostel cost each month</dt><dd className="text-slate-300 tabular-nums">{formatAmount(costs.hostelMonthlyCost)}</dd></div>
            )}
            {app.Eligibility?.Calculation?.hostelAmount > 0 && (
              <div className="py-2 flex justify-between gap-4">
                <dt className="text-slate-300">Hostel allowance (Rule 7A(iii))</dt>
                <dd className="text-slate-100 tabular-nums">+ {formatAmount(app.Eligibility.Calculation.hostelAmount)}</dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </>
  );

  // Only "Sent on" is not worth a box of its own: the timeline already says it
  const hasAbout = facts.length > 1 || writings.length > 0 || showCosts || policyLines.length > 0;

  // The decision, in the rail
  const decisionBlock = showDecision && (
    <div>
      <h3 className="text-sm font-medium text-white">Your decision</h3>
      <p className="mt-0.5 text-xs text-slate-400">
        {role === 'Verifier' && 'When every document is accepted, pass it to the committee.'}
        {isCommitteeRole(role) && 'Set the amount. Above the approval limit it also goes to the Trustee / Treasurer.'}
        {isTrusteeRole(role) && 'Give final approval for the amount, or send it back.'}
      </p>

      {isTrusteeRole(role) && committeeDecision && (
        <p className="mt-3 text-sm text-slate-300">
          The committee approved <span className="font-semibold tabular-nums text-white">{formatAmount(committeeDecision.Amount)}</span>
          {Number(committeeDecision.Amount) < Number(app.AmountRequested) && <span className="text-slate-400"> ({neededLabel(app).toLowerCase()} {formatAmount(app.AmountRequested)})</span>}.
        </p>
      )}
      {isTrusteeRole(role) && app.CommitteeRemarks && (
        <p className="mt-2 text-xs text-slate-400">Committee remarks: “{app.CommitteeRemarks}”</p>
      )}

      {decidesAmount && !mode && (
        <div className="mt-3">
          <label htmlFor="amount" className="block text-sm text-slate-200 mb-1.5">Amount to approve</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
            <input
              id="amount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Enter the amount"
              aria-describedby="amount-help"
              value={amount}
              onChange={(e) => { setAmount(e.target.value.replace(/\D/g, '').slice(0, 9)); setBudgetWarning(null); }}
              className={`${fieldCls} h-10 pl-7 tabular-nums`}
            />
          </div>
          {given && (
            <Alert type="warning" className="mt-2">
              Already given to {app.ApplicantName} this year: {formatAmount(given.Amount)} ({given.Applications.map((a) => a.AppUID).join(', ')}).
              {policyLeft !== null && <> Left under the policy: {formatAmount(policyLeft) || '₹0'}.</>} The policy's limits are for the whole year.
            </Alert>
          )}
          <p id="amount-help" className="mt-1.5 text-xs text-slate-400">
            {Number(amount) > 0 && <span className="text-slate-200 tabular-nums">{formatAmount(amount)}. </span>}
            {neededLabel(app)} {formatAmount(app.AmountRequested)}
            {policyAllows !== null && <>, the policy allows {formatAmount(policyAllows) || '₹0'}</>}.
            {' '}
            {[
              policyAllows !== null && policyAllows > 0 && Number(amount) !== policyAllows && ['policy', policyAllows, 'Use the policy amount'],
              isTrusteeRole(role) && committeeDecision && Number(amount) !== Number(committeeDecision.Amount) && !(Number(committeeDecision.Amount) === policyAllows && Number(amount) !== policyAllows) && ['committee', committeeDecision.Amount, 'Use the committee’s amount'],
            ].filter(Boolean).map(([key, value, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => { setAmount(String(value)); setBudgetWarning(null); }}
                className="mr-3 text-brand-300 hover:text-brand-200 underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                {label}
              </button>
            ))}
          </p>
          {overPolicy && (
            <p role="alert" className="mt-1.5 text-sm text-danger-400">
              The policy allows at most {formatAmount(policyAllows) || '₹0'} for this application. Please enter that amount or less.
            </p>
          )}
          {canConvertLoan && (
            <label className="mt-4 flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
              <input
                id="convertLoan"
                type="checkbox"
                checked={convertLoan}
                onChange={(e) => setConvertLoan(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer"
              />
              <span>
                Convert this loan to a scholarship (Rule 7D)
                <span className="block text-xs text-slate-400">
                  Allowed for a special case with a last result above 80%. The conversion is recorded in the history. Enter the amount to approve above.
                </span>
              </span>
            </label>
          )}
        </div>
      )}

      {/* Sending back: one choice of what the family needs to do, then the details for that choice */}
      {mode === 'return' && sendKinds.length > 1 && (
        <fieldset className="mt-3">
          <legend className="block text-sm text-slate-200 mb-1.5">What does the family need to do?</legend>
          <div className="flex flex-col gap-1">
            {sendKinds.map(([value, label]) => (
              <label key={value} className="flex items-center gap-2.5 min-h-9 px-2 rounded-md text-sm text-slate-200 cursor-pointer hover:bg-slate-800/60">
                <input
                  type="radio"
                  name="sendKind"
                  value={value}
                  checked={sendKind === value}
                  onChange={() => { setSendKind(value); setActionError(null); }}
                  className="w-4 h-4 accent-brand-600 cursor-pointer"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {mode === 'return' && sendKind === 'request_docs' && (
        <fieldset className="mt-3">
          <legend className="block text-sm text-slate-200 mb-1.5">Which documents?</legend>
          <div className="flex flex-col gap-1">
            {docs.checklist.map((item) => (
              <label key={item.name} className="flex items-center gap-2.5 min-h-8 px-2 rounded-md text-sm text-slate-200 cursor-pointer hover:bg-slate-800/60">
                <input
                  type="checkbox"
                  checked={missingDocs.includes(item.name)}
                  onChange={(e) => setMissingDocs((prev) => (e.target.checked ? [...prev, item.name] : prev.filter((d) => d !== item.name)))}
                  className="w-4 h-4 rounded accent-brand-600 cursor-pointer"
                />
                {item.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {mode === 'return' && sendKind === 'discrepancy' && (
        <div className="mt-3">
          <label htmlFor="discrepancyType" className="block text-sm text-slate-200 mb-1.5">What kind of problem?</label>
          <SelectBox id="discrepancyType" value={discrepancyType} onChange={(e) => setDiscrepancyType(e.target.value)} className={`${fieldCls} !h-10 text-sm`}>
            <option value="Name mismatch between documents">The name differs between documents</option>
            <option value="Income certificate mismatch">The income certificate does not match</option>
            <option value="Bank details mismatch">The bank details do not match</option>
            <option value="Inconsistent academic information">The study details do not match</option>
            <option value="Other discrepancy">Something else</option>
          </SelectBox>
        </div>
      )}

      {(mode || lowerThanAsked) && (
        <div className="mt-3">
          <label htmlFor="note" className="block text-sm text-slate-200 mb-1.5">
            {mode ? reasonLabel : isLoanApp(app) ? 'Why less than was asked?' : 'Why less than the costs still to cover?'} <span className="text-xs text-slate-500">{noteReader}</span>
          </label>
          <textarea
            id="note"
            rows={3}
            maxLength={300}
            autoFocus={Boolean(mode)}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={`${fieldCls} py-2`}
          />
        </div>
      )}

      {outstanding > 0 && !mode && (
        <p className="mt-3 text-sm text-warning-300" role="status">
          {outstanding} {outstanding === 1 ? 'document is' : 'documents are'} still to be accepted first.
        </p>
      )}
      {actionError && <p role="alert" className="mt-3 text-sm text-danger-400">{actionError}</p>}
      {budgetWarning && (
        <div role="alert" className="mt-3 rounded-lg border border-warning-800/60 bg-warning-950/40 p-3">
          <p className="flex items-start gap-2 text-sm text-warning-200">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
            <span>{budgetWarning}</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => act('approve', { anyway: true })} isLoading={busy === 'approve'} disabled={busy !== null}>
              Approve anyway
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setBudgetWarning(null)} disabled={busy !== null}>Not now</Button>
          </div>
        </div>
      )}

      {!mode ? (
        <div className="mt-4 flex flex-col gap-2">
          <Button variant="primary" onClick={() => act('approve')} isLoading={busy === 'approve'} disabled={busy !== null || outstanding > 0 || (decidesAmount && !(Number(amount) > 0)) || overPolicy}>
            {approveLabel}
          </Button>
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
            <Button size="sm" variant="secondary" onClick={() => { setMode('return'); setActionError(null); }} disabled={busy !== null}>
              Send back…
            </Button>
            <Button size="sm" variant="outline" onClick={() => { setMode('reject'); setActionError(null); }} disabled={busy !== null} className="!text-danger-300 hover:!border-danger-500">
              Do not approve…
            </Button>
          </div>
          {/* The Trustee can ask the Committee to look again, without troubling the family */}
          {isTrusteeRole(role) && app.CurrentStep === 3 && (
            <Button size="sm" variant="ghost" onClick={() => { setMode('return_to_committee'); setActionError(null); }} disabled={busy !== null}>
              Send back to the Committee…
            </Button>
          )}
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          <Button variant={mode === 'reject' ? 'danger' : 'primary'} onClick={() => act(mode)} isLoading={busy === mode} disabled={busy !== null}>
            {mode === 'return' ? 'Send back to the family'
              : mode === 'return_to_committee' ? 'Send back to the Committee'
                : 'Do not approve'}
          </Button>
          <Button size="sm" variant="ghost" onClick={cancelMode} disabled={busy !== null}>Cancel</Button>
        </div>
      )}
    </div>
  );

  // Why this person cannot act, in one quiet line inside the rail
  const readOnlyLine =
    !canAct && waitingFor === role && hold.HeldByName && !hold.HeldByMe ? `${hold.HeldByName} is working on this. Only they can act on it; to ask them something, use the Team chat.`
      : !canAct && waitingFor && waitingFor !== role ? `Waiting for the ${ROLE_LABELS[waitingFor]}. You can look, but the decision is theirs.`
        : !canAct && !waitingFor && app.Status === 'Returned for corrections' ? 'With the family for corrections.'
          : null;

  return (
    <FormPage
      wide
      backLabel={backLabel}
      onBack={onBack}
      title={`${app.Category} for ${app.ApplicantName}`}
      headerExtra={
        <div className="mt-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-400">
            <span className="font-mono text-slate-300">{app.AppUID}</span>
            <Badge variant={statusVariant(app.Status)} size="sm">{statusLabel(app.Status, app.CurrentStep)}</Badge>
            {withOffice && <span>{waiting}</span>}
          </div>
          <div className="mt-5 max-w-2xl"><ApplicationProgress app={app} /></div>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-6 items-start">
        {/* The work: what to check, then what has happened */}
        <div className="flex flex-col gap-6 min-w-0 order-2 lg:order-none lg:col-start-1 lg:row-start-1">
          {paidMessage && <Alert type="success" onDismiss={() => setPaidMessage(null)}>{paidMessage}</Alert>}
          {app.SameStudent?.length > 0 && (
            <Alert type="warning">
              {app.ApplicantName} has {app.SameStudent.length === 1 ? 'another application' : `${app.SameStudent.length} other applications`} going
              for {app.Category === 'Education Loan' ? 'a loan' : 'a scholarship'} in {app.AcademicYear}:{' '}
              {app.SameStudent.map((o) => `${o.AppUID} (${statusLabel(o.Status, o.CurrentStep)})`).join(', ')}.
              Please check it is not the same request twice.
            </Alert>
          )}

          {/* Possibly the same person as someone in another family (spec R17): held until a Verifier checks it */}
          {app.SameElsewhere && (
            <Alert type="warning">
              {app.SameHeldWhy || `${app.ApplicantName} may be the same person as someone in another family. Nothing can be approved or paid until a Verifier checks it on the family’s page.`}
            </Alert>
          )}

          {/* The family asked to change details the Verifier checked; until accepted, its verified details are used (spec R73) */}
          {app.HouseholdRecheck && (
            <Alert type="info">
              This family has asked to change some checked details (for example a name, phone number or address), and the change is waiting for a Verifier.
              This application uses the family’s details as verified.
            </Alert>
          )}
          {Array.isArray(app.Changes) && <ChangesCard changes={app.Changes} />}
          {isVerifier ? (
            <>
              {documentsBlock}
              {hasAbout && <section className="rounded-xl glass-panel overflow-hidden" aria-labelledby="about-title">{aboutInner}</section>}
              <Timeline history={history} />
            </>
          ) : (
            // Everything the Committee and the Trustee read, as one document in sections
            <section className="rounded-xl glass-panel overflow-hidden divide-y divide-slate-800" aria-label="The application">
              <div className="px-5 sm:px-6 py-6">
                <h3 className="text-base font-semibold text-white">The student</h3>
                {policyLines.length > 0 && (
                  <ul className="mt-4 flex flex-col gap-1.5 text-sm text-warning-300">
                    {policyLines.map((line) => (
                      <li key={line} className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <dl className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-5">
                  {keyFacts.map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-sm text-slate-500">{label}</dt>
                      <dd className="mt-1 text-base text-white break-words">{value}</dd>
                    </div>
                  ))}
                </dl>
                {writings.map(([label, text]) => (
                  <div key={label} className="mt-6">
                    <h4 className="text-sm text-slate-500">{label}</h4>
                    <p className="mt-1 text-base text-slate-200 whitespace-pre-line break-words max-w-prose">“{text}”</p>
                  </div>
                ))}
                {moreFacts.length > 0 && (
                  <Fold label="More details">
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-sm">
                      {moreFacts.map(([label, value]) => (
                        <div key={label} className="min-w-0 flex justify-between sm:block gap-4">
                          <dt className="text-slate-500">{label}</dt>
                          <dd className="sm:mt-0.5 text-slate-200 text-right sm:text-left break-words">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </Fold>
                )}
              </div>
              {app.Eligibility?.Calculation && (
                <div className="px-5 sm:px-6 py-6">
                  <CalculationCard how={app.Eligibility.Calculation} asked={app.AmountRequested} loan={isLoanApp(app)} />
                </div>
              )}
              {history.length > 0 && <div className="px-5 sm:px-6 py-6"><Timeline bare history={history} title="Decisions so far" /></div>}
              {documentsBlock}
            </section>
          )}
        </div>

        {/* The rail: the amount, who has it, and the decision, in one place that stays in view on a wide screen.
            On a phone it comes first, so the decision is not at the bottom of a long page. */}
        <div className="flex flex-col gap-4 min-w-0 order-1 lg:order-none lg:col-start-2 lg:row-start-1 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
          <aside className="rounded-xl glass-panel divide-y divide-slate-800" aria-label="Decide">
            {role === 'Admin' && app.WorkflowVersion === 2 && app.Category === 'Education Loan' && (
              <section className="p-5" aria-label="Email delivery status">
                <h3 className="text-sm font-semibold text-white">Loan email delivery</h3>
                {emailRetryMessage && <p className="mt-2 text-xs text-slate-300" role="status">{emailRetryMessage}</p>}
                {[['approval', 'Final approval email', app.LoanApprovalEmailStatus, app.LoanApprovalEmailError, app.LoanApprovalEmailAt], ['disbursement', 'Full disbursement email', app.LoanDisbursementEmailStatus, app.LoanDisbursementEmailError, app.LoanDisbursementEmailAt]].map(([kind, label, status, failure, sentAt]) => (
                  <div key={kind} className="mt-3 border-t border-slate-800 pt-3 text-xs">
                    <div className="flex items-center justify-between gap-2"><span className="text-slate-300">{label}</span><span className={status === 'sent' ? 'text-success-300' : status === 'failed' || status === 'not_configured' ? 'text-warning-300' : 'text-slate-400'}>{status || 'Not sent yet'}</span></div>
                    {sentAt && <p className="mt-1 text-slate-500">Updated {formatDate(sentAt)}</p>}
                    {failure && <p className="mt-1 break-words text-warning-300">{failure}</p>}
                    {['failed', 'not_configured'].includes(status) && <Button size="sm" variant="outline" className="mt-2" disabled={Boolean(emailRetrying)} isLoading={emailRetrying === kind} onClick={() => retryEmail(kind)}>Retry email</Button>}
                  </div>
                ))}
              </section>
            )}
            <div className="p-5">
              <p className="text-xs text-slate-500">{neededLabel(app)}</p>
              <p className="mt-0.5 text-2xl font-semibold text-white tabular-nums">{formatAmount(app.AmountRequested)}</p>
              <p className="mt-0.5 text-sm text-slate-400">{isLoanApp(app) ? 'Loan' : 'Scholarship'} · {app.AcademicYear}</p>
              {(finalAmount || (!isVerifier && budgetFact)) && (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 text-sm">
                  {!isVerifier && budgetFact && (
                    <div className="col-span-2"><dt className="text-xs text-slate-500">{budgetFact[0]}</dt><dd className="text-slate-100 tabular-nums">{budgetFact[1]}</dd></div>
                  )}
                  {finalAmount && (
                    <div><dt className="text-xs text-slate-500">Approved</dt><dd className="text-success-300 font-medium tabular-nums">{formatAmount(app.ApprovedAmount)}</dd></div>
                  )}
                </dl>
              )}
              {app.Eligibility && (
                <p className={`mt-3 flex items-center gap-1.5 text-sm ${app.Eligibility.eligible ? 'text-success-300' : 'text-warning-300'}`}>
                  {app.Eligibility.eligible
                    ? <CheckCircle2 className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                    : <AlertTriangle className="w-4 h-4 flex-shrink-0" aria-hidden="true" />}
                  {app.Eligibility.eligible ? 'Meets the policy rules' : 'May not meet the policy rules'}
                </p>
              )}
              {(app.Eligibility?.specialCase || app.Eligibility?.loanOnly) && (
                <p className="mt-1.5 pl-[1.375rem] text-xs text-slate-400">
                  {[app.Eligibility.specialCase && 'Special case: lower-income family', app.Eligibility.loanOnly && 'Loan only'].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>

            {showHold && (
              <div className="p-5">
                <HoldPanel
                  appId={app.AppID}
                  hold={hold}
                  canTake={detail.canTake}
                  canReassign={detail.canReassign}
                  colleagues={detail.colleagues || []}
                  onChanged={(message) => { setPaidMessage(message); load(); }}
                />
              </div>
            )}

            {decisionBlock && <div className="p-5">{decisionBlock}</div>}

            {readOnlyLine && (
              <p className="p-5 flex items-start gap-2 text-sm text-slate-400">
                <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-slate-500" aria-hidden="true" />
                <span>{readOnlyLine}</span>
              </p>
            )}
          </aside>

          {showPayment && (
            <PaymentPanel
              key={`${app.PaidAmount}-${payments.length}`}
              app={app}
              payments={payments}
              canPay={canAct && finalPaymentStep && (app.WorkflowVersion === 2 ? role === 'Account Trustee' : isTrusteeRole(role))}
              onRecorded={(message) => { setPaidMessage(message); load(); }}
            />
          )}
        </div>
      </div>
    </FormPage>
  );
}
