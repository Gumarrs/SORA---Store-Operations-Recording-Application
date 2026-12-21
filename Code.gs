/**
 * JUS ANTARA - COST CONTROL SYSTEM (STORE MODE) v2.0
 * Deploy as: Web app -> Execute as: User accessing the web app
 */

const ROOT_FOLDER_ID = '1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB';
const CACHE_TTL = 1800; // 30 menit untuk master item & struktur folder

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
  try { return Session.getActiveUser().getEmail() || ''; } catch (e) { return ''; }
}

function normalizeText_(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseMonthFolder_(folderName) {
  const raw = String(folderName || '').trim();
  const norm = normalizeText_(raw);
  for (const m of MONTH_ALIASES) {
    for (const k of m.keys) {
      if (new RegExp('\\b' + k + '\\b', 'i').test(norm) || norm.includes(k)) {
        return { num: m.num, label: m.name, rawName: raw };
      }
    }
  }
  const numMatch = raw.match(/^\s*(\d{1,2})\b/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 12) return { num: n, label: MONTH_ALIASES[n - 1].name, rawName: raw };
  }
  return { num: 99, label: raw, rawName: raw };
}

function extractStoreName_(fileName) {
  let clean = String(fileName || '').trim();
  clean = clean.replace(/^\d+\s*[.\-_]\s*/i, '');
  clean = clean.replace(/data\s+anas?lysis/i, '');
  clean = clean.replace(/\b20\d{2}\b/g, '');
  const monthWords = MONTH_ALIASES.reduce((acc, m) => acc.concat(m.keys), []);
  clean = clean.replace(new RegExp('\\b(' + monthWords.join('|') + ')\\b', 'gi'), '');
  clean = clean.replace(/^[\s\-_–—]+|[\s\-_–—]+$/g, '').replace(/\s*[\-_–—]+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || String(fileName || '').trim();
}

function isDataAnalysisFile_(name) {
  const norm = normalizeText_(name);
  return norm.includes('data analysis') || norm.includes('data anaslysis') || norm.includes('analysis');
}

function getYears() {
  const cache = CacheService.getUserCache();
  const cached = cache.get('ja_years');
  if (cached) return JSON.parse(cached);

  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const folders = root.getFolders();
  const years = [];
  while (folders.hasNext()) {
    const f = folders.next();
    years.push({ id: f.getId(), name: f.getName() });
  }
  years.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
  const res = { email: getCurrentUserEmail(), years };
  try { cache.put('ja_years', JSON.stringify(res), 600); } catch (e) {}
  return res;
}

function getMonths(yearFolderId) {
  const cache = CacheService.getUserCache();
  const key = 'ja_months_' + yearFolderId;
  const cached = cache.get(key);
  if (cached) return JSON.parse(cached);

  const yf = DriveApp.getFolderById(yearFolderId);
  const folders = yf.getFolders();
  const months = [];
  while (folders.hasNext()) {
    const f = folders.next();
    const parsed = parseMonthFolder_(f.getName());
    months.push({ id: f.getId(), name: f.getName(), label: parsed.label, num: parsed.num });
  }
  months.sort((a, b) => a.num - b.num || a.name.localeCompare(b.name));
  try { cache.put(key, JSON.stringify(months), 600); } catch (e) {}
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
    let canEdit = false;
    try {
      const access = file.getAccess(email || Session.getEffectiveUser());
      canEdit = (access === DriveApp.Permission.EDIT || access === DriveApp.Permission.OWNER);
    } catch (e) { canEdit = false; }
    if (canEdit) {
      stores.push({ id: file.getId(), fileName: fName, storeName: extractStoreName_(fName) });
    }
  }
  stores.sort((a, b) => a.storeName.localeCompare(b.storeName));
  return { email: getCurrentUserEmail(), stores };
}

/* ===========================
 * HELPERS & MASTER ITEM CACHE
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
  const n = parseFloat(String(val).replace(/,/g, '').trim());
  return isNaN(n) ? '' : n;
}

/**
 * Mengambil Master Item & UOM secara dinamis dari sheet Daily - SO & Kitchen Supplies - SO
 * (Plus item unik yang sudah pernah muncul di In, TITO / Waste bila ada perbedaan label)
 */
function getMasterItems(fileId, forceRefresh) {
  const cache = CacheService.getUserCache();
  const key = 'ja_master_' + fileId;
  if (!forceRefresh) {
    const cached = cache.get(key);
    if (cached) return JSON.parse(cached);
  }

  const ss = openStoreSS_(fileId);
  const map = new Map();
  function addItem_(name, uom, source) {
    const n = String(name || '').trim();
    const u = String(uom || '').trim();
    if (!n || n.toUpperCase() === 'ITEM' || n.toUpperCase() === 'SKU') return;
    if (!map.has(n.toLowerCase())) {
      map.set(n.toLowerCase(), { name: n, uom: u || 'Pcs', source });
    }
  }

  // Dari Daily - SO
  const dSh = findSheetByNames_(ss, ['Daily - SO', 'Daily SO']);
  if (dSh && dSh.getLastRow() >= 4) {
    const vals = dSh.getRange(4, 2, dSh.getLastRow() - 3, 5).getValues();
    vals.forEach(r => {
      const sku = String(r[0] || '').trim();
      const item = String(r[1] || '').trim();
      const uomU = String(r[3] || '').trim();
      const uomP = String(r[4] || '').trim();
      if (!sku || sku.toUpperCase() === 'SKU' || !item) return;
      if (uomU && uomU !== '-') {
        addItem_(item + ' (Utuh)', uomU, 'Daily SO');
        addItem_(item, uomU, 'Daily SO');
      }
      if (uomP && uomP !== '-') {
        addItem_(item + ' (Potong)', uomP, 'Daily SO');
      }
    });
  }

  // Dari Kitchen Supplies - SO
  const kSh = findSheetByNames_(ss, ['Kitchen Supplies - SO', 'Kitchen SO']);
  if (kSh && kSh.getLastRow() >= 5) {
    const vals = kSh.getRange(5, 1, kSh.getLastRow() - 4, 3).getValues();
    vals.forEach(r => {
      const sku = String(r[0] || '').trim();
      const item = String(r[1] || '').trim();
      const uom = String(r[2] || '').trim();
      if (!sku || sku.toUpperCase() === 'SKU' || !item) return;
      addItem_(item, uom, 'Kitchen SO');
    });
  }

  // Tambah item historis dari In, TITO & Waste - Management agar item non-SO tetap ada di dropdown
  ['In, TITO', 'Waste - Management'].forEach(sname => {
    const sh = findSheetByNames_(ss, [sname]);
    if (!sh || sh.getLastRow() < 2) return;
    const itemCol = sname.includes('Waste') ? 3 : 4;
    const uomCol = sname.includes('Waste') ? 4 : 5;
    const vals = sh.getRange(2, itemCol, sh.getLastRow() - 1, 2).getValues();
    vals.forEach(r => addItem_(r[0], r[1], sname));
  });

  const list = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  try { cache.put(key, JSON.stringify(list), CACHE_TTL); } catch (e) {}
  return list;
}

/* ===========================
 * DASHBOARD SUMMARY
 * =========================== */

function getDashboardSummary(fileId, day) {
  const ss = openStoreSS_(fileId);
  const d = parseInt(day, 10) || 1;

  let dailyFilled = 0, dailyTotal = 0, dailyNotes = 0;
  const dailySh = findSheetByNames_(ss, ['Daily - SO', 'Daily SO']);
  if (dailySh && dailySh.getLastRow() >= 4) {
    const colUtuh = 11 + (d - 1) * 3;
    const lastRow = dailySh.getLastRow();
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

  let kitFilled = 0, kitTotal = 0, kitNotes = 0;
  const kitSh = findSheetByNames_(ss, ['Kitchen Supplies - SO', 'Kitchen SO']);
  if (kitSh && kitSh.getLastRow() >= 5) {
    const colEnd = 8 + (d - 1) * 3;
    const lastRow = kitSh.getLastRow();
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

  function countLog_(candidates, indCol) {
    const sh = findSheetByNames_(ss, candidates);
    if (!sh || sh.getLastRow() < 2) return { count: 0, alerts: 0, totalAll: 0 };
    const lastRow = sh.getLastRow();
    const data = sh.getRange(2, 1, lastRow - 1, 8).getValues();
    const notes = sh.getRange(2, 1, lastRow - 1, 8).getNotes();
    let count = 0, alerts = 0, totalAll = 0;
    for (let i = 0; i < data.length; i++) {
      if (data[i][0] === '' && data[i][2] === '' && data[i][3] === '') continue;
      totalAll++;
      if (parseInt(data[i][0], 10) !== d) continue;
      count++;
      const ind = String(data[i][indCol] || '').toUpperCase().trim();
      const hasNote = notes[i].some(n => String(n || '').trim() !== '');
      if (hasNote || (ind && ind !== 'CLEAR')) alerts++;
    }
    return { count, alerts, totalAll };
  }

  const tito = countLog_(['In, TITO', 'In TITO'], 7);
  const proses = countLog_(['Process - Management', 'Process Management'], 7);
  const waste = countLog_(['Waste - Management', 'Waste Management'], 6);

  return {
    day: d,
    daily: { filled: dailyFilled, total: dailyTotal, alerts: dailyNotes },
    kitchen: { filled: kitFilled, total: kitTotal, alerts: kitNotes },
    tito, proses, waste,
    totalAlerts: dailyNotes + kitNotes + tito.alerts + proses.alerts + waste.alerts
  };
}

/* ===========================
 * DAILY SO (ALL DATES MATRIX)
 * =========================== */

function getDailySOMatrix(fileId) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Daily - SO', 'Daily SO']);
  if (!sh) throw new Error('Sheet "Daily - SO" tidak ditemukan.');
  const lastRow = sh.getLastRow();
  const lastCol = Math.min(sh.getLastColumn(), 11 + 31 * 3);
  if (lastRow < 4) return { days: [], categories: [], items: [] };

  const allVals = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const allNotes = sh.getRange(1, 1, lastRow, lastCol).getNotes();
  const allBgs = sh.getRange(1, 12, lastRow, 1).getBackgrounds();

  // Deteksi tanggal yang tersedia di baris 1 (mulai kolom K = index 10)
  const days = [];
  for (let d = 1; d <= 31; d++) {
    const cIdx = 10 + (d - 1) * 3;
    if (cIdx + 1 >= lastCol) break;
    days.push({ day: d, colIdx: cIdx });
  }

  const items = [];
  const catSet = new Set();
  let currentCategory = 'BUAH FRESH';

  for (let r = 2; r < lastRow; r++) {
    const sku = String(allVals[r][1] || '').trim();
    const name = String(allVals[r][2] || '').trim();
    const uomU = String(allVals[r][4] || '').trim();
    const uomP = String(allVals[r][5] || '').trim();

    if (sku.toUpperCase() === 'SKU' && name) {
      currentCategory = name.toUpperCase();
      continue;
    }
    if (!sku || !name) continue;
    catSet.add(currentCategory);

    const bgPotongSample = String(allBgs[r][0] || '').toLowerCase();
    const isPotongDisabled = (uomP === '-' || uomP === '' || ['#980000', '#7f0000', '#800000', '#660000', '#a61c00', '#cc0000'].includes(bgPotongSample));

    const dayValues = {};
    days.forEach(dObj => {
      const ci = dObj.colIdx;
      const nU = String(allNotes[r][ci] || '').trim();
      const nP = String(allNotes[r][ci + 1] || '').trim();
      dayValues[dObj.day] = {
        u: allVals[r][ci] === '' ? '' : allVals[r][ci],
        p: isPotongDisabled ? '' : (allVals[r][ci + 1] === '' ? '' : allVals[r][ci + 1]),
        note: [nU ? 'Utuh: ' + nU : '', nP ? 'Potong: ' + nP : ''].filter(Boolean).join('\n')
      };
    });

    items.push({
      row: r + 1, sku, name, category: currentCategory,
      uomUtuh: uomU, uomPotong: isPotongDisabled ? '-' : uomP,
      awalUtuh: allVals[r][7] === '' ? 0 : allVals[r][7],
      awalPotong: allVals[r][8] === '' ? 0 : allVals[r][8],
      potongDisabled: isPotongDisabled,
      days: dayValues
    });
  }

  return { days: days.map(d => d.day), categories: Array.from(catSet), items };
}

function saveDailySOCell(fileId, row, day, type, val) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Daily - SO', 'Daily SO']);
  const col = 11 + (parseInt(day, 10) - 1) * 3 + (type === 'p' ? 1 : 0);
  const v = cleanNum_(val);
  sh.getRange(parseInt(row, 10), col).setValue(v === '' ? '' : v);
  return { ok: true };
}

/* ===========================
 * KITCHEN SO (ALL DATES MATRIX)
 * =========================== */

function getKitchenSOMatrix(fileId) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Kitchen Supplies - SO', 'Kitchen SO']);
  if (!sh) throw new Error('Sheet "Kitchen Supplies - SO" tidak ditemukan.');
  const lastRow = sh.getLastRow();
  const lastCol = Math.min(sh.getLastColumn(), 8 + 31 * 3);
  if (lastRow < 5) return { days: [], items: [] };

  const allVals = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const allNotes = sh.getRange(1, 1, lastRow, lastCol).getNotes();

  const days = [];
  for (let d = 1; d <= 31; d++) {
    const cIdx = 7 + (d - 1) * 3; // H = index 7
    if (cIdx >= lastCol) break;
    days.push({ day: d, colIdx: cIdx });
  }

  const items = [];
  for (let r = 4; r < lastRow; r++) {
    const sku = String(allVals[r][0] || '').trim();
    const name = String(allVals[r][1] || '').trim();
    if (!sku || !name) continue;

    const dayValues = {};
    days.forEach(dObj => {
      const ci = dObj.colIdx;
      dayValues[dObj.day] = {
        val: allVals[r][ci] === '' ? '' : allVals[r][ci],
        note: [allNotes[r][ci], allNotes[r][ci + 1]].filter(Boolean).join('\n')
      };
    });

    items.push({
      row: r + 1, sku, name,
      uom: String(allVals[r][2] || '').trim(),
      begStock: allVals[r][4] === '' ? 0 : allVals[r][4],
      totalIn: allVals[r][5] === '' ? 0 : allVals[r][5],
      days: dayValues
    });
  }

  return { days: days.map(d => d.day), items };
}

function saveKitchenSOCell(fileId, row, day, val) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Kitchen Supplies - SO', 'Kitchen SO']);
  const col = 8 + (parseInt(day, 10) - 1) * 3;
  if (!/ENDING/i.test(sh.getRange(2, col).getDisplayValue())) throw new Error('Batal: kolom tujuan bukan Ending Stock.');
  const v = cleanNum_(val);
  sh.getRange(parseInt(row, 10), col).setValue(v === '' ? '' : v);
  return { ok: true };
}

/* ===========================
 * LOG SHEETS: ALL DATES + CRUD
 * =========================== */

function getAllLogRows_(fileId, candidates, colCount, indicatorIdx) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, candidates);
  if (!sh) throw new Error('Sheet ' + candidates[0] + ' tidak ditemukan.');
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];

  const vals = sh.getRange(2, 1, lastRow - 1, colCount).getValues();
  const notes = sh.getRange(2, 1, lastRow - 1, colCount).getNotes();

  const result = [];
  for (let i = 0; i < vals.length; i++) {
    const r = vals[i];
    if (r[0] === '' && r[2] === '' && r[3] === '') continue; // skip baris pemisah kosong
    const rowNotes = notes[i].map(n => String(n || '').trim()).filter(Boolean).join(' | ');
    result.push({
      row: i + 2,
      values: r,
      indicator: String(r[indicatorIdx] || '').trim(),
      note: rowNotes
    });
  }
  // Urutkan terbaru di atas berdasarkan tanggal & nomor baris
  result.sort((a, b) => (parseInt(b.values[0], 10) || 0) - (parseInt(a.values[0], 10) || 0) || b.row - a.row);
  return result;
}

function getInTitoAll(fileId) {
  return getAllLogRows_(fileId, ['In, TITO', 'In TITO'], 8, 7).map(r => ({
    row: r.row, date: r.values[0], kategori: r.values[1], store: r.values[2],
    item: r.values[3], uom: r.values[4], qty: r.values[5], link: r.values[6],
    indicator: r.indicator, note: r.note
  }));
}

function saveInTitoBatch(fileId, payload) {
  // payload: { row (optional edit), date, kategori, store, link, items: [{item, uom, qty}] }
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['In, TITO', 'In TITO']);
  if (!payload.items || !payload.items.length) throw new Error('Minimal 1 item harus diisi.');

  if (payload.row) {
    const it = payload.items[0];
    sh.getRange(parseInt(payload.row, 10), 1, 1, 7).setValues([[
      payload.date, payload.kategori, payload.store, it.item, it.uom, cleanNum_(it.qty), payload.link || ''
    ]]);
  } else {
    const rows = payload.items.map(it => [
      payload.date, payload.kategori, payload.store, it.item, it.uom, cleanNum_(it.qty), payload.link || ''
    ]);
    const startRow = sh.getLastRow() + 1;
    sh.getRange(startRow, 1, rows.length, 7).setValues(rows);
  }
  return { ok: true };
}

function getProsesAll(fileId) {
  return getAllLogRows_(fileId, ['Process - Management', 'Process Management'], 8, 7).map(r => ({
    row: r.row, date: r.values[0], kategori: r.values[1], item: r.values[2],
    uom: r.values[3], processQty: r.values[4], uomHasil: r.values[5],
    hasilQty: r.values[6], indicator: r.indicator, note: r.note
  }));
}

function saveProses(fileId, payload) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Process - Management', 'Process Management']);
  const vals = [[
    payload.date, payload.kategori, payload.item, payload.uom,
    cleanNum_(payload.processQty), payload.uomHasil, cleanNum_(payload.hasilQty)
  ]];
  if (payload.row) sh.getRange(parseInt(payload.row, 10), 1, 1, 7).setValues(vals);
  else sh.getRange(sh.getLastRow() + 1, 1, 1, 7).setValues(vals);
  return { ok: true };
}

function getWasteAll(fileId) {
  return getAllLogRows_(fileId, ['Waste - Management', 'Waste Management'], 9, 6).map(r => ({
    row: r.row, date: r.values[0], kategori: r.values[1], item: r.values[2],
    uom: r.values[3], qty: r.values[4], evidence: r.values[5], info: r.values[8],
    indicator: r.indicator, remark: r.values[7], note: r.note
  }));
}

function saveWaste(fileId, payload) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Waste - Management', 'Waste Management']);
  const r = payload.row ? parseInt(payload.row, 10) : sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, 6).setValues([[
    payload.date, payload.kategori, payload.item, payload.uom, cleanNum_(payload.qty), payload.evidence || ''
  ]]);
  sh.getRange(r, 8, 1, 2).setValues([[payload.remark || '', payload.info || '']]);
  return { ok: true };
}

function deleteLogRow(fileId, sheetType, rowNum) {
  const ss = openStoreSS_(fileId);
  const map = {
    tito: ['In, TITO', 'In TITO'],
    proses: ['Process - Management', 'Process Management'],
    waste: ['Waste - Management', 'Waste Management']
  };
  const sh = findSheetByNames_(ss, map[sheetType] || []);
  if (sh && parseInt(rowNum, 10) >= 2) sh.deleteRow(parseInt(rowNum, 10));
  return { ok: true };
}

/* Isi dropdown asli dari sheet + contoh waste (kolom K) */
function getOptions(fileId) {
  const ss = openStoreSS_(fileId);
  function dv(name, col) {
    const sh = findSheetByNames_(ss, [name]);
    if (!sh) return [];
    const out = new Set();
    sh.getRange(2, col, Math.min(60, sh.getMaxRows() - 1), 1).getDataValidations().forEach(r => {
      if (!r[0] || out.size) return;
      const t = r[0].getCriteriaType(), v = r[0].getCriteriaValues();
      const list = t == SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE ? v[0].getValues().flat()
        : t == SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST ? v[0] : [];
      list.forEach(x => x !== '' && out.add(String(x)));
    });
    return [...out];
  }
  const w = findSheetByNames_(ss, ['Waste - Management']);
  return {
    store: dv('In, TITO', 3), remark: dv('Waste - Management', 8), prosKat: dv('Process - Management', 2),
    contoh: w ? w.getRange(1, 11, w.getLastRow(), 1).getDisplayValues().flat().filter(String) : []
  };
}

/* Gambar diambil server, jadi tidak tergantung jaringan HP/PC */
function getImageData(url) {
  if (!/^https:\/\/(i\.)?imgur\.com\//i.test(url)) return '';
  if (!/\.(jpe?g|png|webp|gif)$/i.test(url)) {
    const m = UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText().match(/og:image"[^>]*content="([^"?]+)/);
    if (!m) return '';
    url = m[1];
  }
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return '';
  const b = res.getBlob();
  return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
}