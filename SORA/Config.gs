/**
 * SORA — Store Operations & Recording Application
 * Config.gs — Pusat konfigurasi folder, spreadsheet, sheet, store, dan cache.
 */

const SORA_CONFIG = {
  APP_NAME: 'SORA — Store Operations & Recording Application',
  APP_SHORT_NAME: 'SORA',
  APP_TAGLINE: 'One Platform. Every Store. Organized Data.',
  TIMEZONE: 'Asia/Jakarta',
  DATE_FORMAT: 'dd/MM/yyyy',
  TIMESTAMP_FORMAT: 'yyyy-MM-dd HH:mm:ss',

  // Root Google Drive folder containing Year -> Month -> Store Data Analysis spreadsheets
  ROOT_FOLDER_ID: '1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB',

  // Optional central Spreadsheet ID for Audit Log & Access Mapping (kosongkan jika tidak dipakai)
  ADMIN_SPREADSHEET_ID: '',

  // Cache TTL (detik) untuk Apps Script CacheService
  CACHE_TTL: {
    YEARS: 1800,
    MONTHS: 1800,
    STORES: 600,
    MASTER_ITEMS: 600
  },

  // Nama sheet aktual di spreadsheet Data Analysis (jangan diubah tanpa audit)
  SHEETS: {
    DAILY_SO: ['Daily - SO', 'Daily SO'],
    KITCHEN_SO: ['Kitchen Supplies - SO', 'Kitchen SO'],
    INTITO: ['In, TITO', 'In TITO'],
    PROSES: ['Process - Management', 'Process Management'],
    WASTE: ['Waste - Management', 'Waste Management'],
    AUDIT_LOG: 'SORA_Audit_Log',
    ACCESS_MAP: 'SORA_Access_Map'
  },

  // Mapping modul aplikasi
  MODULES: {
    dashboard: { label: 'Dashboard', color: 'emerald' },
    tito: { label: 'In / TITO', color: 'emerald' },
    waste: { label: 'Waste', color: 'purple' },
    proses: { label: 'Proses', color: 'emerald' },
    daily: { label: 'Daily SO', color: 'emerald' },
    kitchen: { label: 'Kitchen SO', color: 'amber' }
  },

  // Daftar email Admin (akses penuh termasuk Variance & Penyusutan)
  ADMIN_EMAILS: [],

  // Opsional: mapping email -> daftar nama store yang diizinkan (lowercase)
  // Jika kosong, fallback menggunakan pengecekan izin EDIT/OWNER Google Drive.
  STORE_ACCESS_MAP: {},

  // Alias nama bulan untuk parsing folder
  MONTH_ALIASES: [
    { num: 1,  name: 'Januari',   keys: ['januari', 'january', 'jan'], days: 31 },
    { num: 2,  name: 'Februari',  keys: ['februari', 'february', 'feb', 'pebruari'], days: 28 },
    { num: 3,  name: 'Maret',     keys: ['maret', 'march', 'mar'], days: 31 },
    { num: 4,  name: 'April',     keys: ['april', 'apr'], days: 30 },
    { num: 5,  name: 'Mei',       keys: ['mei', 'may'], days: 31 },
    { num: 6,  name: 'Juni',      keys: ['juni', 'june', 'jun'], days: 30 },
    { num: 7,  name: 'Juli',      keys: ['juli', 'july', 'jul'], days: 31 },
    { num: 8,  name: 'Agustus',   keys: ['agustus', 'august', 'aug', 'ags', 'agst'], days: 31 },
    { num: 9,  name: 'September', keys: ['september', 'sept', 'sep'], days: 30 },
    { num: 10, name: 'Oktober',   keys: ['oktober', 'october', 'okt', 'oct'], days: 31 },
    { num: 11, name: 'November',  keys: ['november', 'nov', 'nopember'], days: 30 },
    { num: 12, name: 'Desember',  keys: ['desember', 'december', 'des', 'dec'], days: 31 }
  ],

  // Pemetaan kategori dan kolom standar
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

  // Urutan kategori asli sheet Daily - SO
  DAILY_CATEGORIES: [
    'BUAH FRESH',
    'BUAH FROZEN',
    'BUAH PERAS',
    'PEMANIS',
    'CEMILAN',
    'BAHAN BAKU',
    'PROSES',
    'PENUNJANG'
  ]
};

function getDefaultOperationalDay_(maxDay) {
  const todayStr = Utilities.formatDate(new Date(), SORA_CONFIG.TIMEZONE, 'd');
  const today = parseInt(todayStr, 10) || 1;
  const target = Math.max(1, today - 1);
  return maxDay ? Math.min(target, maxDay) : target;
}

function getDaysInPeriod_(yearStr, monthNum) {
  const y = parseInt(yearStr, 10) || new Date().getFullYear();
  const m = parseInt(monthNum, 10) || (new Date().getMonth() + 1);
  return new Date(y, m, 0).getDate();
}

function getJakartaNow_() {
  return Utilities.formatDate(new Date(), SORA_CONFIG.TIMEZONE, SORA_CONFIG.TIMESTAMP_FORMAT);
}

function getRootFolder_() {
  return DriveApp.getFolderById(SORA_CONFIG.ROOT_FOLDER_ID);
}

function getYearFolder_(yearFolderId) {
  return DriveApp.getFolderById(String(yearFolderId || '').trim());
}

function getMonthFolder_(monthFolderId) {
  return DriveApp.getFolderById(String(monthFolderId || '').trim());
}

function openStoreSS_(fileId) {
  return SpreadsheetApp.openById(String(fileId || '').trim());
}
