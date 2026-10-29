// src/pages/ApplyPage.jsx — Guided application: student and course, money, result

import { useState, useRef, useEffect, useMemo } from 'react';
import { FormPage, FormSection } from '../components/layout/FormPage';
import { Button } from '../components/common/Button';
import { SelectBox } from '../components/common/FormControls';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { useDocumentViewer } from '../hooks/useDocumentViewer';
import { DocumentChecklist } from '../components/applications/DocumentChecklist';
import { submitApplication, updateApplicationAnswers, checkEligibility, fetchApplications } from '../services/applicationService';
import { fetchFamilyMembers } from '../services/familyService';
import { formatAmount, normalizeStatus } from '../utils/applications';
import { prepareFile } from '../utils/files';
import { isStudentMember } from '../utils/family';
import {
  LEVELS,
  classOptions,
  guessLevel,
  householdMonthlyIncome,
  asksAboutHostel,
  asksAboutSpecialCase,
  toEligibilityInput,
  answersFromApplication,
} from '../utils/apply';
import { ArrowLeft, Check } from 'lucide-react';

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
  pendingSubjects: false,
  totalExpenses: '',
  otherScholarship: '',
  parentContrib: '',
  awayFromHome: false,
  hostelMonths: '10',
  monthlyIncome: '',
  isMetro: null,
  ownsProperty: null,
  requestLower: false,
  requestedAmount: '',
};

// Answers are kept in the browser as the family goes, so leaving the page loses nothing
const draftKey = (familyId) => `bpm-apply-draft-${familyId}`;
function loadDraft(familyId) {
  try { return JSON.parse(localStorage.getItem(draftKey(familyId))); } catch { return null; }
}
function saveDraft(familyId, draft) {
  try { localStorage.setItem(draftKey(familyId), JSON.stringify(draft)); } catch { /* storage unavailable */ }
}
function clearDraft(familyId) {
  try { localStorage.removeItem(draftKey(familyId)); } catch { /* storage unavailable */ }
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
    helpType: guess.level === 'pg' ? 'loan' : base.helpType,
    monthlyIncome: householdMonthlyIncome(members, member.FamilyMemberID),
  };
}

// Where the form starts: the saved answers, or a fresh form with the student chosen if we can tell who it is for
function startingPoint(familyId, members, initialStudentId) {
  const draft = loadDraft(familyId);
  const wanted = initialStudentId ? String(initialStudentId) : null;
  if (draft?.answers && (!wanted || draft.answers.studentId === wanted)) {
    return { answers: { ...emptyAnswers, ...draft.answers }, step: draft.step || 1, restored: true };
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

// Side panel: the answers so far and what they may get
function Summary({ a, student, preview, docs }) {
  const level = LEVELS.find((l) => l.value === a.level)?.label;
  const rows = [
    ['Student', student?.Name],
    ['Applying for', a.level === 'pg' || a.helpType === 'loan' ? 'Loan' : 'Scholarship'],
    ['Studying', level],
    ['Institution', a.institution],
    ['Costs for the year', Number(a.totalExpenses) > 0 ? formatAmount(a.totalExpenses) : null],
    ['Family’s contribution', Number(a.parentContrib) > 0 ? formatAmount(a.parentContrib) : null],
    ['Monthly income', a.monthlyIncome !== '' ? formatAmount(a.monthlyIncome) : null],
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
      <div className="mt-4 pt-4 border-t border-slate-800">
        <p className="text-xs text-slate-500">You may get up to</p>
        <p className="text-2xl font-bold font-display text-white tabular-nums">
          {preview && preview.eligibleAmount > 0 ? formatAmount(preview.eligibleAmount) : '—'}
        </p>
        {!preview && <p className="mt-1 text-xs text-slate-400">Shown once you enter the yearly costs.</p>}
      </div>
    </div>
  );
}

export function ApplyPage({ familyId, initialStudentId = null, editApplication = null, onBack, onSubmitted }) {
  const [familyMembers, setFamilyMembers] = useState(null);
  const [applications, setApplications] = useState([]);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    let ignore = false;
    Promise.all([fetchFamilyMembers(familyId), fetchApplications().catch(() => [])])
      .then(([members, apps]) => {
        if (ignore) return;
        setFamilyMembers(members);
        setApplications(apps);
      })
      .catch((err) => { if (!ignore) setLoadError(err.message || 'We could not load your family.'); });
    return () => { ignore = true; };
  }, [familyId]);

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

  return (
    <ApplyForm
      familyId={familyId}
      familyMembers={familyMembers}
      applications={applications}
      initialStudentId={initialStudentId}
      editApplication={editApplication}
      onBack={onBack}
      onSubmitted={onSubmitted}
    />
  );
}

function ApplyForm({ familyId, familyMembers, applications, initialStudentId, editApplication, onBack, onSubmitted }) {
  // Correcting a returned application uses the same form: the student is fixed and the documents are fixed on the application page
  const editing = Boolean(editApplication);
  const [initial] = useState(() =>
    editApplication
      ? { answers: answersFromApplication(editApplication), step: 1, restored: false }
      : startingPoint(familyId, familyMembers, initialStudentId)
  );
  const stepNumbers = editing ? [1, 2, STEPS.length] : STEPS.map((_, i) => i + 1);
  const nextStep = (n) => (editing && n === 2 ? LAST : n + 1);
  const previousStep = (n) => (editing && n === LAST ? 2 : n - 1);
  const [step, setStep] = useState(initial.step);
  const [a, setA] = useState(initial.answers);
  const [restored, setRestored] = useState(initial.restored);
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [allListed, setAllListed] = useState(false); // "everyone who lives in my home is listed"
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

  useEffect(() => {
    if (touched.current && !editing) saveDraft(familyId, { step, answers: a });
  }, [familyId, step, a, editing]);

  const input = useMemo(() => toEligibilityInput(a), [a]);

  // Live estimate: what the policy allows for the answers so far
  useEffect(() => {
    if (step < 2 || !input.eduLevel || !(input.totalExpenses > 0)) {
      setPreview(null);
      return undefined;
    }
    let ignore = false;
    setPreviewLoading(true);
    const timer = setTimeout(() => {
      checkEligibility(input)
        .then((res) => { if (!ignore) { setPreview(res); setPreviewFailed(false); } })
        .catch(() => { if (!ignore) setPreviewFailed(true); })
        .finally(() => { if (!ignore) setPreviewLoading(false); });
    }, 400);
    return () => { ignore = true; clearTimeout(timer); };
  }, [step, input]);

  const set = (name, value) => {
    touched.current = true;
    setA((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: undefined }));
  };
  const handleChange = (e) => set(e.target.name, e.target.type === 'checkbox' ? e.target.checked : e.target.value);

  const handleLevel = (e) => {
    const level = e.target.value;
    touched.current = true;
    setA((prev) => ({
      ...prev,
      level,
      stream: level === 'graduation' ? prev.stream || '' : '',
      currentStd: level === 'std1to8' || level === 'std9to12' ? '' : prev.currentStd,
      helpType: level === 'pg' ? 'loan' : prev.helpType,
    }));
    setErrors((prev) => ({ ...prev, level: undefined }));
  };

  const college = a.level === 'diploma' || a.level === 'graduation';
  const school = a.level === 'std1to8' || a.level === 'std9to12';
  const showHostel = asksAboutHostel(a);
  const showSpecial = asksAboutSpecialCase(a);
  const maximum = preview?.eligibleAmount ?? 0;
  const needsAmount = preview && (maximum === 0 || a.requestLower);
  const hasConcerns = preview && (!preview.eligible || preview.errors.length > 0);

  // An open application for the same student and kind of support
  const duplicate = applications.some(
    (x) =>
      String(x.StudentID) === a.studentId &&
      (x.Category === 'Education Loan') === (a.helpType === 'loan' || a.level === 'pg') &&
      ['submitted', 'review'].includes(normalizeStatus(x.Status))
  );

  const validate = () => {
    const e = {};
    const between = (v, lo, hi) => v !== '' && Number(v) >= lo && Number(v) <= hi;
    if (step === 1) {
      if (!a.studentId) e.studentId = 'Please choose the student.';
      if (!a.level) e.level = 'Please choose the level of study.';
      if (a.level === 'graduation' && !a.stream) e.stream = 'Please choose the type of course.';
      if (school && !a.currentStd) e.currentStd = 'Please choose the class.';
      if (!a.institution.trim()) e.institution = 'Please enter the school or college name.';
      if (a.lastResultPct !== '' && !between(a.lastResultPct, 0, 100)) e.lastResultPct = 'Please enter a number from 0 to 100.';
    }
    if (step === 2) {
      if (!(Number(a.totalExpenses) > 0)) e.totalExpenses = 'Please enter the total costs for the year, for example 25000.';
      if (a.monthlyIncome === '') e.monthlyIncome = 'Please enter the family’s monthly income. An estimate is fine.';
      if (showHostel && a.awayFromHome && !between(a.hostelMonths, 1, 12)) e.hostelMonths = 'Please enter 1 to 12 months.';
      if (showSpecial && a.isMetro === null) e.isMetro = 'Please choose Yes or No.';
      if (showSpecial && a.ownsProperty === null) e.ownsProperty = 'Please choose Yes or No.';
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
      if (needsAmount) {
        if (!(Number(a.requestedAmount) > 0)) e.requestedAmount = 'Please enter the amount you need.';
        else if (maximum > 0 && Number(a.requestedAmount) > maximum) e.requestedAmount = `This can be at most ${formatAmount(maximum)}.`;
      }
      if (hasConcerns && !understood) e.understood = 'Please tick the box to continue.';
      if (!editing && !allListed) e.allListed = 'Please tick the box to say everyone who lives in your home is listed.';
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
          requestedAmount: needsAmount ? Number(a.requestedAmount) : 0,
          courseName: a.course,
          institutionName: a.institution,
        });
        if (saved?.success) onSubmitted?.(saved.application);
        else setSubmitError(saved?.message || 'We could not save your changes. Please try again.');
        return;
      }
      const res = await submitApplication({
        studentId: Number(a.studentId),
        category: a.helpType === 'loan' ? 'Loan' : 'Scholarship',
        answers: input,
        requestedAmount: needsAmount ? Number(a.requestedAmount) : 0,
        courseName: a.course,
        institutionName: a.institution,
        files: toSend,
        handIn: handIn,
        allListed,
      });
      if (res?.success) {
        clearDraft(familyId);
        onSubmitted?.(res.application);
      } else {
        setSubmitError(res?.message || 'We could not submit your application. Please try again.');
      }
    } catch (err) {
      setSubmitError(err.message || 'We could not submit your application. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const startOver = () => {
    clearDraft(familyId);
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

  const contribution = Math.round(Math.max(Number(a.totalExpenses) - Number(a.otherScholarship || 0), 0) * 0.25);
  const requestLabel = a.helpType === 'loan' || preview?.loanOnly ? 'loan' : 'scholarship';
  const estimateBanner = (
    <div className="sm:col-span-2 lg:hidden rounded-lg bg-brand-950/50 border border-brand-900 px-4 py-3" aria-live="polite">
      {previewFailed ? (
        <p className="text-sm text-slate-300">We could not work out an estimate just now. You can still continue.</p>
      ) : preview ? (
        <p className="text-sm text-slate-200">
          {preview.eligibleAmount > 0 ? (
            <>You may get up to <span className="font-semibold text-white tabular-nums">{formatAmount(preview.eligibleAmount)}</span>.</>
          ) : (
            <>This may not qualify. You will see why on the next step.</>
          )}
        </p>
      ) : (
        <p className="text-sm text-slate-400">
          {previewLoading ? 'Working it out…' : 'Enter the yearly costs and we will show what you may get.'}
        </p>
      )}
    </div>
  );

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
      aside={<Summary a={a} student={student} preview={preview} docs={editing ? null : docCounts} />}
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
                  <option key={m.FamilyMemberID} value={m.FamilyMemberID}>{m.Name} ({m.Relation})</option>
                ))}
              </SelectBox>
            </Field>

            <fieldset className="sm:col-span-2">
              <legend className={labelCls}>What are you applying for?</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  ['scholarship', 'Scholarship', 'Money given to the student. Nothing to pay back.'],
                  ['loan', 'Loan', 'Paid back in monthly instalments over 3 years.'],
                ].map(([value, title, text]) => {
                  const locked = a.level === 'pg' && value === 'scholarship';
                  const selected = (a.level === 'pg' ? 'loan' : a.helpType) === value;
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
                    </label>
                  );
                })}
              </div>
              {a.level === 'pg' && <p className="mt-2 text-xs text-slate-400">Post-graduation courses can only get a loan.</p>}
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
              <Field id="course" label="Course name" optional>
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

            {a.level && a.level !== 'std1to8' && (
              <Field
                id="lastResultPct"
                label="Marks in the last exam, in %"
                optional
                error={errors.lastResultPct}
                hint="Leave this blank if the results are not out yet. 80% or more can mean extra support."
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
          </FormSection>
        </>
      )}

      {step === 2 && (
        <>
          <FormSection title="Costs">
            <Field id="totalExpenses" label="Total costs for the year" error={errors.totalExpenses} hint="Fees, books, transport, uniform, everything for this year.">
              <MoneyInput id="totalExpenses" value={a.totalExpenses} onChange={(v) => set('totalExpenses', v)} error={errors.totalExpenses} hasHint placeholder="25000" />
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
              <MoneyInput id="otherScholarship" value={a.otherScholarship} onChange={(v) => set('otherScholarship', v)} hasHint />
            </Field>

            {college && (
              <Field
                id="parentContrib"
                label="Family’s own contribution"
                optional
                hint={
                  contribution > 0
                    ? `What the family will pay from its own money. The Mandal expects at least a quarter of the costs, about ${formatAmount(contribution)}.`
                    : 'What the family will pay from its own money. The Mandal expects at least a quarter of the costs.'
                }
                action={
                  contribution > 0 && (
                    <button type="button" onClick={() => set('parentContrib', String(contribution))} className="text-xs text-brand-400 hover:text-brand-300 underline cursor-pointer">
                      Use {formatAmount(contribution)}
                    </button>
                  )
                }
              >
                <MoneyInput id="parentContrib" value={a.parentContrib} onChange={(v) => set('parentContrib', v)} hasHint />
              </Field>
            )}

            {showHostel && (
              <div className="sm:col-span-2">
                <p id="away-label" className={labelCls}>Does the student live away from home to study (hostel or paying guest)?</p>
                <div className="sm:max-w-xs">
                  <YesNo name="awayFromHome" value={a.awayFromHome} onChange={(v) => set('awayFromHome', v)} labelledBy="away-label" />
                </div>
                {a.awayFromHome && (
                  <div className="mt-4 sm:max-w-xs">
                    <Field id="hostelMonths" label="For how many months?" error={errors.hostelMonths} hint="The Mandal adds ₹1,500 for each month.">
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
                  </div>
                )}
              </div>
            )}
          </FormSection>

          <FormSection title="Family income" description="This is used to check for extra support for families with lower income. Only the Mandal office sees it.">
            <Field
              id="monthlyIncome"
              label="Family’s total monthly income"
              error={errors.monthlyIncome}
              hint={
                householdMonthlyIncome(familyMembers, Number(a.studentId)) !== ''
                  ? 'Everyone in the household who earns. We started from your Family Hub, so please check it.'
                  : 'Everyone in the household who earns. An estimate is fine.'
              }
              wide={!showSpecial}
            >
              <MoneyInput id="monthlyIncome" value={a.monthlyIncome} onChange={(v) => set('monthlyIncome', v)} error={errors.monthlyIncome} hasHint placeholder="30000" />
            </Field>

            {showSpecial && (
              <>
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5 rounded-lg border border-slate-800 p-4">
                  <div>
                    <p id="isMetro-label" className={labelCls}>Does the family live in a big city (like Mumbai, Surat or Ahmedabad)?</p>
                    <div id="isMetro" tabIndex={-1}>
                      <YesNo name="isMetro" value={a.isMetro} onChange={(v) => set('isMetro', v)} labelledBy="isMetro-label" error={errors.isMetro} />
                    </div>
                    {errors.isMetro && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.isMetro}</p>}
                  </div>
                  <div>
                    <p id="ownsProperty-label" className={labelCls}>Does the family own a house or a four-wheeler?</p>
                    <div id="ownsProperty" tabIndex={-1}>
                      <YesNo name="ownsProperty" value={a.ownsProperty} onChange={(v) => set('ownsProperty', v)} labelledBy="ownsProperty-label" error={errors.ownsProperty} />
                    </div>
                    {errors.ownsProperty && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.ownsProperty}</p>}
                  </div>
                  <p className="sm:col-span-2 text-xs text-slate-400">These two questions decide if extra support is possible for lower-income families.</p>
                </div>
              </>
            )}
            {estimateBanner}
          </FormSection>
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
              <div className="sm:col-span-2 rounded-lg bg-brand-950/50 border border-brand-900 px-5 py-4">
                {preview.eligibleAmount > 0 ? (
                  <>
                    <p className="text-sm text-slate-300">You may get up to</p>
                    <p className="text-3xl font-bold font-display text-white tabular-nums">{formatAmount(preview.eligibleAmount)}</p>
                    {!needsAmount && (
                      <p className="mt-1 text-sm text-slate-300">
                        We will request this {requestLabel} for you.{' '}
                        <button type="button" onClick={() => set('requestLower', true)} className="text-brand-400 hover:text-brand-300 underline cursor-pointer">
                          Ask for less
                        </button>
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-slate-200">
                    Based on these answers, this may not qualify. You can still apply and the committee will decide.
                  </p>
                )}
              </div>

              {needsAmount && (
                <Field
                  id="requestedAmount"
                  label="How much do you need?"
                  error={errors.requestedAmount}
                  hint={maximum > 0 ? `Up to ${formatAmount(maximum)}.` : undefined}
                  wide
                >
                  <div className="sm:max-w-xs">
                    <MoneyInput id="requestedAmount" value={a.requestedAmount} onChange={(v) => set('requestedAmount', v)} error={errors.requestedAmount} hasHint={maximum > 0} />
                  </div>
                </Field>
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

              {preview.emi && (
                <p className="sm:col-span-2 text-sm text-slate-300">
                  Loan repayment would be about <span className="font-medium text-white tabular-nums">{formatAmount(preview.emi.emi)}</span> a month
                  for {preview.emi.totalMonths} months, starting after the course or when the student starts earning.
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
              <div className="sm:col-span-2 rounded-lg border border-brand-900 bg-brand-950/40 px-4 py-3 text-sm text-slate-200">
                <p className="font-medium text-white">{editing ? 'Please check your changes.' : 'Please check everything before you submit.'}</p>
                <p className="mt-1 text-slate-300">
                  {editing
                    ? 'Your changes are saved to the application. After that, check the documents and send the application in again.'
                    : 'Once you submit, the application is sent to the office and cannot be changed. If the office needs something fixed, it will send the application back to you.'}
                </p>
              </div>

              <details className="sm:col-span-2 text-sm text-slate-300">
                <summary className="cursor-pointer text-slate-200 hover:text-white">How this was worked out</summary>
                <ul className="mt-2 flex flex-col gap-1.5 text-slate-400 list-disc pl-5">
                  {preview.info.map((line) => <li key={line}>{line}</li>)}
                </ul>
                <p className="mt-2 text-xs text-slate-500">Based on the Mandal’s Education Scholarship & Loan Policy 2023-24.</p>
              </details>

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
                      <span className="block text-xs text-slate-400">Check the Family Hub if you are not sure. You can add anyone who is missing before you send this.</span>
                    </span>
                  </label>
                  {errors.allListed && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.allListed}</p>}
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
