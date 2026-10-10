// routes/officer.js — v4: Workflow-aware approve/reject, full stats, search
const express = require('express');
const router  = express.Router();
const { sql, poolPromise } = require('../db');
const mailer = require('../mailer');

// ── Helper: check if a user qualifies as an application reviewer ──
function isQualifiedReviewer(user) {
  if(!user) return false;
  const role = (user.role||user.Role||'').toLowerCase();
  // Admins always qualify
  if(role === 'admin') return true;
  // Approver role (already upgraded at login based on BPM dept/pos)
  if(role === 'approver') return true;
  // Direct BPM check as fallback
  const dept = (user.bpmDept||user.BPMDept||'').toLowerCase();
  const pos  = (user.bpmPosition||user.BPMPosition||'').toLowerCase();
  return user.isBPMMember && (
    dept.includes('education') || dept.includes('technology') ||
    pos.includes('trustee') || pos.includes('vp') || pos.includes('avp') ||
    pos.includes('vice') || pos.includes('minister') || pos.includes('committee')
  );
}

// GET /api/officer/applications — filter by status, type, search
router.get('/applications', async (req, res) => {
  try {
    const { status, type, search, ay } = req.query;
    const pool = await poolPromise;
    let q = `SELECT a.AppID,a.AppUID,a.AppType,a.AcademicYear,a.StudentName,a.CourseName,a.CollegeName,
             a.EduLevel,a.Stream,a.FamilyIncome,a.MaxLoanAmount,a.RequestedAmount,
             a.EligibilityTier,a.ScholarshipType,a.LastMarks,a.Status,
             a.SubmittedOn,a.OfficerNote,a.ReviewedBy,a.ReviewedOn,
             m.Name AS MemberName,m.FamilyID,m.Mobile
             FROM Applications a JOIN Members m ON a.MemberID=m.MemberID WHERE 1=1`;
    const req2 = pool.request();
    if (status) { q += ' AND a.Status=@s';    req2.input('s',  sql.NVarChar(30),  status); }
    if (type)   { q += ' AND a.AppType=@t';   req2.input('t',  sql.NVarChar(20),  type); }
    if (ay)     { q += ' AND a.AcademicYear=@ay'; req2.input('ay', sql.NVarChar(15), ay); }
    if (search) {
      q += ' AND (m.Name LIKE @q OR a.StudentName LIKE @q OR m.FamilyID LIKE @q OR a.AppUID LIKE @q)';
      req2.input('q', sql.NVarChar(100), `%${search}%`);
    }
    q += ' ORDER BY a.SubmittedOn DESC';
    const r = await req2.query(q);
    res.json({ success:true, applications:r.recordset });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// GET /api/officer/stats — full stats with eligibility split
router.get('/stats', async (req, res) => {
  try {
    const pool = await poolPromise;
    const [apps, members, ayStats] = await Promise.all([
      pool.request().query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN Status='Pending'      THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN Status='Under Review' THEN 1 ELSE 0 END) AS underReview,
          SUM(CASE WHEN Status='Approved'     THEN 1 ELSE 0 END) AS approved,
          SUM(CASE WHEN Status='Rejected'     THEN 1 ELSE 0 END) AS rejected,
          SUM(CASE WHEN Status='Disbursed'    THEN 1 ELSE 0 END) AS disbursed,
          SUM(CASE WHEN AppType='Loan'        THEN 1 ELSE 0 END) AS loanApps,
          SUM(CASE WHEN AppType='Scholarship' THEN 1 ELSE 0 END) AS scholarshipApps,
          SUM(CASE WHEN EligibilityTier='Fully Eligible'     THEN 1 ELSE 0 END) AS fullyEligible,
          SUM(CASE WHEN EligibilityTier='Eligible'           THEN 1 ELSE 0 END) AS eligible,
          SUM(CASE WHEN EligibilityTier='Partially Eligible' THEN 1 ELSE 0 END) AS partiallyEligible,
          SUM(CASE WHEN EligibilityTier='Not Eligible'       THEN 1 ELSE 0 END) AS notEligible,
          SUM(CASE WHEN Status='Approved' AND AppType='Loan' THEN MaxLoanAmount ELSE 0 END) AS totalLoanApproved,
          SUM(CASE WHEN Status='Approved' AND AppType='Scholarship' THEN RequestedAmount ELSE 0 END) AS totalScholarApproved
        FROM Applications`),
      pool.request().query(`
        SELECT COUNT(*) AS total,
          SUM(CASE WHEN Role='Member'   THEN 1 ELSE 0 END) AS members,
          SUM(CASE WHEN Role='Approver' THEN 1 ELSE 0 END) AS approvers,
          SUM(CASE WHEN Role='Admin'    THEN 1 ELSE 0 END) AS admins,
          SUM(CASE WHEN IsBPMMember=1   THEN 1 ELSE 0 END) AS bpmMembers
        FROM Members`),
      pool.request().query(`
        SELECT TOP 3 AcademicYear,COUNT(*) AS apps,
          SUM(CASE WHEN Status='Approved' THEN 1 ELSE 0 END) AS approved
        FROM Applications GROUP BY AcademicYear ORDER BY AcademicYear DESC`),
    ]);
    res.json({ success:true,
      appStats: apps.recordset[0],
      memberStats: members.recordset[0],
      byYear: ayStats.recordset,
    });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// PUT /api/officer/applications/:id — approve/reject with workflow update
router.put('/applications/:id', async (req, res) => {
  try {
    const { status, officerNote, reviewedBy } = req.body;
    if (!status) return res.status(400).json({ success:false, message:'Status required' });

    const validStatuses = ['Pending','Under Review','Approved','Rejected','Disbursed'];
    if (!validStatuses.includes(status))
      return res.status(400).json({ success:false, message:`Invalid status. Use: ${validStatuses.join(', ')}` });

    const pool = await poolPromise;

    // Update application
    await pool.request()
      .input('id',   sql.Int,          req.params.id)
      .input('s',    sql.NVarChar(30), status)
      .input('n',    sql.NVarChar(500),officerNote||null)
      .input('r',    sql.NVarChar(100),reviewedBy||'Officer')
      .query(`UPDATE Applications
              SET Status=@s, OfficerNote=@n, ReviewedBy=@r, ReviewedOn=GETDATE()
              WHERE AppID=@id`);

    // Advance workflow steps
    if (status === 'Approved' || status === 'Rejected') {
      // Mark active step as done/rejected
      await pool.request()
        .input('id',   sql.Int,          req.params.id)
        .input('st',   sql.NVarChar(20), status === 'Approved' ? 'Done' : 'Rejected')
        .input('actor',sql.NVarChar(100),reviewedBy||'Officer')
        .input('note', sql.NVarChar(500),officerNote||null)
        .query(`UPDATE WorkflowSteps SET Status=@st, ActorName=@actor, Note=@note, CompletedAt=GETDATE()
                WHERE AppID=@id AND Status='Active'`);

      if (status === 'Approved') {
        // Activate next step
        await pool.request().input('id', sql.Int, req.params.id)
          .query(`UPDATE WorkflowSteps SET Status='Active'
                  WHERE AppID=@id AND StepIndex=(
                    SELECT MIN(StepIndex) FROM WorkflowSteps WHERE AppID=@id AND Status='Waiting')`);
      }
    } else if (status === 'Disbursed') {
      await pool.request().input('id', sql.Int, req.params.id)
        .query(`UPDATE WorkflowSteps SET Status='Done', CompletedAt=GETDATE()
                WHERE AppID=@id AND Status='Active'`);
    }

    // Email decision notification
    try {
      const { approvedAmount, extraGrantAmount, extraGrantReason } = req.body;
      const [appRec, memRec, aprRec] = await Promise.all([
        pool.request().input('id',sql.Int,req.params.id)
          .query('SELECT AppUID,AppType,StudentName,CourseName,CollegeName,AcademicYear,RequestedAmount,MaxLoanAmount FROM Applications WHERE AppID=@id'),
        pool.request().input('id',sql.Int,req.params.id)
          .query('SELECT m.Name,m.Mobile,m.Address AS Email FROM Members m JOIN Applications a ON a.MemberID=m.MemberID WHERE a.AppID=@id'),
        // Get the approver who made the decision
        pool.request().input('name',sql.NVarChar(200), reviewedBy||'Officer')
          .query(`SELECT TOP 1 Name,Address AS Email,Mobile FROM Members WHERE CHARINDEX(Name,@name)>0 AND Address LIKE '%@%'`),
      ]);
      if(appRec.recordset.length && memRec.recordset.length) {
        const approver = aprRec.recordset[0] || { Name: reviewedBy||'Officer', Email: null };
        mailer.notifyStatusChange(
          appRec.recordset[0],
          memRec.recordset[0],
          approver,
          status, officerNote,
          approvedAmount||null
        ).catch(e=>console.error('Mail error:',e.message));
      }
      // Also save approvedAmount if provided
      if(approvedAmount) {
        await pool.request()
          .input('id',sql.Int,req.params.id)
          .input('amt',sql.Decimal(12,2),parseFloat(approvedAmount)||null)
          .query('UPDATE Applications SET ApprovedAmount=@amt WHERE AppID=@id')
          .catch(()=>{}); // col may not exist yet — migrate.js will add it
      }
    } catch(e){ console.error('Notification error:',e.message); }

    res.json({ success:true, message:`Application ${status}!` });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// GET /api/officer/applications/:id — single application detail
router.get('/applications/:id', async (req, res) => {
  try {
    const pool = await poolPromise;
    const r = await pool.request().input('id',sql.Int,req.params.id)
      .query(`SELECT a.*,m.Name AS MemberName,m.FamilyID,m.Mobile,m.Address AS MemberEmail
              FROM Applications a JOIN Members m ON a.MemberID=m.MemberID
              WHERE a.AppID=@id`);
    if(!r.recordset.length) return res.status(404).json({success:false,message:'Not found'});
    res.json({success:true,application:r.recordset[0]});
  } catch(e){res.status(500).json({success:false,message:e.message});}
});

// GET /api/officer/members — all members with BPM info
router.get('/members', async (req, res) => {
  try {
    const pool = await poolPromise;
    const r = await pool.request().query(`
      SELECT MemberID,Name,Mobile,Role,FamilyID,City,State,Country,
             Occupation,AnnualIncome,IsBPMMember,BPMDept,BPMPosition,
             IsVerified,CreatedAt
      FROM Members ORDER BY CreatedAt DESC`);
    res.json({ success:true, members:r.recordset });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// GET /api/officer/workflow/:appID — workflow steps for an application
router.get('/workflow/:appID', async (req, res) => {
  try {
    const pool = await poolPromise;
    const r = await pool.request().input('id', sql.Int, req.params.appID)
      .query(`SELECT * FROM WorkflowSteps WHERE AppID=@id ORDER BY StepIndex`);
    res.json({ success:true, steps:r.recordset });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

module.exports = router;
