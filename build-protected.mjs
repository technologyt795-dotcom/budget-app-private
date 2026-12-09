// يُضمّن التطبيقين داخل دوال Netlify؛ لا تُنشر ملفات التطبيق المحمية إلى مجلد public.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";

const required = [
  "protected/app.html",
  "protected/expense-analyzer/index.html",
  "protected/expense-analyzer/app.js",
  "protected/expense-analyzer/bank-parser.js",
];
for (const file of required) {
  if (!existsSync(file)) {
    console.error(`الملف المطلوب غير موجود: ${file}`);
    process.exit(1);
  }
}

const budgetHtml = readFileSync("protected/app.html", "utf8");
let analyzerHtml = readFileSync("protected/expense-analyzer/index.html", "utf8");
const parserJs = readFileSync("protected/expense-analyzer/bank-parser.js", "utf8");
const appJs = readFileSync("protected/expense-analyzer/app.js", "utf8");

analyzerHtml = analyzerHtml
  .replace('<script src="bank-parser.js"></script>', `<script>\n${parserJs}\n</script>`)
  .replace('<script src="app.js"></script>', `<script>\n${appJs}\n</script>`);
if (analyzerHtml.includes('src="bank-parser.js"') || analyzerHtml.includes('src="app.js"')) {
  console.error("تعذر تضمين ملفات JavaScript الخاصة بالمحلل.");
  process.exit(1);
}

const htmlByProduct = {
  budget: budgetHtml,
  "expense-analyzer": analyzerHtml,
};
const versionByProduct = Object.fromEntries(
  Object.entries(htmlByProduct).map(([product, html]) => [
    product,
    createHash("sha256").update(html).digest("hex").slice(0, 12),
  ])
);

mkdirSync("netlify/lib", { recursive: true });
writeFileSync(
  "netlify/lib/app-html.mjs",
  `export const APP_HTML_BY_PRODUCT = ${JSON.stringify(htmlByProduct)};\n` +
    `export const APP_VERSION_BY_PRODUCT = ${JSON.stringify(versionByProduct)};\n` +
    `export const APP_HTML = APP_HTML_BY_PRODUCT.budget;\n` +
    `export const APP_VERSION = APP_VERSION_BY_PRODUCT.budget;\n`
);
console.log(
  "protected apps ready:",
  Object.entries(versionByProduct).map(([product, version]) => `${product}=${version}`).join(", ")
);
