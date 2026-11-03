// doc_convert: one tool for the everyday conversions.
//   text/markdown/html/Word/PowerPoint/Excel/CSV/PDF → pdf, docx, md, txt, png, xlsx, csv, pptx
//   images ↔ png/jpg/webp (resize, compress), images → one PDF, PDF → page images
//   PDF tools: merge, pick pages, page numbers, watermark
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { pdflib } from '../../vendor/engine.mjs';
import { readFile, pageList } from '../read/index.mjs';
import { openPdf, pdfPagePng } from '../read/pdf.mjs';
import { render } from '../render/index.mjs';
import { findOptional, HOME_DIR } from '../deps/locate.mjs';
import { launch } from '../render/browser.mjs';

const run = promisify(execFile);
const IMG = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
const OFFICE = ['docx', 'pptx', 'xlsx'];
const TARGETS = ['pdf', 'docx', 'pptx', 'xlsx', 'csv', 'md', 'txt', 'html', 'png', 'jpg', 'webp'];
const norm = (e) => ({ jpeg: 'jpg', htm: 'html', markdown: 'md', xlsm: 'xlsx', tsv: 'csv' }[e] || e);

export class ConvertError extends Error { constructor(message, fix) { super(message); this.fix = fix; } }

function outPath(input, to, out, suffix = '') {
  if (out) { const o = path.resolve(out); return path.extname(o) ? o : `${o}.${to}`; }
  const base = path.join(path.dirname(input), path.basename(input, path.extname(input)) + suffix);
  let p = `${base}.${to}`;
  for (let n = 2; p === path.resolve(input) || fs.existsSync(p); n++) p = `${base}-${n}.${to}`;
  return p;
}

/**
 * inputs: [paths]; to: target format; options: { out, pages, width, quality, watermark, pageNumbers, exact }
 * Returns { files: [{ path, kind, pages? }], notes: [] }.
 */
export async function convert(inputs, to, options = {}) {
  to = norm(String(to || '').toLowerCase().replace(/^\./, ''));
  if (!TARGETS.includes(to)) throw new ConvertError(`cannot convert to "${to}"`, `use one of: ${TARGETS.join(', ')}`);
  inputs = inputs.map((p) => path.resolve(p));
  for (const p of inputs) if (!fs.existsSync(p)) throw new ConvertError(`file not found: ${p}`, 'check the path');
  const exts = inputs.map((p) => norm(path.extname(p).slice(1).toLowerCase()));
  const from = exts[0];
  const notes = [];
  let browser = null;
  const getBrowser = async () => (browser ||= await launch());
  try {
    // ── Several inputs ──
    if (inputs.length > 1) {
      if (to === 'pdf' && exts.every((e) => e === 'pdf')) return { files: [await pdfMerge(inputs, outPath(inputs[0], 'pdf', options.out, '-merged'), options)], notes };
      if (to === 'pdf' && exts.every((e) => IMG.includes(e))) return { files: [await imagesToPdf(await getBrowser(), inputs, outPath(inputs[0], 'pdf', options.out, '-images'))], notes };
      // Otherwise convert each file on its own.
      const files = [];
      for (const p of inputs) files.push(...(await convert([p], to, { ...options, out: undefined })).files);
      return { files, notes };
    }
    const input = inputs[0];
    // ── Images ──
    if (IMG.includes(from)) {
      if (to === 'pdf') return { files: [await imagesToPdf(await getBrowser(), inputs, outPath(input, 'pdf', options.out))], notes };
      if (!['png', 'jpg', 'webp'].includes(to)) throw new ConvertError(`an image can be converted to png, jpg, webp or pdf, not ${to}`, 'pick one of those');
      return { files: [await imageConvert(await getBrowser(), input, outPath(input, to, options.out, from === to ? '-resized' : ''), to, options)], notes };
    }
    // ── PDF ──
    if (from === 'pdf') {
      if (['png', 'jpg', 'webp'].includes(to)) return { files: await pdfToImages(await getBrowser(), input, to, options), notes };
      if (to === 'pdf') return { files: [await pdfEdit(input, outPath(input, 'pdf', options.out, '-edited'), options)], notes };
    }
    // ── HTML exactly as a browser shows it ──
    if (from === 'html' && ['pdf', 'png', 'jpg', 'webp'].includes(to)) return { files: [await htmlExact(await getBrowser(), input, outPath(input, to, options.out), to, options)], notes };
    // ── Office → PDF exactly, through LibreOffice when installed ──
    if (OFFICE.includes(from) && to === 'pdf' && options.exact !== false) {
      const lo = findOptional().libreoffice;
      if (lo) return { files: [await officeToPdf(lo, input, outPath(input, 'pdf', options.out))], notes };
      notes.push('LibreOffice is not installed, so the file was re-made from its content with a theme (the original styling is not kept). Install LibreOffice for exact copies.');
    }
    if (from === 'csv' && to === 'csv') throw new ConvertError('the file is already CSV', 'pick another format');
    // ── Everything else: read into a spec, render it in the new format ──
    return { files: await viaSpec(input, to, options, getBrowser, notes), notes };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

async function viaSpec(input, to, options, getBrowser, notes) {
  const base = path.basename(input, path.extname(input));
  fs.mkdirSync(path.join(HOME_DIR, 'cache'), { recursive: true });
  const mediaDir = fs.mkdtempSync(path.join(HOME_DIR, 'cache', 'convert-'));
  const r = await readFile(input, { mediaDir, getBrowser, maxChars: 1e9 });
  if (!r.spec) throw new ConvertError(`${path.extname(input)} files cannot become ${to}`, 'try pdf');
  const spec = r.spec;
  const kindTargets = { document: ['pdf', 'docx', 'md', 'txt', 'html', 'png'], text: ['pdf', 'docx', 'md', 'txt', 'html', 'png'], presentation: ['pptx', 'pdf', 'png'], spreadsheet: ['xlsx', 'csv', 'pdf'] };
  const kind = r.kind === 'text' ? 'text' : r.kind;
  if (!kindTargets[kind]?.includes(to)) throw new ConvertError(`a ${kind} cannot be converted to ${to}`, `possible: ${kindTargets[kind].join(', ')}`);
  if (['md', 'txt'].includes(to) && !['custom', 'note'].includes(spec.template)) spec.template = 'custom';
  if (r.info?.scanned) notes.push('This PDF has no text layer (scanned), so there was nothing to convert.');
  // The temporary spec sits next to the input so relative image paths keep working.
  const tmpSpec = path.join(path.dirname(input), `.${base}.convert-${process.pid}.json`);
  fs.writeFileSync(tmpSpec, JSON.stringify({ ...spec, output: [to] }));
  try {
    const target = outPath(input, to, options.out);
    const res = await render(tmpSpec, { output: [to], out: target.replace(/\.[^.]+$/, '') });
    return res.files.map(({ path: p, kind: k, pages, page }) => ({ path: p, kind: k, pages, page }));
  } finally {
    fs.rmSync(tmpSpec, { force: true });
  }
}

async function officeToPdf(lo, input, target) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-lo-'));
  try {
    const profile = pathToFileURL(path.join(HOME_DIR, 'lo-profile')).href;
    await run(lo, [`-env:UserInstallation=${profile}`, '--headless', '--convert-to', 'pdf', '--outdir', dir, input], { timeout: 180000 });
    const made = path.join(dir, `${path.basename(input, path.extname(input))}.pdf`);
    if (!fs.existsSync(made)) throw new ConvertError('LibreOffice could not convert this file', 'check that it opens in Word/Excel/PowerPoint; it may be damaged or password-protected');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(made, target);
    const doc = await pdflib.PDFDocument.load(fs.readFileSync(target), { ignoreEncryption: true });
    return { path: target, kind: 'pdf', pages: doc.getPageCount() };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── Images ────────────────────────────────────────────────────────────────

async function imageConvert(browser, input, target, to, { width, quality = 85 } = {}) {
  const page = await browser.newPage();
  try {
    await page.goto(pathToFileURL(input).href);
    const b64 = await page.evaluate(async ({ to, width, quality }) => {
      const img = document.querySelector('img') || document.images[0];
      await img.decode();
      const w = width ? Math.min(+width, img.naturalWidth * 4) : img.naturalWidth;
      const h = Math.round((img.naturalHeight * w) / img.naturalWidth);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      if (to === 'jpg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); } // JPEG has no transparency
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      return c.toDataURL(to === 'jpg' ? 'image/jpeg' : `image/${to}`, Math.max(0.1, Math.min(1, quality / 100))).split(',')[1];
    }, { to, width: width ? +width : 0, quality: +quality });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(b64, 'base64'));
    return { path: target, kind: to };
  } finally { await page.close().catch(() => {}); }
}

async function imagesToPdf(browser, inputs, target) {
  const page = await browser.newPage();
  try {
    const pages = inputs.map((p) => `<section><img src="${pathToFileURL(p).href}"/></section>`).join('');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-img-')), 'index.html');
    fs.writeFileSync(file, `<!doctype html><html><head><style>@page{size:A4;margin:10mm}html,body{margin:0}section{height:277mm;display:flex;align-items:center;justify-content:center;break-after:page}section:last-child{break-after:auto}img{max-width:100%;max-height:100%;object-fit:contain}</style></head><body>${pages}</body></html>`);
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await page.pdf({ path: target, format: 'A4', margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' }, printBackground: true });
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    return { path: target, kind: 'pdf', pages: inputs.length };
  } finally { await page.close().catch(() => {}); }
}

// ── HTML exactly ──────────────────────────────────────────────────────────

async function htmlExact(browser, input, target, to, { width = 1280 } = {}) {
  const page = await browser.newPage({ viewport: { width: +width || 1280, height: 900 } });
  try {
    await page.goto(pathToFileURL(input).href, { waitUntil: 'load', timeout: 60000 });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (to === 'pdf') { await page.pdf({ path: target, format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' } }); return { path: target, kind: 'pdf' }; }
    const buf = await page.screenshot({ fullPage: true, type: to === 'jpg' ? 'jpeg' : 'png', ...(to === 'jpg' ? { quality: 88 } : {}) });
    if (to === 'webp') { fs.writeFileSync(`${target}.png`, buf); const r = await imageConvert(browser, `${target}.png`, target, 'webp', {}); fs.rmSync(`${target}.png`); return r; }
    fs.writeFileSync(target, buf);
    return { path: target, kind: to };
  } finally { await page.close().catch(() => {}); }
}

// ── PDF ───────────────────────────────────────────────────────────────────

async function pdfToImages(browser, input, to, { pages, width = 1240, out } = {}) {
  const doc = await openPdf(browser, input);
  try {
    const list = pageList(pages, doc.pages);
    if (!list.length) throw new ConvertError(`no such pages; the PDF has ${doc.pages}`, `use pages between 1 and ${doc.pages}`);
    const files = [];
    const base = out ? path.resolve(out).replace(/\.[^.]+$/, '') : path.join(path.dirname(input), path.basename(input, '.pdf'));
    for (const n of list) {
      const png = await pdfPagePng(doc, n, { width: +width || 1240 });
      const target = list.length > 1 ? `${base}-p${n}.${to}` : `${base}.${to}`;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (to === 'png') fs.writeFileSync(target, png);
      else { fs.writeFileSync(`${target}.tmp.png`, png); await imageConvert(browser, `${target}.tmp.png`, target, to, {}); fs.rmSync(`${target}.tmp.png`); }
      files.push({ path: target, kind: to, page: n });
    }
    return files;
  } finally { await doc.close(); }
}

async function loadPdf(file) {
  try { return await pdflib.PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: false }); }
  catch (e) { throw new ConvertError(`${path.basename(file)} could not be opened${/encrypt/i.test(e.message) ? ' (it is password-protected)' : ''}`, 'use an unprotected PDF'); }
}

async function pdfMerge(inputs, target, options) {
  const out = await pdflib.PDFDocument.create();
  for (const f of inputs) {
    const src = await loadPdf(f);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  await stamp(out, options);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, await out.save());
  return { path: target, kind: 'pdf', pages: out.getPageCount() };
}

/** Pick pages, add page numbers and/or a watermark. */
async function pdfEdit(input, target, options) {
  if (!options.pages && !options.pageNumbers && !options.watermark) throw new ConvertError('the file is already a PDF', 'to change it, give "pages" (e.g. "1-3" to keep those pages), "page_numbers": true, or "watermark": "DRAFT"; to merge, give several PDFs');
  const src = await loadPdf(input);
  const out = await pdflib.PDFDocument.create();
  const list = pageList(options.pages, src.getPageCount());
  if (!list.length) throw new ConvertError(`no such pages; the PDF has ${src.getPageCount()}`, `use pages between 1 and ${src.getPageCount()}`);
  (await out.copyPages(src, list.map((n) => n - 1))).forEach((p) => out.addPage(p));
  await stamp(out, options);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, await out.save());
  return { path: target, kind: 'pdf', pages: out.getPageCount() };
}

async function stamp(doc, { pageNumbers, watermark } = {}) {
  if (!pageNumbers && !watermark) return;
  const { StandardFonts, rgb, degrees } = pdflib;
  if (watermark && /[^\x20-\x7E]/.test(watermark)) throw new ConvertError('the watermark can only use English letters, digits and basic punctuation', 'write it in English, e.g. "DRAFT" or "CONFIDENTIAL"');
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const { width, height } = p.getSize();
    if (watermark) {
      const size = Math.min(110, (Math.hypot(width, height) * 0.75) / Math.max(4, watermark.length) / 0.6);
      const w = font.widthOfTextAtSize(watermark, size);
      const a = Math.atan2(height, width);
      p.drawText(watermark, { x: width / 2 - (Math.cos(a) * w) / 2, y: height / 2 - (Math.sin(a) * w) / 2, size, font, color: rgb(0.6, 0.6, 0.6), opacity: 0.22, rotate: degrees((a * 180) / Math.PI) });
    }
    if (pageNumbers) {
      const t = `${i + 1} / ${pages.length}`;
      p.drawText(t, { x: width / 2 - font.widthOfTextAtSize(t, 9) / 2, y: 14, size: 9, font, color: rgb(0.35, 0.38, 0.45) });
    }
  });
}
