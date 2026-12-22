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
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover')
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

function getSession() {
  try {
    const raw = PropertiesService.getUserProperties().getProperty('ja_session_v1');
    if (!raw) return null;
    const s = JSON.parse(raw);
    return (s && s.id) ? s : null;
  } catch (e) { return null; }
}

function saveSession(session) {
  try {
    if (!session || !session.id) return { ok: false };
    PropertiesService.getUserProperties().setProperty('ja_session_v1', JSON.stringify({
      id: String(session.id),
      store: String(session.store || ''),
      year: String(session.year || ''),
      month: String(session.month || '')
    }));
    return { ok: true };
  } catch (e) { return { ok: false }; }
}

function clearSession() {
  try { PropertiesService.getUserProperties().deleteProperty('ja_session_v1'); } catch (e) {}
  return { ok: true };
}

function getYears(forceRefresh) {
  const cache = CacheService.getUserCache();
  let res = null;
  if (!forceRefresh) {
    const cached = cache.get('ja_years');
    if (cached) {
      try { res = JSON.parse(cached); } catch (e) { res = null; }
    }
  }
  if (!res) {
    const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
    const folders = root.getFolders();
    const years = [];
    while (folders.hasNext()) {
      const f = folders.next();
      years.push({ id: f.getId(), name: f.getName() });
    }
    years.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
    res = { email: getCurrentUserEmail(), years };
    try { cache.put('ja_years', JSON.stringify(res), 600); } catch (e) {}
  }
  res.session = getSession();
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

function getStores(monthFolderId, forceRefresh) {
  const cache = CacheService.getUserCache();
  const key = 'ja_stores_' + monthFolderId;
  if (!forceRefresh) {
    const cached = cache.get(key);
    if (cached) {
      try { return JSON.parse(cached); } catch (e) {}
    }
  }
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
  const out = { email: getCurrentUserEmail(), stores };
  try { cache.put(key, JSON.stringify(out), 600); } catch (e) {}
  return out;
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

function fastCellStr_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? String(+v.toFixed(3)) : '';
  if (v instanceof Date) return '';
  return String(v).trim();
}

function safePlain_(v, tz) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? v : '';
  if (typeof v === 'boolean' || typeof v === 'string') return v;
  if (v instanceof Date) {
    try { return Utilities.formatDate(v, tz || 'Asia/Jakarta', 'yyyy-MM-dd'); } catch (e) { return ''; }
  }
  return String(v);
}

function safeDateVal_(v, tz) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return isFinite(v) ? v : '';
  if (v instanceof Date) {
    try { return parseInt(Utilities.formatDate(v, tz || 'Asia/Jakarta', 'd'), 10) || ''; } catch (e) { return ''; }
  }
  const s = String(v).trim();
  return s;
}

/**
 * Mengambil Master Item & UOM secara dinamis dari sheet Daily - SO & Kitchen Supplies - SO
 * (Plus item unik yang sudah pernah muncul di In, TITO / Waste bila ada perbedaan label)
 */
function buildMasterItemsFromData_(daily, kitchen, tito, waste, fileId, forceRefresh) {
  const cache = CacheService.getUserCache();
  const key = 'ja_master_' + fileId;
  if (!forceRefresh) {
    const cached = cache.get(key);
    if (cached) {
      try { return JSON.parse(cached); } catch (e) {}
    }
  }
  const map = new Map();
  function addItem_(name, uom, source) {
    const n = String(name || '').trim();
    const u = String(uom || '').trim();
    if (!n || n.toUpperCase() === 'ITEM' || n.toUpperCase() === 'SKU') return;
    if (!map.has(n.toLowerCase())) {
      map.set(n.toLowerCase(), { name: n, uom: u || 'Pcs', source });
    }
  }
  (daily && daily.items || []).forEach(it => {
    if (it.uomUtuh && it.uomUtuh !== '-') {
      addItem_(it.name + ' (Utuh)', it.uomUtuh, 'Daily SO');
      addItem_(it.name, it.uomUtuh, 'Daily SO');
    }
    if (it.uomPotong && it.uomPotong !== '-') {
      addItem_(it.name + ' (Potong)', it.uomPotong, 'Daily SO');
    }
  });
  (kitchen && kitchen.items || []).forEach(it => addItem_(it.name, it.uom, 'Kitchen SO'));
  (tito || []).forEach(r => addItem_(r.item, r.uom, 'In, TITO'));
  (waste || []).forEach(r => addItem_(r.item, r.uom, 'Waste - Management'));
  const list = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  try { cache.put(key, JSON.stringify(list), CACHE_TTL); } catch (e) {}
  return list;
}

function getMasterItems(fileId, forceRefresh) {
  const cache = CacheService.getUserCache();
  const key = 'ja_master_' + fileId;
  if (!forceRefresh) {
    const cached = cache.get(key);
    if (cached) {
      try { return JSON.parse(cached); } catch (e) {}
    }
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
    const vals = sh.getRange(2, itemCol, sh.getLastRow() - 1, 2).getValues();
    vals.forEach(r => addItem_(r[0], r[1], sname));
  });

  const list = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  try { cache.put(key, JSON.stringify(list), CACHE_TTL); } catch (e) {}
  return list;
}

/* ===========================
 * BOOTSTRAP (1x OPEN SPREADSHEET)
 * =========================== */

function getBootstrapData(fileId, forceRefresh) {
  const ss = openStoreSS_(fileId);
  const errors = [];
  let tito = [], waste = [], proses = [], daily = null, kitchen = null, options = { store: [], remark: [], prosKat: [], contoh: [] }, masterItems = [];
  try { tito = readInTitoAll_(ss); } catch (e) { errors.push('In Tito: ' + e.message); }
  try { waste = readWasteAll_(ss); } catch (e) { errors.push('Waste: ' + e.message); }
  try { proses = readProsesAll_(ss); } catch (e) { errors.push('Proses: ' + e.message); }
  try { daily = readDailySOMatrix_(ss); } catch (e) { errors.push('Daily SO: ' + e.message); }
  try { kitchen = readKitchenSOMatrix_(ss); } catch (e) { errors.push('Kitchen SO: ' + e.message); }
  try { options = readOptions_(ss, fileId, forceRefresh); } catch (e) {}
  try { masterItems = buildMasterItemsFromData_(daily, kitchen, tito, waste, fileId, forceRefresh); } catch (e) {}
  return { tito, waste, proses, daily, kitchen, options, masterItems, errors };
}

/* Tahap 1 cepat: hanya muat log + opsi cache agar layar langsung siap tanpa stuck */
function getLogsBootstrap(fileId, forceRefresh) {
  const ss = openStoreSS_(fileId);
  const errors = [];
  let tito = [], waste = [], proses = [], options = { store: [], remark: [], prosKat: [], contoh: [] }, masterItems = null;
  try { tito = readInTitoAll_(ss); } catch (e) { errors.push('In Tito: ' + e.message); }
  try { waste = readWasteAll_(ss); } catch (e) { errors.push('Waste: ' + e.message); }
  try { proses = readProsesAll_(ss); } catch (e) { errors.push('Proses: ' + e.message); }
  try { options = readOptions_(ss, fileId, forceRefresh); } catch (e) {}
  if (!forceRefresh) {
    try {
      const c = CacheService.getUserCache().get('ja_master_' + fileId);
      if (c) masterItems = JSON.parse(c);
    } catch (e) {}
  }
  return { tito, waste, proses, options, masterItems, errors };
}

/* Tahap 2 background: muat matriks Daily SO & Kitchen SO */
function getMatricesBootstrap(fileId, forceRefresh) {
  const ss = openStoreSS_(fileId);
  const errors = [];
  let daily = null, kitchen = null, masterItems = null;
  try { daily = readDailySOMatrix_(ss); } catch (e) { errors.push('Daily SO: ' + e.message); }
  try { kitchen = readKitchenSOMatrix_(ss); } catch (e) { errors.push('Kitchen SO: ' + e.message); }
  try {
    if (!forceRefresh) {
      const c = CacheService.getUserCache().get('ja_master_' + fileId);
      if (c) masterItems = JSON.parse(c);
    }
    if (!masterItems && (daily || kitchen)) {
      let tito = [], waste = [];
      try { tito = readInTitoAll_(ss); } catch (e) {}
      try { waste = readWasteAll_(ss); } catch (e) {}
      masterItems = buildMasterItemsFromData_(daily, kitchen, tito, waste, fileId, forceRefresh);
    }
  } catch (e) {}
  return { daily, kitchen, masterItems, errors };
}

/* Refresh HANYA 1 sheet aktif agar super cepat & mendekati realtime */
function refreshSheet(fileId, sheetType) {
  const ss = openStoreSS_(fileId);
  const t = String(sheetType || '').toLowerCase();
  if (t === 'tito') return { sheetType: 'tito', data: readInTitoAll_(ss) };
  if (t === 'waste') return { sheetType: 'waste', data: readWasteAll_(ss) };
  if (t === 'proses') return { sheetType: 'proses', data: readProsesAll_(ss) };
  if (t === 'daily') return { sheetType: 'daily', data: readDailySOMatrix_(ss) };
  if (t === 'kitchen') return { sheetType: 'kitchen', data: readKitchenSOMatrix_(ss) };
  if (t === 'variance') return { sheetType: 'variance', data: readVarianceStyleMatrix_(ss, ['Variance - Usage', 'Variance Usage', 'Variance']) };
  if (t === 'penyusutan') return { sheetType: 'penyusutan', data: readVarianceStyleMatrix_(ss, ['Penyusutan']) };
  // dashboard: refresh semua ringkas dalam 1x open spreadsheet
  return {
    sheetType: 'dashboard',
    data: {
      tito: readInTitoAll_(ss),
      waste: readWasteAll_(ss),
      proses: readProsesAll_(ss),
      daily: readDailySOMatrix_(ss),
      kitchen: readKitchenSOMatrix_(ss)
    }
  };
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

function readDailySOMatrix_(ss) {
  const sh = findSheetByNames_(ss, ['Daily - SO', 'Daily SO']);
  if (!sh) throw new Error('Sheet "Daily - SO" tidak ditemukan.');
  const lastRow = sh.getLastRow();
  const lastCol = Math.min(sh.getLastColumn(), 11 + 31 * 3);
  if (lastRow < 4) return { days: [], categories: [], items: [] };

  const numRows = lastRow - 2; // mulai baris 3
  const dataRange = sh.getRange(3, 1, numRows, lastCol);
  const allVals = dataRange.getValues();
  const allNotes = dataRange.getNotes();
  const allBgs = sh.getRange(3, 12, numRows, 1).getBackgrounds();

  const days = [];
  for (let d = 1; d <= 31; d++) {
    const cIdx = 10 + (d - 1) * 3;
    if (cIdx + 1 >= lastCol) break;
    days.push({ day: d, colIdx: cIdx });
  }

  const items = [];
  const catSet = new Set();
  const disabledBg = { '#980000': 1, '#7f0000': 1, '#800000': 1, '#660000': 1, '#a61c00': 1, '#cc0000': 1 };
  let currentCategory = 'BUAH FRESH';

  for (let r = 0; r < numRows; r++) {
    const rowVals = allVals[r];
    const rowNotes = allNotes[r];
    const sku = fastCellStr_(rowVals[1]);
    const name = fastCellStr_(rowVals[2]);
    const uomU = fastCellStr_(rowVals[4]);
    const uomP = fastCellStr_(rowVals[5]);

    if (sku.toUpperCase() === 'SKU' && name) {
      currentCategory = name.toUpperCase();
      continue;
    }
    if (!sku || !name) continue;
    catSet.add(currentCategory);

    const bgPotongSample = String(allBgs[r][0] || '').toLowerCase();
    const isPotongDisabled = (uomP === '-' || uomP === '' || !!disabledBg[bgPotongSample]);

    const dayValues = {};
    for (let k = 0; k < days.length; k++) {
      const dObj = days[k];
      const ci = dObj.colIdx;
      const u = fastCellStr_(rowVals[ci]);
      const p = isPotongDisabled ? '' : fastCellStr_(rowVals[ci + 1]);
      const nU = String(rowNotes[ci] || '').trim();
      const nP = String(rowNotes[ci + 1] || '').trim();
      const nX = (ci + 2 < lastCol) ? String(rowNotes[ci + 2] || '').trim() : '';
      if (u === '' && p === '' && nU === '' && nP === '' && nX === '') continue; // compact payload!
      const cell = {};
      if (u !== '') cell.u = u;
      if (p !== '') cell.p = p;
      if (nU || nP || nX) {
        cell.note = [nU ? 'Utuh: ' + nU : '', nP ? 'Potong: ' + nP : '', nX].filter(Boolean).join('\n\n');
        if (nU) cell.noteU = nU;
        if (nP) cell.noteP = nP;
      }
      dayValues[dObj.day] = cell;
    }

    items.push({
      row: r + 3, sku, name, category: currentCategory,
      uomUtuh: uomU, uomPotong: isPotongDisabled ? '-' : uomP,
      awalUtuh: rowVals[7] === '' || rowVals[7] === null ? 0 : fastCellStr_(rowVals[7]),
      awalPotong: rowVals[8] === '' || rowVals[8] === null ? 0 : fastCellStr_(rowVals[8]),
      potongDisabled: isPotongDisabled,
      days: dayValues
    });
  }

  return { days: days.map(d => d.day), categories: Array.from(catSet), items };
}

function getDailySOMatrix(fileId) {
  return readDailySOMatrix_(openStoreSS_(fileId));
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

function readKitchenSOMatrix_(ss) {
  const sh = findSheetByNames_(ss, ['Kitchen Supplies - SO', 'Kitchen SO']);
  if (!sh) throw new Error('Sheet "Kitchen Supplies - SO" tidak ditemukan.');
  const lastRow = sh.getLastRow();
  const lastCol = Math.min(sh.getLastColumn(), 8 + 31 * 3);
  if (lastRow < 5) return { days: [], items: [] };

  const numRows = lastRow - 4; // mulai baris 5
  const dataRange = sh.getRange(5, 1, numRows, lastCol);
  const allVals = dataRange.getValues();
  const allNotes = dataRange.getNotes();

  const days = [];
  for (let d = 1; d <= 31; d++) {
    const cIdx = 7 + (d - 1) * 3; // H = index 7
    if (cIdx >= lastCol) break;
    days.push({ day: d, colIdx: cIdx });
  }

  const items = [];
  for (let r = 0; r < numRows; r++) {
    const rowVals = allVals[r];
    const rowNotes = allNotes[r];
    const sku = fastCellStr_(rowVals[0]);
    const name = fastCellStr_(rowVals[1]);
    if (!sku || !name) continue;

    const dayValues = {};
    for (let k = 0; k < days.length; k++) {
      const dObj = days[k];
      const ci = dObj.colIdx;
      const v = fastCellStr_(rowVals[ci]);
      const n = [
        String(rowNotes[ci] || '').trim(),
        (ci + 1 < lastCol) ? String(rowNotes[ci + 1] || '').trim() : '',
        (ci + 2 < lastCol) ? String(rowNotes[ci + 2] || '').trim() : ''
      ].filter(Boolean).join('\n\n');
      if (v === '' && n === '') continue; // compact payload!
      const cell = {};
      if (v !== '') cell.val = v;
      if (n !== '') cell.note = n;
      dayValues[dObj.day] = cell;
    }

    items.push({
      row: r + 5, sku, name,
      uom: fastCellStr_(rowVals[2]),
      begStock: rowVals[4] === '' || rowVals[4] === null ? 0 : fastCellStr_(rowVals[4]),
      totalIn: rowVals[5] === '' || rowVals[5] === null ? 0 : fastCellStr_(rowVals[5]),
      days: dayValues
    });
  }

  return { days: days.map(d => d.day), items };
}

function getKitchenSOMatrix(fileId) {
  return readKitchenSOMatrix_(openStoreSS_(fileId));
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
 * VARIANCE & PENYUSUTAN (VIEW ONLY MATRIX)
 * =========================== */

function hexToRgb_(hex) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return null;
  return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
}

function detectLampTone_(lampStr, bgHex) {
  const s = String(lampStr || '').trim();
  const lo = s.toLowerCase();
  if (/🔴|🛑|❤|♥|merah|red|alert|high/.test(lo)) return 'r';
  if (/🟡|🟠|⚠|kuning|yellow|warn|orange|amber/.test(lo)) return 'y';
  if (/🟢|✅|hijau|green|ok|clear|good/.test(lo)) return 'g';
  if (/🟣|⚪|⚫|🔘|ungu|putih|purple|white|zero|none|normal/.test(lo)) return 'n';
  const rgb = hexToRgb_(bgHex);
  if (rgb) {
    if (rgb.r >= 170 && rgb.r > rgb.g + 55 && rgb.r > rgb.b + 55) return 'r';
    if (rgb.r >= 180 && rgb.g >= 140 && rgb.b <= 110) return 'y';
    if (rgb.g >= 120 && rgb.g > rgb.r + 25) return 'g';
  }
  return s ? 'u' : '';
}

function detectVarTone_(bgHex, lampTone) {
  const rgb = hexToRgb_(bgHex);
  if (rgb) {
    // Abaikan putih/abu-abu terang bawaan
    const isNeutral = (Math.abs(rgb.r - rgb.g) < 15 && Math.abs(rgb.g - rgb.b) < 15 && rgb.r > 215);
    if (!isNeutral) {
      if (rgb.r > 120 && rgb.r > rgb.g + 45 && rgb.r > rgb.b + 45) return 1; // alert (merah)
      if ((rgb.g > rgb.r + 15 || rgb.b > rgb.r + 20) && rgb.r < 120) return 2; // teal/ok
    }
  }
  if (lampTone === 'r') return 1;
  if (lampTone === 'g' || lampTone === 'y') return 2;
  return 0;
}

function readVarianceStyleMatrix_(ss, candidates) {
  const sh = findSheetByNames_(ss, candidates);
  if (!sh) throw new Error('Sheet "' + candidates[0] + '" tidak ditemukan.');
  const lastRow = sh.getLastRow();
  const maxCol = Math.min(sh.getLastColumn(), 4 + 31 * 5);
  if (lastRow < 2 || maxCol < 5) return { sheetName: sh.getName(), days: [], categories: [], items: [] };

  // Baris 1 berisi nomor tanggal (1..31) per blok 5 kolom mulai kolom E (idx 4)
  const headerRow = sh.getRange(1, 1, 1, maxCol).getDisplayValues()[0];
  const dayCols = [];
  const seenDay = {};
  for (let c = 4; c < maxCol; c++) {
    const raw = String(headerRow[c] || '').trim();
    if (/^\d{1,2}$/.test(raw)) {
      const d = parseInt(raw, 10);
      if (d >= 1 && d <= 31 && !seenDay[d] && c + 3 < maxCol) {
        seenDay[d] = true;
        dayCols.push({ day: d, colIdx: c });
      }
    }
  }
  if (!dayCols.length) {
    for (let d = 1; d <= 31; d++) {
      const cIdx = 4 + (d - 1) * 5;
      if (cIdx + 3 >= maxCol) break;
      dayCols.push({ day: d, colIdx: cIdx });
    }
  }

  const numRows = lastRow - 1; // mulai baris 2
  const dataRange = sh.getRange(2, 1, numRows, maxCol);
  const allVals = dataRange.getDisplayValues();
  let allBgs = null;
  try { allBgs = dataRange.getBackgrounds(); } catch (e) { allBgs = null; }

  const categories = [];
  const catSeen = {};
  const items = [];
  let currentCategory = '';
  let currentSubUnit = '';

  for (let r = 0; r < numRows; r++) {
    const rowVals = allVals[r];
    const sku = String(rowVals[0] || '').trim();
    const name = String(rowVals[1] || '').trim();
    const uom = String(rowVals[2] || '').trim();

    if (sku.toUpperCase() === 'SKU' && name) {
      currentCategory = name.toUpperCase();
      currentSubUnit = '';
      if (r + 1 < numRows) {
        const nextRow = allVals[r + 1];
        const nextSku = String(nextRow[0] || '').trim();
        const nextName = String(nextRow[1] || '').trim();
        const nextUom = String(nextRow[2] || '').trim();
        if (!nextSku && !nextName && nextUom) {
          currentSubUnit = nextUom.toUpperCase();
        }
      }
      if (!catSeen[currentCategory]) {
        catSeen[currentCategory] = true;
        categories.push({ name: currentCategory, subUnit: currentSubUnit });
      }
      continue;
    }

    if (!sku || !name) continue;
    const skuUp = sku.toUpperCase();
    if (skuUp === 'SKU' || skuUp === 'SYSTEM' || skuUp === 'ACTUAL') continue;

    if (!currentCategory) {
      currentCategory = 'ITEM';
      if (!catSeen[currentCategory]) {
        catSeen[currentCategory] = true;
        categories.push({ name: currentCategory, subUnit: '' });
      }
    }

    const dayValues = {};
    for (let k = 0; k < dayCols.length; k++) {
      const dc = dayCols[k];
      const ci = dc.colIdx;
      const s = String(rowVals[ci] || '').trim();
      const a = String(rowVals[ci + 1] || '').trim();
      const q = String(rowVals[ci + 2] || '').trim();
      const p = String(rowVals[ci + 3] || '').trim();
      const l = (ci + 4 < maxCol) ? String(rowVals[ci + 4] || '').trim() : '';
      if (s === '' && a === '' && q === '' && p === '' && l === '') continue;

      const lBg = (allBgs && ci + 4 < maxCol) ? allBgs[r][ci + 4] : '';
      const qBg = allBgs ? allBgs[r][ci + 2] : '';
      const lt = detectLampTone_(l, lBg);
      const vt = detectVarTone_(qBg, lt);

      const cell = {};
      if (s !== '') cell.s = s;
      if (a !== '') cell.a = a;
      if (q !== '') cell.q = q;
      if (p !== '') cell.p = p;
      if (l !== '') cell.l = l;
      if (lt) cell.lt = lt;
      if (vt) cell.vt = vt;
      dayValues[dc.day] = cell;
    }

    items.push({
      row: r + 2,
      sku: sku,
      name: name,
      category: currentCategory,
      subUnit: currentSubUnit,
      uom: uom,
      days: dayValues
    });
  }

  return {
    sheetName: sh.getName(),
    days: dayCols.map(x => x.day),
    categories: categories,
    items: items
  };
}

function getVarianceMatrix(fileId) {
  return readVarianceStyleMatrix_(openStoreSS_(fileId), ['Variance - Usage', 'Variance Usage', 'Variance']);
}

function getPenyusutanMatrix(fileId) {
  return readVarianceStyleMatrix_(openStoreSS_(fileId), ['Penyusutan']);
}

/* ===========================
 * LOG SHEETS: ALL DATES + CRUD
 * =========================== */

function readAllLogRows_(ss, candidates, colCount, indicatorIdx, mergeProofColIdx, maxNoteCols) {
  const sh = findSheetByNames_(ss, candidates);
  if (!sh) throw new Error('Sheet ' + candidates[0] + ' tidak ditemukan.');
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];

  const range = sh.getRange(2, 1, lastRow - 1, colCount);
  const vals = range.getValues();
  const noteCols = Math.max(colCount, Math.min(sh.getLastColumn() || colCount, maxNoteCols || 10));
  const noteRange = (noteCols > colCount) ? sh.getRange(2, 1, lastRow - 1, noteCols) : range;
  const notes = noteRange.getNotes();
  const proofMergeIds = new Array(vals.length).fill('');

  // Baca merge pada In, TITO, atau pada sheet lain hanya jika ada baris kosong yang mungkin hasil merge
  const needMergeScan = (mergeProofColIdx !== undefined) || vals.some(r => r[0] === '' && (r[2] !== '' || r[3] !== ''));
  if (needMergeScan) {
    try {
      const mergedRanges = noteRange.getMergedRanges();
      mergedRanges.forEach(mr => {
        const rStart = Math.max(2, mr.getRow());
        const rEnd = Math.min(lastRow, mr.getLastRow());
        const cStart = Math.max(1, mr.getColumn());
        const cEnd = Math.min(noteCols, mr.getLastColumn());
        const topR = mr.getRow() - 2;
        const topC = mr.getColumn() - 1;
        if (topR < 0 || topR >= vals.length || topC < 0 || topC >= noteCols) return;
        const topVal = topC < colCount ? vals[topR][topC] : '';
        const topNote = notes[topR][topC];
        const mId = 'm_' + mr.getRow() + '_' + mr.getColumn();
        for (let rr = rStart; rr <= rEnd; rr++) {
          const ri = rr - 2;
          for (let cc = cStart; cc <= cEnd; cc++) {
            const ci = cc - 1;
            if (ri === topR && ci === topC) {
              if (mergeProofColIdx !== undefined && ci === mergeProofColIdx && rEnd > rStart) proofMergeIds[ri] = mId;
              continue;
            }
            if (ci < colCount && (vals[ri][ci] === '' || vals[ri][ci] === null)) vals[ri][ci] = topVal;
            if (topNote && !notes[ri][ci]) notes[ri][ci] = topNote;
            if (mergeProofColIdx !== undefined && ci === mergeProofColIdx && rEnd > rStart) proofMergeIds[ri] = mId;
          }
        }
      });
    } catch (e) {}
  }

  // Ambil Drive Threaded Comments (jika ada & diizinkan) agar komentar bubble Sheet ikut terbaca
  const driveByRow = getDriveCommentsByRow_(ss, sh, false);

  const result = [];
  for (let i = 0; i < vals.length; i++) {
    const r = vals[i];
    if (r[0] === '' && r[2] === '' && r[3] === '') continue; // skip baris pemisah kosong
    const rowNum = i + 2;
    const foundNotes = [];
    let noteCol = indicatorIdx + 1;
    let foundFirstNote = false;
    for (let c = 0; c < notes[i].length; c++) {
      const nt = String(notes[i][c] || '').trim();
      if (nt) {
        if (!foundNotes.includes(nt)) foundNotes.push(nt);
        if (!foundFirstNote) {
          noteCol = c + 1;
          foundFirstNote = true;
        }
      }
    }
    const dcList = driveByRow[rowNum] || [];
    dcList.forEach(txt => {
      if (txt && !foundNotes.includes(txt)) foundNotes.push(txt);
    });
    const rowNotes = foundNotes.join('\n\n');
    result.push({
      row: rowNum,
      values: r,
      indicator: String(r[indicatorIdx] || '').trim(),
      note: rowNotes,
      noteCol: noteCol,
      proofMergeId: proofMergeIds[i] || ''
    });
  }

  // Kelompokkan baris yang berbagi merge/link bukti pada tanggal yang sama agar tetap berurutan
  const groupTopRow = {};
  result.forEach(item => {
    const dKey = parseInt(item.values[0], 10) || 0;
    const linkVal = (mergeProofColIdx !== undefined) ? String(item.values[mergeProofColIdx] || '').trim() : '';
    const gKey = item.proofMergeId
      ? ('id_' + item.proofMergeId)
      : (linkVal ? ('lnk_' + dKey + '_' + linkVal) : ('row_' + item.row));
    item._gKey = gKey;
    if (groupTopRow[gKey] === undefined || item.row > groupTopRow[gKey]) {
      groupTopRow[gKey] = item.row;
    }
  });

  // Urutkan terlama di atas berdasarkan tanggal; grup bukti yang sama tetap berdekatan sesuai urutan sheet
  result.sort((a, b) => {
    const dDiff = (parseInt(a.values[0], 10) || 0) - (parseInt(b.values[0], 10) || 0);
    if (dDiff !== 0) return dDiff;
    if (a._gKey !== b._gKey) return groupTopRow[a._gKey] - groupTopRow[b._gKey];
    return a.row - b.row;
  });

  return result;
}

function getAllLogRows_(fileId, candidates, colCount, indicatorIdx, mergeProofColIdx) {
  return readAllLogRows_(openStoreSS_(fileId), candidates, colCount, indicatorIdx, mergeProofColIdx);
}

function readInTitoAll_(ss) {
  const tz = ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
  return readAllLogRows_(ss, ['In, TITO', 'In TITO'], 8, 7, 6).map(r => ({
    row: r.row,
    date: safeDateVal_(r.values[0], tz),
    kategori: safePlain_(r.values[1], tz),
    store: safePlain_(r.values[2], tz),
    item: safePlain_(r.values[3], tz),
    uom: safePlain_(r.values[4], tz),
    qty: safePlain_(r.values[5], tz),
    link: String(safePlain_(r.values[6], tz) || '').trim(),
    indicator: r.indicator,
    note: r.note,
    noteCol: r.noteCol,
    proofMergeId: r.proofMergeId
  }));
}
function getInTitoAll(fileId) {
  return readInTitoAll_(openStoreSS_(fileId));
}

function saveInTitoBatch(fileId, payload) {
  // payload: { row (optional edit), date, kategori, store, link, items: [{item, uom, qty}] }
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['In, TITO', 'In TITO']);
  if (!payload.items || !payload.items.length) throw new Error('Minimal 1 item harus diisi.');
  const cleanLink = String(payload.link || '').trim();

  if (payload.row) {
    const rowNum = parseInt(payload.row, 10);
    const it = payload.items[0];
    sh.getRange(rowNum, 1, 1, 6).setValues([[
      payload.date, payload.kategori, payload.store, it.item, it.uom, cleanNum_(it.qty)
    ]]);
    const linkCell = sh.getRange(rowNum, 7);
    if (linkCell.isPartOfMerge()) {
      const mrs = linkCell.getMergedRanges();
      if (mrs && mrs.length) mrs[0].getCell(1, 1).setValue(cleanLink);
    } else {
      linkCell.setValue(cleanLink);
    }
  } else {
    const rows = payload.items.map(it => [
      payload.date, payload.kategori, payload.store, it.item, it.uom, cleanNum_(it.qty), cleanLink
    ]);
    const startRow = sh.getLastRow() + 1;
    sh.getRange(startRow, 1, rows.length, 7).setValues(rows);
    try {
      sh.getRange(startRow, 1, rows.length, 8).setBorder(true, true, true, true, true, true, '#6b7280', SpreadsheetApp.BorderStyle.SOLID);
      if (rows.length > 1 && cleanLink) {
        sh.getRange(startRow, 7, rows.length, 1).merge().setVerticalAlignment('middle');
      }
    } catch (e) {}
  }
  return { ok: true, rows: readInTitoAll_(ss) };
}

function readProsesAll_(ss) {
  const tz = ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
  return readAllLogRows_(ss, ['Process - Management', 'Process Management'], 8, 7).map(r => ({
    row: r.row,
    date: safeDateVal_(r.values[0], tz),
    kategori: safePlain_(r.values[1], tz),
    item: safePlain_(r.values[2], tz),
    uom: safePlain_(r.values[3], tz),
    processQty: safePlain_(r.values[4], tz),
    uomHasil: safePlain_(r.values[5], tz),
    hasilQty: safePlain_(r.values[6], tz),
    indicator: r.indicator,
    note: r.note,
    noteCol: r.noteCol
  }));
}
function getProsesAll(fileId) {
  return readProsesAll_(openStoreSS_(fileId));
}

function saveProses(fileId, payload) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Process - Management', 'Process Management']);
  const r = payload.row ? parseInt(payload.row, 10) : sh.getLastRow() + 1;
  const vals = [[
    payload.date, payload.kategori, payload.item, payload.uom,
    cleanNum_(payload.processQty), payload.uomHasil, cleanNum_(payload.hasilQty)
  ]];
  sh.getRange(r, 1, 1, 7).setValues(vals);
  if (!payload.row) {
    try {
      sh.getRange(r, 1, 1, 8).setBorder(true, true, true, true, true, true, '#6b7280', SpreadsheetApp.BorderStyle.SOLID);
    } catch (e) {}
  }
  return { ok: true, rows: readProsesAll_(ss) };
}

function readWasteAll_(ss) {
  const tz = ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
  return readAllLogRows_(ss, ['Waste - Management', 'Waste Management'], 9, 6).map(r => ({
    row: r.row,
    date: safeDateVal_(r.values[0], tz),
    kategori: safePlain_(r.values[1], tz),
    item: safePlain_(r.values[2], tz),
    uom: safePlain_(r.values[3], tz),
    qty: safePlain_(r.values[4], tz),
    evidence: String(safePlain_(r.values[5], tz) || '').trim(),
    info: safePlain_(r.values[8], tz),
    indicator: r.indicator,
    remark: safePlain_(r.values[7], tz),
    note: r.note,
    noteCol: r.noteCol
  }));
}
function getWasteAll(fileId) {
  return readWasteAll_(openStoreSS_(fileId));
}

function saveWaste(fileId, payload) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Waste - Management', 'Waste Management']);
  const r = payload.row ? parseInt(payload.row, 10) : sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, 6).setValues([[
    payload.date, payload.kategori, payload.item, payload.uom, cleanNum_(payload.qty), String(payload.evidence || '').trim()
  ]]);
  sh.getRange(r, 8, 1, 2).setValues([[payload.remark || '', payload.info || '']]);
  if (!payload.row) {
    try {
      sh.getRange(r, 1, 1, 9).setBorder(true, true, true, true, true, true, '#6b7280', SpreadsheetApp.BorderStyle.SOLID);
    } catch (e) {}
  }
  return { ok: true, rows: readWasteAll_(ss) };
}

function replyToNote(fileId, sheetType, rowNum, extra, replyText, storeName) {
  const cleanReply = String(replyText || '').trim();
  if (!cleanReply) throw new Error('Balasan tidak boleh kosong.');
  const ss = openStoreSS_(fileId);
  const map = {
    tito: { names: ['In, TITO', 'In TITO'], defCol: 8, scanCols: 10 },
    proses: { names: ['Process - Management', 'Process Management'], defCol: 8, scanCols: 10 },
    waste: { names: ['Waste - Management', 'Waste Management'], defCol: 7, scanCols: 10 },
    daily: { names: ['Daily - SO', 'Daily SO'], defCol: 11 },
    kitchen: { names: ['Kitchen Supplies - SO', 'Kitchen SO'], defCol: 8 }
  };
  const cfg = map[sheetType];
  if (!cfg) throw new Error('Menu tidak dikenal.');
  const sh = findSheetByNames_(ss, cfg.names);
  if (!sh) throw new Error('Sheet tidak ditemukan.');

  const r = parseInt(rowNum, 10);
  if (!r || r < 2) throw new Error('Baris tidak valid.');

  let targetCol = cfg.defCol;
  if (sheetType === 'daily') {
    const day = parseInt(extra && extra.day, 10) || 1;
    const baseCol = 11 + (day - 1) * 3;
    const t = extra && extra.type;
    if (t === 'p') targetCol = baseCol + 1;
    else if (t === 'u') targetCol = baseCol;
    else {
      const nU = String(sh.getRange(r, baseCol).getNote() || '').trim();
      const nP = String(sh.getRange(r, baseCol + 1).getNote() || '').trim();
      targetCol = (!nU && nP) ? baseCol + 1 : baseCol;
    }
  } else if (sheetType === 'kitchen') {
    const day = parseInt(extra && extra.day, 10) || 1;
    targetCol = 8 + (day - 1) * 3;
  } else {
    // Jika sudah ada catatan di salah satu kolom baris tersebut, balas di sel yang sama agar menyatu
    const maxScan = Math.min(sh.getLastColumn() || cfg.scanCols, cfg.scanCols);
    const rowNotes = sh.getRange(r, 1, 1, Math.max(cfg.defCol, maxScan)).getNotes()[0];
    let matched = false;
    for (let c = 0; c < rowNotes.length; c++) {
      if (String(rowNotes[c] || '').trim()) {
        targetCol = c + 1;
        matched = true;
        break;
      }
    }
    if (!matched && extra && parseInt(extra.noteCol, 10) >= 1 && parseInt(extra.noteCol, 10) <= Math.max(cfg.defCol, maxScan)) {
      targetCol = parseInt(extra.noteCol, 10);
    }
  }

  let cell = sh.getRange(r, targetCol);
  if (cell.isPartOfMerge()) {
    const mrs = cell.getMergedRanges();
    if (mrs && mrs.length) cell = mrs[0].getCell(1, 1);
  }

  // APPEND-ONLY: tidak pernah menghapus komentar lama
  const existing = String(cell.getNote() || '').trim();
  const tz = ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
  const stamp = Utilities.formatDate(new Date(), tz, 'dd/MM HH:mm');
  const sender = storeName ? ('Store ' + storeName) : (getCurrentUserEmail() || 'Store');
  const entry = '[' + stamp + ' - ' + sender + ']: ' + cleanReply;
  const updated = existing ? (existing + '\n\n' + entry) : entry;
  cell.setNote(updated);

  if (sheetType === 'daily') {
    const day = parseInt(extra && extra.day, 10) || 1;
    const baseCol = 11 + (day - 1) * 3;
    const nU = String(sh.getRange(r, baseCol).getNote() || '').trim();
    const nP = String(sh.getRange(r, baseCol + 1).getNote() || '').trim();
    const nX = String(sh.getRange(r, baseCol + 2).getNote() || '').trim();
    return {
      ok: true,
      note: [nU ? 'Utuh: ' + nU : '', nP ? 'Potong: ' + nP : '', nX].filter(Boolean).join('\n\n'),
      noteU: nU,
      noteP: nP,
      noteCol: cell.getColumn()
    };
  }
  if (sheetType === 'kitchen') {
    const day = parseInt(extra && extra.day, 10) || 1;
    const baseCol = 8 + (day - 1) * 3;
    const n1 = String(sh.getRange(r, baseCol).getNote() || '').trim();
    const n2 = String(sh.getRange(r, baseCol + 1).getNote() || '').trim();
    const n3 = String(sh.getRange(r, baseCol + 2).getNote() || '').trim();
    return {
      ok: true,
      note: [n1, n2, n3].filter(Boolean).join('\n\n'),
      noteCol: cell.getColumn()
    };
  }

  return { ok: true, note: updated, noteCol: cell.getColumn() };
}

/* ===========================
 * DRIVE THREADED COMMENTS + LIVE ROW NOTES
 * =========================== */

function a1ToRowCol_(a1) {
  const m = String(a1 || '').trim().match(/^\$?([A-Za-z]+)\$?(\d+)/);
  if (!m) return null;
  let col = 0;
  const letters = m[1].toUpperCase();
  for (let i = 0; i < letters.length; i++) col = col * 26 + (letters.charCodeAt(i) - 64);
  return { row: parseInt(m[2], 10), col: col };
}

function parseSheetCommentAnchor_(anchorStr) {
  if (!anchorStr) return null;
  try {
    const obj = JSON.parse(anchorStr);
    // Google Sheets v3 anchor format: {"type":"workbook-range","uid":123,"range":"456:789"} atau {"r":"A1:B2"}
    const sheetId = obj.uid !== undefined ? String(obj.uid) : (obj.sheetId !== undefined ? String(obj.sheetId) : '');
    const rngStr = String(obj.range || obj.r || '');
    // Format A1 (e.g. "Sheet1!H5" atau "H5:H6")
    const bang = rngStr.includes('!') ? rngStr.split('!').pop() : rngStr;
    const rc = a1ToRowCol_(bang.split(':')[0]);
    if (rc) return { sheetId, row: rc.row, col: rc.col };
    // Format numerik "startRow:endRow" atau json gridRange
    if (obj.startRowIndex !== undefined) {
      return { sheetId, row: parseInt(obj.startRowIndex, 10) + 1, col: parseInt(obj.startColumnIndex || 0, 10) + 1 };
    }
    return { sheetId, row: 0, col: 0 };
  } catch (e) {
    return null;
  }
}

function fetchDriveCommentsRaw_(fileId, forceFresh) {
  const cache = CacheService.getUserCache();
  const key = 'ja_dcom_' + fileId;
  if (!forceFresh) {
    try {
      const c = cache.get(key);
      if (c) return JSON.parse(c);
    } catch (e) {}
  }
  try {
    const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) +
      '/comments?fields=comments(id,content,author(displayName),createdTime,resolved,anchor,quotedFileContent(value),replies(content,author(displayName),createdTime))&pageSize=100';
    const resp = UrlFetchApp.fetch(url, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) return [];
    const data = JSON.parse(resp.getContentText() || '{}');
    const list = Array.isArray(data.comments) ? data.comments : [];
    try { cache.put(key, JSON.stringify(list), 30); } catch (e) {}
    return list;
  } catch (e) {
    return [];
  }
}

function fmtIsoShort_(iso, tz) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return Utilities.formatDate(d, tz || 'Asia/Jakarta', 'dd/MM HH:mm');
  } catch (e) { return ''; }
}

function formatDriveCommentBlocks_(c, tz) {
  const blocks = [];
  const author = (c.author && c.author.displayName) ? c.author.displayName : 'Cost Control';
  const ts = fmtIsoShort_(c.createdTime, tz);
  const resolvedTag = c.resolved ? ' (Selesai)' : '';
  const head = '[' + (ts ? ts + ' - ' : '') + author + resolvedTag + ']: ' + String(c.content || '').trim();
  if (String(c.content || '').trim()) blocks.push(head);
  (c.replies || []).forEach(rp => {
    const rt = String(rp.content || '').trim();
    if (!rt) return;
    const ra = (rp.author && rp.author.displayName) ? rp.author.displayName : 'User';
    const rts = fmtIsoShort_(rp.createdTime, tz);
    blocks.push('[' + (rts ? rts + ' - ' : '') + ra + ']: ' + rt);
  });
  return blocks;
}

function getDriveCommentsByRow_(ss, sh, forceFresh) {
  const map = {};
  try {
    const fileId = ss.getId();
    const sheetId = String(sh.getSheetId());
    const tz = ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
    const comments = fetchDriveCommentsRaw_(fileId, forceFresh);
    comments.forEach(c => {
      if (c.resolved) return;
      const a = parseSheetCommentAnchor_(c.anchor);
      if (!a || !a.row) return;
      if (a.sheetId && a.sheetId !== sheetId) return;
      const blks = formatDriveCommentBlocks_(c, tz);
      if (!blks.length) return;
      if (!map[a.row]) map[a.row] = [];
      blks.forEach(b => map[a.row].push(b));
    });
  } catch (e) {}
  return map;
}

function getRowComments(fileId, sheetType, rowNum, extra) {
  const ss = openStoreSS_(fileId);
  const map = {
    tito: { names: ['In, TITO', 'In TITO'], defCol: 8, scanCols: 10 },
    proses: { names: ['Process - Management', 'Process Management'], defCol: 8, scanCols: 10 },
    waste: { names: ['Waste - Management', 'Waste Management'], defCol: 7, scanCols: 10 },
    daily: { names: ['Daily - SO', 'Daily SO'], defCol: 11 },
    kitchen: { names: ['Kitchen Supplies - SO', 'Kitchen SO'], defCol: 8 }
  };
  const cfg = map[sheetType];
  if (!cfg) return { ok: false, note: '', noteCol: 0 };
  const sh = findSheetByNames_(ss, cfg.names);
  if (!sh) return { ok: false, note: '', noteCol: 0 };

  const r = parseInt(rowNum, 10);
  if (!r || r < 2) return { ok: false, note: '', noteCol: 0 };

  const tz = ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
  const found = [];
  let noteCol = cfg.defCol;
  let foundFirst = false;

  const pushUnique_ = txt => {
    const t = String(txt || '').trim();
    if (t && !found.includes(t)) found.push(t);
  };

  let targetColMin = 1, targetColMax = sh.getLastColumn();
  if (sheetType === 'daily') {
    const day = parseInt(extra && extra.day, 10) || 1;
    const baseCol = 11 + (day - 1) * 3;
    targetColMin = baseCol;
    targetColMax = baseCol + 2;
    const nArr = sh.getRange(r, baseCol, 1, 3).getNotes()[0];
    if (String(nArr[0] || '').trim()) { pushUnique_('Utuh: ' + String(nArr[0]).trim()); noteCol = baseCol; foundFirst = true; }
    if (String(nArr[1] || '').trim()) { pushUnique_('Potong: ' + String(nArr[1]).trim()); if (!foundFirst) noteCol = baseCol + 1; foundFirst = true; }
    if (String(nArr[2] || '').trim()) { pushUnique_(String(nArr[2]).trim()); if (!foundFirst) noteCol = baseCol + 2; }
  } else if (sheetType === 'kitchen') {
    const day = parseInt(extra && extra.day, 10) || 1;
    const baseCol = 8 + (day - 1) * 3;
    targetColMin = baseCol;
    targetColMax = baseCol + 2;
    const nArr = sh.getRange(r, baseCol, 1, 3).getNotes()[0];
    for (let c = 0; c < nArr.length; c++) {
      if (String(nArr[c] || '').trim()) {
        pushUnique_(nArr[c]);
        if (!foundFirst) { noteCol = baseCol + c; foundFirst = true; }
      }
    }
  } else {
    const maxScan = Math.min(sh.getLastColumn() || cfg.scanCols, cfg.scanCols);
    targetColMax = maxScan;
    const rowNotes = sh.getRange(r, 1, 1, Math.max(cfg.defCol, maxScan)).getNotes()[0];
    for (let c = 0; c < rowNotes.length; c++) {
      let nt = String(rowNotes[c] || '').trim();
      if (!nt) {
        try {
          const cell = sh.getRange(r, c + 1);
          if (cell.isPartOfMerge()) {
            const mrs = cell.getMergedRanges();
            if (mrs && mrs.length) nt = String(mrs[0].getCell(1, 1).getNote() || '').trim();
          }
        } catch (e) {}
      }
      if (nt) {
        pushUnique_(nt);
        if (!foundFirst) { noteCol = c + 1; foundFirst = true; }
      }
    }
  }

  // Ambil juga Drive Threaded Comments terbaru untuk baris & kolom yang cocok
  try {
    const sheetId = String(sh.getSheetId());
    const dComments = fetchDriveCommentsRaw_(fileId, true);
    const rowTextSet = new Set();
    const itemLow = (extra && extra.item) ? String(extra.item).trim().toLowerCase() : '';
    if (itemLow.length >= 3) rowTextSet.add(itemLow);
    const skipGeneric = { 'to be confirm': 1, 'clear': 1, 'transfer in': 1, 'transfer out': 1, 'spoilage': 1, 'compliment': 1 };
    try {
      const rv = sh.getRange(r, 1, 1, Math.min(sh.getLastColumn() || 10, 10)).getDisplayValues()[0];
      rv.forEach(x => {
        const s = String(x || '').trim().toLowerCase();
        if (s && s.length >= 12 && !skipGeneric[s]) rowTextSet.add(s);
      });
    } catch (e) {}

    dComments.forEach(c => {
      const a = parseSheetCommentAnchor_(c.anchor);
      if (a && a.row) {
        if (a.sheetId && a.sheetId !== sheetId) return;
        if (a.row !== r) return;
        if (a.col && (a.col < targetColMin || a.col > targetColMax)) return;
        formatDriveCommentBlocks_(c, tz).forEach(pushUnique_);
        return;
      }
      // Fallback jika Google Sheets menyimpan anchor sebagai ID internal (bukan A1)
      if (a && a.sheetId && a.sheetId !== sheetId) return;
      const quoted = String((c.quotedFileContent && c.quotedFileContent.value) || '').trim().toLowerCase();
      if (quoted && !skipGeneric[quoted] && rowTextSet.has(quoted)) {
        formatDriveCommentBlocks_(c, tz).forEach(pushUnique_);
      }
    });
  } catch (e) {}

  return { ok: true, note: found.join('\n\n'), noteCol: noteCol };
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
  const rows = sheetType === 'tito' ? readInTitoAll_(ss)
    : sheetType === 'waste' ? readWasteAll_(ss)
    : sheetType === 'proses' ? readProsesAll_(ss) : null;
  return { ok: true, rows };
}

/* Isi dropdown asli dari sheet + contoh waste (kolom K) dengan cache */
function readOptions_(ss, fileId, forceRefresh) {
  const cache = CacheService.getUserCache();
  const key = 'ja_opts_' + fileId;
  if (!forceRefresh) {
    const cached = cache.get(key);
    if (cached) {
      try { return JSON.parse(cached); } catch (e) {}
    }
  }
  function extractRule_(rule, out) {
    if (!rule) return;
    const t = rule.getCriteriaType(), v = rule.getCriteriaValues();
    const list = t == SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE ? v[0].getValues().flat()
      : t == SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST ? v[0] : [];
    list.forEach(x => x !== '' && out.add(String(x)));
  }
  function dv(name, col) {
    const sh = findSheetByNames_(ss, [name]);
    if (!sh) return [];
    const out = new Set();
    try { extractRule_(sh.getRange(2, col).getDataValidation(), out); } catch (e) {}
    if (!out.size) {
      sh.getRange(2, col, Math.min(60, Math.max(1, sh.getMaxRows() - 1)), 1).getDataValidations().forEach(r => {
        if (!r[0] || out.size) return;
        extractRule_(r[0], out);
      });
    }
    return [...out];
  }
  const w = findSheetByNames_(ss, ['Waste - Management']);
  const opts = {
    store: dv('In, TITO', 3),
    remark: dv('Waste - Management', 8),
    prosKat: dv('Process - Management', 2),
    contoh: []
  };
  try { cache.put(key, JSON.stringify(opts), CACHE_TTL); } catch (e) {}
  return opts;
}

function getOptions(fileId, forceRefresh) {
  return readOptions_(openStoreSS_(fileId), fileId, forceRefresh);
}

/* Lazy-load isi asli Kolom K (header, gambar embed/over-grid, =IMAGE, dan NOTE) dari Waste - Management */
function getWasteExamples(fileId) {
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, ['Waste - Management', 'Waste Management']);
  if (!sh) return { ok: false, error: 'Sheet Waste - Management tidak ditemukan.', sheetUrl: '', blocks: [] };

  const sheetName = sh.getName();
  const sheetUrl = 'https://docs.google.com/spreadsheets/d/' + fileId + '/edit#gid=' + sh.getSheetId() + '&range=K1';
  const blocks = [];
  const lastRow = Math.max(1, sh.getLastRow());
  const readRows = Math.min(Math.max(lastRow, 60), sh.getMaxRows());

  // 1. Baca teks, formula =IMAGE(), dan CellImage di Kolom K (kolom 11)
  const rngK = sh.getRange(1, 11, readRows, 1);
  const dispVals = rngK.getDisplayValues();
  const rawVals = rngK.getValues();
  const formulas = rngK.getFormulas();

  // Propagasi jika ada header/note yang di-merge secara vertikal/horizontal di kolom K
  const imgUrlRows = {};
  for (let i = 0; i < readRows; i++) {
    const rowNum = i + 1;
    const text = String(dispVals[i][0] || '').trim();
    const formula = String(formulas[i][0] || '');
    const rv = rawVals[i][0];

    const fm = formula.match(/IMAGE\(\s*"([^"]+)"/i);
    if (fm && fm[1]) {
      const dataUrl = getImageData(fm[1]) || fm[1];
      blocks.push({ type: 'image', row: rowNum, colOff: 0, src: dataUrl, rawUrl: fm[1] });
      imgUrlRows[rowNum] = true;
      continue;
    }

    if (rv && typeof rv === 'object' && !(rv instanceof Date)) {
      try {
        const u = (typeof rv.getUrl === 'function' && rv.getUrl()) || (typeof rv.getContentUrl === 'function' && rv.getContentUrl()) || '';
        if (u) {
          const dataUrl = getImageData(u) || u;
          blocks.push({ type: 'image', row: rowNum, colOff: 0, src: dataUrl, rawUrl: u });
          imgUrlRows[rowNum] = true;
          continue;
        }
      } catch (e) {}
    }

    if (text && text !== 'CellImage') {
      const isHeader = /EVIDENCE|CONTOH|VALID|INVALID/i.test(text) && text.length <= 60;
      const isNote = /^NOTE\s*:/i.test(text);
      blocks.push({
        type: isHeader ? 'header' : (isNote ? 'note' : 'text'),
        row: rowNum,
        colOff: 0,
        text: text
      });
    }
  }

  // 2. Ekstrak gambar embed/floating di Kolom K dari ekspor XLSX (built-in Utilities.unzip)
  let extractedFromXlsx = 0;
  try {
    const exportUrl = 'https://docs.google.com/spreadsheets/d/' + fileId + '/export?format=xlsx';
    const resp = UrlFetchApp.fetch(exportUrl, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
      followRedirects: true
    });
    if (resp.getResponseCode() === 200) {
      const entries = Utilities.unzip(resp.getBlob());
      const fileMap = {};
      entries.forEach(b => { fileMap[b.getName().replace(/^\/+/, '')] = b; });

      const getXml_ = p => fileMap[p] ? fileMap[p].getDataAsString('UTF-8') : '';
      const normPath_ = (base, rel) => {
        const parts = base.split('/').slice(0, -1).concat(String(rel || '').split('/'));
        const out = [];
        parts.forEach(seg => {
          if (!seg || seg === '.') return;
          if (seg === '..') out.pop();
          else out.push(seg);
        });
        return out.join('/');
      };
      const parseRels_ = xml => {
        const m = {};
        const re = /<Relationship\b[^>]*>/gi;
        let match;
        while ((match = re.exec(xml)) !== null) {
          const tag = match[0];
          const idM = tag.match(/\bId=["']([^"']+)["']/i);
          const tM = tag.match(/\bTarget=["']([^"']+)["']/i);
          const tyM = tag.match(/\bType=["']([^"']+)["']/i);
          if (idM && tM) m[idM[1]] = { target: tM[1], type: tyM ? tyM[1] : '' };
        }
        return m;
      };

      // Temukan worksheet target berdasarkan nama sheet
      const wbXml = getXml_('xl/workbook.xml');
      const wbRels = parseRels_(getXml_('xl/_rels/workbook.xml.rels'));
      const shRe = /<sheet\b[^>]*>/gi;
      let targetSheetPath = '';
      let sm;
      while ((sm = shRe.exec(wbXml)) !== null) {
        const tag = sm[0];
        const nm = tag.match(/\bname=["']([^"']+)["']/i);
        const rid = tag.match(/\br:id=["']([^"']+)["']/i);
        if (nm && rid && wbRels[rid[1]]) {
          const decoded = nm[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
          if (decoded === sheetName || normalizeText_(decoded) === normalizeText_(sheetName)) {
            targetSheetPath = normPath_('xl/workbook.xml', wbRels[rid[1]].target);
            break;
          }
        }
      }

      if (targetSheetPath) {
        const shRelPath = targetSheetPath.replace(/^xl\/worksheets\//, 'xl/worksheets/_rels/') + '.rels';
        const shRels = parseRels_(getXml_(shRelPath));
        const drawingPaths = Object.keys(shRels)
          .filter(id => /drawing/i.test(shRels[id].type) || /drawing/i.test(shRels[id].target))
          .map(id => normPath_(targetSheetPath, shRels[id].target));

        drawingPaths.forEach(dp => {
          const dXml = getXml_(dp);
          if (!dXml) return;
          const dRelPath = dp.replace(/^xl\/drawings\//, 'xl/drawings/_rels/') + '.rels';
          const dRels = parseRels_(getXml_(dRelPath));
          const anchorRe = /<xdr:(?:twoCellAnchor|oneCellAnchor)\b[\s\S]*?<\/xdr:(?:twoCellAnchor|oneCellAnchor)>/gi;
          let am;
          while ((am = anchorRe.exec(dXml)) !== null) {
            const blk = am[0];
            const fromM = blk.match(/<xdr:from>([\s\S]*?)<\/xdr:from>/i);
            if (!fromM) continue;
            const colM = fromM[1].match(/<xdr:col>(\d+)<\/xdr:col>/i);
            const colOffM = fromM[1].match(/<xdr:colOff>(\d+)<\/xdr:colOff>/i);
            const rowM = fromM[1].match(/<xdr:row>(\d+)<\/xdr:row>/i);
            if (!colM || !rowM) continue;
            const col0 = parseInt(colM[1], 10); // 0-based: A=0 .. K=10
            const row1 = parseInt(rowM[1], 10) + 1;
            const colOff = colOffM ? parseInt(colOffM[1], 10) : 0;
            // Filter gambar yang berada di Kolom K (toleransi J..L bila sedikit melebar)
            if (col0 < 9 || col0 > 11) continue;
            const blipM = blk.match(/<a:blip\b[^>]*r:embed=["']([^"']+)["']/i);
            if (!blipM || !dRels[blipM[1]]) continue;
            const mediaPath = normPath_(dp, dRels[blipM[1]].target);
            const imgBlob = fileMap[mediaPath];
            if (!imgBlob) continue;
            const bytes = imgBlob.getBytes();
            if (bytes.length > 2.5 * 1024 * 1024) continue; // hindari overload payload
            let mime = imgBlob.getContentType() || '';
            if (!/^image\//i.test(mime)) {
              const ext = mediaPath.split('.').pop().toLowerCase();
              mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
            }
            const src = 'data:' + mime + ';base64,' + Utilities.base64Encode(bytes);
            if (!imgUrlRows[row1] || colOff > 0) {
              blocks.push({ type: 'image', row: row1, colOff: colOff, src: src, rawUrl: '' });
              extractedFromXlsx++;
            }
          }
        });
      }
    }
  } catch (e) {}

  // Urutkan sesuai posisi asli Kolom K (atas ke bawah, lalu kiri ke kanan)
  blocks.sort((a, b) => (a.row - b.row) || (a.colOff - b.colOff));

  // Kelompokkan gambar yang bersebelahan/berurutan di bagian yang sama agar rapi seperti grid di Sheet
  const grouped = [];
  blocks.forEach(b => {
    if (b.type === 'image') {
      const prev = grouped[grouped.length - 1];
      if (prev && prev.type === 'images') {
        prev.items.push(b);
      } else {
        grouped.push({ type: 'images', row: b.row, items: [b] });
      }
    } else {
      grouped.push(b);
    }
  });

  return { ok: true, sheetUrl, blocks: grouped, hasImages: grouped.some(g => g.type === 'images') };
}

/* Gambar diambil server, jadi tidak tergantung jaringan HP/PC */
function getImageData(url) {
  let u = String(url || '').trim();
  if (!u) return '';
  if (/^http:\/\/(i\.)?imgur\.com\//i.test(u)) u = u.replace(/^http:\/\//i, 'https://');

  // Support link Google Drive jika bisa diakses user
  const drv = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([a-zA-Z0-9_-]+)/i);
  if (drv) {
    try {
      const b = DriveApp.getFileById(drv[1]).getBlob();
      if (/^image\//i.test(b.getContentType())) {
        return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
      }
    } catch (e) {}
    return '';
  }

  if (!/^https:\/\/(i\.)?imgur\.com\//i.test(u)) return '';
  const opts = { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0' } };

  try {
    if (!/\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(u)) {
      const page = UrlFetchApp.fetch(u, opts);
      const html = page.getContentText();
      const m = html.match(/property=["']og:image["'][^>]*content=["']([^"'?]+)/i)
        || html.match(/content=["']([^"'?]+)[^>]*property=["']og:image["']/i)
        || html.match(/name=["']twitter:image["'][^>]*content=["']([^"'?]+)/i)
        || html.match(/content=["']([^"'?]+)[^>]*name=["']twitter:image["']/i);
      if (m && m[1]) {
        u = m[1].replace(/&amp;/g, '&').replace(/^http:\/\//i, 'https://');
      } else {
        const single = u.match(/imgur\.com\/([a-zA-Z0-9]+)$/i);
        if (single) u = 'https://i.imgur.com/' + single[1] + '.jpg';
        else return '';
      }
    }

    const res = UrlFetchApp.fetch(u, opts);
    if (res.getResponseCode() !== 200) return '';
    const b = res.getBlob();
    if (!/^image\//i.test(b.getContentType() || '')) return '';
    return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
  } catch (e) {
    return '';
  }
}