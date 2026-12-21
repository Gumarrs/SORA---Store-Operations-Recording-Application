/**
 * SORA — Store Operations & Recording Application
 * DailySO.gs — Daily Stock Opname (seluruh tanggal + batch read/write + dirty cells).
 */

function getDailySOMatrix(fileId, totalDays) {
  assertStoreAccess_(fileId);
  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.DAILY_SO);
  if (!sh) throw new Error('Sheet "Daily - SO" tidak ditemukan.');

  const lastRow = sh.getLastRow();
  if (lastRow < 4) return { days: [], categories: [], items: [] };

  const daysCount = Math.min(31, Math.max(1, parseInt(totalDays, 10) || 31));
  const lastColNeeded = 11 + (daysCount - 1) * 3 + 1;
  const maxCol = Math.min(lastColNeeded, sh.getLastColumn());

  // Single batch read for all rows and all dates!
  const allVals = sh.getRange(1, 1, lastRow, maxCol).getValues();
  const allNotes = sh.getRange(1, 1, lastRow, maxCol).getNotes();
  const allBgs = sh.getRange(1, 11, lastRow, Math.max(1, maxCol - 10)).getBackgrounds();

  const days = [];
  for (let d = 1; d <= daysCount; d++) {
    const colIdx = 10 + (d - 1) * 3; // 0-based index for K=11
    if (colIdx < maxCol) days.push(d);
  }

  const items = [];
  const catSet = new Set();
  const catMeta = {};
  let currentCategory = 'BUAH FRESH';
  let subLabel1 = 'UTUH';
  let subLabel2 = 'POTONG';

  for (let r = 1; r < lastRow; r++) {
    const sku = String(allVals[r][1] || '').trim();
    const name = String(allVals[r][2] || '').trim();
    const uomU = String(allVals[r][4] || '').trim();
    const uomP = String(allVals[r][5] || '').trim();

    if (sku.toUpperCase() === 'SKU' && name) {
      currentCategory = name.toUpperCase();
      // Row below category header contains UTUH/POTONG or PACK/OPEN
      if (r + 1 < lastRow) {
        const l1 = String(allVals[r + 1][4] || '').trim().toUpperCase();
        const l2 = String(allVals[r + 1][5] || '').trim().toUpperCase();
        if (l1) subLabel1 = l1;
        if (l2) subLabel2 = l2;
      }
      catMeta[currentCategory] = { label1: subLabel1, label2: subLabel2 };
      continue;
    }
    if (!sku || !name) continue;
    if (sku.toUpperCase() === 'UTUH' || name.toUpperCase() === 'COST DRIVERS') continue;
    if (!catMeta[currentCategory]) catMeta[currentCategory] = { label1: subLabel1, label2: subLabel2 };
    catSet.add(currentCategory);

    const bgIdx = 1; // offset 1 from col 11
    const bgPotong = String((allBgs[r] && allBgs[r][bgIdx]) || '').toLowerCase();
    const isPotongDisabled = uomP === '-' || uomP === '' ||
      ['#980000', '#7f0000', '#800000', '#660000', '#a61c00', '#cc0000'].includes(bgPotong);

    const byDay = {};
    for (const d of days) {
      const colU = 10 + (d - 1) * 3;
      const colP = colU + 1;
      const nU = String(allNotes[r][colU] || '').trim();
      const nP = colP < maxCol ? String(allNotes[r][colP] || '').trim() : '';
      const combinedNote = [nU ? subLabel1 + ': ' + nU : '', nP ? subLabel2 + ': ' + nP : ''].filter(Boolean).join('\n');
      byDay[d] = {
        u: allVals[r][colU],
        p: isPotongDisabled ? '' : (colP < maxCol ? allVals[r][colP] : ''),
        n: combinedNote
      };
    }

    items.push({
      row: r + 1,
      sku,
      name,
      category: currentCategory,
      label1: catMeta[currentCategory].label1,
      label2: catMeta[currentCategory].label2,
      uomUtuh: uomU,
      uomPotong: isPotongDisabled ? '-' : uomP,
      awalUtuh: allVals[r][7] !== '' ? allVals[r][7] : '',
      awalPotong: allVals[r][8] !== '' ? allVals[r][8] : '',
      potongDisabled: isPotongDisabled,
      days: byDay
    });
  }

  return { days, categories: Array.from(catSet), catMeta, items };
}

function getDailySO(fileId, day) {
  const matrix = getDailySOMatrix(fileId, 31);
  const d = safeDay_(day, 31);
  return {
    day: d,
    colUtuh: 11 + (d - 1) * 3,
    categories: matrix.categories,
    items: matrix.items.map(it => ({
      row: it.row,
      sku: it.sku,
      name: it.name,
      category: it.category,
      uomUtuh: it.uomUtuh,
      uomPotong: it.uomPotong,
      awalUtuh: it.awalUtuh,
      awalPotong: it.awalPotong,
      akhirUtuh: it.days[d] ? it.days[d].u : '',
      akhirPotong: it.days[d] ? it.days[d].p : '',
      potongDisabled: it.potongDisabled,
      note: it.days[d] ? it.days[d].n : ''
    }))
  };
}

function saveDailySOChanges(fileId, changes) {
  const ctx = assertStoreAccess_(fileId);
  if (!Array.isArray(changes) || !changes.length) return { ok: true, count: 0 };

  const ss = openStoreSS_(fileId);
  const sh = findSheetByNames_(ss, SORA_CONFIG.SHEETS.DAILY_SO);
  if (!sh) throw new Error('Sheet "Daily - SO" tidak ditemukan.');

  // Group edits by day & row to reduce RPC writes
  const rangesByDay = {};
  changes.forEach(c => {
    const d = safeDay_(c.day, 31);
    const r = parseInt(c.row, 10);
    if (!r || r < 4) return;
    if (!rangesByDay[d]) rangesByDay[d] = [];
    rangesByDay[d].push({ row: r, u: cleanNum_(c.akhirUtuh), p: cleanNum_(c.akhirPotong), potongDisabled: !!c.potongDisabled });
  });

  let updatedCount = 0;
  Object.keys(rangesByDay).forEach(dayKey => {
    const d = parseInt(dayKey, 10);
    const colUtuh = 11 + (d - 1) * 3;
    rangesByDay[d].forEach(it => {
      sh.getRange(it.row, colUtuh).setValue(it.u === '' ? '' : it.u);
      if (!it.potongDisabled) {
        sh.getRange(it.row, colUtuh + 1).setValue(it.p === '' ? '' : it.p);
      }
      updatedCount++;
    });
  });

  invalidateStoreCache_(fileId);
  logActivity_('DAILY_SO', 'SAVE', fileId, ctx.storeName, { count: updatedCount });
  return { ok: true, count: updatedCount };
}

function saveDailySO(fileId, day, rows) {
  const d = safeDay_(day, 31);
  const changes = (rows || []).map(it => ({
    day: d,
    row: it.row,
    akhirUtuh: it.akhirUtuh,
    akhirPotong: it.akhirPotong,
    potongDisabled: it.potongDisabled
  }));
  return saveDailySOChanges(fileId, changes);
}
