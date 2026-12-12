import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { APP_HTML_BY_PRODUCT, APP_VERSION_BY_PRODUCT } from "../netlify/lib/app-html.mjs";

test("protected build exports separate versioned HTML for both products", () => {
  assert.match(APP_HTML_BY_PRODUCT.budget, /إدارة ميزانيتي/);
  assert.match(APP_HTML_BY_PRODUCT["expense-analyzer"], /محول المصاريف/);
  assert.match(APP_VERSION_BY_PRODUCT.budget, /^[a-f0-9]{12}$/);
  assert.match(APP_VERSION_BY_PRODUCT["expense-analyzer"], /^[a-f0-9]{12}$/);
  assert.notEqual(APP_VERSION_BY_PRODUCT.budget, APP_VERSION_BY_PRODUCT["expense-analyzer"]);
});

test("analyzer scripts are inlined and source files are outside public", () => {
  const analyzer = APP_HTML_BY_PRODUCT["expense-analyzer"];
  assert.doesNotMatch(analyzer, /src=["'](?:\.\/)?(?:app|bank-parser)\.js["']/);
  assert.match(analyzer, /BankStatementParser/);
  assert.match(analyzer, /parseANBTextLines/);
  assert.match(analyzer, /تعرّفنا على تنسيق ANB/);
  assert.match(analyzer, /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
  assert.match(analyzer, /src="\/vendor\/xlsx\.full\.min\.js"/);
  assert.match(analyzer, /cdn\.jsdelivr\.net\/npm\/xlsx@0\.18\.5/);
  assert.match(analyzer, /function readFileBytes\(file\)/);
  assert.match(analyzer, /function readSpreadsheetFile\(file, requestId\)/);
  assert.match(analyzer, /WTF: false/);
  assert.match(analyzer, /processAndDownload/);
  assert.equal(existsSync("public/analyzer/app.js"), false);
  assert.equal(existsSync("public/analyzer/bank-parser.js"), false);
});

test("budget statement import keeps mobile file handles and separates income and expense buttons", () => {
  const budget = APP_HTML_BY_PRODUCT.budget;
  assert.match(budget, /async function readBudgetImportBytes\(file\)/);
  assert.match(budget, /async function previewBudgetImport\(event, expectedType\)/);
  assert.match(budget, /cellDates:true, WTF:false/);
  assert.match(budget, /budget-import-income-input/);
  assert.match(budget, /budget-import-expenses-input/);
  assert.match(budget, /استيراد ملف الدخل الصادر من المحلل/);
  assert.match(budget, /استيراد ملف المصروفات الصادر من المحلل/);
  assert.equal((budget.match(/width:100%;min-height:58px;display:flex;align-items:center;justify-content:center;text-align:center/g) || []).length, 2);
  assert.match(budget, /بعض متصفحات الجوال تفقد مرجع File/);
  assert.match(budget, /function budgetPruneImportLedger\(\)/);
  assert.match(budget, /const occurrence = new Map\(\), ledger = budgetPruneImportLedger\(\)/);
  assert.match(budget, /localStorage\.removeItem\(BUDGET_IMPORT_LEDGER_KEY\)/);
  assert.match(budget, /deleted\.importKey/);
});

test("analyzer exposes income review and marks the two exports distinctly", () => {
  const analyzer = APP_HTML_BY_PRODUCT["expense-analyzer"];
  assert.match(analyzer, /تحليل المصروفات/);
  assert.match(analyzer, /تحليل الدخل/);
  assert.match(analyzer, /لا يُصدّر أي مبلغ قبل اعتماده/);
  assert.match(analyzer, /export_type', income \? 'income' : 'expenses'/);
  assert.match(analyzer, /دخل_مستورد\.xlsx/);
  assert.match(analyzer, /classification === 'income'/);
});

test("separate analyzer import buttons enforce the chosen export type", () => {
  const budget = APP_HTML_BY_PRODUCT.budget;
  assert.match(budget, /analyzerManifest\.export_type !== \(isIncome \? "income" : "expenses"\)/);
  assert.match(budget, /manifest && manifest\.schema_version && manifest\.schema_version !== "budget_import_v1"/);
  assert.match(budget, /expectedType === "income" && \(!manifest \|\| manifest\.schema_version !== "budget_import_v1" \|\| manifest\.export_type !== "income"\)/);
  assert.match(budget, /expectedType === "expenses" && manifest && manifest\.schema_version === "budget_import_v1" && manifest\.export_type !== "expenses"/);
  assert.match(budget, /item\.route = item\.type === "income" \? "income"/);
});
