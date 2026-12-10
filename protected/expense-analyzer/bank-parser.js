(function (root) {
  'use strict';

  const DIGIT_MAP = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9'
  };

  const ALIASES = {
    date: ['التاريخ الميلادي', 'تاريخ العملية', 'تاريخ المعاملة', 'تاريخ القيد', 'تاريخ التنفيذ', 'تاريخ الحركة', 'التاريخ', 'transaction date', 'posting date', 'value date', 'date'],
    description: ['تفاصيل العملية', 'وصف العملية', 'البيان', 'الوصف', 'ملاحظات', 'تفاصيل', 'الشرح', 'description', 'transaction details', 'narrative', 'remarks', 'details'],
    debit: ['مبلغ مدين', 'المبلغ المدين', 'مدين', 'السحب', 'مسحوب', 'الخصم', 'مدفوعات', 'withdrawal', 'debit', 'money out', 'outflow'],
    credit: ['مبلغ دائن', 'المبلغ الدائن', 'دائن', 'الإيداع', 'ايداع', 'إيداعات', 'إيداع نقدي', 'deposit', 'credit', 'money in', 'inflow'],
    amount: ['مبلغ العملية', 'قيمة العملية', 'المبلغ', 'المبلغ بالريال', 'قيمة', 'amount', 'transaction amount', 'value'],
    type: ['تصنيف العملية', 'نوع العملية', 'نوع المعاملة', 'نوع الحركة', 'نوع القيد', 'transaction type', 'type']
  };

  function normalizeDigits(value) {
    return String(value == null ? '' : value).replace(/[٠-٩۰-۹]/g, digit => DIGIT_MAP[digit]);
  }

  function normalizeText(value) {
    return normalizeDigits(value)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^a-z0-9\u0600-\u06FF]/g, '');
  }

  function includesAlias(header, alias) {
    const h = normalizeText(header);
    const a = normalizeText(alias);
    if (!h || !a) return false;
    return h === a || h.includes(a);
  }

  function classifyHeader(value) {
    const header = normalizeText(value);
    if (!header || header.includes('رصيد') || header.includes('balance')) return null;

    // Check directional columns before generic amount: "مبلغ مدين" is a debit field.
    for (const role of ['date', 'debit', 'credit', 'description', 'type', 'amount']) {
      if (ALIASES[role].some(alias => includesAlias(header, alias))) return role;
    }
    return null;
  }

  function detectColumns(row) {
    const cells = row || [];
    const columns = { date: -1, description: -1, debit: -1, credit: -1, amount: -1, type: -1 };
    for (let index = 0; index < cells.length; index += 1) {
      const role = classifyHeader(cells[index]);
      if (role && columns[role] === -1) columns[role] = index;
    }

    if (detectProfile(cells) === 'alrajhi') {
      const exactIndex = label => cells.findIndex(cell => normalizeText(cell) === normalizeText(label));
      const gregorianDate = exactIndex('التاريخ الميلادي');
      const hijriDate = exactIndex('التاريخ الهجري');
      const statement = exactIndex('البيان');
      const notes = exactIndex('ملاحظات');
      columns.date = gregorianDate >= 0 ? gregorianDate : (hijriDate >= 0 ? hijriDate : columns.date);
      columns.description = statement >= 0 ? statement : (notes >= 0 ? notes : columns.description);
      columns.debit = exactIndex('مدين') >= 0 ? exactIndex('مدين') : columns.debit;
      columns.credit = exactIndex('دائن') >= 0 ? exactIndex('دائن') : columns.credit;
      columns.type = exactIndex('تصنيف العملية') >= 0 ? exactIndex('تصنيف العملية') : columns.type;
      columns.amount = -1;
    }
    return columns;
  }

  function detectProfile(row) {
    const headers = (row || []).map(normalizeText);
    const has = label => headers.includes(normalizeText(label));
    const requiredHeaders = ['الرصيد', 'مدين', 'دائن', 'تصنيف العملية', 'ملاحظات', 'البيان'];
    const hasDateHeader = has('التاريخ الميلادي') || has('التاريخ الهجري');
    return requiredHeaders.every(has) && hasDateHeader ? 'alrajhi' : null;
  }

  function findHeaderRow(rows) {
    const maxRows = Math.min((rows || []).length, 30);
    let best = { index: -1, columns: null, score: 0 };
    for (let index = 0; index < maxRows; index += 1) {
      const columns = detectColumns(rows[index]);
      const found = Object.values(columns).filter(value => value !== -1).length;
      const score = found + (columns.debit !== -1 ? 1 : 0) + (columns.date !== -1 ? 1 : 0);
      if (score > best.score) best = { index, columns, score };
    }
    if (best.index === -1) {
      return { index: 0, columns: detectColumns(rows && rows[0]), score: 0 };
    }
    return best;
  }

  function parseNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;

    let text = normalizeDigits(value).trim();
    if (!text) return null;
    text = text.replace(/[٬]/g, ',').replace(/[٫]/g, '.').replace(/[\u00A0\u202F]/g, ' ');
    const parenthesized = /^\s*\(.*\)\s*$/.test(text);
    const negativeSign = /[-−–—]/.test(text);
    let numeric = text.replace(/[^0-9.,]/g, '');
    if (!numeric || !/[0-9]/.test(numeric)) return null;

    const lastComma = numeric.lastIndexOf(',');
    const lastDot = numeric.lastIndexOf('.');
    if (lastComma !== -1 && lastDot !== -1) {
      const decimalSeparator = lastComma > lastDot ? ',' : '.';
      const thousandsSeparator = decimalSeparator === ',' ? '.' : ',';
      numeric = numeric.split(thousandsSeparator).join('');
      if (decimalSeparator === ',') numeric = numeric.replace(',', '.');
    } else if (lastComma !== -1) {
      const decimals = numeric.length - lastComma - 1;
      if (decimals === 1 || decimals === 2) numeric = numeric.replace(/,/g, '.');
      else numeric = numeric.replace(/,/g, '');
    } else if (lastDot !== -1) {
      const decimals = numeric.length - lastDot - 1;
      if (decimals === 3) numeric = numeric.replace(/\./g, '');
      else if (decimals > 3) numeric = numeric.replace(/\./g, '');
    }

    const parsed = Number.parseFloat(numeric);
    if (!Number.isFinite(parsed)) return null;
    return parenthesized || negativeSign ? -Math.abs(parsed) : parsed;
  }

  function formatDate(value, order, isHijri, spreadsheetLib) {
    if (value === null || value === undefined || value === '') return '';
    if (isHijri) return String(value).trim();

    if (typeof value === 'number') {
      const dateCode = spreadsheetLib && spreadsheetLib.SSF && spreadsheetLib.SSF.parse_date_code(value);
      if (dateCode) {
        return `${dateCode.y}-${String(dateCode.m).padStart(2, '0')}-${String(dateCode.d).padStart(2, '0')}`;
      }
    }

    const original = String(value).trim();
    const text = normalizeDigits(original).split(/[T ]/)[0];
    const parts = text.split(/[./-]/);
    if (parts.length !== 3 || parts.some(part => !/^\d+$/.test(part))) return original;

    const nums = parts.map(Number);
    let year, month, day;
    if (parts[0].length === 4) {
      [year, month, day] = nums;
    } else if (parts[2].length === 4) {
      year = nums[2];
      if (order === 'mdy') [month, day] = [nums[0], nums[1]];
      else [day, month] = [nums[0], nums[1]];
    } else {
      return original;
    }

    if (month < 1 || month > 12 || day < 1 || day > 31) return original;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function isExpenseType(value) {
    const text = normalizeText(value);
    if (!text) return null;
    const creditTerms = ['دائن', 'ايداع', 'ايداعنقدي', 'راتب', 'استرداد', 'مردود', 'deposit', 'credit', 'incoming', 'moneyin', 'refund', 'reversal', 'cashin'];
    if (creditTerms.some(term => text.includes(normalizeText(term)))) return false;
    const debitTerms = ['مدين', 'سحب', 'شراء', 'دفع', 'خصم', 'رسوم', 'مدفوع', 'تحويلصادر', 'withdraw', 'debit', 'purchase', 'payment', 'fee', 'outgoing', 'moneyout', 'pos'];
    if (debitTerms.some(term => text.includes(normalizeText(term)))) return true;
    return null;
  }

  function classifyExpenseCategory(value) {
    const text = normalizeText(value);
    if (!text) return 'غير مصنف';

    const rules = [
      ['الرسوم والعمولات', ['رسوم', 'عموله', 'عمولات', 'اجرهخدمه', 'fee', 'fees', 'commission', 'charges', 'servicecharge']],
      ['الأقساط والتمويل', ['اقساط', 'قسط', 'تمويل', 'finance', 'financing', 'loan', 'installment', 'installments']],
      ['الفواتير والسداد', ['سداد', 'فاتوره', 'فواتير', 'billpayment', 'billpay', 'utility', 'electricity', 'waterbill', 'telecombill', 'sadad']],
      ['التحويلات', ['تحويل', 'حواله', 'حوالات', 'transfer', 'remittance', 'wiretransfer', 'swift']],
      ['السحب النقدي', ['سحبنقدي', 'سحبمنالصراف', 'صرافالي', 'atmwithdrawal', 'cashwithdrawal', 'cashwithdraw', 'withdrawal']],
      ['المطاعم والبقالة', ['مطعم', 'مطاعم', 'مقهى', 'كافيه', 'بقاله', 'سوبرماركت', 'مطاحن', 'restaurant', 'cafe', 'grocery', 'supermarket', 'bakery']],
      ['النقل والوقود', ['وقود', 'بنزين', 'محطهوقود', 'نقل', 'سياره اجره', 'fuel', 'petrol', 'gasstation', 'uber', 'careem', 'taxi', 'transport']],
      ['الصحة', ['صيدليه', 'مستشفي', 'عياده', 'طبي', 'pharmacy', 'hospital', 'clinic', 'medical']],
      ['التسوق والمشتريات', ['شراء', 'مشتريات', 'نقطهبيع', 'متجر', 'تسوق', 'purchase', 'merchant', 'ecommerce', 'cardpurchase', 'pos', 'shop', 'store']]
    ];

    const match = rules.find(([, terms]) => terms.some(term => text.includes(normalizeText(term))));
    return match ? match[0] : 'غير مصنف';
  }

  function summarizeCategories(records) {
    const categories = new Map();
    for (const record of records || []) {
      const category = record.category || 'غير مصنف';
      const summary = categories.get(category) || { category, count: 0, total: 0 };
      summary.count += 1;
      summary.total += record.amount;
      categories.set(category, summary);
    }
    return [...categories.values()].map(summary => ({
      ...summary,
      total: Math.round((summary.total + Number.EPSILON) * 100) / 100
    })).sort((a, b) => b.total - a.total || a.category.localeCompare(b.category, 'ar'));
  }

  function groupPdfTextItems(items) {
    const positioned = (items || []).map(item => {
      const transform = item && Array.isArray(item.transform) ? item.transform : [];
      return {
        text: String(item && item.str != null ? item.str : '').replace(/\s+/g, ' ').trim(),
        x: Number(transform[4]),
        y: Number(transform[5]),
        width: Math.max(0, Number(item && item.width) || 0)
      };
    }).filter(item => item.text && Number.isFinite(item.x) && Number.isFinite(item.y))
      .sort((a, b) => b.y - a.y || a.x - b.x);

    const lines = [];
    for (const item of positioned) {
      const current = lines[lines.length - 1];
      if (!current || Math.abs(current.y - item.y) > 3.5) {
        lines.push({ y: item.y, items: [item] });
      } else {
        current.items.push(item);
        current.y = current.items.reduce((sum, part) => sum + part.y, 0) / current.items.length;
      }
    }
    return lines.map(line => ({
      ...line,
      items: line.items.sort((a, b) => a.x - b.x)
    }));
  }

  function isPdfHeaderLine(line) {
    const roles = new Set((line && line.items || [])
      .map(item => classifyHeader(item.text))
      .filter(Boolean));
    const hasAmount = roles.has('debit') || roles.has('credit') || roles.has('amount');
    return roles.has('date') && hasAmount;
  }

  function mapPdfLineToCells(line, anchors) {
    const cells = anchors.map(() => '');
    for (const item of line.items) {
      const center = item.x + item.width / 2;
      let nearest = 0;
      let distance = Infinity;
      for (let index = 0; index < anchors.length; index += 1) {
        const candidate = Math.abs(center - anchors[index]);
        if (candidate < distance) {
          distance = candidate;
          nearest = index;
        }
      }
      cells[nearest] = cells[nearest] ? `${cells[nearest]} ${item.text}` : item.text;
    }
    return cells;
  }

  function pdfPagesToRows(pages) {
    const rows = [];
    let previousAnchors = null;

    for (const pageItems of pages || []) {
      const lines = groupPdfTextItems(pageItems);
      if (!lines.length) continue;
      const headerIndex = lines.findIndex(isPdfHeaderLine);

      if (headerIndex >= 0) {
        const headerLine = lines[headerIndex];
        previousAnchors = headerLine.items.map(item => item.x + item.width / 2);
        rows.push(headerLine.items.map(item => item.text));
        for (let index = headerIndex + 1; index < lines.length; index += 1) {
          const line = lines[index];
          if (isPdfHeaderLine(line)) {
            previousAnchors = line.items.map(item => item.x + item.width / 2);
            rows.push(line.items.map(item => item.text));
          } else {
            rows.push(mapPdfLineToCells(line, previousAnchors));
          }
        }
      } else if (previousAnchors) {
        lines.forEach(line => rows.push(mapPdfLineToCells(line, previousAnchors)));
      } else {
        lines.forEach(line => rows.push(line.items.map(item => item.text)));
      }
    }

    return rows.filter(row => row.some(cell => String(cell || '').trim()));
  }

  function buildTransactions(rows, options) {
    const { headerIndex, columns, mode, dateOrder, dateIsHijri, spreadsheetLib } = options;
    const records = [];
    let skipped = 0;
    let ambiguous = 0;

    for (let index = headerIndex + 1; index < rows.length; index += 1) {
      const row = rows[index] || [];
      const dateValue = columns.date >= 0 ? row[columns.date] : '';
      const descriptionValue = columns.description >= 0 ? row[columns.description] : '';
      let amount = null;

      if (mode === 'separate') {
        amount = columns.debit >= 0 ? parseNumber(row[columns.debit]) : null;
        if (amount !== null) amount = Math.abs(amount);
      } else if (mode === 'negative' || mode === 'positive') {
        const rawAmount = columns.amount >= 0 ? parseNumber(row[columns.amount]) : null;
        if (rawAmount !== null && ((mode === 'negative' && rawAmount < 0) || (mode === 'positive' && rawAmount > 0))) {
          amount = Math.abs(rawAmount);
        }
      } else if (mode === 'type') {
        const rawAmount = columns.amount >= 0 ? parseNumber(row[columns.amount]) : null;
        const decision = columns.type >= 0 ? isExpenseType(row[columns.type]) : null;
        if (decision === true && rawAmount !== null) amount = Math.abs(rawAmount);
        else if (decision === null && rawAmount !== null) ambiguous += 1;
      }

      if (amount === null || amount <= 0) {
        skipped += 1;
        continue;
      }

      records.push({
        amount,
        date: formatDate(dateValue, dateOrder, dateIsHijri, spreadsheetLib),
        description: String(descriptionValue == null ? '' : descriptionValue).trim(),
        category: classifyExpenseCategory(String(row[columns.type] == null ? '' : row[columns.type]) + ' ' + String(descriptionValue == null ? '' : descriptionValue))
      });
    }
    return { records, skipped, ambiguous, categorySummary: summarizeCategories(records) };
  }

  const api = { normalizeText, classifyHeader, detectColumns, detectProfile, findHeaderRow, parseNumber, formatDate, isExpenseType, classifyExpenseCategory, summarizeCategories, pdfPagesToRows, buildTransactions };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.BankStatementParser = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
