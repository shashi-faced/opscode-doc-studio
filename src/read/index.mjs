// doc_read: any supported file → short readable text (paged, so small models are never flooded)
// + a draft spec the model can edit and render again.
import fs from 'node:fs';
import path from 'node:path';
import { readDocx, readPptx, toSections } from './office.mjs';
import { readXlsx, readCsv } from './sheet.mjs';
import { openPdf, pdfText } from './pdf.mjs';
import { htmlBlocks } from './html.mjs';
import { imageInfo } from '../render/word/assets.mjs';
import { markdownToBlocks } from '../schema/normalize.mjs';
import { renderText } from '../render/text.mjs';
import { formatNumber } from '../layout/locale.mjs';

export const READABLE = ['pdf', 'docx', 'pptx', 'xlsx', 'xlsm', 'csv', 'tsv', 'md', 'markdown', 'txt', 'html', 'htm', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

/** "1-3,5" → [1,2,3,5] within 1..max. */
export function pageList(spec, max) {
  if (!spec) return Array.from({ length: max }, (_, i) => i + 1);
  const out = new Set();
  for (const part of String(spec).split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.max(1, a); i <= Math.min(max, b); i++) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

const cell = (v) => (typeof v === 'number' ? formatNumber(v) : String(v ?? '')).replace(/\|/g, '/').replace(/\n/g, ' ');
const mdTable = (cols, rows) => [`| ${cols.map(cell).join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');

function slidesMarkdown(slides, list) {
  return list.map((n) => {
    const s = slides[n - 1];
    const lines = [`## Slide ${n}: ${s.title || ''} (${s.layout})`];
    if (s.subtitle) lines.push(s.subtitle);
    for (const b of s.bullets || []) { lines.push(`- ${typeof b === 'string' ? b : b.text}`); if (b.items) b.items.forEach((x) => lines.push(`  - ${x}`)); }
    if (s.columns) lines.push(mdTable(s.columns, s.rows || []));
    if (s.series) lines.push(mdTable(['', ...s.series.map((x) => x.name)], (s.labels || []).map((l, i) => [l, ...s.series.map((x) => x.values[i])])));
    if (s.image) lines.push(`[image: ${path.basename(s.image)}]`);
    if (s.notes) lines.push(`Notes: ${s.notes}`);
    return lines.join('\n');
  }).join('\n\n');
}

function sheetsMarkdown(sheets, { rows = 30 } = {}) {
  return sheets.map((s) => {
    const cols = s.columns.map((c) => c.header);
    const head = `## Sheet "${s.name}"${s.title ? ` (${s.title})` : ''}: ${s.rows.length} row(s)`;
    const notes = s.columns.filter((c) => c.note).map((c) => `- ${c.header}: ${c.note}`);
    const body = mdTable(cols, s.rows.slice(0, rows).map((r) => s.columns.map((c) => (c.type === 'percent' && typeof r[c.key] === 'number' ? `${Math.round(r[c.key] * 1000) / 10}%` : r[c.key]))));
    return [head, body, s.rows.length > rows ? `… ${s.rows.length - rows} more row(s) (all rows are in the draft spec)` : '', ...(notes.length ? ['Calculated columns:', ...notes] : []), s.totals ? `Totals row: ${Object.keys(s.totals).join(', ')}` : ''].filter(Boolean).join('\n');
  }).join('\n\n');
}

function webpSize(b) {
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
  const t = b.toString('ascii', 12, 16);
  if (t === 'VP8X') return { type: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (t === 'VP8 ') return { type: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (t === 'VP8L') { const v = b.readUInt32LE(21); return { type: 'webp', width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
  return null;
}

/**
 * Read a file. options: { pages, sheet, maxChars = 12000, getBrowser, mediaDir }
 * Returns { kind, format, text, truncated, spec?, info }.
 */
export async function readFile(file, { pages, sheet, maxChars = 12000, getBrowser, mediaDir } = {}) {
  if (!fs.existsSync(file)) throw new Error(`file not found: ${file}`);
  const ext = path.extname(file).slice(1).toLowerCase();
  const base = path.basename(file, path.extname(file));
  let kind, text = '', spec, info = {};

  if (ext === 'docx') {
    const d = readDocx(file, { mediaDir });
    kind = 'document';
    const sections = toSections(d.blocks);
    spec = { template: 'custom', title: d.title || base, ...(d.subtitle ? { subtitle: d.subtitle } : {}), sections, output: ['pdf', 'docx'] };
    text = renderText({ ...spec, template: 'custom' }, { currency: 'INR', locale: 'en-IN' }, 'md');
    info = { headings: d.blocks.filter((b) => b.type === 'heading').length + sections.filter((s) => s.heading).length, tables: d.blocks.filter((b) => b.type === 'table').length, images: d.images.length };
  } else if (ext === 'pptx') {
    const p = readPptx(file, { mediaDir });
    kind = 'presentation';
    const list = pageList(pages, p.slides.length);
    text = slidesMarkdown(p.slides, list);
    spec = { template: 'custom-deck', title: p.title || base, slides: p.slides, output: ['pptx', 'pdf'] };
    info = { slides: p.slides.length, shown: list.length < p.slides.length ? list : undefined };
  } else if (['xlsx', 'xlsm', 'csv', 'tsv'].includes(ext)) {
    const r = ext.startsWith('xls') ? await readXlsx(file) : readCsv(file);
    let sheets = r.sheets;
    if (sheet) {
      const want = sheets.filter((s) => s.name.toLowerCase() === String(sheet).toLowerCase());
      if (!want.length) throw new Error(`no sheet "${sheet}"; sheets: ${sheets.map((s) => s.name).join(', ')}`);
      sheets = want;
    }
    kind = 'spreadsheet';
    text = sheetsMarkdown(sheets);
    spec = { template: 'custom-sheet', title: sheets[0]?.title || base, sheets: sheets.map(({ title, ...s }) => s), output: ['xlsx'] };
    info = { sheets: r.sheets.map((s) => ({ name: s.name, rows: s.rows.length, columns: s.columns.length })) };
  } else if (ext === 'pdf') {
    if (!getBrowser) throw new Error('reading PDFs needs Chrome');
    const doc = await openPdf(await getBrowser(), file);
    try {
      const list = pageList(pages, doc.pages);
      const res = await pdfText(doc, list);
      kind = 'document';
      text = res.map((p) => `## Page ${p.page}\n${p.text || '(no text on this page: it may be a scanned image)'}`).join('\n\n');
      const empty = res.filter((p) => !p.text).length;
      info = { pages: doc.pages, shown: list.length < doc.pages ? list : undefined, scanned: empty === res.length && res.length > 0 };
      const body = res.map((p) => p.text).join('\n\n');
      const blocks = markdownToBlocks(body.replace(/ {2}\| {2}/g, ' · '));
      spec = { template: 'custom', title: (blocks.find((b) => b.type === 'paragraph')?.text || base).slice(0, 90), blocks: blocks.slice(1), output: ['pdf', 'docx'] };
    } finally { await doc.close(); }
  } else if (['md', 'markdown', 'txt'].includes(ext)) {
    const raw = fs.readFileSync(file, 'utf8');
    const blocks = markdownToBlocks(raw);
    const h = blocks[0]?.type === 'heading' ? blocks.shift().text : base;
    kind = 'text';
    text = raw;
    spec = { template: 'note', title: h, blocks, output: ['pdf', 'docx'] };
  } else if (['html', 'htm'].includes(ext)) {
    if (!getBrowser) throw new Error('reading HTML needs Chrome');
    const r = await htmlBlocks(await getBrowser(), file);
    kind = 'document';
    spec = { template: 'note', title: r.title || base, blocks: r.blocks, output: ['pdf', 'docx'] };
    text = renderText({ ...spec, template: 'custom' }, { currency: 'INR', locale: 'en-IN' }, 'md');
  } else if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) {
    const b = fs.readFileSync(file);
    const im = imageInfo(b) || webpSize(b);
    kind = 'image';
    info = { ...(im || {}), bytes: b.length };
    text = im ? `${im.type.toUpperCase()} image, ${im.width} × ${im.height} px, ${Math.round(b.length / 1024)} KB. The text in an image cannot be read by this tool; describe or convert it instead.` : 'Image file (size unknown).';
  } else {
    throw new Error(`.${ext} files cannot be read. Readable: ${READABLE.join(', ')}`);
  }

  let truncated = false;
  if (text.length > maxChars) {
    text = `${text.slice(0, maxChars).replace(/\n[^\n]*$/, '')}\n…`;
    truncated = true;
  }
  return { kind, format: ext, text, truncated, spec, info };
}
