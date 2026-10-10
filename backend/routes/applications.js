// routes/applications.js — v4: AppUID, AcademicYear, Workflow, Policy 2023-24 validation
const express = require('express');
const router  = express.Router();
const { sql, poolPromise } = require('../db');
const mailer = require('../mailer');

function getAY() {
  const d = new Date();
  return d.getMonth() >= 3
    ? `${d.getFullYear()}-${d.getFullYear()+1}`
    : `${d.getFullYear()-1}-${d.getFullYear()}`;
}

function makeAppUID() {
  const now = new Date();
  const yr  = now.getFullYear().toString().slice(-2);
  const ts  = Date.now().toString(36).toUpperCase().slice(-4);
  return `APP-${yr}-${ts}`;
}

// POST /api/applications/submit
router.post('/submit', async (req, res) => {
  try {
    const {
      memberID, appType, studentName, courseName, collegeName, country,
      // Loan fields
      duration, annualFees, fatherIncome, motherIncome, otherIncome,
      dependents, siblingsInCollege, familyIncome, maxLoanAmount, eligibilityTier,
      guarantorName,
      // Scholarship Policy 2023-24 fields
      scholarshipType, eduLevel, stream, lastMarks, achievements,
      requestedAmount, totalExpenses, parentContrib, otherScholarship,
      reason, fatherOccupation, motherOccupation, institutionName,
      hostelRequired, docsReady, familyMemberID,
    } = req.body;

    if (!memberID || !appType || !studentName)
      return res.status(400).json({ success:false, message:'memberID, appType, studentName required' });
    if (!['Loan','Scholarship'].includes(appType))
      return res.status(400).json({ success:false, message:'appType must be Loan or Scholarship' });

    const pool = await poolPromise;
    const ay   = getAY();
    const uid  = makeAppUID();

    // ── Scholarship validation (server-side, Policy 2023-24) ──
    if (appType === 'Scholarship') {
      if (!institutionName && !collegeName)
        return res.status(422).json({ success:false, message:'Institution name is mandatory for scholarship (Rule 6)' });

      // Check duplicate scholarship in same AY
      const dup = await pool.request()
        .input('mid', sql.Int, memberID)
        .input('sn',  sql.NVarChar(100), studentName)
        .input('ay',  sql.NVarChar(15),  ay)
        .query(`SELECT TOP 1 AppUID FROM Applications
                WHERE MemberID=@mid AND StudentName=@sn AND AcademicYear=@ay
                AND AppType='Scholarship' AND Status NOT IN ('Withdrawn','Rejected')`);
      if (dup.recordset.length > 0)
        return res.status(409).json({ success:false,
          message:`Scholarship already applied for ${studentName} in AY ${ay} (${dup.recordset[0].AppUID})` });

      // PG/Professional — redirect to loan
      const pgLevels = ['Post Graduation','Professional Degree'];
      if (pgLevels.some(l => (eduLevel||'').includes(l) || (scholarshipType||'').includes(l))) {
        return res.status(422).json({ success:false,
          message:'PG/Professional courses are eligible for LOAN only (Rule 7C). Please apply under Loan.' });
      }
    }

    // ── Loan validation ──
    if (appType === 'Loan') {
      // Check no active loan
      const activeLoan = await pool.request().input('mid', sql.Int, memberID)
        .query(`SELECT TOP 1 AppUID FROM Applications
                WHERE MemberID=@mid AND AppType='Loan'
                AND Status IN ('Pending','Under Review','Approved')`);
      if (activeLoan.recordset.length > 0)
        return res.status(409).json({ success:false,
          message:`Active loan already exists (${activeLoan.recordset[0].AppUID}). Repay before applying again.` });
    }

    // ── Insert application ──
    // ── Phase 1: INSERT with guaranteed core columns only ──────────
    // These columns exist in all DB versions (original CREATE TABLE)
    const r = await pool.request()
      .input('mid',  sql.Int,          memberID)
      .input('uid',  sql.NVarChar(30), uid)
      .input('at',   sql.NVarChar(20), appType)
      .input('ay',   sql.NVarChar(15), ay)
      .input('sn',   sql.NVarChar(100),studentName)
      .query(`INSERT INTO Applications (MemberID,AppUID,AppType,AcademicYear,StudentName)
              OUTPUT INSERTED.AppID VALUES (@mid,@uid,@at,@ay,@sn)`);

    const appID = r.recordset[0].AppID;

    // ── Phase 2: UPDATE optional columns one group at a time ────────
    // Each group wrapped in try/catch so one missing column doesn't block the rest
    const optionalUpdates = [
      // Group A: Columns from original schema
      { query: `UPDATE Applications SET
          CourseName=@cn, CollegeName=@col, Status='Pending'
          WHERE AppID=@aid`,
        inputs: q=>q.input('cn',sql.NVarChar(100),courseName||null)
                    .input('col',sql.NVarChar(200),collegeName||null)
                    .input('aid',sql.Int,appID)
      },
      // Group B: FamilyMemberID (may be missing in older DBs)
      { query: `UPDATE Applications SET FamilyMemberID=@fmid WHERE AppID=@aid`,
        inputs: q=>q.input('fmid',sql.Int,familyMemberID||null).input('aid',sql.Int,appID)
      },
      // Group C: Country (may be missing)
      { query: `UPDATE Applications SET Country=@cntry WHERE AppID=@aid`,
        inputs: q=>q.input('cntry',sql.NVarChar(100),country||'India').input('aid',sql.Int,appID)
      },
      // Group D: Financial fields
      { query: `UPDATE Applications SET
          Duration=@dur, AnnualFees=@af,
          FatherIncome=@fi, MotherIncome=@mi, OtherIncome=@oi,
          Dependents=@dep, SiblingsInCollege=@sib,
          FamilyIncome=@famy, MaxLoanAmount=@ml,
          EligibilityTier=@et, GuarantorName=@guar
          WHERE AppID=@aid`,
        inputs: q=>q.input('dur',sql.Int,duration||null)
                    .input('af',sql.Decimal(12,2),annualFees||0)
                    .input('fi',sql.Decimal(12,2),fatherIncome||0)
                    .input('mi',sql.Decimal(12,2),motherIncome||0)
                    .input('oi',sql.Decimal(12,2),otherIncome||0)
                    .input('dep',sql.Int,dependents||0)
                    .input('sib',sql.Int,siblingsInCollege||0)
                    .input('famy',sql.Decimal(12,2),familyIncome||0)
                    .input('ml',sql.Decimal(12,2),maxLoanAmount||0)
                    .input('et',sql.NVarChar(50),eligibilityTier||null)
                    .input('guar',sql.NVarChar(100),guarantorName||null)
                    .input('aid',sql.Int,appID)
      },
      // Group E: Scholarship/education fields
      { query: `UPDATE Applications SET
          ScholarshipType=@stype, EduLevel=@elev, Stream=@strm,
          LastMarks=@marks, Achievements=@ach,
          RequestedAmount=@ra, TotalExpenses=@te,
          ParentContrib=@pc, OtherScholarship=@os,
          Reason=@rea, FatherOccupation=@focc, MotherOccupation=@mocc,
          InstitutionName=@inst, HostelRequired=@hostel, DocsReady=@docs
          WHERE AppID=@aid`,
        inputs: q=>q.input('stype',sql.NVarChar(50),scholarshipType||null)
                    .input('elev',sql.NVarChar(50),eduLevel||null)
                    .input('strm',sql.NVarChar(100),stream||null)
                    .input('marks',sql.NVarChar(50),lastMarks||null)
                    .input('ach',sql.NVarChar(500),achievements||null)
                    .input('ra',sql.Decimal(12,2),requestedAmount||0)
                    .input('te',sql.Decimal(12,2),totalExpenses||0)
                    .input('pc',sql.Decimal(12,2),parentContrib||0)
                    .input('os',sql.Decimal(12,2),otherScholarship||0)
                    .input('rea',sql.NVarChar(500),reason||null)
                    .input('focc',sql.NVarChar(100),fatherOccupation||null)
                    .input('mocc',sql.NVarChar(100),motherOccupation||null)
                    .input('inst',sql.NVarChar(200),institutionName||collegeName||null)
                    .input('hostel',sql.Bit,hostelRequired?1:0)
                    .input('docs',sql.Int,docsReady||0)
                    .input('aid',sql.Int,appID)
      },
    ];
    for (const upd of optionalUpdates) {
      try {
        await upd.inputs(pool.request()).query(upd.query);
      } catch(colErr) {
        console.warn('Optional UPDATE skipped (column may not exist):', colErr.message.slice(0,80));
      }
    }

    // ── Create workflow steps ──
    const steps = [
      { i:0, label:'Application Submitted',        status:'Done',   actor:'Applicant' },
      { i:1, label:'Education Committee Review',   status:'Active', actor:null },
      { i:2, label:'Approval Decision',            status:'Waiting',actor:null },
      { i:3, label:'Amount Disbursed',             status:'Waiting',actor:null },
    ];
    for (const s of steps) {
      await pool.request()
        .input('aid',    sql.Int,          appID)
        .input('si',     sql.Int,          s.i)
        .input('label',  sql.NVarChar(100),s.label)
        .input('status', sql.NVarChar(20), s.status)
        .input('actor',  sql.NVarChar(100),s.actor)
        .input('compAt', sql.DateTime,     s.status==='Done'?new Date():null)
        .query(`INSERT INTO WorkflowSteps (AppID,StepIndex,Label,Status,ActorName,CompletedAt)
                VALUES (@aid,@si,@label,@status,@actor,@compAt)`);
    }

    // ── Email notification workflow ──
    try {
      const memberRec = await pool.request().input('mid',sql.Int,memberID)
        .query('SELECT Name,Mobile,Address AS Email FROM Members WHERE MemberID=@mid');
      // Route ONLY to: Active BPM Committee Members in Education/Technology dept
      // OR VP/AVP/Trustee positions regardless of dept
      const approverRecs = await pool.request()
        .query(`SELECT Name,Address AS Email,BPMDept,BPMPosition FROM Members
                WHERE IsBPMMember=1
                AND (
                  -- Education department committee members
                  (LOWER(ISNULL(BPMDept,'')) LIKE '%education%')
                  -- Technology department committee members
                  OR (LOWER(ISNULL(BPMDept,'')) LIKE '%technology%')
                  -- VP, AVP, Trustee regardless of dept
                  OR (LOWER(ISNULL(BPMPosition,'')) LIKE '%trustee%')
                  OR (LOWER(ISNULL(BPMPosition,'')) LIKE '%vp%')
                  OR (LOWER(ISNULL(BPMPosition,'')) LIKE '%avp%')
                  OR (LOWER(ISNULL(BPMPosition,'')) LIKE '%vice president%')
                  OR (LOWER(ISNULL(BPMPosition,'')) LIKE '%asst. vice president%')
                )
                AND Address IS NOT NULL AND Address LIKE '%@%'`);
      const member   = memberRec.recordset[0] || { Name:'Applicant', Email:null };
      const approvers= approverRecs.recordset;
      const appForMail = { AppUID:uid, AppType:appType, AcademicYear:ay,
        StudentName:studentName, CourseName:courseName||null, CollegeName:collegeName||null,
        RequestedAmount:requestedAmount||0, MaxLoanAmount:maxLoanAmount||0 };
      mailer.notifySubmission(appForMail, member, approvers).catch(e=>console.error('Mail error:',e.message));
    } catch(mailErr){ console.error('Mail setup error:',mailErr.message); }

    res.json({ success:true, appID, appUID:uid, academicYear:ay,
      message:`${appType} application ${uid} submitted successfully!` });
  } catch(e) { console.error(e); res.status(500).json({ success:false, message:e.message }); }
});

// GET /api/applications/mine/:memberID
router.get('/mine/:memberID', async (req, res) => {
  try {
    const pool = await poolPromise;
    const r = await pool.request().input('id', sql.Int, req.params.memberID)
      .query(`SELECT AppID,AppUID,AppType,AcademicYear,StudentName,CourseName,CollegeName,
              ScholarshipType,EduLevel,Stream,LastMarks,
              MaxLoanAmount,RequestedAmount,EligibilityTier,Status,SubmittedOn,OfficerNote
              FROM Applications WHERE MemberID=@id ORDER BY SubmittedOn DESC`);
    res.json({ success:true, applications:r.recordset });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// GET /api/applications/:id — full detail with workflow
router.get('/:id', async (req, res) => {
  try {
    const pool = await poolPromise;
    const [app, steps] = await Promise.all([
      pool.request().input('id', sql.Int, req.params.id)
        .query(`SELECT a.*,m.Name AS MemberName,m.Mobile,m.FamilyID
                FROM Applications a JOIN Members m ON a.MemberID=m.MemberID
                WHERE a.AppID=@id`),
      pool.request().input('id', sql.Int, req.params.id)
        .query(`SELECT * FROM WorkflowSteps WHERE AppID=@id ORDER BY StepIndex`),
    ]);
    if (!app.recordset.length) return res.status(404).json({ success:false, message:'Not found' });
    res.json({ success:true, application:app.recordset[0], workflow:steps.recordset });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// PUT /api/applications/:id/withdraw
router.put('/:id/withdraw', async (req, res) => {
  try {
    const pool = await poolPromise;
    await pool.request().input('id', sql.Int, req.params.id)
      .query(`UPDATE Applications SET Status='Withdrawn' WHERE AppID=@id AND Status='Pending'`);
    res.json({ success:true, message:'Application withdrawn' });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

module.exports = router;
