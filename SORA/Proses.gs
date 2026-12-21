/**
 * SORA — Store Operations & Recording Application
 * Proses.gs — Manajemen Proses Pengolahan Bahan (presisi asli disimpan, tampilan dibulatkan maks 3 desimal).
 */

function getProsesAll(fileId) {
  assertStoreAccess_(fileId);
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.PROSES);
  if (!sh || sh.getLastRow() < 2) return [];

  const lastRow = sh.getLastRow();
  const vals = sh.getRange(2, 1, lastRow - 1, 8).getValues();
  const notes = sh.getRange(2, 1, lastRow - 1, 8).getNotes();

  const rows = [];
  for (let i = 0; i < vals.length; i++) {
    const dayVal = parseInt(vals[i][0], 10);
    const item = String(vals[i][2] || '').trim();
    if (isNaN(dayVal) && !item) continue;
    const rowNotes = notes[i].map(n => String(n || '').trim()).filter(Boolean).join(' | ');
    rows.push({
      row: i + 2,
      date: isNaN(dayVal) ? 1 : dayVal,
      kategori: String(vals[i][1] || '').trim(),
      item,
      uom: String(vals[i][3] || '').trim(),
      processQty: vals[i][4],
      uomHasil: String(vals[i][5] || '').trim(),
      hasilQty: vals[i][6],
      indicator: String(vals[i][7] || '').trim(),
      note: rowNotes
    });
  }

  rows.sort((a, b) => (b.date - a.date) || (b.row - a.row));
  return rows;
}

function getProses(fileId, day) {
  const all = getProsesAll(fileId);
  if (!day) return all;
  const d = safeDay_(day, 31);
  return all.filter(r => r.date === d);
}

function saveProses(fileId, payload) {
  const ctx = assertStoreAccess_(fileId);
  const p = payload || {};
  const date = safeDay_(p.date, 31);
  const kategori = String(p.kategori || '').trim();
  const item = String(p.item || '').trim();
  const uom = String(p.uom || '').trim();
  const processQty = cleanNum_(p.processQty);
  const uomHasil = String(p.uomHasil || '').trim();
  const hasilQty = cleanNum_(p.hasilQty);

  if (!item) throw new Error('Item bahan wajib diisi.');
  if (processQty === '' || processQty <= 0) throw new Error('Process Qty wajib lebih dari 0.');
  if (hasilQty === '' || hasilQty < 0) throw new Error('Hasil Qty tidak valid.');

  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.PROSES);
  if (!sh) throw new Error('Sheet "Process - Management" tidak ditemukan.');

  const rowNum = parseInt(p.row, 10);
  const isEdit = !isNaN(rowNum) && rowNum >= 2;
  const targetRow = isEdit ? rowNum : (sh.getLastRow() + 1);

  // Simpan nilai presisi penuh tanpa pembulatan
  sh.getRange(targetRow, 1, 1, 7).setValues([[date, kategori, item, uom, processQty, uomHasil, hasilQty]]);

  invalidateStoreCache_(fileId);
  logActivity_('PROSES', isEdit ? 'EDIT' : 'ADD', fileId, ctx.storeName, { row: targetRow, date, item, processQty, hasilQty });
  return { ok: true, row: targetRow };
}

function deleteProses(fileId, rowNum) {
  const ctx = assertStoreAccess_(fileId);
  const r = parseInt(rowNum, 10);
  if (isNaN(r) || r < 2) throw new Error('Baris tidak valid.');

  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.PROSES);
  if (sh) sh.deleteRow(r);

  invalidateStoreCache_(fileId);
  logActivity_('PROSES', 'DELETE', fileId, ctx.storeName, { row: r });
  return { ok: true };
}
