// src/utils/apply.js — Helpers for the application form

export const LEVELS = [
  { value: 'std1to8', label: 'School, Std 1 to 8' },
  { value: 'std9to12', label: 'School, Std 9 to 12' },
  { value: 'diploma', label: 'Diploma, ITI or vocational' },
  { value: 'graduation', label: 'Graduation (degree course)' },
  { value: 'pg', label: 'Post-graduation or professional (MA, MSc, MBA, MD…)' },
];

// Highest monthly family income at which the Mandal's "special case" rule can apply (Policy 2023-24, Rule 14).
// Above this, the city and property questions make no difference, so the form doesn't ask them.
export const LOW_INCOME_LIMIT = 75000;
export const LOW_INCOME_LIMIT_OTHER = 50000;

export function classOptions(level) {
  const [from, to] = level === 'std1to8' ? [1, 8] : [9, 12];
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

// Guess the level of study from what is already recorded for the student
export function guessLevel(member) {
  const text = `${member.Education || ''} ${member.SchoolCollege || ''}`;
  const classMatch = text.match(/(?:class|std\.?|standard|grade)\s*(\d{1,2})/i);
  const science = /tech|engineer|\bb\.?e\b|science|\bb\.?sc\b|bca|mbbs|pharm|medical|arch|\bit\b/i.test(text)
    || ['Science', 'Engineering', 'Medical', 'Pharmacy', 'Computer science or IT'].includes(member.Stream); // the faculty on the Family Hub

  let level = '';
  let currentStd = '';
  // The level on the Family Hub ("11th Std", "Graduation - 2nd year") says it directly
  const saved = member.EducationLevel || '';
  const savedStd = /^(\d{1,2})(?:st|nd|rd|th) Std$/.exec(saved);
  if (savedStd && +savedStd[1] >= 1 && +savedStd[1] <= 12) {
    level = +savedStd[1] <= 8 ? 'std1to8' : 'std9to12';
    currentStd = savedStd[1];
  } else if (/^Diploma/.test(saved)) {
    level = 'diploma';
  } else if (/^(Masters|Doctorate)/.test(saved)) {
    level = 'pg';
  } else if (/^Graduation/.test(saved)) {
    level = 'graduation';
  } else if (classMatch) {
    const n = Number(classMatch[1]);
    if (n >= 1 && n <= 12) {
      level = n <= 8 ? 'std1to8' : 'std9to12';
      currentStd = String(n);
    }
  } else if (/diploma|\biti\b|vocational/i.test(text)) {
    level = 'diploma';
  } else if (/m\.?tech|mba|m\.?sc|m\.?com|\bm\.?a\b|llm|\bmd\b|ph\.?d|post.?grad|master/i.test(text)) {
    level = 'pg';
  } else if (/b\.?tech|\bb\.?e\b|b\.?com|b\.?sc|bca|bba|\bb\.?a\b|llb|mbbs|pharm|b\.?arch|b\.?des|degree|graduat/i.test(text)) {
    level = 'graduation';
  }
  return { level, stream: level === 'graduation' ? (science ? 'science' : 'commerce') : '', currentStd };
}

// Whether the form asks the "lives away from home" question
export function asksAboutHostel(a) {
  return a.level !== '' && (a.level !== 'std1to8' || Number(a.currentStd) >= 7);
}

// The father's, mother's and other monthly income added up ('' until the father's is given)
export function totalMonthlyIncome(a) {
  if (a.fatherIncome === '' || a.fatherIncome === undefined) return '';
  return (Number(a.fatherIncome) || 0) + (Number(a.motherIncome) || 0) + (Number(a.otherIncome) || 0);
}

// Whether the form asks which kind of city the family lives in. The policy says "below" the limit, so strictly less.
// The metro limit is the higher one, so the city question is asked up to that limit.
export function asksAboutSpecialCase(a) {
  const total = totalMonthlyIncome(a);
  return total !== '' && total < LOW_INCOME_LIMIT;
}

// Whether the form asks the Rule 14 property/farming questions. Once the city is known, the policy's lower limit
// applies outside metro/major cities, so families there above that limit are not asked (less collected).
export function asksAboutProperty(a) {
  const total = totalMonthlyIncome(a);
  if (total === '') return false;
  if (a.isMetro === true) return total < LOW_INCOME_LIMIT;
  if (a.isMetro === false) return total < LOW_INCOME_LIMIT_OTHER;
  return false;
}

// Whether the parent's 25% minimum contribution applies (Diploma, Graduation and PG under the policy)
export function asksAboutParentContrib(a) {
  return a.level === 'diploma' || a.level === 'graduation' || a.level === 'pg';
}

// Turn the form answers into what the eligibility rules expect
export function toEligibilityInput(a) {
  const n = (v) => Number(v) || 0;
  const special = asksAboutSpecialCase(a);
  const away = asksAboutHostel(a) && a.awayFromHome === true;
  const school = a.level === 'std1to8' || a.level === 'std9to12';
  const college = a.level === 'diploma' || a.level === 'graduation';
  const threeYears = [a.last3Year1, a.last3Year2, a.last3Year3];
  const hasThreeYears = threeYears.every((v) => v !== '' && v !== undefined && v !== null);
  const splitProperty = ['ownsFourWheeler', 'ownsHouseProperty', 'bigAgriculture']
    .every((k) => a[k] === true || a[k] === false);
  // Only send the Rule 14 answers when the policy asks for them (income within the limit for that kind of city).
  const property = asksAboutProperty(a)
    ? (splitProperty
        ? { ownsFourWheeler: a.ownsFourWheeler, ownsHouseProperty: a.ownsHouseProperty, bigAgriculture: a.bigAgriculture }
        : typeof a.ownsProperty === 'boolean' ? { ownsProperty: a.ownsProperty } : {})
    : (typeof a.ownsProperty === 'boolean' && !splitProperty ? { ownsProperty: a.ownsProperty } : {});
  return {
    eduLevel: a.level,
    stream: a.level === 'graduation' ? a.stream : 'commerce',
    currentStd: school ? n(a.currentStd) : 0,
    lastResultPct: a.level === 'std1to8' ? 0 : n(a.lastResultPct),
    last3YearPcts: hasThreeYears ? threeYears.map((v) => n(v)) : [],
    promoted_atkt: college && a.pendingSubjects,
    totalExpenses: n(a.totalExpenses),
    eligibleExpenses: school ? (a.helpType === 'loan' && a.eligibleExpenses === '' ? '' : n(a.eligibleExpenses)) : 0,
    parentContrib: asksAboutParentContrib(a) ? (a.helpType === 'loan' && a.parentContrib === '' ? '' : n(a.parentContrib)) : 0,
    otherScholarship: a.helpType === 'loan' && a.otherScholarship === '' ? '' : n(a.otherScholarship),
    studyingRemote: away,
    hostelMonths: away ? (a.helpType === 'loan' && a.hostelMonths === '' ? '' : n(a.hostelMonths)) : 0,
    hostelMonthlyCost: away ? (a.helpType === 'loan' && a.hostelMonthlyCost === '' ? '' : n(a.hostelMonthlyCost)) : 0,
    feesPaid: a.helpType === 'loan' ? a.feesPaid : a.feesPaid === true,
    feePaymentDate: a.feesPaid === true ? a.feePaymentDate || '' : '',
    termAhead: a.termAhead === true,
    fatherMonthlyIncome: a.helpType === 'loan' && a.fatherIncome === '' ? '' : n(a.fatherIncome),
    motherMonthlyIncome: a.helpType === 'loan' && a.motherIncome === '' ? '' : n(a.motherIncome),
    otherMonthlyIncome: a.helpType === 'loan' && a.otherIncome === '' ? '' : n(a.otherIncome),
    ...(special && typeof a.isMetro === 'boolean' ? { isMetroCity: a.isMetro } : {}),
    ...property,
    appType: a.helpType === 'loan' ? 'Loan' : 'Scholarship',
    // The other answers from the original form (spec section 5.3)
    board: a.board || '',
    courseYears: a.level && a.level !== 'std1to8' && a.level !== 'std9to12' ? n(a.courseYears) : 0,
    achievements: a.achievements || '',
    tuitionFees: a.helpType === 'loan' && a.tuitionFees === '' ? '' : n(a.tuitionFees),
    reason: asksWhy(a) ? a.reason || '' : '',
    fatherOccupation: a.fatherOccupation || '',
    motherOccupation: a.motherOccupation || '',
    dependents: a.helpType === 'loan' || a.level === 'pg' ? (a.helpType === 'loan' && a.dependents === '' ? '' : n(a.dependents)) : 0,
    siblingsInCollege: a.helpType === 'loan' || a.level === 'pg' ? (a.helpType === 'loan' && a.siblingsInCollege === '' ? '' : n(a.siblingsInCollege)) : 0,
    studentMobile: a.studentMobile || '',
    resultStatus: a.level && a.level !== 'std1to8' ? a.resultStatus || '' : '',
    streamDetail: a.streamDetail || '',
    bpmYears: n(a.bpmYears),
  };
}

// "How will this scholarship help?" is asked for a scholarship only (post-graduation is loan only)
export function asksWhy(a) {
  return a.helpType !== 'loan' && a.level !== 'pg';
}

// The form answers for an application that is being corrected (the opposite of toEligibilityInput)
export function answersFromApplication(app) {
  const x = app.Details?.answers || {};
  const text = (v) => (v && Number(v) ? String(v) : v === 0 || v === '0' ? '0' : '');
  const three = Array.isArray(x.last3YearPcts) ? x.last3YearPcts : [];
  const splitAnswered = typeof x.ownsFourWheeler === 'boolean' || typeof x.ownsHouseProperty === 'boolean' || typeof x.bigAgriculture === 'boolean';
  const legacy = typeof x.ownsProperty === 'boolean' ? x.ownsProperty : null;
  return {
    studentId: String(app.StudentID ?? ''),
    helpType: app.Category === 'Education Loan' ? 'loan' : 'scholarship',
    level: x.eduLevel || '',
    stream: x.eduLevel === 'graduation' ? x.stream || '' : '',
    currentStd: text(x.currentStd),
    institution: app.InstitutionName || '',
    course: app.CourseName || '',
    lastResultPct: text(x.lastResultPct),
    last3Year1: text(three[0]),
    last3Year2: text(three[1]),
    last3Year3: text(three[2]),
    pendingSubjects: Boolean(x.promoted_atkt),
    totalExpenses: text(x.totalExpenses),
    eligibleExpenses: text(x.eligibleExpenses),
    otherScholarship: text(x.otherScholarship),
    parentContrib: text(x.parentContrib),
    awayFromHome: Boolean(x.studyingRemote),
    hostelMonths: text(x.hostelMonths) || '10',
    hostelMonthlyCost: text(x.hostelMonthlyCost),
    feesPaid: typeof x.feesPaid === 'boolean' ? x.feesPaid : null,
    feePaymentDate: x.feePaymentDate || '',
    termAhead: Boolean(x.termAhead),
    fatherIncome: text(x.fatherMonthlyIncome) || '0',
    motherIncome: text(x.motherMonthlyIncome),
    otherIncome: text(x.otherMonthlyIncome),
    fatherOccupation: x.fatherOccupation || '',
    motherOccupation: x.motherOccupation || '',
    board: x.board || '',
    courseYears: text(x.courseYears),
    achievements: x.achievements || '',
    tuitionFees: text(x.tuitionFees),
    reason: x.reason || '',
    dependents: text(x.dependents),
    siblingsInCollege: text(x.siblingsInCollege),
    studentMobile: x.studentMobile || '',
    resultStatus: x.resultStatus || '',
    streamDetail: x.streamDetail || '',
    bpmYears: text(x.bpmYears),
    isMetro: Boolean(x.isMetroCity),
    ownsFourWheeler: splitAnswered ? (typeof x.ownsFourWheeler === 'boolean' ? x.ownsFourWheeler : null) : legacy,
    ownsHouseProperty: splitAnswered ? (typeof x.ownsHouseProperty === 'boolean' ? x.ownsHouseProperty : null) : legacy,
    bigAgriculture: splitAnswered ? (typeof x.bigAgriculture === 'boolean' ? x.bigAgriculture : null) : legacy,
    ownsProperty: legacy,
    requestedAmount: text(app.AmountRequested),
  };
}
