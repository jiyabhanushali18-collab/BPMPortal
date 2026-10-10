// routes/dashboard.js
const express = require('express');
const router  = express.Router();
const { sql, poolPromise } = require('../db');

router.get('/:memberID', async (req, res) => {
  try {
    const pool = await poolPromise;
    const id   = req.params.memberID;
    const [member, fam, apps, recent] = await Promise.all([
      pool.request().input('id', sql.Int, id).query(`SELECT MemberID,Name,Mobile,Role,FamilyID,Gender,Occupation,AnnualIncome,CreatedAt FROM Members WHERE MemberID=@id`),
      pool.request().input('id', sql.Int, id).query(`SELECT COUNT(*) AS total, SUM(CASE WHEN Status='Earning' THEN 1 ELSE 0 END) AS earning, SUM(CASE WHEN Status='Studying' THEN 1 ELSE 0 END) AS studying, SUM(CASE WHEN Status='Dependent' THEN 1 ELSE 0 END) AS dependents FROM FamilyMembers WHERE MemberID=@id`),
      pool.request().input('id', sql.Int, id).query(`SELECT COUNT(*) AS total, SUM(CASE WHEN Status='Pending' THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN Status='Approved' THEN 1 ELSE 0 END) AS approved FROM Applications WHERE MemberID=@id`),
      pool.request().input('id', sql.Int, id).query(`SELECT TOP 3 AppID,AppType,StudentName,EligibilityTier,MaxLoanAmount,Status,SubmittedOn FROM Applications WHERE MemberID=@id ORDER BY SubmittedOn DESC`)
    ]);
    if (!member.recordset.length) return res.status(404).json({ success: false, message: 'Member not found' });
    res.json({ success: true, member: member.recordset[0], family: fam.recordset[0], applications: apps.recordset[0], recentApplications: recent.recordset });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

module.exports = router;