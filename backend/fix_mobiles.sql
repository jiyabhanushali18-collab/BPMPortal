-- ══════════════════════════════════════════════════════════════
--  ONE-TIME MOBILE NUMBER CLEANUP SCRIPT
--  Run in SSMS if users report "not registered" on known numbers
--  Normalizes: +91XXXXXXXXXX → XXXXXXXXXX
--              91XXXXXXXXXX  → XXXXXXXXXX (if 12 digits)
--              spaces/dashes  → stripped
-- ══════════════════════════════════════════════════════════════
USE KutumbSevaDB;
GO

-- Preview what will change (run SELECT first to verify)
SELECT MemberID, Name, Mobile AS Before,
  RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(Mobile,'+91',''),' ',''),'-',''),'(',''),10) AS After
FROM Members
WHERE LEN(LTRIM(RTRIM(Mobile))) <> 10
   OR Mobile LIKE '+%'
   OR Mobile LIKE '91%'
   OR Mobile LIKE '% %'
   OR Mobile LIKE '%-%';
GO

-- Then run this UPDATE to fix them:
UPDATE Members
SET Mobile = RIGHT(
    REPLACE(REPLACE(REPLACE(REPLACE(LTRIM(RTRIM(Mobile)),'+91',''),' ',''),'-',''),'(','')
    + REPLACE(REPLACE(REPLACE(REPLACE(LTRIM(RTRIM(Mobile)),'+91',''),' ',''),'-',''),')',''),
  10)
WHERE LEN(LTRIM(RTRIM(Mobile))) <> 10
   OR Mobile LIKE '+%'
   OR Mobile LIKE '91%'
   OR Mobile LIKE '% %'
   OR Mobile LIKE '%-%';
GO

PRINT 'Mobile numbers normalized. Rows affected: ' + CAST(@@ROWCOUNT AS VARCHAR);

-- Verify all are now exactly 10 digits
SELECT COUNT(*) AS TotalMembers,
  SUM(CASE WHEN LEN(LTRIM(RTRIM(Mobile)))=10 THEN 1 ELSE 0 END) AS NormalizedCount,
  SUM(CASE WHEN LEN(LTRIM(RTRIM(Mobile)))<>10 THEN 1 ELSE 0 END) AS StillAbnormal
FROM Members;
GO
