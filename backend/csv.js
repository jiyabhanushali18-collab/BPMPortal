// csv.js — Downloads that Excel opens, shared by the Admin page and the Overview

// A spreadsheet cell that starts with = + - @ (or a tab or return) could run as a formula in Excel: such text is
// shown as plain text by starting it with an apostrophe. Every value is quoted.
const csvCell = (v) => {
  let text = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
const isoDay = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10) : '');

// Rows as a CSV file that Excel opens: numbers (the columns in `numeric`) as numbers, everything else as safe text.
// The mark at the start tells Excel the file is UTF-8, so names and the rupee sign show correctly.
function sendCsv(res, name, head, rows, numeric = []) {
  const lines = [head.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map((v, i) => (numeric.includes(i) ? String(v ?? '') : csvCell(v))).join(','));
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="bharapar-setu-${name}-${isoDay(new Date())}.csv"`,
    'Cache-Control': 'no-store',
  });
  res.send(`﻿${lines.join('\r\n')}\r\n`);
}

module.exports = { csvCell, isoDay, sendCsv };
