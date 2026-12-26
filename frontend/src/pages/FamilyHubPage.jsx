import { i18nT, useTr } from "../i18n";
// src/pages/FamilyHubPage.jsx — Family registry

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchFamilyMembers, fetchMemberDrafts, deleteMemberDraft, fetchHouseholdChanges, registerHousehold, saveMemberCount, fetchMyData, fetchPrivacyRequests, sendPrivacyRequest, newestReplyAt, markRepliesSeen } from '../services/familyService';
import { fetchApplications } from '../services/applicationService';
import { Badge } from '../components/common/Badge';
import { SelectBox } from '../components/common/FormControls';
import { fieldCls, labelCls, todayInIndia } from '../utils/formFields';
import { isStudentMember, getFamilyHead, sortMembers, missingDetails, ageLabel, getInitials, isSelfRelation, occupationText, relationOf } from '../utils/family';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { Users, UserPlus, ShieldCheck, Download, AlertTriangle, ChevronRight, Check, Clock, MessageSquare, CornerUpLeft } from 'lucide-react';
import { formatDate } from '../utils/applications';
import { Link } from 'react-router-dom';
import { TAB_PATHS } from '../utils/routes';
import { DetailsCheck } from '../components/family/DetailsCheck';
import { ChangesWaiting } from '../components/family/ChangesWaiting';
import { JoinFamily } from '../components/family/JoinFamily';
import { EmailChecks } from '../components/family/EmailChecks';
import { NOTICE_PATH } from './PrivacyNoticePage';
import { PageHeader } from '../components/layout/PageHeader';

// ── Recent changes (spec R16) ──────────────────────────────────
// Anyone in the family can change it, so everyone can see who did what, and when. Folded away until opened.
function changePhrase(c) {
  return {
    'joined the family': 'signed in and joined the family',
    'email verified': c.Person ? `verified ${c.Person}’s email` : 'verified an email',
    'family closed': 'closed this family, as one of its people joined another family',
    'family member added': `added ${c.Person}`,
    'family member edited': `changed ${c.Person}’s details`,
    'family member removed': `removed ${c.Person}`,
    'home address changed': 'changed the home address',
    'family size changed': 'changed the number of people in the family',
    'family sent to the office': 'sent the family to the Mandal',
    'details corrected by the office': c.Person ? `corrected ${c.Person}’s details` : 'corrected your family’s details',
    // Moves between families (spec §4.8); the family left is never told where
    'move asked for': `asked to move ${c.Person} into this family`,
    'move accepted': `accepted ${c.Person}’s move to your family`,
    'move not accepted': `did not accept ${c.Person}’s move to your family`,
    'family member moved away': `confirmed that ${c.Person} moved to another family`,
    // Changes to an accepted family wait for the office (spec R73): sent, then accepted or sent back
    'changes sent to the office': c.Person ? `sent a change about ${c.Person} to the office to check` : 'sent a change to the home details to the office to check',
    'family changes accepted': 'accepted your family’s changes',
    'family changes sent back': 'sent your family’s changes back, so nothing changed'
  }[c.Action] || c.Action;
}
function RecentChanges({
  changes
}) {
  const tr = useTr();
  if (!changes || changes.length === 0) return null;
  return <details className="group mt-4 rounded-xl glass-panel">
      <summary className="cursor-pointer list-none px-4 sm:px-5 py-3 flex items-center justify-between gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
        <span className="text-sm font-medium text-white">{tr("Recent changes")}{" "}<span className="ml-1 font-normal text-slate-400">{tr("by your family and the Mandal office")}</span>
        </span>
        <ChevronRight className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-90" aria-hidden="true" />
      </summary>
      <ul className="px-4 sm:px-5 pb-4 flex flex-col gap-2.5 text-sm">
        {changes.map((c, i) => <li key={`${c.At}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <span className="text-slate-200 min-w-0">
              <span className="font-medium text-white">{c.By}</span> {changePhrase(c)}
              {/* What the office changed, old and new, and how it was checked (spec §4.5) */}
              {c.Detail && <span className="block text-xs text-slate-400 break-words">{c.Detail}</span>}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">{formatDate(c.At)}</span>
          </li>)}
      </ul>
    </details>;
}

// ── How many people are in the family, against the people listed (spec R55a) ──
// The number is first asked in the first person's form. When it and the people listed differ, it is corrected here in a
// small box, without opening anyone's form (owner, 26 Dec 2026).
function FamilySizeDialog({
  open,
  listed,
  said,
  acting,
  onClose,
  onSaved
}) {
  const tr = useTr();
  const ref = useRef(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    if (open && !box.open) {
      setValue(String(listed || ''));
      setError(null);
      box.showModal();
    } else if (!open && box.open) box.close();
  }, [open, listed]);
  const save = async e => {
    e.preventDefault();
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 30) {
      setError('Please enter a number from 1 to 30.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await saveMemberCount(n);
      if (res?.success) onSaved(res);else setError(res?.message || 'We could not save the number. Please try again.');
    } catch (err) {
      setError(err.message || 'We could not save the number. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return <dialog ref={ref} onClose={onClose} aria-labelledby="family-size-title" className="w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-raised backdrop:bg-slate-950/70">
      <form onSubmit={save} className="p-5 flex flex-col gap-4">
        <div>
          <h2 id="family-size-title" className="card-title">{tr("How many people live in this family?")}</h2>
          <p className="mt-1 text-sm text-slate-400">{tr("Count everyone, including anyone studying or working away from home.")}</p>
          <p className="mt-2 text-sm text-slate-300 tabular-nums">{tr("Listed now: {{listed}}", { listed })}{said ? <> · {acting ? tr("The family said: {{said}}", { said }) : tr("You said: {{said}}", { said })}</> : null}</p>
        </div>
        <div>
          <label htmlFor="family-size-input" className={labelCls}>{tr("Number of people")}</label>
          <input id="family-size-input" type="text" inputMode="numeric" autoFocus maxLength={2} value={value} onChange={e => {
          setValue(e.target.value.replace(/\D/g, '').slice(0, 2));
          setError(null);
        }} aria-invalid={Boolean(error) || undefined} aria-describedby={error ? 'family-size-error' : undefined} className={`${fieldCls} w-28 tabular-nums`} />
          {error && <p id="family-size-error" role="alert" className="mt-1.5 text-sm text-danger-400">{tr(error)}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => ref.current?.close()} disabled={busy}>{tr("Cancel")}</Button>
          <Button type="submit" variant="primary" isLoading={busy}>{tr("Save")}</Button>
        </div>
      </form>
    </dialog>;
}
function MemberCountCheck({
  said,
  listed,
  acting = false,
  onAdd,
  onChangeNumber
}) {
  const tr = useTr();
  const missing = said - listed;
  // The number is corrected in the small box the button opens (owner, 26 Dec 2026)
  const text = !said ? 'Please say how many people are in the family.' : missing > 0 ? `${acting ? 'The family said' : 'You said'} ${said} ${said === 1 ? 'person is' : 'people are'} in the family, but ${listed === 1 ? 'only 1 is' : `only ${listed} are`} listed. Add the missing ${missing === 1 ? 'person' : `${missing} people`}, or correct the number.` : `${listed} ${listed === 1 ? 'person is' : 'people are'} listed, but the family said ${said} ${said === 1 ? 'is' : 'are'} in it. Correct the number, or remove anyone listed by mistake.`;
  return <div>
      <p className="text-sm text-slate-300">{tr(text)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {missing > 0 && <Button size="sm" variant="secondary" icon={UserPlus} onClick={onAdd}>{tr("Add family member")}</Button>}
        {onChangeNumber && <Button size="sm" variant="ghost" onClick={onChangeNumber}>{said ? tr("Correct the number") : tr("Add the number")}</Button>}
      </div>
    </div>;
}

// One person as one row. The whole row opens the person; everything else is on their own page.
function PersonRow({
  member,
  people,
  isHead,
  onOpen,
  me
}) {
  const tr = useTr();
  const student = isStudentMember(member);
  // "You": the person linked to this account, or (for the one who registered the family) the person marked Self.
  // Someone who joined by email sees the person marked Self as the one who registered the family (spec §4.1).
  const self = isSelfRelation(member.Relation);
  const you = member.AccountID ? member.AccountID === me?.MemberID : self && !me?.JoinedByEmailAt && !me?.ActingFor; // never for a helper (spec §4.7)
  const relation = you ? tr('You') : self ? tr('Registered the family') : relationOf(member, people, {
    short: true,
    me
  });
  const tags = [isHead && tr('Family head'), student && tr('Student')].filter(Boolean);
  const detail = student ? [member.SchoolCollege, member.Education && i18nT('studying {{what}}', { what: tr(member.Education) })].filter(Boolean).join(', ') : [tr(occupationText(member)), member.EducationLevel && i18nT('education: {{level}}', { level: tr(member.EducationLevel) })].filter(Boolean).join(', ');
  const missing = missingDetails(member);
  return <li className="relative group px-4 sm:px-5 py-3.5 flex items-center gap-3 transition-colors hover:bg-slate-800/40 focus-within:bg-slate-800/40">
      <span className="avatar w-9 h-9 text-xs" aria-hidden="true">
        {getInitials(member.Name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <button type="button" onClick={() => onOpen(member)} className="text-left text-sm font-medium text-white group-hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 after:absolute after:inset-0">
            {member.Name}
          </button>
          <span className="text-sm text-slate-400">{[relation, ageLabel(member.DOB)].filter(Boolean).join(', ')}</span>
          {tags.map(t => <Badge key={t} size="sm" variant={t === 'Student' ? 'brand' : 'default'}>{t}</Badge>)}
        </p>
        {detail && <p className="text-sm text-slate-400 truncate">{detail}</p>}
        {missing.length > 0 && <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-warning-300">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />{tr("Add")}{" "}{missing.join(' and ')}
          </p>}
      </div>
      <ChevronRight className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
    </li>;
}

// A numbered step of the registration, with a tick once it is done
function Step({
  n,
  title,
  done,
  children
}) {
  const tr = useTr();
  return <li className="relative pl-10">
      <span className={`absolute left-0 top-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium tabular-nums ${done ? 'bg-success-950 text-success-300 ring-1 ring-success-800' : 'bg-slate-800 text-slate-300 ring-1 ring-slate-700'}`} aria-hidden="true">
        {done ? <Check className="w-4 h-4" /> : n}
      </span>
      <h4 className="pt-1 text-sm font-medium text-white">
        {tr(title)}{done && <span className="sr-only">{" "}{tr("(done)")}</span>}
      </h4>
      {children && <div className="mt-2">{children}</div>}
    </li>;
}

// ── Your data and privacy (spec §13.4) ─────────────────────────
const REQUEST_KINDS = [['correction', 'Correct something', 'For example a wrong detail in an application that is already sent.'], ['erasure', 'Delete our data', 'This also withdraws your consent. The office checks first: it cannot be done while an application is going, or after a loan is paid out.'], ['complaint', 'A complaint', 'About how your family’s information is used.']];
const KIND_LABEL = Object.fromEntries(REQUEST_KINDS.map(([k, label]) => [k, label]));
const STATUS_SHOWN = {
  Open: ['Waiting for the office', 'brand'],
  Done: ['Done', 'success'],
  'Not done': ['Not done', 'warning']
};
export function PrivacyPanel() {
  const tr = useTr();
  const {
    user
  } = useAuth();
  const [requests, setRequests] = useState(null);
  const [apps, setApps] = useState([]);
  const [kind, setKind] = useState('');
  const [appId, setAppId] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(null); // 'download' | 'send'
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(null);
  const [showForm, setShowForm] = useState(false); // the request form opens only when asked for

  const load = useCallback(() => {
    fetchPrivacyRequests().then(r => {
      setRequests(r.requests);
      markRepliesSeen(user?.MemberID, newestReplyAt(r.requests)); // the replies are on screen now
    }).catch(() => setRequests([]));
  }, [user?.MemberID]);
  useEffect(() => {
    load();
    fetchApplications().then(setApps).catch(() => setApps([])); // none until the family is accepted
  }, [load]);
  const download = async () => {
    setBusy('download');
    setError(null);
    try {
      const data = await fetchMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json'
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `bharapar-setu-family-data-${todayInIndia()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message || 'We could not get your data. Please try again.');
    } finally {
      setBusy(null);
    }
  };
  const send = async e => {
    e.preventDefault();
    setError(null);
    setSent(null);
    if (!kind) {
      setError('Please choose what the request is about.');
      document.getElementById('privacy-kind')?.focus();
      return;
    }
    if (!text.trim()) {
      setError('Please write what you would like the office to do.');
      document.getElementById('privacy-text')?.focus();
      return;
    }
    setBusy('send');
    try {
      const res = await sendPrivacyRequest({
        kind,
        text,
        appId: kind === 'correction' && appId ? Number(appId) : undefined
      });
      setSent(res.message || 'Your request was sent to the office.');
      setShowForm(false);
      setKind('');
      setAppId('');
      setText('');
      load();
    } catch (err) {
      setError(err.message || 'We could not send your request. Please try again.');
    } finally {
      setBusy(null);
    }
  };
  const action = 'w-full flex items-center gap-3 px-4 sm:px-5 py-3.5 text-left text-sm text-slate-200 transition-colors hover:bg-slate-800/40 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400';
  return <section aria-label={tr("Your data and privacy")} className="flex flex-col gap-3">

      <div className="rounded-xl glass-panel overflow-hidden divide-y divide-slate-800">
        <button type="button" className={action} onClick={download} disabled={busy === 'download'}>
          <Download className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
          <span className="flex-1">
            <span className="block">{busy === 'download' ? tr("Getting your data…") : tr("Download our data")}</span>
            <span className="block text-xs text-slate-400">{tr("Everything the portal holds about your family, and who it is shared with")}</span>
          </span>
        </button>
        <button type="button" className={action} onClick={() => {
        setShowForm(v => !v);
        setSent(null);
      }} aria-expanded={showForm} aria-controls="privacy-form">
          <MessageSquare className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
          <span className="flex-1">
            <span className="block">{tr("Ask the office to correct or delete something, or make a complaint")}</span>
            <span className="block text-xs text-slate-400">{tr("The office replies here")}</span>
          </span>
          <ChevronRight className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${showForm ? 'rotate-90' : ''}`} aria-hidden="true" />
        </button>

        {showForm && <form id="privacy-form" onSubmit={send} noValidate className="px-4 sm:px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 surface-subtle">
            <div>
              <label htmlFor="privacy-kind" className={labelCls}>{tr("What is it about?")}</label>
              <SelectBox id="privacy-kind" value={kind} onChange={e => {
            setKind(e.target.value);
            setError(null);
          }} className={fieldCls}>
                <option value="">{tr("Choose one")}</option>
                {REQUEST_KINDS.map(([k, label]) => <option key={k} value={k}>{tr(label)}</option>)}
              </SelectBox>
              {kind && <p className="mt-1.5 text-xs text-slate-400">{REQUEST_KINDS.find(([k]) => k === kind)[2]}</p>}
            </div>
            {kind === 'correction' && apps.length > 0 && <div>
                <label htmlFor="privacy-app" className={labelCls}>{tr("Which application?")}{" "}<span className="font-normal text-slate-500">{tr("(optional)")}</span></label>
                <SelectBox id="privacy-app" value={appId} onChange={e => setAppId(e.target.value)} className={fieldCls}>
                  <option value="">{tr("Not about one application")}</option>
                  {apps.map(a => <option key={a.AppID} value={a.AppID}>{a.AppUID}, {a.ApplicantName}</option>)}
                </SelectBox>
              </div>}
            <div className="sm:col-span-2">
              <label htmlFor="privacy-text" className={labelCls}>{tr("What would you like the office to do?")}</label>
              <textarea id="privacy-text" rows={3} maxLength={2000} value={text} onChange={e => {
            setText(e.target.value);
            setError(null);
          }} className={`${fieldCls} !h-auto py-2`} />
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-2">
              <Button type="submit" variant="primary" isLoading={busy === 'send'}>{tr("Send request")}</Button>
              <Button variant="ghost" onClick={() => {
            setShowForm(false);
            setError(null);
          }} disabled={busy === 'send'}>{tr("Cancel")}</Button>
            </div>
          </form>}

      </div>

      {error && <p role="alert" className="text-sm text-danger-400">{tr(error)}</p>}
      {sent && <p role="status" className="text-sm text-success-300">{sent}</p>}

      {requests && requests.length > 0 && <div className="rounded-xl glass-panel">
          <h4 className="px-4 sm:px-5 pt-4 pb-2 text-sm font-medium text-white">{tr("Your requests")}</h4>
          <ul className="divide-y divide-slate-800">
            {requests.map(r => {
          const [label, variant] = STATUS_SHOWN[r.Status] || [r.Status, 'default'];
          return <li key={r.RequestID} className="px-4 sm:px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm text-slate-100">{KIND_LABEL[r.Kind] || r.Kind}</span>
                    <Badge variant={variant} size="sm">{i18nT(label)}</Badge>
                    <span className="text-xs text-slate-500">{formatDate(r.At)}{i18nT(", by")}{" "}{r.ByName}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-300 break-words">{r.Text}</p>
                  {r.Reply && <p className="mt-1.5 flex items-start gap-1.5 text-sm text-slate-300 break-words">
                      <CornerUpLeft className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
                      <span><span className="text-slate-400">{r.DecidedByName ? `${r.DecidedByName}: ` : tr("Reply:")}</span>{r.Reply}</span>
                    </p>}
                </li>;
        })}
          </ul>
        </div>}
    </section>;
}
export function FamilyHubPage({
  registration,
  onRegistrationChange,
  onOpenVerifier,
  onOpenMemberForm,
  onOpenPerson,
  notice,
  onNoticeShown
}) {
  const tr = useTr();
  const {
    user
  } = useAuth();
  const [members, setMembers] = useState([]);
  const [changes, setChanges] = useState([]);
  const [drafts, setDrafts] = useState([]); // half-filled member forms kept for the family
  const [discarding, setDiscarding] = useState(null); // the half-filled form we are asking about, by PersonID
  const [discardError, setDiscardError] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  // A family has added this person: only "Join my family" shows, unless they say it is not their family
  const [joinOffered, setJoinOffered] = useState(false);
  const [startOwn, setStartOwn] = useState(false);
  const [allListed, setAllListed] = useState(false);
  const [agreeNotice, setAgreeNotice] = useState(false); // the privacy notice (spec P22)
  // A Registration helper entering this family for it also says the family agreed (spec §4.7)
  const acting = Boolean(user?.ActingFor);
  const [familyAgreed, setFamilyAgreed] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [registerError, setRegisterError] = useState(null);
  const [sizeOpen, setSizeOpen] = useState(false); // the box to correct how many people are in the family

  // The family comes from the signed-in account. There is no stand-in family to fall back on.
  const familyId = user?.FamilyID;
  const loadMembers = useCallback(async () => {
    if (!familyId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setMembers(await fetchFamilyMembers(familyId));
      fetchHouseholdChanges().then(setChanges).catch(() => setChanges([]));
      fetchMemberDrafts().then(setDrafts).catch(() => setDrafts([])); // only a reminder, so a failure is quietly ignored
    } catch (err) {
      setError(err.message || 'We could not load your family.');
    } finally {
      setIsLoading(false);
    }
  }, [familyId]);
  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  // The family's status and stated size may have changed on another screen (for example the first person's form)
  useEffect(() => {
    onRegistrationChange?.();
  }, [onRegistrationChange]);

  // A message from another page (for example "Riya was added to your family."), shown once
  useEffect(() => {
    if (!notice) return undefined;
    setMessage(notice);
    onNoticeShown?.();
    const timer = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [notice, onNoticeShown]);
  const finishRegistration = async () => {
    setRegistering(true);
    setRegisterError(null);
    try {
      const res = await registerHousehold({
        agreeNotice,
        familyAgreed: acting && familyAgreed
      });
      if (res?.success) {
        setMessage(res.message);
        setAllListed(false);
        setAgreeNotice(false);
        setFamilyAgreed(false);
        onRegistrationChange?.();
      } else {
        setRegisterError(res?.message || 'We could not register your family. Please try again.');
      }
    } catch (err) {
      setRegisterError(err.message || 'We could not register your family. Please try again.');
      // The number and the people listed differ: open the box to correct it straight away
      if (err.data?.code === 'FAMILY_SIZE') setSizeOpen(true);
    } finally {
      setRegistering(false);
    }
  };
  const status = registration?.status || 'None';
  const registered = status === 'Accepted' || status === 'Pending';
  const head = getFamilyHead(members);
  const ordered = sortMembers(members);
  const studentCount = members.filter(isStudentMember).length;
  const needDetails = members.filter(m => missingDetails(m).length > 0).length;
  const said = registration?.memberCount || 0;
  const countOff = said > 0 ? said !== members.length : !registered;
  const decider = registration?.decidedBy;
  const openDecider = () => onOpenVerifier?.(decider.MemberID);
  const linkCls = 'font-medium text-brand-300 hover:text-brand-200 hover:underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

  // Where the family stands, in one line under the title
  const standing = {
    Accepted: {
      Icon: ShieldCheck,
      tone: 'text-success-300',
      text: <>{tr("Verified")}{decider && <>{" "}{tr("by")}{" "}<button type="button" onClick={openDecider} className={linkCls}>{decider.Name}</button></>}{registration?.decidedAt && <>{" "}{tr("on")}{" "}{formatDate(registration.decidedAt)}</>}{registration?.joinedAt && <>{" "}{tr("· Joined")}{" "}{formatDate(registration.joinedAt)}</>}</>
    },
    Pending: {
      Icon: Clock,
      tone: 'text-brand-300',
      text: 'Sent to the Mandal, waiting to be checked'
    },
    'Not accepted': {
      Icon: AlertTriangle,
      tone: 'text-warning-300',
      text: 'Sent back by the Mandal, please fix and send again'
    },
    None: {
      Icon: Clock,
      tone: 'text-slate-300',
      text: 'Not registered yet'
    }
  }[status] || null;

  // The number is corrected in a small box, here (owner, 26 Dec 2026)
  const countCheck = <MemberCountCheck said={said} listed={members.length} acting={acting} onAdd={() => onOpenMemberForm?.(null)} onChangeNumber={() => setSizeOpen(true)} />;
  const sizeSaved = res => {
    setSizeOpen(false);
    setRegisterError(null);
    setMessage(res.pending ? res.message : i18nT('Saved: {{count}} in the family.', { count: res.memberCount }));
    onRegistrationChange?.();
  };
  return <div className="w-full animate-fade-in">
      <FamilySizeDialog open={sizeOpen} listed={members.length} said={said} acting={acting} onClose={() => setSizeOpen(false)} onSaved={sizeSaved} />
      <PageHeader context={familyId && (registration?.familyRef ? <>{tr("Family reference")}{" "}<span className="font-mono text-slate-400">{registration.familyRef}</span>
            {/* The year sits beside the reference, never inside it: the reference people quote stays the same */}
            {registration.detailsCheck?.lastCheckedAt && <>{" "}{tr("· Details confirmed for")}{" "}{new Date(registration.detailsCheck.lastCheckedAt).getFullYear()}</>}
          </> : <>{tr("Family ID")}{" "}<span className="font-mono text-slate-400">{familyId}</span></>)} title={tr("Family Hub")} meta={familyId && !isLoading && standing && <span className="flex items-start gap-x-1.5">
            <standing.Icon className={`w-4 h-4 mt-0.5 shrink-0 ${standing.tone}`} strokeWidth={1.75} aria-hidden="true" />
            <span className="text-slate-300">{tr(standing.text)}
              {status === 'Accepted' && decider && (decider.Designation || decider.RoleTitle) && <span className="text-slate-500">{', '}{decider.Designation || decider.RoleTitle}</span>}</span>
          </span>} actions={members.length === 0 && joinOffered && !startOwn ? null : <Button variant="primary" icon={UserPlus} onClick={() => onOpenMemberForm?.(null)} disabled={!familyId}>{tr("Add family member")}{" "}</Button>} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 flex flex-col gap-4">
        {message && <Alert type="success" onDismiss={() => setMessage(null)}>{tr(message)}</Alert>}
        {error && <Alert type="error" onDismiss={() => setError(null)}>
            {tr(error)}{' '}
            <button type="button" onClick={loadMembers} className="underline cursor-pointer font-medium">{tr("Try again")}</button>
          </Alert>}
        {/* Changes waiting for the office, or why the last ones were sent back (spec R73) */}
        {familyId && !isLoading && status === 'Accepted' && <ChangesWaiting recheck={registration?.recheck} />}
        {/* The yearly check-up (spec R14): a reminder only; it never blocks the Family Hub */}
        {familyId && !isLoading && status === 'Accepted' && registration?.detailsCheck?.due && <DetailsCheck lastCheckedAt={registration.detailsCheck.lastCheckedAt} onConfirmed={res => {
        setMessage(res.message || 'Thank you. Your family’s details are confirmed.');
        onRegistrationChange?.();
      }} />}

        {/* A family that added this person: they join it with their own mobile number (spec §4.1) */}
        {familyId && !isLoading && members.length === 0 && !acting && <JoinFamily key={familyId} onOffer={setJoinOffered} onJoined={() => {
        setJoinOffered(false);
        setMessage('You have joined your family.');
        onRegistrationChange?.();
      }} />}
        {familyId && !isLoading && members.length === 0 && joinOffered && !startOwn && <p className="text-sm text-slate-400">{tr("Not your family?")}{' '}
            <button type="button" onClick={() => setStartOwn(true)} className="text-brand-300 underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("Start your own family instead")}</button>
          </p>}
        {/* Every email entered is verified with a one-time code before the family is sent to the office (spec §4.1) */}
        {/* Only while email codes are on: they are on hold (owner, 26 Dec 2026, spec §0.1) */}
        {familyId && !isLoading && members.length > 0 && registration?.emailCodes && <EmailChecks members={members} optional={acting} onVerified={(names, res) => {
        setMessage(res?.move ? res.message : `Email verified for ${names}.`);
        loadMembers();
      }} />}

        {/* A form that was started and not finished (kept automatically as it is typed) */}
        {familyId && !isLoading && drafts.map(d => {
        const person = d.PersonID ? members.find(m => m.FamilyMemberID === d.PersonID) : null;
        if (d.PersonID && !person) return null;
        const who = person ? person.Name : d.Name || 'a new family member';
        const linkBtn = 'font-medium underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';
        const discard = async () => {
          setDiscardError(null);
          try {
            await deleteMemberDraft(d.PersonID);
            setDrafts(list => list.filter(x => x.PersonID !== d.PersonID));
            setDiscarding(null);
          } catch (err) {
            setDiscardError(err.message || 'Something went wrong. Please try again.');
          }
        };
        return <Alert key={d.PersonID} type="info" title={i18nT("You have a half-filled form")}>{i18nT("We kept what you typed for")}{" "}{who}{d.UpdatedAt ? ` on ${formatDate(d.UpdatedAt)}` : ''}.
              {discarding === d.PersonID ? <span className="mt-2 block">{i18nT("Delete what you typed? This cannot be undone.")}
                  <span className="mt-1 flex flex-wrap gap-4">
                    <button type="button" autoFocus onClick={() => setDiscarding(null)} className={linkBtn}>{i18nT("Keep it")}</button>
                    <button type="button" onClick={discard} className={linkBtn}>{i18nT("Yes, delete it")}</button>
                  </span>
                  {discardError && <span className="mt-1 block text-danger-400">{i18nT(discardError)}</span>}
                </span> : <span className="mt-1 flex flex-wrap gap-4">
                  <button type="button" onClick={() => onOpenMemberForm?.(person)} className={linkBtn}>{i18nT("Carry on")}</button>
                  <button type="button" onClick={() => {
                setDiscardError(null);
                setDiscarding(d.PersonID);
              }} className={linkBtn}>{i18nT("Discard")}</button>
                </span>}
            </Alert>;
      })}

        {!familyId ? <Alert type="warning">{tr("Your account is not linked to a family yet. Please sign out and sign in again, and if this stays, tell the Mandal office.")}{" "}</Alert> : isLoading ? <div className="py-20 flex flex-col items-center justify-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">{tr("Loading your family…")}</p>
          </div> : members.length === 0 && joinOffered && !startOwn ? null : <div className={registered ? 'flex flex-col gap-4' : 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_21rem] gap-4 items-start'}>
            {/* While waiting, one slim line above the list */}
            {status === 'Pending' && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl glass-panel px-4 py-3">
                <p className="flex-1 min-w-[14rem] text-sm text-slate-400">
                  {acting ? <><span className="font-medium text-white">{tr("The office is checking this family")}</span>{" "}{tr("and may phone them. You can still add or correct people while they wait.")}</> : <><span className="font-medium text-white">{tr("The office is checking your family")}</span>{" "}{tr("and may phone you. You can still add or correct people while you wait.")}{" "}</>}</p>
                <Button size="sm" variant="secondary" onClick={onRegistrationChange}>{tr("Check again")}</Button>
              </div>}

            {/* The people in the family */}
            <section aria-labelledby="people-title" className={registered ? '' : 'order-2 lg:order-none'}>
              <div className="rounded-xl glass-panel overflow-hidden">
              <div className="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 id="people-title" className="card-title">{tr("People")}{' '}
                  <span className="ml-1 font-sans text-sm font-normal text-slate-500 tabular-nums">
                    {said > 0 ? i18nT('{{shown}} of {{total}}', { shown: members.length, total: said }) : members.length}
                  </span>
                </h3>
                {members.length > 0 && <p className="text-sm text-slate-400">
                    {studentCount} {studentCount === 1 ? tr("student") : tr("students")}
                    {needDetails > 0 && <span className="text-warning-300">, {needDetails} {needDetails === 1 ? tr("needs") : tr("need")}{" "}{tr("a few details")}</span>}
                  </p>}
              </div>

              {/* After registering, a wrong count is a quiet reminder that blocks nothing */}
              {registered && members.length > 0 && countOff && <div className="border-t border-warning-900 bg-warning-950 px-4 sm:px-5 py-3">{countCheck}</div>}

              {members.length === 0 && !error ? <div className="border-t border-slate-800 px-6 py-12 text-center">
                  <Users className="mx-auto w-6 h-6 text-slate-500" aria-hidden="true" />
                  <h4 className="mt-3 card-title">{tr("No family members yet")}</h4>
                  <p className="mt-1 text-sm text-slate-400">{acting ? tr("Start with the person who leads the family (relation “Self”), then everyone else who lives with them.") : tr("Start with yourself, then add your spouse, children and anyone else in your family.")}</p>
                  <Button variant="primary" icon={UserPlus} onClick={() => onOpenMemberForm?.(null)} className="mt-5">{acting ? tr("Add the first person") : tr("Add yourself first")}</Button>
                </div> : <ul className="border-t border-slate-800 divide-y divide-slate-800" aria-label={tr("Family members")}>
                  {ordered.map(m => <PersonRow key={m.FamilyMemberID || m._id} member={m} people={ordered} me={user} isHead={head?.FamilyMemberID === m.FamilyMemberID} onOpen={person => onOpenPerson?.(person)} />)}
                </ul>}
              </div>
              <RecentChanges changes={changes} />
            </section>

            {/* What to do next, while registering */}
            {!registered && <aside className="order-1 lg:order-none" aria-label={tr("Registration")}>
              {!registered && <section className="rounded-xl glass-panel p-5" aria-labelledby="register-title">
                  <h3 id="register-title" className="card-title">
                    {status === 'Not accepted' ? tr("Fix and send again") : tr("Register your family")}
                  </h3>
                  <p className="mt-1 text-sm text-slate-400">{tr("The Mandal checks your family once. After that you can use the rest of the portal.")}</p>

                  {status === 'Not accepted' && <blockquote className="mt-4 border-l-2 border-warning-500 pl-3 text-sm text-slate-200">
                      “{registration.reason}”
                      <footer className="mt-1 text-xs text-slate-400">
                        {decider ? <button type="button" onClick={openDecider} className={linkCls}>{decider.Name}</button> : tr("The office")}
                      </footer>
                    </blockquote>}

                  <ol className="mt-5 flex flex-col gap-5">
                    <Step n={1} title={tr("Add everyone in your family")} done={members.length > 0 && said > 0 && !countOff}>
                      {members.length === 0 ? <p className="text-sm text-slate-400">{acting ? tr("Start with the person who leads the family (relation “Self”), then everyone else.") : tr("Start with yourself (relation “Self”), then everyone else.")}</p> : countOff ? countCheck : <p className="text-sm text-slate-400 tabular-nums">{members.length}{" "}{tr("of")}{" "}{said}{" "}{tr("added")}</p>}
                    </Step>
                    <Step n={2} title={tr("Fill in everyone’s details")} done={members.length > 0 && needDetails === 0}>
                      {needDetails > 0 && <p className="text-sm text-warning-300">{needDetails} {needDetails === 1 ? tr("person needs") : tr("people need")}{" "}{tr("a few details. Open them from the list.")}</p>}
                    </Step>
                    <Step n={3} title={tr("Send it to the Mandal")}>
                      <label className="flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                        <input id="registerAllListed" type="checkbox" checked={allListed} disabled={members.length === 0} onChange={e => setAllListed(e.target.checked)} className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer disabled:cursor-not-allowed" />
                        <span>{acting ? tr("Everyone who lives in their home is listed.") : tr("Everyone who lives in my home is listed.")}</span>
                      </label>
                      {acting && <label className="mt-3 flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                          <input id="registerFamilyAgreed" type="checkbox" checked={familyAgreed} disabled={members.length === 0} onChange={e => setFamilyAgreed(e.target.checked)} className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer disabled:cursor-not-allowed" />
                          <span>{tr("The family agreed to this and gave me these details themselves. It is recorded with my name and today’s date.")}</span>
                        </label>}
                      <label className="mt-3 flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                        <input id="registerAgreeNotice" type="checkbox" checked={agreeNotice} disabled={members.length === 0} onChange={e => setAgreeNotice(e.target.checked)} className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer disabled:cursor-not-allowed" />
                        {acting ? <span>{tr("I explained the")}{' '}
                          <a href={NOTICE_PATH} target="_blank" rel="noopener" className={linkCls}>{tr("privacy notice")}</a>{' '}{tr("to the family, and they agree to the Mandal using their details as it describes.")}</span> : <span>{tr("I have read the")}{' '}
                          <a href={NOTICE_PATH} target="_blank" rel="noopener" className={linkCls}>{tr("privacy notice")}</a>{' '}{tr("and agree to the Mandal using my family’s details as it describes.")}{" "}</span>}
                      </label>
                      {registerError && <p role="alert" className="mt-2 text-sm text-danger-400">{registerError}</p>}
                      <Button variant="primary" className="mt-3 w-full" onClick={finishRegistration} isLoading={registering} disabled={!allListed || !agreeNotice || (acting && !familyAgreed) || members.length === 0}>
                        {status === 'Not accepted' ? tr("Send again") : tr("Send to the Mandal")}
                      </Button>
                    </Step>
                  </ol>
                </section>}

            </aside>}
          </div>}

        {familyId && <p className="text-sm text-slate-400">{tr("Questions about your data?")}{' '}
            <Link to={TAB_PATHS.privacy} className={linkCls}>{tr("Your data and privacy")}</Link>
          </p>}
      </div>
    </div>;
}