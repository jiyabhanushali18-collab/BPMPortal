// routes/eligibility.js — Bharapar Policy 2023-24 eligibility and amount rules
const express = require('express');
const router  = express.Router();
const { serverError } = require('../serverError');
const { isoDay } = require('../csv'); // the date in India
// The same occupations and boards as the family form (routes/family.js)
const OCCUPATIONS = [
  'Student', 'Salaried job', 'Business', 'Farming', 'Daily wage or labour', 'Homemaker', 'Retired', 'Not working',
  // the rest of the original form's list
  'Retail shop or kirana', 'Wholesale trading', 'IT or software', 'Doctor', 'Engineer', 'Chartered accountant or finance',
  'Lawyer', 'Teacher or professor', 'Hotel, restaurant or catering', 'Government service', 'Self-employed', 'Construction work',
  'Driver or transport', 'Artisan or craftsman', 'Police, military or security', 'Priest or religious work', 'Other',
];
const BOARDS = [
  'SSC / HSC (Maharashtra State Board)', 'GSEB (Gujarat State Board)', 'CBSE', 'ICSE / ISC', 'IB', 'NIOS',
  'Mumbai University', 'Gujarat University', 'Savitribai Phule Pune University', 'GTU', 'Other university', 'Other',
];

const POLICY = {
  std1to8:   { maxGrant: 20000 },
  std9to12:  { maxGrant: 30000, specialGrant: 75000 },
  hostelPerMonth: 1500,          // Rule 7A(iii): ₹1,500 or actual, whichever is lower
  hostelMinStd: 7,
  parentMinContrib: 0.25,        // Rule 7B(i): 25% of total educational expenses
  gradCommerceArts: 50000,
  gradScience: 100000,
  gradSpecialMultiplier: 1.5,    // Rule 7B(iii): above 80% in all of the last three years + special case → 50% more
  specialResultThreshold: 80,    // the policy says "above 80%": strictly more than 80
  feeDeadlineDays: 15,           // Rule 4
  pgMaxLoan: 200000,             // Rule 7C
  specialCaseMetroIncome: 75000,
  specialCaseOtherIncome: 50000,
  loanOnlyMinIncomePA: 2000000,
  loanOnlyExpenseThreshold: 500000,
  loanEMIPerLakh: 3000,          // Rule 16
  loanRepayYears: 3,
  bpmMembershipMinYears: 2,      // Rule 1: parent must have been a Mandal member for at least 2 years
  // The checklist in the rulebook, section 13 (owner, 16 Dec 2026: follow the rulebook). Bank account details are also
  // asked at school levels: the money is paid by bank transfer (from the original form, spec §9.6).
  docs: {
    std1to8:   ['Aadhaar Card (Student)','School Fees Receipt','Income Certificate','Bank Account Details (Student / Parent)','BPM Membership Certificate'],
    std9to12:  ['Aadhaar Card (Student)','Aadhaar Card (Father & Mother)','Last 3 Year Marksheets','School Fees Receipt','Income Certificate','Bank Account Details (Student / Parent)','BPM Membership Certificate','Passport Photos x4'],
    graduation:['Aadhaar Card (Student)','Aadhaar Card (Father & Mother)','Last 3 Year Marksheets','College Fees Receipt','College Admission Letter / Bonafide','Fee Structure Letter','Income Certificate','Bank Account Details (Student / Parent)','Bank Statement (6 months)','BPM Membership Certificate','Passport Photos x4','Parent Contribution Declaration'],
    pg:        ['Aadhaar Card (Student)','Aadhaar Card (Father & Mother)','Last 3 Year Marksheets','College Fees Receipt','College Admission Letter / Bonafide','Fee Structure Letter','Income Certificate','Bank Account Details (Student / Parent)','Bank Statement (6 months)','BPM Membership Certificate','Passport Photos x4','Parent Contribution Declaration','Post-dated Cheques (36)'],
  }
};

// Some documents are handed to the office in person rather than uploaded
const isInPerson = (name) => /post-dated cheque|passport photo/i.test(name);

const HOSTEL_RECEIPT = 'Hostel / Accommodation Receipt';
// Policy 2023-24, Std 9 to 12: private tuition fees are an eligible cost, and proof is needed when they are paid
const TUITION_RECEIPT = 'Private Tuition Receipts';

// Keep only the answers the rules use, with safe types and sizes.
// The extra answers from the original form (spec §5.3) are kept too; the rules do not use them.
const LEVELS = ['std1to8', 'std9to12', 'diploma', 'graduation', 'pg'];
const num = (v, max = 1e9) => Math.min(Math.max(Number(v) || 0, 0), max);
const words = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const oneOf = (v, list) => (list.includes(v) ? v : '');

// A date typed as YYYY-MM-DD, kept only when it is a real calendar date
function isoDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v === 'string' ? v : '');
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
}

// Rule 4: no application after 15 days of paying the fees. Returns a message, or '' when fine.
// The 15 days run up to the day the application was first sent (`sentOn`), not to today: a family that applied in time
// stays in time while the office reviews it and sends it back for corrections. A brand-new application counts to today.
// Fees paid after it was sent (the rulebook prefers applying first) are fine. A date in the future is checked against today.
const dayOf = (d) => Date.parse(isoDay(d)); // the day in India, not in UTC
function feeDeadlineError(input, now = new Date(), sentOn = null) {
  if (!input || input.feesPaid !== true) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.feePaymentDate || '');
  if (!m) return 'Please enter the date the fees were paid, or choose No if they are not paid yet.';
  const paid = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const today = dayOf(now);
  if (paid > today) return 'The date the fees were paid cannot be in the future.';
  const sent = sentOn && !Number.isNaN(new Date(sentOn).getTime()) ? Math.min(dayOf(new Date(sentOn)), today) : today;
  const days = Math.floor((sent - paid) / 86400000);
  if (days > POLICY.feeDeadlineDays) {
    return `Rule 4: No application can be accepted after ${POLICY.feeDeadlineDays} days of paying the fees. The fees were paid on ${input.feePaymentDate}.`;
  }
  return '';
}

function cleanInput(raw = {}) {
  // Rule 14's three policy conditions are used only when all three are answered; an older client's single
  // "owns house or four-wheeler" answer still works.
  const hasSplitProperty = [raw.ownsFourWheeler, raw.ownsHouseProperty, raw.bigAgriculture]
    .every((v) => typeof v === 'boolean');
  // A cleaned result carries propertyAnswered, so cleaning it again must not turn the default ownsProperty:false
  // into an apparent answer (checkPolicy is called on already-cleaned input when an application is submitted).
  const legacyProperty = typeof raw.ownsProperty === 'boolean' && raw.propertyAnswered !== false;
  const propertyAnswered = hasSplitProperty || legacyProperty;
  const feesPaid = raw.feesPaid === true;
  const date = feesPaid ? isoDate(raw.feePaymentDate) : '';
  return {
    board: oneOf(raw.board, BOARDS),
    // From the original form, optional except parent Mandal membership years (Rule 1) and the policy fields checked below.
    // The Aadhaar number is never asked: families upload the Aadhaar card instead (owner, 22 Nov 2026).
    studentMobile: /^[6-9]\d{9}$/.test(String(raw.studentMobile || '')) ? String(raw.studentMobile) : '',
    resultStatus: oneOf(raw.resultStatus, ['known', 'awaited', 'first']),
    streamDetail: words(raw.streamDetail, 100),
    bpmYears: Math.round(num(raw.bpmYears, 99)),
    courseYears: Math.round(num(raw.courseYears, 6)),
    achievements: words(raw.achievements, 300),
    tuitionFees: num(raw.tuitionFees),
    eligibleExpenses: num(raw.eligibleExpenses), // school fees / bus / uniform (and tuition for Std 9–12)
    reason: words(raw.reason, 1000),
    fatherOccupation: oneOf(raw.fatherOccupation, OCCUPATIONS),
    motherOccupation: oneOf(raw.motherOccupation, OCCUPATIONS),
    dependents: Math.round(num(raw.dependents, 30)),
    siblingsInCollege: Math.round(num(raw.siblingsInCollege, 20)),
    eduLevel: LEVELS.includes(raw.eduLevel) ? raw.eduLevel : '',
    stream: raw.stream === 'science' ? 'science' : 'commerce',
    currentStd: Math.round(num(raw.currentStd, 12)),
    lastResultPct: num(raw.lastResultPct, 100),
    // Rule 7A(iv) / 7B(iii): the last three years' results, needed for an enhanced grant
    last3YearPcts: Array.isArray(raw.last3YearPcts)
      ? raw.last3YearPcts.slice(0, 3).map((v) => num(v, 100))
      : [],
    promoted_atkt: !!raw.promoted_atkt,
    totalExpenses: num(raw.totalExpenses),
    parentContrib: num(raw.parentContrib),
    otherScholarship: num(raw.otherScholarship),
    requestedAmount: num(raw.requestedAmount),
    hostelMonths: Math.round(num(raw.hostelMonths, 12)),
    hostelMonthlyCost: num(raw.hostelMonthlyCost),
    studyingRemote: !!raw.studyingRemote,
    feesPaid,
    feePaymentDate: date,
    termAhead: raw.termAhead === true,
    fatherMonthlyIncome: num(raw.fatherMonthlyIncome),
    motherMonthlyIncome: num(raw.motherMonthlyIncome),
    otherMonthlyIncome: num(raw.otherMonthlyIncome),
    isMetroCity: !!raw.isMetroCity,
    ownsProperty: legacyProperty ? raw.ownsProperty : false,
    // Rule 14 split into the policy's three conditions; null when an older client sent only ownsProperty
    ownsFourWheeler: hasSplitProperty ? raw.ownsFourWheeler : null,
    ownsHouseProperty: hasSplitProperty ? raw.ownsHouseProperty : null,
    bigAgriculture: hasSplitProperty ? raw.bigAgriculture : null,
    propertyAnswered,
    appType: raw.appType === 'Loan' ? 'Loan' : 'Scholarship',
  };
}

// Works out what the Mandal's policy allows. Used by the form and again when an application is submitted.
// `options.sentOn`: the day the application was first sent, when it is being corrected (Rule 4 counts to that day)
function checkPolicy(raw, options = {}) {
    const {
      eduLevel, stream, currentStd, lastResultPct, last3YearPcts, promoted_atkt, bpmYears,
      totalExpenses, parentContrib, otherScholarship, requestedAmount, tuitionFees, eligibleExpenses,
      hostelMonths, hostelMonthlyCost, studyingRemote,
      fatherMonthlyIncome, motherMonthlyIncome, otherMonthlyIncome,
      feesPaid, feePaymentDate, termAhead,
      isMetroCity, ownsProperty, ownsFourWheeler, ownsHouseProperty, bigAgriculture, propertyAnswered, appType,
    } = cleanInput(raw);

    const errors = [], warnings = [], info = [], rules = [];

    const totalMonthlyIncome = (+fatherMonthlyIncome||0) + (+motherMonthlyIncome||0) + (+otherMonthlyIncome||0);
    const totalAnnualIncome  = totalMonthlyIncome * 12;
    const totalExp   = +totalExpenses    || 0;
    const parentC    = +parentContrib    || 0;
    const otherSchol = +otherScholarship || 0;
    const lastPct    = +lastResultPct    || 0;
    const hostelMo   = +hostelMonths     || 0;
    const hostelCost = +hostelMonthlyCost || 0;
    const isAtkt     = !!promoted_atkt;
    const bpmY       = +bpmYears          || 0;
    const reqAmt     = +requestedAmount  || 0;
    const stdNum     = parseInt(currentStd) || 0;
    const school     = eduLevel === 'std1to8' || eduLevel === 'std9to12';
    // Rule 7A(iv) / 7B(iii): the policy says "above 80%", so all of the last three years must be strictly more than 80
    const hasThreeYear80 = Array.isArray(last3YearPcts) && last3YearPcts.length === 3
      && last3YearPcts.every((v) => Number(v) > POLICY.specialResultThreshold);

    // ══════════════════════════════════════════════════════════
    // STEP 1: Validations (Rules that can block the application)
    // ══════════════════════════════════════════════════════════

    // Rule 1: a parent must have been a member of Bharapar Pragati Mandal for at least 2 years.
    if (bpmY < POLICY.bpmMembershipMinYears) {
      errors.push(`Rule 1: A parent must have been a member of Bharapar Pragati Mandal for at least ${POLICY.bpmMembershipMinYears} years. Please enter how many years the parent has been a member.`);
    } else {
      info.push(`✅ Rule 1: Parent has been a Mandal member for ${bpmY} years (at least ${POLICY.bpmMembershipMinYears} years). The office checks the membership certificate.`);
    }

    // Rule 4 and Rule 5: 15-day deadline after fee payment, and current/coming term only
    if (!termAhead) {
      errors.push('Rule 5: Applications can be made only for the current or a coming term or semester, not for one that has already finished.');
    }
    const feeError = feeDeadlineError({ feesPaid, feePaymentDate }, new Date(), options.sentOn || null);
    if (feeError) errors.push(feeError);

    // Rule 7B(iv): ATKT
    if (isAtkt && (eduLevel === 'graduation' || eduLevel === 'diploma')) {
      warnings.push('Promoted with pending subjects (ATKT): the Education Committee may reject this application (Rule 7B(iv)).');
    }

    // Rule 14: Special case — monthly income "below" ₹75,000 (metro) or ₹50,000 (other), strictly less than the
    // limit, and at least one of the three policy conditions
    const incomeWithinLimit = isMetroCity
      ? totalMonthlyIncome < POLICY.specialCaseMetroIncome
      : totalMonthlyIncome < POLICY.specialCaseOtherIncome;
    const splitProperty = ownsFourWheeler !== null;
    const propertyCondition = !propertyAnswered
      ? false
      : splitProperty
        ? (!ownsFourWheeler || !ownsHouseProperty || !bigAgriculture)
        : !ownsProperty; // older clients sent one combined "owns house or four-wheeler" answer
    const isSpecialCase = incomeWithinLimit && propertyCondition;
    if (incomeWithinLimit && !propertyAnswered) {
      errors.push('Rule 14: Please say whether the family owns a four-wheeler, owns a house or immovable property in the city, or carries on large-scale farming.');
    }
    if (isSpecialCase) {
      info.push('Rule 14: Special case — monthly income within the limit, and one of the policy property/farming conditions applies. Enhanced limits may apply.');
    }

    // Rule 15: a high income means no scholarship when the costs are up to ₹5 lakh (a loan is still possible); above
    // that the committee decides. The loan choice is open to every level in this case (Rule 15; owner, 17 Dec 2026).
    const isHighIncome = totalAnnualIncome > POLICY.loanOnlyMinIncomePA;
    const rule15LoanOnly = isHighIncome && totalExp <= POLICY.loanOnlyExpenseThreshold;
    const noScholarship = rule15LoanOnly && appType !== 'Loan';
    if (noScholarship) {
      errors.push(`Rule 15: Your family’s yearly income (₹${totalAnnualIncome.toLocaleString('en-IN')}) is more than ₹20 lakh, so a scholarship is not possible under the rules. A loan may be.`);
    } else if (isHighIncome && appType !== 'Loan') {
      warnings.push(`Rule 15: Your family’s yearly income (₹${totalAnnualIncome.toLocaleString('en-IN')}) is more than ₹20 lakh. You can still apply for a scholarship, and the Education Committee decides.`);
    }
    if (rule15LoanOnly && appType === 'Loan') {
      info.push('Rule 15: Family income is above ₹20 lakh and the yearly costs are up to ₹5 lakh, so a loan may be granted at any study level.');
    }

    // ══════════════════════════════════════════════════════════
    // STEP 2: Calculate net expense the applicant needs covered
    // For school levels only school fees, bus and uniform (and private tuition for Std 9–12) count.
    // NET = Countable Expenses − Parent's Own Contribution − Other Scholarships
    // ══════════════════════════════════════════════════════════
    if (school && !(+eligibleExpenses > 0)) {
      errors.push('Rule 7A: Please enter the school fees, bus and uniform costs that count for a scholarship (and private tuition for Std 9–12).');
    } else if (school && +eligibleExpenses > totalExp) {
      errors.push('Rule 7A: The school fees, bus and uniform costs (with tuition for Std 9–12) cannot be more than the total costs.');
    }
    const countableExpenses = school ? Math.min(totalExp, +eligibleExpenses || 0) : totalExp;
    const netExpenses = Math.max(0, countableExpenses - parentC - otherSchol);
    rules.push({ rule:'Rule 11', desc:'Other scholarships and amounts deducted from eligible expenses' });
    if (otherSchol > 0) {
      info.push(`Rule 11: Other scholarship/amount ₹${otherSchol.toLocaleString('en-IN')} deducted. Net expense = ₹${netExpenses.toLocaleString('en-IN')}`);
    }

    // Rule 7B(i): parents contribute at least 25% of total educational expenses, including expenses not counted for the
    // scholarship, from their own funds. Applies to Diploma, Graduation and PG (Rule 7C). In a special case as specified
    // under Rule 14, the Education Committee may let the family off it, wherever they live (policy document; the rulebook's
    // "outside the big cities only" restriction is not in the policy).
    const requiresParent = eduLevel === 'diploma' || eduLevel === 'graduation' || eduLevel === 'pg';
    const requiredParentContrib = Math.ceil(totalExp * POLICY.parentMinContrib);
    const mayBeWaived = isSpecialCase;
    if (requiresParent && totalExp > 0) {
      if (parentC < requiredParentContrib && !mayBeWaived) {
        errors.push(`Rule 7B(i): Parent must contribute ≥ 25% of total educational expenses ₹${totalExp.toLocaleString('en-IN')} = ₹${requiredParentContrib.toLocaleString('en-IN')}. Provided: ₹${parentC.toLocaleString('en-IN')}.`);
      } else if (parentC < requiredParentContrib) {
        warnings.push(`Rule 14: The parent’s share is less than 25% of total educational expenses ₹${totalExp.toLocaleString('en-IN')} (₹${requiredParentContrib.toLocaleString('en-IN')}). The Education Committee may let you off it, but it decides.`);
      } else {
        info.push(`✅ Rule 7B(i): Parent contribution ₹${parentC.toLocaleString('en-IN')} (≥ 25% of total educational expenses ₹${totalExp.toLocaleString('en-IN')})`);
      }
    }
    // Rule 8: the parent's share must be the family's own money
    if (parentC > 0 && otherSchol > 0) {
      warnings.push('Rule 8: Parent contribution must be from own funds — not from other scholarships, seva samaj or community funds.');
    }

    // ══════════════════════════════════════════════════════════
    // STEP 3: Hostel allowance (Rule 7A(iii)) — ₹1,500 or actual per month, whichever is lower
    // ══════════════════════════════════════════════════════════
    let hostelAmt = 0, hostelRate = 0;
    if (studyingRemote && hostelMo > 0 && (stdNum >= POLICY.hostelMinStd || eduLevel !== 'std1to8')) {
      if (!(hostelCost > 0)) {
        errors.push('Rule 7A(iii): Please enter the actual hostel or accommodation cost each month.');
        hostelRate = POLICY.hostelPerMonth; // show the maximum allowance in the preview; submission is refused until the cost is given
      } else {
        hostelRate = Math.min(POLICY.hostelPerMonth, hostelCost);
      }
      hostelAmt = hostelRate * hostelMo;
      info.push(`✅ Rule 7A(iii): Hostel allowance ₹${hostelRate.toLocaleString('en-IN')}/mo (up to ₹1,500 or actual if lower) × ${hostelMo} mo = ₹${hostelAmt.toLocaleString('en-IN')}`);
    }

    // ══════════════════════════════════════════════════════════
    // STEP 4: Policy band grant limit
    // ══════════════════════════════════════════════════════════
    let baseGrant = 0, specialGrant = 0, loanOnly = false, loanMax = 0;
    let docCategory = 'pg';

    if (eduLevel === 'std1to8') {
      baseGrant = POLICY.std1to8.maxGrant;
      docCategory = 'std1to8';
      info.push(`Std 1–8: Max ₹${baseGrant.toLocaleString('en-IN')}/AY. Eligible: school fees, bus, uniform.`);

    } else if (eduLevel === 'std9to12') {
      baseGrant = POLICY.std9to12.maxGrant;
      docCategory = 'std9to12';
      // Rule 7A(iv): Std 10 to 12, very strong results in all of the last three years, and a special case
      if (stdNum >= 10 && stdNum <= 12 && hasThreeYear80 && isSpecialCase) {
        specialGrant = POLICY.std9to12.specialGrant;
        info.push(`🌟 Rule 7A(iv): Std ${stdNum}, last three years above ${POLICY.specialResultThreshold}% + special case → enhanced limit ₹${specialGrant.toLocaleString('en-IN')}`);
      }
      info.push(`Std 9–12: Base max ₹${baseGrant.toLocaleString('en-IN')}/AY. Eligible: school fees, bus, uniform, private tuition.`);

    } else if (eduLevel === 'diploma' || eduLevel === 'graduation') {
      docCategory = 'graduation';
      // Stream grant
      // Rule 7B: a diploma, ITI or vocational course has the lower limit, whatever the subject
      if (stream === 'science' && eduLevel === 'graduation') {
        baseGrant = POLICY.gradScience;
      } else {
        baseGrant = POLICY.gradCommerceArts;
      }
      // Rule 7B(iii): +50% only in a special case with all of the last three years above 80%
      if (hasThreeYear80 && isSpecialCase) {
        specialGrant = Math.round(baseGrant * POLICY.gradSpecialMultiplier);
        info.push(`🌟 Rule 7B(iii): last three years above ${POLICY.specialResultThreshold}% + special case → enhanced grant ₹${specialGrant.toLocaleString('en-IN')}`);
      }

    } else if (eduLevel === 'pg') {
      loanOnly = true;
      loanMax  = POLICY.pgMaxLoan;
      docCategory = 'pg';
      info.push(`Rule 7C: PG/Professional — Loan only, max ₹${loanMax.toLocaleString('en-IN')}/AY.`);
      // Rule 7D: in a special case, part or all of the loan may be converted to a scholarship if the last result is above 80%
      if (isSpecialCase && lastPct > POLICY.specialResultThreshold) {
        info.push(`🌟 ${lastPct}% + special case — the loan may convert to a scholarship (Rule 7D). Education Committee decision required.`);
        warnings.push('Conversion of loan to scholarship requires Education Committee approval (Rule 7D).');
      }
    }

    // ══════════════════════════════════════════════════════════
    // STEP 5: FINAL ELIGIBLE AMOUNT
    //
    // The eligible amount Bharapar pays = MINIMUM of:
    //   A. netExpenses        (what applicant actually needs after own funds & other schols)
    //   B. policyGrantLimit   (max policy band allows — base or special)
    //   C. requestedAmount    (what applicant asked for — never pay more than asked)
    //
    // Then ADD hostelAmt separately (it's an additional allowance, Rule 7A(iii))
    // But TOTAL must still not exceed requestedAmount (if requestedAmount > 0)
    // ══════════════════════════════════════════════════════════
    let eligibleAmount = 0;

    if (!loanOnly && !noScholarship) {
      const effectiveGrant = specialGrant > 0 ? specialGrant : baseGrant;

      // Candidates for minimum: only include if > 0
      const candidates = [netExpenses, effectiveGrant].filter(v => v > 0);
      if (reqAmt > 0) candidates.push(reqAmt);

      let grantPart = candidates.length > 0 ? Math.min(...candidates) : 0;

      // Add hostel allowance — but total must not exceed requested amount
      // (hostel is a real additional expense, not part of tuition grant)
      if (hostelAmt > 0) {
        if (reqAmt > 0) {
          // Total = grantPart + hostelAmt, but capped at reqAmt
          eligibleAmount = Math.min(grantPart + hostelAmt, reqAmt);
        } else {
          eligibleAmount = grantPart + hostelAmt;
        }
      } else {
        eligibleAmount = grantPart;
      }

      // Breakdown explanation
      info.push(`📊 Calculation: min(Net expenses ₹${netExpenses.toLocaleString('en-IN')}, Policy limit ₹${effectiveGrant.toLocaleString('en-IN')}${reqAmt>0?`, Requested ₹${reqAmt.toLocaleString('en-IN')}`:''}) = ₹${grantPart.toLocaleString('en-IN')}${hostelAmt>0?` + Hostel ₹${hostelAmt.toLocaleString('en-IN')} = ₹${eligibleAmount.toLocaleString('en-IN')}`:''}${reqAmt>0&&(grantPart+hostelAmt)>reqAmt?` (capped at requested ₹${reqAmt.toLocaleString('en-IN')})`:''}`);

    } else if (loanOnly) {
      eligibleAmount = reqAmt > 0 ? Math.min(loanMax, reqAmt) : loanMax;
    }

    // ══════════════════════════════════════════════════════════
    // STEP 6: EMI calculation (for loan applications)
    // ══════════════════════════════════════════════════════════
    let emiInfo = null;
    if (loanOnly || appType === 'Loan') {
      const loanAmt = eligibleAmount;
      if (loanAmt > 0) {
        const emi = Math.round((loanAmt / 100000) * POLICY.loanEMIPerLakh);
        const totalMths = POLICY.loanRepayYears * 12;
        emiInfo = {
          amount: loanAmt, emi, totalMonths: totalMths,
          totalRepayable: emi * totalMths,
          label: `EMI ₹${emi.toLocaleString('en-IN')}/month × ${totalMths} months (starts from the first year after completing the course, quitting education, or starting to earn, whichever is earlier)`
        };
        info.push(`📊 Rule 16: ${emiInfo.label}`);
        info.push(`📋 Rule 16(iii): Post-dated cheques for all ${totalMths} instalments must be handed over before disbursement.`);
      }
    }

    // A hostel receipt is needed whenever the hostel allowance applies (spec §9.6). Private tuition is an
    // eligible cost only in Std 9 to 12 under the policy document, and needs its receipts when paid.
    const tuitionReceipt = eduLevel === 'std9to12' && (+tuitionFees || 0) > 0;
    // Rule 16(iii): every loan needs post-dated cheques, whatever the level. A post-graduation or professional
    // course is always a loan, even when the family opened it from the scholarship choice.
    const isLoan = appType === 'Loan' || loanOnly;
    const list = POLICY.docs[docCategory] || POLICY.docs.pg;
    const cheques = isLoan && !list.some((d) => /post-dated/i.test(d)) ? POLICY.docs.pg.filter((d) => /post-dated/i.test(d)) : [];
    const documents = [...list, ...cheques, ...(tuitionReceipt ? [TUITION_RECEIPT] : []), ...(hostelAmt > 0 ? [HOSTEL_RECEIPT] : [])];

    const effectiveGrantFinal = specialGrant > 0 ? specialGrant : baseGrant;
    return {
      success: true,
      eligible: errors.length === 0,
      loanOnly, loanMax, rule15LoanOnly, isSpecialCase, isAtkt,
      baseGrant,
      specialGrant: specialGrant > 0 ? specialGrant : null,
      eligibleAmount,
      eligibleAmountFormatted: `₹${eligibleAmount.toLocaleString('en-IN')}`,
      hostelAmount: hostelAmt,
      hostelRate,
      netExpenses,
      countableExpenses,
      requiredParentContrib,
      hasThreeYear80,
      effectiveMaxGrant: effectiveGrantFinal,
      requestedAmount: reqAmt,
      emi: emiInfo,
      emiPerLakh: POLICY.loanEMIPerLakh,
      repayMonths: POLICY.loanRepayYears * 12,
      balanceAfterDeductions: netExpenses,
      // Echo back input values so frontend can display them correctly
      totalExpenses: totalExp,
      eligibleExpenses: countableExpenses,
      parentContrib: parentC,
      otherScholarship: otherSchol,
      hostelMonths: hostelMo,
      hostelMonthlyCost: hostelCost,
      feesPaid,
      feePaymentDate,
      termAhead,
      bpmYears: bpmY,
      eduLevel, stream,
      errors, warnings, info,
      documents,
      documentItems: documents.map((name) => ({ name, inPerson: isInPerson(name) })),
      policyRules: [
        'Rule 1: Parent BPM member ≥ 2 years (required; office checks the membership certificate)',
        'Rule 4: Application within 15 days of fee payment',
        'Rule 5: Current or coming term/semester only; apply before fee payment where possible',
        'Rule 7A: Std 1–8 up to ₹20,000 (school fees/bus/uniform); Std 9–12 up to ₹30,000 (+ private tuition)',
        'Rule 7A(iii): Hostel up to ₹1,500/month or actual, whichever is lower, for Std 7+ remote students',
        'Rule 7A(iv): Std 10–12, last three years above 80% + special case → up to ₹75,000',
        'Rule 7B: Diploma / ITI / vocational ₹50,000; graduation Commerce/Arts ₹50,000, Science ₹1,00,000',
        'Rule 7B(i): Parent min 25% of total educational expenses (own funds) for Diploma/Graduation/PG',
        'Rule 7B(iii): +50% for special cases with last three years above 80%',
        'Rule 7B(iv): ATKT — committee may reject; disclosure required',
        'Rule 7C: PG/Professional — Loan only, max ₹2L/AY, parent contributes min 25%',
        'Rule 7D: PG loan may convert to scholarship — special case + last result above 80% — committee decision',
        'Rule 8: Parent contribution must be own funds only',
        'Rule 11: Other scholarships/amounts from any institute, trust, school, college or seva samaj deducted',
        'Rule 14: Special case — low income and not owning a four-wheeler / house or immovable property in the city / large farming',
        'Rule 16: Loan EMI ₹3,000/lakh/month × 3 years; starts first year after course/quitting/earning, whichever earlier',
        'Refund: if the term/year is not completed, the scholarship is refundable within one month except health/genuine reasons; committee decision binding',
      ],
    };
}

// What the family sees while filling in the form: whether it may qualify, what to fix, and which documents to bring.
// The amount the policy allows, and how it is worked out, are for the committee and the Trustee (spec section 7.1.1),
// so they are not sent to the family at all.
function familyPreview(result) {
  return {
    success: result.success,
    eligible: result.eligible,
    loanOnly: result.loanOnly,
    rule15LoanOnly: result.rule15LoanOnly,
    isAtkt: result.isAtkt,
    eduLevel: result.eduLevel,
    stream: result.stream,
    errors: result.errors,
    warnings: result.warnings,
    documents: result.documents,
    documentItems: result.documentItems,
    emiPerLakh: result.emiPerLakh,
    repayMonths: result.repayMonths,
    // The family's own figures: costs still to be covered, plus any hostel allowance. For a scholarship this is what is
    // asked for; the committee decides the amount.
    stillToCover: (result.netExpenses || 0) + (result.hostelAmount || 0),
  };
}

router.post('/check-policy', (req, res) => {
  try {
    // While correcting a sent-back application the form sends the day it was first sent, so the estimate does not show
    // a false Rule 4 refusal. It only shapes this estimate: saving uses the date the server has (routes/applications.js).
    const body = req.body || {};
    res.json(familyPreview(checkPolicy(body, { sentOn: typeof body.sentOn === 'string' ? body.sentOn : null })));
  } catch (e) { serverError(res, e); }
});

module.exports = router;
module.exports.checkPolicy = checkPolicy;
module.exports.cleanInput = cleanInput;
module.exports.feeDeadlineError = feeDeadlineError;
module.exports.POLICY = POLICY;

module.exports.isInPerson = isInPerson;
