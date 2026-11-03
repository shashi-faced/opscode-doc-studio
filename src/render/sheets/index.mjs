// Spreadsheet outputs that don't need Excel: CSV files, a printable document spec (for the
// PDF and previews), and chart SVGs (rasterised by the renderer for the .xlsx).
import fs from 'node:fs';
import { renderChart } from '../html/chart.mjs';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const sheetSlug = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'sheet';

// ── CSV ───────────────────────────────────────────────────────────────────

function csvCell(v, col) {
  if (v === null || v === undefined) return '';
  let s;
  if (col?.type === 'percent' && isNum(v)) s = `${Math.round(v * 1e4) / 100}%`;
  else if (typeof v === 'boolean') s = v ? 'Yes' : 'No';
  else s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One UTF-8 (BOM) CSV per sheet, with computed values (Excel opens ₹ and Hindi correctly). */
export function writeCsv(model, base) {
  const files = [];
  for (const m of model.sheets) {
    const lines = [m.columns.map((c) => csvCell(String(c.header).replace(/\n/g, ' '))).join(',')];
    for (const r of m.rows) lines.push(m.columns.map((c) => csvCell(r[c.key], c)).join(','));
    if (m.totalRow) {
      const labelCol = m.columns.findIndex((c) => !m.totals[c.key]);
      lines.push(m.columns.map((c, i) => (m.totals[c.key] ? csvCell(m.totals[c.key].value, c) : i === labelCol ? 'Total' : '')).join(','));
    }
    const file = model.sheets.length > 1 ? `${base}-${sheetSlug(m.name)}.csv` : `${base}.csv`;
    const text = `﻿${lines.join('\r\n')}\r\n`;
    fs.writeFileSync(file, text);
    files.push({ path: file, kind: 'csv', sheet: m.name, rows: m.rows.length, bytes: Buffer.byteLength(text) });
  }
  return files;
}

// ── Charts ────────────────────────────────────────────────────────────────

/** Chart block data for a sheet's chart, from computed rows. */
export function sheetChart(m) {
  const c = m.chart;
  if (!c) return null;
  const labels = m.rows.map((r) => String(r[c.labels] ?? ''));
  const series = (c.values || []).map((k) => {
    const col = m.columns.find((x) => x.key === k);
    return { name: col?.header || k, values: m.rows.map((r) => (isNum(r[k]) ? r[k] : 0)) };
  });
  const money = (c.values || []).some((k) => m.columns.find((x) => x.key === k)?.type === 'money');
  return { type: 'chart', chart: c.chart || 'column', title: c.title || `${series.map((s) => s.name).join(' vs ')} by ${m.columns.find((x) => x.key === c.labels)?.header || c.labels}`, labels, series, money };
}

export function chartSvg(m, theme, ctx, { width = 720, height = 400 } = {}) {
  const b = sheetChart(m);
  if (!b) return null;
  const light = { ...theme, ink: '#0f172a', muted: '#64748b', border: '#e2e8f0', bg: '#ffffff' };
  return { svg: renderChart(b, { width, height, theme: light, currency: ctx.currency, locale: ctx.locale, fontSize: 14 }), width, height, title: b.title };
}

// ── Printable version (PDF / preview) ─────────────────────────────────────

/** A "custom document" spec that prints the workbook as styled tables (one section per sheet). */
export function sheetsToDocSpec(model, spec, displayValue, ctx) {
  const wide = model.sheets.some((m) => m.columns.length > 6);
  const sections = model.sheets.map((m) => {
    const att = m.special?.kind === 'attendance';
    const kinds = Object.fromEntries(m.columns.map((c) => [c.header, c.type]));
    const raw = (c) => c.type === 'money' || (c.type === 'number' && !att);
    const rows = m.rows.map((r) => m.columns.map((c) => (raw(c) && isNum(r[c.key]) ? r[c.key] : displayValue(r[c.key], c, ctx))));
    const labelCol = m.columns.findIndex((c) => !m.totals[c.key]);
    const footer = m.totalRow ? m.columns.map((c, i) => (m.totals[c.key] ? (raw(c) ? m.totals[c.key].value : displayValue(m.totals[c.key].value, c, ctx)) : i === labelCol ? 'Total' : '')) : undefined;
    const blocks = [];
    if (m.index > 0 && m.title) blocks.push({ type: 'paragraph', text: `*${m.title}*` });
    // Attendance: narrow day columns, room for the name and the summary columns.
    const widths = att ? m.columns.map((c) => (c.key === 'sno' ? '6mm' : c.key === 'name' ? '28mm' : c.day ? null : c.key === 'pct' ? '17mm' : '13mm')) : undefined;
    blocks.push({ type: 'table', columns: m.columns.map((c) => c.header), rows, money: m.columns.filter((c) => c.type === 'money').map((c) => c.header), footer, compact: att, striped: !att, widths });
    const chart = sheetChart(m);
    if (chart) blocks.push(chart);
    if (att) blocks.push({ type: 'paragraph', text: 'P = present · A = absent · L = leave · S = Sunday · H = holiday' });
    return { heading: model.sheets.length > 1 ? m.name : undefined, blocks, _kinds: kinds };
  }).map(({ _kinds, ...s }) => s);
  const first = model.sheets[0] || {};
  return {
    kind: 'document', template: 'custom', title: first.title || spec.title || first.name, subtitle: first.subtitle || undefined,
    theme: spec.theme, brand: spec.brand, locale: spec.locale, currency: spec.currency,
    page: { size: spec.page?.size || 'A4', orientation: wide ? 'landscape' : spec.page?.orientation || 'portrait' },
    sections, output: ['pdf'],
  };
}

// ── Checks ────────────────────────────────────────────────────────────────

/** Formula problems found while computing the workbook, as preview issues with fixes. */
export function sheetIssues(model) {
  const out = [];
  for (const m of model.sheets) {
    for (const [key, p] of Object.entries(m.problems || {})) {
      const col = m.columns.find((c) => c.key === key) || { header: key, formula: '' };
      const where = `sheets[${m.index}].columns.${key}`;
      if (p.div0.length) {
        const rows = p.div0.slice(0, 5).map((i) => m.firstRow + i).join(', ') + (p.div0.length > 5 ? ` … (${p.div0.length} rows)` : '');
        const div = /\/\s*(\[[^\]]+\])/.exec(col.formula || '');
        out.push({ severity: 'error', where, problem: `"${col.header}" divides by zero in Excel row(s) ${rows}; Excel will show #DIV/0!`, fix: div ? `use "IF(${div[1]}=0, 0, ${col.formula})" as the formula, or fill in ${div[1]} for those rows` : 'guard the division with IF(x=0, 0, …) or fill in the missing values' });
      }
      if (p.unsupported) out.push({ severity: 'warning', where, problem: `"${col.header}" uses something the engine cannot pre-calculate (${p.unsupported}); Excel calculates it on open, but the CSV and PDF show it empty`, fix: 'use + - * / and SUM, AVERAGE, MIN, MAX, ROUND, IF if the CSV/PDF must show values' });
    }
  }
  return out;
}

/** Short text summary of a workbook for small models: sheets, rows, totals, first rows. */
export function sheetSummary(model, displayValue, ctx, { rows: n = 5 } = {}) {
  const lines = [];
  for (const m of model.sheets) {
    lines.push(`Sheet "${m.name}": ${m.rows.length} row(s), columns: ${m.columns.map((c) => c.header.replace(/\n/g, ' ')).join(' | ')}`);
    for (const r of m.rows.slice(0, n)) lines.push(`  ${m.columns.map((c) => displayValue(r[c.key], c, ctx) ?? '').join(' | ')}`);
    if (m.rows.length > n) lines.push(`  … ${m.rows.length - n} more row(s)`);
    const t = Object.entries(m.totals).map(([k, v]) => `${m.columns.find((c) => c.key === k)?.header || k} = ${displayValue(v.value, m.columns.find((c) => c.key === k) || {}, ctx)}`);
    if (t.length) lines.push(`  Totals: ${t.join(', ')}`);
  }
  return lines.join('\n');
}
