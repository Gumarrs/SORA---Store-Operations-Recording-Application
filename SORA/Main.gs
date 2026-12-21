/**
 * SORA — Store Operations & Recording Application
 * Main.gs — Entry point, autentikasi, keamanan akses, cache, helper umum, dan bootstrap.
 */

function doGet() {
  const template = HtmlService.createTemplateFromFile('Index');
  return template.evaluate()
    .setTitle(SORA_CONFIG.APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/* ===========================
 * AUTH & ACCESS CONTROL
 * =========================== */

function getCurrentUserEmail_() {
  try {
    return (Session.getActiveUser().getEmail() || '').toLowerCase().trim();
  } catch (e) {
    return '';
  }
}

function isAdminUser_(email) {
  const e = String(email || getCurrentUserEmail_()).toLowerCase().trim();
  return !!e && SORA_CONFIG.ADMIN_EMAILS.map(x => String(x).toLowerCase()).includes(e);
}

function canUserEditFile_(file, email) {
  const e = String(email || getCurrentUserEmail_()).toLowerCase().trim();
  if (isAdminUser_(e)) return true;

  const storeName = normalizeText_(extractStoreName_(file.getName()));
  const mapped = SORA_CONFIG.STORE_ACCESS_MAP[e];
  if (Array.isArray(mapped) && mapped.length > 0) {
    return mapped.map(normalizeText_).some(allowed => storeName.includes(allowed));
  }

  try {
    const access = file.getAccess(e || Session.getEffectiveUser());
    return access === DriveApp.Permission.EDIT || access === DriveApp.Permission.OWNER;
  } catch (err) {
    return false;
  }
}

function assertStoreAccess_(fileId) {
  const id = String(fileId || '').trim();
  if (!id) throw new Error('ID Store tidak valid.');
  const email = getCurrentUserEmail_();
  const file = DriveApp.getFileById(id);
  if (!canUserEditFile_(file, email)) {
    throw new Error('Akses ditolak: akun Anda tidak memiliki hak akses ke Store ini.');
  }
  return { email, file, storeName: extractStoreName_(file.getName()), isAdmin: isAdminUser_(email) };
}

/* ===========================
 * CACHE & AUDIT LOG HELPERS
 * =========================== */

function cacheGetJson_(key) {
  try {
    const raw = CacheService.getUserCache().get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function cachePutJson_(key, value, ttlSec) {
  try {
    const str = JSON.stringify(value);
    if (str.length < 95000) {
      CacheService.getUserCache().put(key, str, ttlSec || 300);
    }
  } catch (e) {
    // Ignore cache size/quota issues gracefully
  }
}

function invalidateStoreCache_(fileId) {
  try {
    const cache = CacheService.getUserCache();
    cache.remove('sora_master_' + fileId);
    cache.remove('sora_dd_' + fileId);
    cache.remove('sora_dash_' + fileId);
  } catch (e) {
    // noop
  }
}

function logActivity_(moduleName, action, fileId, storeName, detail) {
  try {
    if (!SORA_CONFIG.ADMIN_SPREADSHEET_ID) return;
    const ss = SpreadsheetApp.openById(SORA_CONFIG.ADMIN_SPREADSHEET_ID);
    let sh = ss.getSheetByName(SORA_CONFIG.SHEETS.AUDIT_LOG);
    if (!sh) {
      sh = ss.insertSheet(SORA_CONFIG.SHEETS.AUDIT_LOG);
      sh.appendRow(['Timestamp', 'Email', 'Store', 'FileId', 'Module', 'Action', 'Detail']);
    }
    sh.appendRow([
      getJakartaNow_(),
      getCurrentUserEmail_(),
      storeName || '',
      fileId || '',
      moduleName,
      action,
      typeof detail === 'string' ? detail : JSON.stringify(detail || {})
    ]);
  } catch (e) {
    // Audit log failure must not block operational saves
  }
}

/* ===========================
 * TEXT, DATE, SHEET & URL HELPERS
 * =========================== */

function normalizeText_(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseMonthFolder_(folderName) {
  const raw = String(folderName || '').trim();
  const norm = normalizeText_(raw);
  for (const m of SORA_CONFIG.MONTH_ALIASES) {
    for (const k of m.keys) {
      if (new RegExp('\\b' + k + '\\b', 'i').test(norm) || norm.includes(k)) {
        return { num: m.num, label: m.name, rawName: raw };
      }
    }
  }
  const numMatch = raw.match(/^\s*(\d{1,2})\b/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 12) {
      const m = SORA_CONFIG.MONTH_ALIASES[n - 1];
      return { num: m.num, label: m.name, rawName: raw };
    }
  }
  return { num: 99, label: raw, rawName: raw };
}

function extractStoreName_(fileName) {
  let clean = String(fileName || '').trim();
  clean = clean.replace(/^\d+\s*[.\-_]\s*/i, '');
  clean = clean.replace(/data\s+anas?lysis/i, '');
  clean = clean.replace(/\b20\d{2}\b/g, '');
  const monthWords = SORA_CONFIG.MONTH_ALIASES.reduce((acc, m) => acc.concat(m.keys), []);
  const monthRegex = new RegExp('\\b(' + monthWords.join('|') + ')\\b', 'gi');
  clean = clean.replace(monthRegex, '');
  clean = clean.replace(/^[\s\-_–—]+|[\s\-_–—]+$/g, '').replace(/\s*[\-_–—]+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || String(fileName || '').trim();
}

function isDataAnalysisFile_(name) {
  const norm = normalizeText_(name);
  return norm.includes('data analysis') || norm.includes('data anaslysis') || norm.includes('analysis');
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
  if (typeof val === 'number') return isFinite(val) ? val : '';
  const s = String(val).replace(/,/g, '').trim();
  const n = parseFloat(s);
  return isNaN(n) ? '' : n;
}

function sanitizeUrl_(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) return '';
  return raw;
}

function safeDay_(day, maxDay) {
  const d = parseInt(day, 10);
  const cap = maxDay || 31;
  if (isNaN(d) || d < 1) return 1;
  return d > cap ? cap : d;
}

/* ===========================
 * FOLDER PICKER ENDPOINTS
 * =========================== */

function getYears() {
  const email = getCurrentUserEmail_();
  const cacheKey = 'sora_years';
  const cached = cacheGetJson_(cacheKey);
  if (cached) return { email, years: cached };

  const root = getRootFolder_();
  const folders = root.getFolders();
  const years = [];
  while (folders.hasNext()) {
    const f = folders.next();
    years.push({ id: f.getId(), name: f.getName() });
  }
  years.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
  cachePutJson_(cacheKey, years, SORA_CONFIG.CACHE_TTL.YEARS);
  return { email, years };
}

function getMonths(yearFolderId) {
  const id = String(yearFolderId || '').trim();
  if (!id) return [];
  const cacheKey = 'sora_months_' + id;
  const cached = cacheGetJson_(cacheKey);
  if (cached) return cached;

  const yf = getYearFolder_(id);
  const folders = yf.getFolders();
  const months = [];
  while (folders.hasNext()) {
    const f = folders.next();
    const parsed = parseMonthFolder_(f.getName());
    months.push({ id: f.getId(), name: f.getName(), label: parsed.label, num: parsed.num });
  }
  months.sort((a, b) => a.num - b.num || a.name.localeCompare(b.name));
  cachePutJson_(cacheKey, months, SORA_CONFIG.CACHE_TTL.MONTHS);
  return months;
}

function getStores(monthFolderId) {
  const id = String(monthFolderId || '').trim();
  const email = getCurrentUserEmail_();
  if (!id) return { email, stores: [] };

  const mf = getMonthFolder_(id);
  const files = mf.getFilesByType(MimeType.GOOGLE_SHEETS);
  const stores = [];
  while (files.hasNext()) {
    const file = files.next();
    const fName = file.getName();
    if (!isDataAnalysisFile_(fName)) continue;
    if (canUserEditFile_(file, email)) {
      stores.push({ id: file.getId(), fileName: fName, storeName: extractStoreName_(fName) });
    }
  }
  stores.sort((a, b) => a.storeName.localeCompare(b.storeName));
  return { email, stores };
}

/* ===========================
 * MASTER ITEMS & BOOTSTRAP (SUPER-FAST SINGLE ROUND-TRIP)
 * =========================== */

function getMasterItems(fileId) {
  assertStoreAccess_(fileId);
  const cacheKey = 'sora_master_' + fileId;
  const cached = cacheGetJson_(cacheKey);
  if (cached) return cached;

  const ss = openStoreSS_(fileId);
  const items = [];
  const seen = {};

  const dailySh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.DAILY_SO);
  if (dailySh && dailySh.getLastRow() >= 4) {
    const lastRow = dailySh.getLastRow();
    const meta = dailySh.getRange(4, 2, lastRow - 3, 5).getValues(); // B..F
    let category = 'LAINNYA';
    for (let i = 0; i < meta.length; i++) {
      const sku = String(meta[i][0] || '').trim();
      const name = String(meta[i][1] || '').trim();
      const uomU = String(meta[i][3] || '').trim();
      const uomP = String(meta[i][4] || '').trim();
      if (sku.toUpperCase() === 'SKU' && name) {
        category = name.toUpperCase();
        continue;
      }
      if (!sku || !name) continue;
      const key = name.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      items.push({ sku, name, uom: uomU || uomP || 'Pcs', uomUtuh: uomU, uomPotong: uomP === '-' ? '' : uomP, category, source: 'Daily SO' });
    }
  }

  const kitSh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.KITCHEN_SO);
  if (kitSh && kitSh.getLastRow() >= 5) {
    const lastRow = kitSh.getLastRow();
    const meta = kitSh.getRange(5, 1, lastRow - 4, 3).getValues();
    for (let i = 0; i < meta.length; i++) {
      const sku = String(meta[i][0] || '').trim();
      const name = String(meta[i][1] || '').trim();
      const uom = String(meta[i][2] || '').trim();
      if (!sku || !name || sku.toUpperCase() === 'SKU') continue;
      const key = name.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      items.push({ sku, name, uom: uom || 'Pcs', uomUtuh: uom || 'Pcs', uomPotong: '', category: 'KITCHEN SUPPLIES', source: 'Kitchen SO' });
    }
  }

  items.sort((a, b) => a.name.localeCompare(b.name));
  cachePutJson_(cacheKey, items, SORA_CONFIG.CACHE_TTL.MASTER_ITEMS);
  return items;
}

function getColumnValidationList_(sh, colNum, fallbackValues) {
  const values = [];
  const seen = {};
  const pushUnique = (v) => {
    const s = String(v || '').trim();
    if (!s) return;
    const k = s.toLowerCase();
    if (seen[k]) return;
    seen[k] = true;
    values.push(s);
  };

  try {
    const probeRows = Math.min(Math.max(sh.getLastRow(), 2), 20);
    for (let r = 2; r <= probeRows; r++) {
      const rule = sh.getRange(r, colNum).getDataValidation();
      if (!rule) continue;
      const type = rule.getCriteriaType();
      const args = rule.getCriteriaValues();
      if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST && Array.isArray(args[0])) {
        args[0].forEach(pushUnique);
        if (values.length) break;
      }
      if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE && args[0]) {
        const rangeVals = args[0].getValues();
        for (let i = 0; i < rangeVals.length; i++) {
          for (let j = 0; j < rangeVals[i].length; j++) {
            pushUnique(rangeVals[i][j]);
          }
        }
        if (values.length) break;
      }
    }
  } catch (e) {
    // Fallback below if sheet has no data validation rule
  }

  if (!values.length && Array.isArray(fallbackValues)) {
    fallbackValues.forEach(pushUnique);
  }
  return values;
}

function getSheetDropdowns(fileId) {
  assertStoreAccess_(fileId);
  const cacheKey = 'sora_dd_' + fileId;
  const cached = cacheGetJson_(cacheKey);
  if (cached) return cached;

  const ss = openStoreSS_(fileId);
  const masterNames = getMasterItems(fileId).map(m => m.name);

  const titoSh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.INTITO);
  const wasteSh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.WASTE);
  const prosSh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.PROSES);

  const readUniqueCol = (sh, col) => {
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, col, sh.getLastRow() - 1, 1).getValues().map(r => r[0]);
  };

  const result = {
    tito: {
      categories: titoSh ? getColumnValidationList_(titoSh, 2, SORA_CONFIG.INTITO_TYPES) : SORA_CONFIG.INTITO_TYPES,
      stores: titoSh ? getColumnValidationList_(titoSh, 3, readUniqueCol(titoSh, 3)) : [],
      items: titoSh ? getColumnValidationList_(titoSh, 4, masterNames) : masterNames
    },
    waste: {
      categories: wasteSh ? getColumnValidationList_(wasteSh, 2, SORA_CONFIG.WASTE_CATEGORIES) : SORA_CONFIG.WASTE_CATEGORIES,
      items: wasteSh ? getColumnValidationList_(wasteSh, 3, masterNames) : masterNames,
      remarks: wasteSh ? getColumnValidationList_(wasteSh, 8, SORA_CONFIG.WASTE_REMARKS) : SORA_CONFIG.WASTE_REMARKS
    },
    proses: {
      categories: prosSh ? getColumnValidationList_(prosSh, 2, readUniqueCol(prosSh, 2)) : [],
      items: prosSh ? getColumnValidationList_(prosSh, 3, masterNames) : masterNames
    }
  };

  cachePutJson_(cacheKey, result, SORA_CONFIG.CACHE_TTL.MASTER_ITEMS);
  return result;
}

function getDashboardSummary(fileId, day) {
  const ctx = assertStoreAccess_(fileId);
  const ss = openStoreSS_(fileId);
  const d = safeDay_(day, 31);

  const dailySh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.DAILY_SO);
  let dailyFilled = 0, dailyTotal = 0, dailyNotes = 0;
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

  const kitSh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.KITCHEN_SO);
  let kitFilled = 0, kitTotal = 0, kitNotes = 0;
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

  const titoRows = getInTitoAll(fileId);
  const prosRows = getProsesAll(fileId);
  const wasteRows = getWasteAll(fileId);

  const countLog = (rows) => {
    let count = 0, alerts = 0;
    for (const r of rows) {
      if (parseInt(r.date, 10) !== d) continue;
      count++;
      const ind = String(r.indicator || '').toUpperCase().trim();
      if (r.note || (ind && ind !== 'CLEAR')) alerts++;
    }
    return { count, alerts };
  };

  const tito = countLog(titoRows);
  const proses = countLog(prosRows);
  const waste = countLog(wasteRows);

  return {
    day: d,
    storeName: ctx.storeName,
    role: ctx.isAdmin ? 'admin' : 'store',
    daily: { filled: dailyFilled, total: dailyTotal, alerts: dailyNotes },
    kitchen: { filled: kitFilled, total: kitTotal, alerts: kitNotes },
    tito,
    proses,
    waste,
    totalAlerts: dailyNotes + kitNotes + tito.alerts + proses.alerts + waste.alerts
  };
}

function getBootstrapData(fileId, day) {
  const ctx = assertStoreAccess_(fileId);
  const defaultDay = getDefaultOperationalDay_(31);
  const d = day ? safeDay_(day, 31) : defaultDay;
  return {
    meta: {
      appName: SORA_CONFIG.APP_NAME,
      tagline: SORA_CONFIG.APP_TAGLINE,
      storeName: ctx.storeName,
      daysInMonth: 31,
      defaultDay: defaultDay,
      email: ctx.email,
      role: ctx.isAdmin ? 'admin' : 'store',
      canViewVariance: ctx.isAdmin,
      intitoTypes: SORA_CONFIG.INTITO_TYPES,
      wasteCategories: SORA_CONFIG.WASTE_CATEGORIES,
      wasteRemarks: SORA_CONFIG.WASTE_REMARKS,
      dailyCategories: SORA_CONFIG.DAILY_CATEGORIES
    },
    masterItems: getMasterItems(fileId),
    dropdowns: getSheetDropdowns(fileId),
    dashboard: getDashboardSummary(fileId, d),
    tito: getInTitoAll(fileId),
    waste: getWasteAll(fileId),
    proses: getProsesAll(fileId),
    dailyMatrix: getDailySOMatrix(fileId, 31),
    kitchenMatrix: getKitchenSOMatrix(fileId, 31)
  };
}

function deleteLogRow(fileId, sheetType, rowNum) {
  if (sheetType === 'tito') return deleteInTitoTransaction(fileId, { row: rowNum });
  if (sheetType === 'waste') return deleteWaste(fileId, rowNum);
  if (sheetType === 'proses') return deleteProses(fileId, rowNum);
  throw new Error('Tipe log tidak valid.');
}
