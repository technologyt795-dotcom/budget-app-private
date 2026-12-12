(() => {
  'use strict';

  const Parser = window.BankStatementParser;
  const fileInput = document.getElementById('excelFile');
  const dropArea = document.getElementById('dropArea');
  const uploadText = document.getElementById('uploadText');
  const processBtn = document.getElementById('processBtn');
  const mappingPanel = document.getElementById('mappingPanel');
  const mappingHint = document.getElementById('mappingHint');
  const previewSummary = document.getElementById('previewSummary');
  const categorySummary = document.getElementById('categorySummary');
  const categorySummaryRows = document.getElementById('categorySummaryRows');
  const previewRows = document.getElementById('previewRows');
  const statusDiv = document.getElementById('status');

  let selectedFile = null;
  let rawRows = [];
  let headerRowIndex = 0;
  let headerCells = [];
  let fileLoadId = 0;
  let pdfjsPromise = null;
  let specializedResult = null;
  let activeTab = 'expenses';
  let incomeEdits = [];
  const PDFJS_VERSION = '6.5.438';
  const MAX_PDF_SIZE_BYTES = 25 * 1024 * 1024;
  const MAX_PDF_PAGES = 100;

  const selectors = {
    date: document.getElementById('dateColumn'),
    description: document.getElementById('descriptionColumn'),
    debit: document.getElementById('debitColumn'),
    credit: document.getElementById('creditColumn'),
    amount: document.getElementById('amountColumn'),
    type: document.getElementById('typeColumn')
  };
  const amountMode = document.getElementById('amountMode');
  const dateOrder = document.getElementById('dateOrder');

  dropArea.addEventListener('click', event => {
    if (event.target !== fileInput) fileInput.click();
  });
  dropArea.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', event => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) loadFile(file);
  });
  ['dragenter', 'dragover'].forEach(type => dropArea.addEventListener(type, event => {
    event.preventDefault();
    dropArea.classList.add('drop-active');
  }));
  ['dragleave', 'drop'].forEach(type => dropArea.addEventListener(type, event => {
    event.preventDefault();
    dropArea.classList.remove('drop-active');
  }));
  dropArea.addEventListener('drop', event => {
    const file = event.dataTransfer && event.dataTransfer.files[0];
    if (file) loadFile(file);
  });
  Object.values(selectors).forEach(select => select.addEventListener('change', () => { incomeEdits = []; updatePreview(); }));
  amountMode.addEventListener('change', () => { incomeEdits = []; updatePreview(); });
  dateOrder.addEventListener('change', () => { incomeEdits = []; updatePreview(); });
  processBtn.addEventListener('click', processAndDownload);

  window.setAnalyzerTab = function (tab) {
    activeTab = tab === 'income' ? 'income' : 'expenses';
    const income = activeTab === 'income';
    document.getElementById('expensesTab').setAttribute('aria-selected', String(!income));
    document.getElementById('incomeTab').setAttribute('aria-selected', String(income));
    document.getElementById('expensesTab').className = income
      ? 'rounded-lg px-4 py-3 text-sm font-bold text-slate-600'
      : 'rounded-lg bg-white px-4 py-3 text-sm font-bold text-blue-800 shadow-sm';
    document.getElementById('incomeTab').className = income
      ? 'rounded-lg bg-white px-4 py-3 text-sm font-bold text-emerald-800 shadow-sm'
      : 'rounded-lg px-4 py-3 text-sm font-bold text-slate-600';
    document.getElementById('incomeSafetyNote').classList.toggle('hidden', !income);
    processBtn.textContent = income ? 'تنزيل ملف الدخل المستورد' : 'تنزيل ملف المصروفات الموحد';
    if (rawRows.length) updatePreview();
  };

  function loadFile(file) {
    const fileName = String(file.name || '').trim();
    const mimeType = String(file.type || '').toLowerCase();
    const isPdf = /\.pdf$/i.test(fileName) || mimeType === 'application/pdf';
    const isSpreadsheet = /\.(xlsx|xls|csv)$/i.test(fileName) || [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/vnd.ms-excel.sheet.macroenabled.12',
      'text/csv',
      'application/csv',
      'text/tab-separated-values',
      'application/octet-stream'
    ].includes(mimeType);
    if (!isPdf && !isSpreadsheet) {
      showStatus('اختر ملفًا بامتداد .xlsx أو .xls أو .csv أو .pdf.', 'error');
      return;
    }
    if (isPdf && file.size > MAX_PDF_SIZE_BYTES) {
      showStatus('حجم ملف PDF أكبر من الحد المسموح به وهو 25 ميغابايت.', 'error');
      return;
    }

    selectedFile = file;
    incomeEdits = [];
    const requestId = ++fileLoadId;
    rawRows = [];
    specializedResult = null;
    mappingPanel.classList.add('hidden');
    processBtn.disabled = true;
    uploadText.textContent = `تم اختيار: ${fileName || 'ملف كشف الحساب'}`;
    showStatus(isPdf ? 'جارٍ تجهيز قراءة PDF محليًا في متصفحك…' : 'جارٍ قراءة الملف محليًا في متصفحك…', 'info');

    if (isPdf) {
      loadPdfFile(file, requestId);
      return;
    }

    if (!window.XLSX) {
      showStatus('تعذر تحميل قارئ Excel. تحقق من اتصال الإنترنت ثم أعد تحميل الصفحة.', 'error');
      return;
    }

    readSpreadsheetFile(file, requestId);
  }

  async function readFileBytes(file) {
    if (!file || !file.size) throw new Error('empty-file');
    if (typeof file.arrayBuffer === 'function') {
      try {
        return await Promise.race([
          file.arrayBuffer(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('read-timeout')), 30000))
        ]);
      } catch (_) { /* Safari بعض ملفات Files قد يحتاج FileReader بدل arrayBuffer. */ }
    }
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      const timer = setTimeout(() => {
        try { reader.abort(); } catch (_) {}
        reject(new Error('read-timeout'));
      }, 30000);
      reader.onload = event => { clearTimeout(timer); resolve(event.target.result); };
      reader.onerror = () => { clearTimeout(timer); reject(new Error('read-failed')); };
      reader.onabort = () => { clearTimeout(timer); reject(new Error('read-aborted')); };
      reader.readAsArrayBuffer(file);
    });
  }

  async function readSpreadsheetFile(file, requestId) {
    try {
      const bytes = await readFileBytes(file);
      if (requestId !== fileLoadId) return;
      showStatus('جارٍ تحليل محتوى Excel محليًا…', 'info');
      // لا نستخدم WTF=true هنا؛ بعض ملفات XLS القديمة تحتوي سجلات اختيارية
      // صحيحة لكنها تجعل SheetJS يرفض الملف بدل محاولة استخراج خلاياه.
      const workbook = XLSX.read(new Uint8Array(bytes), { type: 'array', cellDates: false, WTF: false });
      const firstSheet = workbook.SheetNames && workbook.SheetNames[0];
      if (!firstSheet) throw new Error('no-sheet');
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], { header: 1, defval: '' });
      if (!rows.length) throw new Error('empty-sheet');
      prepareRows(rows, 'spreadsheet');
    } catch (error) {
      console.error(error);
      if (requestId !== fileLoadId) return;
      const message = error.message === 'empty-file'
        ? 'الملف المختار فارغ أو لم يكتمل تنزيله من Google Drive.'
        : error.message === 'read-timeout'
          ? 'استغرقت قراءة الملف وقتًا طويلًا. نزّل الملف إلى جهازك ثم أعد اختياره.'
          : 'تعذر تحليل ملف Excel. افتحه في Excel ثم احفظه بصيغة .xlsx وأعد اختياره.';
      showStatus(message, 'error');
    }
  }

  function loadPdfJs() {
    if (!pdfjsPromise) {
      const cdnBase = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}`;
      pdfjsPromise = import(`${cdnBase}/build/pdf.mjs`).then(pdfjs => {
        pdfjs.GlobalWorkerOptions.workerSrc = `${cdnBase}/build/pdf.worker.mjs`;
        return pdfjs;
      }).catch(error => {
        pdfjsPromise = null;
        throw error;
      });
    }
    return pdfjsPromise;
  }

  async function loadPdfFile(file, requestId) {
    let loadingTask = null;
    try {
      const pdfjs = await loadPdfJs();
      if (requestId !== fileLoadId) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      loadingTask = pdfjs.getDocument({ data: bytes, isEvalSupported: false });
      const pdf = await loadingTask.promise;
      if (pdf.numPages > MAX_PDF_PAGES) throw new Error('too-many-pages');

      const pages = [];
      let extractedCharacters = 0;
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        if (requestId !== fileLoadId) return;
        showStatus(`جارٍ استخراج النص من صفحة ${pageNumber} من ${pdf.numPages}…`, 'info');
        const page = await pdf.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const items = (textContent.items || []).filter(item => item && typeof item.str === 'string' && item.str.trim());
        extractedCharacters += items.reduce((total, item) => total + item.str.length, 0);
        const viewport = page.getViewport({ scale: 1 });
        pages.push(Parser.transformPdfPageItems(items, viewport.transform));
        page.cleanup();
      }

      if (requestId !== fileLoadId) return;
      if (extractedCharacters < 8) {
        showStatus('لم نعثر على نص قابل للاستخراج. قد يكون الملف ممسوحًا ضوئيًا كصورة؛ قراءة الصور بتقنية OCR غير متاحة بعد.', 'error');
        return;
      }

      const pdfLines = Parser.pdfPagesToTextLines(pages);
      if (Parser.isANBProfile(pdfLines, file.name)) {
        const anbResult = Parser.parseANBTextLines(pdfLines, { dateOrder: dateOrder.value });
        if (anbResult.records.length > 0) {
          prepareSpecializedResult(anbResult);
          showStatus(`تعرّفنا على تنسيق ANB واستخرجنا ${anbResult.records.length} عملية مصروف.`, 'success');
          return;
        }
      }

      const rows = Parser.pdfPagesToRows(pages);
      if (!rows.length || Parser.findHeaderRow(rows).score === 0) {
        showStatus('استخرجنا نص PDF، لكن لم نتعرف على صف عناوين جدول المعاملات. جرّب Excel أو CSV، أو أرسل عينة PDF منزوعة البيانات لاختبار تنسيقها.', 'error');
        return;
      }
      prepareRows(rows, 'pdf');
    } catch (error) {
      console.error(error);
      if (requestId !== fileLoadId) return;
      if (error && error.name === 'PasswordException') {
        showStatus('ملف PDF محمي بكلمة مرور. أزل الحماية محليًا ثم أعد اختياره.', 'error');
      } else if (error && error.message === 'too-many-pages') {
        showStatus(`يتجاوز الملف الحد الحالي (${MAX_PDF_PAGES} صفحة). قسّمه إلى ملفات أصغر ثم أعد المحاولة.`, 'error');
      } else {
        showStatus('تعذرت قراءة PDF. تأكد من سلامة الملف واتصال الإنترنت لتحميل مكتبة PDF.js، أو استخدم Excel أو CSV.', 'error');
      }
    } finally {
      if (loadingTask) {
        try { await loadingTask.destroy(); } catch (_) { /* The loading task may already be closed. */ }
      }
    }
  }

  function prepareRows(rows, sourceKind) {
    specializedResult = null;
    rawRows = rows;
    const detected = Parser.findHeaderRow(rawRows);
    headerRowIndex = detected.index;
    headerCells = rawRows[headerRowIndex] || [];
    populateColumnSelectors(headerCells, detected.columns);
    const profile = Parser.detectProfile(headerCells);
    if (profile === 'alrajhi' && sourceKind === 'pdf') {
      mappingHint.textContent = `تعرّفنا مبدئيًا على عناوين الراجحي في صف PDF رقم ${headerRowIndex + 1}. راجع مطابقة الأعمدة والمعاينة؛ لا يُعد ذلك اختبارًا نهائيًا لتنسيق PDF المصرفي.`;
    } else if (profile === 'alrajhi') {
      mappingHint.textContent = `تعرّفنا مبدئيًا على عناوين قالب الراجحي في صف ${headerRowIndex + 1}. راجع المعاينة؛ هذا تحقق للعناوين ولا يثبت صحة كل تنسيقات الملفات.`;
    } else if (detected.score > 0) {
      mappingHint.textContent = `عثرنا مبدئيًا على صف العناوين رقم ${headerRowIndex + 1}. راجع الربط وطريقة تحديد المصروف قبل التنزيل.`;
    } else {
      mappingHint.textContent = 'لم نتعرف تلقائيًا على عناوين الأعمدة. اخترها يدويًا من القوائم؛ لن نخمن اتجاه المبلغ.';
    }
    mappingPanel.classList.remove('hidden');
    updatePreview();
  }

  function prepareSpecializedResult(result) {
    specializedResult = result;
    rawRows = [
      ['التاريخ', 'المبلغ', 'الوصف'],
      ...(result.records || []).map(record => [record.date, record.amount, record.description])
    ];
    headerRowIndex = 0;
    headerCells = rawRows[0];
    populateColumnSelectors(headerCells, { date: 0, description: 2, debit: -1, credit: -1, amount: 1, type: -1 });
    amountMode.value = 'positive';
    mappingHint.textContent = `تم التعرف تلقائيًا على تخطيط ANB ذي الأسطر المتعددة، وربط تاريخ العملية بتاريخ التنفيذ. عُرضت المصروفات فقط مع حجب الأرقام الحساسة.`;
    mappingPanel.classList.remove('hidden');
    updatePreview();
  }

  function populateColumnSelectors(headers, detectedColumns) {
    for (const [role, select] of Object.entries(selectors)) {
      select.replaceChildren();
      const blank = document.createElement('option');
      blank.value = '-1';
      blank.textContent = 'غير محدد';
      select.appendChild(blank);
      headers.forEach((header, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        const name = String(header == null ? '' : header).trim();
        option.textContent = `${columnLetter(index)} — ${name || 'عمود بلا عنوان'}`;
        select.appendChild(option);
      });
      select.value = String(detectedColumns[role] == null ? -1 : detectedColumns[role]);
    }

    if (detectedColumns.debit >= 0) amountMode.value = 'separate';
    else if (detectedColumns.amount >= 0 && detectedColumns.type >= 0) amountMode.value = 'type';
    else amountMode.value = '';
  }

  function columnLetter(index) {
    let number = index + 1;
    let label = '';
    while (number > 0) {
      const remainder = (number - 1) % 26;
      label = String.fromCharCode(65 + remainder) + label;
      number = Math.floor((number - 1) / 26);
    }
    return label;
  }

  function currentColumns() {
    const result = {};
    for (const [role, select] of Object.entries(selectors)) result[role] = Number.parseInt(select.value, 10);
    return result;
  }

  function currentOptions() {
    const columns = currentColumns();
    const dateHeader = columns.date >= 0 ? String(headerCells[columns.date] || '') : '';
    return {
      headerIndex: headerRowIndex,
      columns,
      mode: amountMode.value,
      dateOrder: dateOrder.value,
      dateIsHijri: Parser.normalizeText(dateHeader).includes('هجري'),
      spreadsheetLib: XLSX
    };
  }

  function mappingError(options) {
    if (options.columns.date < 0) return 'اختر عمود التاريخ أولًا.';
    if (!options.mode) return 'اختر طريقة تحديد اتجاه العملية؛ لا يمكن استنتاجها بأمان من عمود مبلغ غير واضح.';
    if (options.mode === 'separate' && (activeTab === 'income' ? options.columns.credit < 0 : options.columns.debit < 0)) return activeTab === 'income' ? 'اختر عمود الدائن أو الإيداع.' : 'اختر عمود المدين أو السحب.';
    if ((options.mode === 'negative' || options.mode === 'positive') && options.columns.amount < 0) return 'اختر عمود المبلغ.';
    if (options.mode === 'type' && (options.columns.amount < 0 || options.columns.type < 0)) return 'اختر عمود المبلغ وعمود نوع العملية.';
    return '';
  }

  function analyzeCurrent() {
    if (specializedResult) {
      if (activeTab === 'income') return { error: '', result: {
        ...specializedResult,
        records: specializedResult.incomeRecords || [],
        categorySummary: specializedResult.incomeCategorySummary || []
      } };
      return { error: '', result: specializedResult };
    }
    const options = currentOptions();
    const error = mappingError(options);
    if (error) return { error, result: null };
    return { error: '', result: Parser.buildTransactions(rawRows, options, activeTab) };
  }

  function updatePreview() {
    if (!rawRows.length) return;
    const analysis = analyzeCurrent();
    previewRows.replaceChildren();
    if (analysis.error) {
      previewSummary.textContent = analysis.error;
      previewSummary.className = 'mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 ring-1 ring-amber-200';
      categorySummary.classList.add('hidden');
      categorySummaryRows.replaceChildren();
      processBtn.disabled = true;
      return;
    }

    const { records, skipped, ambiguous, categorySummary: summary } = analysis.result;
    const ambiguousText = ambiguous ? ` ويوجد ${ambiguous} صفًا لم يُحدد اتجاهه واستُبعد.` : '';
    const depositsText = analysis.result.profile === 'anb' && analysis.result.deposits
      ? ` وتم تجاهل ${analysis.result.deposits} إيداع/استرداد.`
      : '';
    previewSummary.textContent = activeTab === 'income'
      ? `معاينة: ${records.length} مبلغ وارد مرشح للمراجعة؛ المعتمد كدخل فعلي: ${incomeEdits.filter(item => item && item.classification === 'income').length}. لا يُصدّر أي مبلغ قبل اعتماده.`
      : `معاينة: ${records.length} عملية مصروف، واستُبعد ${skipped} صفًا غير مطابق.${depositsText}${ambiguousText}`;
    previewSummary.className = 'mt-4 rounded-xl bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800 ring-1 ring-blue-200';

    categorySummaryRows.replaceChildren();
    (summary || []).forEach(item => {
      const row = document.createElement('tr');
      const categoryCell = document.createElement('td');
      categoryCell.className = 'px-4 py-2.5 font-semibold';
      categoryCell.textContent = item.category;
      const countCell = document.createElement('td');
      countCell.className = 'px-4 py-2.5';
      countCell.textContent = new Intl.NumberFormat('ar-SA').format(item.count);
      const totalCell = document.createElement('td');
      totalCell.className = 'px-4 py-2.5 font-semibold';
      totalCell.textContent = new Intl.NumberFormat('ar-SA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(item.total);
      row.append(categoryCell, countCell, totalCell);
      categorySummaryRows.appendChild(row);
    });
    categorySummary.classList.toggle('hidden', !summary || summary.length === 0);

    if (activeTab === 'income') {
      records.forEach((record, index) => {
        if (!incomeEdits[index]) incomeEdits[index] = { classification: 'review', category: record.category || 'دخل آخر', description: record.description || '' };
        const edit = incomeEdits[index];
        const card = document.createElement('div');
        card.className = 'grid gap-2 border-b border-slate-100 py-3 last:border-0 sm:grid-cols-[6rem_7rem_1fr]';
        const details = document.createElement('div');
        details.className = 'text-xs text-slate-500';
        details.textContent = `${record.date || '—'} · ${new Intl.NumberFormat('ar-SA', { maximumFractionDigits: 2 }).format(record.amount)} ر.س`;
        const classification = document.createElement('select');
        classification.className = 'rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs';
        [['review','بحاجة للمراجعة'],['income','دخل فعلي'],['transfer','تحويل داخلي'],['refund','استرداد مبلغ'],['deposit','إيداع نقدي'],['exclude','استبعاد']].forEach(([value,label]) => {
          const option = document.createElement('option'); option.value = value; option.textContent = label; classification.appendChild(option);
        });
        classification.value = edit.classification;
        classification.addEventListener('change', () => {
          edit.classification = classification.value;
          previewSummary.textContent = `معاينة: ${records.length} مبلغ وارد مرشح للمراجعة؛ المعتمد كدخل فعلي: ${incomeEdits.filter(item => item && item.classification === 'income').length}. لا يُصدّر أي مبلغ قبل اعتماده.`;
          processBtn.disabled = !incomeEdits.some(item => item && item.classification === 'income');
        });
        const fields = document.createElement('div');
        fields.className = 'grid gap-2 sm:grid-cols-2';
        const description = document.createElement('input');
        description.className = 'min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs';
        description.value = edit.description; description.placeholder = 'وصف العملية';
        description.setAttribute('aria-label', 'تعديل وصف عملية الدخل');
        description.addEventListener('input', () => { edit.description = description.value; });
        const category = document.createElement('input');
        category.className = 'min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs';
        category.value = edit.category; category.placeholder = 'فئة الدخل مثل راتب أو عمل حر';
        category.setAttribute('aria-label', 'فئة الدخل');
        category.addEventListener('input', () => { edit.category = category.value; });
        fields.append(description, category);
        card.append(details, classification, fields);
        previewRows.appendChild(card);
      });
    } else records.slice(0, 5).forEach(record => {
      const row = document.createElement('div');
      row.className = 'grid grid-cols-[6rem_6rem_1fr] gap-2 border-b border-slate-100 py-2 text-xs last:border-0 sm:text-sm';
      const date = document.createElement('span');
      date.className = 'text-slate-500';
      date.textContent = record.date || '—';
      const amount = document.createElement('span');
      amount.className = 'font-bold text-slate-800';
      amount.textContent = new Intl.NumberFormat('ar-SA', { maximumFractionDigits: 2 }).format(record.amount);
      const description = document.createElement('span');
      description.className = 'truncate text-slate-600';
      description.textContent = record.description || 'بدون وصف';
      row.append(date, amount, description);
      previewRows.appendChild(row);
    });

    processBtn.disabled = activeTab === 'income'
      ? !incomeEdits.some(item => item && item.classification === 'income')
      : records.length === 0;
    if (records.length === 0) showStatus(activeTab === 'income' ? 'لم نجد مبالغ واردة وفق الربط الحالي. راجع عمود الدائن أو طريقة تحديد الاتجاه.' : 'لم نجد عمليات مصروف وفق الربط الحالي. راجع الأعمدة وطريقة تحديد المصروف.', 'info');
    else showStatus('', '');
  }

  function processAndDownload() {
    const analysis = analyzeCurrent();
    if (analysis.error) {
      showStatus(analysis.error, 'error');
      return;
    }
    const { records, ambiguous } = analysis.result;
    const income = activeTab === 'income';
    const exportRecords = income
      ? records.map((record, index) => ({ ...record, ...incomeEdits[index] })).filter(record => record.classification === 'income')
      : records;
    if (!exportRecords.length) {
      showStatus(income ? 'لا توجد عمليات اعتمدتها كدخل فعلي. راجع التصنيف قبل التصدير.' : 'لا توجد عمليات مصروف مؤكدة للتنزيل. راجع المعاينة والاختيارات.', 'error');
      return;
    }

    const exportData = income
      ? [['المبلغ', 'الفئة', 'التاريخ', 'الوصف', 'نوع المعاملة', 'حالة التصنيف']]
      : [['المبلغ', 'الفئة', 'التاريخ', 'الملاحظات']];
    exportRecords.forEach(record => exportData.push(income
      ? [record.amount, record.category || 'دخل آخر', record.date, record.description, 'income', 'classified']
      : [record.amount, record.category || 'غير مصنف', record.date, record.description]));
    const worksheet = XLSX.utils.aoa_to_sheet(exportData);
    worksheet['!cols'] = [{ wch: 15 }, { wch: 18 }, { wch: 18 }, { wch: 45 }];
    const manifest = XLSX.utils.aoa_to_sheet([
      ['schema_version', 'budget_import_v1'],
      ['source', 'statement_analyzer'],
      ['export_type', income ? 'income' : 'expenses'],
      ['exported_at', new Date().toISOString()],
    ]);
    const output = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(output, worksheet, income ? 'الدخل' : 'المصاريف');
    XLSX.utils.book_append_sheet(output, manifest, 'manifest');
    XLSX.writeFile(output, income ? 'دخل_مستورد.xlsx' : 'مصاريف_مستوردة.xlsx');

    let message = income
      ? `تم تجهيز ${exportRecords.length} سجل دخل اعتمدته يدويًا وتنزيل الملف بنجاح.`
      : `تم تجهيز ${exportRecords.length} عملية مصروف وتنزيل الملف بنجاح.`;
    if (!income && ambiguous) message += ` تنبيه: استُبعد ${ambiguous} صفًا لأن نوعه لم يوضح إن كان مدينًا أم دائنًا.`;
    showStatus(message, 'success');
  }

  function showStatus(message, type) {
    statusDiv.textContent = message;
    statusDiv.className = 'mt-4 rounded-xl px-4 py-3 text-sm font-semibold';
    if (!message) {
      statusDiv.classList.add('hidden');
      return;
    }
    const styles = type === 'success'
      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
      : type === 'error'
        ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
        : 'bg-blue-50 text-blue-700 ring-1 ring-blue-200';
    statusDiv.classList.add(...styles.split(' '));
  }
})();
