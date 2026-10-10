// routes/family.js — v4 FIXED: all fields, email shared within family, correct route order
const express = require('express');
const router  = express.Router();
const { sql, poolPromise } = require('../db');

function makeUID(memberID, count) {
  return `MBR-${String(memberID).padStart(4,'0')}-${String(count+1).padStart(4,'0')}`;
}

async function getFamilyCols(pool) {
  const r = await pool.request().query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='FamilyMembers'`);
  return new Set(r.recordset.map(x => x.COLUMN_NAME));
}

// GET /api/family/:memberID/income — BEFORE /:memberID
router.get('/:memberID/income', async (req, res) => {
  try {
    const pool = await poolPromise;
    const r = await pool.request().input('id', sql.Int, req.params.memberID)
      .query(`SELECT COUNT(*) AS totalMembers,
              ISNULL(SUM(MonthlyIncome),0) AS totalMonthlyIncome,
              ISNULL(SUM(MonthlyIncome),0)*12 AS totalAnnualIncome,
              SUM(CASE WHEN Status='Earning'   THEN 1 ELSE 0 END) AS earningMembers,
              SUM(CASE WHEN Status='Studying'  THEN 1 ELSE 0 END) AS studyingMembers,
              SUM(CASE WHEN Status='Dependent' THEN 1 ELSE 0 END) AS dependents
              FROM FamilyMembers WHERE MemberID=@id`);
    res.json({ success:true, income:r.recordset[0] });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// GET /api/family/:memberID — all family members with ALL fields
router.get('/:memberID', async (req, res) => {
  try {
    const pool = await poolPromise;
    const cols = await getFamilyCols(pool);
    const has  = c => cols.has(c);

    const base = ['FamilyMemberID','Name','Relation','Age','Occupation','MonthlyIncome','Status','AddedOn'];
    const optional = [
      [has('Gender'),       'Gender',       'NULL AS Gender'],
      [has('DOB'),          'DOB',          'NULL AS DOB'],
      [has('Education'),    'Education',    'NULL AS Education'],
      [has('School'),       'School',       'NULL AS School'],
      [has('BloodGroup'),   'BloodGroup',   'NULL AS BloodGroup'],
      [has('Married'),      'Married',      'NULL AS Married'],
      [has('Mobile'),       'Mobile',       'NULL AS Mobile'],
      [has('Email'),        'Email',        'NULL AS Email'],
      [has('UID'),          'UID',          'NULL AS UID'],
      [has('MedInsurance'), 'MedInsurance', '0 AS MedInsurance'],
      [has('MedInsType'),   'MedInsType',   'NULL AS MedInsType'],
      [has('MedInsAmount'), 'MedInsAmount', '0 AS MedInsAmount'],
      [has('LifeInsAmount'),'LifeInsAmount','0 AS LifeInsAmount'],
      [has('UpdatedAt'),    'UpdatedAt',    'NULL AS UpdatedAt'],
      // Student & address fields
      [has('Board'),        'Board',        'NULL AS Board'],
      [has('CurrentStd'),   'CurrentStd',   'NULL AS CurrentStd'],
      [has('Stream'),       'Stream',       'NULL AS Stream'],
      [has('AcadYear'),     'AcadYear',     'NULL AS AcadYear'],
      [has('LastResult'),   'LastResult',   'NULL AS LastResult'],
      [has('ResultStatus'), 'ResultStatus', 'NULL AS ResultStatus'],
      [has('StudentHostel'),'StudentHostel','NULL AS StudentHostel'],
      [has('Aspiration'),   'Aspiration',   'NULL AS Aspiration'],
      [has('Hobby'),        'Hobby',        'NULL AS Hobby'],
      [has('Building'),     'Building',     'NULL AS Building'],
      [has('Street'),       'Street',       'NULL AS Street'],
      [has('City'),         'City',         'NULL AS City'],
      [has('Pincode'),      'Pincode',      'NULL AS Pincode'],
      [has('State'),        'State',        'NULL AS State'],
      [has('Landmark'),     'Landmark',     'NULL AS Landmark'],
    ];
    const select = [...base, ...optional.map(([e,c,f])=>e?c:f)].join(',');

    const r = await pool.request().input('id', sql.Int, req.params.memberID)
      .query(`SELECT ${select} FROM FamilyMembers WHERE MemberID=@id
              ORDER BY CASE Relation
                WHEN 'Self' THEN 1 WHEN 'Spouse' THEN 2 WHEN 'Son' THEN 3
                WHEN 'Daughter' THEN 4 WHEN 'Father' THEN 5 WHEN 'Mother' THEN 6
                WHEN 'Grandfather' THEN 7 WHEN 'Grandmother' THEN 8
                WHEN 'Brother' THEN 9 WHEN 'Sister' THEN 10 ELSE 11 END, Name ASC`);
    res.json({ success:true, members:r.recordset });
  } catch(e) {
    console.error('Family GET error:', e.message);
    res.status(500).json({ success:false, message:e.message });
  }
});

// POST /api/family/add
router.post('/add', async (req, res) => {
  try {
    const {
      memberID, name, relation, gender, dob, age, occupation, education, school,
      bloodGroup, married, mobile, email,
      medInsurance, medInsType, medInsAmount, lifeInsAmount,
      monthlyIncome, status,
      // Student fields
      board, currentStd, stream, acadYear, lastResult, resultStatus, studentHostel,
      aspiration, hobby,
      // Address fields
      building, street, city, pincode, state, landmark, sameAddrAsHead
    } = req.body;
    if (!memberID || !name || !relation)
      return res.status(400).json({ success:false, message:'memberID, name and relation required' });

    const pool = await poolPromise;

    // Duplicate name check
    const dupCheck = await pool.request().input('n', sql.NVarChar(100), name.trim())
      .query(`SELECT fm.UID, m.Name AS HeadName, m.FamilyID
              FROM FamilyMembers fm JOIN Members m ON fm.MemberID=m.MemberID
              WHERE fm.Name COLLATE SQL_Latin1_General_CP1_CI_AS = @n`);
    if (dupCheck.recordset.length > 0) {
      const d = dupCheck.recordset[0];
      return res.status(409).json({ success:false, duplicate:true,
        message:`"${name}" is already registered under Family "${d.HeadName}" (UID: ${d.UID||'—'})` });
    }

    const cols = await getFamilyCols(pool);
    const has  = c => cols.has(c);

    const countR = await pool.request().input('id',sql.Int,memberID)
      .query('SELECT COUNT(*) AS cnt FROM FamilyMembers WHERE MemberID=@id');
    const uid = makeUID(memberID, countR.recordset[0].cnt);

    let insertCols = 'MemberID,Name,Relation,Age,Occupation,MonthlyIncome,Status';
    let insertVals = '@mid,@name,@rel,@age,@occ,@inc,@status';
    const q = pool.request()
      .input('mid',    sql.Int,          memberID)
      .input('name',   sql.NVarChar(100),name.trim())
      .input('rel',    sql.NVarChar(50), relation)
      .input('age',    sql.Int,          age||null)
      .input('occ',    sql.NVarChar(200),occupation||null)
      .input('inc',    sql.Decimal(10,2),parseFloat(monthlyIncome)||0)
      .input('status', sql.NVarChar(30), status||'Dependent');

    if(has('Gender'))      { insertCols+=',Gender';       insertVals+=',@g';      q.input('g',    sql.NVarChar(10),  gender||null); }
    if(has('DOB'))         { insertCols+=',DOB';          insertVals+=',@dob';    q.input('dob',  sql.Date,          dob||null); }
    if(has('Education'))   { insertCols+=',Education';    insertVals+=',@edu';    q.input('edu',  sql.NVarChar(100), education||null); }
    if(has('School'))      { insertCols+=',School';       insertVals+=',@school'; q.input('school',sql.NVarChar(200),school||null); }
    if(has('BloodGroup'))  { insertCols+=',BloodGroup';   insertVals+=',@blood';  q.input('blood',sql.NVarChar(5),   bloodGroup||null); }
    if(has('Married'))     { insertCols+=',Married';      insertVals+=',@married';q.input('married',sql.NVarChar(20),married||'Unmarried'); }
    if(has('Mobile'))      { insertCols+=',Mobile';       insertVals+=',@mobile'; q.input('mobile',sql.NVarChar(15), mobile||null); }
    if(has('Email'))       { insertCols+=',Email';        insertVals+=',@email';  q.input('email',sql.NVarChar(200), email||null); }
    if(has('MedInsurance')){ insertCols+=',MedInsurance'; insertVals+=',@mi';     q.input('mi',   sql.Bit,           medInsurance?1:0); }
    if(has('MedInsType'))  { insertCols+=',MedInsType';   insertVals+=',@mt';     q.input('mt',   sql.NVarChar(50),  medInsType||null); }
    if(has('MedInsAmount')){ insertCols+=',MedInsAmount'; insertVals+=',@ma';     q.input('ma',   sql.Decimal(12,2), parseFloat(medInsAmount)||0); }
    if(has('LifeInsAmount')){ insertCols+=',LifeInsAmount';insertVals+=',@la';    q.input('la',   sql.Decimal(12,2), parseFloat(lifeInsAmount)||0); }
    if(has('UID'))         { insertCols+=',UID';          insertVals+=',@uid';    q.input('uid',  sql.NVarChar(30),  uid); }
    // Student & address fields
    if(has('Board'))       { insertCols+=',Board';        insertVals+=',@brd';    q.input('brd',  sql.NVarChar(20),  board||null); }
    if(has('CurrentStd'))  { insertCols+=',CurrentStd';   insertVals+=',@cstd';   q.input('cstd', sql.NVarChar(10),  currentStd||null); }
    if(has('Stream'))      { insertCols+=',Stream';        insertVals+=',@strm';   q.input('strm', sql.NVarChar(100), stream||null); }
    if(has('AcadYear'))    { insertCols+=',AcadYear';      insertVals+=',@ay';     q.input('ay',   sql.NVarChar(15),  acadYear||null); }
    if(has('LastResult'))  { insertCols+=',LastResult';    insertVals+=',@lr';     q.input('lr',   sql.NVarChar(10),  lastResult?String(lastResult):null); }
    if(has('ResultStatus')){ insertCols+=',ResultStatus';  insertVals+=',@rs';     q.input('rs',   sql.NVarChar(20),  resultStatus||null); }
    if(has('StudentHostel')){ insertCols+=',StudentHostel';insertVals+=',@sh';    q.input('sh',   sql.NVarChar(5),   studentHostel||'no'); }
    if(has('Aspiration'))  { insertCols+=',Aspiration';    insertVals+=',@asp';    q.input('asp',  sql.NVarChar(200), aspiration||null); }
    if(has('Hobby'))       { insertCols+=',Hobby';          insertVals+=',@hob';   q.input('hob',  sql.NVarChar(200), hobby||null); }
    if(has('Building'))    { insertCols+=',Building';       insertVals+=',@bld';   q.input('bld',  sql.NVarChar(200), building||null); }
    if(has('Street'))      { insertCols+=',Street';         insertVals+=',@str';   q.input('str',  sql.NVarChar(200), street||null); }
    if(has('City'))        { insertCols+=',City';            insertVals+=',@cty';  q.input('cty',  sql.NVarChar(100), city||null); }
    if(has('Pincode'))     { insertCols+=',Pincode';         insertVals+=',@pin';  q.input('pin',  sql.NVarChar(20),  pincode||null); }
    if(has('State'))       { insertCols+=',State';           insertVals+=',@stt';  q.input('stt',  sql.NVarChar(100), state||null); }
    if(has('Landmark'))    { insertCols+=',Landmark';        insertVals+=',@lmk';  q.input('lmk',  sql.NVarChar(200), landmark||null); }

    const result = await q.query(
      `INSERT INTO FamilyMembers (${insertCols}) OUTPUT INSERTED.FamilyMemberID VALUES (${insertVals})`);
    res.json({ success:true, familyMemberID:result.recordset[0].FamilyMemberID, uid,
      message:`${name} added successfully! UID: ${uid}` });
  } catch(e) {
    console.error('Family ADD error:', e.message);
    res.status(500).json({ success:false, message:e.message });
  }
});

// PUT /api/family/:id — update member
router.put('/:id', async (req, res) => {
  try {
    const {
      name, relation, gender, dob, married, bloodGroup, mobile, email,
      education, school, occupation, monthlyIncome, status,
      medInsurance, medInsType, medInsAmount, lifeInsAmount, age,
      board, currentStd, stream, acadYear, lastResult, resultStatus, studentHostel,
      aspiration, hobby, building, street, city, pincode, state, landmark
    } = req.body;
    const pool = await poolPromise;
    const cols = await getFamilyCols(pool);
    const has  = c => cols.has(c);

    let sets = 'Name=@name,Relation=@rel,Age=@age,Occupation=@occ,MonthlyIncome=@inc,Status=@status';
    const q = pool.request()
      .input('id',   sql.Int,          req.params.id)
      .input('name', sql.NVarChar(100), (name||'').trim())
      .input('rel',  sql.NVarChar(50),  relation||'')
      .input('age',  sql.Int,           parseInt(age)||null)
      .input('occ',  sql.NVarChar(200), occupation||null)
      .input('inc',  sql.Decimal(10,2), parseFloat(monthlyIncome)||0)
      .input('status',sql.NVarChar(30), status||'Dependent');

    if(has('Gender'))      { sets+=',Gender=@g';         q.input('g',      sql.NVarChar(10),  gender||null); }
    if(has('DOB'))         { sets+=',DOB=@dob';          q.input('dob',    sql.Date,          dob||null); }
    if(has('Married'))     { sets+=',Married=@married';  q.input('married',sql.NVarChar(20),  married||'Unmarried'); }
    if(has('BloodGroup'))  { sets+=',BloodGroup=@blood'; q.input('blood',  sql.NVarChar(5),   bloodGroup||null); }
    if(has('Mobile'))      { sets+=',Mobile=@mobile';    q.input('mobile', sql.NVarChar(15),  mobile||null); }
    if(has('Email'))       { sets+=',Email=@email';      q.input('email',  sql.NVarChar(200), email||null); }
    if(has('Education'))   { sets+=',Education=@edu';    q.input('edu',    sql.NVarChar(100), education||null); }
    if(has('School'))      { sets+=',School=@school';    q.input('school', sql.NVarChar(200), school||null); }
    if(has('MedInsurance')){ sets+=',MedInsurance=@mi';  q.input('mi',     sql.Bit,           medInsurance?1:0); }
    if(has('MedInsType'))  { sets+=',MedInsType=@mt';    q.input('mt',     sql.NVarChar(50),  medInsType||null); }
    if(has('MedInsAmount')){ sets+=',MedInsAmount=@ma';  q.input('ma',     sql.Decimal(12,2), parseFloat(medInsAmount)||0); }
    if(has('LifeInsAmount')){ sets+=',LifeInsAmount=@la';q.input('la',     sql.Decimal(12,2), parseFloat(lifeInsAmount)||0); }
    if(has('Board'))        { sets+=',Board=@brd';        q.input('brd',  sql.NVarChar(20),  board||null); }
    if(has('CurrentStd'))   { sets+=',CurrentStd=@cstd';  q.input('cstd', sql.NVarChar(10),  currentStd||null); }
    if(has('Stream'))       { sets+=',Stream=@strm';       q.input('strm', sql.NVarChar(100), stream||null); }
    if(has('AcadYear'))     { sets+=',AcadYear=@ay';       q.input('ay',   sql.NVarChar(15),  acadYear||null); }
    if(has('LastResult'))   { sets+=',LastResult=@lr';     q.input('lr',   sql.NVarChar(10),  lastResult?String(lastResult):null); }
    if(has('ResultStatus')) { sets+=',ResultStatus=@rs';   q.input('rs',   sql.NVarChar(20),  resultStatus||null); }
    if(has('StudentHostel')){ sets+=',StudentHostel=@sh';  q.input('sh',   sql.NVarChar(5),   studentHostel||'no'); }
    if(has('Aspiration'))   { sets+=',Aspiration=@asp';    q.input('asp',  sql.NVarChar(200), aspiration||null); }
    if(has('Hobby'))        { sets+=',Hobby=@hob';          q.input('hob',  sql.NVarChar(200), hobby||null); }
    if(has('Building'))     { sets+=',Building=@bld';       q.input('bld',  sql.NVarChar(200), building||null); }
    if(has('Street'))       { sets+=',Street=@str2';        q.input('str2', sql.NVarChar(200), street||null); }
    if(has('City'))         { sets+=',City=@cty';            q.input('cty',  sql.NVarChar(100), city||null); }
    if(has('Pincode'))      { sets+=',Pincode=@pin';         q.input('pin',  sql.NVarChar(20),  pincode||null); }
    if(has('State'))        { sets+=',State=@stt';           q.input('stt',  sql.NVarChar(100), state||null); }
    if(has('Landmark'))     { sets+=',Landmark=@lmk';        q.input('lmk',  sql.NVarChar(200), landmark||null); }
    if(has('UpdatedAt'))   { sets+=',UpdatedAt=GETDATE()'; }

    await q.query(`UPDATE FamilyMembers SET ${sets} WHERE FamilyMemberID=@id`);
    res.json({ success:true, message:'Member updated!' });
  } catch(e) {
    console.error('Family PUT error:', e.message);
    res.status(500).json({ success:false, message:e.message });
  }
});

// DELETE /api/family/:id
router.delete('/:id', async (req, res) => {
  try {
    const pool = await poolPromise;
    await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM FamilyMembers WHERE FamilyMemberID=@id');
    res.json({ success:true, message:'Member removed' });
  } catch(e) { res.status(500).json({ success:false, message:e.message }); }
});

// POST /api/family/register-full
router.post('/register-full', async (req, res) => {
  try {
    const { mobile, headName, address, email, city, state, pincode, bizType, bizAddr, rationCard, members } = req.body;
    if (!mobile || !headName || !members?.length)
      return res.status(400).json({ success:false, message:'mobile, headName and members required' });
    const pool = await poolPromise;
    for (const m of members) {
      const dup = await pool.request().input('n', sql.NVarChar(100), m.name.trim())
        .query(`SELECT fm.UID, mem.Name AS HeadName FROM FamilyMembers fm
                JOIN Members mem ON fm.MemberID=mem.MemberID
                WHERE fm.Name COLLATE SQL_Latin1_General_CP1_CI_AS = @n`);
      if (dup.recordset.length > 0) {
        const d = dup.recordset[0];
        return res.status(409).json({ success:false, duplicate:true,
          message:`"${m.name}" already registered under "${d.HeadName}" (UID: ${d.UID||'—'})` });
      }
    }
    let memberRec = await pool.request().input('mob',sql.NVarChar(15),mobile)
      .query('SELECT MemberID,FamilyID FROM Members WHERE Mobile=@mob');
    let memberID, famID;
    if (memberRec.recordset.length > 0) {
      memberID=memberRec.recordset[0].MemberID; famID=memberRec.recordset[0].FamilyID||('FAM-'+Date.now().toString(36).toUpperCase());
    } else {
      famID='FAM-'+Date.now().toString(36).toUpperCase();
      const bcrypt=require('bcryptjs'), tempHash=await bcrypt.hash('TempPass@'+mobile.slice(-4),10);
      const ins=await pool.request()
        .input('mob',sql.NVarChar(15),mobile).input('n',sql.NVarChar(100),headName.trim())
        .input('h',sql.NVarChar(255),tempHash).input('city',sql.NVarChar(100),city||null)
        .input('state',sql.NVarChar(100),state||null).input('addr',sql.NVarChar(500),address||null)
        .input('pin',sql.NVarChar(20),pincode||null).input('fid',sql.NVarChar(50),famID)
        .query(`INSERT INTO Members (Mobile,Name,PasswordHash,City,State,Address,Pincode,FamilyID,Role,IsVerified)
                OUTPUT INSERTED.MemberID VALUES (@mob,@n,@h,@city,@state,@addr,@pin,@fid,'Member',1)`);
      memberID=ins.recordset[0].MemberID;
    }
    await pool.request().input('id',sql.Int,memberID).input('city',sql.NVarChar(100),city||null)
      .input('state',sql.NVarChar(100),state||null).input('addr',sql.NVarChar(500),address||null)
      .input('pin',sql.NVarChar(20),pincode||null).input('biz',sql.NVarChar(100),bizType||null).input('fid',sql.NVarChar(50),famID)
      .query(`UPDATE Members SET City=@city,State=@state,Address=@addr,Pincode=@pin,Occupation=@biz,FamilyID=@fid WHERE MemberID=@id`);
    const cols=await getFamilyCols(pool);
    const has=c=>cols.has(c);
    const saved=[];
    for(let i=0;i<members.length;i++){
      const m=members[i];
      const cnt=await pool.request().input('id',sql.Int,memberID).query('SELECT COUNT(*) AS cnt FROM FamilyMembers WHERE MemberID=@id');
      const uid=makeUID(memberID,cnt.recordset[0].cnt);
      let ic='MemberID,Name,Relation,Status', iv='@mid,@name,@rel,@st';
      const q2=pool.request().input('mid',sql.Int,memberID).input('name',sql.NVarChar(100),m.name.trim())
        .input('rel',sql.NVarChar(50),m.relation).input('st',sql.NVarChar(30),m.edu&&!m.edu.includes('Illiterate')?'Studying':'Dependent');
      if(has('Gender')){ic+=',Gender';iv+=',@g';q2.input('g',sql.NVarChar(10),m.gender||null);}
      if(has('DOB')){ic+=',DOB';iv+=',@dob';q2.input('dob',sql.Date,m.dob||null);}
      if(has('Married')){ic+=',Married';iv+=',@married';q2.input('married',sql.NVarChar(20),m.married||'Unmarried');}
      if(has('BloodGroup')){ic+=',BloodGroup';iv+=',@blood';q2.input('blood',sql.NVarChar(5),m.blood||null);}
      if(has('Education')){ic+=',Education';iv+=',@edu';q2.input('edu',sql.NVarChar(100),m.edu||null);}
      if(has('School')){ic+=',School';iv+=',@school';q2.input('school',sql.NVarChar(200),m.school||null);}
      if(has('Mobile')){ic+=',Mobile';iv+=',@mobile';q2.input('mobile',sql.NVarChar(15),m.mobile||null);}
      if(has('MedInsurance')){ic+=',MedInsurance';iv+=',@mi';q2.input('mi',sql.Bit,m.medIns==='Yes'?1:0);}
      if(has('UID')){ic+=',UID';iv+=',@uid';q2.input('uid',sql.NVarChar(30),uid);}
      await q2.query(`INSERT INTO FamilyMembers (${ic}) VALUES (${iv})`);
      saved.push({name:m.name,uid});
    }
    res.json({success:true,memberID,familyID:famID,members:saved,message:`Family registered with ${members.length} member(s)!`});
  } catch(e){console.error('register-full error:',e.message);res.status(500).json({success:false,message:e.message});}
});

module.exports = router;
