import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateFile, validateSpec } from '../src/schema/validate.mjs';
import { buildWorkbook } from '../src/render/sheets/model.mjs';
import { writeXlsx } from '../src/render/sheets/xlsx.mjs';
import { resolveTheme } from '../src/render/theme.mjs';
import { render } from '../src/render/index.mjs';
import { findChrome, findOptional } from '../src/deps/locate.mjs';
import { ExcelJS } from '../vendor/engine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ex = (n) => validateFile(path.join(ROOT, 'examples', `${n}.json`)).spec;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-sheets-'));

test('budget: summary of income, expenses and balance; income and expenses never summed together', () => {
  const [summary, income, expenses] = buildWorkbook(ex('budget')).sheets;
  assert.deepEqual([summary.name, income.name, expenses.name], ['Summary', 'Income', 'Expenses']);
  assert.equal(summary.headerRow, 4); // title, subtitle, blank, header
  assert.deepEqual(income.totals.planned.value, 110000);
  assert.deepEqual(Object.fromEntries(Object.entries(expenses.totals).map(([k, t]) => [k, t.value])), { planned: 78500, actual: 82070, difference: -3570 });
  assert.equal(expenses.formulas[0].difference, 'B2 - C2');
  // Live cell formulas in the summary: totals from the other sheets and the balance.
  assert.deepEqual(summary.rows.map((r) => [r.planned, r.actual]), [[110000, 117000], [78500, 82070], [31500, 34930]]);
  assert.equal(summary.formulas[2].planned, "SUM('Income'!B2:B3) - SUM('Expenses'!B2:B7)");
});

test('cell formulas: a row value starting with "=" is a live formula, checked like column formulas', () => {
  const ok = validateSpec({ template: 'custom-sheet', title: 'x', sheets: [{ name: 'S', columns: [{ key: 'item' }, { key: 'amount', type: 'money' }], rows: [{ item: 'A', amount: 10 }, { item: 'B', amount: 5 }, { item: 'Left', amount: '=[amount:sum] * 2' }] }] });
  assert.ok(ok.ok, JSON.stringify(ok.errors));
  const bad = validateSpec({ template: 'custom-sheet', title: 'x', sheets: [{ name: 'S', columns: [{ key: 'item' }, { key: 'amount', type: 'money' }], rows: [{ item: 'A', amount: '=[amout] + 1' }] }] });
  assert.match(JSON.stringify(bad.errors), /did you mean \[amount\]/);
});

test('no stored formula starts with "=" (Excel would report a broken file)', () => {
  for (const n of ['budget', 'sales-log', 'custom-sheet', 'inventory', 'price-list', 'gst-summary', 'attendance']) {
    for (const m of buildWorkbook(ex(n)).sheets) for (const row of m.formulas) for (const f of Object.values(row)) assert.ok(!f.startsWith('='), `${n}: ${f}`);
  }
});

test('cross-sheet totals and IF formulas', () => {
  const [costs, summary] = buildWorkbook(ex('custom-sheet')).sheets;
  assert.equal(costs.totals.cost.value, 343400);
  assert.equal(summary.formulas[0].amount, "SUM('Costs'!E4:E7)");
  assert.equal(summary.rows[0].amount, 343400);
  const inv = buildWorkbook(ex('inventory')).sheets[0];
  assert.deepEqual(inv.rows.map((r) => r.status), ['OK', 'Reorder', 'OK', 'OK', 'Reorder']);
});

test('attendance grid: Sundays, holidays, counts and COUNTIF formulas', () => {
  const { spec } = validateSpec({ template: 'attendance', month: 'November', year: 2026, people: ['Asha', 'Ravi'], holidays: [14], marks: { Asha: 'P'.repeat(24), ravi: 'PPAPLPPPPAPPPPPPPPPPLPPP' } });
  const m = buildWorkbook(spec).sheets[0];
  assert.equal(m.special.working, 24);
  assert.equal(m.columns.length, 2 + 30 + 4);
  assert.equal(m.rows[0].d1, 'S'); // 1 Nov 2026 is a Sunday
  assert.equal(m.rows[0].d14, 'H');
  assert.deepEqual([m.rows[1].present, m.rows[1].absent, m.rows[1].leave, m.rows[1].pct], [20, 2, 2, 0.83]);
  assert.match(m.formulas[0].present, /^COUNTIF\(C\d+:AF\d+,"P"\)$/);
});

test('attendance marks of the wrong length are warned about', () => {
  const r = validateSpec({ template: 'attendance', month: 'Nov', year: 2026, people: ['A'], marks: { A: 'PPP' } });
  assert.ok(r.warnings.some((w) => /3 marks for 25 working days/.test(w.message)));
  assert.equal(validateSpec({ template: 'attendance', month: 'Smarch', year: 2026, people: ['A'] }).errors[0].path, 'month');
});

test('xlsx + csv written without a browser; values, formats and totals round-trip', async () => {
  const dir = tmp();
  fs.copyFileSync(path.join(ROOT, 'examples', 'sales-log.json'), path.join(dir, 's.json'));
  const r = await render(path.join(dir, 's.json'), { output: ['xlsx', 'csv'], out: path.join(dir, 'sales') });
  assert.deepEqual(r.files.map((f) => f.kind).sort(), ['csv', 'xlsx']);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(dir, 'sales.xlsx'));
  const ws = wb.worksheets[0];
  assert.equal(ws.getCell('A1').value, 'Sales Register');
  assert.deepEqual(ws.getCell('G5').value, { formula: 'E5 * F5', result: 1900 });
  assert.equal(ws.getCell('F5').numFmt, '[$₹-4009] #,##,##0.00');
  assert.equal(ws.getCell('J9').value.result, 18593.4);
  assert.equal(ws.views[0].state, 'frozen');
  const csv = fs.readFileSync(path.join(dir, 'sales.csv'), 'utf8');
  assert.ok(csv.startsWith('﻿Date,Invoice,Customer'));
  assert.match(csv, /\r\nTotal?,|,Total,/);
  assert.match(csv, /18593\.4\r\n$/);
});

test('spreadsheet PDF and a chart image in the xlsx', { skip: findChrome() ? false : 'Chrome not installed' }, async () => {
  const dir = tmp();
  fs.copyFileSync(path.join(ROOT, 'examples', 'budget.json'), path.join(dir, 'b.json'));
  const r = await render(path.join(dir, 'b.json'), { output: ['xlsx', 'pdf'], out: path.join(dir, 'budget') });
  assert.deepEqual(r.issues.filter((i) => i.severity === 'error'), []);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(dir, 'budget.xlsx'));
  assert.equal(wb.getWorksheet('Expenses').getImages().length, 1);
  assert.ok(fs.statSync(path.join(dir, 'budget.pdf')).size > 5000);
});

test('LibreOffice recalculates every formula to the engine value', { skip: findOptional().libreoffice ? false : 'LibreOffice not installed' }, async () => {
  const dir = tmp();
  for (const n of ['custom-sheet', 'inventory']) {
    const spec = ex(n);
    const model = buildWorkbook(spec);
    const x = path.join(dir, `${n}.xlsx`);
    await writeXlsx(model, x, { spec, theme: resolveTheme(spec), ctx: { currency: spec.currency, locale: spec.locale }, noCache: true });
    execFileSync(findOptional().libreoffice, ['--headless', '--convert-to', 'csv:Text - txt - csv (StarCalc):44,34,UTF8,1,,0,false,true,false,false,false,-1', '--outdir', dir, x], { stdio: 'ignore', timeout: 90000 });
    for (const m of model.sheets) {
      const rows = fs.readFileSync(path.join(dir, `${n}-${m.name}.csv`), 'utf8').replace(/^﻿/, '').split('\n').map((l) => l.replace(/\r$/, '').split(','));
      m.rows.forEach((row, i) => m.columns.forEach((c, ci) => {
        if (!model.sheets[m.index].formulas[i][c.key]) return;
        const lo = rows[m.firstRow + i - 1][ci].replace(/^"|"$/g, '');
        const eng = row[c.key];
        if (typeof eng === 'number') assert.ok(Math.abs(Number(lo) - eng) < 0.005, `${n} ${c.key}: ${lo} vs ${eng}`);
        else assert.equal(lo, eng);
      }));
    }
  }
});
