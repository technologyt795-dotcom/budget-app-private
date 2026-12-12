const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const parserSource = fs.readFileSync(path.join(__dirname, '../protected/expense-analyzer/bank-parser.js'), 'utf8');
const parserModule = { exports: {} };
vm.runInNewContext(parserSource, { module: parserModule, globalThis: {}, console });
const Parser = parserModule.exports;

const columns = [
  ['الرصيد', 25, 45], ['مدين', 105, 35], ['دائن', 185, 35],
  ['التاريخ الهجري', 255, 70], ['التاريخ الميلادي', 355, 75],
  ['تصنيف العملية', 465, 70], ['ملاحظات', 575, 50], ['البيان', 665, 45]
];
const headerValues = columns.map(([name]) => name);

function makeItem(text, center, y, width = Math.max(12, String(text).length * 5)) {
  return { str: String(text), width, height: 10, transform: [1, 0, 0, 10, center - width / 2, y] };
}
function makeLine(values, y) {
  return values.map((value, index) => value === '' || value == null ? null :
    makeItem(value, columns[index][1] + columns[index][2] / 2, y + (index % 2 ? 0.8 : 0), columns[index][2])).filter(Boolean);
}
function headerLine(y) {
  return columns.map(([, center, width], index) => makeItem(columns[index][0], center + width / 2, y, width));
}
function rowsFrom(pages) { return Parser.pdfPagesToRows(pages); }

function analyze(rows) {
  const detected = Parser.findHeaderRow(rows);
  return Parser.buildTransactions(rows, {
    headerIndex: detected.index, columns: detected.columns, mode: 'separate',
    dateOrder: 'dmy', dateIsHijri: false
  });
}

test('PDF text items reconstruct Al Rajhi-style columns and preserve blank cells', () => {
  const rows = rowsFrom([[
    ...headerLine(700),
    ...makeLine(['1,250.00', '35.50', '', '20/02/1447', '2025-08-15', 'شراء', 'بطاقة', 'مشتريات بقالة'], 670),
    ...makeLine(['2,250.00', '', '1,000.00', '21/02/1447', '2025-08-16', 'إيداع', 'تحويل وارد', 'إيداع تجريبي'], 640)
  ]]);
  assert.deepEqual([...rows[0]], headerValues);
  assert.equal(rows.length, 3);
  assert.equal(rows[1][1], '35.50');
  assert.equal(rows[1][2], '');
  assert.equal(rows[2][1], '');
  assert.equal(rows[2][2], '1,000.00');
  assert.equal(Parser.detectProfile(rows[0]), 'alrajhi');
  const result = analyze(rows);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].amount, 35.5);
  assert.equal(result.records[0].date, '2025-08-15');
  assert.equal(result.records[0].description, 'مشتريات بقالة');
});

test('PDF text parsing handles repeated table headers across pages', () => {
  const rows = rowsFrom([
    [...headerLine(700), ...makeLine(['1,250.00', '35.50', '', '20/02/1447', '2025-08-15', 'شراء', 'بطاقة', 'مشتريات بقالة'], 670)],
    [...headerLine(700), ...makeLine(['2,250.00', '18.00', '', '22/02/1447', '2025-08-17', 'شراء', 'بطاقة', 'مستلزمات منزلية'], 670)]
  ]);
  const result = analyze(rows);
  assert.equal(result.records.length, 2);
  assert.deepEqual([...result.records].map(record => record.amount), [35.5, 18]);
});

test('PDF items without positioned text are ignored', () => {
  const rows = rowsFrom([[
    { str: 'ignored', width: 20 }, ...headerLine(700),
    ...makeLine(['1,250.00', '35.50', '', '20/02/1447', '2025-08-15', 'شراء', 'بطاقة', 'مشتريات بقالة'], 670)
  ]]);
  assert.equal(rows.length, 2);
  assert.deepEqual([...rows[0]], headerValues);
});

test('rotated Al Rajhi PDF maps debit and credit columns after viewport normalization', () => {
  const rotatedColumns = [
    ['العملة', 94, 25], ['مدين', 197, 21], ['دائن', 290, 18],
    ['التاريخ الهجري', 353, 59], ['التاريخ الميلادي', 427, 64],
    ['تصنيف العملية', 514, 59], ['ملاحظات', 614, 37], ['الوصف', 718, 27]
  ];
  const item = (text, rowX, columnY, width) => ({
    str: text,
    width,
    height: 10,
    // PDF.js matrix for horizontal text on a page rotated by 90 degrees.
    transform: [0, 10, -10, 0, rowX, columnY]
  });
  const headerItems = rotatedColumns.map(([text, columnY, width]) => item(text, 376, columnY, width));
  const transactionItems = [
    item('SAR 1,976.90', 394, 94, 54),
    item('SAR -25.00', 394, 197, 44),
    item('03-07-1448', 394, 353, 46),
    item('12-12-2026', 394, 427, 46),
    item('شراء عبر نقاط البيع', 394, 718, 78),
    item('SAR 2,001.90', 414, 94, 54),
    item('SAR 47.50', 414, 290, 38),
    item('02-07-1448', 414, 353, 46),
    item('11-12-2026', 414, 427, 46),
    item('عملية تحويل داخلية', 414, 718, 75)
  ];
  const viewportTransform = [0, 1, 1, 0, 0, 0];
  const pageItems = Parser.transformPdfPageItems([...headerItems, ...transactionItems], viewportTransform);
  const rows = rowsFrom([pageItems]);
  const detected = Parser.findHeaderRow(rows);

  assert.equal(Parser.detectProfile(rows[detected.index]), 'alrajhi');
  assert.equal(detected.columns.debit, 1);
  assert.equal(detected.columns.credit, 2);
  const options = {
    headerIndex: detected.index,
    columns: detected.columns,
    mode: 'separate',
    dateOrder: 'dmy',
    dateIsHijri: false
  };
  const expenses = Parser.buildTransactions(rows, options, 'expenses');
  const income = Parser.buildTransactions(rows, options, 'income');
  assert.deepEqual([...expenses.records].map(record => record.amount), [25]);
  assert.deepEqual([...income.records].map(record => record.amount), [47.5]);
  assert.equal(income.records[0].category, 'تحويلات واردة');
  assert.equal(Parser.classifyIncomeCategory('دعم سكني'), 'دعم ومساندة');
});

test('non-Al Rajhi PDF lines retain the original 3.5-point grouping tolerance', () => {
  const items = [
    { str: 'ANB transaction line', width: 80, transform: [1, 0, 0, 10, 100, 100] },
    { str: 'ANB next line', width: 60, transform: [1, 0, 0, 10, 100, 107] }
  ];
  const normalized = Parser.transformPdfPageItems(items, [1, 0, 0, 1, 0, 0]);
  assert.equal(Parser.pdfPagesToTextLines([normalized]).length, 2);
});
