import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const USER_EMAIL = (process.env.STORE_USER_EMAIL || 'store.editor@jusantara.id').toLowerCase().trim();
const ROOT_FOLDER_ID = process.env.ROOT_FOLDER_ID || '1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB';
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

const STORE_ACCESS_MAP = (() => {
  try {
    return process.env.STORE_ACCESS_MAP ? JSON.parse(process.env.STORE_ACCESS_MAP) : {};
  } catch {
    return {};
  }
})();

app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

/* ===========================
 * CONFIG (MIRRORING Config.gs)
 * =========================== */

const SORA_CONFIG = {
  APP_NAME: 'SORA — Store Operations & Recording Application',
  APP_TAGLINE: 'One Platform. Every Store. Organized Data.',
  TIMEZONE: 'Asia/Jakarta',
  INTITO_TYPES: ['IN', 'Transfer IN', 'Transfer OUT'],
  WASTE_CATEGORIES: [
    'Waste Buah - Proses',
    'Waste Buah - Sortir',
    'Waste Buah - Potong / Open',
    'Lemon - Infused Water',
    'Retur',
    'Waste - Lainnya'
  ],
  WASTE_REMARKS: [
    'Spoilage',
    'Compliment',
    'Preparation Error',
    'Not in accordance with the standard'
  ],
  DAILY_CATEGORIES: [
    'BUAH FRESH',
    'BUAH FROZEN',
    'BUAH PERAS',
    'PEMANIS',
    'CEMILAN',
    'BAHAN BAKU',
    'PROSES',
    'PENUNJANG'
  ],
  PROSES_CATEGORIES: [
    'Buah Potong',
    'Gula Cair',
    'Puree Buah',
    'Infused Water',
    'Prep Bahan Baku'
  ],
  MONTH_ALIASES: [
    { num: 1, name: 'Januari', keys: ['januari', 'january', 'jan'], days: 31 },
    { num: 2, name: 'Februari', keys: ['februari', 'february', 'feb', 'pebruari'], days: 28 },
    { num: 3, name: 'Maret', keys: ['maret', 'march', 'mar'], days: 31 },
    { num: 4, name: 'April', keys: ['april', 'apr'], days: 30 },
    { num: 5, name: 'Mei', keys: ['mei', 'may'], days: 31 },
    { num: 6, name: 'Juni', keys: ['juni', 'june', 'jun'], days: 30 },
    { num: 7, name: 'Juli', keys: ['juli', 'july', 'jul'], days: 31 },
    { num: 8, name: 'Agustus', keys: ['agustus', 'august', 'aug', 'ags', 'agst'], days: 31 },
    { num: 9, name: 'September', keys: ['september', 'sept', 'sep'], days: 30 },
    { num: 10, name: 'Oktober', keys: ['oktober', 'october', 'okt', 'oct'], days: 31 },
    { num: 11, name: 'November', keys: ['november', 'nov', 'nopember'], days: 30 },
    { num: 12, name: 'Desember', keys: ['desember', 'december', 'des', 'dec'], days: 31 }
  ]
};

const STORE_DIRECTORY = ['Central Kitchen', 'Kemang', 'Senopati', 'Tebet', 'Bintaro', 'Supplier Buah Segar', 'Supplier Packaging'];

/* ===========================
 * HELPERS
 * =========================== */

function getDefaultOperationalDay(maxDay = 31) {
  const today = new Date().getDate();
  return Math.min(maxDay, Math.max(1, today - 1));
}

function normalizeText(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseMonthFolder(folderName) {
  const raw = String(folderName || '').trim();
  const norm = normalizeText(raw);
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

function extractStoreName(fileName) {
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

function isDataAnalysisFile(name) {
  const norm = normalizeText(name);
  return norm.includes('data analysis') || norm.includes('data anaslysis') || norm.includes('analysis');
}

function cleanNum(val) {
  if (val === '' || val === null || val === undefined) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? val : '';
  const s = String(val).replace(/,/g, '').trim();
  const n = parseFloat(s);
  return Number.isNaN(n) ? '' : n;
}

function safeDay(day, maxDay = 31) {
  const d = parseInt(day, 10);
  if (Number.isNaN(d) || d < 1) return 1;
  return d > maxDay ? maxDay : d;
}

function sanitizeUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  // Allow same-origin sample evidence preview paths
  if (/^\/api\/evidence-sample\/[a-z0-9-]+$/i.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function getJakartaNow() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SORA_CONFIG.TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(new Date());
}

/* ===========================
 * IN-MEMORY STORE & ACCESS CONTROL
 * =========================== */

const SAMPLE_STORES = ['Kemang', 'Senopati', 'Tebet', 'Bintaro'];
const YEAR_LIST = ['2026', '2025'];

const yearFolders = new Map();
const monthFolders = new Map();
const storeFiles = new Map();
const storeRegistry = new Map();
const storeWorkbooks = new Map();
const masterCache = new Map();
const auditLog = [];

function isAdminUser(email = USER_EMAIL) {
  return ADMIN_EMAILS.includes(String(email).toLowerCase().trim());
}

function canEditStore(storeMeta, email = USER_EMAIL) {
  const e = String(email).toLowerCase().trim();
  if (isAdminUser(e)) return true;
  const mapped = STORE_ACCESS_MAP[e];
  if (Array.isArray(mapped) && mapped.length > 0) {
    const target = normalizeText(storeMeta.storeName);
    return mapped.map(normalizeText).some((allowed) => target.includes(allowed));
  }
  return Boolean(storeMeta.canEdit);
}

function assertStoreAccess(fileId) {
  const key = String(fileId || '').trim();
  const meta = storeRegistry.get(key);
  if (!meta) throw new Error('ID Store tidak valid atau tidak ditemukan.');
  if (!canEditStore(meta, USER_EMAIL)) {
    throw new Error('Akses ditolak: akun Anda tidak memiliki hak akses ke Store ini.');
  }
  return { email: USER_EMAIL, storeName: meta.storeName, isAdmin: isAdminUser(USER_EMAIL), meta };
}

function logActivity(moduleName, action, fileId, storeName, detail) {
  auditLog.unshift({
    timestamp: getJakartaNow(),
    email: USER_EMAIL,
    store: storeName,
    fileId,
    module: moduleName,
    action,
    detail
  });
  if (auditLog.length > 500) auditLog.length = 500;
}

function invalidateCache(fileId) {
  masterCache.delete(String(fileId));
}

/* ===========================
 * REAL DAILY SO STRUCTURE (MATCHING USER SCREENSHOT)
 * =========================== */

function createBaseDailyItems() {
  return [
    // BUAH FRESH (exact SKU, names, UOM from Daily - SO screenshot)
    { row: 4,  sku: 'BFAL - 711',  name: 'Alpukat',             category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: 91.75, awalPotong: 5.15, potongDisabled: false },
    { row: 5,  sku: 'BFMA - 611',  name: 'Mangga',              category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: 32.65, awalPotong: 2.05, potongDisabled: false },
    { row: 6,  sku: 'BFME - 511',  name: 'Melon',               category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: 9.7,   awalPotong: '',   potongDisabled: false },
    { row: 7,  sku: 'BFNA - 511',  name: 'Nanas',               category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: 4.75,  awalPotong: 3.6,  potongDisabled: false },
    { row: 8,  sku: 'BFJA - 511',  name: 'Jambu',               category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: 31.25, awalPotong: 8.85, potongDisabled: false },
    { row: 9,  sku: 'BFBN - 811',  name: 'Buah Naga',           category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: 22.95, awalPotong: 3.8,  potongDisabled: false },
    { row: 10, sku: 'BFSE - 811',  name: 'Semangka',            category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: '',    awalPotong: 5.45, potongDisabled: false },
    { row: 11, sku: 'BFPE - 611',  name: 'Pepaya',              category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: '',    awalPotong: '',   potongDisabled: false },
    { row: 12, sku: 'BFPI - 611',  name: 'Pisang',              category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: 6.5,   awalPotong: '',   potongDisabled: false },
    { row: 13, sku: 'BFAP - 411',  name: 'Apel',                category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: 4,     awalPotong: 0.55, potongDisabled: false },
    { row: 14, sku: 'BFKI - 411',  name: 'Kiwi',                category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg',   uomPotong: 'Kg',   awalUtuh: '',    awalPotong: '',   potongDisabled: false },
    { row: 15, sku: 'BFSS - 1411', name: 'Semangka - Seruput',  category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Pcs',  uomPotong: '-',    awalUtuh: '',    awalPotong: '',   potongDisabled: true  },
    { row: 16, sku: 'BFKA - 911',  name: 'Kurma',               category: 'BUAH FRESH',  label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Gram', uomPotong: 'Gram', awalUtuh: '',    awalPotong: '',   potongDisabled: false },

    // BUAH FROZEN (PACK | OPEN from screenshot)
    { row: 19, sku: 'BFRSI - 612',  name: 'Sirsak',         category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: '',   awalPotong: '',   potongDisabled: false },
    { row: 20, sku: 'BFRST - 1012', name: 'Strawberry',     category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: 3,    awalPotong: 0.2,  potongDisabled: false },
    { row: 21, sku: 'BFRRB - 912',  name: 'Raspberry',      category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: 5,    awalPotong: '',   potongDisabled: false },
    { row: 22, sku: 'BFRBB - 1012', name: 'Blackberry',     category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: 5,    awalPotong: '',   potongDisabled: false },
    { row: 23, sku: 'BFRMB - 812',  name: 'Mix Berry',      category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: '',   awalPotong: 1.15, potongDisabled: false },
    { row: 24, sku: 'BFRDU - 612',  name: 'Durian',         category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: 3,    awalPotong: 0.5,  potongDisabled: false },
    { row: 25, sku: 'BFRMA - 712',  name: 'Markisa',        category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: 2,    awalPotong: 1.6,  potongDisabled: false },
    { row: 26, sku: 'BFRMF - 1212', name: 'Mangga Frozen',  category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: '',   awalPotong: '',   potongDisabled: false },
    { row: 27, sku: 'BFRAI - 912',  name: 'Air Kelapa',     category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Liter', uomPotong: 'Ml', awalUtuh: '',   awalPotong: '',   potongDisabled: false },
    { row: 28, sku: 'BFRDA - 1212', name: 'Daging Kelapa',  category: 'BUAH FROZEN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack',  uomPotong: 'Kg', awalUtuh: 14,   awalPotong: 0.25, potongDisabled: false },

    // BUAH PERAS
    { row: 31, sku: 'BPJP - 101', name: 'Jeruk Peras', category: 'BUAH PERAS', label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg', uomPotong: '-', awalUtuh: 18, awalPotong: '', potongDisabled: true },
    { row: 32, sku: 'BPLM - 102', name: 'Lemon Import', category: 'BUAH PERAS', label1: 'UTUH', label2: 'POTONG', uomUtuh: 'Kg', uomPotong: 'Pcs', awalUtuh: 6.5, awalPotong: 4, potongDisabled: false },

    // PEMANIS
    { row: 35, sku: 'PMGC - 201', name: 'Gula Cair', category: 'PEMANIS', label1: 'UTUH', label2: 'OPEN', uomUtuh: 'Jerigen', uomPotong: 'Ml', awalUtuh: 4, awalPotong: 850, potongDisabled: false },
    { row: 36, sku: 'PMMD - 202', name: 'Madu Murni', category: 'PEMANIS', label1: 'UTUH', label2: 'OPEN', uomUtuh: 'Btl', uomPotong: 'Ml', awalUtuh: 5, awalPotong: 320, potongDisabled: false },

    // CEMILAN
    { row: 39, sku: 'CMGR - 301', name: 'Granola Crunch', category: 'CEMILAN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack', uomPotong: 'Gram', awalUtuh: 8, awalPotong: 250, potongDisabled: false },
    { row: 40, sku: 'CMCH - 302', name: 'Chia Seed', category: 'CEMILAN', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Pack', uomPotong: 'Gram', awalUtuh: 6, awalPotong: 180, potongDisabled: false },

    // BAHAN BAKU
    { row: 43, sku: 'BBSS - 401', name: 'Susu UHT Full Cream', category: 'BAHAN BAKU', label1: 'UTUH', label2: 'OPEN', uomUtuh: 'Liter', uomPotong: 'Ml', awalUtuh: 24, awalPotong: 450, potongDisabled: false },
    { row: 44, sku: 'BBYG - 402', name: 'Yogurt Plain', category: 'BAHAN BAKU', label1: 'PACK', label2: 'OPEN', uomUtuh: 'Tub', uomPotong: 'Gram', awalUtuh: 6, awalPotong: 300, potongDisabled: false },

    // PROSES
    { row: 47, sku: 'PRPP - 501', name: 'Puree Mangga', category: 'PROSES', label1: 'UTUH', label2: 'OPEN', uomUtuh: 'Pack', uomPotong: 'Gram', awalUtuh: 10, awalPotong: 400, potongDisabled: false },
    { row: 48, sku: 'PRJS - 502', name: 'Simple Syrup Prep', category: 'PROSES', label1: 'UTUH', label2: 'OPEN', uomUtuh: 'Btl', uomPotong: 'Ml', awalUtuh: 7, awalPotong: 600, potongDisabled: false },

    // PENUNJANG
    { row: 51, sku: 'PJEB - 601', name: 'Es Batu Kristal', category: 'PENUNJANG', label1: 'PACK', label2: '-', uomUtuh: 'Pack', uomPotong: '-', awalUtuh: 15, awalPotong: '', potongDisabled: true },
    { row: 52, sku: 'PJAG - 602', name: 'Air Galon RO', category: 'PENUNJANG', label1: 'UTUH', label2: '-', uomUtuh: 'Galon', uomPotong: '-', awalUtuh: 9, awalPotong: '', potongDisabled: true }
  ];
}

function createBaseKitchenItems() {
  return [
    { row: 5,  sku: 'KS-001', name: 'Cup 16oz Jus Antara', uom: 'Pcs',  begStock: 250, totalIn: 100 },
    { row: 6,  sku: 'KS-002', name: 'Lid Cup Flat 16oz',   uom: 'Pcs',  begStock: 240, totalIn: 100 },
    { row: 7,  sku: 'KS-003', name: 'Sedotan Kertas Besar',uom: 'Pack', begStock: 6,   totalIn: 2   },
    { row: 8,  sku: 'KS-004', name: 'Kantong Spunbond 1 Cup', uom: 'Pcs', begStock: 180, totalIn: 50 },
    { row: 9,  sku: 'KS-005', name: 'Tissue Roll Dapur',   uom: 'Roll', begStock: 8,   totalIn: 4   },
    { row: 10, sku: 'KS-006', name: 'Sarung Tangan Nitrile', uom: 'Box', begStock: 3,  totalIn: 1   },
    { row: 11, sku: 'KS-007', name: 'Seal Plastik Takeaway', uom: 'Roll', begStock: 2, totalIn: 1   }
  ];
}

function createSeedWorkbook(storeName, daysInMonth) {
  const activeDay = getDefaultOperationalDay(daysInMonth); // H-1 (e.g. today 21 -> 20)
  const prev1 = Math.max(1, activeDay - 1);
  const prev2 = Math.max(1, activeDay - 2);
  const dailyEntries = new Map();
  const kitchenEntries = new Map();

  // Seed historical Daily SO values matching the real screenshot style
  dailyEntries.set(prev2, new Map([
    [4,  { akhirUtuh: 111.8, akhirPotong: 2.65, note: '' }],
    [5,  { akhirUtuh: 34.55, akhirPotong: 3.2,  note: '' }],
    [8,  { akhirUtuh: 46.45, akhirPotong: 4.9,  note: '' }],
    [20, { akhirUtuh: 83,    akhirPotong: '',   note: '' }],
    [27, { akhirUtuh: 15,    akhirPotong: 2125, note: '' }]
  ]));
  dailyEntries.set(prev1, new Map([
    [4,  { akhirUtuh: 101.5, akhirPotong: '',   note: '' }],
    [5,  { akhirUtuh: 22.85, akhirPotong: '',   note: '' }],
    [9,  { akhirUtuh: 29.7,  akhirPotong: 6.3,  note: '' }],
    [20, { akhirUtuh: 68,    akhirPotong: '',   note: '' }],
    [27, { akhirUtuh: 14,    akhirPotong: 600,  note: '' }]
  ]));
  dailyEntries.set(activeDay, new Map([
    [4,  { akhirUtuh: 103.75, akhirPotong: 0.85, note: 'UTUH: Selisih 2.5 Kg dibanding sistem, mohon cek ulang fisik.' }],
    [5,  { akhirUtuh: 99.15,  akhirPotong: 17.15, note: '' }],
    [20, { akhirUtuh: 41,     akhirPotong: 1.05, note: '' }],
    [27, { akhirUtuh: 13,     akhirPotong: '',   note: 'OPEN: Kolom open Air Kelapa masih kosong.' }],
    [43, { akhirUtuh: 19,     akhirPotong: 250,  note: '' }]
  ]));

  kitchenEntries.set(prev2, new Map([
    [5, { endingStock: 240, note: '' }],
    [6, { endingStock: 232, note: '' }],
    [7, { endingStock: 5.5, note: '' }]
  ]));
  kitchenEntries.set(prev1, new Map([
    [5, { endingStock: 228, note: '' }],
    [6, { endingStock: 220, note: '' }],
    [10, { endingStock: 2.5, note: '' }]
  ]));
  kitchenEntries.set(activeDay, new Map([
    [5, { endingStock: 215, note: '' }],
    [10, { endingStock: 2, note: 'Pastikan stok akhir Sarung Tangan cukup untuk weekend.' }]
  ]));

  const peerStore = storeName === 'Kemang' ? 'Senopati' : 'Kemang';

  // Use working local sample evidence images (NO broken placeholder Imgur URLs!)
  const titoRows = [
    {
      row: 2, txId: `TX-${prev2}-A101`, date: prev2, kategori: 'IN', store: 'Central Kitchen',
      item: 'Mangga', uom: 'Kg', qty: 12,
      link: '/api/evidence-sample/surat-jalan', indicator: 'CLEAR', note: ''
    },
    {
      row: 3, txId: `TX-${prev1}-B204`, date: prev1, kategori: 'Transfer OUT', store: peerStore,
      item: 'Jeruk Peras', uom: 'Kg', qty: 4,
      link: '', indicator: 'CLEAR', note: ''
    },
    {
      row: 4, txId: `TX-${activeDay}-C309`, date: activeDay, kategori: 'IN', store: 'Central Kitchen',
      item: 'Alpukat', uom: 'Kg', qty: 10,
      link: '/api/evidence-sample/surat-jalan', indicator: 'CLEAR', note: ''
    },
    {
      row: 5, txId: `TX-${activeDay}-C309`, date: activeDay, kategori: 'IN', store: 'Central Kitchen',
      item: 'Strawberry', uom: 'Pack', qty: 6,
      link: '/api/evidence-sample/surat-jalan', indicator: 'CLEAR', note: ''
    },
    {
      row: 6, txId: `TX-${activeDay}-D412`, date: activeDay, kategori: 'Transfer IN', store: peerStore,
      item: 'Susu UHT Full Cream', uom: 'Liter', qty: 6,
      link: '', indicator: 'CHECK', note: 'Mohon lampirkan foto surat jalan transfer masuk.'
    }
  ];

  const prosesRows = [
    {
      row: 2, date: prev2, kategori: 'Buah Potong', item: 'Semangka', uom: 'Kg',
      processQty: 15, uomHasil: 'Kg', hasilQty: 10.888888888, indicator: 'CLEAR', note: ''
    },
    {
      row: 3, date: prev1, kategori: 'Gula Cair', item: 'Gula Cair', uom: 'Jerigen',
      processQty: 2, uomHasil: 'Liter', hasilQty: 5.5, indicator: 'CLEAR', note: ''
    },
    {
      row: 4, date: activeDay, kategori: 'Buah Potong', item: 'Mangga', uom: 'Kg',
      processQty: 16, uomHasil: 'Kg', hasilQty: 12.0, indicator: 'CLEAR', note: ''
    }
  ];

  const wasteRows = [
    {
      row: 2, date: prev1, kategori: 'Waste Buah - Proses', item: 'Alpukat', uom: 'Kg',
      qty: 1.25, evidence: '/api/evidence-sample/waste-photo',
      indicator: 'CLEAR', remark: 'Preparation Error', note: ''
    },
    {
      row: 3, date: activeDay, kategori: 'Waste Buah - Sortir', item: 'Strawberry', uom: 'Pack',
      qty: 1, evidence: '/api/evidence-sample/waste-photo', indicator: 'REVIEW', remark: 'Spoilage',
      note: 'Mohon konfirmasi jumlah gram sebelum approval CC.'
    }
  ];

  return {
    daysInMonth,
    dailyItems: createBaseDailyItems(),
    kitchenItems: createBaseKitchenItems(),
    dailyEntries,
    kitchenEntries,
    titoRows,
    prosesRows,
    wasteRows,
    nextRow: { tito: 7, proses: 5, waste: 4 }
  };
}

function seedDriveTree() {
  for (const year of YEAR_LIST) {
    const yearId = `year-${year}`;
    const months = [];
    for (let m = 0; m < SORA_CONFIG.MONTH_ALIASES.length; m++) {
      const alias = SORA_CONFIG.MONTH_ALIASES[m];
      const numStr = String(alias.num).padStart(2, '0');
      const folderName = `${numStr}. ${alias.name} ${year}`;
      const monthId = `month-${year}-${numStr}`;
      const parsed = parseMonthFolder(folderName);
      const daysInMonth = new Date(Number(year), alias.num, 0).getDate();
      months.push({ id: monthId, name: folderName, label: parsed.label, num: parsed.num, daysInMonth });

      const files = SAMPLE_STORES.map((storeName, idx) => {
        const fileName = `${idx + 1}. Data Analysis - ${storeName} ${alias.name} ${year}`;
        const fileId = `store-${year}-${numStr}-${storeName.toLowerCase()}`;
        const meta = {
          id: fileId,
          fileName,
          storeName: extractStoreName(fileName),
          year,
          monthNum: alias.num,
          monthName: alias.name,
          daysInMonth,
          canEdit: true
        };
        storeRegistry.set(fileId, meta);
        return meta;
      }).filter((f) => isDataAnalysisFile(f.fileName));

      storeFiles.set(monthId, files);
    }
    monthFolders.set(yearId, months);
    yearFolders.set(yearId, { id: yearId, name: year });
  }
}

seedDriveTree();

function getWorkbook(fileId) {
  const ctx = assertStoreAccess(fileId);
  const key = String(fileId).trim();
  if (!storeWorkbooks.has(key)) {
    storeWorkbooks.set(key, createSeedWorkbook(ctx.storeName, ctx.meta.daysInMonth));
  }
  return { ctx, wb: storeWorkbooks.get(key) };
}

/* ===========================
 * MASTER ITEMS & REAL SHEET DROPDOWNS
 * =========================== */

function buildMasterItems(fileId) {
  if (masterCache.has(fileId)) return masterCache.get(fileId);
  const { wb } = getWorkbook(fileId);
  const items = [];
  const seen = new Set();

  for (const it of wb.dailyItems) {
    const k = it.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({
      sku: it.sku,
      name: it.name,
      uom: it.uomUtuh || (it.potongDisabled ? 'Pcs' : it.uomPotong),
      uomUtuh: it.uomUtuh,
      uomPotong: it.potongDisabled ? '' : it.uomPotong,
      category: it.category,
      source: 'Daily SO'
    });
  }
  for (const it of wb.kitchenItems) {
    const k = it.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({
      sku: it.sku,
      name: it.name,
      uom: it.uom || 'Pcs',
      uomUtuh: it.uom || 'Pcs',
      uomPotong: '',
      category: 'KITCHEN SUPPLIES',
      source: 'Kitchen SO'
    });
  }
  items.sort((a, b) => a.name.localeCompare(b.name));
  masterCache.set(fileId, items);
  return items;
}

function buildDropdowns(fileId) {
  const masterNames = buildMasterItems(fileId).map((m) => m.name);
  return {
    tito: {
      categories: SORA_CONFIG.INTITO_TYPES,
      stores: STORE_DIRECTORY,
      items: masterNames
    },
    waste: {
      categories: SORA_CONFIG.WASTE_CATEGORIES,
      items: masterNames,
      remarks: SORA_CONFIG.WASTE_REMARKS
    },
    proses: {
      categories: SORA_CONFIG.PROSES_CATEGORIES,
      items: masterNames
    }
  };
}

/* ===========================
 * API HANDLERS (PARITY WITH *.gs)
 * =========================== */

const handlers = {
  getYears() {
    const years = Array.from(yearFolders.values()).sort((a, b) =>
      b.name.localeCompare(a.name, undefined, { numeric: true })
    );
    return { email: USER_EMAIL, rootFolderId: ROOT_FOLDER_ID, years };
  },

  getMonths(yearFolderId) {
    const list = monthFolders.get(String(yearFolderId || '')) || [];
    return [...list].sort((a, b) => a.num - b.num || a.name.localeCompare(b.name));
  },

  getStores(monthFolderId) {
    const files = storeFiles.get(String(monthFolderId || '')) || [];
    const stores = files
      .filter((f) => canEditStore(f, USER_EMAIL) && isDataAnalysisFile(f.fileName))
      .map((f) => ({ id: f.id, fileName: f.fileName, storeName: f.storeName, daysInMonth: f.daysInMonth }))
      .sort((a, b) => a.storeName.localeCompare(b.storeName));
    return { email: USER_EMAIL, stores };
  },

  getMasterItems(fileId) {
    return buildMasterItems(String(fileId || '').trim());
  },

  getSheetDropdowns(fileId) {
    return buildDropdowns(String(fileId || '').trim());
  },

  getDashboardSummary(fileId, day) {
    const { ctx, wb } = getWorkbook(fileId);
    const d = safeDay(day || getDefaultOperationalDay(wb.daysInMonth), wb.daysInMonth);

    const dayDaily = wb.dailyEntries.get(d) || new Map();
    let dailyFilled = 0;
    let dailyNotes = 0;
    for (const it of wb.dailyItems) {
      const entry = dayDaily.get(it.row);
      if (entry && (entry.akhirUtuh !== '' || entry.akhirPotong !== '')) dailyFilled++;
      if (entry && String(entry.note || '').trim()) dailyNotes++;
    }

    const dayKit = wb.kitchenEntries.get(d) || new Map();
    let kitFilled = 0;
    let kitNotes = 0;
    for (const it of wb.kitchenItems) {
      const entry = dayKit.get(it.row);
      if (entry && entry.endingStock !== '') kitFilled++;
      if (entry && String(entry.note || '').trim()) kitNotes++;
    }

    const countLog = (rows) => {
      let count = 0;
      let alerts = 0;
      for (const r of rows) {
        if (parseInt(r.date, 10) !== d) continue;
        count++;
        const ind = String(r.indicator || '').toUpperCase().trim();
        if (String(r.note || '').trim() || (ind && ind !== 'CLEAR')) alerts++;
      }
      return { count, alerts };
    };

    const tito = countLog(wb.titoRows);
    const proses = countLog(wb.prosesRows);
    const waste = countLog(wb.wasteRows);

    return {
      day: d,
      storeName: ctx.storeName,
      role: ctx.isAdmin ? 'admin' : 'store',
      daily: { filled: dailyFilled, total: wb.dailyItems.length, alerts: dailyNotes },
      kitchen: { filled: kitFilled, total: wb.kitchenItems.length, alerts: kitNotes },
      tito,
      proses,
      waste,
      totalAlerts: dailyNotes + kitNotes + tito.alerts + proses.alerts + waste.alerts
    };
  },

  getBootstrapData(fileId, day) {
    const id = String(fileId || '').trim();
    const { ctx, wb } = getWorkbook(id);
    const defaultDay = getDefaultOperationalDay(wb.daysInMonth);
    const d = day ? safeDay(day, wb.daysInMonth) : defaultDay;
    return {
      meta: {
        appName: SORA_CONFIG.APP_NAME,
        tagline: SORA_CONFIG.APP_TAGLINE,
        storeName: ctx.storeName,
        daysInMonth: wb.daysInMonth,
        defaultDay,
        email: ctx.email,
        role: ctx.isAdmin ? 'admin' : 'store',
        canViewVariance: ctx.isAdmin,
        intitoTypes: SORA_CONFIG.INTITO_TYPES,
        wasteCategories: SORA_CONFIG.WASTE_CATEGORIES,
        wasteRemarks: SORA_CONFIG.WASTE_REMARKS,
        dailyCategories: SORA_CONFIG.DAILY_CATEGORIES
      },
      masterItems: buildMasterItems(id),
      dropdowns: buildDropdowns(id),
      dashboard: handlers.getDashboardSummary(id, d),
      tito: handlers.getInTitoAll(id),
      waste: handlers.getWasteAll(id),
      proses: handlers.getProsesAll(id),
      dailyMatrix: handlers.getDailySOMatrix(id, wb.daysInMonth),
      kitchenMatrix: handlers.getKitchenSOMatrix(id, wb.daysInMonth)
    };
  },

  getDailySOMatrix(fileId, totalDays) {
    const { wb } = getWorkbook(fileId);
    const count = Math.min(wb.daysInMonth, Math.max(1, parseInt(totalDays, 10) || wb.daysInMonth));
    const days = Array.from({ length: count }, (_, i) => i + 1);
    const catSet = new Set();
    const catMeta = {};

    const items = wb.dailyItems.map((it) => {
      catSet.add(it.category);
      if (!catMeta[it.category]) {
        catMeta[it.category] = { label1: it.label1 || 'UTUH', label2: it.label2 || 'POTONG' };
      }
      const byDay = {};
      for (const d of days) {
        const entry = wb.dailyEntries.get(d)?.get(it.row);
        byDay[d] = {
          u: entry ? (entry.akhirUtuh ?? '') : '',
          p: it.potongDisabled ? '' : (entry ? (entry.akhirPotong ?? '') : ''),
          n: entry ? (entry.note ?? '') : ''
        };
      }
      return {
        row: it.row,
        sku: it.sku,
        name: it.name,
        category: it.category,
        label1: it.label1 || 'UTUH',
        label2: it.label2 || 'POTONG',
        uomUtuh: it.uomUtuh,
        uomPotong: it.potongDisabled ? '-' : it.uomPotong,
        awalUtuh: it.awalUtuh,
        awalPotong: it.awalPotong,
        potongDisabled: it.potongDisabled,
        days: byDay
      };
    });

    return { days, categories: Array.from(catSet), catMeta, items };
  },

  getDailySO(fileId, day) {
    const { wb } = getWorkbook(fileId);
    const matrix = handlers.getDailySOMatrix(fileId, wb.daysInMonth);
    const d = safeDay(day, wb.daysInMonth);
    return {
      day: d,
      colUtuh: 11 + (d - 1) * 3,
      categories: matrix.categories,
      items: matrix.items.map((it) => ({
        row: it.row, sku: it.sku, name: it.name, category: it.category,
        uomUtuh: it.uomUtuh, uomPotong: it.uomPotong,
        awalUtuh: it.awalUtuh, awalPotong: it.awalPotong,
        akhirUtuh: it.days[d]?.u ?? '', akhirPotong: it.days[d]?.p ?? '',
        potongDisabled: it.potongDisabled, note: it.days[d]?.n ?? ''
      }))
    };
  },

  saveDailySOChanges(fileId, changes) {
    const { ctx, wb } = getWorkbook(fileId);
    if (!Array.isArray(changes)) throw new Error('Perubahan Daily SO tidak valid.');
    let count = 0;

    for (const c of changes) {
      const d = safeDay(c?.day, wb.daysInMonth);
      const r = parseInt(c?.row, 10);
      if (!r || r < 4) continue;
      if (!wb.dailyEntries.has(d)) wb.dailyEntries.set(d, new Map());
      const dayMap = wb.dailyEntries.get(d);
      const prev = dayMap.get(r) || {};
      dayMap.set(r, {
        akhirUtuh: cleanNum(c.akhirUtuh),
        akhirPotong: c.potongDisabled ? '' : cleanNum(c.akhirPotong),
        note: prev.note ?? ''
      });
      count++;
    }

    invalidateCache(fileId);
    logActivity('DAILY_SO', 'SAVE', fileId, ctx.storeName, { count });
    return { ok: true, count };
  },

  saveDailySO(fileId, day, rows) {
    return handlers.saveDailySOChanges(fileId, (Array.isArray(rows) ? rows : []).map((it) => ({ ...it, day })));
  },

  getKitchenSOMatrix(fileId, totalDays) {
    const { wb } = getWorkbook(fileId);
    const count = Math.min(wb.daysInMonth, Math.max(1, parseInt(totalDays, 10) || wb.daysInMonth));
    const days = Array.from({ length: count }, (_, i) => i + 1);

    const items = wb.kitchenItems.map((it) => {
      const byDay = {};
      for (const d of days) {
        const entry = wb.kitchenEntries.get(d)?.get(it.row);
        byDay[d] = { val: entry ? (entry.endingStock ?? '') : '', n: entry ? (entry.note ?? '') : '' };
      }
      return { row: it.row, sku: it.sku, name: it.name, uom: it.uom, begStock: it.begStock, totalIn: it.totalIn, days: byDay };
    });

    return { days, items };
  },

  getKitchenSO(fileId, day) {
    const { wb } = getWorkbook(fileId);
    const matrix = handlers.getKitchenSOMatrix(fileId, wb.daysInMonth);
    const d = safeDay(day, wb.daysInMonth);
    return {
      day: d,
      items: matrix.items.map((it) => ({
        row: it.row, sku: it.sku, name: it.name, uom: it.uom,
        begStock: it.begStock, totalIn: it.totalIn,
        endingStock: it.days[d]?.val ?? '', note: it.days[d]?.n ?? ''
      }))
    };
  },

  saveKitchenSOChanges(fileId, changes) {
    const { ctx, wb } = getWorkbook(fileId);
    if (!Array.isArray(changes)) throw new Error('Perubahan Kitchen SO tidak valid.');
    let count = 0;

    for (const c of changes) {
      const d = safeDay(c?.day, wb.daysInMonth);
      const r = parseInt(c?.row, 10);
      if (!r || r < 5) continue;
      if (!wb.kitchenEntries.has(d)) wb.kitchenEntries.set(d, new Map());
      const dayMap = wb.kitchenEntries.get(d);
      const prev = dayMap.get(r) || {};
      dayMap.set(r, { endingStock: cleanNum(c.endingStock), note: prev.note ?? '' });
      count++;
    }

    invalidateCache(fileId);
    logActivity('KITCHEN_SO', 'SAVE', fileId, ctx.storeName, { count });
    return { ok: true, count };
  },

  saveKitchenSO(fileId, day, rows) {
    return handlers.saveKitchenSOChanges(fileId, (Array.isArray(rows) ? rows : []).map((it) => ({ ...it, day })));
  },

  getInTitoAll(fileId) {
    const { wb } = getWorkbook(fileId);
    return [...wb.titoRows].sort((a, b) => (b.date - a.date) || (b.row - a.row));
  },

  getInTito(fileId, day) {
    const all = handlers.getInTitoAll(fileId);
    if (!day) return all;
    return all.filter((r) => r.date === safeDay(day, 31));
  },

  saveInTitoTransaction(fileId, payload) {
    const { ctx, wb } = getWorkbook(fileId);
    const p = payload || {};
    const kategori = String(p.kategori || '').trim();
    const store = String(p.store || '').trim();
    const date = safeDay(p.date, wb.daysInMonth);
    const link = sanitizeUrl(p.link);

    if (p.link && !link) throw new Error('Link bukti harus menggunakan URL http:// atau https://.');
    if (!SORA_CONFIG.INTITO_TYPES.includes(kategori)) throw new Error('Jenis transaksi tidak valid.');
    if (!store) throw new Error('Store / Supplier wajib dipilih.');

    const rawItems = Array.isArray(p.items) ? p.items : [{ item: p.item, uom: p.uom, qty: p.qty }];
    if (!rawItems.length) throw new Error('Minimal satu item wajib ditambahkan.');

    const masterMap = new Map(buildMasterItems(fileId).map((m) => [m.name.toLowerCase(), m]));
    const normalizedItems = rawItems.map((it, idx) => {
      const itemName = String(it?.item || '').trim();
      const qty = cleanNum(it?.qty);
      if (!itemName) throw new Error(`Baris item #${idx + 1} belum dipilih.`);
      if (qty === '' || qty <= 0) throw new Error(`Quantity baris #${idx + 1} harus lebih dari 0.`);
      const found = masterMap.get(itemName.toLowerCase());
      return { item: itemName, uom: found ? found.uom : String(it?.uom || '').trim(), qty };
    });

    const existingTxId = String(p.txId || '').trim();
    const isEdit = Boolean(existingTxId);
    const txId = isEdit ? existingTxId : `TX-${date}-${Date.now().toString(36).toUpperCase()}`;

    let preservedIndicator = '';
    let preservedNote = '';
    if (isEdit) {
      const existing = wb.titoRows.filter((r) => r.txId === existingTxId || `ROW-${r.row}` === existingTxId);
      if (existing.length) {
        preservedIndicator = existing[0].indicator || '';
        preservedNote = existing[0].note || '';
      }
      wb.titoRows = wb.titoRows.filter((r) => r.txId !== existingTxId && `ROW-${r.row}` !== existingTxId);
    }

    const newRows = normalizedItems.map((it) => ({
      row: wb.nextRow.tito++,
      txId, date, kategori, store,
      item: it.item, uom: it.uom, qty: it.qty, link,
      indicator: preservedIndicator, note: preservedNote
    }));
    wb.titoRows.push(...newRows);

    invalidateCache(fileId);
    logActivity('INTITO', isEdit ? 'EDIT' : 'ADD', fileId, ctx.storeName, { txId, kategori, store, date, count: newRows.length });
    return { ok: true, txId, rows: handlers.getInTitoAll(fileId) };
  },

  saveInTito(fileId, payload) {
    return handlers.saveInTitoTransaction(fileId, payload);
  },

  deleteInTitoTransaction(fileId, target) {
    const { ctx, wb } = getWorkbook(fileId);
    const txId = target?.txId ? String(target.txId).trim() : '';
    const rowNum = target?.row ? parseInt(target.row, 10) : 0;
    const before = wb.titoRows.length;

    if (txId) wb.titoRows = wb.titoRows.filter((r) => r.txId !== txId && `ROW-${r.row}` !== txId);
    else if (rowNum >= 2) wb.titoRows = wb.titoRows.filter((r) => r.row !== rowNum);

    invalidateCache(fileId);
    logActivity('INTITO', 'DELETE', fileId, ctx.storeName, { txId, rowNum, deleted: before - wb.titoRows.length });
    return { ok: true, deleted: before - wb.titoRows.length, rows: handlers.getInTitoAll(fileId) };
  },

  getWasteAll(fileId) {
    const { wb } = getWorkbook(fileId);
    return [...wb.wasteRows].sort((a, b) => (b.date - a.date) || (b.row - a.row));
  },

  getWaste(fileId, day) {
    const all = handlers.getWasteAll(fileId);
    if (!day) return all;
    return all.filter((r) => r.date === safeDay(day, 31));
  },

  saveWaste(fileId, payload) {
    const { ctx, wb } = getWorkbook(fileId);
    const p = payload || {};
    const date = safeDay(p.date, wb.daysInMonth);
    const kategori = String(p.kategori || '').trim();
    const item = String(p.item || '').trim();
    const qty = cleanNum(p.qty);
    const evidence = sanitizeUrl(p.evidence);
    const remark = String(p.remark || '').trim();

    if (!kategori) throw new Error('Kategori waste wajib dipilih.');
    if (!item) throw new Error('Nama item wajib dipilih.');
    if (qty === '' || qty <= 0) throw new Error('Quantity wajib lebih dari 0.');
    if (p.evidence && !evidence) throw new Error('Link evidence harus menggunakan URL http:// atau https://.');

    const found = buildMasterItems(fileId).find((m) => m.name.toLowerCase() === item.toLowerCase());
    const uom = found ? found.uom : String(p.uom || '').trim();

    const rowNum = parseInt(p.row, 10);
    if (!Number.isNaN(rowNum) && rowNum >= 2) {
      const idx = wb.wasteRows.findIndex((r) => r.row === rowNum);
      if (idx !== -1) {
        wb.wasteRows[idx] = { ...wb.wasteRows[idx], date, kategori, item, uom, qty, evidence, remark };
        invalidateCache(fileId);
        logActivity('WASTE', 'EDIT', fileId, ctx.storeName, { row: rowNum, date, item, qty });
        return { ok: true, row: rowNum, rows: handlers.getWasteAll(fileId) };
      }
    }

    const newRow = wb.nextRow.waste++;
    wb.wasteRows.push({ row: newRow, date, kategori, item, uom, qty, evidence, indicator: '', remark, note: '' });
    invalidateCache(fileId);
    logActivity('WASTE', 'ADD', fileId, ctx.storeName, { row: newRow, date, item, qty });
    return { ok: true, row: newRow, rows: handlers.getWasteAll(fileId) };
  },

  deleteWaste(fileId, rowNum) {
    const { ctx, wb } = getWorkbook(fileId);
    const r = parseInt(rowNum, 10);
    if (Number.isNaN(r) || r < 2) throw new Error('Baris tidak valid.');
    wb.wasteRows = wb.wasteRows.filter((item) => item.row !== r);
    invalidateCache(fileId);
    logActivity('WASTE', 'DELETE', fileId, ctx.storeName, { row: r });
    return { ok: true, rows: handlers.getWasteAll(fileId) };
  },

  getProsesAll(fileId) {
    const { wb } = getWorkbook(fileId);
    return [...wb.prosesRows].sort((a, b) => (b.date - a.date) || (b.row - a.row));
  },

  getProses(fileId, day) {
    const all = handlers.getProsesAll(fileId);
    if (!day) return all;
    return all.filter((r) => r.date === safeDay(day, 31));
  },

  saveProses(fileId, payload) {
    const { ctx, wb } = getWorkbook(fileId);
    const p = payload || {};
    const date = safeDay(p.date, wb.daysInMonth);
    const kategori = String(p.kategori || '').trim();
    const item = String(p.item || '').trim();
    const found = buildMasterItems(fileId).find((m) => m.name.toLowerCase() === item.toLowerCase());
    const uom = String(p.uom || (found ? found.uom : '')).trim();
    const processQty = cleanNum(p.processQty);
    const uomHasil = String(p.uomHasil || '').trim();
    const hasilQty = cleanNum(p.hasilQty);

    if (!kategori) throw new Error('Kategori proses wajib dipilih.');
    if (!item) throw new Error('Item bahan wajib dipilih.');
    if (processQty === '' || processQty <= 0) throw new Error('Process Qty wajib lebih dari 0.');
    if (hasilQty === '' || hasilQty < 0) throw new Error('Hasil Qty tidak valid.');

    const rowNum = parseInt(p.row, 10);
    if (!Number.isNaN(rowNum) && rowNum >= 2) {
      const idx = wb.prosesRows.findIndex((r) => r.row === rowNum);
      if (idx !== -1) {
        wb.prosesRows[idx] = { ...wb.prosesRows[idx], date, kategori, item, uom, processQty, uomHasil, hasilQty };
        invalidateCache(fileId);
        logActivity('PROSES', 'EDIT', fileId, ctx.storeName, { row: rowNum, date, item, processQty, hasilQty });
        return { ok: true, row: rowNum, rows: handlers.getProsesAll(fileId) };
      }
    }

    const newRow = wb.nextRow.proses++;
    wb.prosesRows.push({ row: newRow, date, kategori, item, uom, processQty, uomHasil, hasilQty, indicator: '', note: '' });
    invalidateCache(fileId);
    logActivity('PROSES', 'ADD', fileId, ctx.storeName, { row: newRow, date, item, processQty, hasilQty });
    return { ok: true, row: newRow, rows: handlers.getProsesAll(fileId) };
  },

  deleteProses(fileId, rowNum) {
    const { ctx, wb } = getWorkbook(fileId);
    const r = parseInt(rowNum, 10);
    if (Number.isNaN(r) || r < 2) throw new Error('Baris tidak valid.');
    wb.prosesRows = wb.prosesRows.filter((item) => item.row !== r);
    invalidateCache(fileId);
    logActivity('PROSES', 'DELETE', fileId, ctx.storeName, { row: r });
    return { ok: true, rows: handlers.getProsesAll(fileId) };
  },

  deleteLogRow(fileId, sheetType, rowNum) {
    if (sheetType === 'tito') return handlers.deleteInTitoTransaction(fileId, { row: rowNum });
    if (sheetType === 'waste') return handlers.deleteWaste(fileId, rowNum);
    if (sheetType === 'proses') return handlers.deleteProses(fileId, rowNum);
    throw new Error('Tipe log tidak valid.');
  }
};

/* ===========================
 * REAL LOCAL SAMPLE EVIDENCE IMAGES (PREVENTS BROKEN IMGUR 404 IN PREVIEW)
 * =========================== */

app.get('/api/evidence-sample/:kind', (req, res) => {
  const kind = req.params.kind === 'waste-photo' ? 'waste-photo' : 'surat-jalan';
  const isWaste = kind === 'waste-photo';
  const bg = isWaste ? '#faf5ff' : '#ecfdf5';
  const accent = isWaste ? '#7e22ce' : '#047857';
  const title = isWaste ? 'FOTO EVIDENCE WASTE' : 'SURAT JALAN / IN-TITO';
  const subtitle = isWaste ? 'Contoh lampiran bukti dokumentasi Waste (Spoilage)' : 'Contoh lampiran bukti penerimaan barang dari Central Kitchen';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
    <rect width="640" height="400" rx="20" fill="${bg}"/>
    <rect x="28" y="28" width="584" height="344" rx="16" fill="#ffffff" stroke="${accent}" stroke-width="2" stroke-dasharray="6 5"/>
    <circle cx="320" cy="118" r="36" fill="${bg}" stroke="${accent}" stroke-width="3"/>
    <text x="320" y="128" font-family="Arial, sans-serif" font-size="30" text-anchor="middle" fill="${accent}">${isWaste ? '!' : '✓'}</text>
    <text x="320" y="196" font-family="Arial, sans-serif" font-size="22" font-weight="bold" text-anchor="middle" fill="#111827">${title}</text>
    <text x="320" y="226" font-family="Arial, sans-serif" font-size="14" text-anchor="middle" fill="#4b5563">${subtitle}</text>
    <rect x="150" y="256" width="340" height="72" rx="12" fill="${bg}"/>
    <text x="320" y="285" font-family="Arial, sans-serif" font-size="13" font-weight="bold" text-anchor="middle" fill="${accent}">SORA — Bukti Contoh Preview</text>
    <text x="320" y="308" font-family="Arial, sans-serif" font-size="12" text-anchor="middle" fill="#6b7280">Link Imgur / Google Drive asli akan tampil langsung di modal ini.</text>
  </svg>`;
  res.type('image/svg+xml').send(svg);
});

/* ===========================
 * FAST HTML RENDERING
 * =========================== */

let cachedHtml = '';
let cachedMtime = 0;

function renderIndexHtml() {
  const indexPath = path.join(__dirname, 'index.html');
  const stylePath = path.join(__dirname, 'Stylesheet.html');
  const idxStat = fs.statSync(indexPath);
  const styStat = fs.existsSync(stylePath) ? fs.statSync(stylePath) : { mtimeMs: 0 };
  const combinedMtime = Math.max(idxStat.mtimeMs, styStat.mtimeMs);

  if (cachedHtml && combinedMtime === cachedMtime) return cachedHtml;

  let html = fs.readFileSync(indexPath, 'utf8');
  const styleContent = fs.existsSync(stylePath) ? fs.readFileSync(stylePath, 'utf8') : '';
  html = html.replace(/<\?!=\s*include\(['"]Stylesheet['"]\);\s*\?>/g, () => styleContent);
  cachedHtml = html;
  cachedMtime = combinedMtime;
  return cachedHtml;
}

app.post('/api/rpc/:method', (req, res) => {
  const method = req.params.method;
  if (!Object.prototype.hasOwnProperty.call(handlers, method)) {
    return res.status(404).json({ error: `Method "${method}" tidak ditemukan.` });
  }
  try {
    const args = Array.isArray(req.body?.args) ? req.body.args : [];
    const result = handlers[method](...args);
    return res.json({ result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    const status = msg.startsWith('Akses ditolak') ? 403 : 400;
    return res.status(status).json({ error: msg });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, app: SORA_CONFIG.APP_NAME });
});

app.get('/', (req, res) => res.type('html').send(renderIndexHtml()));
app.get('/index.html', (req, res) => res.type('html').send(renderIndexHtml()));
app.use((req, res) => res.status(404).type('html').send(renderIndexHtml()));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`${SORA_CONFIG.APP_NAME} running on http://0.0.0.0:${PORT}`);
});
