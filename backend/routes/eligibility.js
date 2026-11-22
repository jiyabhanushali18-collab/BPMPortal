// routes/eligibility.js — FIXED: Correct Bharapar Policy 2023-24 calculations
const express = require('express');
const router  = express.Router();
const { serverError } = require('../serverError');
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
  hostelPerMonth: 1500,          // Rule 7A(iii)
  hostelMinStd: 7,
  parentMinContrib: 0.25,        // Rule 7B(i): 25% of NET expenses
  gradCommerceArts: 50000,
  gradScience: 100000,
  gradSpecialMultiplier: 1.5,    // Rule 7B(iii): 80%+ → 50% more
  specialResultThreshold: 80,
  pgMaxLoan: 200000,             // Rule 7C
  specialCaseMetroIncome: 75000,
  specialCaseOtherIncome: 50000,
  loanOnlyMinIncomePA: 2000000,
  loanOnlyExpenseThreshold: 500000,
  loanEMIPerLakh: 3000,          // Rule 16
  loanRepayYears: 3,
  bpmMembershipMinYears: 2,      // Rule 1
  docs: {
    std1to8:   ['Aadhaar Card (Student)','School Fees Receipt','Bus/Uniform Proof','Income Certificate','Bank Account Details (Student / Parent)','BPM Membership Certificate'],
    std9to12:  ['Aadhaar Card (Student)','Aadhaar Card (Father & Mother)','Last 3 Year Marksheets','School Fees Receipt','Tuition Receipt','Income Certificate','Bank Account Details (Student / Parent)','BPM Membership Certificate','Passport Photos x4'],
    graduation:['Aadhaar Card (Student)','Aadhaar Card (Father & Mother)','Last 3 Year Marksheets','College Admission Letter','Fee Structure Letter','Income Certificate','Bank Statement (6 months)','Community Certificate','BPM Membership Certificate','Passport Photos x4','Parent Contribution Declaration'],
    pg:        ['Aadhaar Card (Student)','Aadhaar Card (Father & Mother)','Last Marksheet','College Admission Letter','Fee Structure Letter','Income Certificate','Bank Account Details (Student / Parent)','Post-dated Cheques (all EMIs)','BPM Membership Certificate','Passport Photos x4'],
    loan:      ['Aadhaar Card (Applicant)','Aadhaar Card (Father & Mother)','Income Certificate','IT Returns / Form 16','Salary Slips (3 months)','Admission Letter','Fee Structure','Post-dated Cheques','Bank Statement (6 months)','BPM Membership Certificate'],
  }
};

// Some documents are handed to the office in person rather than uploaded
const isInPerson = (name) => /post-dated cheque|passport photo/i.test(name);

const HOSTEL_RECEIPT = 'Hostel / Accommodation Receipt';

// Keep only the answers the rules use, with safe types and sizes.
// The extra answers from the original form (spec §5.3) are kept too; the rules do not use them.
const LEVELS = ['std1to8', 'std9to12', 'diploma', 'graduation', 'pg'];
const num = (v, max = 1e9) => Math.min(Math.max(Number(v) || 0, 0), max);
const words = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const oneOf = (v, list) => (list.includes(v) ? v : '');
function cleanInput(raw = {}) {
  return {
    board: oneOf(raw.board, BOARDS),
    // From the original form, all optional. Mandal membership years are only recorded: Rule 1 is on hold, so nothing checks them.
    aadhaarNumber: /^\d{12}$/.test(String(raw.aadhaarNumber || '').replace(/\s+/g, '')) ? String(raw.aadhaarNumber).replace(/\s+/g, '') : '',
    studentMobile: /^[6-9]\d{9}$/.test(String(raw.studentMobile || '')) ? String(raw.studentMobile) : '',
    resultStatus: oneOf(raw.resultStatus, ['known', 'awaited', 'first']),
    streamDetail: words(raw.streamDetail, 100),
    bpmYears: Math.round(num(raw.bpmYears, 99)),
    courseYears: Math.round(num(raw.courseYears, 6)),
    achievements: words(raw.achievements, 300),
    tuitionFees: num(raw.tuitionFees),
    reason: words(raw.reason, 1000),
    fatherOccupation: oneOf(raw.fatherOccupation, OCCUPATIONS),
    motherOccupation: oneOf(raw.motherOccupation, OCCUPATIONS),
    dependents: Math.round(num(raw.dependents, 30)),
    siblingsInCollege: Math.round(num(raw.siblingsInCollege, 20)),
    eduLevel: LEVELS.includes(raw.eduLevel) ? raw.eduLevel : '',
    stream: raw.stream === 'science' ? 'science' : 'commerce',
    currentStd: Math.round(num(raw.currentStd, 12)),
    lastResultPct: num(raw.lastResultPct, 100),
    promoted_atkt: !!raw.promoted_atkt,
    totalExpenses: num(raw.totalExpenses),
    parentContrib: num(raw.parentContrib),
    otherScholarship: num(raw.otherScholarship),
    requestedAmount: num(raw.requestedAmount),
    hostelMonths: Math.round(num(raw.hostelMonths, 12)),
    studyingRemote: !!raw.studyingRemote,
    fatherMonthlyIncome: num(raw.fatherMonthlyIncome),
    motherMonthlyIncome: num(raw.motherMonthlyIncome),
    otherMonthlyIncome: num(raw.otherMonthlyIncome),
    isMetroCity: !!raw.isMetroCity,
    ownsProperty: !!raw.ownsProperty,
    appType: raw.appType === 'Loan' ? 'Loan' : 'Scholarship',
  };
}

// Works out what the Mandal's policy allows. Used by the form and again when an application is submitted.
function checkPolicy(raw) {
    const {
      eduLevel, stream, currentStd, lastResultPct, promoted_atkt,
      totalExpenses, parentContrib, otherScholarship, requestedAmount,
      hostelMonths, studyingRemote,
      fatherMonthlyIncome, motherMonthlyIncome, otherMonthlyIncome,
      isMetroCity, ownsProperty, appType,
    } = cleanInput(raw);

    const errors = [], warnings = [], info = [], rules = [];

    const totalMonthlyIncome = (+fatherMonthlyIncome||0) + (+motherMonthlyIncome||0) + (+otherMonthlyIncome||0);
    const totalAnnualIncome  = totalMonthlyIncome * 12;
    const totalExp   = +totalExpenses    || 0;
    const parentC    = +parentContrib    || 0;
    const otherSchol = +otherScholarship || 0;
    const lastPct    = +lastResultPct    || 0;
    const hostelMo   = +hostelMonths     || 0;
    const isAtkt     = !!promoted_atkt;
    const reqAmt     = +requestedAmount  || 0;
    const stdNum     = parseInt(currentStd) || 0;

    // ══════════════════════════════════════════════════════════
    // STEP 1: Validations (Rules that can block the application)
    // ══════════════════════════════════════════════════════════

    // Rule 1: BPM membership is on hold. The office checks it, so it is not worked out here.
    info.push('Mandal membership (Rule 1) will be checked by the office.');

    // Rule 7B(iv): ATKT
    if (isAtkt && (eduLevel === 'graduation' || eduLevel === 'diploma')) {
      warnings.push('Promoted with pending subjects (ATKT): the Education Committee may reject this application (Rule 7B(iv)).');
    }

    // Rule 14: Special case (low income, no property)
    const isSpecialCase = (isMetroCity
      ? totalMonthlyIncome <= POLICY.specialCaseMetroIncome
      : totalMonthlyIncome <= POLICY.specialCaseOtherIncome)
      && !ownsProperty;
    if (isSpecialCase) {
      info.push(`✅ Rule 14: Special case — income ₹${totalMonthlyIncome.toLocaleString('en-IN')}/mo, no property. Enhanced limits may apply.`);
    }

    // Rule 15: High income = loan only
    const isHighIncome = totalAnnualIncome > POLICY.loanOnlyMinIncomePA;
    if (isHighIncome && totalExp <= POLICY.loanOnlyExpenseThreshold) {
      errors.push(`Rule 15: Annual income ₹${totalAnnualIncome.toLocaleString('en-IN')} > ₹20L. Not eligible for scholarship.`);
    }

    // ══════════════════════════════════════════════════════════
    // STEP 2: Calculate net expense the applicant needs covered
    // NET = Total Expenses − Parent's Own Contribution − Other Scholarships
    // This is the maximum Bharapar should pay.
    // ══════════════════════════════════════════════════════════
    const netExpenses = Math.max(0, totalExp - parentC - otherSchol);
    rules.push({ rule:'Rule 11', desc:'Other scholarships deducted from eligible amount' });
    if (otherSchol > 0) {
      info.push(`Rule 11: Other scholarship ₹${otherSchol.toLocaleString('en-IN')} deducted. Net expense = ₹${netExpenses.toLocaleString('en-IN')}`);
    }

    // ══════════════════════════════════════════════════════════
    // STEP 3: Hostel allowance (Rule 7A(iii))
    // Hostel is ADDITIONAL to the policy grant cap — it's a separate line item
    // But the TOTAL (grant + hostel) must not exceed what the applicant requested
    // ══════════════════════════════════════════════════════════
    let hostelAmt = 0;
    if (studyingRemote && hostelMo > 0 && (stdNum >= POLICY.hostelMinStd || eduLevel !== 'std1to8')) {
      hostelAmt = POLICY.hostelPerMonth * hostelMo;
      info.push(`✅ Rule 7A(iii): Hostel allowance ₹${POLICY.hostelPerMonth}/mo × ${hostelMo} mo = ₹${hostelAmt.toLocaleString('en-IN')}`);
    }

    // ══════════════════════════════════════════════════════════
    // STEP 4: Policy band grant limit
    // ══════════════════════════════════════════════════════════
    let baseGrant = 0, specialGrant = 0, loanOnly = false, loanMax = 0;
    let docCategory = 'loan';

    if (eduLevel === 'std1to8') {
      baseGrant = POLICY.std1to8.maxGrant;
      docCategory = 'std1to8';
      info.push(`Std 1–8: Max ₹${baseGrant.toLocaleString('en-IN')}/AY. Eligible: school fees, bus, uniform.`);

    } else if (eduLevel === 'std9to12') {
      baseGrant = POLICY.std9to12.maxGrant;
      docCategory = 'std9to12';
      if (lastPct >= POLICY.specialResultThreshold && stdNum >= 10 && isSpecialCase) {
        specialGrant = POLICY.std9to12.specialGrant;
        info.push(`🌟 Rule 7A(iv): ${lastPct}% + special case → enhanced limit ₹${specialGrant.toLocaleString('en-IN')}`);
      }
      info.push(`Std 9–12: Base max ₹${baseGrant.toLocaleString('en-IN')}/AY.`);

    } else if (eduLevel === 'diploma' || eduLevel === 'graduation') {
      docCategory = 'graduation';
      // Rule 8
      if (parentC > 0 && otherSchol > 0) {
        warnings.push('Rule 8: Parent contribution must be from own funds — not from other scholarships or seva samaj.');
      }
      // Rule 7B(i): 25% of NET expenses (after other scholarships deducted)
      // Net for parent calculation = totalExp - otherSchol (parent pays from their pocket)
      const netForParentCalc = Math.max(0, totalExp - otherSchol);
      const requiredParentContrib = netForParentCalc * POLICY.parentMinContrib;
      if (!isSpecialCase && parentC < requiredParentContrib) {
        errors.push(`Rule 7B(i): Parent must contribute ≥ 25% of ₹${netForParentCalc.toLocaleString('en-IN')} = ₹${requiredParentContrib.toLocaleString('en-IN')}. Provided: ₹${parentC.toLocaleString('en-IN')}.`);
      } else {
        info.push(`✅ Rule 7B(i): Parent contribution ₹${parentC.toLocaleString('en-IN')} (≥ 25% of ₹${netForParentCalc.toLocaleString('en-IN')})`);
      }
      // Stream grant
      if (stream === 'science') {
        baseGrant = POLICY.gradScience;
      } else {
        baseGrant = POLICY.gradCommerceArts;
      }
      if (lastPct >= POLICY.specialResultThreshold) {
        specialGrant = Math.round(baseGrant * POLICY.gradSpecialMultiplier);
        info.push(`🌟 Rule 7B(iii): ${lastPct}% → enhanced grant ₹${specialGrant.toLocaleString('en-IN')}`);
      }

    } else if (eduLevel === 'pg') {
      loanOnly = true;
      loanMax  = POLICY.pgMaxLoan;
      docCategory = 'pg';
      info.push(`Rule 7C: PG/Professional — Loan only, max ₹${loanMax.toLocaleString('en-IN')}/AY.`);
      if (lastPct >= POLICY.specialResultThreshold) {
        info.push(`🌟 ${lastPct}% — loan may convert to scholarship (Rule D). Committee decision required.`);
        warnings.push('Conversion of loan to scholarship requires committee approval (Rule D).');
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

    if (!loanOnly && !isHighIncome) {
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
          label: `EMI ₹${emi.toLocaleString('en-IN')}/month × ${totalMths} months (starts after course completion/earning)`
        };
        info.push(`📊 Rule 16: ${emiInfo.label}`);
        info.push(`📋 Rule 16(iii): Post-dated cheques for all ${totalMths} instalments must be submitted before disbursement.`);
      }
    }

    // A hostel receipt is needed whenever the hostel allowance applies (spec §9.6)
    const documents = [...(POLICY.docs[docCategory] || POLICY.docs.loan), ...(hostelAmt > 0 ? [HOSTEL_RECEIPT] : [])];

    const effectiveGrantFinal = specialGrant > 0 ? specialGrant : baseGrant;
    return {
      success: true,
      eligible: errors.length === 0,
      loanOnly, loanMax, isSpecialCase, isAtkt,
      baseGrant,
      specialGrant: specialGrant > 0 ? specialGrant : null,
      eligibleAmount,
      eligibleAmountFormatted: `₹${eligibleAmount.toLocaleString('en-IN')}`,
      hostelAmount: hostelAmt,
      netExpenses,
      effectiveMaxGrant: effectiveGrantFinal,
      requestedAmount: reqAmt,
      emi: emiInfo,
      emiPerLakh: POLICY.loanEMIPerLakh,
      repayMonths: POLICY.loanRepayYears * 12,
      balanceAfterDeductions: netExpenses,
      // Echo back input values so frontend can display them correctly
      totalExpenses: totalExp,
      parentContrib: parentC,
      otherScholarship: otherSchol,
      hostelMonths: hostelMo,
      eduLevel, stream,
      errors, warnings, info,
      documents,
      documentItems: documents.map((name) => ({ name, inPerson: isInPerson(name) })),
      policyRules: [
        'Rule 1: Parent BPM member ≥ 2 years',
        'Rule 7A(iii): Hostel ₹1,500/month for Std 7+ remote students',
        'Rule 7A(iv): Std 9-12, 80%+ special case → up to ₹75,000',
        'Rule 7B(i): Parent min 25% of net expenses (own funds)',
        'Rule 7B(iii): 80%+ results → 50% extra grant for graduation',
        'Rule 7C: PG/Professional — Loan only, max ₹2L/AY',
        'Rule 8: Parent contribution must be own funds only',
        'Rule 11: Other scholarships deducted from eligible amount',
        'Rule 14: Special cases — low income, no property',
        'Rule 16: Loan EMI ₹3,000/lakh/month × 3 years',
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
    isAtkt: result.isAtkt,
    eduLevel: result.eduLevel,
    stream: result.stream,
    errors: result.errors,
    warnings: result.warnings,
    documents: result.documents,
    documentItems: result.documentItems,
    emiPerLakh: result.emiPerLakh,
    repayMonths: result.repayMonths,
  };
}

router.post('/check-policy', (req, res) => {
  try {
    res.json(familyPreview(checkPolicy(req.body || {})));
  } catch (e) { serverError(res, e); }
});

// Keep backward-compatible aliases
router.post('/check-loan', (req, res) => {
  const { fatherIncome=0,motherIncome=0,otherIncome=0,dependents=0,siblingsInCollege=0,amount } = req.body;
  const grossMonthly = +fatherIncome + +motherIncome + +otherIncome;
  const TIERS = [
    {label:'Fully Eligible',maxIncome:100000,maxLoan:1000000,badge:'green'},
    {label:'Eligible',maxIncome:250000,maxLoan:750000,badge:'green'},
    {label:'Partially Eligible',maxIncome:450000,maxLoan:400000,badge:'orange'},
    {label:'Not Eligible',maxIncome:Infinity,maxLoan:0,badge:'red'},
  ];
  const burden = (+dependents*2000)+(+siblingsInCollege*5000);
  const adj = Math.max(0,grossMonthly-burden)*12;
  const tier = TIERS.find(t=>adj<t.maxIncome);
  let emi = null;
  if(amount && tier.maxLoan>0){const a=Math.min(+amount,tier.maxLoan);emi={amount:a,emi:Math.round((a/100000)*3000),label:`EMI ₹${Math.round((a/100000)*3000).toLocaleString('en-IN')}/mo × 36mo`};}
  res.json({success:true,result:{grossMonthly,adjustedAnnual:adj,tier:tier.label,maxLoan:tier.maxLoan,badge:tier.badge,documents:[],emi}});
});

router.post('/check', (req,res)=>{ req.url='/check-loan'; router.handle(req,res,()=>{}); });

router.get('/tiers',(req,res)=>res.json({success:true,
  scholarshipBands:[
    {label:'Std 1–8',maxGrant:20000},
    {label:'Std 9–12',maxGrant:30000,specialGrant:75000},
    {label:'Diploma / Graduation Commerce/Arts',maxGrant:50000},
    {label:'Graduation Science/Engineering/Medical',maxGrant:100000},
    {label:'PG / Professional',maxGrant:0,loanOnly:true,maxLoan:200000}
  ],
}));

module.exports = router;
module.exports.checkPolicy = checkPolicy;
module.exports.cleanInput = cleanInput;

module.exports.isInPerson = isInPerson;
