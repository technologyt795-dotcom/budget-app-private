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
    if (event.target.files && event.target.files[0]) loadFile(event.target.files[0]);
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
  Object.values(selectors).forEach(select => select.addEventListener('change', updatePreview));
  amountMode.addEventListener('change', updatePreview);
  dateOrder.addEventListener('change', updatePreview);
  processBtn.addEventListener('click', processAndDownload);

  function loadFile(file) {
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      showStatus('اختر ملفًا بامتداد .xlsx أو .xls أو .csv.', 'error');
      return;
    }
    selectedFile = file;
    rawRows = [];
    mappingPanel.classList.add('hidden');
    processBtn.disabled = true;
    uploadText.textContent = `تم اختيار: ${file.name}`;
    showStatus('جارٍ قراءة الملف محليًا في متصفحك…', 'info');

    const reader = new FileReader();
    reader.onload = event => {
      try {
        const workbook = XLSX.read(new Uint8Array(event.target.result), { type: 'array', cellDates: false });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        rawRows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
        if (!rawRows.length) {
          showStatus('الملف فارغ أو لا يحتوي صفوفًا قابلة للقراءة.', 'error');
          return;
        }

        const detected = Parser.findHeaderRow(rawRows);
        headerRowIndex = detected.index;
        headerCells = rawRows[headerRowIndex] || [];
        populateColumnSelectors(headerCells, detected.columns);
        const profile = Parser.detectProfile(headerCells);
        mappingHint.textContent = profile === 'alrajhi'
          ? `تعرّفنا على قالب الراجحي التجريبي الذي أرسلته في صف العناوين ${headerRowIndex + 1}. اخترنا التاريخ الميلادي والبيان وربطنا المدين والدائن؛ راجع المعاينة، فهذا تحقق للعناوين فقط.`
          : detected.score > 0
            ? `عثرنا مبدئيًا على صف العناوين رقم ${headerRowIndex + 1}. راجع الربط وطريقة تحديد المصروف قبل التنزيل.`
            : 'لم نتعرف تلقائيًا على عناوين الأعمدة. اخترها يدويًا من القوائم؛ لن نخمن اتجاه المبلغ.';
        mappingPanel.classList.remove('hidden');
        updatePreview();
      } catch (error) {
        console.error(error);
        showStatus('تعذر قراءة هذا الملف. جرّب حفظه بصيغة Excel أو CSV بترميز UTF-8.', 'error');
      }
    };
    reader.onerror = () => showStatus('تعذرت قراءة الملف من جهازك. حاول اختياره مرة أخرى.', 'error');
    reader.readAsArrayBuffer(file);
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
    if (!options.mode) return 'اختر طريقة تحديد المصروف؛ لا يمكن استنتاجها بأمان من عمود مبلغ غير واضح.';
    if (options.mode === 'separate' && options.columns.debit < 0) return 'اختر عمود المدين أو السحب.';
    if ((options.mode === 'negative' || options.mode === 'positive') && options.columns.amount < 0) return 'اختر عمود المبلغ.';
    if (options.mode === 'type' && (options.columns.amount < 0 || options.columns.type < 0)) return 'اختر عمود المبلغ وعمود نوع العملية.';
    return '';
  }

  function analyzeCurrent() {
    const options = currentOptions();
    const error = mappingError(options);
    if (error) return { error, result: null };
    return { error: '', result: Parser.buildTransactions(rawRows, options) };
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
    previewSummary.textContent = `معاينة: ${records.length} عملية مصروف، واستُبعد ${skipped} صفًا غير مطابق.${ambiguousText}`;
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

    records.slice(0, 5).forEach(record => {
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

    processBtn.disabled = records.length === 0;
    if (records.length === 0) showStatus('لم نجد عمليات مصروف وفق الربط الحالي. راجع الأعمدة وطريقة تحديد المصروف.', 'info');
    else showStatus('', '');
  }

  function processAndDownload() {
    const analysis = analyzeCurrent();
    if (analysis.error) {
      showStatus(analysis.error, 'error');
      return;
    }
    const { records, ambiguous } = analysis.result;
    if (!records.length) {
      showStatus('لا توجد عمليات مصروف مؤكدة للتنزيل. راجع المعاينة والاختيارات.', 'error');
      return;
    }

    const exportData = [['المبلغ', 'الفئة', 'التاريخ', 'الملاحظات']];
    records.forEach(record => exportData.push([record.amount, record.category || 'غير مصنف', record.date, record.description]));
    const worksheet = XLSX.utils.aoa_to_sheet(exportData);
    worksheet['!cols'] = [{ wch: 15 }, { wch: 18 }, { wch: 18 }, { wch: 45 }];
    const output = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(output, worksheet, 'المصاريف');
    XLSX.writeFile(output, 'مصاريف_مستوردة.xlsx');

    let message = `تم تجهيز ${records.length} عملية مصروف وتنزيل الملف بنجاح.`;
    if (ambiguous) message += ` تنبيه: استُبعد ${ambiguous} صفًا لأن نوعه لم يوضح إن كان مدينًا أم دائنًا.`;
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
