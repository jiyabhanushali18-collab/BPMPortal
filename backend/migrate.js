// migrate.js — Auto-add missing columns at server startup
// Safe to run multiple times — uses IF NOT EXISTS checks

const { sql, poolPromise } = require('./db');

const MEMBERS_COLUMNS = [
  // column name, SQL type
  ['Email',            'NVARCHAR(200) NULL'],
  ['BloodGroup',       'NVARCHAR(5) NULL'],
  ['Married',          "NVARCHAR(20) NULL DEFAULT 'Unmarried'"],
  ['FamilyMemberCount','INT NULL'],
  ['Building',         'NVARCHAR(200) NULL'],
  ['Area',             'NVARCHAR(200) NULL'],
  ['Landmark',         'NVARCHAR(200) NULL'],
  ['BizAddress',       'NVARCHAR(500) NULL'],
  ['RationCard',       'NVARCHAR(50) NULL'],
  ['MedInsurance',     'BIT DEFAULT 0'],
  ['MedInsType',       'NVARCHAR(50) NULL'],
  ['MedInsAmount',     'DECIMAL(12,2) DEFAULT 0'],
  ['LifeInsAmount',    'DECIMAL(12,2) DEFAULT 0'],
  ['BharaparSince',    'DATE NULL'],
  ['BPMTerm',          'NVARCHAR(20) NULL'],
  ['Gender',           'NVARCHAR(10) NULL'],
  ['DOB',              'DATE NULL'],
  ['Street',           'NVARCHAR(200) NULL'],
  ['City',             'NVARCHAR(100) NULL'],
  ['State',            'NVARCHAR(100) NULL'],
  ["Country",          "NVARCHAR(100) DEFAULT 'India'"],
  ['Pincode',          'NVARCHAR(20) NULL'],
  ['Address',          'NVARCHAR(500) NULL'],
  ['UpdatedAt',        'DATETIME DEFAULT GETDATE()'],
  ['IsBPMMember',      'BIT DEFAULT 0'],
  ['BPMDept',          'NVARCHAR(100) NULL'],
  ['BPMPosition',      'NVARCHAR(100) NULL'],
  ['BPMMemberSince',   'DATE NULL'],
];

const FAMILY_COLUMNS = [
  ['Gender',       'NVARCHAR(10) NULL'],
  ['DOB',          'DATE NULL'],
  ['BloodGroup',   'NVARCHAR(5) NULL'],
  ['Married',      "NVARCHAR(20) DEFAULT 'Unmarried'"],
  ['Mobile',       'NVARCHAR(15) NULL'],
  ['Education',    'NVARCHAR(100) NULL'],
  ['School',       'NVARCHAR(200) NULL'],
  ['MedInsurance', 'BIT DEFAULT 0'],
  ['MedInsType',   'NVARCHAR(50) NULL'],
  ['MedInsAmount', 'DECIMAL(12,2) DEFAULT 0'],
  ['LifeInsAmount','DECIMAL(12,2) DEFAULT 0'],
  ['Email',        'NVARCHAR(200) NULL'],
  ['UID',          'NVARCHAR(30) NULL'],
  ['AddedOn',      'DATETIME DEFAULT GETDATE()'],
  ['UpdatedAt',    'DATETIME DEFAULT GETDATE()'],
  // Student & address columns
  ['Board',        'NVARCHAR(20) NULL'],
  ['CurrentStd',   'NVARCHAR(10) NULL'],
  ['Stream',       'NVARCHAR(100) NULL'],
  ['AcadYear',     'NVARCHAR(15) NULL'],
  ['LastResult',   'NVARCHAR(10) NULL'],
  ['ResultStatus', 'NVARCHAR(20) NULL'],
  ['StudentHostel','NVARCHAR(5) NULL'],
  ['Aspiration',   'NVARCHAR(200) NULL'],
  ['Hobby',        'NVARCHAR(200) NULL'],
  ['Building',     'NVARCHAR(200) NULL'],
  ['Street',       'NVARCHAR(200) NULL'],
  ['City',         'NVARCHAR(100) NULL'],
  ['Pincode',      'NVARCHAR(20) NULL'],
  ['State',        'NVARCHAR(100) NULL'],
  ['Landmark',     'NVARCHAR(200) NULL'],
];

async function runMigration() {
  try {
    const pool = await poolPromise;
    console.log('🔄 Running database migration...');
    let added = 0;

    for (const [col, type] of MEMBERS_COLUMNS) {
      const check = await pool.request()
        .input('col', sql.NVarChar(100), col)
        .query(`SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS 
                WHERE TABLE_NAME='Members' AND COLUMN_NAME=@col`);
      if (check.recordset[0].cnt === 0) {
        await pool.request().query(`ALTER TABLE Members ADD ${col} ${type}`);
        console.log(`  ✅ Added Members.${col}`);
        added++;
      }
    }

    for (const [col, type] of FAMILY_COLUMNS) {
      const check = await pool.request()
        .input('col', sql.NVarChar(100), col)
        .query(`SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS 
                WHERE TABLE_NAME='FamilyMembers' AND COLUMN_NAME=@col`);
      if (check.recordset[0].cnt === 0) {
        await pool.request().query(`ALTER TABLE FamilyMembers ADD ${col} ${type}`);
        console.log(`  ✅ Added FamilyMembers.${col}`);
        added++;
      }
    }

    // ── Applications table columns ──────────────────────────────
    const APPLICATIONS_COLUMNS = [
      // Core columns that may be missing if table was created early
      ['FamilyMemberID', 'INT NULL'],  // FK — no inline FK constraint on ALTER
      ['Country',          "NVARCHAR(100) DEFAULT 'India'"],
      ['EduLevel',         'NVARCHAR(50) NULL'],
      ['Stream',           'NVARCHAR(100) NULL'],
      ['LastMarks',        'DECIMAL(5,2) NULL'],
      ['Achievements',     'NVARCHAR(500) NULL'],
      ['RequestedAmount',  'DECIMAL(12,2) DEFAULT 0'],
      ['TotalExpenses',    'DECIMAL(12,2) DEFAULT 0'],
      ['ParentContrib',    'DECIMAL(12,2) DEFAULT 0'],
      ['OtherScholarship', 'DECIMAL(12,2) DEFAULT 0'],
      ['Reason',           'NVARCHAR(500) NULL'],
  ['ApprovedAmount','DECIMAL(12,2) NULL'],
  ['ExtraGrantAmt','DECIMAL(12,2) NULL'],
  ['ExtraGrantReason','NVARCHAR(500) NULL'],
      ['FatherOccupation', 'NVARCHAR(100) NULL'],
      ['MotherOccupation', 'NVARCHAR(100) NULL'],
      ['InstitutionName',  'NVARCHAR(200) NULL'],
      ['HostelRequired',   'BIT DEFAULT 0'],
      ['DocsReady',        'INT DEFAULT 0'],
      ['DocsData',         'NVARCHAR(MAX) NULL'],
      ['ScholarshipType',  'NVARCHAR(50) NULL'],
      ['GuarantorName',    'NVARCHAR(100) NULL'],
      ['Dependents',       'INT DEFAULT 0'],
      ['SiblingsInCollege','INT DEFAULT 0'],
      ['FamilyIncome',     'DECIMAL(12,2) DEFAULT 0'],
      ['MaxLoanAmount',    'DECIMAL(12,2) DEFAULT 0'],
      ['EligibilityTier',  'NVARCHAR(50) NULL'],
      ['Duration',         'INT DEFAULT 4'],
      ['AnnualFees',       'DECIMAL(12,2) DEFAULT 0'],
      ['FatherIncome',     'DECIMAL(12,2) DEFAULT 0'],
      ['MotherIncome',     'DECIMAL(12,2) DEFAULT 0'],
      ['OtherIncome',      'DECIMAL(12,2) DEFAULT 0'],
      ['ApproverType',     'NVARCHAR(50) NULL'],
      ['CollegeName',      'NVARCHAR(200) NULL'],
    ];
    for (const [col, type] of APPLICATIONS_COLUMNS) {
      try {
        const check = await pool.request()
          .input('col', sql.NVarChar(100), col)
          .query(`SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS
                  WHERE TABLE_NAME='Applications' AND COLUMN_NAME=@col`);
        if (check.recordset[0].cnt === 0) {
          await pool.request().query(`ALTER TABLE Applications ADD ${col} ${type}`);
          console.log(`  ✅ Added Applications.${col}`);
          added++;
        }
      } catch(colErr) { console.warn(`  ⚠ Applications.${col}: ${colErr.message}`); }
    }

    if (added === 0) {
      console.log('  ✓ Database schema is up to date (no changes needed)');
    } else {
      console.log(`  ✅ Migration complete — ${added} column(s) added`);
    }
  } catch (e) {
    console.error('  ⚠️  Migration error (non-fatal):', e.message);
    // Don't crash server — just log
  }
}

module.exports = { runMigration };
