// One deliberately broken spec per QA check: each must come back with the right fix hint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { render } from '../src/render/index.mjs';
import { validateSpec, validateFile, loadSpec } from '../src/schema/validate.mjs';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

// ── Phase 9: fixes from the free-model evaluation ─────────────────────────

test('spec written inside a ```json fence (or with a line of text around it) still loads', () => {
  const f = path.join(dir, 'fenced.json');
  fs.writeFileSync(f, 'Here is the spec:\n```json\n{ "template": "note", "title": "x", "blocks": [{ "type": "paragraph", "text": "y" }] }\n```\n');
  assert.equal(validateFile(f).ok, true);
  fs.writeFileSync(f, 'Spec: { "template": "note", "title": "x", "blocks": [] } done');
  assert.equal(loadSpec(f).template, 'note');
});

test('placeholders and the example\'s sample details are flagged as details to ask the user for', async () => {
  const r = validateSpec({ template: 'invoice', seller: { name: 'Gupta Electricals', gstin: 'Your GSTIN', phone: '+91 98290 00000' }, buyer: { name: 'Mehta' }, items: [{ name: 'x', qty: 1, rate: 10, gst: 18 }], payment: { account: '50200012345678' }, notes: '[Add delivery notes]' });
  const msgs = r.warnings.map((w) => `${w.path}: ${w.message}`).join('\n');
  assert.match(msgs, /seller\.gstin: "Your GSTIN" looks like a placeholder/);
  assert.match(msgs, /notes: "\[Add delivery notes\]" looks like a placeholder/);
  assert.match(msgs, /seller\.phone: .*template example's sample phone/);
  assert.match(msgs, /payment\.account: .*sample account/);
  assert.ok(!/GSTIN must be 15/.test(msgs), 'no second warning about the placeholder GSTIN format');
  const f = path.join(dir, 'ph.json');
  fs.writeFileSync(f, JSON.stringify({ template: 'note', title: 'x', blocks: [{ type: 'paragraph', text: '[Add contact details]' }] }));
  const t = await runTool('doc_validate', { spec: f });
  assert.match(t.text, /detail\(s\) to get from the user before rendering/);
  // The example itself is not "copied sample data".
  assert.deepEqual(validateFile(path.join(ROOT, 'examples', 'invoice.json')).warnings, []);
});

test('invoice: number and date default; "gst": true is understood when every item has a rate', () => {
  const r = validateSpec({ template: 'invoice', seller: { name: 'A', gstin: '08AAKFS1234M1ZX' }, buyer: { name: 'B' }, items: [{ name: 'x', qty: 1, rate: 10, gst: 18 }], gst: true });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.match(r.spec.number, /^INV-\d{8}-01$/);
  assert.match(r.spec.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(r.spec.gst, undefined);
  assert.equal(validateSpec({ template: 'invoice', seller: { name: 'A' }, buyer: { name: 'B' }, items: [{ name: 'x', qty: 1, rate: 10 }], gst: false }).spec.gst, 0);
});

test('two-column slide: short first items become the column headings', () => {
  const r = validateSpec({ template: 'custom-deck', slides: [{ layout: 'two-column', title: 'Risks', left: ['Risk', 'Rate limits'], right: ['Next steps', 'Release', 'Hire'] }] });
  assert.deepEqual(r.spec.slides[0].left, { heading: 'Risk', bullets: ['Rate limits'] });
  assert.equal(r.spec.slides[0].right.heading, 'Next steps');
});

test('summary rows: "<column>_formula" becomes that row\'s own formula; same-for-every-row column formula is warned', async () => {
  const sheets = (summaryRows, formula) => [
    { name: 'Sales', columns: [{ key: 'item' }, { key: 'amount', type: 'money' }, { key: 'gst', type: 'money', formula: '[amount] * 0.18' }], rows: [{ item: 'a', amount: 100 }, { item: 'b', amount: 50 }] },
    { name: 'Summary', columns: [{ key: 'label' }, { key: 'amount', type: 'money', ...(formula ? { formula } : {}) }], rows: summaryRows },
  ];
  const f = path.join(dir, 'sum.json');
  fs.writeFileSync(f, JSON.stringify({ template: 'custom-sheet', title: 'x', sheets: sheets([{ label: 'Sales' }, { label: 'GST', amount_formula: '[Sales!gst:sum]' }], '[Sales!amount:sum]') }));
  const r = await render(f, { preview: true });
  assert.match(r.summary, /GST \| ₹27\.00/);
  assert.match(r.summary, /Sales \| ₹150\.00/);
  const w = validateSpec({ template: 'custom-sheet', title: 'x', sheets: sheets([{ label: 'Sales' }, { label: 'GST' }], '[Sales!amount:sum]') }).warnings;
  assert.ok(w.some((x) => /every row gets the same value/.test(x.message)), JSON.stringify(w));
});

test('image text squeezed out by the layout is reported (offer: long headline + subhead + validity all shown)', { skip }, async () => {
  const ok = await render(write({ template: 'offer', discount: '25% OFF', headline: 'दिवाली की शुभकामनाएँ — Happy Diwali', subhead: '25% off on all mithai — सभी मिठाई पर 25% छूट', validity: 'Till 12 Nov', cta: 'Order on WhatsApp: 98290 11223' }), { preview: true });
  assert.deepEqual(ok.issues.filter((i) => i.severity === 'error'), []);
  const bad = await preview({ template: 'offer', discount: '25% OFF', headline: 'Big sale', subhead: 'word '.repeat(220), validity: 'Till 12 Nov' });
  assert.ok(find(bad, /subhead.*(cut off|not shown|outside)|outside the image/), JSON.stringify(bad));
});
