// routes/members.js — v4 FIXED: correct route order, all columns dynamic
const express    = require('express');
const router     = express.Router();
const { sql, poolPromise } = require('../db');

function toProperCase(s) {
  if (!s) return s;
  return s.trim().replace(/\b\w+/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}

async function getCols(pool, table) {
  const r = await pool.request().input('t', sql.NVarChar(100), table)
    .query('SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME=@t');
  return new Set(r.recordset.map(x => x.COLUMN_NAME));
}

// ── SPECIFIC ROUTES FIRST (before parameterised /:id) ─────────

// GET /api/members/search/name?q=
router.get('/search/name', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 2) return res.json({ success: true, found: false });
    const pool = await poolPromise;
    const r = await pool.request().input('q', sql.NVarChar(100), q.trim())
      .query(`SELECT fm.FamilyMemberID, fm.Name, fm.Relation, fm.UID,
              m.Name AS HeadName, m.FamilyID, m.Mobile AS HeadMobile
              FROM FamilyMembers fm JOIN Members m ON fm.MemberID = m.MemberID
              WHERE fm.Name COLLATE SQL_Latin1_General_CP1_CI_AS = @q`);
    if (r.recordset.length > 0) {
      const d = r.recordset[0];
      return res.json({ success: true, found: true,
        message: `"${q}" already registered under "${d.HeadName}" (UID: ${d.UID})`,
        duplicate: d });
    }
    res.json({ success: true, found: false });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET /api/members/search/email?q=
router.get('/search/email', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 5) return res.json({ success: true, found: false });
    const pool = await poolPromise;
    const cols = await getCols(pool, 'Members');
    let qry = 'SELECT Name AS headName FROM Members WHERE Mobile=@q';
    if (cols.has('Email')) qry += ' UNION SELECT Name AS headName FROM Members WHERE LOWER(Email)=LOWER(@q)';
    const r = await pool.request().input('q', sql.NVarChar(200), q.trim()).query(qry);
    if (r.recordset.length > 0)
      return res.json({ success: true, found: true, headName: r.recordset[0].headName });
    res.json({ success: true, found: false });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ── PARAMETERISED ROUTES ──────────────────────────────────────

// GET /api/members/:id/summary
router.get('/:id/summary', async (req, res) => {
  try {
    const pool = await poolPromise, id = req.params.id;
    const [fam, apps, recent] = await Promise.all([
      pool.request().input('id', sql.Int, id).query(
        `SELECT COUNT(*) AS total,
          SUM(CASE WHEN Status='Earning'   THEN 1 ELSE 0 END) AS earning,
          SUM(CASE WHEN Status='Studying'  THEN 1 ELSE 0 END) AS studying,
          SUM(CASE WHEN Status='Dependent' THEN 1 ELSE 0 END) AS dependents
        FROM FamilyMembers WHERE MemberID=@id`),
      pool.request().input('id', sql.Int, id).query(
        `SELECT COUNT(*) AS total,
          SUM(CASE WHEN Status='Pending'  THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN Status='Approved' THEN 1 ELSE 0 END) AS approved
        FROM Applications WHERE MemberID=@id`),
      pool.request().input('id', sql.Int, id).query(
        `SELECT TOP 3 AppID,AppUID,AppType,StudentName,EligibilityTier,
               MaxLoanAmount,RequestedAmount,Status,SubmittedOn
        FROM Applications WHERE MemberID=@id ORDER BY SubmittedOn DESC`),
    ]);
    res.json({ success: true,
      family: fam.recordset[0],
      applications: apps.recordset[0],
      recentApplications: recent.recordset });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET /api/members/:id
router.get('/:id', async (req, res) => {
  try {
    const pool = await poolPromise;
    const cols = await getCols(pool, 'Members');
    const has  = c => cols.has(c);

    // Always-present base columns
    const base = ['MemberID','Name','Mobile','Role','FamilyID','PreferredLanguage',
                  'AnnualIncome','Occupation','Address','Pincode','CreatedAt'];

    // Optional columns — fallback to NULL/default if missing
    const optional = [
      [has('DOB'),              'DOB',              'NULL AS DOB'],
      [has('Gender'),           'Gender',           'NULL AS Gender'],
      [has('Email'),            'Email',            'NULL AS Email'],
      [has('BloodGroup'),       'BloodGroup',       'NULL AS BloodGroup'],
      [has('Married'),          'Married',          "NULL AS Married"],
      [has('FamilyMemberCount'),'FamilyMemberCount','NULL AS FamilyMemberCount'],
      [has('Building'),         'Building',         'NULL AS Building'],
      [has('Street'),           'Street',           'NULL AS Street'],
      [has('Area'),             'Area',             'NULL AS Area'],
      [has('Landmark'),         'Landmark',         'NULL AS Landmark'],
      [has('City'),             'City',             'NULL AS City'],
      [has('State'),            'State',            'NULL AS State'],
      [has('Country'),          'Country',          "'India' AS Country"],
      [has('BizAddress'),       'BizAddress',       'NULL AS BizAddress'],
      [has('RationCard'),       'RationCard',       'NULL AS RationCard'],
      [has('BharaparSince'),    'BharaparSince',    'NULL AS BharaparSince'],
      [has('MedInsurance'),     'MedInsurance',     '0 AS MedInsurance'],
      [has('MedInsType'),       'MedInsType',       'NULL AS MedInsType'],
      [has('MedInsAmount'),     'MedInsAmount',     '0 AS MedInsAmount'],
      [has('LifeInsAmount'),    'LifeInsAmount',     '0 AS LifeInsAmount'],
      [has('IsBPMMember'),      'IsBPMMember',      '0 AS IsBPMMember'],
      [has('BPMDept'),          'BPMDept',          'NULL AS BPMDept'],
      [has('BPMPosition'),      'BPMPosition',      'NULL AS BPMPosition'],
      [has('BPMMemberSince'),   'BPMMemberSince',   'NULL AS BPMMemberSince'],
      [has('BPMTerm'),          'BPMTerm',          'NULL AS BPMTerm'],
      [has('UpdatedAt'),        'UpdatedAt',        'NULL AS UpdatedAt'],
    ];

    const sel = [
      ...base,
      ...optional.map(([exists, col, fallback]) => exists ? col : fallback)
    ].join(',');

    const r = await pool.request().input('id', sql.Int, req.params.id)
      .query(`SELECT ${sel} FROM Members WHERE MemberID=@id`);

    if (!r.recordset.length)
      return res.status(404).json({ success: false, message: 'Member not found' });

    const m = r.recordset[0];

    // Profile completeness — only fields that definitely exist
    const checks = { 'Date of Birth': m.DOB, 'Gender': m.Gender, 'Occupation': m.Occupation };
    if (has('Email'))   checks['Email']   = m.Email;
    if (has('City'))    checks['City']    = m.City;
    if (has('Country')) checks['Country'] = m.Country;

    const missing = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
    m.profileComplete = missing.length === 0;
    m.profileMissing  = missing;
    m.profilePct      = Math.round(((Object.keys(checks).length - missing.length) / Object.keys(checks).length) * 100);

    res.json({ success: true, member: m });
  } catch (e) {
    console.error('Members GET error:', e.message);
    res.status(500).json({ success: false, message: e.message });
  }
});

// PUT /api/members/:id
router.put('/:id', async (req, res) => {
  try {
    let {
      name, dob, gender, building, street, area, landmark,
      city, state, country, pincode,
      occupation, annualIncome, preferredLanguage,
      isBPMMember, bpmDept, bpmPosition, bpmMemberSince, bpmTerm, bharaparSince,
      email, blood, married, familyCount, bizAddress, rationCard,
      medInsurance, medInsType, medInsAmount, lifeInsAmount,
    } = req.body;

    // Proper case
    name     = toProperCase(name);
    city     = toProperCase(city);
    area     = toProperCase(area);
    landmark = landmark ? landmark.trim() : landmark;
    building = building ? building.trim() : building;
    street   = street   ? street.trim()   : street;

    const address = [building, street, area, landmark, city, state, pincode, country]
      .filter(Boolean).join(', ');

    const pool = await poolPromise;
    const cols = await getCols(pool, 'Members');
    const has  = c => cols.has(c);

    // Always-safe SET (columns guaranteed to exist)
    let sets = 'Name=@n, Occupation=@occ, AnnualIncome=@inc, PreferredLanguage=@lang, IsBPMMember=@bpm, BPMDept=@bdept, BPMPosition=@bpos';
    if (has('UpdatedAt')) sets += ', UpdatedAt=GETDATE()';



    const q2 = pool.request()
      .input('id',    sql.Int,          req.params.id)
      .input('n',     sql.NVarChar(100), name || '')
      .input('occ',   sql.NVarChar(200), occupation || null)
      .input('inc',   sql.Decimal(12,2), parseFloat(annualIncome) || 0)
      .input('lang',  sql.NVarChar(10),  preferredLanguage || 'en')
      .input('bpm',   sql.Bit,           isBPMMember ? 1 : 0)
      .input('bdept', sql.NVarChar(100), bpmDept || null)
      .input('bpos',  sql.NVarChar(100), bpmPosition || null);

    if (has('Address'))          { sets+=',Address=@addr';       q2.input('addr',    sql.NVarChar(500), address||null); }
    if (has('DOB'))              { sets+=',DOB=@dob';            q2.input('dob',     sql.Date,          dob||null); }
    if (has('Gender'))           { sets+=',Gender=@g';           q2.input('g',       sql.NVarChar(10),  gender||null); }
    if (has('Building'))         { sets+=',Building=@bldg';      q2.input('bldg',    sql.NVarChar(200), building||null); }
    if (has('Street'))           { sets+=',Street=@str';         q2.input('str',     sql.NVarChar(200), street||null); }
    if (has('Area'))             { sets+=',Area=@area2';         q2.input('area2',   sql.NVarChar(200), area||null); }
    if (has('Landmark'))         { sets+=',Landmark=@lmk';       q2.input('lmk',     sql.NVarChar(200), landmark||null); }
    if (has('City'))             { sets+=',City=@city';          q2.input('city',    sql.NVarChar(100), city||null); }
    if (has('State'))            { sets+=',State=@state';        q2.input('state',   sql.NVarChar(100), state||null); }
    if (has('Country'))          { sets+=',Country=@cntry';      q2.input('cntry',   sql.NVarChar(100), country||'India'); }
    if (has('Pincode'))          { sets+=',Pincode=@pin';        q2.input('pin',     sql.NVarChar(20),  pincode||null); }
    if (has('Email'))            { sets+=',Email=@email';        q2.input('email',   sql.NVarChar(200), email||null); }
    if (has('BloodGroup'))       { sets+=',BloodGroup=@blood';   q2.input('blood',   sql.NVarChar(5),   blood||null); }
    if (has('Married'))          { sets+=',Married=@married';    q2.input('married', sql.NVarChar(20),  married||null); }
    if (has('FamilyMemberCount')){ sets+=',FamilyMemberCount=@fc';q2.input('fc',     sql.Int,           familyCount?parseInt(familyCount):null); }
    if (has('BizAddress'))       { sets+=',BizAddress=@biz';     q2.input('biz',     sql.NVarChar(500), bizAddress||null); }
    if (has('RationCard'))       { sets+=',RationCard=@rc';      q2.input('rc',      sql.NVarChar(50),  rationCard||null); }
    if (has('MedInsurance'))     { sets+=',MedInsurance=@mi';    q2.input('mi',      sql.Bit,           medInsurance?1:0); }
    if (has('MedInsType'))       { sets+=',MedInsType=@mt';      q2.input('mt',      sql.NVarChar(50),  medInsType||null); }
    if (has('MedInsAmount'))     { sets+=',MedInsAmount=@ma';    q2.input('ma',      sql.Decimal(12,2), parseFloat(medInsAmount)||0); }
    if (has('LifeInsAmount'))    { sets+=',LifeInsAmount=@la';   q2.input('la',      sql.Decimal(12,2), parseFloat(lifeInsAmount)||0); }
    if (has('BharaparSince'))    { sets+=',BharaparSince=@bs';   q2.input('bs',      sql.Date,          bharaparSince||null); }
    if (has('BPMMemberSince'))   { sets+=',BPMMemberSince=@bms'; q2.input('bms',     sql.Date,          bpmMemberSince||null); }
    if (has('BPMTerm'))          { sets+=',BPMTerm=@bt';         q2.input('bt',      sql.NVarChar(20),  bpmTerm||null); }

    await q2.query(`UPDATE Members SET ${sets} WHERE MemberID=@id`);
    res.json({ success: true, message: 'Profile updated successfully!' });
  } catch (e) {
    console.error('Members PUT error:', e.message);
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
