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
