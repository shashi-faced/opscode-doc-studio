import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateSpec } from '../src/schema/validate.mjs';
import { buildDeck } from '../src/render/slides/layout.mjs';
import { resolveTheme } from '../src/render/theme.mjs';
import { render } from '../src/render/index.mjs';
import { findChrome, findOptional } from '../src/deps/locate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = findChrome() ? false : 'Chrome not installed';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-slides-'));
const deckOf = (input) => { const { spec } = validateSpec(input); return buildDeck(spec, resolveTheme(spec)); };

/** Minimal zip reader (central directory) → { name: Buffer }. */
function unzip(file) {
  const b = fs.readFileSync(file);
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  const count = b.readUInt16LE(e + 10);
  let p = b.readUInt32LE(e + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), nameLen = b.readUInt16LE(p + 28), extra = b.readUInt16LE(p + 30), comment = b.readUInt16LE(p + 32), off = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    const lh = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28);
    const data = b.subarray(lh, lh + size);
    out[name] = method === 8 ? zlib.inflateRawSync(data) : data;
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

test('every layout produces elements; long content splits evenly into (cont.) slides', () => {
  const d = deckOf({ slides: [
    { layout: 'title', title: 'T' }, { layout: 'section', title: 'S' },
    { layout: 'bullets', title: 'B', bullets: Array.from({ length: 10 }, (_, i) => `point ${i}`) },
    { layout: 'two-column', title: 'C', left: { heading: 'L', bullets: ['a'] }, right: { text: 'r' } },
    { layout: 'chart', title: 'G', chart: 'bar', labels: ['a', 'b'], series: [{ name: 's', values: [1, 2] }] },
    { layout: 'table', title: 'R', columns: ['a'], rows: Array.from({ length: 14 }, (_, i) => [`r${i}`]) },
    { layout: 'stats', title: 'N', stats: ['12k users', '4.8★ rating'] }, { layout: 'quote', quote: 'Q', author: 'A' },
    { layout: 'timeline', title: 'L', steps: Array.from({ length: 8 }, (_, i) => `s${i}`) },
    { layout: 'team', title: 'P', people: ['A B', 'C D'] }, { layout: 'comparison', title: 'V', options: [{ name: 'x', points: ['1'] }, { name: 'y', points: ['2'] }] },
    { layout: 'closing', title: 'Bye' },
  ] });
  assert.deepEqual(d.slides.map((s) => s.kind), ['title', 'section', 'bullets', 'bullets', 'two-column', 'chart', 'table', 'table', 'stats', 'quote', 'timeline', 'timeline', 'team', 'comparison', 'closing']);
  assert.deepEqual(d.slides.filter((s) => s.kind === 'bullets').map((s) => s.els.find((e) => e.t === 'bullets').items.length), [5, 5]);
  assert.deepEqual(d.slides.filter((s) => s.kind === 'table').map((s) => s.els.find((e) => e.t === 'table').rows.length), [7, 7]);
  assert.match(d.slides[3].els.find((e) => e.t === 'text').runs.map((r) => r.text).join(''), /\(cont\.\)$/);
  for (const s of d.slides) for (const e of s.els) assert.ok(e.x >= -2 && e.y >= -2 && e.x + e.w <= 15.5 && e.y + e.h <= 9.5, `${s.kind} element in bounds`);
});

test('pitch deck → PPTX with native chart and notes, PDF and 1920×1080 PNGs', { skip }, async () => {
  const dir = tmp();
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'pitch-deck.json'), 'utf8'));
  spec.slides[1].notes = 'Say this out loud.';
  fs.writeFileSync(path.join(dir, 'deck.json'), JSON.stringify(spec));
  const r = await render(path.join(dir, 'deck.json'), { output: ['pptx', 'pdf', 'png'], out: path.join(dir, 'deck') });
  assert.equal(r.pages, 9);
  assert.deepEqual(r.issues, []);
  const z = unzip(path.join(dir, 'deck.pptx'));
  assert.equal(Object.keys(z).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length, 9);
  assert.ok(Object.keys(z).some((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n)), 'native chart');
  assert.ok(Object.keys(z).some((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n) && z[n].toString().includes('Say this out loud.')), 'speaker notes');
  const png = fs.readFileSync(path.join(dir, 'deck-p1.png'));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1920, 1080]);
  assert.equal((fs.readFileSync(path.join(dir, 'deck.pdf'), 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, 9);
});

test('long titles are shrunk in Chrome and the fitted size is written into the PPTX', { skip }, async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'd.json'), JSON.stringify({ slides: [{ layout: 'title', title: 'A very long presentation title that keeps going and going well past what fits on two lines of a title slide' }] }));
  const r = await render(path.join(dir, 'd.json'), { output: ['pptx'], out: path.join(dir, 'd') });
  const xml = unzip(path.join(dir, 'd.pptx'))['ppt/slides/slide1.xml'].toString();
  const sizes = [...xml.matchAll(/sz="(\d+)"/g)].map((m) => +m[1] / 100);
  assert.ok(sizes.some((s) => s < 46 && s > 15), `fitted title size, got ${sizes}`);
  assert.ok(r.issues.every((i) => i.severity !== 'error'));
});

test('LibreOffice opens the PPTX and renders every slide', { skip: skip || (findOptional().libreoffice ? false : 'LibreOffice not installed') }, async () => {
  const dir = tmp();
  fs.copyFileSync(path.join(ROOT, 'examples', 'lesson.json'), path.join(dir, 'lesson.json'));
  const r = await render(path.join(dir, 'lesson.json'), { output: ['pptx'], out: path.join(dir, 'lesson') });
  execFileSync(findOptional().libreoffice, ['--headless', '--convert-to', 'pdf', '--outdir', path.join(dir, 'lo'), path.join(dir, 'lesson.pptx')], { stdio: 'ignore', timeout: 120000 });
  const pdf = fs.readFileSync(path.join(dir, 'lo', 'lesson.pdf'), 'latin1');
  assert.equal((pdf.match(/\/Type\s*\/Page[^s]/g) || []).length, r.pages);
});
