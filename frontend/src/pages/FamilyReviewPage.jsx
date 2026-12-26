import { useTranslation } from "react-i18next";
import { i18nT, useTr } from "../i18n";
// src/pages/FamilyReviewPage.jsx — One family, for the Verifier to accept or send back (spec §4.5, owner 29 Nov 2026).
// Laid out like an application review: everything about the family on the left (things to check, every person in
// full, the household, its applications and history), and on the right the decision and the numbers to call, kept in
// view. An Administrator sees the same page without the decision. Opening it is recorded in the activity log.

import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronRight, MapPin, Pencil, Phone, XCircle } from 'lucide-react';
import { fetchFamily, decideHousehold } from '../services/staffService';
import { SamePersonChecks } from '../components/review/SamePersonChecks';
import { CorrectPerson } from '../components/review/CorrectPerson';
import { CorrectHousehold } from '../components/review/CorrectHousehold';
import { PageHeader } from '../components/layout/PageHeader';
import { Alert } from '../components/common/Alert';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { ageLabel, getInitials, isAdultPerson, occupationText, relationOf } from '../utils/family';
import { addressLine } from '../utils/address';
import { formatAmount, formatDate, statusLabel } from '../utils/applications';
import { fieldCls, labelCls } from '../utils/formFields';
import { reviewPath } from '../utils/routes';
const STATUS = {
  Pending: {
    label: 'Waiting to be accepted',
    dot: 'bg-warning-500'
  },
  Accepted: {
    label: 'Accepted',
    dot: 'bg-success-500'
  },
  'Not accepted': {
    label: 'Sent back',
    dot: 'bg-danger-500'
  }
};
// Ready-made reasons to start from; the words can always be changed before sending
const REASONS = ['Someone who lives in your home is not listed. Please add them.', 'We could not reach you on the number given. Please check it.', 'Your home address is incomplete. Please add the missing parts.'];
const HISTORY_WORDS = {
  'family sent to the office': 'Sent the family to the Mandal',
  'family accepted': 'Accepted the family',
  'family sent back': 'Sent the family back',
  'family opened': 'Opened this family',
  'family member corrected by Verifier': 'Corrected a person’s details',
  'household corrected by Verifier': 'Corrected the family’s details',
  'joined the family': 'Signed in and joined the family'
};
// 9876543210 → 98765 43210, the way people read a number out on the phone
const spaced = n => /^\d{10}$/.test(n || '') ? `${n.slice(0, 5)} ${n.slice(5)}` : n;
const money = n => formatAmount(n) || '₹0';
function Status({
  value
}) {
  const tr = useTr();
  const s = STATUS[value] || STATUS.Pending;
  return <span className="inline-flex items-center gap-1.5"><span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden="true" />{tr(s.label)}</span>;
}

// Label and value pairs; empty values are left out, so a person shows only what the family gave
function Facts({
  items,
  cols = 'sm:grid-cols-3'
}) {
  useTranslation();
  const shown = items.filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false);
  if (shown.length === 0) return null;
  return <dl className={`grid grid-cols-2 ${cols} gap-x-6 gap-y-3 text-sm`}>
      {shown.map(([label, value]) => <div key={label} className="min-w-0">
          <dt className="text-xs text-slate-500">{i18nT(label)}</dt>
          <dd className="mt-0.5 text-slate-100 break-words">{value}</dd>
        </div>)}
    </dl>;
}
function Card({
  id,
  title,
  aside,
  children
}) {
  const tr = useTr();
  return <section className="rounded-xl glass-panel" aria-labelledby={id}>
      <div className="px-5 sm:px-6 pt-5 pb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="card-title">{tr(title)}</h2>
        {aside}
      </div>
      {children}
    </section>;
}

// One person in full: who, then a short heading per kind of detail. While the family waits, the Verifier can correct
// their details here (`correction`: the form's lists, or null; spec §4.5).
function Person({
  p,
  people,
  familyId,
  correction,
  onCorrected
}) {
  const tr = useTr();
  const [correcting, setCorrecting] = useState(false);
  const opener = useRef(null);
  const stopCorrecting = () => {
    setCorrecting(false);
    setTimeout(() => opener.current?.querySelector('button')?.focus(), 0);
  };
  const age = ageLabel(p.DOB);
  const adult = isAdultPerson(p.DOB, p.Relation);
  const groups = [['Personal', [['Name as on Aadhaar', p.AadhaarName || (p.NoAadhaar ? 'No Aadhaar card yet' : '')], ['Date of birth', p.DOB && formatDate(p.DOB)], ['Marital status', p.MaritalStatus],
  // The person's own answers, for the Verifier to check (spec R15)
  ['Bharapar Pragati Mandal member', p.BpmMember === true ? p.BpmDepartment ? `Yes, ${p.BpmDepartment}` : 'Yes' : p.BpmMember === false ? 'No' : ''], ['BPM Lifetime member', p.BpmLifetimeMember === true ? 'Yes' : p.BpmLifetimeMember === false ? 'No' : ''], ['Committee position', p.BpmMember !== true ? '' : p.BpmCommittee === true ? [p.BpmPosition, p.BpmTerm && p.BpmTerm.replace('-', ' to ')].filter(Boolean).join(', ') : p.BpmCommittee === false ? 'No' : ''], ['Blood group', p.BloodGroup]]], ['Studies', [['Current level of education', p.EducationLevel], ['Faculty / field of study', p.Stream], ['Studying', [p.Education || p.CurrentClass, p.SchoolCollege].filter(Boolean).join(', ')], ['Board', p.Board], ['Result', p.LastResultPct !== null && p.LastResultPct !== undefined && p.LastResultPct !== '' ? `${p.LastResultPct}%` : p.ResultStatus], ['Lives in a hostel', p.InHostel && 'Yes']]], ['Work and money', [['Occupation', occupationText(p)], ['Status', p.LifeStatus]]], ['Health cover', [['Medical insurance', p.MedInsurance ? 'Yes' : '']]], ['Addresses', [['Lives at', p.OwnAddress && addressLine(p.OwnAddress)], ['Temporary address', p.TempAddress && addressLine(p.TempAddress)]]], ['About them', [['Hobby', p.Hobby], ['Ambition', p.Ambition], ['Parent’s consent', p.GuardianConsent && `${p.GuardianConsent.ByName || 'Given'}${p.GuardianConsent.Via ? ', given through a Registration helper' : ''}${p.GuardianConsent.At ? `, ${formatDate(p.GuardianConsent.At)}` : ''}`]]]].filter(([, items]) => items.some(([, v]) => v !== '' && v !== null && v !== undefined && v !== false));
  return <li className="px-5 sm:px-6 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <span className="hidden sm:inline-flex avatar w-9 h-9 text-xs" aria-hidden="true">{getInitials(p.Name)}</span>
        <div className="min-w-0 flex-1 basis-48">
          <h3 className="text-[15px] leading-5 font-semibold text-white">{p.Name}</h3>
          <p className="text-xs text-slate-400">{[relationOf(p, people), age || tr('age not given'), p.Gender ? tr(p.Gender) : ''].filter(Boolean).join(' · ')}</p>
          {p.MobileInOtherHousehold && <p className="mt-0.5 flex items-center gap-1 text-xs text-warning-300"><AlertTriangle className="w-3 h-3" strokeWidth={2} aria-hidden="true" />{tr("Number also used by another family")}</p>}
          {p.RegisteredElsewhere && <p className="mt-0.5 flex items-center gap-1 text-xs text-warning-300"><AlertTriangle className="w-3 h-3" strokeWidth={2} aria-hidden="true" />{tr("Registered in another family: nothing can be approved or paid here")}</p>}
        </div>
        <div className="flex flex-col items-start sm:items-end gap-0.5 min-w-0 -ml-2 sm:ml-0">
        {p.Mobile && !p.MobileShared ? <a href={`tel:+91${p.Mobile}`} aria-label={`Call ${p.Name} on ${spaced(p.Mobile)}`} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-slate-200 tabular-nums whitespace-nowrap hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
            <Phone className="w-3.5 h-3.5 text-brand-400" strokeWidth={1.75} aria-hidden="true" />{spaced(p.Mobile)}
          </a> : <span className={`text-xs ${!p.Mobile && adult ? 'text-warning-300' : 'text-slate-500'}`}>{p.Mobile ? tr("Uses a family number") : tr("No number")}</span>}
        {p.Email && <a href={`mailto:${p.Email}`} className="px-2 text-xs text-slate-400 hover:text-slate-200 break-all rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{p.Email}</a>}
        </div>
          {correction && !correcting && <span ref={opener} className="-ml-2 sm:ml-0 sm:-mt-0.5">
              <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setCorrecting(true)}>{tr("Correct details")}</Button>
            </span>}
      </div>
      {correction && correcting && <div className="mt-3">
          <CorrectPerson person={p} familyId={familyId} lists={correction} onCancel={stopCorrecting} onDone={msg => {
        setCorrecting(false);
        onCorrected?.(msg);
      }} />
        </div>}
      {!correcting && groups.length > 0 && <div className="mt-3 sm:pl-[52px] flex flex-col gap-3">
          {groups.map(([title, items]) => <div key={title} className="grid grid-cols-1 md:grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-1">
              <p className="text-xs font-medium text-slate-400 md:pt-0.5">{i18nT(title)}</p>
              <Facts items={items} />
            </div>)}
        </div>}
    </li>;
}
export function FamilyReviewPage() {
  const tr = useTr();
  const {
    familyId
  } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from;
  const back = typeof from === 'string' && /^\/families(\?|$)/.test(from) ? from : '/families';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [mode, setMode] = useState(null); // 'accept' while asking "Are you sure?", 'send back' while the reason is written
  const choices = useRef(null); // the two decision buttons, so Cancel can put the keyboard back where it was
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [cleared, setCleared] = useState(null);
  const [correctingHome, setCorrectingHome] = useState(false); // the household's details, on the call (spec §4.5)
  const homeOpener = useRef(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reasonRef = useRef(null);
  useEffect(() => {
    let ignore = false;
    setData(null);
    setMode(null);
    setReason('');
    setActionError(null);
    fetchFamily(familyId).then(res => {
      if (!ignore) {
        setData(res);
        setError(null);
      }
    }).catch(err => {
      if (!ignore) setError(err.message || 'We could not load this family.');
    });
    return () => {
      ignore = true;
    };
  }, [familyId, reloadKey]);
  useEffect(() => {
    if (mode) reasonRef.current?.focus();
  }, [mode]);

  // After a decision, back to the list, which says what was done
  const decide = async decision => {
    if (decision === 'not accept' && !reason.trim()) {
      setActionError('Please write what the family needs to fix. They will read it.');
      reasonRef.current?.focus();
      return;
    }
    setBusy(decision);
    setActionError(null);
    // Back to the Families list, which says what was done; the Verifier opens the next family themselves (owner, 20 Dec 2026)
    const done = message => navigate(back, {
      state: {
        notice: message
      }
    });
    try {
      const res = await decideHousehold(familyId, decision, reason);
      done(res.message);
    } catch (err) {
      // Decided already (by a colleague, or an earlier click that was slow but saved): say so, not an error
      if (err.status === 409 && err.data?.status) {
        done(err.data.status === 'Accepted' ? 'This family was already accepted.' : 'This family was already decided.');
      } else {
        setActionError(err.message || 'We could not save this. Please try again.');
      }
    } finally {
      setBusy(null);
    }
  };
  const backLink = <Link to={back} className="inline-flex items-center gap-1 rounded hover:text-slate-200 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
      <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />{" "}{tr("Families")}{" "}</Link>;
  if (!data) {
    return <div className="w-full animate-fade-in">
        <PageHeader compact context={backLink} title={tr("Family")} />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10">
          {error ? <Alert type="error">{tr(error)}</Alert> : <div className="py-16 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
        </div>
      </div>;
  }
  const {
    family,
    people,
    concerns,
    accounts,
    applications,
    history,
    canDecide
  } = data;
  const name = family.HeadName || family.RegisteredByName || 'New family'; // named after the head (owner, 26 Dec 2026)
  const countOff = family.MemberCount > 0 && family.MemberCount !== people.length;
  const toCall = people.filter(p => p.Mobile && !p.MobileShared);
  const pending = family.Status === 'Pending';
  return <div className="w-full animate-fade-in">
      <PageHeader compact context={backLink} title={`${name}’s family`} meta={<span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-mono text-xs text-slate-300">{family.FamilyRef || family.FamilyID}</span>
            <Status value={family.Status} />
            {family.JoinedAt && <span>{tr("Joined")}{" "}{formatDate(family.JoinedAt)}</span>}
            {family.LastConfirmedAt && <span>{tr("Last confirmed")}{" "}{formatDate(family.LastConfirmedAt)}</span>}
            <span>{tr("Sent")}{" "}{formatDate(family.RegisteredAt)}{pending && `, waiting ${family.WaitingDays === 0 ? 'since today' : `${family.WaitingDays} ${family.WaitingDays === 1 ? 'day' : 'days'}`}`}</span>
          </span>} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 flex flex-col gap-4">
        {location.state?.notice && <Alert type="success">{tr(location.state.notice)}</Alert>}
        {cleared && <Alert type="success" onDismiss={() => setCleared(null)}>{cleared}</Alert>}
        <SamePersonChecks items={data.sameElsewhere || []} checked={data.checked || []} canDecide={data.canClearSame} familyId={data.family.FamilyID} onDone={msg => {
        setCleared(msg);
        setReloadKey(k => k + 1);
      }} />

        {concerns.length > 0 && <section className="rounded-xl border border-warning-800/60 bg-warning-950 px-5 py-4" aria-labelledby="concerns-title">
            <h2 id="concerns-title" className="flex items-center gap-2 text-sm font-semibold text-warning-200">
              <AlertTriangle className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              {concerns.length === 1 ? tr("1 thing to check") : `${concerns.length} things to check`}
            </h2>
            <ul className="mt-2 flex flex-col gap-1 pl-6 text-sm text-warning-300 list-disc">
              {concerns.map(c => <li key={c}>{c}</li>)}
            </ul>
          </section>}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_21rem] gap-4 items-start">
          {/* Everything about the family */}
          <div className="flex flex-col gap-4 min-w-0 order-2 lg:order-none">
            <Card id="people-title" title={tr("Who lives in the home")} aside={<span className={`inline-flex items-center gap-1 text-sm tabular-nums ${countOff ? 'text-warning-300' : 'text-slate-400'}`}>
                {countOff && <AlertTriangle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />}
                {people.length}{" "}{tr("listed")}{family.MemberCount > 0 ? `, ${family.MemberCount} said to live there` : ''}
              </span>}>
              {people.length === 0 ? <p className="px-5 sm:px-6 pb-5 text-sm text-slate-400">{tr("Nobody is listed yet.")}</p> : <ul className="border-t border-slate-800 divide-y divide-slate-800">{people.map(p => <Person key={p.FamilyMemberID} p={p} people={people} familyId={family.FamilyID} correction={data.correction} onCorrected={msg => {
                setCleared(msg);
                setReloadKey(k => k + 1);
                window.scrollTo({
                  top: 0,
                  behavior: 'smooth'
                });
              }} />)}</ul>}
            </Card>

            <Card id="household-title" title={tr("Household")} aside={data.correction && !correctingHome && <span ref={homeOpener}><Button size="sm" variant="ghost" icon={Pencil} onClick={() => setCorrectingHome(true)}>{tr("Correct details")}</Button></span>}>
              <div className="px-5 sm:px-6 pb-5 border-t border-slate-800 pt-4 flex flex-col gap-4">
                {data.correction && correctingHome && <CorrectHousehold family={family} lists={data.correction} onCancel={() => {
                setCorrectingHome(false);
                setTimeout(() => homeOpener.current?.querySelector('button')?.focus(), 0);
              }} onDone={msg => {
                setCorrectingHome(false);
                setCleared(msg);
                setReloadKey(k => k + 1);
                window.scrollTo({
                  top: 0,
                  behavior: 'smooth'
                });
              }} />}
                {!correctingHome && <>
                <div>
                  <p className="text-xs text-slate-500 flex items-center gap-2">{tr("Home address")}{" "}{!family.AddressComplete && <span className="inline-flex items-center gap-1 text-warning-300"><AlertTriangle className="w-3 h-3" strokeWidth={2} aria-hidden="true" />{tr("Incomplete")}</span>}</p>
                  <p className="mt-0.5 flex items-start gap-2 text-sm text-slate-100">
                    <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
                    {family.Address ? addressLine(family.Address) : <span className="text-warning-300">{tr("Not given")}</span>}
                  </p>
                </div>
                <Facts items={[['Business or work', family.BusinessType], ['Business address', family.BusinessAddress], ['People said to live there', family.MemberCount || ''], ['Closed', family.ClosedAt && `${family.ClosedReason || 'Closed'}, ${formatDate(family.ClosedAt)}`], ['Registered by', family.RegisteredByName], ['Entered for the family by', family.EnteredByName && `${family.EnteredByName} (Registration helper)${family.EnteredAt ? `, ${formatDate(family.EnteredAt)}` : ''}`], ['Agreed to the privacy notice', family.Consent && `${family.Consent.ByName}${family.Consent.Via ? ', given through a Registration helper' : ''}, ${formatDate(family.Consent.At)}${family.Consent.Version ? ` (version ${family.Consent.Version})` : ''}`]]} />
                </>}
              </div>
            </Card>

            <Card id="apps-title" title={tr("Applications")} aside={<span className="text-sm text-slate-500 tabular-nums">{applications.length}</span>}>
              {applications.length === 0 ? <p className="px-5 sm:px-6 pb-5 text-sm text-slate-400">{tr("This family has not sent an application.")}</p> : <ul className="border-t border-slate-800 divide-y divide-slate-800">
                  {applications.map(a => <li key={a.AppID}>
                      <Link to={reviewPath(a.AppID)} className="group px-5 sm:px-6 py-3 flex items-center gap-4 hover:bg-slate-800/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400">
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm text-white group-hover:text-brand-300">{a.ApplicantName} <span className="text-slate-500">· {a.Category === 'Education Loan' ? tr("Loan") : tr("Scholarship")} {a.AcademicYear}</span></span>
                          <span className="block text-xs text-slate-500"><span className="font-mono">{a.AppUID}</span> · {statusLabel(a.Status, a.CurrentStep)}{" "}{i18nT("· sent")}{" "}{formatDate(a.SubmittedDate)}</span>
                        </span>
                        <span className="text-sm text-slate-300 tabular-nums">{money(a.AmountRequested)}</span>
                        <ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-brand-300" aria-hidden="true" />
                      </Link>
                    </li>)}
                </ul>}
            </Card>

            <Card id="history-title" title={tr("History")}>
              {history.length === 0 ? <p className="px-5 sm:px-6 pb-5 text-sm text-slate-400">{tr("Nothing recorded yet.")}</p> : <ol className="border-t border-slate-800 px-5 sm:px-6 py-4 flex flex-col gap-3">
                  {history.map((h, i) => <li key={`${h.At}-${i}`} className="flex gap-3 text-sm">
                      <span className="w-24 shrink-0 text-xs leading-5 text-slate-500 tabular-nums">{formatDate(h.At)}</span>
                      <p className="min-w-0 text-slate-300">
                        <span className="text-white">{h.By}</span> {(HISTORY_WORDS[h.Action] || h.Action).replace(/^./, c => c.toLowerCase())}{h.About && !/^family (?!member)/.test(h.Action) && !/^household/.test(h.Action) ? `: ${h.About}` : ''}
                        {/* Which details changed, by name only (owner, 25 Dec 2026) */}
                        {h.Values ? <span className="block text-slate-400 break-words">{h.Values}</span> : h.Changed?.length > 0 && <span className="block text-slate-400">{tr("Changed")}: {h.Changed.map(x => tr(x)).join(', ')}</span>}
                        {h.Reason && <span className="block text-slate-400">“{h.Reason}”</span>}
                      </p>
                    </li>)}
                </ol>}
            </Card>
          </div>

          {/* The decision and the numbers to call, kept in view */}
          <div className="flex flex-col gap-4 min-w-0 order-1 lg:order-none lg:sticky lg:top-20">
            <section className="rounded-xl glass-panel p-5" aria-labelledby="decide-title">
              <h2 id="decide-title" className="card-title">{canDecide ? tr("Your decision") : tr("Decision")}</h2>
              {canDecide ? !mode ? <>
                    <p className="mt-1 text-sm text-slate-400">{tr("Call the family, check who they are and that everyone in the home is listed.")}</p>
                    {actionError && <p role="alert" className="mt-3 text-sm text-danger-400">{actionError}</p>}
                    <div ref={choices} className="mt-4 flex flex-col gap-2">
                      <Button variant="primary" onClick={() => {
                  setMode('accept');
                  setActionError(null);
                }}>{tr("Accept family")}</Button>
                      <Button variant="secondary" onClick={() => {
                  setMode('send back');
                  setActionError(null);
                }}>{tr("Send back…")}</Button>
                    </div>
                  </> : mode === 'accept' ? <div role="group" aria-labelledby="accept-ask" className="mt-3 flex flex-col gap-3">
                    <p id="accept-ask" className="text-sm text-slate-200">{tr("Are you sure you want to accept this family? This cannot be undone.")}</p>
                    {actionError && <p role="alert" className="text-sm text-danger-400">{actionError}</p>}
                    <div className="flex flex-col gap-2">
                      <Button variant="primary" onClick={() => decide('accept')} isLoading={busy === 'accept'} disabled={Boolean(busy)}>{tr("Yes, accept")}</Button>
                      <Button autoFocus variant="ghost" onClick={() => {
                  setMode(null);
                  setActionError(null);
                  setTimeout(() => choices.current?.querySelector('button')?.focus(), 0);
                }} disabled={Boolean(busy)}>{tr("Cancel")}</Button>
                    </div>
                  </div> : <div className="mt-3 flex flex-col gap-3">
                    <div>
                      <label htmlFor="sendback-reason" className={labelCls}>{tr("What does the family need to fix?")}</label>
                      <textarea id="sendback-reason" ref={reasonRef} rows={3} maxLength={300} value={reason} onChange={e => {
                  setReason(e.target.value);
                  setActionError(null);
                }} aria-describedby="sendback-hint" className={`${fieldCls} !h-auto py-2`} />
                      <p id="sendback-hint" className="mt-1 text-xs text-slate-500">{tr("The family reads this, fixes it and sends the family again.")}</p>
                    </div>
                    <div className="flex flex-col gap-1.5" aria-label={tr("Start from a common reason")}>
                      {REASONS.map(r => <button key={r} type="button" onClick={() => {
                  setReason(r);
                  setActionError(null);
                }} className="rounded-md border border-slate-700 px-2.5 py-1.5 text-xs text-left text-slate-300 hover:bg-slate-800 hover:text-slate-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{r}</button>)}
                    </div>
                    {actionError && <p role="alert" className="text-sm text-danger-400">{actionError}</p>}
                    <div className="flex flex-col gap-2">
                      <Button variant="danger" onClick={() => decide('not accept')} isLoading={busy === 'not accept'} disabled={Boolean(busy)}>{tr("Send back to the family")}</Button>
                      <Button variant="ghost" onClick={() => {
                  setMode(null);
                  setActionError(null);
                }} disabled={Boolean(busy)}>{tr("Cancel")}</Button>
                    </div>
                  </div> : pending ? <p className="mt-1 text-sm text-slate-400">{tr("Waiting for a Verifier. Only a Verifier can accept a family or send it back.")}</p> : <div className="mt-2 text-sm">
                  <p className={`flex items-center gap-1.5 ${family.Status === 'Accepted' ? 'text-success-300' : 'text-danger-300'}`}>
                    {family.Status === 'Accepted' ? <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> : <XCircle className="w-4 h-4" aria-hidden="true" />}
                    {family.Status === 'Accepted' ? tr("Accepted") : tr("Sent back")}
                  </p>
                  <p className="mt-1 text-slate-400">{formatDate(family.DecidedAt)}{family.DecidedByName ? `, by ${family.DecidedByName}` : ''}</p>
                  {family.Reason && <p className="mt-2 text-slate-300">“{family.Reason}”</p>}
                </div>}
            </section>

            <section className="rounded-xl glass-panel p-5" aria-labelledby="call-title">
              <h2 id="call-title" className="text-sm font-semibold text-white">{tr("Numbers to call")}</h2>
              {toCall.length === 0 ? <p className="mt-1 text-sm text-warning-300">{tr("No mobile number given.")}</p> : <ul className="mt-2 flex flex-col gap-1">
                  {toCall.map(p => <li key={p.FamilyMemberID}>
                      <a href={`tel:+91${p.Mobile}`} className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 -mx-2 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                        <span className="min-w-0 truncate text-sm text-slate-200">{p.Name} <span className="text-slate-500">· {relationOf(p, people)}</span></span>
                        <span className="inline-flex items-center gap-1.5 text-sm text-slate-100 tabular-nums whitespace-nowrap"><Phone className="w-3.5 h-3.5 text-brand-400" strokeWidth={1.75} aria-hidden="true" />{spaced(p.Mobile)}</span>
                      </a>
                    </li>)}
                </ul>}
            </section>

            {accounts.length > 0 && <section className="rounded-xl glass-panel p-5" aria-labelledby="accounts-title">
                <h2 id="accounts-title" className="text-sm font-semibold text-white">{tr("Signs in as")}</h2>
                <ul className="mt-2 flex flex-col gap-2">
                  {accounts.map(a => <li key={a.Email || a.Name} className="text-sm">
                      <span className="block text-slate-200">{a.Name}{a.Role !== 'Member' && <Badge size="sm" variant="info" className="ml-2">{i18nT("Staff")}</Badge>}</span>
                      <span className="block text-xs text-slate-500 break-all">{a.Email || tr("No email")}</span>
                    </li>)}
                </ul>
              </section>}
          </div>
        </div>
      </div>
    </div>;
}