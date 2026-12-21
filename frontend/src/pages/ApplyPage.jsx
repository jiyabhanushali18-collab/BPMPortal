// src/pages/ApplyPage.jsx — Guided application: student and course, money, result

import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { FormPage, FormSection } from '../components/layout/FormPage';
import { Button } from '../components/common/Button';
import { SelectBox } from '../components/common/FormControls';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { useDocumentViewer } from '../hooks/useDocumentViewer';
import { DocumentChecklist } from '../components/applications/DocumentChecklist';
import { submitApplication, updateApplicationAnswers, checkEligibility, fetchApplications, fetchDraft, saveDraft, deleteDraft } from '../services/applicationService';
import { fetchFamilyMembers, fetchRegistration } from '../services/familyService';
import { DetailsCheck } from '../components/family/DetailsCheck';
import { formatAmount, normalizeStatus } from '../utils/applications';
import { prepareFile } from '../utils/files';
import { getStoredToken } from '../utils/storage';
import { isStudentMember, relationOf } from '../utils/family';
import { useAuth } from '../hooks/useAuth';
import { BOARDS, OCCUPATIONS, STREAMS } from '../utils/education';
import {
  LEVELS,
  classOptions,
  guessLevel,
  asksAboutHostel,
  asksAboutSpecialCase,
  asksAboutProperty,
  asksAboutParentContrib,
  asksWhy,
  totalMonthlyIncome,
  toEligibilityInput,
  answersFromApplication,
} from '../utils/apply';
import { ArrowLeft, Check } from 'lucide-react';
import { NOTICE_PATH } from './PrivacyNoticePage';

const STEPS = ['Student and course', 'Money', 'Documents', 'Review'];
const LAST = STEPS.length;
const MAX_FILES_PER_DOCUMENT = 5;

const emptyAnswers = {
  studentId: '',
  helpType: 'scholarship',
  level: '',
  stream: '',
  currentStd: '',
  institution: '',
  course: '',
  lastResultPct: '',
  last3Year1: '',
  last3Year2: '',
  last3Year3: '',
  pendingSubjects: false,
  totalExpenses: '',
  eligibleExpenses: '',
  otherScholarship: '',
  parentContrib: '',
  awayFromHome: null,
  hostelMonths: '',
  hostelMonthlyCost: '',
  feesPaid: null,
  feePaymentDate: '',
  termAhead: false,
  fatherIncome: '',
  motherIncome: '',
  otherIncome: '',
  fatherOccupation: '',
  motherOccupation: '',
  isMetro: null,
  ownsFourWheeler: null,
  ownsHouseProperty: null,
  bigAgriculture: null,
  ownsProperty: null,
  requestedAmount: '',
  // Brought back from the original form (spec section 5.3)
  board: '',
  courseYears: '',
  achievements: '',
  tuitionFees: '',
  reason: '',
  dependents: '',
  siblingsInCollege: '',
  studentMobile: '',
  resultStatus: '', // known, awaited or first (year)
  streamDetail: '',
  bpmYears: '', // parent's years as a Mandal member (Rule 1: at least 2 years)
};

// Answers are saved on the server as the family goes (not in the browser), so leaving the page or changing device
// loses nothing, and nothing is left behind on a shared phone. Saved a moment after typing stops, and at most every
// 10 seconds, so a family typing for a long time stays well inside the portal's limits.
const SAVE_AFTER_MS = 3000;
const SAVE_EVERY_MS = 10000;

// Earlier versions kept the answers in the browser. Remove any copy left there.
function removeBrowserCopy(familyId) {
  try { localStorage.removeItem(`bpm-apply-draft-${familyId}`); } catch { /* storage unavailable */ }
}

// Choose a student and fill in what we already know about them
function withStudent(base, members, studentId) {
  const member = members.find((m) => String(m.FamilyMemberID) === String(studentId));
  if (!member) return { ...base, studentId: '' };
  const guess = guessLevel(member);
  return {
    ...base,
    studentId: String(member.FamilyMemberID),
    level: guess.level,
    stream: guess.stream,
    currentStd: guess.currentStd,
    institution: member.SchoolCollege || '',
    course: member.Education || '',
    helpType: base.helpType || 'scholarship',
    board: BOARDS.includes(member.Board) ? member.Board : base.board,
    // What the Family Hub already has for the student
    studentMobile: member.MobileShared ? '' : member.Mobile || '',
    streamDetail: STREAMS.includes(member.Stream) ? member.Stream : '',
  };
}

// Where the form starts: the saved answers, or a fresh form with the student chosen if we can tell who it is for
function startingPoint(draft, members, initialStudentId) {
  const wanted = initialStudentId ? String(initialStudentId) : null;
  if (draft?.Answers && (!wanted || draft.Answers.studentId === wanted)) {
    return { answers: { ...emptyAnswers, ...draft.Answers }, step: draft.Step || 1, restored: true };
  }
  const students = members.filter(isStudentMember);
  const first = wanted || (students.length === 1 ? students[0].FamilyMemberID : null);
  return { answers: first ? withStudent(emptyAnswers, members, first) : emptyAnswers, step: 1, restored: false };
}

// Shared field classes (large enough to tap; 16px text on phones so they don't zoom)
const fieldCls =
  'w-full h-11 px-3 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100' +
  ' placeholder:text-slate-500 transition-colors' +
  ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:border-brand-500';
const errorCls = ' !border-danger-500';
const labelCls = 'block text-sm font-medium text-slate-200 mb-1.5';

function Field({ id, label, hint, error, optional, action, wide, children }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <label htmlFor={id} className={labelCls}>
        {label}
        {optional && <span className="ml-1 font-normal text-slate-500">(optional)</span>}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-danger-400">{error}</p>
      ) : (
        (hint || action) && (
          <div className="mt-1.5 flex items-start justify-between gap-3">
            {hint ? <p id={`${id}-hint`} className="text-xs text-slate-400">{hint}</p> : <span />}
            {action && <span className="shrink-0 whitespace-nowrap text-xs">{action}</span>}
          </div>
        )
      )}
    </div>
  );
}

function MoneyInput({ id, value, onChange, error, hasHint = false, placeholder = '0' }) {
  return (
    <div>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : hasHint ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 9))}
          className={`${fieldCls} pl-7 tabular-nums${error ? errorCls : ''}`}
        />
      </div>
      {value !== '' && Number(value) > 0 && (
        <p className="mt-1 text-xs text-slate-400 tabular-nums">{formatAmount(value)}</p>
      )}
    </div>
  );
}

// Two-way choice shown as a segmented control; `value` is true, false or null (not chosen yet)
function YesNo({ name, value, onChange, labelledBy, error }) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      className={`grid grid-cols-2 h-11 p-1 rounded-lg bg-slate-950 border ${error ? 'border-danger-500' : 'border-slate-800'}`}
    >
      {[['Yes', true], ['No', false]].map(([text, val]) => (
        <label
          key={text}
          className={`flex items-center justify-center rounded-md text-sm cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${
            value === val ? 'bg-slate-900 text-white font-medium shadow-card' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <input type="radio" name={name} checked={value === val} onChange={() => onChange(val)} className="sr-only" />
          {text}
        </label>
      ))}
    </div>
  );
}

// Progress through the steps that apply, shown in the page header
function Stepper({ step, numbers }) {
  const position = numbers.indexOf(step);
  return (
    <ol className="mt-5 flex items-center gap-2 sm:gap-3 text-sm" aria-label="Progress">
      {numbers.map((n, i) => {
        const label = STEPS[n - 1];
        const done = i < position;
        const current = i === position;
        return (
          <li key={label} className="flex items-center gap-2 sm:gap-3" aria-current={current ? 'step' : undefined}>
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold border ${
                done ? 'bg-brand-600 border-brand-600 text-on-brand' : current ? 'border-brand-400 text-white' : 'border-slate-700 text-slate-500'
              }`}
            >
              {done ? <Check className="w-4 h-4" aria-hidden="true" /> : i + 1}
            </span>
            <span className={`${current ? 'text-white font-medium' : 'hidden sm:inline text-slate-400'}`}>{label}</span>
            {i < numbers.length - 1 && <span className="w-6 sm:w-10 h-px bg-slate-700" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

// Side panel: the answers so far
function Summary({ a, student, docs }) {
  const level = LEVELS.find((l) => l.value === a.level)?.label;
  const rows = [
    ['Student', student?.Name],
    ['Applying for', a.level === 'pg' || a.helpType === 'loan' ? 'Loan' : 'Scholarship'],
    ['Studying', level],
    ['Institution', a.institution],
    ['Board', a.board],
    ['Course length', a.courseYears ? `${a.courseYears} ${Number(a.courseYears) === 1 ? 'year' : 'years'}` : null],
    ['Costs for the year', Number(a.totalExpenses) > 0 ? formatAmount(a.totalExpenses) : null],
    ['School costs counted', (a.level === 'std1to8' || a.level === 'std9to12') && Number(a.eligibleExpenses) > 0 ? formatAmount(a.eligibleExpenses) : null],
    ['Tuition fees', Number(a.tuitionFees) > 0 ? formatAmount(a.tuitionFees) : null],
    ['Family’s contribution', Number(a.parentContrib) > 0 ? formatAmount(a.parentContrib) : null],
    ['Amount to borrow', (a.helpType === 'loan' || a.level === 'pg') && Number(a.requestedAmount) > 0 ? formatAmount(a.requestedAmount) : null],
    ['Monthly income', totalMonthlyIncome(a) !== '' ? formatAmount(totalMonthlyIncome(a)) || '₹0' : null],
    ['Achievements', a.achievements ? (a.achievements.length > 60 ? `${a.achievements.slice(0, 60)}…` : a.achievements) : null],
    ['How it will help', a.reason ? (a.reason.length > 60 ? `${a.reason.slice(0, 60)}…` : a.reason) : null],
    ['Documents added', docs && docs.required > 0 ? `${docs.added} of ${docs.required}` : null],
  ].filter(([, v]) => v);

  return (
    <div className="rounded-xl glass-panel p-5">
      <h3 className="text-sm font-semibold text-white">Your application</h3>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">Your answers will appear here as you fill them in.</p>
      ) : (
        <dl className="mt-3 flex flex-col gap-2.5 text-sm">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="text-slate-200 break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function ApplyPage({ familyId, initialStudentId = null, editApplication = null, onBack, onSubmitted }) {
  const [familyMembers, setFamilyMembers] = useState(null);
  const [applications, setApplications] = useState([]);
  const [draft, setDraft] = useState(null);
  const [loadError, setLoadError] = useState(null);
  // The yearly check-up (spec R14): asked before a new application, never when correcting a sent one
  const [check, setCheck] = useState(null);

  useEffect(() => {
    let ignore = false;
    removeBrowserCopy(familyId);
    Promise.all([
      fetchFamilyMembers(familyId),
      fetchApplications().catch(() => []),
      // Correcting a sent application never uses the half-filled form
      editApplication ? null : fetchDraft().catch(() => null),
      editApplication ? null : fetchRegistration().then((r) => r.detailsCheck).catch(() => null),
    ])
      .then(([members, apps, saved, detailsCheck]) => {
        if (ignore) return;
        setDraft(saved);
        setApplications(apps);
        setCheck(detailsCheck);
        setFamilyMembers(members);
      })
      .catch((err) => { if (!ignore) setLoadError(err.message || 'We could not load your family.'); });
    return () => { ignore = true; };
  }, [familyId, editApplication]);

  if (loadError || !familyMembers) {
    return (
      <FormPage backLabel={editApplication ? 'Back to the application' : 'Back to applications'} onBack={onBack} title={editApplication ? 'Change your answers' : 'Apply for support'}>
        {loadError ? (
          <Alert type="error">{loadError}</Alert>
        ) : (
          <div className="py-16 flex flex-col items-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading your family…</p>
          </div>
        )}
      </FormPage>
    );
  }

  if (check?.due) {
    return (
      <FormPage backLabel="Back to applications" onBack={onBack} title="Apply for support">
        <DetailsCheck
          members={familyMembers}
          lastCheckedAt={check.lastCheckedAt}
          onConfirmed={(res) => setCheck(res.detailsCheck)}
        />
      </FormPage>
    );
  }

  return (
    <ApplyForm
      familyMembers={familyMembers}
      applications={applications}
      draft={draft}
      initialStudentId={initialStudentId}
      editApplication={editApplication}
      onBack={onBack}
      onSubmitted={onSubmitted}
    />
  );
}

function ApplyForm({ familyMembers, applications, draft, initialStudentId, editApplication, onBack, onSubmitted }) {
  const { user } = useAuth();
  // Correcting a returned application uses the same form: the student is fixed and the documents are fixed on the application page
  const editing = Boolean(editApplication);
  const [initial] = useState(() =>
    editApplication
      ? { answers: answersFromApplication(editApplication), step: 1, restored: false }
      : startingPoint(draft, familyMembers, initialStudentId)
  );
  const stepNumbers = editing ? [1, 2, STEPS.length] : STEPS.map((_, i) => i + 1);
  const nextStep = (n) => (editing && n === 2 ? LAST : n + 1);
  const previousStep = (n) => (editing && n === LAST ? 2 : n - 1);
  const [step, setStep] = useState(initial.step);
  const [a, setA] = useState(initial.answers);
  const [restored, setRestored] = useState(initial.restored);
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [allListed, setAllListed] = useState(false); // "everyone who lives in my home is listed"
  const [agreeNotice, setAgreeNotice] = useState(false); // the privacy notice, for this application (spec P22)
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const { open: openViewer, viewer } = useDocumentViewer();
  // Only save once the family has changed something
  const touched = useRef(false);
  // Documents chosen so far. They stay in the browser until the family submits, then go up with the application.
  const [files, setFiles] = useState({}); // { [document name]: [{ id, file }] }
  const [docBusy, setDocBusy] = useState(null);
  const [docErrors, setDocErrors] = useState({});
  const [handIn, setHandIn] = useState([]); // documents the family will hand to the office instead of uploading
  const fileCounter = useRef(0);

  const students = useMemo(
    () => [...familyMembers].sort((x, y) => Number(isStudentMember(y)) - Number(isStudentMember(x))),
    [familyMembers]
  );
  const student = familyMembers.find((m) => String(m.FamilyMemberID) === a.studentId);

  // Saving the half-filled form: what is waiting to be saved, the timer, when it was last sent, and the save in flight
  const unsaved = useRef(null);
  const saveTimer = useRef(null);
  const lastSaved = useRef(0);
  const saving = useRef(Promise.resolve());
  const saveNow = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const next = unsaved.current;
    // Nothing to save, or signed out (the session has ended, so the answers stay only on this screen)
    if (!next || !getStoredToken()) return;
    unsaved.current = null;
    lastSaved.current = Date.now();
    saving.current = saveDraft(next).catch(() => { /* kept on screen; the next change tries again */ });
  }, []);
  // Forget anything waiting, and let a save already sent finish, before the form is sent or started over
  const stopSaving = async () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    unsaved.current = null;
    await saving.current;
  };

  useEffect(() => {
    if (!touched.current || editing) return;
    unsaved.current = { step, answers: a };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(saveNow, Math.max(SAVE_AFTER_MS, lastSaved.current + SAVE_EVERY_MS - Date.now()));
  }, [step, a, editing, saveNow]);
  // Leaving the form saves what has not been saved yet
  useEffect(() => saveNow, [saveNow]);

  const input = useMemo(() => toEligibilityInput(a), [a]);

  // When correcting, Rule 4's 15 days count to the day it was first sent (the server checks the same on saving)
  const sentOn = editing && editApplication?.SubmittedDate ? String(editApplication.SubmittedDate) : '';

  // Live estimate: what the policy allows for the answers so far
  useEffect(() => {
    if (step < 2 || !input.eduLevel) {
      setPreview(null);
      return undefined;
    }
    let ignore = false;
    const timer = setTimeout(() => {
      checkEligibility(sentOn ? { ...input, sentOn } : input)
        .then((res) => { if (!ignore) { setPreview(res); setPreviewFailed(false); } })
        .catch(() => { if (!ignore) setPreviewFailed(true); });
    }, 400);
    return () => { ignore = true; clearTimeout(timer); };
  }, [step, input, sentOn]);

  const set = (name, value) => {
    touched.current = true;
    setA((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: undefined }));
  };
  const handleChange = (e) => set(e.target.name, e.target.type === 'checkbox' ? e.target.checked : e.target.value);
  const streamOptions = a.board && !['Mumbai University', 'Gujarat University', 'Savitribai Phule Pune University', 'GTU', 'Other university'].includes(a.board)
    ? STREAMS.filter((stream) => /^(Science \(|Commerce \(Std 11 to 12|Arts \(Std 11 to 12|Other$)/.test(stream))
    : STREAMS.filter((stream) => !/^(Science \(|Commerce \(Std 11 to 12|Arts \(Std 11 to 12)/.test(stream));
  const handleBoardChange = (e) => {
    const board = e.target.value;
    const options = board && !['Mumbai University', 'Gujarat University', 'Savitribai Phule Pune University', 'GTU', 'Other university'].includes(board)
      ? STREAMS.filter((stream) => /^(Science \(|Commerce \(Std 11 to 12|Arts \(Std 11 to 12|Other$)/.test(stream))
      : STREAMS.filter((stream) => !/^(Science \(|Commerce \(Std 11 to 12|Arts \(Std 11 to 12)/.test(stream));
    setA((prev) => ({ ...prev, board, streamDetail: options.includes(prev.streamDetail) ? prev.streamDetail : '' }));
  };

  const handleLevel = (e) => {
    const level = e.target.value;
    touched.current = true;
    setA((prev) => ({
      ...prev,
      level,
      stream: level === 'graduation' ? prev.stream || '' : '',
      currentStd: level === 'std1to8' || level === 'std9to12' ? '' : prev.currentStd,
      helpType: level === 'std1to8' || level === 'std9to12' ? 'scholarship' : prev.helpType || 'scholarship',
    }));
    setErrors((prev) => ({ ...prev, level: undefined }));
  };

  const college = a.level === 'diploma' || a.level === 'graduation';
  const school = a.level === 'std1to8' || a.level === 'std9to12';
  const needsParent = asksAboutParentContrib(a);
  const showHostel = asksAboutHostel(a);
  const showSpecial = asksAboutSpecialCase(a);
  const showProperty = asksAboutProperty(a);
  // What the costs still need once the family's own money and other scholarships are taken off (the server checks this again)
  const countedCosts = school
    ? Math.min(Number(a.totalExpenses || 0), Number(a.eligibleExpenses || 0))
    : Number(a.totalExpenses || 0);
  const stillNeeded = Math.max(countedCosts - Number(a.otherScholarship || 0) - (needsParent ? Number(a.parentContrib || 0) : 0), 0);
  const stillToCover = preview?.stillToCover ?? stillNeeded;
  const hasConcerns = preview && (!preview.eligible || preview.errors.length > 0);
  const todayISO = new Date().toISOString().slice(0, 10);
  // Only a loan asks for an amount: it is paid back, so the family chooses how much to borrow. For a scholarship the family
  // asks for the costs still to be covered and the committee decides the amount (owner, 23 Nov 2026).
  const borrowing = a.helpType === 'loan' || Boolean(preview?.loanOnly);

  // An application still going for the same student and kind of support (the Verifier is told too, spec R17)
  const duplicate = applications.some(
    (x) =>
      String(x.StudentID) === a.studentId &&
      (x.Category === 'Education Loan') === (a.helpType === 'loan' || a.level === 'pg') &&
      ['submitted', 'review', 'returned', 'approved'].includes(normalizeStatus(x.Status))
  );

  const validate = () => {
    const e = {};
    const between = (v, lo, hi) => v !== '' && Number(v) >= lo && Number(v) <= hi;
    if (step === 1) {
      if (!a.studentId) e.studentId = 'Please choose the student.';
      if (!a.level) e.level = 'Please choose the level of study.';
      if (a.level === 'graduation' && !a.stream) e.stream = 'Please choose the type of course.';
      if (a.helpType === 'loan' && a.level && !a.board) e.board = 'Please choose the education board or university.';
      if (a.level && a.level !== 'std1to8' && !a.streamDetail) e.streamDetail = 'Please choose a stream or faculty.';
      if (a.helpType === 'loan' && a.level && !school && !a.courseYears) e.courseYears = 'Please choose the course duration.';
      if (school && !a.currentStd) e.currentStd = 'Please choose the class.';
      if (!a.institution.trim()) e.institution = 'Please enter the school or college name.';
      if (a.lastResultPct !== '' && !between(a.lastResultPct, 0, 100)) e.lastResultPct = 'Please enter a number from 0 to 100.';
      if (a.helpType === 'scholarship' && a.lastResultPct === '') e.lastResultPct = 'Please enter the student’s marks percentage.';
      if (a.helpType === 'loan') for (const key of ['last3Year1', 'last3Year2', 'last3Year3']) {
        if (a[key] !== '' && !between(a[key], 0, 100)) e[key] = 'Please enter a number from 0 to 100.';
      }
      if (a.studentMobile && !/^[6-9]\d{9}$/.test(a.studentMobile)) e.studentMobile = 'Please enter a 10-digit mobile number, or leave it empty.';
    }
    if (step === 2) {
      if (a.helpType === 'loan') {
        if (!(Number(a.totalExpenses) > 0)) e.totalExpenses = 'Please enter the total yearly costs.';
        if (a.tuitionFees === '') e.tuitionFees = 'Enter the tuition fees, or enter 0 if there are none.';
        if (school && a.eligibleExpenses === '') e.eligibleExpenses = 'Enter the eligible school costs, or enter 0 if there are none.';
        if (needsParent && a.parentContrib === '') e.parentContrib = 'Enter the family contribution amount.';
        if (showHostel && typeof a.awayFromHome !== 'boolean') e.awayFromHome = 'Please choose Yes or No.';
        if (showHostel && a.awayFromHome && a.hostelMonths === '') e.hostelMonths = 'Please enter the number of months.';
        if (showHostel && a.awayFromHome && a.hostelMonthlyCost === '') e.hostelMonthlyCost = 'Enter the monthly accommodation cost, or 0 if there is none.';
        if (typeof a.feesPaid !== 'boolean') e.feesPaid = 'Please choose Yes or No.';
        if (a.feesPaid === true && !a.feePaymentDate) e.feePaymentDate = 'Please enter the date the fees were paid.';
        if (!a.termAhead) e.termAhead = 'Please confirm this is for the current or a coming term or semester.';
        for (const key of ['fatherIncome', 'motherIncome', 'otherIncome']) if (a[key] === '') e[key] = 'Enter an amount, or enter 0 if there is none.';
        for (const key of ['fatherOccupation', 'motherOccupation']) if (!a[key]) e[key] = 'Please choose an occupation.';
        if (showSpecial && typeof a.isMetro !== 'boolean') e.isMetro = 'Please choose Yes or No.';
        if (showProperty) for (const key of ['ownsFourWheeler', 'ownsHouseProperty', 'bigAgriculture']) if (typeof a[key] !== 'boolean') e[key] = 'Please choose Yes or No.';
      }
      if (a.tuitionFees !== '' && Number(a.totalExpenses || 0) > 0 && Number(a.tuitionFees) > Number(a.totalExpenses || 0)) e.tuitionFees = 'The tuition fees are part of the total costs, so they cannot be more than the total.';
      if (school && a.eligibleExpenses !== '' && Number(a.totalExpenses || 0) > 0 && Number(a.eligibleExpenses) > Number(a.totalExpenses || 0)) e.eligibleExpenses = 'This cannot be more than the total costs.';
      if (a.bpmYears === '') e.bpmYears = 'Please enter how many years the parent has been a member of Bharapar Pragati Mandal.';
      else if (Number(a.bpmYears) < 2) e.bpmYears = 'A parent must have been a member of Bharapar Pragati Mandal for at least 2 years (Rule 1).';
      if (showHostel && a.awayFromHome && a.hostelMonths !== '' && !between(a.hostelMonths, 1, 12)) e.hostelMonths = 'Please enter 1 to 12 months.';
      if (a.feesPaid === true && a.feePaymentDate && a.feePaymentDate > todayISO) e.feePaymentDate = 'The date cannot be in the future.';
    }
    if (step === 3) {
      const missing = documentItems.filter((i) => !i.inPerson && !i.handIn && i.files.length === 0);
      if (missing.length > 0) {
        const names = missing.length <= 3 ? `: ${missing.map((i) => i.name).join(', ')}` : ` (${missing.length} documents, marked “Missing” below)`;
        e.documents = `Please add every document, or choose “I’ll hand this in at the office” for the ones you can’t upload. Still missing${names}.`;
      }
    }
    if (step === LAST) {
      if (!preview) e.preview = 'Please wait while we work out your result.';
      if (borrowing && !(Number(a.requestedAmount) > 0)) e.requestedAmount = 'Please enter how much you want to borrow.';
      else if (borrowing && Number(a.requestedAmount) > stillToCover + 100000) e.requestedAmount = `This is far more than the costs you still need to cover (${formatAmount(stillToCover)}). Please check it.`;
      if (!borrowing && preview && !(preview.stillToCover > 0)) e.requestedAmount = 'Your costs are already covered by what your family pays and other scholarships, so there is nothing left to ask for.';
      if (hasConcerns && !understood) e.understood = 'Please tick the box to continue.';
      if (!editing && !allListed) e.allListed = 'Please tick the box to say everyone who lives in your home is listed.';
      if (!editing && !agreeNotice) e.agreeNotice = 'Please tick the box to agree to the Mandal using these details.';
    }
    return e;
  };

  const goTo = (n) => {
    touched.current = true;
    setStep(n);
    window.scrollTo({ top: 0 });
  };

  const handleNext = async () => {
    const e = validate();
    setErrors(e);
    const first = Object.keys(e).find((k) => e[k]);
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    if (step < LAST) { goTo(nextStep(step)); return; }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      // The application and its documents are sent together, and are locked from then on
      const toSend = documentItems
        .filter((item) => !item.inPerson && !item.handIn)
        .flatMap((item) => (files[item.name] || []).map((f) => ({ type: item.name, file: f.file })));
      if (editing) {
        const saved = await updateApplicationAnswers(editApplication.AppID, {
          category: a.helpType === 'loan' ? 'Loan' : 'Scholarship',
          answers: input,
          requestedAmount: borrowing ? Number(a.requestedAmount) : undefined,
          courseName: a.course,
          institutionName: a.institution,
        });
        if (saved?.success) onSubmitted?.(saved.application);
        else setSubmitError(saved?.message || 'We could not save your changes. Please try again.');
        return;
      }
      // The server removes the half-filled form once the application is in, so no late save may bring it back
      await stopSaving();
      const res = await submitApplication({
        studentId: Number(a.studentId),
        category: a.helpType === 'loan' ? 'Loan' : 'Scholarship',
        answers: input,
        requestedAmount: borrowing ? Number(a.requestedAmount) : undefined,
        courseName: a.course,
        institutionName: a.institution,
        files: toSend,
        handIn: handIn,
        allListed,
        agreeNotice,
      });
      if (res?.success) {
        onSubmitted?.(res.application);
      } else {
        setSubmitError(res?.message || 'We could not submit your application. Please try again.');
        keepSaving();
      }
    } catch (err) {
      setSubmitError(err.message || 'We could not submit your application. Please try again.');
      if (!editing) keepSaving();
    } finally {
      setIsSubmitting(false);
    }
  };

  // Not sent after all: keep the answers saved
  const keepSaving = () => {
    unsaved.current = { step, answers: a };
    saveNow();
  };

  const startOver = async () => {
    await stopSaving();
    deleteDraft().catch(() => { /* nothing saved yet, or offline: the next change saves the fresh form */ });
    touched.current = false;
    const only = familyMembers.filter(isStudentMember);
    setA(only.length === 1 ? withStudent(emptyAnswers, familyMembers, only[0].FamilyMemberID) : emptyAnswers);
    setStep(1);
    setErrors({});
    setRestored(false);
  };

  // The document list for the answers so far, with the files chosen for each
  const documentItems = (preview?.documentItems || []).map(({ name, inPerson }) => ({
    name,
    inPerson,
    busy: docBusy === name,
    error: docErrors[name],
    handIn: handIn.includes(name),
    files: (files[name] || []).map((f) => ({ id: f.id, name: f.file.name, size: f.file.size })),
  }));
  const docRequired = documentItems.filter((i) => !i.inPerson);
  const docCounts = { required: docRequired.length, added: docRequired.filter((i) => i.files.length > 0 || i.handIn).length };

  const addFiles = async (name, fileList) => {
    const chosen = Array.from(fileList || []);
    if (chosen.length === 0) return;
    setDocErrors((prev) => ({ ...prev, [name]: null }));
    setDocBusy(name);
    let count = files[name]?.length || 0;
    try {
      for (const original of chosen) {
        if (count >= MAX_FILES_PER_DOCUMENT) throw new Error(`You can add up to ${MAX_FILES_PER_DOCUMENT} files for each document.`);
        const file = await prepareFile(original);
        fileCounter.current += 1;
        const id = fileCounter.current;
        setFiles((prev) => ({ ...prev, [name]: [...(prev[name] || []), { id, file }] }));
        count += 1;
      }
    } catch (err) {
      setDocErrors((prev) => ({ ...prev, [name]: err.message || 'We could not add this file.' }));
    } finally {
      setDocBusy(null);
    }
  };
  const toggleHandIn = (name, on) => {
    setHandIn((prev) => (on ? [...prev, name] : prev.filter((n) => n !== name)));
    if (on) setFiles((prev) => ({ ...prev, [name]: [] })); // nothing to upload for it
    setErrors((prev) => ({ ...prev, documents: undefined }));
  };
  const removeFile = (name, file) => {
    setFiles((prev) => ({ ...prev, [name]: (prev[name] || []).filter((f) => f.id !== file.id) }));
  };
  const viewFile = (name, file) => {
    const found = (files[name] || []).find((f) => f.id === file.id);
    if (!found) return;
    openViewer(found.file.name, async () => found.file);
  };

  const contribution = Math.ceil(Number(a.totalExpenses || 0) * 0.25);
  return (
    <FormPage
      backLabel={editing ? 'Back to the application' : 'Back to applications'}
      onBack={onBack}
      title={editing ? 'Change your answers' : 'Apply for support'}
      subtitle={
        editing
          ? 'The office sent this back. Change what is needed, then check your documents and send the application in again.'
          : 'Your answers are saved as you go. Have your documents ready: they are sent with the application.'
      }
      headerExtra={<Stepper step={step} numbers={stepNumbers} />}
      aside={<Summary a={a} student={student} docs={editing ? null : docCounts} />}
      actions={
        <>
          <Button variant="ghost" icon={ArrowLeft} onClick={() => (step > 1 ? goTo(previousStep(step)) : onBack())} disabled={isSubmitting}>
            {step > 1 ? 'Back' : 'Cancel'}
          </Button>
          <div className="flex items-center gap-4">
            <span className="hidden sm:block text-xs text-slate-400">Step {stepNumbers.indexOf(step) + 1} of {stepNumbers.length}</span>
            <Button variant="primary" onClick={handleNext} isLoading={isSubmitting}>
              {isSubmitting ? (editing ? 'Saving…' : 'Sending…') : step < LAST ? 'Next' : editing ? 'Save changes' : 'Submit application'}
            </Button>
          </div>
        </>
      }
    >
      {viewer}
      {submitError && <Alert type="error">{submitError}</Alert>}
      {restored && (
        <p className="text-sm text-slate-400">
          We kept your earlier answers.{' '}
          <button type="button" onClick={startOver} className="text-brand-400 hover:text-brand-300 underline cursor-pointer">
            Start over
          </button>
        </p>
      )}

      {step === 1 && (
        <>
          <FormSection title="Who and what">
            <Field id="studentId" label="Who is this for?" error={errors.studentId} wide>
              <SelectBox
                id="studentId"
                name="studentId"
                disabled={editing}
                value={a.studentId}
                aria-invalid={Boolean(errors.studentId)}
                onChange={(e) => { touched.current = true; setA((prev) => withStudent(prev, familyMembers, e.target.value)); setErrors((p) => ({ ...p, studentId: undefined })); }}
                className={`${fieldCls} cursor-pointer${errors.studentId ? errorCls : ''}`}
              >
                <option value="">Choose a family member</option>
                {students.map((m) => (
                  <option key={m.FamilyMemberID} value={m.FamilyMemberID}>{m.Name} ({relationOf(m, familyMembers, { me: user })})</option>
                ))}
              </SelectBox>
            </Field>

            {a.studentId && (
              <>
                <Field id="studentMobile" label="Student’s mobile number" optional error={errors.studentMobile}>
                  <input
                    id="studentMobile"
                    name="studentMobile"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={10}
                    aria-invalid={Boolean(errors.studentMobile)}
                    value={a.studentMobile}
                    onChange={(e) => set('studentMobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
                    className={`${fieldCls} tabular-nums${errors.studentMobile ? errorCls : ''}`}
                  />
                </Field>
              </>
            )}

            <fieldset className="sm:col-span-2">
              <legend className={labelCls}>What are you applying for?</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  ['scholarship', 'Scholarship', 'Money given to the student. Nothing to pay back.'],
                  ['loan', 'Loan', 'Paid back in monthly instalments over 3 years.'],
                ].map(([value, title, text]) => {
                  const locked = value === 'loan'
                    ? school || (!['pg'].includes(a.level) && !preview?.loanOnly)
                    : Boolean(preview?.loanOnly);
                  const selected = a.helpType === value;
                  return (
                    <label
                      key={value}
                      className={`rounded-lg border p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${
                        locked ? 'opacity-50 cursor-not-allowed border-slate-800' : 'cursor-pointer'
                      } ${selected ? 'border-brand-500 bg-brand-950/40' : 'border-slate-800 hover:border-slate-700'}`}
                    >
                      <input type="radio" name="helpType" value={value} checked={selected} disabled={locked} onChange={handleChange} className="sr-only" />
                      <span className="block text-sm font-medium text-white">{title}</span>
                      <span className="block text-xs text-slate-400 mt-0.5">{text}</span>
                      {locked && <span className="block text-xs text-warning-300 mt-2">{value === 'loan' ? 'Loan' : 'Scholarship'} is not available for this education level under the current policy.</span>}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </FormSection>

          <FormSection title="Course">
            <Field id="level" label="What is the student studying?" error={errors.level} wide={!(a.level === 'graduation' || school)}>
              <SelectBox
                id="level"
                name="level"
                value={a.level}
                aria-invalid={Boolean(errors.level)}
                onChange={handleLevel}
                className={`${fieldCls} cursor-pointer${errors.level ? errorCls : ''}`}
              >
                <option value="">Choose one</option>
                {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </SelectBox>
            </Field>

            {a.level === 'graduation' && (
              <Field id="stream" label="Type of course" error={errors.stream} hint="The science group also includes IT, architecture and design.">
                <SelectBox
                  id="stream"
                  name="stream"
                  value={a.stream}
                  aria-invalid={Boolean(errors.stream)}
                  onChange={handleChange}
                  className={`${fieldCls} cursor-pointer${errors.stream ? errorCls : ''}`}
                >
                  <option value="">Choose one</option>
                  <option value="commerce">Commerce, Arts, Law, Management</option>
                  <option value="science">Science, Engineering, Medical</option>
                </SelectBox>
              </Field>
            )}

            {school && (
              <Field id="currentStd" label="Which class?" error={errors.currentStd}>
                <SelectBox
                  id="currentStd"
                  name="currentStd"
                  value={a.currentStd}
                  aria-invalid={Boolean(errors.currentStd)}
                  onChange={handleChange}
                  className={`${fieldCls} cursor-pointer${errors.currentStd ? errorCls : ''}`}
                >
                  <option value="">Choose one</option>
                  {classOptions(a.level).map((n) => <option key={n} value={n}>Std {n}</option>)}
                </SelectBox>
              </Field>
            )}

            <Field id="institution" label={school ? 'School name' : 'College or institute name'} error={errors.institution} wide={!a.level || school}>
              <input
                id="institution"
                name="institution"
                type="text"
                autoComplete="organization"
                value={a.institution}
                aria-invalid={Boolean(errors.institution)}
                onChange={handleChange}
                className={`${fieldCls}${errors.institution ? errorCls : ''}`}
              />
            </Field>

            {a.level && !school && (
              <Field id="course" label="Course name" error={errors.course}>
                <input
                  id="course"
                  name="course"
                  type="text"
                  placeholder="For example B.Com or Diploma in Civil Engineering"
                  value={a.course}
                  onChange={handleChange}
                  className={fieldCls}
                />
              </Field>
            )}

            {a.helpType === 'loan' && a.level && (
              <Field id="board" label="Education board" error={errors.board}>
                <SelectBox id="board" name="board" value={a.board} aria-invalid={Boolean(errors.board)} onChange={handleBoardChange} className={`${fieldCls} cursor-pointer${errors.board ? errorCls : ''}`}>
                  <option value="">Choose one</option>
                  {BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
                </SelectBox>
              </Field>
            )}

            {a.level && a.level !== 'std1to8' && (
              <Field id="streamDetail" label="Stream or faculty" error={errors.streamDetail}>
                <SelectBox id="streamDetail" name="streamDetail" value={a.streamDetail} aria-invalid={Boolean(errors.streamDetail)} onChange={handleChange} className={`${fieldCls} cursor-pointer${errors.streamDetail ? errorCls : ''}`}>
                  <option value="">Choose one</option>
                  {streamOptions.map((st) => <option key={st} value={st}>{st}</option>)}
                </SelectBox>
              </Field>
            )}

            {a.helpType === 'loan' && a.level && !school && (
              <Field id="courseYears" label="How many years is the course?" error={errors.courseYears}>
                <SelectBox id="courseYears" name="courseYears" value={a.courseYears} aria-invalid={Boolean(errors.courseYears)} onChange={handleChange} className={`${fieldCls} cursor-pointer${errors.courseYears ? errorCls : ''}`}>
                  <option value="">Choose one</option>
                  {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'year' : 'years'}</option>)}
                </SelectBox>
              </Field>
            )}

              {((a.helpType === 'scholarship' && a.level) || (a.helpType === 'loan' && a.level && a.level !== 'std1to8')) && (
              <Field
                id="lastResultPct"
                label="Marks in the last exam, in %"
                error={errors.lastResultPct}
                hint="Enter the marks percentage from the student's last exam."
                wide={!college}
              >
                <input
                  id="lastResultPct"
                  name="lastResultPct"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={a.lastResultPct}
                  aria-invalid={Boolean(errors.lastResultPct)}
                  onChange={(e) => set('lastResultPct', e.target.value.replace(/[^\d.]/g, '').slice(0, 5))}
                  className={`${fieldCls} tabular-nums sm:max-w-[10rem]${errors.lastResultPct ? errorCls : ''}`}
                />
              </Field>
              )}
            {a.helpType === 'scholarship' && a.lastResultPct !== '' && Number(a.lastResultPct) >= 0 && Number(a.lastResultPct) <= 100 && (
              <div className="sm:col-span-2 rounded-lg border border-slate-800 bg-slate-900/60 px-4 py-3" aria-live="polite">
                <p className={`text-sm font-semibold ${Number(a.lastResultPct) > 80 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {Number(a.lastResultPct) > 80 ? 'Eligible for scholarship' : 'Not eligible for scholarship'}
                </p>
                <p className="mt-1 text-sm text-slate-300">Marks entered: {a.lastResultPct}%</p>
              </div>
            )}

            {college && (
              <label className="flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none sm:pt-7">
                <input
                  type="checkbox"
                  name="pendingSubjects"
                  checked={a.pendingSubjects}
                  onChange={handleChange}
                  className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer"
                />
                <span>
                  Promoted with pending subjects (ATKT)
                  <span className="block text-xs text-slate-400">Tick this if the student has back papers. It must be shared, and the committee decides.</span>
                </span>
              </label>
            )}

            {a.level && (
              <Field id="achievements" label="Special achievements or awards" optional wide>
                <textarea id="achievements" name="achievements" rows={2} maxLength={300} value={a.achievements} onChange={handleChange} className={`${fieldCls} !h-auto py-2`} />
              </Field>
            )}
          </FormSection>
        </>
      )}

      {step === 2 && (
        <>
          <FormSection title="Costs">
            <Field id="totalExpenses" label="Total costs for the year" optional={a.helpType !== 'loan'} error={errors.totalExpenses} hint="Fees, books, transport, uniform, everything for this year.">
              <MoneyInput id="totalExpenses" value={a.totalExpenses} onChange={(v) => set('totalExpenses', v)} error={errors.totalExpenses} hasHint placeholder="25000" />
            </Field>

            {school && (
              <Field
                id="eligibleExpenses"
                label="School fees, bus and uniform for the year"
                optional={a.helpType !== 'loan'}
                error={errors.eligibleExpenses}
                hint={a.level === 'std9to12'
                  ? 'Only these costs and private tuition count for a school scholarship. They cannot be more than the total above.'
                  : 'Only these costs count for a school scholarship. They cannot be more than the total above.'}
              >
                <MoneyInput id="eligibleExpenses" value={a.eligibleExpenses} onChange={(v) => set('eligibleExpenses', v)} error={errors.eligibleExpenses} hasHint />
              </Field>
            )}

            <Field id="tuitionFees" label="Tuition fees" optional={a.helpType !== 'loan'} error={errors.tuitionFees} hint="Enter 0 if there are no tuition fees. This is part of the total above.">
              <MoneyInput id="tuitionFees" value={a.tuitionFees} onChange={(v) => set('tuitionFees', v)} error={errors.tuitionFees} hasHint />
            </Field>

            <Field
              id="otherScholarship"
              label="Other scholarships received"
              optional
              hint="From the government or another trust. This is taken off the costs."
              action={
                <button type="button" onClick={() => set('otherScholarship', '0')} className="text-xs text-brand-400 hover:text-brand-300 underline cursor-pointer">
                  None
                </button>
              }
            >
              <MoneyInput id="otherScholarship" value={a.otherScholarship} onChange={(v) => set('otherScholarship', v)} error={errors.otherScholarship} hasHint />
            </Field>

            {needsParent && (
              <Field
                id="parentContrib"
                label="Family’s own contribution"
                optional={a.helpType !== 'loan'}
                error={errors.parentContrib}
                hint={
                  contribution > 0
                    ? `What the family will pay from its own money. The Mandal expects at least a quarter of the total costs, about ${formatAmount(contribution)}.`
                    : 'What the family will pay from its own money. The Mandal expects at least a quarter of the total costs.'
                }
                action={
                  contribution > 0 && (
                    <button type="button" onClick={() => set('parentContrib', String(contribution))} className="text-xs text-brand-400 hover:text-brand-300 underline cursor-pointer">
                      Use {formatAmount(contribution)}
                    </button>
                  )
                }
              >
                <MoneyInput id="parentContrib" value={a.parentContrib} onChange={(v) => set('parentContrib', v)} error={errors.parentContrib} hasHint />
              </Field>
            )}

            {showHostel && (
              <div className="sm:col-span-2">
                <p id="away-label" className={labelCls}>Does the student live away from home to study (hostel or paying guest)? {a.helpType !== 'loan' && <span className="ml-1 font-normal text-slate-500">(optional)</span>}</p>
                <div className="sm:max-w-xs">
                  <YesNo name="awayFromHome" value={a.awayFromHome} onChange={(v) => set('awayFromHome', v)} labelledBy="away-label" />
                </div>
                {errors.awayFromHome && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.awayFromHome}</p>}
                {a.awayFromHome && (
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field id="hostelMonths" label="For how many months?" optional={a.helpType !== 'loan'} error={errors.hostelMonths} hint="The Mandal adds up to ₹1,500 for each month, or the actual cost if it is lower.">
                      <input
                        id="hostelMonths"
                        name="hostelMonths"
                        type="text"
                        inputMode="numeric"
                        value={a.hostelMonths}
                        aria-invalid={Boolean(errors.hostelMonths)}
                        onChange={(e) => set('hostelMonths', e.target.value.replace(/\D/g, '').slice(0, 2))}
                        className={`${fieldCls} tabular-nums${errors.hostelMonths ? errorCls : ''}`}
                      />
                    </Field>
                    <Field id="hostelMonthlyCost" label="Actual hostel or accommodation cost each month" optional={a.helpType !== 'loan'} error={errors.hostelMonthlyCost}>
                      <MoneyInput id="hostelMonthlyCost" value={a.hostelMonthlyCost} onChange={(v) => set('hostelMonthlyCost', v)} error={errors.hostelMonthlyCost} />
                    </Field>
                  </div>
                )}
              </div>
            )}

            <div className="sm:col-span-2">
              <p id="feesPaid-label" className={labelCls}>Have the fees for this year or term already been paid? {a.helpType !== 'loan' && <span className="ml-1 font-normal text-slate-500">(optional)</span>}</p>
              <div className="sm:max-w-xs">
                <YesNo name="feesPaid" value={a.feesPaid} onChange={(v) => { set('feesPaid', v); if (v !== true) set('feePaymentDate', ''); }} labelledBy="feesPaid-label" />
              </div>
              <p className="mt-1.5 text-xs text-slate-400">
                Please apply before paying the fees if you can. No application can be accepted more than 15 days after the fees are paid (Rule 4).
              </p>
              {errors.feesPaid && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.feesPaid}</p>}
              {a.feesPaid === true && (
                <div className="mt-4 sm:max-w-xs">
                  <Field id="feePaymentDate" label="Date the fees were paid" optional={a.helpType !== 'loan'} error={errors.feePaymentDate}>
                    <input
                      id="feePaymentDate"
                      name="feePaymentDate"
                      type="date"
                      max={todayISO}
                      value={a.feePaymentDate}
                      aria-invalid={Boolean(errors.feePaymentDate)}
                      onChange={(e) => set('feePaymentDate', e.target.value)}
                      className={`${fieldCls} tabular-nums${errors.feePaymentDate ? errorCls : ''}`}
                    />
                  </Field>
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                <input
                  id="termAhead"
                  name="termAhead"
                  type="checkbox"
                  checked={a.termAhead}
                  aria-invalid={Boolean(errors.termAhead)}
                  onChange={(e) => set('termAhead', e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer"
                />
                <span>
                  This is for the current or a coming term or semester.
                  <span className="block text-xs text-slate-400">Applications cannot be made for a term or course that has already finished (Rule 5).</span>
                </span>
              </label>
              {errors.termAhead && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.termAhead}</p>}
            </div>
          </FormSection>

          <FormSection title="Family income" description="This is used to check for extra support for families with lower income. Only the Mandal office sees it.">
            <Field id="fatherIncome" label="Father’s monthly income" optional={a.helpType !== 'loan'} error={errors.fatherIncome} hint="Enter 0 if there is none. An estimate is fine.">
              <MoneyInput id="fatherIncome" value={a.fatherIncome} onChange={(v) => set('fatherIncome', v)} error={errors.fatherIncome} hasHint placeholder="30000" />
            </Field>
            <Field id="fatherOccupation" label="Father’s occupation" optional={a.helpType !== 'loan'} error={errors.fatherOccupation}>
              <SelectBox id="fatherOccupation" name="fatherOccupation" value={a.fatherOccupation} aria-invalid={Boolean(errors.fatherOccupation)} onChange={handleChange} className={`${fieldCls} cursor-pointer${errors.fatherOccupation ? errorCls : ''}`}>
                <option value="">Choose one</option>
                {OCCUPATIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </SelectBox>
            </Field>
            <Field id="motherIncome" label="Mother’s monthly income" optional={a.helpType !== 'loan'} error={errors.motherIncome}>
              <MoneyInput id="motherIncome" value={a.motherIncome} onChange={(v) => set('motherIncome', v)} error={errors.motherIncome} />
            </Field>
            <Field id="motherOccupation" label="Mother’s occupation" optional={a.helpType !== 'loan'} error={errors.motherOccupation}>
              <SelectBox id="motherOccupation" name="motherOccupation" value={a.motherOccupation} aria-invalid={Boolean(errors.motherOccupation)} onChange={handleChange} className={`${fieldCls} cursor-pointer${errors.motherOccupation ? errorCls : ''}`}>
                <option value="">Choose one</option>
                {OCCUPATIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </SelectBox>
            </Field>
            <Field id="otherIncome" label="Other monthly income" optional={a.helpType !== 'loan'} error={errors.otherIncome} hint="For example rent, or someone else in the family who earns.">
              <MoneyInput id="otherIncome" value={a.otherIncome} onChange={(v) => set('otherIncome', v)} error={errors.otherIncome} hasHint />
            </Field>
            <Field
              id="bpmYears"
              label="Years the parent has been a Mandal member"
              error={errors.bpmYears}
              hint="A parent must have been a member of Bharapar Pragati Mandal for at least 2 years. The office checks the membership certificate."
            >
              <input
                id="bpmYears"
                name="bpmYears"
                type="text"
                inputMode="numeric"
                value={a.bpmYears}
                onChange={(e) => set('bpmYears', e.target.value.replace(/\D/g, '').slice(0, 2))}
                aria-invalid={Boolean(errors.bpmYears)}
                aria-describedby={errors.bpmYears ? 'bpmYears-error' : undefined}
                className={`${fieldCls} tabular-nums sm:max-w-[10rem]${errors.bpmYears ? errorCls : ''}`}
              />
            </Field>

            {(a.helpType === 'loan' || a.level === 'pg') && (
              <>
                <Field id="dependents" label="How many people depend on this income?" optional error={errors.dependents}>
                  <input
                    id="dependents"
                    name="dependents"
                    type="text"
                    inputMode="numeric"
                    value={a.dependents}
                    onChange={(e) => set('dependents', e.target.value.replace(/\D/g, '').slice(0, 2))}
                    aria-invalid={Boolean(errors.dependents)}
                    className={`${fieldCls} tabular-nums sm:max-w-[10rem]${errors.dependents ? errorCls : ''}`}
                  />
                </Field>
                <Field id="siblingsInCollege" label="Brothers or sisters also in college" optional error={errors.siblingsInCollege}>
                  <input
                    id="siblingsInCollege"
                    name="siblingsInCollege"
                    type="text"
                    inputMode="numeric"
                    value={a.siblingsInCollege}
                    onChange={(e) => set('siblingsInCollege', e.target.value.replace(/\D/g, '').slice(0, 2))}
                    aria-invalid={Boolean(errors.siblingsInCollege)}
                    className={`${fieldCls} tabular-nums sm:max-w-[10rem]${errors.siblingsInCollege ? errorCls : ''}`}
                  />
                </Field>
              </>
            )}

            {showSpecial && (
              <>
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5 rounded-lg border border-slate-800 p-4">
                  <div>
                    <p id="isMetro-label" className={labelCls}>Does the family live in a big city (like Mumbai, Surat or Ahmedabad)? {a.helpType !== 'loan' && <span className="ml-1 font-normal text-slate-500">(optional)</span>}</p>
                    <div id="isMetro" tabIndex={-1}>
                      <YesNo name="isMetro" value={a.isMetro} onChange={(v) => set('isMetro', v)} labelledBy="isMetro-label" error={errors.isMetro} />
                    </div>
                    {errors.isMetro && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.isMetro}</p>}
                  </div>
                  {showProperty && (
                    <>
                      <div>
                        <p id="ownsFourWheeler-label" className={labelCls}>Does the family own a four-wheeler? {a.helpType !== 'loan' && <span className="ml-1 font-normal text-slate-500">(optional)</span>}</p>
                        <div id="ownsFourWheeler" tabIndex={-1}>
                          <YesNo name="ownsFourWheeler" value={a.ownsFourWheeler} onChange={(v) => set('ownsFourWheeler', v)} labelledBy="ownsFourWheeler-label" error={errors.ownsFourWheeler} />
                        </div>
                        {errors.ownsFourWheeler && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.ownsFourWheeler}</p>}
                      </div>
                      <div>
                        <p id="ownsHouseProperty-label" className={labelCls}>Does the family own a house or immovable property in the city? {a.helpType !== 'loan' && <span className="ml-1 font-normal text-slate-500">(optional)</span>}</p>
                        <div id="ownsHouseProperty" tabIndex={-1}>
                          <YesNo name="ownsHouseProperty" value={a.ownsHouseProperty} onChange={(v) => set('ownsHouseProperty', v)} labelledBy="ownsHouseProperty-label" error={errors.ownsHouseProperty} />
                        </div>
                        {errors.ownsHouseProperty && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.ownsHouseProperty}</p>}
                      </div>
                      <div>
                        <p id="bigAgriculture-label" className={labelCls}>Does the family carry on large-scale farming? {a.helpType !== 'loan' && <span className="ml-1 font-normal text-slate-500">(optional)</span>}</p>
                        <div id="bigAgriculture" tabIndex={-1}>
                          <YesNo name="bigAgriculture" value={a.bigAgriculture} onChange={(v) => set('bigAgriculture', v)} labelledBy="bigAgriculture-label" error={errors.bigAgriculture} />
                        </div>
                        {errors.bigAgriculture && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.bigAgriculture}</p>}
                      </div>
                    </>
                  )}
                  {showProperty && (
                    <p className="sm:col-span-2 text-xs text-slate-400">
                      A special case is a lower-income family that does not own a four-wheeler, does not own a house or immovable property in the city, or does not carry on large-scale farming. The higher limits may then apply.
                    </p>
                  )}
                </div>
              </>
            )}
          </FormSection>

          {asksWhy(a) && (
            <FormSection title="Why you need it">
              <Field id="reason" label="How will this scholarship help?" optional error={errors.reason} hint="A few lines in your own words are fine." wide>
                <textarea
                  id="reason"
                  name="reason"
                  rows={3}
                  maxLength={1000}
                  aria-invalid={Boolean(errors.reason)}
                  value={a.reason}
                  onChange={handleChange}
                  className={`${fieldCls} !h-auto py-2${errors.reason ? errorCls : ''}`}
                />
              </Field>
            </FormSection>
          )}
        </>
      )}

      {step === 3 && (
        <>
          {errors.documents && (
            <div id="documents" tabIndex={-1}>
              <Alert type="error">{errors.documents}</Alert>
            </div>
          )}
          <DocumentChecklist
            items={documentItems}
            addedLabel="Added"
            intro="Your documents are sent together with the application, and it cannot be changed after that. Add each one, or choose to hand it in at the office. A clear photo from your phone is fine."
            emptyMessage={previewFailed ? 'We could not load the document list. Please go back and try again.' : 'Loading the document list…'}
            onAdd={addFiles}
            onRemove={removeFile}
            onView={viewFile}
            onHandIn={toggleHandIn}
          />
        </>
      )}

      {step === 4 && (
        <FormSection title="Review your application">
          {!preview ? (
            <p className="sm:col-span-2 text-sm text-slate-400" aria-live="polite">
              {previewFailed ? 'We could not work out your result. Please go back and try again.' : 'Working out your result…'}
            </p>
          ) : (
            <>
              {borrowing ? (
                <Field
                  id="requestedAmount"
                  label="How much do you want to borrow?"
                  error={errors.requestedAmount}
                  hint={stillNeeded > 0 ? `Up to the costs still to be covered, after what the family pays and other scholarships: ${formatAmount(stillNeeded)}. A loan is paid back, so ask only for what you need.` : undefined}
                  wide
                >
                  <div className="sm:max-w-xs">
                    <MoneyInput id="requestedAmount" value={a.requestedAmount} onChange={(v) => set('requestedAmount', v)} error={errors.requestedAmount} hasHint={stillNeeded > 0} />
                  </div>
                </Field>
              ) : (
                <div className="sm:col-span-2 rounded-lg border border-slate-800 bg-slate-900/60 px-4 py-3" id="requestedAmount" tabIndex={-1}>
                  <p className="text-sm text-slate-400">Costs still to be covered</p>
                  <p className="mt-0.5 text-xl font-semibold text-white tabular-nums">{formatAmount(preview.stillToCover) || '₹0'}</p>
                  <p className="mt-1 text-sm text-slate-300">
                    Your costs, less what the family pays and other scholarships{preview.stillToCover > stillNeeded ? ', plus the hostel allowance' : ''}.
                    You don’t need to name an amount: the committee decides how much to give, under the Mandal’s rules.
                  </p>
                  {errors.requestedAmount && <p role="alert" className="mt-2 text-sm text-danger-400">{errors.requestedAmount}</p>}
                </div>
              )}

              {!preview.eligible && (
                <p className="sm:col-span-2 text-sm text-slate-300">
                  Based on these answers, this may not qualify. You can still apply and the committee will decide.
                </p>
              )}

              {(preview.errors.length > 0 || preview.warnings.length > 0 || duplicate) && (
                <div className="sm:col-span-2 flex flex-col gap-3">
                  {preview.errors.map((msg) => <Alert key={msg} type="error">{msg}</Alert>)}
                  {preview.warnings.map((msg) => <Alert key={msg} type="warning">{msg}</Alert>)}
                  {duplicate && (
                    <Alert type="warning">
                      This student already has an application in progress for the same kind of support. You can still submit another.
                    </Alert>
                  )}
                </div>
              )}

              {(a.helpType === 'loan' || preview.loanOnly) && Number(a.requestedAmount) > 0 && preview.emiPerLakh > 0 && (
                <p className="sm:col-span-2 text-sm text-slate-300">
                  Loan repayment would be about{' '}
                  <span className="font-medium text-white tabular-nums">{formatAmount(Math.round((Number(a.requestedAmount) / 100000) * preview.emiPerLakh))}</span> a month
                  for {preview.repayMonths} months, starting from the first year after completing the course, quitting education, or starting to earn, whichever is earlier.
                </p>
              )}

              {!editing && docCounts.required > 0 && (
                <p className="sm:col-span-2 text-sm text-slate-300">
                  {docCounts.required - handIn.length} {docCounts.required - handIn.length === 1 ? 'document' : 'documents'} added
                  {handIn.length > 0 && `, ${handIn.length} to hand in at the office`}.{' '}
                  <button type="button" onClick={() => goTo(3)} className="text-brand-400 hover:text-brand-300 underline cursor-pointer">
                    Change documents
                  </button>
                </p>
              )}
              <div className="sm:col-span-2 rounded-lg border border-slate-800 bg-slate-800/40 px-4 py-3 text-sm text-slate-200">
                <p className="font-medium text-white">{editing ? 'Please check your changes.' : 'Please check everything before you submit.'}</p>
                <p className="mt-1 text-slate-300">
                  {editing
                    ? 'Your changes are saved to the application. After that, check the documents and send the application in again.'
                    : 'Once you submit, the application is sent to the office and cannot be changed. If the office needs something fixed, it will send the application back to you.'}
                </p>
              </div>

              {!editing && (
                <div className="sm:col-span-2">
                  <label className="flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                    <input
                      id="allListed"
                      type="checkbox"
                      checked={allListed}
                      aria-invalid={Boolean(errors.allListed)}
                      onChange={(e) => { setAllListed(e.target.checked); setErrors((p) => ({ ...p, allListed: undefined })); }}
                      className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer"
                    />
                    <span>
                      Everyone who lives in my home is listed.
                      <span className="block text-xs text-slate-400">
                        Your family has <span className="text-slate-200 tabular-nums">{familyMembers.length} {familyMembers.length === 1 ? 'person' : 'people'}</span> listed.
                        Check the Family Hub if you are not sure. You can add anyone who is missing before you send this.
                      </span>
                    </span>
                  </label>
                  {errors.allListed && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.allListed}</p>}
                </div>
              )}

              {!editing && (
                <div className="sm:col-span-2">
                  <label className="flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                    <input
                      id="agreeNotice"
                      type="checkbox"
                      checked={agreeNotice}
                      aria-invalid={Boolean(errors.agreeNotice)}
                      onChange={(e) => { setAgreeNotice(e.target.checked); setErrors((p) => ({ ...p, agreeNotice: undefined })); }}
                      className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer"
                    />
                    <span>
                      I agree to the Mandal using these details and documents to decide and pay this application, as the{' '}
                      <a href={NOTICE_PATH} target="_blank" rel="noopener" className="font-medium text-brand-300 hover:underline underline-offset-2">privacy notice</a> describes.
                    </span>
                  </label>
                  {errors.agreeNotice && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.agreeNotice}</p>}
                </div>
              )}

              {hasConcerns && (
                <div className="sm:col-span-2">
                  <label className="flex items-start gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                    <input
                      id="understood"
                      type="checkbox"
                      checked={understood}
                      onChange={(e) => { setUnderstood(e.target.checked); setErrors((p) => ({ ...p, understood: undefined })); }}
                      className="mt-0.5 w-4 h-4 rounded accent-brand-600 cursor-pointer"
                    />
                    <span>I understand this application may not be approved.</span>
                  </label>
                  {errors.understood && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.understood}</p>}
                </div>
              )}
            </>
          )}
          {errors.preview && <p role="alert" className="sm:col-span-2 text-sm text-danger-400">{errors.preview}</p>}
        </FormSection>
      )}
    </FormPage>
  );
}
