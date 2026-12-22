const ExcelJS = require('exceljs');

async function makeXlsx(headers, rows) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Bharapar SETU';
  workbook.created = new Date();
  const worksheet = workbook.addWorksheet('Applications', { views: [{ state: 'frozen', ySplit: 1 }] });
  worksheet.addRow(headers);
  worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  worksheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(rows.length + 1, 1), column: headers.length } };
  worksheet.columns = headers.map((heading) => ({ width: Math.min(Math.max(String(heading).length + 3, 14), 32) }));
  for (const row of rows) worksheet.addRow(row);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

module.exports = { makeXlsx };
