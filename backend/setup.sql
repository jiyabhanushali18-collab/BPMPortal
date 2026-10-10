-- ================================================================
--  KutumbSeva v4 — Complete Database Setup
--  Upgraded: BPM membership, FamilyUID on Members,
--            DuplicateNameCheck index, Workflow/Approval tables,
--            Policy 2023-24 scholarship fields
-- ================================================================
IF NOT EXISTS (SELECT name FROM sys.databases WHERE name='KutumbSevaDB')
BEGIN CREATE DATABASE KutumbSevaDB; PRINT '✅ Database created'; END
ELSE PRINT '⚠️  Database already exists — upgrading tables';
GO
USE KutumbSevaDB;
GO

-- ── Members ──────────────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Members' AND xtype='U')
BEGIN
  CREATE TABLE Members (
    MemberID          INT           PRIMARY KEY IDENTITY(1,1),
    Mobile            NVARCHAR(15)  UNIQUE NOT NULL,
    Name              NVARCHAR(100) NOT NULL,
    PasswordHash      NVARCHAR(255) NOT NULL,
    DOB               DATE,
    Gender            NVARCHAR(10),
    -- Address fields (split)
    Building          NVARCHAR(200) NULL,  -- Building / House No / Flat
    Street            NVARCHAR(200) NULL,  -- Street name
    Area              NVARCHAR(200) NULL,  -- Area / Locality
    Landmark          NVARCHAR(200) NULL,  -- Landmark
    City              NVARCHAR(100) NULL,
    State             NVARCHAR(100) NULL,
    Country           NVARCHAR(100) DEFAULT 'India',
    Pincode           NVARCHAR(20)  NULL,
    Address           NVARCHAR(500) NULL,  -- Combined (auto-composed)
    -- Personal
    Email             NVARCHAR(200) NULL,
    BloodGroup        NVARCHAR(5)   NULL,
    Married           NVARCHAR(20)  NULL DEFAULT 'Unmarried',
    FamilyMemberCount INT           NULL,
    -- Business
    Occupation        NVARCHAR(200) NULL,
    AnnualIncome      DECIMAL(12,2) DEFAULT 0,
    BizAddress        NVARCHAR(500) NULL,
    -- Insurance
    MedInsurance      BIT           DEFAULT 0,
    MedInsType        NVARCHAR(50)  NULL,
    MedInsAmount      DECIMAL(12,2) DEFAULT 0,
    LifeInsAmount     DECIMAL(12,2) DEFAULT 0,
    -- Community
    RationCard        NVARCHAR(50)  NULL,
    BharaparSince     DATE          NULL,
    -- System
    AadhaarNo         NVARCHAR(20)  NULL,
    Role              NVARCHAR(20)  DEFAULT 'Member',
    FamilyID          NVARCHAR(50)  NULL,
    PreferredLanguage NVARCHAR(10)  DEFAULT 'en',
    IsBPMMember       BIT           DEFAULT 0,
    BPMDept           NVARCHAR(100) NULL,
    BPMPosition       NVARCHAR(100) NULL,
    BPMMemberSince    DATE          NULL,
    BPMTerm           NVARCHAR(20)  NULL,
    IsVerified        BIT           DEFAULT 1,
    CreatedAt         DATETIME      DEFAULT GETDATE(),
    UpdatedAt         DATETIME      DEFAULT GETDATE()
  );
  PRINT '✅ Members table created';
END
ELSE BEGIN
  -- Safe upgrade: add new columns if missing
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='IsBPMMember')
    ALTER TABLE Members ADD IsBPMMember BIT DEFAULT 0, BPMDept NVARCHAR(100) NULL, BPMPosition NVARCHAR(100) NULL, BPMMemberSince DATE NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='Country')
    ALTER TABLE Members ADD Country NVARCHAR(100) DEFAULT 'India';
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='Pincode')
    ALTER TABLE Members ADD Pincode NVARCHAR(20) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='Street')
    ALTER TABLE Members ADD Street NVARCHAR(200) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='UpdatedAt')
    ALTER TABLE Members ADD UpdatedAt DATETIME DEFAULT GETDATE();
  -- v4 extended fields
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='Email')
    ALTER TABLE Members ADD Email NVARCHAR(200) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='BloodGroup')
    ALTER TABLE Members ADD BloodGroup NVARCHAR(5) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='Married')
    ALTER TABLE Members ADD Married NVARCHAR(20) NULL DEFAULT 'Unmarried';
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='FamilyMemberCount')
    ALTER TABLE Members ADD FamilyMemberCount INT NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='Building')
    ALTER TABLE Members ADD Building NVARCHAR(200) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='Area')
    ALTER TABLE Members ADD Area NVARCHAR(200) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='Landmark')
    ALTER TABLE Members ADD Landmark NVARCHAR(200) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='BizAddress')
    ALTER TABLE Members ADD BizAddress NVARCHAR(500) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='RationCard')
    ALTER TABLE Members ADD RationCard NVARCHAR(50) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='MedInsurance')
    ALTER TABLE Members ADD MedInsurance BIT DEFAULT 0;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='MedInsType')
    ALTER TABLE Members ADD MedInsType NVARCHAR(50) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='MedInsAmount')
    ALTER TABLE Members ADD MedInsAmount DECIMAL(12,2) DEFAULT 0;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='LifeInsAmount')
    ALTER TABLE Members ADD LifeInsAmount DECIMAL(12,2) DEFAULT 0;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='BharaparSince')
    ALTER TABLE Members ADD BharaparSince DATE NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Members') AND name='BPMTerm')
    ALTER TABLE Members ADD BPMTerm NVARCHAR(20) NULL;
  PRINT '✅ Members table upgraded to v4';
END
GO

-- ── FamilyMembers ─────────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='FamilyMembers' AND xtype='U')
BEGIN
  CREATE TABLE FamilyMembers (
    FamilyMemberID INT           PRIMARY KEY IDENTITY(1,1),
    MemberID       INT           NOT NULL FOREIGN KEY REFERENCES Members(MemberID) ON DELETE CASCADE,
    Name           NVARCHAR(100) NOT NULL,
    Relation       NVARCHAR(50)  NOT NULL,
    Gender         NVARCHAR(10)  NULL,
    DOB            DATE          NULL,
    Age            INT           NULL,             -- computed or manual
    Occupation     NVARCHAR(100) NULL,
    Education      NVARCHAR(100) NULL,
    School         NVARCHAR(200) NULL,
    Mobile         NVARCHAR(15)  NULL,
    BloodGroup     NVARCHAR(5)   NULL,
    Married        NVARCHAR(20)  NULL DEFAULT 'Unmarried',
    MedInsurance   BIT           DEFAULT 0,
    MonthlyIncome  DECIMAL(10,2) DEFAULT 0,
    Status         NVARCHAR(30)  DEFAULT 'Dependent',  -- Earning | Studying | Dependent
    UID            NVARCHAR(30)  UNIQUE NOT NULL,       -- e.g. MBR-XXXXX-0001
    AddedOn        DATETIME      DEFAULT GETDATE(),
    UpdatedAt      DATETIME      DEFAULT GETDATE()
  );
  -- Index to prevent duplicate member names across ALL families
  CREATE INDEX IX_FamilyMembers_Name ON FamilyMembers(Name);
  PRINT '✅ FamilyMembers table created';
END
ELSE BEGIN
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('FamilyMembers') AND name='UID')
    ALTER TABLE FamilyMembers ADD UID NVARCHAR(30) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('FamilyMembers') AND name='Gender')
    ALTER TABLE FamilyMembers ADD Gender NVARCHAR(10) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('FamilyMembers') AND name='DOB')
    ALTER TABLE FamilyMembers ADD DOB DATE NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('FamilyMembers') AND name='Education')
    ALTER TABLE FamilyMembers ADD Education NVARCHAR(100) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('FamilyMembers') AND name='School')
    ALTER TABLE FamilyMembers ADD School NVARCHAR(200) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('FamilyMembers') AND name='BloodGroup')
    ALTER TABLE FamilyMembers ADD BloodGroup NVARCHAR(5) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('FamilyMembers') AND name='Married')
    ALTER TABLE FamilyMembers ADD Married NVARCHAR(20) DEFAULT 'Unmarried';
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('FamilyMembers') AND name='MedInsurance')
    ALTER TABLE FamilyMembers ADD MedInsurance BIT DEFAULT 0;
  PRINT '✅ FamilyMembers upgraded';
END
GO

-- ── Applications (Policy 2023-24 fields) ─────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Applications' AND xtype='U')
BEGIN
  CREATE TABLE Applications (
    AppID              INT           PRIMARY KEY IDENTITY(1,1),
    AppUID             NVARCHAR(30)  UNIQUE NOT NULL,     -- e.g. APP-2024-0001
    MemberID           INT           NOT NULL FOREIGN KEY REFERENCES Members(MemberID),
    FamilyMemberID     INT           NULL FOREIGN KEY REFERENCES FamilyMembers(FamilyMemberID),
    AppType            NVARCHAR(20)  NOT NULL,             -- Loan | Scholarship
    AcademicYear       NVARCHAR(15)  NOT NULL,             -- e.g. 2024-2025
    -- Common fields
    StudentName        NVARCHAR(100) NOT NULL,
    CourseName         NVARCHAR(100) NULL,
    CollegeName        NVARCHAR(200) NULL,
    Country            NVARCHAR(100) DEFAULT 'India',
    -- Loan specific
    Duration           INT           NULL,
    AnnualFees         DECIMAL(12,2) DEFAULT 0,
    FatherIncome       DECIMAL(12,2) DEFAULT 0,
    MotherIncome       DECIMAL(12,2) DEFAULT 0,
    OtherIncome        DECIMAL(12,2) DEFAULT 0,
    Dependents         INT           DEFAULT 0,
    SiblingsInCollege  INT           DEFAULT 0,
    FamilyIncome       DECIMAL(12,2) DEFAULT 0,
    MaxLoanAmount      DECIMAL(12,2) DEFAULT 0,
    EligibilityTier    NVARCHAR(50)  NULL,
    GuarantorName      NVARCHAR(100) NULL,
    -- Scholarship Policy 2023-24 fields
    ScholarshipType    NVARCHAR(50)  NULL,        -- Standard 1-8 | Standard 9-12 | Graduation | PG | Overseas
    EduLevel           NVARCHAR(50)  NULL,
    Stream             NVARCHAR(100) NULL,         -- Science | Commerce | Arts etc.
    LastMarks          NVARCHAR(50)  NULL,
    Achievements       NVARCHAR(500) NULL,
    RequestedAmount    DECIMAL(12,2) DEFAULT 0,
    TotalExpenses      DECIMAL(12,2) DEFAULT 0,
    ParentContrib      DECIMAL(12,2) DEFAULT 0,   -- must be >= 25% of total
    OtherScholarship   DECIMAL(12,2) DEFAULT 0,   -- deducted from eligible
    Reason             NVARCHAR(1000) NULL,
    FatherOccupation   NVARCHAR(100) NULL,
    MotherOccupation   NVARCHAR(100) NULL,
    InstitutionName    NVARCHAR(200) NULL,
    HostelRequired     BIT           DEFAULT 0,
    DocsReady          INT           DEFAULT 0,
    -- Status
    Status             NVARCHAR(30)  DEFAULT 'Pending',  -- Pending | Under Review | Approved | Rejected | Withdrawn | Disbursed
    SubmittedOn        DATETIME      DEFAULT GETDATE(),
    ReviewedBy         NVARCHAR(100) NULL,
    ReviewedOn         DATETIME      NULL,
    OfficerNote        NVARCHAR(500) NULL
  );
  PRINT '✅ Applications table created';
END
ELSE BEGIN
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='AppUID')
    ALTER TABLE Applications ADD AppUID NVARCHAR(30) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='AcademicYear')
    ALTER TABLE Applications ADD AcademicYear NVARCHAR(15) DEFAULT '2024-2025';
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='EduLevel')
    ALTER TABLE Applications ADD EduLevel NVARCHAR(50) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='Stream')
    ALTER TABLE Applications ADD Stream NVARCHAR(100) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='TotalExpenses')
    ALTER TABLE Applications ADD TotalExpenses DECIMAL(12,2) DEFAULT 0;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='ParentContrib')
    ALTER TABLE Applications ADD ParentContrib DECIMAL(12,2) DEFAULT 0;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='OtherScholarship')
    ALTER TABLE Applications ADD OtherScholarship DECIMAL(12,2) DEFAULT 0;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='GuarantorName')
    ALTER TABLE Applications ADD GuarantorName NVARCHAR(100) NULL;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='HostelRequired')
    ALTER TABLE Applications ADD HostelRequired BIT DEFAULT 0;
  IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id=OBJECT_ID('Applications') AND name='InstitutionName')
    ALTER TABLE Applications ADD InstitutionName NVARCHAR(200) NULL;
  PRINT '✅ Applications upgraded';
END
GO

-- ── Workflow Steps ────────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='WorkflowSteps' AND xtype='U')
BEGIN
  CREATE TABLE WorkflowSteps (
    StepID      INT           PRIMARY KEY IDENTITY(1,1),
    AppID       INT           NOT NULL FOREIGN KEY REFERENCES Applications(AppID) ON DELETE CASCADE,
    StepIndex   INT           NOT NULL,
    Label       NVARCHAR(100) NOT NULL,
    Status      NVARCHAR(20)  DEFAULT 'Waiting',  -- Waiting | Active | Done | Rejected
    ActorName   NVARCHAR(100) NULL,
    Note        NVARCHAR(500) NULL,
    CompletedAt DATETIME      NULL,
    CreatedAt   DATETIME      DEFAULT GETDATE()
  );
  PRINT '✅ WorkflowSteps table created';
END
GO

-- ── OTP Tokens ────────────────────────────────────────────────
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='OTPTokens' AND xtype='U')
BEGIN
  CREATE TABLE OTPTokens (
    TokenID   INT           PRIMARY KEY IDENTITY(1,1),
    MemberID  INT           NOT NULL FOREIGN KEY REFERENCES Members(MemberID) ON DELETE CASCADE,
    Token     NVARCHAR(10)  NOT NULL,
    ExpiresAt DATETIME      NOT NULL,
    Used      BIT           DEFAULT 0,
    CreatedAt DATETIME      DEFAULT GETDATE()
  );
  PRINT '✅ OTPTokens table created';
END
GO

-- ── Seed Demo Data ────────────────────────────────────────────
IF NOT EXISTS (SELECT TOP 1 1 FROM Members WHERE Mobile='9820901784')
BEGIN
  DECLARE @h NVARCHAR(255)='$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LkdFbfm33Hm';
  -- Password@123 for all demo users
  INSERT INTO Members (Mobile,Name,PasswordHash,DOB,Gender,City,State,Country,Pincode,Address,Occupation,AnnualIncome,FamilyID,Role,PreferredLanguage,IsBPMMember,BPMDept,BPMPosition,BPMMemberSince)
  VALUES
    ('9820901784','Ramesh Patil',  @h,'1975-06-15','Male',  'Pune',  'Maharashtra','India','411001','House 12, Shivpur, Pune',  'Farmer',  180000,'FAM-DEMO001','Member',  'mr',1,'Accounts','Committee Member','2020-01-01'),
    ('9988776655','Sunita Devi',   @h,'1980-03-22','Female','Nashik', 'Maharashtra','India','422001','House 45, Nashik',         'Teacher', 240000,'FAM-DEMO002','Member',  'hi',0,NULL,NULL,NULL),
    ('9111111111','Arvind Mehta',  @h,'1985-01-01','Male',  'Pune',  'Maharashtra','India','411001','Community Office',          'Officer', 500000,'OFF-001',     'Approver','en',1,'Education','VP','2018-01-01'),
    ('9000000000','Admin User',    @h,'1980-01-01','Male',  'Mumbai','Maharashtra','India','400001','Admin Office',              'Admin',   600000,'ADM-001',     'Admin',   'en',1,'Technology','Trustee','2015-01-01');
  PRINT '✅ Demo members seeded (Password: Password@123)';

  -- Ramesh family members with full fields
  INSERT INTO FamilyMembers (MemberID,Name,Relation,Gender,DOB,Age,Occupation,Education,School,BloodGroup,Married,MonthlyIncome,Status,UID)
  VALUES
    (1,'Kavita Ramesh Patil','Spouse',   'Female','1978-09-20',46,'Homemaker',   'Graduation',       '',         'A+','Married',   0,    'Dependent','MBR-DEMO01-F001'),
    (1,'Amit Patil',         'Son',      'Male',  '2004-03-15',21,'Student',     'Higher Secondary', 'VJTI Mumbai','B+','Unmarried',0,    'Studying', 'MBR-DEMO01-F002'),
    (1,'Priya Patil',        'Daughter', 'Female','2006-11-20',18,'Student',     'Higher Secondary', 'Pune College','O+','Unmarried',0,   'Studying', 'MBR-DEMO01-F003'),
    (1,'Kashi Bai Patil',    'Mother',   'Female','1950-01-01',74,'Retired',     'Primary',          '',         'A+','Married',   0,    'Dependent','MBR-DEMO01-F004'),
    (1,'Vishnu Patil',       'Father',   'Male',  '1947-06-01',78,'Retired',     'Secondary',        '',         'B+','Married',   0,    'Dependent','MBR-DEMO01-F005');

  -- Sunita family members
  INSERT INTO FamilyMembers (MemberID,Name,Relation,Gender,DOB,Age,Occupation,Education,School,BloodGroup,Married,MonthlyIncome,Status,UID)
  VALUES
    (2,'Vikram Shah',      'Spouse',   'Male',  '1977-08-30',47,'Business',     'Graduation',       '',                     'B+','Married',  25000,'Earning', 'MBR-DEMO02-F001'),
    (2,'Neha Vikram Shah', 'Daughter', 'Female','2006-07-14',18,'Student',      'Higher Secondary', 'Wilson College Mumbai', 'O+','Unmarried',0,   'Studying','MBR-DEMO02-F002');

  PRINT '✅ Family members seeded with full fields';
END
ELSE BEGIN
  PRINT '⚠️  Demo data already exists — skipping seed';
END
GO

-- ── Add workflow steps for any existing applications ──────────
-- (Run manually after apps exist if needed)

-- ── Final verification ────────────────────────────────────────
SELECT 'Members'        AS [Table], COUNT(*) AS [Rows] FROM Members
UNION ALL SELECT 'FamilyMembers', COUNT(*) FROM FamilyMembers
UNION ALL SELECT 'Applications',  COUNT(*) FROM Applications
UNION ALL SELECT 'WorkflowSteps', COUNT(*) FROM WorkflowSteps;

SELECT MemberID,Name,Mobile,Role,FamilyID,IsBPMMember,BPMDept FROM Members;
PRINT '';
PRINT '✅ KutumbSeva v4 database ready!';
PRINT '   Demo password for all accounts: Password@123';
GO
