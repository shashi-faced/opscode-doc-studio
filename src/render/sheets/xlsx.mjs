// Workbook model → .xlsx (exceljs). Themed header, number formats (₹ with lakh/crore
// grouping), formulas with cached values, totals row, frozen header, filter, conditional
// formatting, data validation, print setup, and optional chart images.
import { ExcelJS } from '../../../vendor/engine.mjs';
import { excelMoneyFormat, formatMoney, formatNumber, formatDate } from '../../layout/locale.mjs';
import { colLetter } from '../../layout/formula.mjs';

const argb = (hex) => `FF${String(hex).replace('#', '').toUpperCase()}`;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isIsoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function numberFormat(col, values, ctx) {
  const indian = ctx.locale === 'en-IN' || ctx.currency === 'INR';
  const decimals = values.some((v) => isNum(v) && !Number.isInteger(Math.round(v * 1e6) / 1e6));
  switch (col.type) {
    case 'money': return col.format || excelMoneyFormat(ctx.currency);
    case 'percent': return col.format || (values.some((v) => isNum(v) && !Number.isInteger(Math.round(v * 1e6) / 1e4)) ? '0.0%' : '0%');
    case 'date': return col.format || 'dd-mmm-yyyy';
    case 'number': return col.format || (indian ? (decimals ? '#,##,##0.00' : '#,##,##0') : decimals ? '#,##0.00' : '#,##0');
    default: return col.format || undefined;
  }
}

/** Approximate display width in characters, for column sizing. */
function displayLen(v, col, ctx) {
  if (v === null || v === undefined) return 0;
  if (col.type === 'money' && isNum(v)) return formatMoney(v, ctx).length + 1;
  if (col.type === 'date' && isIsoDate(v)) return 11;
  if (col.type === 'percent' && isNum(v)) return 6;
  if (isNum(v)) return formatNumber(v, ctx).length;
  return Math.min(60, String(v).length);
}

const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };

export async function writeXlsx(model, file, { spec, theme, ctx, chartImages = {}, noCache = false }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Opscode Document Studio';
  wb.title = spec.title || model.sheets[0]?.name || 'Workbook';
  wb.company = spec.brand?.name || '';
  wb.created = new Date();
  const C = { primary: argb(theme.primary), onPrimary: argb(theme.onPrimary), soft: argb(theme.primarySoft), surface: argb(theme.surface), border: argb(theme.border), ink: argb(theme.name === 'dark' ? '#0f172a' : theme.ink), muted: argb(theme.name === 'dark' ? '#64748b' : theme.muted), text: argb(theme.name === 'dark' ? theme.primary : theme.primaryText) };
  const thin = { style: 'thin', color: { argb: C.border } };

  for (const m of model.sheets) {
    const ncols = m.columns.length;
    const att = m.special?.kind === 'attendance';
    const ws = wb.addWorksheet(m.name, {
      views: [m.freeze ? { state: 'frozen', ySplit: m.headerRow, xSplit: att ? 2 : 0, topLeftCell: `${att ? 'C' : 'A'}${m.headerRow + 1}`, showGridLines: false } : { showGridLines: false }],
      properties: { defaultRowHeight: 18 },
    });

    // Title rows.
    if (m.title) {
      ws.mergeCells(1, 1, 1, Math.max(1, Math.min(ncols, att ? ncols : ncols)));
      const t = ws.getCell(1, 1);
      t.value = m.title;
      t.font = { name: 'Calibri', size: 16, bold: true, color: { argb: C.text } };
      t.alignment = { vertical: 'middle' };
      ws.getRow(1).height = 28;
      if (m.subtitle) {
        ws.mergeCells(2, 1, 2, Math.max(1, ncols));
        const s = ws.getCell(2, 1);
        s.value = m.subtitle;
        s.font = { name: 'Calibri', size: 10, color: { argb: C.muted } };
      }
    }

    // Header.
    const hr = ws.getRow(m.headerRow);
    m.columns.forEach((c, i) => {
      const cell = hr.getCell(i + 1);
      cell.value = c.header;
      cell.font = { name: 'Calibri', bold: true, color: { argb: C.onPrimary } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.primary } };
      const numeric = ['number', 'money', 'percent'].includes(c.type);
      cell.alignment = { vertical: 'middle', horizontal: att && c.day ? 'center' : numeric ? 'right' : 'left', wrapText: true };
      if (att && c.day?.off) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(theme.muted) } };
    });
    hr.height = att ? 30 : 22;

    // Data rows.
    const formats = m.columns.map((c) => numberFormat(c, m.rows.map((r) => r[c.key]), ctx));
    m.rows.forEach((row, i) => {
      const r = ws.getRow(m.firstRow + i);
      m.columns.forEach((c, ci) => {
        const cell = r.getCell(ci + 1);
        let v = row[c.key];
        const f = m.formulas[i]?.[c.key];
        if (c.type === 'date' && isIsoDate(v)) v = toDate(v);
        if (c.type === 'checkbox' && typeof v === 'boolean') v = v ? 'Yes' : 'No';
        // noCache (tests only): no cached results, so a spreadsheet app must calculate every formula itself.
        cell.value = f ? (noCache ? { formula: f } : { formula: f, result: v ?? null }) : v ?? null;
        if (formats[ci]) cell.numFmt = formats[ci];
        if (i % 2 === 1 && !att) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.surface } };
        cell.border = { bottom: thin };
        if (att && c.day) {
          cell.alignment = { horizontal: 'center' };
          if (c.day.off) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.surface } }; cell.font = { color: { argb: C.muted } }; }
        }
        if (c.type === 'checkbox') cell.alignment = { horizontal: 'center' };
      });
    });

    // Totals row.
    if (m.totalRow) {
      const r = ws.getRow(m.totalRow);
      const labelCol = m.columns.findIndex((c) => !m.totals[c.key]);
      m.columns.forEach((c, ci) => {
        const cell = r.getCell(ci + 1);
        const t = m.totals[c.key];
        if (t) {
          cell.value = noCache ? { formula: t.formula } : { formula: t.formula, result: t.value };
          if (formats[ci] && t.fn !== 'count') cell.numFmt = formats[ci];
        } else if (ci === labelCol) cell.value = 'Total';
        cell.font = { name: 'Calibri', bold: true, color: { argb: C.ink } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.soft } };
        cell.border = { top: { style: 'medium', color: { argb: C.primary } } };
      });
      r.height = 22;
    }

    // Column widths.
    m.columns.forEach((c, ci) => {
      if (c.width) { ws.getColumn(ci + 1).width = c.width; return; }
      if (att && c.day) { ws.getColumn(ci + 1).width = 3.6; return; }
      const header = Math.max(...String(c.header).split('\n').map((l) => l.length));
      const longest = Math.max(header, ...m.rows.map((r) => displayLen(r[c.key], c, ctx)), m.totals[c.key] ? displayLen(m.totals[c.key].value, c, ctx) : 0);
      ws.getColumn(ci + 1).width = Math.max(10, Math.min(50, Math.round(longest * 1.15) + 3));
    });

    // Filter, conditional formats, validation.
    const last = m.firstRow + Math.max(0, m.rows.length - 1);
    if (m.filter && m.rows.length) ws.autoFilter = { from: { row: m.headerRow, column: 1 }, to: { row: last, column: ncols } };
    m.columns.forEach((c, ci) => {
      if (!m.rows.length) return;
      const ref = `${colLetter(ci)}${m.firstRow}:${colLetter(ci)}${last}`;
      const red = { font: { color: { argb: 'FFDC2626' } } }, green = { font: { color: { argb: 'FF16A34A' }, bold: true } };
      const rule = {
        'negative-red': { type: 'cellIs', operator: 'lessThan', formulae: [0], style: red },
        'positive-green': { type: 'cellIs', operator: 'greaterThan', formulae: [0], style: green },
        'top-3-green': { type: 'top10', rank: 3, style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDCFCE7' } } } },
        'bottom-3-red': { type: 'top10', rank: 3, bottom: true, style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEE2E2' } } } },
        databar: { type: 'dataBar', minLength: 0, maxLength: 100, cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: C.primary } },
        'color-scale': { type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'max' }], color: [{ argb: 'FFFEE2E2' }, { argb: 'FFDCFCE7' }] },
      }[c.conditional];
      if (rule) ws.addConditionalFormatting({ ref, rules: [{ priority: 1, ...rule }] });
      if (c.type === 'checkbox') for (let r = m.firstRow; r <= last; r++) ws.getCell(r, ci + 1).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Yes,No"'] };
    });
    if (att) {
      const sp = m.special;
      const ref = `${colLetter(sp.firstDayCol)}${m.firstRow}:${colLetter(sp.lastDayCol)}${last}`;
      ws.addConditionalFormatting({ ref, rules: [
        { priority: 1, type: 'cellIs', operator: 'equal', formulae: ['"A"'], style: { font: { color: { argb: 'FFB91C1C' }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEE2E2' } } } },
        { priority: 2, type: 'cellIs', operator: 'equal', formulae: ['"L"'], style: { font: { color: { argb: 'FFB45309' }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEF3C7' } } } },
        { priority: 3, type: 'cellIs', operator: 'equal', formulae: ['"P"'], style: { font: { color: { argb: 'FF15803D' } } } },
      ] });
      m.columns.forEach((c, ci) => {
        if (!c.day || c.day.off) return;
        for (let r = m.firstRow; r <= last; r++) ws.getCell(r, ci + 1).dataValidation = { type: 'list', allowBlank: true, formulae: ['"P,A,L"'], showErrorMessage: true, errorTitle: 'Attendance', error: 'Use P (present), A (absent) or L (leave)' };
      });
      const pctCol = m.columns.findIndex((c) => c.key === 'pct');
      ws.addConditionalFormatting({ ref: `${colLetter(pctCol)}${m.firstRow}:${colLetter(pctCol)}${last}`, rules: [{ priority: 4, type: 'cellIs', operator: 'lessThan', formulae: [0.75], style: { font: { color: { argb: 'FFDC2626' }, bold: true } } }] });
      const lr = ws.getRow(last + 2);
      lr.getCell(2).value = 'P = present · A = absent · L = leave · S = Sunday · H = holiday';
      lr.getCell(2).font = { size: 9, color: { argb: C.muted } };
    }

    // Chart image to the right of the table.
    const img = chartImages[m.name];
    if (img) {
      const id = wb.addImage({ buffer: img.png, extension: 'png' });
      ws.addImage(id, { tl: { col: ncols + 1, row: m.headerRow - 1 }, ext: { width: img.width, height: img.height } });
    }

    // Print: A4, fit to width, header row repeats.
    ws.pageSetup = { paperSize: 9, orientation: att || ncols > 7 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${m.headerRow}:${m.headerRow}`, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } };
    ws.headerFooter = { oddFooter: `&L${(spec.brand?.name || '').replace(/&/g, '&&')}&RPage &P of &N` };
  }
  await wb.xlsx.writeFile(file);
}

/** Dates and values formatted the way they display in the sheet (CSV/PDF helpers). */
export function displayValue(v, col, ctx) {
  if (v === null || v === undefined) return '';
  if (col.type === 'money' && isNum(v)) return formatMoney(v, ctx);
  if (col.type === 'date' && isIsoDate(v)) return formatDate(v, ctx);
  if (col.type === 'percent' && isNum(v)) return `${Math.round(v * 1000) / 10}%`;
  if (col.type === 'checkbox' && typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (isNum(v)) return formatNumber(v, ctx);
  return String(v);
}
