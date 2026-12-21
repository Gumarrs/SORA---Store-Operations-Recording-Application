/**
 * SORA — Store Operations & Recording Application
 * Waste.gs — Manajemen Waste (CRUD + dynamic item & UOM + batch read semua tanggal).
 */

function getWasteAll(fileId) {
  assertStoreAccess_(fileId);
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.WASTE);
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
      qty: vals[i][4],
      evidence: String(vals[i][5] || '').trim(),
      indicator: String(vals[i][6] || '').trim(),
      remark: String(vals[i][7] || '').trim(),
      note: rowNotes
    });
  }

  rows.sort((a, b) => (b.date - a.date) || (b.row - a.row));
  return rows;
}

function getWaste(fileId, day) {
  const all = getWasteAll(fileId);
  if (!day) return all;
  const d = safeDay_(day, 31);
  return all.filter(r => r.date === d);
}

function saveWaste(fileId, payload) {
  const ctx = assertStoreAccess_(fileId);
  const p = payload || {};
  const date = safeDay_(p.date, 31);
  const kategori = String(p.kategori || '').trim();
  const item = String(p.item || '').trim();
  const qty = cleanNum_(p.qty);
  const evidence = sanitizeUrl_(p.evidence);
  const remark = String(p.remark || '').trim();

  if (!item) throw new Error('Nama item wajib dipilih.');
  if (qty === '' || qty <= 0) throw new Error('Quantity wajib lebih dari 0.');
  if (p.evidence && !evidence) throw new Error('Link evidence harus menggunakan URL http:// atau https://.');

  const master = getMasterItems(fileId);
  const found = master.find(m => m.name.toLowerCase() === item.toLowerCase());
  const uom = found ? found.uom : String(p.uom || '').trim();

  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.WASTE);
  if (!sh) throw new Error('Sheet "Waste - Management" tidak ditemukan.');

  const rowNum = parseInt(p.row, 10);
  const isEdit = !isNaN(rowNum) && rowNum >= 2;
  const targetRow = isEdit ? rowNum : (sh.getLastRow() + 1);

  // Preserve Col G (indicator/formula) untouched
  sh.getRange(targetRow, 1, 1, 6).setValues([[date, kategori, item, uom, qty, evidence]]);
  sh.getRange(targetRow, 8).setValue(remark);

  invalidateStoreCache_(fileId);
  logActivity_('WASTE', isEdit ? 'EDIT' : 'ADD', fileId, ctx.storeName, { row: targetRow, date, item, qty, uom, kategori });
  return { ok: true, row: targetRow };
}

function deleteWaste(fileId, rowNum) {
  const ctx = assertStoreAccess_(fileId);
  const r = parseInt(rowNum, 10);
  if (isNaN(r) || r < 2) throw new Error('Baris tidak valid.');

  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.WASTE);
  if (sh) sh.deleteRow(r);

  invalidateStoreCache_(fileId);
  logActivity_('WASTE', 'DELETE', fileId, ctx.storeName, { row: r });
  return { ok: true };
}
