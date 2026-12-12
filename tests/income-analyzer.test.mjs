import test from 'node:test';
import assert from 'node:assert/strict';
import '../protected/expense-analyzer/bank-parser.js';

const parser = globalThis.BankStatementParser;

test('separate debit and credit columns produce distinct expense and income lists', () => {
  const rows = [
    ['التاريخ', 'البيان', 'مدين', 'دائن', 'نوع العملية'],
    ['2026-12-01', 'راتب شهري', '', '12000', 'راتب'],
    ['2026-12-02', 'مشتريات متجر', '125.50', '', 'شراء']
  ];
  const columns = parser.detectColumns(rows[0]);
  const options = { headerIndex: 0, columns, mode: 'separate', dateOrder: 'dmy', dateIsHijri: false };
  const income = parser.buildTransactions(rows, options, 'income');
  const expenses = parser.buildTransactions(rows, options, 'expenses');
  assert.equal(income.records.length, 1);
  assert.equal(income.records[0].amount, 12000);
  assert.equal(income.records[0].category, 'راتب');
  assert.equal(expenses.records.length, 1);
  assert.equal(expenses.records[0].amount, 125.5);
});

test('single signed amount supports positive income extraction', () => {
  const rows = [
    ['التاريخ', 'الوصف', 'المبلغ'],
    ['2026-12-01', 'راتب', 5000],
    ['2026-12-02', 'شراء', -20]
  ];
  const columns = parser.detectColumns(rows[0]);
  const options = { headerIndex: 0, columns, mode: 'positive', dateOrder: 'dmy', dateIsHijri: false };
  const income = parser.buildTransactions(rows, options, 'income');
  assert.equal(income.records.length, 1);
  assert.equal(income.records[0].amount, 5000);
});

test('ANB parser exposes credit candidates separately while retaining expense records', () => {
  const result = parser.parseANBTextLines([
    'البنك العربي الوطني ANB',
    'تاريخ العملية التنفيذ الوصف المبلغ الرصيد',
    '01/12/2026 01/12/2026', 'راتب شركة', '5,000.00 9,000.00',
    '02/12/2026 02/12/2026', 'تحويل وارد من حساب', '300.00 9,300.00',
    '03/12/2026 03/12/2026', 'شراء من متجر', '-25.00 9,275.00'
  ]);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].amount, 25);
  assert.equal(result.incomeRecords.length, 2);
  assert.deepEqual(result.incomeRecords.map(record => record.amount), [5000, 300]);
  assert.equal(result.incomeRecords[0].category, 'راتب');
});
