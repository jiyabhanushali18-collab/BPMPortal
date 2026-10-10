// db.js — KutumbSeva v4
// Reads all DB config from .env — no hardcoded credentials
const sql = require('mssql');
require('dotenv').config();

const config = {
  server:   process.env.DB_SERVER   || 'localhost',
  database: process.env.DB_DATABASE || 'KutumbSevaDB',
  port:     parseInt(process.env.DB_PORT) || 1433,
  user:     process.env.DB_USER     || 'kutumb_user',
  password: process.env.DB_PASSWORD || 'Password@123',
  options: {
    trustServerCertificate: true,
    encrypt: false,
    enableArithAbort: true,
  },
  pool: {
    max: 10, min: 0, idleTimeoutMillis: 30000
  }
};

const poolPromise = new sql.ConnectionPool(config)
  .connect()
  .then(pool => {
    console.log(`✅ SQL Server connected — ${config.database} @ ${config.server}`);
    return pool;
  })
  .catch(err => {
    console.error('❌ DB connection failed:', err.message);
    console.error('   Check .env: DB_SERVER, DB_DATABASE, DB_USER, DB_PASSWORD');
    process.exit(1);
  });

module.exports = { sql, poolPromise };
