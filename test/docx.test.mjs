import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { render } from '../src/render/index.mjs';
import { imageInfo } from '../src/render/word/assets.mjs';
import { findChrome, findOptional } from '../src/deps/locate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skip = findChrome() ? false : 'Chrome not installed';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-docx-'));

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

test('imageInfo reads PNG, GIF and JPEG sizes', () => {
  const png = Buffer.alloc(32); png[0] = 0x89; png.write('PNG', 1); png.writeUInt32BE(640, 16); png.writeUInt32BE(320, 20);
  assert.deepEqual(imageInfo(png), { type: 'png', width: 640, height: 320 });
  const gif = Buffer.alloc(32); gif.write('GIF89a'); gif.writeUInt16LE(20, 6); gif.writeUInt16LE(10, 8);
  assert.deepEqual(imageInfo(gif), { type: 'gif', width: 20, height: 10 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x30, 0x00, 0x40, 0x03, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageInfo(jpg), { type: 'jpg', width: 64, height: 48 });
  assert.equal(imageInfo(Buffer.from('RIFF....WEBPVP8 ........')), null);
});

test('report → docx: real headings, filled contents, repeated table header, chart picture, page numbers', { skip }, async () => {
  const dir = tmp();
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'report.json'), 'utf8'));
  spec.toc = true;
  spec.sections.push({ heading: 'Stock', blocks: [{ type: 'table', columns: ['Item', 'Qty'], rows: Array.from({ length: 60 }, (_, i) => [`Item ${i + 1}`, i]) }] });
  const file = path.join(dir, 'report.json');
  fs.writeFileSync(file, JSON.stringify(spec));
  const r = await render(file, { output: ['docx'], out: path.join(dir, 'out') });
  const f = r.files.find((x) => x.kind === 'docx');
  assert.ok(f && fs.existsSync(f.path));
  const z = unzip(f.path);
  const xml = z['word/document.xml'].toString('utf8');
  assert.match(xml, /w:pStyle w:val="Heading1"/);
  assert.match(xml, /TOC [^<]*\\o &quot;1-2&quot;/, 'contents field present');
  assert.match(xml, /<w:t[^>]*>Stock<\/w:t><w:tab\/><w:t[^>]*>\d+<\/w:t>/, 'contents pre-filled with page numbers');
  assert.match(xml, /Executive summary/);
  assert.match(xml, /w:tblHeader/, 'table header row repeats on new pages');
  assert.ok(Object.keys(z).some((n) => /^word\/media\/.+\.png$/.test(n)), 'chart embedded as a picture');
  const footer = Object.keys(z).filter((n) => /word\/footer\d*\.xml/.test(n)).map((n) => z[n].toString('utf8')).join('');
  assert.match(footer, /PAGE/);
  assert.match(z['word/styles.xml'].toString('utf8'), /w:styleId="Heading1"/);
  assert.doesNotMatch(xml, /w:line="\d+"(?![^>]*w:lineRule)/, 'every line spacing says auto (LibreOffice treats a bare value as exact)');
});

test('invoice → docx keeps GST maths, words and a UPI QR picture', { skip }, async () => {
  const dir = tmp();
  const r = await render(path.join(ROOT, 'examples', 'invoice.json'), { output: ['docx'], out: path.join(dir, 'inv') });
  const z = unzip(r.files[0].path);
  const xml = z['word/document.xml'].toString('utf8');
  assert.match(xml, /TAX INVOICE/);
  assert.match(xml, /₹7,673\.00/);
  assert.match(xml, /Rupees Seven Thousand Six Hundred Seventy Three Only/);
  assert.match(xml, /IGST/);
  assert.ok(Object.keys(z).some((n) => n.startsWith('word/media/')), 'QR picture embedded');
});

test('every document example converts to docx and opens in LibreOffice', { skip: skip || (findOptional().libreoffice ? false : 'LibreOffice not installed') }, async () => {
  const dir = tmp();
  const names = ['invoice', 'letter', 'note', 'report', 'resume', 'receipt', 'certificate'];
  for (const n of names) await render(path.join(ROOT, 'examples', `${n}.json`), { output: ['docx'], out: path.join(dir, n) });
  const bin = findOptional().libreoffice;
  execFileSync(bin, ['--headless', '--convert-to', 'pdf', '--outdir', dir, ...names.map((n) => path.join(dir, `${n}.docx`))], { stdio: 'ignore', timeout: 180000 });
  for (const n of names) assert.ok(fs.existsSync(path.join(dir, `${n}.pdf`)), `${n}.docx opened in LibreOffice`);
});
