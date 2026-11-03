// Rendering tests need Chrome; they are skipped when it is not installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../src/deps/locate.mjs';
import { render } from '../src/render/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = findChrome() ? false : 'Chrome not installed';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-render-'));
const pngSize = (file) => { const b = fs.readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const pdfPages = (file) => (fs.readFileSync(file, 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
const write = (dir, name, spec) => { const f = path.join(dir, name); fs.writeFileSync(f, JSON.stringify(spec)); return f; };

test('invoice renders to a one-page PDF with engine-computed totals', { skip }, async () => {
  const dir = tmp();
  fs.copyFileSync(path.join(ROOT, 'examples', 'invoice.json'), path.join(dir, 'inv.json'));
  const r = await render(path.join(dir, 'inv.json'), { output: ['pdf'], out: path.join(dir, 'invoice') });
  assert.equal(r.pages, 1);
  assert.equal(pdfPages(path.join(dir, 'invoice.pdf')), 1);
  assert.equal(r.computed.invoice.grandTotal, 7673);
  assert.equal(r.computed.invoice.interState, true);
  assert.deepEqual(r.issues.filter((i) => i.severity === 'error'), []);
});

test('long tables paginate with a page per sheet of rows', { skip }, async () => {
  const dir = tmp();
  const rows = Array.from({ length: 90 }, (_, i) => [`Item ${i + 1}`, i + 1, (i + 1) * 100]);
  const f = write(dir, 'long.json', { title: 'Stock list', sections: [{ heading: 'All items', blocks: [{ type: 'paragraph', text: 'Every item in stock.' }, { type: 'table', columns: ['Item', 'Qty', 'Value'], rows, money: ['Value'], total: true }] }] });
  const r = await render(f, { output: ['pdf', 'png'], out: path.join(dir, 'long') });
  assert.ok(r.pages >= 3, `pages ${r.pages}`);
  assert.equal(pdfPages(path.join(dir, 'long.pdf')), r.pages);
  assert.ok(fs.existsSync(path.join(dir, 'long-p1.png')) && fs.existsSync(path.join(dir, `long-p${r.pages}.png`)));
  assert.deepEqual(r.issues.filter((i) => i.severity === 'error'), []);
});

test('report: cover + content pages, standalone HTML and markdown', { skip }, async () => {
  const dir = tmp();
  fs.copyFileSync(path.join(ROOT, 'examples', 'report.json'), path.join(dir, 'report.json'));
  const r = await render(path.join(dir, 'report.json'), { output: ['pdf', 'html'], out: path.join(dir, 'report') });
  assert.ok(r.pages >= 2);
  const html = fs.readFileSync(path.join(dir, 'report.html'), 'utf8');
  assert.match(html, /data:font\/woff2;base64,/);
  assert.doesNotMatch(html, /file:\/\//);
  assert.ok(r.contactSheet && fs.existsSync(r.contactSheet));
});

test('every image example renders at its exact size without layout errors', { skip }, async () => {
  const dir = tmp();
  const sizes = { 'social-post': [1080, 1080], offer: [1080, 1080], 'youtube-thumbnail': [1280, 720], 'quote-card': [1080, 1080], infographic: [1080, 1350], 'business-card': [1050, 600] };
  for (const [name, size] of Object.entries(sizes)) {
    fs.copyFileSync(path.join(ROOT, 'examples', `${name}.json`), path.join(dir, `${name}.json`));
    const r = await render(path.join(dir, `${name}.json`), { output: ['png'], out: path.join(dir, name) });
    assert.deepEqual(pngSize(path.join(dir, `${name}.png`)), size, name);
    assert.deepEqual(r.issues.filter((i) => i.severity === 'error'), [], name);
  }
});

test('text that cannot fit is reported, short text is not', { skip }, async () => {
  const dir = tmp();
  const ok = await render(write(dir, 'a.json', { template: 'social-post', headline: 'Big *sale* today' }), { preview: true });
  assert.deepEqual(ok.issues, []);
  const huge = await render(write(dir, 'b.json', { template: 'youtube-thumbnail', headline: 'word '.repeat(80) }), { preview: true });
  assert.ok(huge.issues.some((i) => i.severity === 'error' && /does not fit/.test(i.problem)));
});

test('missing image at render time is a clear error; Word comes out next to the PDF', { skip }, async () => {
  const dir = tmp();
  await assert.rejects(render(write(dir, 'c.json', { template: 'social-post', headline: 'x', image: 'nope.png' })), (e) => e.details?.errors?.[0]?.problem.includes('image file not found'));
  fs.copyFileSync(path.join(ROOT, 'examples', 'letter.json'), path.join(dir, 'letter.json'));
  const r = await render(path.join(dir, 'letter.json'), { output: ['pdf', 'docx'], out: path.join(dir, 'letter') });
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(r.files.map((f) => f.kind).sort(), ['docx', 'pdf']);
});

test('note renders to markdown without a browser', async () => {
  const dir = tmp();
  fs.copyFileSync(path.join(ROOT, 'examples', 'note.json'), path.join(dir, 'note.json'));
  const r = await render(path.join(dir, 'note.json'), { output: ['md', 'txt'], out: path.join(dir, 'note') });
  const md = fs.readFileSync(path.join(dir, 'note.md'), 'utf8');
  assert.match(md, /^# Team offsite plan/);
  assert.match(md, /\*\*Friday 20 Nov\*\*/);
  assert.match(md, /\| Day \| Plan \|/);
  assert.match(fs.readFileSync(path.join(dir, 'note.txt'), 'utf8'), /^TEAM OFFSITE PLAN/);
  assert.equal(r.files.length, 2);
});
