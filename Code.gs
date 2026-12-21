/**
 * JUS ANTARA - STORE MODE (Dynamic Multi-Store Portal)
 * Deploy as: Web app -> Execute as: User accessing the web app
 */

const ROOT_FOLDER_ID = '1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB';

const MONTH_ALIASES = [
  { num: 1,  name: 'Januari',   keys: ['januari', 'january', 'jan'] },
  { num: 2,  name: 'Februari',  keys: ['februari', 'february', 'feb', 'pebruari'] },
  { num: 3,  name: 'Maret',     keys: ['maret', 'march', 'mar'] },
  { num: 4,  name: 'April',     keys: ['april', 'apr'] },
  { num: 5,  name: 'Mei',       keys: ['mei', 'may'] },
  { num: 6,  name: 'Juni',      keys: ['juni', 'june', 'jun'] },
  { num: 7,  name: 'Juli',      keys: ['juli', 'july', 'jul'] },
  { num: 8,  name: 'Agustus',   keys: ['agustus', 'august', 'aug', 'ags', 'agst'] },
  { num: 9,  name: 'September', keys: ['september', 'sept', 'sep'] },
  { num: 10, name: 'Oktober',   keys: ['oktober', 'october', 'okt', 'oct'] },
  { num: 11, name: 'November',  keys: ['november', 'nov', 'nopember'] },
  { num: 12, name: 'Desember',  keys: ['desember', 'december', 'des', 'dec'] }
];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Jus Antara - Store Mode')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* ===========================
 * AUTH & DYNAMIC DRIVE PICKER
 * =========================== */

function getCurrentUserEmail() {
  try {
    return Session.getActiveUser().getEmail() || '';
  } catch (e) {
    return '';
  }
}

function normalizeText_(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseMonthFolder_(folderName) {
  const raw = String(folderName || '').trim();
  const norm = normalizeText_(raw);
  // Cek berdasarkan nama / alias / typo
  for (const m of MONTH_ALIASES) {
    for (const k of m.keys) {
      if (new RegExp('\\b' + k + '\\b', 'i').test(norm) || norm.includes(k)) {
        return { num: m.num, label: m.name, rawName: raw };
      }
    }
  }
  // Cek berdasarkan awalan angka (mis. "1. ", "01 ", "12-")
  const numMatch = raw.match(/^\s*(\d{1,2})\b/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 12) {
      const m = MONTH_ALIASES[n - 1];
      return { num: m.num, label: m.name, rawName: raw };
    }
  }
  return { num: 99, label: raw, rawName: raw };
}

function extractStoreName_(fileName) {
  let clean = String(fileName || '').trim();
  // Hapus prefix angka seperti "1. ", "02 - "
  clean = clean.replace(/^\d+\s*[.\-_]\s*/i, '');
  // Hapus kata "data analysis" (termasuk variasi typo "anaslysis")
  clean = clean.replace(/data\s+anas?lysis/i, '');
  // Hapus tahun 4 digit (2024-2035)
  clean = clean.replace(/\b20\d{2}\b/g, '');
  // Hapus nama bulan (ID/EN/singkatan)
  const monthWords = MONTH_ALIASES.reduce((acc, m) => acc.concat(m.keys), []);
  const monthRegex = new RegExp('\\b(' + monthWords.join('|') + ')\\b', 'gi');
  clean = clean.replace(monthRegex, '');
  // Rapikan separator "-" atau "_" berlebih
  clean = clean.replace(/^[\s\-_–—]+|[\s\-_–—]+$/g, '').replace(/\s*[\-_–—]+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || String(fileName || '').trim();
}

function isDataAnalysisFile_(name) {
  const norm = normalizeText_(name);
  return norm.includes('data analysis') || norm.includes('data anaslysis') || norm.includes('analysis');
}

function getYears() {
  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const folders = root.getFolders();
  const years = [];
  while (folders.hasNext()) {
    const f = folders.next();
    years.push({ id: f.getId(), name: f.getName() });
  }
  years.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
  return { email: getCurrentUserEmail(), years: years };
}

function getMonths(yearFolderId) {
  const yf = DriveApp.getFolderById(yearFolderId);
  const folders = yf.getFolders();
  const months = [];
  while (folders.hasNext()) {
    const f = folders.next();
    const parsed = parseMonthFolder_(f.getName());
    months.push({ id: f.getId(), name: f.getName(), label: parsed.label, num: parsed.num });
  }
  months.sort((a, b) => a.num - b.num || a.name.localeCompare(b.name));
  return months;
}

function getStores(monthFolderId) {
  const mf = DriveApp.getFolderById(monthFolderId);
  const files = mf.getFilesByType(MimeType.GOOGLE_SHEETS);
  const email = getCurrentUserEmail().toLowerCase();
  const stores = [];

  while (files.hasNext()) {
    const file = files.next();
    const fName = file.getName();
    if (!isDataAnalysisFile_(fName)) continue;

    // Pastikan user yang login memang punya hak EDIT di file ini
    let canEdit = false;
    try {
      const access = file.getAccess(email || Session.getEffectiveUser());
      canEdit = (access === DriveApp.Permission.EDIT || access === DriveApp.Permission.OWNER);
    } catch (e) {
      canEdit = false;
    }

    if (canEdit) {
      stores.push({
        id: file.getId(),
        fileName: fName,
        storeName: extractStoreName_(fName)
      });
    }
  }

  stores.sort((a, b) => a.storeName.localeCompare(b.storeName));
  return { email: getCurrentUserEmail(), stores: stores };
}

/* ===========================
 * HELPER SPREADSHEET
 * =========================== */

function openStoreSS_(fileId) {
  return SpreadsheetApp.openById(fileId);
}

function findSheetByNames_(ss, candidates) {
  for (const name of candidates) {
    const sh = ss.getSheetByName(name);
    if (sh) return sh;
  }
  const all = ss.getSheets();
  for (const sh of all) {
    const n = normalizeText_(sh.getName());
    for (const c of candidates) {
      if (n.includes(normalizeText_(c))) return sh;
    }
  }
  return null;
}

function cleanNum_(val) {
  if (val === '' || val === null || val === undefined) return '';
  if (typeof val === 'number') return val;
  const s = String(val).replace(/,/g, '').trim();
  const n = parseFloat(s);
  return isNaN(n) ? '' : n;
}

/* ===========================
 * DASHBOARD SUMMARY
 * =========================== */

function getDashboardSummary(fileId, day) {
  const ss = openStoreSS_(fileId);
  const d = parseInt(day, 10) || 1;

  // Daily SO
  let dailyFilled = 0, dailyTotal = 0, dailyNotes = 0;
  const dailySh = findSheetByNames_(ss, ['Daily - SO', 'Daily SO']);
  if (dailySh) {
    const colUtuh = 11 + (d - 1) * 3; // K = 11
    const lastRow = dailySh.getLastRow();
    if (lastRow >= 4) {
      const skus = dailySh.getRange(4, 2, lastRow - 3, 1).getValues();
      const vals = dailySh.getRange(4, colUtuh, lastRow - 3, 2).getValues();
      const notes = dailySh.getRange(4, colUtuh, lastRow - 3, 2).getNotes();
      for (let i = 0; i < skus.length; i++) {
        const sku = String(skus[i][0] || '').trim();
        if (!sku || sku.toUpperCase() === 'SKU') continue;
        dailyTotal++;
        if (vals[i][0] !== '' || vals[i][1] !== '') dailyFilled++;
        if (String(notes[i][0] || '').trim() || String(notes[i][1] || '').trim()) dailyNotes++;
      }
    }
  }

  // Kitchen SO
  let kitFilled = 0, kitTotal = 0, kitNotes = 0;
  const kitSh = findSheetByNames_(ss, ['Kitchen Supplies - SO', 'Kitchen SO']);
  if (kitSh) {
    const colEnd = 8 + (d - 1) * 3; // H = 8
    const lastRow = kitSh.getLastRow();
    if (lastRow >= 5) {
      const skus = kitSh.getRange(5, 1, lastRow - 4, 1).getValues();
      const vals = kitSh.getRange(5, colEnd, lastRow - 4, 1).getValues();
      const notes = kitSh.getRange(5, colEnd, lastRow - 4, 1).getNotes();
      for (let i = 0; i < skus.length; i++) {
        const sku = String(skus[i][0] || '').trim();
        if (!sku || sku.toUpperCase() === 'SKU') continue;
        kitTotal++;
        if (vals[i][0] !== '') kitFilled++;
        if (String(notes[i][0] || '').trim()) kitNotes++;
      }
    }
  }

  // Log Sheets helper
  function countLog_(candidates, indCol) {
    const sh = findSheetByNames_(ss, candidates);
    if (!sh || sh.getLastRow() < 2) return { count: 0, alerts: 0 };
    const lastRow = sh.getLastRow();
    const data = sh.getRange(2, 1, lastRow - 1, 8).getValues();
    const notes = sh.getRange(2, 1, lastRow - 1, 8).getNotes();
    let count = 0, alerts = 0;
    for (let i = 0; i < data.length; i++) {
      const rowDate = parseInt(data[i][0], 10);
      if (rowDate !== d) continue;
      count++;
      const ind = String(data[i][indCol] || '').toUpperCase().trim();
      const hasNote = notes[i].some(n => String(n || '').trim() !== '');
      if (hasNote || (ind && ind !== 'CLEAR')) alerts++;
    }
    return { count, alerts };
  }

  const tito = countLog_(['In, TITO', 'In TITO'], 7);
  const proc = countLog_(['Process - Management', 'Process Management'], 7);
  const waste = countLog_(['Waste - Management', 'Waste Management'], 6);

  return {
    day: d,
    daily: { filled: dailyFilled, total: dailyTotal, alerts: dailyNotes },
    kitchen: { filled: kitFilled, total: kitTotal, alerts: kitNotes },
    tito: tito,
    proses: proc,
    waste: waste,
    totalAlerts: dailyNotes + kitNotes + tito.alerts + proc.alerts + waste.alerts
  };
}

/* ===========================
 * 1. DAILY SO
 * =========================== */

function getDailySO(fileId, day) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Daily - SO', 'Daily SO']);
  if (!sh) throw new Error('Sheet "Daily - SO" tidak ditemukan.');
  const d = parseInt(day, 10) || 1;
  const colUtuh = 11 + (d - 1) * 3; // K=11 (Tgl 1), N=14 (Tgl 2), Q=17 (Tgl 3)
  const lastRow = sh.getLastRow();
  if (lastRow < 4) return { items: [], categories: [] };

  const meta = sh.getRange(1, 1, lastRow, 9).getValues();
  const curVals = sh.getRange(1, colUtuh, lastRow, 2).getValues();
  const curNotes = sh.getRange(1, colUtuh, lastRow, 2).getNotes();
  const curBgs = sh.getRange(1, colUtuh, lastRow, 2).getBackgrounds();

  const items = [];
  const catSet = new Set();
  let currentCategory = 'LAINNYA';

  for (let r = 2; r < lastRow; r++) {
    const sku = String(meta[r][1] || '').trim();   // Col B
    const name = String(meta[r][2] || '').trim();  // Col C
    const uomU = String(meta[r][4] || '').trim();  // Col E
    const uomP = String(meta[r][5] || '').trim();  // Col F

    if (sku.toUpperCase() === 'SKU' && name) {
      currentCategory = name.toUpperCase();
      continue;
    }
    if (!sku || !name) continue;

    catSet.add(currentCategory);
    const bgPotong = String(curBgs[r][1] || '').toLowerCase();
    const isPotongDisabled = (uomP === '-' || uomP === '' || ['#980000', '#7f0000', '#800000', '#660000', '#a61c00', '#cc0000'].includes(bgPotong));

    const noteU = String(curNotes[r][0] || '').trim();
    const noteP = String(curNotes[r][1] || '').trim();
    const combinedNote = [noteU ? 'Utuh: ' + noteU : '', noteP ? 'Potong: ' + noteP : ''].filter(Boolean).join('\n');

    items.push({
      row: r + 1,
      sku: sku,
      name: name,
      category: currentCategory,
      uomUtuh: uomU,
      uomPotong: isPotongDisabled ? '-' : uomP,
      awalUtuh: meta[r][7] !== '' ? meta[r][7] : 0,    // Col H
      awalPotong: meta[r][8] !== '' ? meta[r][8] : 0,  // Col I
      akhirUtuh: curVals[r][0],
      akhirPotong: isPotongDisabled ? '' : curVals[r][1],
      potongDisabled: isPotongDisabled,
      note: combinedNote
    });
  }

  return { day: d, colUtuh: colUtuh, categories: Array.from(catSet), items: items };
}

function saveDailySO(fileId, day, rows) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Daily - SO', 'Daily SO']);
  if (!sh) throw new Error('Sheet "Daily - SO" tidak ditemukan.');
  const d = parseInt(day, 10) || 1;
  const colUtuh = 11 + (d - 1) * 3;

  rows.forEach(item => {
    const r = parseInt(item.row, 10);
    if (!r) return;
    const vU = cleanNum_(item.akhirUtuh);
    sh.getRange(r, colUtuh).setValue(vU === '' ? '' : vU);
    if (!item.potongDisabled) {
      const vP = cleanNum_(item.akhirPotong);
      sh.getRange(r, colUtuh + 1).setValue(vP === '' ? '' : vP);
    }
  });
  return { ok: true, count: rows.length };
}

/* ===========================
 * 2. KITCHEN SUPPLIES - SO
 * =========================== */

function getKitchenSO(fileId, day) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Kitchen Supplies - SO', 'Kitchen SO']);
  if (!sh) throw new Error('Sheet "Kitchen Supplies - SO" tidak ditemukan.');
  const d = parseInt(day, 10) || 1;
  const colEnd = 8 + (d - 1) * 3; // H=8 (Tgl 1)
  const lastRow = sh.getLastRow();
  if (lastRow < 5) return { items: [] };

  const meta = sh.getRange(5, 1, lastRow - 4, 6).getValues();
  const vals = sh.getRange(5, colEnd, lastRow - 4, 1).getValues();
  const notes = sh.getRange(5, colEnd, lastRow - 4, 1).getNotes();

  const items = [];
  for (let i = 0; i < meta.length; i++) {
    const sku = String(meta[i][0] || '').trim();
    const name = String(meta[i][1] || '').trim();
    if (!sku || !name) continue;
    items.push({
      row: i + 5,
      sku: sku,
      name: name,
      uom: String(meta[i][2] || '').trim(),
      begStock: meta[i][4] !== '' ? meta[i][4] : 0, // Col E
      totalIn: meta[i][5] !== '' ? meta[i][5] : 0,  // Col F
      endingStock: vals[i][0],
      note: String(notes[i][0] || '').trim()
    });
  }
  return { day: d, items: items };
}

function saveKitchenSO(fileId, day, rows) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Kitchen Supplies - SO', 'Kitchen SO']);
  if (!sh) throw new Error('Sheet "Kitchen Supplies - SO" tidak ditemukan.');
  const d = parseInt(day, 10) || 1;
  const colEnd = 8 + (d - 1) * 3;

  rows.forEach(item => {
    const r = parseInt(item.row, 10);
    if (!r) return;
    const v = cleanNum_(item.endingStock);
    sh.getRange(r, colEnd).setValue(v === '' ? '' : v);
  });
  return { ok: true, count: rows.length };
}

/* ===========================
 * 3. IN, TITO / PROSES / WASTE
 * =========================== */

function getLogRows_(fileId, candidates, day, colCount, indicatorIdx) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, candidates);
  if (!sh) throw new Error('Sheet ' + candidates[0] + ' tidak ditemukan.');
  const d = parseInt(day, 10) || 1;
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];

  const vals = sh.getRange(2, 1, lastRow - 1, colCount).getValues();
  const notes = sh.getRange(2, 1, lastRow - 1, colCount).getNotes();
  const bgs = sh.getRange(2, indicatorIdx + 1, lastRow - 1, 1).getBackgrounds();

  const result = [];
  for (let i = 0; i < vals.length; i++) {
    if (parseInt(vals[i][0], 10) !== d) continue;
    const rowNotes = notes[i].map(n => String(n || '').trim()).filter(Boolean).join(' | ');
    result.push({
      row: i + 2,
      values: vals[i],
      indicator: String(vals[i][indicatorIdx] || '').trim(),
      indicatorBg: bgs[i][0],
      note: rowNotes
    });
  }
  return result;
}

function getInTito(fileId, day) {
  return getLogRows_(fileId, ['In, TITO', 'In TITO'], day, 8, 7).map(r => ({
    row: r.row, date: r.values[0], kategori: r.values[1], store: r.values[2],
    item: r.values[3], uom: r.values[4], qty: r.values[5], link: r.values[6],
    indicator: r.indicator, note: r.note
  }));
}

function saveInTito(fileId, payload) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['In, TITO', 'In TITO']);
  const vals = [payload.date, payload.kategori, payload.store, payload.item, payload.uom, cleanNum_(payload.qty), payload.link || ''];
  if (payload.row) {
    sh.getRange(parseInt(payload.row, 10), 1, 1, 7).setValues([vals]);
  } else {
    const targetRow = sh.getLastRow() + 1;
    sh.getRange(targetRow, 1, 1, 7).setValues([vals]);
  }
  return { ok: true };
}

function getProses(fileId, day) {
  return getLogRows_(fileId, ['Process - Management', 'Process Management'], day, 8, 7).map(r => ({
    row: r.row, date: r.values[0], kategori: r.values[1], item: r.values[2],
    uom: r.values[3], processQty: r.values[4], uomHasil: r.values[5],
    hasilQty: r.values[6], indicator: r.indicator, note: r.note
  }));
}

function saveProses(fileId, payload) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Process - Management', 'Process Management']);
  const vals = [payload.date, payload.kategori, payload.item, payload.uom, cleanNum_(payload.processQty), payload.uomHasil, cleanNum_(payload.hasilQty)];
  if (payload.row) {
    sh.getRange(parseInt(payload.row, 10), 1, 1, 7).setValues([vals]);
  } else {
    const targetRow = sh.getLastRow() + 1;
    sh.getRange(targetRow, 1, 1, 7).setValues([vals]);
  }
  return { ok: true };
}

function getWaste(fileId, day) {
  return getLogRows_(fileId, ['Waste - Management', 'Waste Management'], day, 8, 6).map(r => ({
    row: r.row, date: r.values[0], kategori: r.values[1], item: r.values[2],
    uom: r.values[3], qty: r.values[4], evidence: r.values[5],
    indicator: r.indicator, remark: r.values[7], note: r.note
  }));
}

function saveWaste(fileId, payload) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Waste - Management', 'Waste Management']);
  if (payload.row) {
    const r = parseInt(payload.row, 10);
    sh.getRange(r, 1, 1, 6).setValues([[payload.date, payload.kategori, payload.item, payload.uom, cleanNum_(payload.qty), payload.evidence || '']]);
    sh.getRange(r, 8).setValue(payload.remark || '');
  } else {
    const targetRow = sh.getLastRow() + 1;
    sh.getRange(targetRow, 1, 1, 6).setValues([[payload.date, payload.kategori, payload.item, payload.uom, cleanNum_(payload.qty), payload.evidence || '']]);
    sh.getRange(targetRow, 8).setValue(payload.remark || '');
  }
  return { ok: true };
}

function deleteLogRow(fileId, sheetType, rowNum) {
  const ss = openStoreSS_(fileId);
  let candidates = [];
  if (sheetType === 'tito') candidates = ['In, TITO', 'In TITO'];
  else if (sheetType === 'proses') candidates = ['Process - Management', 'Process Management'];
  else if (sheetType === 'waste') candidates = ['Waste - Management', 'Waste Management'];
  const sh = findSheetByNames_(ss, candidates);
  if (sh && rowNum >= 2) sh.deleteRow(parseInt(rowNum, 10));
  return { ok: true };
}