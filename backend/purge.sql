-- ══════════════════════════════════════════════════════════════════
--  Bharapar SETU — DATABASE PURGE SCRIPT
--  Clears ALL data, resets identity counters, keeps schema intact
--  Run this in SSMS then restart Node.js server
-- ══════════════════════════════════════════════════════════════════

USE KutumbSevaDB;
GO

PRINT '⚠️  Starting full data purge...';

-- Disable constraints temporarily
EXEC sp_MSforeachtable 'ALTER TABLE ? NOCHECK CONSTRAINT ALL';

-- Clear all tables in dependency order (children first)
DELETE FROM ApplicationWorkflow;
DELETE FROM Applications;
DELETE FROM FamilyMembers;
DELETE FROM Members;

-- Re-enable constraints
EXEC sp_MSforeachtable 'ALTER TABLE ? WITH CHECK CHECK CONSTRAINT ALL';

-- Reset identity columns so IDs start from 1
DBCC CHECKIDENT ('ApplicationWorkflow', RESEED, 0);
DBCC CHECKIDENT ('Applications',        RESEED, 0);
DBCC CHECKIDENT ('FamilyMembers',       RESEED, 0);
DBCC CHECKIDENT ('Members',             RESEED, 0);

PRINT '✅ All data purged. Identity counters reset to 1.';
PRINT '✅ Schema and columns preserved — ready for fresh registration.';
PRINT '';
PRINT '👉 Restart the Node.js server: npm run dev';
PRINT '👉 Open http://localhost:3000 and click Sign Up to register';
GO
