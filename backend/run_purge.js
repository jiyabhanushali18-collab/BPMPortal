// run_purge.js — Run directly from terminal to purge database
// Usage: node run_purge.js
// No server needs to be running. Connects directly to SQL Server.

require('dotenv').config();
const sql = require('mssql');

const config = {
  server:   process.env.DB_SERVER   || 'localhost',
  database: process.env.DB_DATABASE || 'KutumbSevaDB',
  user:     process.env.DB_USER     || 'sa',
  password: process.env.DB_PASSWORD || '',
  options:  { encrypt: false, trustServerCertificate: true },
};

async function purge() {
  console.log('\n🗑️  BHARAPAR SETU — DATABASE PURGE');
  console.log('════════════════════════════════════');
  console.log('Connecting to:', config.server, '/', config.database);

  let pool;
  try {
    pool = await sql.connect(config);
    console.log('✅ Connected\n');

    const tables = ['ApplicationWorkflow','Applications','FamilyMembers','Members'];

    // Disable FK constraints
    console.log('⏳ Disabling FK constraints...');
    await pool.request().query(`EXEC sp_MSforeachtable 'ALTER TABLE ? NOCHECK CONSTRAINT ALL'`);

    // Delete all rows
    for (const t of tables) {
      try {
        const r = await pool.request().query(`
          IF OBJECT_ID('${t}','U') IS NOT NULL
            DELETE FROM ${t}`);
        console.log(`  🗑️  ${t} — cleared`);
      } catch(e) { console.log(`  ⚠️  ${t} — ${e.message}`); }
    }

    // Re-enable FK constraints
    console.log('\n⏳ Re-enabling FK constraints...');
    await pool.request().query(`EXEC sp_MSforeachtable 'ALTER TABLE ? WITH CHECK CHECK CONSTRAINT ALL'`);

    // Reset identity seeds
    console.log('\n⏳ Resetting identity counters...');
    for (const t of tables) {
      try {
        await pool.request().query(`
          IF OBJECT_ID('${t}','U') IS NOT NULL
            DBCC CHECKIDENT ('${t}', RESEED, 0) WITH NO_INFOMSGS`);
        console.log(`  🔢 ${t} — identity reset to 1`);
      } catch(e) { console.log(`  ⚠️  ${t} reset skipped`); }
    }

    // Verify
    console.log('\n📊 Verification:');
    for (const t of tables) {
      try {
        const r = await pool.request().query(
          `IF OBJECT_ID('${t}','U') IS NOT NULL SELECT COUNT(*) AS cnt FROM ${t}`);
        const cnt = r.recordset[0]?.cnt ?? 'N/A';
        console.log(`  ${cnt === 0 ? '✅' : '⚠️ '} ${t}: ${cnt} rows`);
      } catch(e) {}
    }

    console.log('\n════════════════════════════════════');
    console.log('✅ PURGE COMPLETE — Fresh start ready');
    console.log('');
    console.log('Next steps:');
    console.log('  npm run dev');
    console.log('  Open http://localhost:3000 → Sign Up');
    console.log('════════════════════════════════════\n');

  } catch(e) {
    console.error('\n❌ ERROR:', e.message);
    console.error('\nCheck your .env file:');
    console.error('  DB_SERVER =', config.server);
    console.error('  DB_DATABASE =', config.database);
    console.error('  DB_USER =', config.user);
  } finally {
    if (pool) await pool.close();
    process.exit(0);
  }
}

purge();
