import test from 'node:test';
import assert from 'node:assert/strict';
import '../protected/expense-analyzer/bank-parser.js';

const parser = globalThis.BankStatementParser;

test('ANB parser extracts signed expenses and ignores deposits', () => {
  const lines = [
    'البنك العربي الوطني ANB',
    'تاريخ العملية التنفيذ الوصف المبلغ الرصيد',
    '01/12/2026 01/12/2026',
    'شراء من متجر 4111 2222 3333 4444',
    '-125.50 4,874.50',
    '02/12/2026 02/12/2026',
    'راتب شركة 9988776655',
    '5,000.00 9,874.50',
    '03/12/2026 03/12/2026',
    'رسوم خدمة',
    '-10.00 9,864.50'
  ];
  assert.equal(parser.isANBProfile(lines), true);
  const result = parser.parseANBTextLines(lines);
  assert.equal(result.profile, 'anb');
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records.map(item => item.amount), [125.5, 10]);
  assert.equal(result.deposits, 1);
  assert.match(result.records[0].description, /مرجع محجوب|رقم محجوب/);
  assert.doesNotMatch(result.records[0].description, /4111|2222|3333|4444/);
});

test('ANB profile detection accepts the shortened Arabic bank name or a matching PDF filename', () => {
  assert.equal(parser.isANBProfile(['مصرف البنك العربي', 'كشف حساب']), true);
  assert.equal(parser.isANBProfile(['كشف حساب', 'تاريخ العملية', 'المبلغ'], 'كشف حساب العربي.pdf'), true);
});

test('ANB parser supports Arabic digits and date normalization', () => {
  const result = parser.parseANBTextLines([
    'ANB',
    'تاريخ العملية التنفيذ الوصف المبلغ الرصيد',
    '٠٤/١٢/٢٠٢٦',
    'سحب نقدي',
    '−١٬٢٥٠٫٧٥ ٨٬٠٠٠٫٠٠'
  ]);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].date, '2026-12-04');
  assert.equal(result.records[0].amount, 1250.75);
});

test('ANB real-layout parser joins operation and execution dates and treats positive purchases as expenses', () => {
  const lines = [
    'البنك العربي الوطني ANB',
    'تاريخ العملية التنفيذ الوصف المبلغ الرصيد',
    '11/03/2026',
    '11/03/2026',
    'شراء محلي',
    'Rawaat Alamaal Est',
    '5.00 45.28',
    '12/03/2026',
    '12/03/2026',
    'شراء محلي',
    'Riyadh Metro',
    '4.00 41.28',
    '12/03/2026',
    '12/03/2026',
    'شراء محلي',
    'Riyadh Metro',
    '4.00 37.28',
    '08/04/2026',
    '08/04/2026',
    'شراء محلي',
    'Asia Petroleum Limit',
    '20.00 17.28',
    '10/07/2026',
    '10/07/2026',
    'شراء محلي',
    'Al Johrah Markets',
    '4.00 13.28',
    '25/11/2026',
    '25/11/2026',
    'شراء إلكتروني',
    'RENDER',
    '3.92 9.36',
    '25/11/2026',
    '25/11/2026',
    'استرداد / عكس معاملة شراء إلكترونية',
    '3.92 13.28',
    '02/12/2026',
    '02/12/2026',
    'شراء إلكتروني',
    'RENDER',
    '5.05 8.23'
  ];

  const result = parser.parseANBTextLines(lines);
  assert.equal(result.profile, 'anb');
  assert.equal(result.records.length, 7);
  assert.deepEqual(result.records.map(item => item.amount), [5, 4, 4, 20, 4, 3.92, 5.05]);
  assert.equal(result.records.reduce((total, item) => total + item.amount, 0).toFixed(2), '45.97');
  assert.equal(result.deposits, 1);
  assert.deepEqual(result.records.map(item => item.date), [
    '2026-03-11', '2026-03-12', '2026-03-12', '2026-04-08',
    '2026-07-10', '2026-11-25', '2026-12-02'
  ]);
  assert.doesNotMatch(result.records[0].description, /\d/);
});
