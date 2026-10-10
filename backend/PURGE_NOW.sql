-- ══════════════════════════════════════════════════════════════════
--  BHARAPAR SETU — IMMEDIATE FULL DATA PURGE
--  Run this entire script in SSMS (F5 or Execute)
--  Takes < 5 seconds. Schema preserved, all data deleted.
-- ══════════════════════════════════════════════════════════════════

USE KutumbSevaDB;
GO

PRINT '=== BHARAPAR SETU — DATA PURGE STARTING ===';
PRINT 'Time: ' + CONVERT(VARCHAR, GETDATE(), 120);
PRINT '';

-- ── Step 1: Turn off all FK constraints ─────────────────────
PRINT 'Step 1: Disabling foreign key constraints...';
EXEC sp_MSforeachtable 'ALTER TABLE ? NOCHECK CONSTRAINT ALL';
PRINT '        Done.';

-- ── Step 2: Delete all data (children first) ────────────────
PRINT 'Step 2: Deleting all data...';

IF OBJECT_ID('ApplicationWorkflow','U') IS NOT NULL
BEGIN
    DELETE FROM ApplicationWorkflow;
    PRINT '        ApplicationWorkflow cleared: ' + CAST(@@ROWCOUNT AS VARCHAR) + ' rows deleted.';
END

IF OBJECT_ID('Applications','U') IS NOT NULL
BEGIN
    DELETE FROM Applications;
    PRINT '        Applications cleared: ' + CAST(@@ROWCOUNT AS VARCHAR) + ' rows deleted.';
END

IF OBJECT_ID('FamilyMembers','U') IS NOT NULL
BEGIN
    DELETE FROM FamilyMembers;
    PRINT '        FamilyMembers cleared: ' + CAST(@@ROWCOUNT AS VARCHAR) + ' rows deleted.';
END

IF OBJECT_ID('Members','U') IS NOT NULL
BEGIN
    DELETE FROM Members;
    PRINT '        Members cleared: ' + CAST(@@ROWCOUNT AS VARCHAR) + ' rows deleted.';
END

-- ── Step 3: Re-enable FK constraints ────────────────────────
PRINT 'Step 3: Re-enabling foreign key constraints...';
EXEC sp_MSforeachtable 'ALTER TABLE ? WITH CHECK CHECK CONSTRAINT ALL';
PRINT '        Done.';

-- ── Step 4: Reset identity counters to 1 ────────────────────
PRINT 'Step 4: Resetting identity counters...';

IF OBJECT_ID('ApplicationWorkflow','U') IS NOT NULL
BEGIN
    DBCC CHECKIDENT ('ApplicationWorkflow', RESEED, 0) WITH NO_INFOMSGS;
    PRINT '        ApplicationWorkflow identity reset.';
END

IF OBJECT_ID('Applications','U') IS NOT NULL
BEGIN
    DBCC CHECKIDENT ('Applications', RESEED, 0) WITH NO_INFOMSGS;
    PRINT '        Applications identity reset.';
END

IF OBJECT_ID('FamilyMembers','U') IS NOT NULL
BEGIN
    DBCC CHECKIDENT ('FamilyMembers', RESEED, 0) WITH NO_INFOMSGS;
    PRINT '        FamilyMembers identity reset.';
END

IF OBJECT_ID('Members','U') IS NOT NULL
BEGIN
    DBCC CHECKIDENT ('Members', RESEED, 0) WITH NO_INFOMSGS;
    PRINT '        Members identity reset.';
END

-- ── Step 5: Verify all tables are empty ─────────────────────
PRINT '';
PRINT 'Step 5: Verification — all counts should be 0:';

SELECT 'Members'             AS TableName, COUNT(*) AS RowCount FROM Members
UNION ALL
SELECT 'FamilyMembers',                    COUNT(*) FROM FamilyMembers
UNION ALL
SELECT 'Applications',                     COUNT(*) FROM Applications
UNION ALL
SELECT 'ApplicationWorkflow',              COUNT(*) FROM ApplicationWorkflow;

PRINT '';
PRINT '=== PURGE COMPLETE ===';
PRINT 'All data deleted. Schema and columns fully preserved.';
PRINT 'Next steps:';
PRINT '  1. Restart Node.js server: npm run dev';
PRINT '  2. Open http://localhost:3000';
PRINT '  3. Click Sign Up to register fresh';
PRINT '=====================================';
GO
