// P7: read → spec → render round trips, conversions, template filling, capture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '../src/render/index.mjs';
import { validateSpec } from '../src/schema/validate.mjs';
import { readFile } from '../src/read/index.mjs';
import { parseCsv } from '../src/read/sheet.mjs';
import { readZip, writeZip } from '../src/read/zip.mjs';
import { fillXml, fillTemplate } from '../src/convert/fill.mjs';
import { convert } from '../src/convert/index.mjs';
import { runTool } from '../src/tools.mjs';
import { launch } from '../src/render/browser.mjs';
import { markdownToBlocks } from '../src/schema/normalize.mjs';
import { pdflib, docx } from '../vendor/engine.mjs';
import { findChrome } from '../src/deps/locate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = findChrome() ? false : 'Chrome not installed';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-read-'));
const ex = (n) => path.join(ROOT, 'examples', `${n}.json`);
const getBrowser = (() => { let b; return async () => (b ||= await launch()); })();
test.after(async () => { const b = await getBrowser().catch(() => null); if (b) await b.close(); });

test('zip writer output is read back identically', () => {
  const m = new Map([['[Content_Types].xml', '<x/>'], ['a/b.txt', 'hello हिंदी '.repeat(50)], ['bin', Buffer.from([0, 1, 2, 255])]]);
  const back = readZip(writeZip(m));
  assert.equal(back.get('a/b.txt').toString('utf8'), m.get('a/b.txt'));
  assert.deepEqual([...back.get('bin')], [0, 1, 2, 255]);
});

test('CSV parser: quotes, commas, newlines in cells, semicolons, BOM', () => {
  assert.deepEqual(parseCsv('﻿a,b\n"x, y","he said ""hi"""\n"multi\nline",2\n'), [['a', 'b'], ['x, y', 'he said "hi"'], ['multi\nline', '2']]);
  assert.deepEqual(parseCsv('a;b\r\n1;2'), [['a', 'b'], ['1', '2']]);
});

test('markdown: tables and fenced code become blocks', () => {
  const b = markdownToBlocks('| A | B |\n|---|---|\n| 1 | 2 |\n\n```js\nx\n```');
  assert.deepEqual(b.map((x) => x.type), ['table', 'code']);
  assert.deepEqual(b[0].rows, [['1', '2']]);
});

test('placeholders split across Word runs are filled; XML stays valid', () => {
  const xml = '<w:p><w:r><w:t>Dear {{</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>first</w:t></w:r><w:r><w:t> name}}, total {{amt}} &amp; more</w:t></w:r></w:p>';
  const r = fillXml(xml, { first_name: 'Asha <A>', amt: '₹5' }, { textTag: 'w:t', paraTag: 'w:p', lineBreak: '<w:br/>' });
  assert.match(r.xml, /Dear Asha &lt;A&gt;/);
  assert.match(r.xml, /total ₹5 &amp; more/);
  assert.doesNotMatch(r.xml, /\{\{|\}\}/);
  assert.deepEqual([...r.found].sort(), ['amt', 'first_name']);
});

test('Word round trip: resume and report → read → spec → render keep headings, lists and tables', { skip }, async () => {
  for (const name of ['report', 'resume', 'note']) {
    const r1 = await render(ex(name), { output: ['docx'], out: path.join(dir, `${name}-orig`) });
    const read = await readFile(r1.files[0].path, { getBrowser, mediaDir: path.join(dir, `${name}-media`) });
    const v = validateSpec(read.spec);
    assert.ok(v.ok, `${name}: ${JSON.stringify(v.errors)}`);
    const src = JSON.parse(fs.readFileSync(ex(name), 'utf8'));
    if (name === 'report') {
      for (const s of src.sections) assert.ok(read.spec.sections.some((x) => x.heading === s.heading), `section ${s.heading}`);
      const t = read.spec.sections.flatMap((s) => s.blocks).find((b) => b.type === 'table');
      assert.deepEqual(t.columns, ['Segment', 'Revenue', 'Share']);
      assert.equal(t.rows[0][1], 23500000);
      assert.deepEqual(t.money, ['Revenue']);
    }
    if (name === 'resume') for (const j of src.experience) assert.match(read.text, new RegExp(j.points[0].slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    const f = path.join(dir, `${name}-draft.json`);
    fs.writeFileSync(f, JSON.stringify(read.spec));
    const r2 = await render(f, { output: ['docx'], out: path.join(dir, `${name}-again`) });
    assert.equal(r2.files[0].kind, 'docx');
  }
});

test('PowerPoint round trip keeps titles, bullets, chart data and notes', { skip }, async () => {
  const r1 = await render(ex('pitch-deck'), { output: ['pptx'], out: path.join(dir, 'deck') });
  const read = await readFile(r1.files[0].path, { getBrowser, mediaDir: path.join(dir, 'deck-media') });
  const s = read.spec.slides;
  assert.equal(s[0].layout, 'title');
  assert.equal(s[0].title, 'Opscode Agent');
  assert.equal(s[1].title, 'The problem');
  assert.equal(s[1].bullets.length, 3);
  const chart = s.find((x) => x.layout === 'chart');
  assert.deepEqual(chart.series[0].values, [12, 18, 26, 37, 48]);
  assert.ok(!s.some((x) => (x.bullets || []).some((b) => /^\d+ \/ \d+$/.test(b))), 'slide numbers are not bullets');
  const src = JSON.parse(fs.readFileSync(ex('pitch-deck'), 'utf8')).slides;
  const withNotes = src.findIndex((x) => x.notes);
  if (withNotes >= 0) assert.equal(s[withNotes].notes, src[withNotes].notes);
  assert.ok(validateSpec(read.spec).ok);
});

test('Excel round trip: same-row formulas come back as named formulas, totals row as totals', { skip }, async () => {
  const r1 = await render(ex('sales-log'), { output: ['xlsx'], out: path.join(dir, 'sales') });
  const read = await readFile(r1.files[0].path, {});
  const sh = read.spec.sheets[0];
  const amount = sh.columns.find((c) => c.header === 'Amount');
  assert.equal(amount.formula, '[qty] * [rate]');
  assert.equal(amount.type, 'money');
  assert.ok(sh.totals && Object.values(sh.totals).every((t) => t === 'sum'));
  assert.ok(!sh.rows.some((r) => /total/i.test(String(r.date ?? ''))), 'totals row is not data');
  assert.ok(validateSpec(read.spec).ok);
  // Add a row and render again: the formula fills it in.
  sh.rows.push({ ...sh.rows[0], qty: 10, rate: 100 });
  const f = path.join(dir, 'sales-edit.json');
  fs.writeFileSync(f, JSON.stringify(read.spec));
  const r2 = await render(f, { output: ['xlsx'], out: path.join(dir, 'sales-edit') });
  const again = await readFile(r2.files[0].path, {});
  assert.equal(again.spec.sheets[0].rows.length, sh.rows.length);
});

test('PDF text is read in order, page by page', { skip }, async () => {
  const r = await render(ex('invoice'), { output: ['pdf'], out: path.join(dir, 'inv') });
  const read = await readFile(r.files[0].path, { getBrowser });
  assert.match(read.text, /## Page 1/);
  assert.match(read.text, /TAX INVOICE/);
  assert.match(read.text, /Grand total ₹7,673\.00/);
  assert.equal(read.info.pages, 1);
});

test('doc_read pages the text and saves a draft spec', { skip }, async () => {
  const r1 = await render(ex('report'), { output: ['docx'], out: path.join(dir, 'paged') });
  const r = await runTool('doc_read', { path: r1.files[0].path, max_chars: 300 });
  assert.equal(r.ok, true);
  assert.match(r.text, /Text cut at 300 characters/);
  assert.ok(fs.existsSync(r.data.draft));
});

test('convert: markdown → docx and pdf, image → jpg resized, images → one PDF', { skip }, async () => {
  const md = path.join(dir, 'trip.md');
  fs.writeFileSync(md, '# Trip\n\nWe go **Friday**.\n\n| Day | Plan |\n|---|---|\n| Fri | Fort |\n');
  const a = await convert([md], 'docx', { out: path.join(dir, 'trip-out') });
  assert.match(fs.readFileSync(a.files[0].path).subarray(0, 2).toString(), /PK/);
  const b = await convert([md], 'pdf', { out: path.join(dir, 'trip-out') });
  assert.equal(b.files[0].kind, 'pdf');
  const png = (await render(ex('quote-card'), { output: ['png'], out: path.join(dir, 'card') })).files[0].path;
  const c = await convert([png], 'jpg', { width: 300, out: path.join(dir, 'small') });
  const buf = fs.readFileSync(c.files[0].path);
  assert.equal(buf[0], 0xff);
  const d = await convert([png, c.files[0].path], 'pdf', { out: path.join(dir, 'imgs') });
  assert.equal(d.files[0].pages, 2);
});

test('convert: PDF merge with page numbers, keep pages with a watermark, PDF → PNG pages', { skip }, async () => {
  const p1 = (await render(ex('report'), { output: ['pdf'], out: path.join(dir, 'r') })).files[0].path;
  const p2 = (await render(ex('letter'), { output: ['pdf'], out: path.join(dir, 'l') })).files[0].path;
  const m = await convert([p1, p2], 'pdf', { out: path.join(dir, 'merged'), pageNumbers: true });
  assert.equal(m.files[0].pages, 4);
  const k = await convert([p1], 'pdf', { pages: '2-3', watermark: 'DRAFT', out: path.join(dir, 'kept') });
  assert.equal((await pdflib.PDFDocument.load(fs.readFileSync(k.files[0].path))).getPageCount(), 2);
  await assert.rejects(convert([p1], 'pdf', { watermark: 'मसौदा' }), /English letters/);
  const imgs = await convert([p1], 'png', { pages: '1,3', width: 400, out: path.join(dir, 'pages') });
  assert.deepEqual(imgs.files.map((f) => f.page), [1, 3]);
  assert.equal(fs.readFileSync(imgs.files[0].path).readUInt32BE(16), 400);
});

test('doc_render with template_file fills the user\'s own Word file and reports missing fields', async () => {
  const tpl = path.join(dir, 'tpl.docx');
  const d = new docx.Document({ sections: [{ children: [new docx.Paragraph({ children: [new docx.TextRun('Dear {{'), new docx.TextRun({ text: 'name', bold: true }), new docx.TextRun('}}, ref {{ref}}')] })] }] });
  fs.writeFileSync(tpl, await docx.Packer.toBuffer(d));
  fs.writeFileSync(path.join(dir, 'fill.json'), JSON.stringify({ template_file: 'tpl.docx', file: 'filled', fields: { name: 'Asha' } }));
  const r = await runTool('doc_render', { spec: path.join(dir, 'fill.json') });
  assert.equal(r.ok, true, r.text);
  assert.match(r.text, /Not filled \(no value given\): \{\{ref\}\}/);
  const xml = readZip(path.join(dir, 'filled.docx')).get('word/document.xml').toString('utf8');
  assert.match(xml, /Dear Asha/);
  const direct = fillTemplate(tpl, { name: 'B', ref: 'R1' }, path.join(dir, 'filled2.docx'));
  assert.deepEqual(direct.missing, []);
});

test('doc_capture saves a local HTML page as PNG and PDF', { skip }, async () => {
  const html = path.join(dir, 'page.html');
  fs.writeFileSync(html, '<html><head><title>Hi</title></head><body><h1>Hello</h1></body></html>');
  const a = await runTool('doc_capture', { url: html, out: path.join(dir, 'cap.png'), width: 400 });
  assert.equal(a.ok, true, a.text);
  assert.equal(fs.readFileSync(path.join(dir, 'cap.png')).readUInt32BE(16), 800); // 2× pixels
  const b = await runTool('doc_capture', { url: html, out: path.join(dir, 'cap.pdf') });
  assert.match(b.text, /"Hi"/);
});
