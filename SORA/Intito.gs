/**
 * SORA — Store Operations & Recording Application
 * Intito.gs — Manajemen In / Transfer IN / Transfer OUT (multi-item transaksi).
 */

function getInTitoAll(fileId) {
  assertStoreAccess_(fileId);
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.INTITO);
  if (!sh || sh.getLastRow() < 2) return [];

  const lastRow = sh.getLastRow();
  const maxCol = Math.max(9, sh.getLastColumn());
  const vals = sh.getRange(2, 1, lastRow - 1, Math.min(maxCol, 9)).getValues();
  const notes = sh.getRange(2, 1, lastRow - 1, 8).getNotes();

  const rows = [];
  for (let i = 0; i < vals.length; i++) {
    const dayVal = parseInt(vals[i][0], 10);
    const item = String(vals[i][3] || '').trim();
    if (isNaN(dayVal) && !item) continue;
    const rowNotes = notes[i].map(n => String(n || '').trim()).filter(Boolean).join(' | ');
    const txId = vals[i][8] ? String(vals[i][8]).trim() : '';
    rows.push({
      row: i + 2,
      txId: txId || ('ROW-' + (i + 2)),
      date: isNaN(dayVal) ? 1 : dayVal,
      kategori: String(vals[i][1] || '').trim(),
      store: String(vals[i][2] || '').trim(),
      item,
      uom: String(vals[i][4] || '').trim(),
      qty: vals[i][5],
      link: String(vals[i][6] || '').trim(),
      indicator: String(vals[i][7] || '').trim(),
      note: rowNotes
    });
  }

  rows.sort((a, b) => (b.date - a.date) || (b.row - a.row));
  return rows;
}

function getInTito(fileId, day) {
  const all = getInTitoAll(fileId);
  if (!day) return all;
  const d = safeDay_(day, 31);
  return all.filter(r => r.date === d);
}

function saveInTitoTransaction(fileId, payload) {
  const ctx = assertStoreAccess_(fileId);
  const p = payload || {};
  const kategori = String(p.kategori || '').trim();
  const store = String(p.store || '').trim();
  const date = safeDay_(p.date, 31);
  const link = sanitizeUrl_(p.link);
  if (p.link && !link) throw new Error('Link bukti harus menggunakan URL http:// atau https://.');
  if (!SORA_CONFIG.INTITO_TYPES.includes(kategori)) throw new Error('Jenis transaksi tidak valid.');
  if (!store) throw new Error('Store / Supplier wajib diisi.');

  const items = Array.isArray(p.items) ? p.items : [{
    item: p.item, uom: p.uom, qty: p.qty
  }];
  if (!items.length) throw new Error('Minimal satu item wajib diisi.');

  const master = getMasterItems(fileId);
  const masterMap = {};
  master.forEach(m => { masterMap[m.name.toLowerCase()] = m; });

  const normalizedItems = items.map((it, idx) => {
    const name = String(it.item || '').trim();
    const qty = cleanNum_(it.qty);
    if (!name) throw new Error('Baris item #' + (idx + 1) + ' belum dipilih.');
    if (qty === '' || qty <= 0) throw new Error('Quantity baris #' + (idx + 1) + ' harus lebih dari 0.');
    const found = masterMap[name.toLowerCase()];
    const uom = found ? found.uom : String(it.uom || '').trim();
    return { item: name, uom, qty };
  });

  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.INTITO);
  if (!sh) throw new Error('Sheet "In, TITO" tidak ditemukan.');

  const existingTxId = String(p.txId || '').trim();
  const isEdit = !!existingTxId;
  const txId = isEdit ? existingTxId : ('TX-' + date + '-' + Date.now().toString(36).toUpperCase());

  if (isEdit) {
    const lastRow = sh.getLastRow();
    const matchedRows = [];
    if (lastRow >= 2) {
      const txCols = sh.getRange(2, 9, lastRow - 1, 1).getValues();
      for (let i = 0; i < txCols.length; i++) {
        const cellTx = String(txCols[i][0] || '').trim();
        const fallbackTx = 'ROW-' + (i + 2);
        if (cellTx === existingTxId || (!cellTx && fallbackTx === existingTxId)) {
          matchedRows.push(i + 2);
        }
      }
    }
    // Delete old rows bottom-up and append updated batch cleanly
    for (let i = matchedRows.length - 1; i >= 0; i--) {
      sh.deleteRow(matchedRows[i]);
    }
  }

  const startRow = sh.getLastRow() + 1;
  const batchValues = normalizedItems.map(it => [date, kategori, store, it.item, it.uom, it.qty, link]);
  sh.getRange(startRow, 1, batchValues.length, 7).setValues(batchValues);
  sh.getRange(startRow, 9, batchValues.length, 1).setValues(normalizedItems.map(() => [txId]));

  invalidateStoreCache_(fileId);
  logActivity_('INTITO', isEdit ? 'EDIT' : 'ADD', fileId, ctx.storeName, { txId, kategori, store, date, count: normalizedItems.length });
  return { ok: true, txId, count: normalizedItems.length };
}

function saveInTito(fileId, payload) {
  return saveInTitoTransaction(fileId, payload);
}

function deleteInTitoTransaction(fileId, target) {
  const ctx = assertStoreAccess_(fileId);
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.INTITO);
  if (!sh || sh.getLastRow() < 2) return { ok: true, deleted: 0 };

  const txId = target && target.txId ? String(target.txId).trim() : '';
  const rowNum = target && target.row ? parseInt(target.row, 10) : 0;
  let deleted = 0;

  if (txId) {
    const lastRow = sh.getLastRow();
    const txCols = sh.getRange(2, 9, lastRow - 1, 1).getValues();
    const matched = [];
    for (let i = 0; i < txCols.length; i++) {
      const cellTx = String(txCols[i][0] || '').trim();
      if (cellTx === txId || (!cellTx && ('ROW-' + (i + 2)) === txId)) {
        matched.push(i + 2);
      }
    }
    for (let i = matched.length - 1; i >= 0; i--) {
      sh.deleteRow(matched[i]);
      deleted++;
    }
  } else if (rowNum >= 2) {
    sh.deleteRow(rowNum);
    deleted = 1;
  }

  invalidateStoreCache_(fileId);
  logActivity_('INTITO', 'DELETE', fileId, ctx.storeName, { txId, rowNum, deleted });
  return { ok: true, deleted };
}
