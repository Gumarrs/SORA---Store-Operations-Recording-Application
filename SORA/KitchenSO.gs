/**
 * SORA — Store Operations & Recording Application
 * KitchenSO.gs — Kitchen Supplies Stock Opname (seluruh tanggal + batch read/write + dirty cells).
 */

function getKitchenSOMatrix(fileId, totalDays) {
  assertStoreAccess_(fileId);
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.KITCHEN_SO);
  if (!sh) throw new Error('Sheet "Kitchen Supplies - SO" tidak ditemukan.');

  const lastRow = sh.getLastRow();
  if (lastRow < 5) return { days: [], items: [] };

  const daysCount = Math.min(31, Math.max(1, parseInt(totalDays, 10) || 31));
  const lastColNeeded = 8 + (daysCount - 1) * 3;
  const maxCol = Math.min(lastColNeeded, sh.getLastColumn());

  // Single batch read across all rows and all dates
  const allVals = sh.getRange(5, 1, lastRow - 4, maxCol).getValues();
  const allNotes = sh.getRange(5, 1, lastRow - 4, maxCol).getNotes();

  const days = [];
  for (let d = 1; d <= daysCount; d++) {
    const colIdx = 7 + (d - 1) * 3; // 0-based index for H=8
    if (colIdx < maxCol) days.push(d);
  }

  const items = [];
  for (let i = 0; i < allVals.length; i++) {
    const sku = String(allVals[i][0] || '').trim();
    const name = String(allVals[i][1] || '').trim();
    if (!sku || !name || sku.toUpperCase() === 'SKU') continue;

    const byDay = {};
    for (const d of days) {
      const colIdx = 7 + (d - 1) * 3;
      byDay[d] = {
        val: allVals[i][colIdx],
        n: String(allNotes[i][colIdx] || '').trim()
      };
    }

    items.push({
      row: i + 5,
      sku,
      name,
      uom: String(allVals[i][2] || '').trim(),
      begStock: allVals[i][4] !== '' ? allVals[i][4] : 0,
      totalIn: allVals[i][5] !== '' ? allVals[i][5] : 0,
      days: byDay
    });
  }

  return { days, items };
}

function getKitchenSO(fileId, day) {
  const matrix = getKitchenSOMatrix(fileId, 31);
  const d = safeDay_(day, 31);
  return {
    day: d,
    items: matrix.items.map(it => ({
      row: it.row,
      sku: it.sku,
      name: it.name,
      uom: it.uom,
      begStock: it.begStock,
      totalIn: it.totalIn,
      endingStock: it.days[d] ? it.days[d].val : '',
      note: it.days[d] ? it.days[d].n : ''
    }))
  };
}

function saveKitchenSOChanges(fileId, changes) {
  const ctx = assertStoreAccess_(fileId);
  if (!Array.isArray(changes) || !changes.length) return { ok: true, count: 0 };

  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.KITCHEN_SO);
  if (!sh) throw new Error('Sheet "Kitchen Supplies - SO" tidak ditemukan.');

  let updatedCount = 0;
  changes.forEach(c => {
    const d = safeDay_(c.day, 31);
    const r = parseInt(c.row, 10);
    if (!r || r < 5) return;
    const colEnd = 8 + (d - 1) * 3;
    const v = cleanNum_(c.endingStock);
    sh.getRange(r, colEnd).setValue(v === '' ? '' : v);
    updatedCount++;
  });

  invalidateStoreCache_(fileId);
  logActivity_('KITCHEN_SO', 'SAVE', fileId, ctx.storeName, { count: updatedCount });
  return { ok: true, count: updatedCount };
}

function saveKitchenSO(fileId, day, rows) {
  const d = safeDay_(day, 31);
  const changes = (rows || []).map(it => ({
    day: d,
    row: it.row,
    endingStock: it.endingStock
  }));
  return saveKitchenSOChanges(fileId, changes);
}
