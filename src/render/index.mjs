// Spec → files. Builds HTML in a temp folder (opened from disk so fonts load),
// lets the page runtime lay it out, then writes PDF / PNG / JPG / WebP / HTML / MD / TXT.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateFile } from '../schema/validate.mjs';
import { IMAGE_SIZES } from '../schema/spec.mjs';
import { HOME_DIR } from '../deps/locate.mjs';
import { resolveTheme, FONT_DIR } from './theme.mjs';
import { documentHtml, imageHtml, pageSize, MM_PX } from './html/page.mjs';
import { renderDocument } from './html/documents.mjs';
import { renderImage } from './html/images.mjs';
import { renderText } from './text.mjs';
import { launch, openBuilt, UserError } from './browser.mjs';
import { buildWorkbook } from './sheets/model.mjs';
import { writeXlsx, displayValue } from './sheets/xlsx.mjs';
import { writeCsv, sheetsToDocSpec, chartSvg, sheetIssues, sheetSummary } from './sheets/index.mjs';
import { fontFaceCss } from './theme.mjs';
import { buildDeck } from './slides/layout.mjs';
import { deckHtml } from './slides/html.mjs';
import { writePptx } from './slides/pptx.mjs';
import { writeDocx } from './word/docx.mjs';

export { UserError };
const BROWSER_OUTPUTS = new Set(['pdf', 'png', 'jpg', 'webp', 'html']);
const LATER = {};
// Keeps letters of any script (Hindi titles stay readable), drops punctuation.
const slugify = (s) => String(s || 'document').toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s-]/gu, '').trim().replace(/[\s_]+/g, '-').slice(0, 60) || 'document';

/** Validate and turn a spec into HTML (no browser). */
export function buildPage(specFile) {
  const v = validateFile(specFile);
  if (!v.ok) throw new UserError('The spec has errors; run doc_validate and fix them first.', 'call doc_validate and fix each error', { errors: v.errors, warnings: v.warnings });
  const baseDir = path.dirname(path.resolve(specFile));
  if (v.spec.kind === 'spreadsheet') {
    // The workbook is computed once; its printable version is a document of tables.
    const spec = v.spec;
    const theme = resolveTheme(spec);
    const ctx = { theme, baseDir, currency: spec.currency, locale: spec.locale, spec };
    const workbook = buildWorkbook(spec);
    const page = buildPageFrom(sheetsToDocSpec(workbook, spec, displayValue, ctx), baseDir);
    return { ...page, spec, ctx, workbook, warnings: [...v.warnings, ...theme.warnings.map((m) => ({ path: 'brand.color', message: m }))] };
  }
  const page = buildPageFrom(v.spec, baseDir);
  return { ...page, warnings: [...v.warnings, ...page.ctx.theme.warnings.map((m) => ({ path: 'brand.color', message: m }))] };
}

/** HTML for an already-validated spec. */
function buildPageFrom(spec, baseDir) {
  const theme = resolveTheme(spec);
  const ctx = { theme, baseDir, currency: spec.currency, locale: spec.locale, spec };
  const fontUrl = pathToFileURL(FONT_DIR).href;
  let html, kind, size;
  if (spec.kind === 'image') {
    size = Array.isArray(spec.size) ? spec.size : IMAGE_SIZES[spec.size] || IMAGE_SIZES['instagram-post'];
    const r = renderImage(spec, ctx, size);
    html = imageHtml({ title: spec.title || spec.headline, theme, size, canvas: r.canvas, extraCss: r.css, fontUrl, canvasClass: r.cls || '' });
    kind = 'image';
  } else if (spec.kind === 'document' || spec.kind === 'text') {
    const r = renderDocument(spec, ctx);
    html = documentHtml({ title: spec.title, theme, page: spec.page, flow: r.flow, head: r.head || '', foot: r.foot || '', extraCss: r.css || '', fontUrl });
    const [wmm, hmm] = pageSize(spec.page);
    size = [wmm * MM_PX, hmm * MM_PX];
    kind = 'document';
  } else if (spec.kind === 'presentation') {
    const deck = buildDeck(spec, theme);
    return { spec, ctx, html: deckHtml(deck, ctx, { title: spec.title }), kind: 'deck', size: [1280, 720], deck };
  } else {
    throw new UserError(`Rendering ${spec.kind}s is not available in this version yet.`, 'documents, images, spreadsheets and presentations can be rendered');
  }
  return { spec, ctx, html, kind, size };
}

/** Remote (https) slide images downloaded into the build folder so PowerPoint can embed them. */
async function localImages(deck, dir) {
  const out = {};
  const urls = [...new Set(deck.slides.flatMap((s) => s.els.filter((e) => e.t === 'image' && /^https?:/i.test(e.src)).map((e) => e.src)))];
  for (const [i, url] of urls.entries()) {
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 15 * 1024 * 1024) continue;
      const ext = (res.headers.get('content-type') || '').includes('png') ? 'png' : (res.headers.get('content-type') || '').includes('webp') ? 'webp' : 'jpg';
      const file = path.join(dir, `img-${i}.${ext}`);
      fs.writeFileSync(file, buf);
      out[url] = file;
    } catch { /* missing remote image: the slide keeps its layout without it */ }
  }
  return out;
}

/** Chart images for the .xlsx: SVG → PNG in Chrome (with the packaged fonts). */
async function chartImages(browser, workbook, ctx, buildDir) {
  const out = {};
  for (const m of workbook.sheets) {
    const c = chartSvg(m, ctx.theme, ctx);
    if (!c) continue;
    const file = path.join(buildDir, `chart-${Object.keys(out).length}.html`);
    fs.writeFileSync(file, `<!doctype html><html><head><meta charset="utf-8"><style>${fontFaceCss()}body{margin:0;background:#fff;font-family:Hind,sans-serif}h3{font:600 16px Poppins,Hind,sans-serif;margin:10px 14px 0;color:#0f172a}</style></head><body><div id="c" style="width:${c.width}px"><h3>${String(c.title).replace(/</g, '&lt;')}</h3>${c.svg}</div></body></html>`);
    const page = await browser.newPage({ viewport: { width: c.width, height: c.height + 40 }, deviceScaleFactor: 2 });
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const el = await page.$('#c');
    out[m.name] = { png: await el.screenshot({ type: 'png' }), width: c.width, height: c.height + 36 };
    await page.close();
  }
  return out;
}

function outBase(spec, specFile, out) {
  const dir = path.dirname(path.resolve(specFile));
  const byTemplate = {
    resume: spec.name && `${spec.name} resume`, invoice: spec.number && `invoice ${spec.number}`, quotation: spec.number && `quotation ${spec.number}`,
    receipt: spec.number && `receipt ${spec.number}`, certificate: spec.recipient && `certificate ${spec.recipient}`, letter: spec.subject,
    'business-card': spec.name && `${spec.name} card`,
  }[spec.template];
  const raw = out || spec.file || path.join('out', slugify(byTemplate || spec.title || spec.headline || spec.name || spec.template));
  return path.resolve(dir, String(raw).replace(/\.(pdf|png|jpe?g|webp|html?|md|txt|docx|xlsx|pptx|csv)$/i, ''));
}

function writeBuild(html) {
  const dir = path.join(HOME_DIR, 'build', crypto.randomBytes(6).toString('hex'));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, html);
  return { dir, file };
}

/** Self-contained HTML: fonts and local images inlined as data URLs. */
async function portableHtml(page) {
  let html = await page.evaluate(() => { document.querySelectorAll('script,template').forEach((s) => s.remove()); return `<!doctype html>\n${document.documentElement.outerHTML}`; });
  const mime = { woff2: 'font/woff2', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
  html = html.replace(/(url\(['"]?|src=")(file:\/\/[^'")]+)/g, (m, pre, url) => {
    try {
      const p = fileURLToPath(url.replace(/&amp;/g, '&'));
      const ext = path.extname(p).slice(1).toLowerCase();
      if (!mime[ext] || !fs.existsSync(p)) return m;
      return `${pre}data:${mime[ext]};base64,${fs.readFileSync(p).toString('base64')}`;
    } catch { return m; }
  });
  return html;
}

export async function contactSheet(browser, shots, { cols, label }) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
  const cells = shots.map((b, i) => `<figure><img src="data:image/png;base64,${b.toString('base64')}"/><figcaption>${label(i)}</figcaption></figure>`).join('');
  await page.setContent(`<html><body style="margin:0;background:#e5e7eb;font:13px sans-serif"><div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:14px;padding:14px;width:1200px;box-sizing:border-box">${cells}</div><style>figure{margin:0;text-align:center}img{max-width:100%;box-shadow:0 2px 8px rgba(0,0,0,.25);background:#fff}figcaption{margin-top:4px;color:#334155}</style></body></html>`, { waitUntil: 'load' });
  const buf = await page.screenshot({ fullPage: true, type: 'png' });
  await page.close();
  return buf;
}

/**
 * Render a spec file. options: { output: ['pdf', …] (default spec.output), out, preview: true (no files, issues + contact sheet) }
 * Returns { files, issues, pages, warnings, skipped, contactSheet?, spec }.
 */
export async function render(specFile, { output, out, preview = false, onProgress = () => {} } = {}) {
  const built = buildPage(specFile);
  const { spec, ctx, kind, size } = built;
  const wanted = preview ? [] : (output && output.length ? output : spec.output);
  const skipped = wanted.filter((o) => LATER[o]).map((o) => `${LATER[o]} is not available in this version yet`);
  const textOuts = wanted.filter((o) => o === 'md' || o === 'txt');
  const sheetOuts = built.workbook ? wanted.filter((o) => o === 'xlsx' || o === 'csv') : [];
  const needCharts = sheetOuts.includes('xlsx') && built.workbook.sheets.some((m) => m.chart);
  const needPptx = Boolean(built.deck) && wanted.includes('pptx');
  const needDocx = kind === 'document' && wanted.includes('docx');
  const browserOuts = wanted.filter((o) => BROWSER_OUTPUTS.has(o));
  const files = [];
  const base = outBase(spec, specFile, out);
  fs.mkdirSync(path.dirname(base), { recursive: true });

  for (const o of textOuts) {
    const text = renderText(spec, ctx, o);
    if (text === null) { skipped.push(`${o.toUpperCase()} is not available for the "${spec.template}" template`); continue; }
    fs.writeFileSync(`${base}.${o}`, text);
    files.push({ path: `${base}.${o}`, kind: o, bytes: Buffer.byteLength(text) });
  }

  if (sheetOuts.includes('csv')) files.push(...writeCsv(built.workbook, base));
  if (sheetOuts.includes('xlsx') && !needCharts) {
    await writeXlsx(built.workbook, `${base}.xlsx`, { spec, theme: ctx.theme, ctx });
    files.push({ path: `${base}.xlsx`, kind: 'xlsx', sheets: built.workbook.sheets.length });
  }

  let issues = [], pages = 0, sheet = null;
  if (browserOuts.length || preview || needCharts || needPptx || needDocx) {
    const { dir, file } = writeBuild(built.html);
    const browser = await launch();
    try {
      if (needCharts) {
        onProgress({ step: 'charts' });
        const images = await chartImages(browser, built.workbook, ctx, dir);
        await writeXlsx(built.workbook, `${base}.xlsx`, { spec, theme: ctx.theme, ctx, chartImages: images });
        files.push({ path: `${base}.xlsx`, kind: 'xlsx', sheets: built.workbook.sheets.length });
      }
      if (!browserOuts.length && !preview && !needPptx && !needDocx) return finish();
      onProgress({ step: 'layout' });
      const view = kind === 'image' ? { width: size[0], height: size[1] } : { width: size[0] + 40, height: Math.min(size[1] + 40, 1400) };
      const s = await openBuilt(browser, file, view);
      issues = s.doc.issues;
      pages = kind === 'image' ? 1 : kind === 'deck' ? built.deck.slides.length : s.doc.pages;
      const boxes = await s.boxes(kind === 'image' ? '.canvas' : kind === 'deck' ? '.slide' : '#pages .page');
      const scale = kind === 'image' ? 1 : kind === 'deck' ? 1.5 : 2; // crisp pages; slides as 1920×1080
      if (needPptx) {
        onProgress({ step: 'pptx' });
        // Font sizes after Chrome's text fitting (px → pt), so text fits in PowerPoint too.
        const sizes = await s.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-id]')].map((el) => [el.dataset.id, parseFloat(getComputedStyle(el).fontSize) * 0.75])));
        const images = await localImages(built.deck, dir);
        await writePptx(built.deck, `${base}.pptx`, { spec, ctx, sizes, images });
        files.push({ path: `${base}.pptx`, kind: 'pptx', pages });
      }
      if (needDocx) {
        onProgress({ step: 'docx' });
        // Page numbers for the Word contents list, from the paginated layout.
        const tocPages = await s.page.evaluate(() => [...document.querySelectorAll('#pages [data-toc-level]')].map((h) => ({ text: h.textContent, level: +h.dataset.tocLevel, page: [...document.querySelectorAll('#pages .page')].indexOf(h.closest('.page')) + 1 })));
        const r = await writeDocx(spec, `${base}.docx`, { ctx, getBrowser: async () => browser, buildDir: dir, tocPages });
        built.warnings.push(...r.warnings);
        files.push({ path: `${base}.docx`, kind: 'docx' });
      }
      for (const o of browserOuts) {
        onProgress({ step: o });
        if (o === 'pdf') {
          const opts = kind === 'image' ? { width: `${size[0]}px`, height: `${size[1]}px`, printBackground: true, pageRanges: '1' } : { preferCSSPageSize: true, printBackground: true }; // documents and decks size their own pages
          await s.page.pdf({ path: `${base}.pdf`, ...opts });
          files.push({ path: `${base}.pdf`, kind: 'pdf', pages });
        } else if (o === 'html') {
          const html = await portableHtml(s.page);
          fs.writeFileSync(`${base}.html`, html);
          files.push({ path: `${base}.html`, kind: 'html', pages });
        } else {
          const format = o === 'jpg' ? 'jpeg' : o;
          for (let i = 0; i < boxes.length; i++) {
            const p = boxes.length > 1 ? `${base}-p${i + 1}.${o}` : `${base}.${o}`;
            fs.writeFileSync(p, await s.shot(boxes[i], { format, quality: 90, scale }));
            files.push({ path: p, kind: o, page: boxes.length > 1 ? i + 1 : undefined });
          }
        }
      }
      // Thumbnails / contact sheet.
      const thumbW = kind === 'image' ? 520 : kind === 'deck' ? 380 : 300;
      const thumbs = [];
      for (const b of boxes.slice(0, 24)) thumbs.push(await s.shot(b, { format: 'png', scale: thumbW / b.width }));
      const cacheDir = path.join(HOME_DIR, 'cache', 'previews');
      fs.mkdirSync(cacheDir, { recursive: true });
      const id = crypto.createHash('sha1').update(path.resolve(specFile) + Date.now()).digest('hex').slice(0, 12);
      if (thumbs.length) {
        const buf = thumbs.length === 1 ? thumbs[0] : await contactSheet(browser, thumbs, { cols: kind === 'image' ? 2 : kind === 'deck' ? 3 : Math.min(4, thumbs.length), label: (i) => `${kind === 'deck' ? 'Slide' : 'Page'} ${i + 1}` });
        sheet = path.join(cacheDir, `${id}.png`);
        fs.writeFileSync(sheet, buf);
        const first = path.join(cacheDir, `${id}-first.png`);
        fs.writeFileSync(first, thumbs[0]);
        for (const f of files) if (['pdf', 'html', 'pptx', 'docx'].includes(f.kind)) f.thumbnail = first;
      }
    } finally {
      await browser.close().catch(() => {});
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return finish();

  function finish() {
    for (const f of files) if (fs.existsSync(f.path)) f.bytes = fs.statSync(f.path).size;
    // Engine-side checks (no browser needed): formula problems, slides that were continued.
    issues = [...(built.workbook ? sheetIssues(built.workbook) : []), ...(built.deck?.notes || []), ...issues];
    const summary = built.workbook ? sheetSummary(built.workbook, displayValue, ctx) : undefined;
    const computed = built.workbook ? { ...ctx.computed, sheets: built.workbook.sheets.map((m) => ({ name: m.name, rows: m.rows.length, totals: Object.fromEntries(Object.entries(m.totals).map(([k, t]) => [k, t.value])) })) } : ctx.computed;
    return { spec, kind: built.workbook ? 'spreadsheet' : kind === 'deck' ? 'presentation' : kind, files, issues, pages, warnings: built.warnings, skipped, contactSheet: sheet, computed, summary };
  }
}
