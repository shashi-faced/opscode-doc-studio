// One deliberately broken spec per QA check: each must come back with the right fix hint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { render } from '../src/render/index.mjs';
import { validateSpec } from '../src/schema/validate.mjs';
import { runTool } from '../src/tools.mjs';
import { findChrome, findOptional } from '../src/deps/locate.mjs';

const skip = findChrome() ? false : 'Chrome not installed';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-qa-'));
let n = 0;
const write = (spec) => { const f = path.join(dir, `s${++n}.json`); fs.writeFileSync(f, JSON.stringify(spec)); return f; };
const preview = async (spec) => (await render(write(spec), { preview: true })).issues;
const find = (issues, re) => issues.find((i) => re.test(`${i.where} ${i.problem}`));

test('text overflow on an image → error with "shorten"', { skip }, async () => {
  const issues = await preview({ template: 'quote-card', quote: 'word '.repeat(400), author: 'x' });
  const i = find(issues, /does not fit/);
  assert.ok(i, JSON.stringify(issues));
  assert.equal(i.severity, 'error');
  assert.match(i.fix, /shorten/);
});

test('block taller than a page → error with "split"', { skip }, async () => {
  const issues = await preview({ template: 'note', title: 'x', blocks: [{ type: 'code', text: Array.from({ length: 140 }, (_, i) => `line ${i}`).join('\n') }] });
  const i = find(issues, /taller than a page/);
  assert.ok(i);
  assert.match(i.fix, /split/);
});

test('table too wide → warning suggesting landscape', { skip }, async () => {
  const cols = Array.from({ length: 12 }, (_, i) => `Column${i}`);
  const issues = await preview({ template: 'note', title: 'x', blocks: [{ type: 'table', columns: cols, rows: [cols.map(() => 'ABCDEFGHIJKLMNOPQRS')] }] });
  const i = find(issues, /12 columns is wider than the page/);
  assert.ok(i, JSON.stringify(issues));
  assert.match(i.fix, /landscape/);
});

test('heading before a pagebreak is kept with the content after it; a near-empty page is reported', { skip }, async () => {
  const r = await render(write({ template: 'note', title: 'x', blocks: [{ type: 'paragraph', text: 'Intro.' }, { type: 'pagebreak' }, { type: 'heading', text: 'Lonely' }, { type: 'pagebreak' }, { type: 'paragraph', text: 'More content on the next page, long enough to count.' }] }), { preview: true });
  assert.equal(r.pages, 2, 'the second pagebreak is skipped so the heading is not alone');
  assert.ok(!find(r.issues, /only a heading/));
  const i = find(r.issues, /almost empty/);
  assert.ok(i);
  assert.match(i.fix, /pagebreak/);
});

test('image that cannot load → error with path fix', { skip }, async () => {
  const issues = await preview({ template: 'note', title: 'x', blocks: [{ type: 'image', src: 'http://127.0.0.1:9/missing.png' }] });
  const i = find(issues, /could not be loaded/);
  assert.ok(i);
  assert.match(i.fix, /path or URL/);
});

test('slide with too many bullets → note that it continued', { skip }, async () => {
  const issues = await preview({ template: 'pitch-deck', title: 'x', slides: [{ layout: 'bullets', title: 'Many', bullets: Array.from({ length: 12 }, (_, i) => `Point ${i}`) }] });
  const i = find(issues, /continued on 2 slides/);
  assert.ok(i, JSON.stringify(issues));
  assert.equal(i.severity, 'warning');
});

test('division by zero in a formula → error with an IF() fix', { skip }, async () => {
  const issues = await preview({ template: 'custom-sheet', title: 'x', sheets: [{ name: 'S', columns: [{ key: 'a', type: 'number' }, { key: 'b', type: 'number' }, { key: 'c', type: 'number', formula: '[a] / [b]' }], rows: [{ a: 4, b: 2 }, { a: 1, b: 0 }] }] });
  const i = find(issues, /divides by zero/);
  assert.ok(i, JSON.stringify(issues));
  assert.equal(i.severity, 'error');
  assert.match(i.problem, /row\(s\) 4\b|row\(s\) \d+/);
  assert.match(i.fix, /IF\(\[b\]=0, 0, \[a\] \/ \[b\]\)/);
});

test('formula the engine cannot pre-calculate → warning', { skip }, async () => {
  const issues = await preview({ template: 'custom-sheet', title: 'x', sheets: [{ name: 'S', columns: [{ key: 'a', type: 'number' }, { key: 'd', type: 'text', formula: 'TODAY()' }], rows: [{ a: 1 }] }] });
  const i = find(issues, /cannot pre-calculate/);
  assert.ok(i, JSON.stringify(issues));
  assert.equal(i.severity, 'warning');
});

test('invoice: a typed grand total that does not match the items is explained with both numbers', () => {
  const r = validateSpec({ template: 'invoice', number: '1', date: '2026-11-12', seller: { name: 'a', state: 'Rajasthan' }, buyer: { name: 'b', state: 'Rajasthan' }, items: [{ name: 'x', qty: 2, rate: 4340, amount: 9000 }], grand_total: 8500 });
  const total = r.warnings.find((w) => w.path === 'grand_total');
  assert.match(total.message, /you wrote ₹8,500\.00 but the items add up to ₹8,680\.00/);
  assert.match(r.warnings.find((w) => w.path === 'items[0].amount').message, /qty × rate = ₹8,680\.00/);
  assert.ok(!r.warnings.some((w) => /unknown field/.test(w.message)));
});

test('too-light brand colour → warning (darker headings are used automatically)', { skip }, async () => {
  const r = await render(write({ template: 'note', title: 'x', brand: { color: '#fde68a' }, blocks: [{ type: 'paragraph', text: 'y' }] }), { preview: true });
  assert.ok(r.warnings.some((w) => w.path === 'brand.color' && /too light/.test(w.message)), JSON.stringify(r.warnings));
});

test('doc_preview of a spreadsheet includes a text summary of every sheet', { skip }, async () => {
  const f = write({ template: 'custom-sheet', title: 'Stock', sheets: [{ name: 'Stock', columns: [{ key: 'item' }, { key: 'qty', type: 'number' }], rows: [{ item: 'Pen', qty: 3 }, { item: 'Ink', qty: 5 }], totals: { qty: 'sum' } }] });
  const r = await runTool('doc_preview', { spec: f });
  assert.match(r.text, /Sheet "Stock": 2 row\(s\)/);
  assert.match(r.text, /Pen \| 3/);
  assert.match(r.text, /Totals: .*8/);
});

test('real-app preview opens the Word file in LibreOffice', { skip: skip || (findOptional().libreoffice ? false : 'LibreOffice not installed') }, async () => {
  const f = write({ template: 'note', title: 'Real', output: ['pdf', 'docx'], blocks: [{ type: 'paragraph', text: 'Hello' }] });
  const r = await runTool('doc_preview', { spec: f, real: true });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /Word file opens in LibreOffice: 1 page/);
  if (findOptional().pdftoppm) assert.ok(r.imageFile && fs.existsSync(r.imageFile));
});
