import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSpec, validateFile } from '../src/schema/validate.mjs';
import { normalizeSpec, markdownToBlocks } from '../src/schema/normalize.mjs';
import { TEMPLATES } from '../src/templates/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const norm = (input) => { const w = []; return { spec: normalizeSpec(input, w), warnings: w }; };

test('every example is valid with no warnings', () => {
  const files = fs.readdirSync(path.join(ROOT, 'examples')).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 18);
  for (const f of files) {
    const r = validateFile(path.join(ROOT, 'examples', f));
    assert.deepEqual(r.errors, [], f);
    assert.deepEqual(r.warnings, [], f);
  }
});

test('every template with an example points at an existing file', () => {
  for (const [name, t] of Object.entries(TEMPLATES)) if (t.example) assert.ok(fs.existsSync(path.join(ROOT, 'examples', t.example)), name);
});

test('every error has path, problem and fix', () => {
  const r = validateSpec({ template: 'invoice', items: [{ name: 'x' }], seller: 5 });
  assert.equal(r.ok, false);
  for (const e of r.errors) { assert.equal(typeof e.path, 'string'); assert.ok(e.problem); assert.ok(e.fix); }
});

test('normaliser: invoice written by a small model', () => {
  const { spec, warnings } = norm({ template: 'gst invoice', format: 'PDF and word', customer: 'Gupta Traders', from: { name: 'Sharma', logo: null }, invoice_no: 'INV-1', date: '12/11/2026', products: [{ description: 'Kaju', quantity: '4', price: '₹950', tax: '5%' }] });
  assert.equal(spec.template, 'invoice');
  assert.deepEqual(spec.output, ['pdf', 'docx']);
  assert.deepEqual(spec.buyer, { name: 'Gupta Traders' });
  assert.equal(spec.seller.logo, undefined);
  assert.equal(spec.date, '2026-11-12');
  assert.deepEqual(spec.items[0], { name: 'Kaju', qty: 4, rate: 950, gst: 5 });
  assert.ok(warnings.length >= 8);
});

test('normaliser: kind/template/output inference and bad outputs', () => {
  assert.equal(norm({ output: 'pptx', slides: [] }).spec.kind, 'presentation');
  assert.equal(norm({ output: '.xlsx', sheets: [] }).spec.template, 'custom-sheet');
  assert.equal(norm({ headline: 'Sale', output: 'jpeg' }).spec.kind, 'image');
  const { spec, warnings } = norm({ template: 'budget', output: ['xlsx', 'pptx'], rows: [] });
  assert.deepEqual(spec.output, ['xlsx']);
  assert.ok(warnings.some((w) => /pptx not available/.test(w.message)));
  assert.equal(norm({ kind: 'image', template: 'resume' }).spec.kind, 'document');
  assert.equal(norm({ template: 'insta post' }).spec.template, 'social-post');
  assert.equal(norm({ template: 'social-post', size: 'ig' }).spec.size, 'instagram-post');
  assert.deepEqual(norm({ template: 'social-post', size: '1600x900' }).spec.size, [1600, 900]);
  assert.equal(norm({ template: 'certificate' }).spec.page.orientation, 'landscape');
  assert.equal(norm({ theme: 'Diwali' }).spec.theme, 'festive');
  assert.equal(norm({ currency: '₹' }).spec.currency, 'INR');
});

test('normaliser: blocks from markdown and aliases', () => {
  assert.deepEqual(markdownToBlocks('# Title\nSome **bold** text\ncontinues\n\nNew para\n- a\n- b\n1. one'), [
    { type: 'heading', text: 'Title', level: 1 }, { type: 'paragraph', text: 'Some *bold* text continues' }, { type: 'paragraph', text: 'New para' },
    { type: 'bullets', items: ['a', 'b'] }, { type: 'numbered', items: ['one'] },
  ]);
  const { spec } = norm({ sections: [{ title: 'Intro', content: [{ type: 'h1', content: 'Hi' }, { type: 'list', points: 'a, b' }, { type: 'note', text: 'careful' }, { type: 'graph', data: { labels: ['A', 'B'], values: ['1,000', '2k'] } }] }] });
  const b = spec.sections[0].blocks;
  assert.equal(spec.sections[0].heading, 'Intro');
  assert.deepEqual(b[0], { type: 'heading', text: 'Hi', level: 1 });
  assert.deepEqual(b[1], { type: 'bullets', items: ['a', 'b'] });
  assert.deepEqual(b[2], { type: 'callout', text: 'careful', tone: 'info' });
  assert.deepEqual(b[3].series, [{ name: '', values: [1000, 2000] }]);
  assert.equal(b[3].chart, 'column');
});

test('normaliser: slides get layouts and clean fields', () => {
  const { spec } = norm({ slides: [{ title: 'Deck' }, { heading: 'Why', points: 'fast; cheap' }, { title: 'Numbers', stats: ['12k users', '4.8★ rating'] }, { title: 'Plan', steps: ['Build', 'Launch'] }, { title: 'Bye' }] });
  assert.deepEqual(spec.slides.map((s) => s.layout), ['title', 'bullets', 'stats', 'timeline', 'closing']);
  assert.deepEqual(spec.slides[1].bullets, ['fast', 'cheap']);
  assert.deepEqual(spec.slides[2].stats[0], { value: '12k', label: 'users' });
  assert.deepEqual(spec.slides[3].steps[1], { label: 'Step 2', text: 'Launch' });
});

test('normaliser: sheets accept arrays, objects, headers, totals shorthands', () => {
  const { spec } = norm({ output: 'excel', sheets: [{ name: 'Sales: Nov/2026', columns: ['Item', 'Qty', { name: 'Unit Price', type: 'rupees' }, { header: 'Total', formula: '=qty*unit_price' }, 'Paid %'], rows: [['Pen', '10', '₹5', '50%'], { item: 'Book', qty: 2, 'Unit Price': 120, 'Paid %': 1 }], totals: ['qty', 'total'] }] });
  const sh = spec.sheets[0];
  assert.equal(sh.name, 'Sales Nov 2026');
  assert.deepEqual(sh.columns.map((c) => [c.key, c.type]), [['item', 'text'], ['qty', 'number'], ['unit_price', 'money'], ['total', 'number'], ['paid', 'percent']]);
  assert.equal(sh.columns[3].formula, '[qty]*[unit_price]');
  assert.deepEqual(sh.rows[0], { item: 'Pen', qty: 10, unit_price: 5, paid: 0.5 });
  assert.deepEqual(sh.rows[1], { item: 'Book', qty: 2, unit_price: 120, paid: 1 });
  assert.deepEqual(sh.totals, { qty: 'sum', total: 'sum' });
});

test('validator: specific, fixable errors', () => {
  const chart = validateSpec({ sections: [{ blocks: [{ type: 'chart', chart: 'bar', labels: ['a', 'b'], series: [{ name: 's', values: [1] }] }] }] });
  assert.match(chart.errors[0].problem, /1 values for 2 labels/);
  const unknown = validateSpec({ blocks: [{ type: 'tabel', columns: ['a'], rows: [] }] });
  assert.equal(unknown.spec.blocks[0].type, 'tabel');
  assert.match(unknown.errors[0].fix, /did you mean "table"/);
  const img = validateSpec({ template: 'social-post', headline: 'x', image: 'nope/missing.png' }, { baseDir: ROOT });
  assert.match(img.errors[0].problem, /image file not found/);
  const pct = validateSpec({ template: 'invoice', number: '1', date: '2026-11-12', seller: { name: 'a' }, buyer: { name: 'b' }, items: [{ name: 'x', qty: 1, rate: 10, gst: 180 }] });
  assert.match(pct.errors[0].problem, /out of range/);
  const sheet = validateSpec({ sheets: [{ name: 'S', columns: ['a', { header: 'b', formula: '[c] + 1' }], rows: [[1]] }] });
  assert.match(sheet.errors[0].problem, /unknown column \[c\]/);
  const empty = validateSpec({ template: 'pitch-deck' });
  assert.match(empty.errors[0].fix, /layout/);
  const rows = validateSpec({ template: 'budget' });
  assert.equal(rows.errors[0].path, 'rows');
});

test('validator: invoice business warnings', () => {
  const r = validateSpec({ template: 'invoice', number: '1', date: '2026-11-12', seller: { name: 'a', gstin: '08AAKFS1234M1Z0' }, buyer: { name: 'b' }, items: [{ name: 'x', qty: 1, rate: 10, gst: 18 }], total: 12 });
  assert.equal(r.ok, true);
  const msgs = r.warnings.map((w) => `${w.path}: ${w.message}`).join('\n');
  assert.match(msgs, /seller\.gstin: GSTIN check character/);
  assert.match(msgs, /buyer\.state/);
  assert.match(msgs, /engine calculates totals from the items \(yours matched\)/);
});
