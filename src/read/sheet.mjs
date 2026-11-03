// Excel and CSV files → sheets in our spec model: { name, columns: [{ key, header, type }], rows, totals }.
// Values are the calculated results; formulas are noted so the model knows which columns were computed.
import fs from 'node:fs';
import { ExcelJS } from '../../vendor/engine.mjs';
import { slug } from '../layout/formula.mjs';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const TOTAL_ROW = /^(grand\s+)?(sub)?total\b|^कुल/i;

/** CSV text → array of rows (quotes, escaped quotes, CRLF, BOM; delimiter auto-detected). */
export function parseCsv(text) {
  const s = String(text).replace(/^﻿/, '');
  const firstLine = s.slice(0, s.search(/\r?\n/) >>> 0 || s.length);
  const delim = [',', ';', '\t', '|'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

/** "₹1,200.50" / "12%" / "2026-11-03" / "Yes" → typed values and a column type guess. */
function typed(raw) {
  if (raw === null || raw === undefined) return { v: '' };
  if (isNum(raw)) return { v: raw, t: 'number' };
  if (typeof raw === 'boolean') return { v: raw, t: 'checkbox' };
  if (raw instanceof Date) return { v: raw.toISOString().slice(0, 10), t: 'date' };
  const s = String(raw).trim();
  if (!s) return { v: '' };
  let m;
  if ((m = /^([-−])?\s*(₹|rs\.?|inr)\s*([\d,]+(\.\d+)?)$/i.exec(s))) return { v: (m[1] ? -1 : 1) * Number(m[3].replace(/,/g, '')), t: 'money' };
  if ((m = /^([-−]?[\d.]+)\s*%$/.exec(s))) return { v: Number(m[1].replace('−', '-')) / 100, t: 'percent' };
  if (/^[-−]?(\d{1,3}(,\d{2,3})+|\d+)(\.\d+)?$/.test(s) && !/^0\d/.test(s)) return { v: Number(s.replace(/,/g, '').replace('−', '-')), t: 'number' };
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { v: s, t: 'date' };
  if ((m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s))) return { v: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, t: 'date' }; // Indian day-first
  return { v: s, t: 'text' };
}

/**
 * Excel formula of the first data row → our named-column formula, e.g. "=C5 - D5" → "[planned] - [actual]",
 * "=SUM(C5:C12)" → "SUM([planned:sum])"-style is not needed per row, so only same-row formulas are translated.
 * Returns null when any reference points elsewhere (other rows, other sheets, absolute cells).
 */
export function namedFormula(excel, { row, keyAt }) {
  let ok = true;
  const out = String(excel).replace(/^=/, '').replace(/('[^']+'|[\w.]+)?!?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?/g, (m, sheet, col, r, col2) => {
    if (/!/.test(m) || col2 || +r !== row) { ok = false; return m; }
    const key = keyAt(col);
    if (!key) { ok = false; return m; }
    return `[${key}]`;
  });
  return ok && /\[/.test(out) ? out : null;
}

/** Rows of raw values (first row = header) → sheet model. */
export function tableToSheet(name, grid, { formulas = {}, formats = {}, named = {} } = {}) {
  const width = Math.max(0, ...grid.map((r) => r.length));
  const header = (grid[0] || []).map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`);
  while (header.length < width) header.push(`Column ${header.length + 1}`);
  const keys = [];
  header.forEach((h) => { let k = slug(h) || 'col'; let n = 2; while (keys.includes(k)) k = `${slug(h) || 'col'}_${n++}`; keys.push(k); });
  let body = grid.slice(1).map((r) => header.map((_, i) => typed(r[i])));
  // A trailing "Total" row becomes totals (the engine recalculates them).
  let totalsRow = null;
  const last = body[body.length - 1];
  if (last && last.some((c) => typeof c.v === 'string' && TOTAL_ROW.test(c.v))) { totalsRow = last; body = body.slice(0, -1); }
  const types = header.map((_, i) => {
    const seen = body.map((r) => r[i].t).filter(Boolean);
    if (!seen.length) return 'text';
    const counts = seen.reduce((a, t) => ({ ...a, [t]: (a[t] || 0) + 1 }), {});
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    if (top === 'number' && counts.money) return 'money';
    return counts[top] >= seen.length * 0.8 ? top : 'text';
  });
  // Excel number formats say what a number column is.
  header.forEach((_, i) => {
    const f = String(formats[i] || '');
    if (!['number', 'money'].includes(types[i])) return;
    if (/₹|\[\$|"rs|inr|€|£|\$/i.test(f)) types[i] = 'money';
    else if (/%/.test(f)) types[i] = 'percent';
  });
  // Money by header name for plain numbers ("Amount", "Price" …).
  header.forEach((h, i) => { if (types[i] === 'number' && /amount|price|rate|cost|total|salary|fee|revenue|sales|₹|\binr\b|\brs\b/i.test(h) && !/qty|quantity|count|no\.?$|number/i.test(h)) types[i] = 'money'; });
  // Same-row formulas come back as live formulas (named columns); others are kept as values with a note.
  const live = header.map((_, i) => (named[i] ? named[i](keys) : null));
  const columns = header.map((h, i) => ({ key: keys[i], header: h, type: types[i] === 'checkbox' ? 'checkbox' : types[i], ...(live[i] ? { formula: live[i] } : formulas[i] ? { note: `calculated in the original: ${formulas[i]}` } : {}) }));
  const rows = body.map((r) => Object.fromEntries(columns.map((c, i) => [c.key, live[i] || r[i].v === '' ? undefined : r[i].v]).filter(([, v]) => v !== undefined)));
  const totals = {};
  if (totalsRow) columns.forEach((c, i) => { if (isNum(totalsRow[i].v) && ['number', 'money'].includes(c.type)) totals[c.key] = 'sum'; });
  return { name, columns, rows, ...(Object.keys(totals).length ? { totals } : {}) };
}

export function readCsv(file) {
  const grid = parseCsv(fs.readFileSync(file, 'utf8'));
  return { kind: 'spreadsheet', sheets: [tableToSheet('Sheet1', grid)] };
}

export async function readXlsx(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(fs.readFileSync(file));
  const sheets = [];
  wb.eachSheet((ws) => {
    if (ws.state && ws.state !== 'visible') return;
    const grid = [];
    const rowFormulas = [], rowFormats = [], rowNumbers = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = [];
      const fs = {}, fm = {};
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        // Merged cells repeat the master's value; keep it only in the master cell.
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) { vals[col - 1] = ''; return; }
        let v = cell.value;
        if (v && typeof v === 'object' && !(v instanceof Date)) {
          if ('formula' in v || 'sharedFormula' in v) { fs[col - 1] = `=${v.formula || v.sharedFormula}`; v = v.result ?? ''; if (v && typeof v === 'object' && 'error' in v) v = v.error; }
          else if ('richText' in v) v = v.richText.map((t) => t.text).join('');
          else if ('text' in v) v = v.text;
          else if ('error' in v) v = v.error;
        }
        vals[col - 1] = v;
        if (cell.numFmt) fm[col - 1] = cell.numFmt;
      });
      grid.push(vals);
      rowFormulas.push(fs);
      rowFormats.push(fm);
      rowNumbers.push(row.number);
    });
    // Skip title rows above the table: the header is the first row with 2+ text cells.
    const h = grid.findIndex((r) => new Set(r.filter((c) => typeof c === 'string' && c.trim())).size >= 2);
    const table = h >= 0 ? grid.slice(h) : grid;
    const title = h > 0 ? grid.slice(0, h).flat().find((c) => typeof c === 'string' && c.trim()) : undefined;
    if (!table.length) return;
    // Column formulas were collected by sheet column; the table may start further right.
    const startCol = table[0].findIndex((c) => c !== undefined && c !== null && c !== '');
    const trimmed = table.map((r) => r.slice(Math.max(0, startCol)));
    // Formulas from the data rows only (not the totals row), first one per column.
    const f = {};
    const dataRows = rowFormulas.slice(Math.max(0, h) + 1);
    const lastRow = trimmed[trimmed.length - 1] || [];
    const hasTotals = lastRow.some((c) => typeof c === 'string' && TOTAL_ROW.test(c.trim()));
    (hasTotals ? dataRows.slice(0, -1) : dataRows).forEach((fs) => Object.entries(fs).forEach(([k, v]) => { const i = k - Math.max(0, startCol); if (i >= 0 && !(i in f)) f[i] = v; }));
    const formats = {};
    rowFormats.slice(Math.max(0, h) + 1).forEach((fm) => Object.entries(fm).forEach(([k, v]) => { const i = k - Math.max(0, startCol); if (i >= 0 && !(i in formats)) formats[i] = v; }));
    // Excel row number of the first data row, to translate its formulas into named ones.
    const firstDataRow = rowNumbers[Math.max(0, h) + 1];
    const off = Math.max(0, startCol);
    const letter = (n) => { let s = ''; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
    const firstFs = rowFormulas[Math.max(0, h) + 1] || {};
    const named = {};
    for (const [k, fx] of Object.entries(firstFs)) {
      const i = k - off;
      if (i < 0) continue;
      named[i] = (keys) => namedFormula(fx, { row: firstDataRow, keyAt: (L) => { const idx = keys.findIndex((_, j) => letter(j + off) === L); return idx >= 0 ? keys[idx] : null; } });
    }
    const sheet = tableToSheet(ws.name, trimmed, { formulas: f, formats, named });
    if (title) sheet.title = String(title).trim();
    sheets.push(sheet);
  });
  return { kind: 'spreadsheet', sheets };
}
