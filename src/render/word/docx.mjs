// Document spec → .docx (docx library). Everything stays editable in Word: theme colours
// become Word styles (Title, Heading 1-3, lists, captions), tables are real tables with a
// repeating header row, complex layouts (invoice, resume, certificate) are built from
// tables without borders, charts and QR codes are pictures, and the table of contents is
// a real Word field that opens already filled in.
import fs from 'node:fs';
import { docx } from '../../../vendor/engine.mjs';
import { cellText } from '../html/blocks.mjs';
import { PAGE_MM } from '../html/page.mjs';
import { contrast, mix, luminance } from '../theme.mjs';
import { computeInvoice, resolveState, formatMoney, formatDate, upiLink, amountInWords, round2 } from '../../layout/locale.mjs';
import { WordAssets } from './assets.mjs';

const {
  Document, Packer, Paragraph, TextRun, ExternalHyperlink, ImageRun, Table, TableRow, TableCell, WidthType, BorderStyle,
  AlignmentType, HeadingLevel, ShadingType, LevelFormat, PageNumber, Header, Footer, TabStopType, PageBreak,
  TableLayoutType, VerticalAlign, PageOrientation, Bookmark, TableOfContents, HeightRule, PageBorderDisplay,
  PageBorderOffsetFrom, PageBorderZOrder, VerticalAlignSection,
} = docx;

// The library puts the contents page numbers at a fixed tab (A4 with 1" margins); move it to
// the real right margin of this document.
let tocTabPos = 9025;
const baseTocTabs = TableOfContents.prototype.getTabStopsForLevel;
TableOfContents.prototype.getTabStopsForLevel = function (level, leader) { return baseTocTabs.call(this, level, leader, tocTabPos); };

const TW_MM = 1440 / 25.4;               // twips per millimetre
const tw = (mm) => Math.round(mm * TW_MM);
const PX_TW = 15;                          // twips per CSS pixel (96 dpi)
const hx = (c) => String(c || '').replace('#', '').toUpperCase();
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const sum = (a) => a.reduce((x, y) => x + y, 0);
const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
/** "12 Main Rd, Jaipur, Rajasthan" → address lines (short pieces stay on the same line). */
const addrLines = (s) => String(s || '').split(/\s*[,\n]\s*(?=[^,\n]{6,})/).filter(Boolean);

const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const line = (color, size = 4, style = BorderStyle.SINGLE) => ({ style, size, color });
const TONES = { info: ['EFF6FF', '3B82F6'], success: ['ECFDF5', '10B981'], warning: ['FFFBEB', 'F59E0B'], danger: ['FEF2F2', 'EF4444'] };

/** Theme → Word colours. Word pages are white, so the dark theme prints in its light form. */
function wordColors(t) {
  const dark = t.name === 'dark' || luminance(t.bg) < 0.4;
  const ink = dark ? '#0f172a' : t.ink;
  const bg = dark ? '#ffffff' : t.bg;
  const primaryText = contrast(t.primary, '#ffffff') < 3 ? mix(t.primary, '#000000', 0.45) : t.primary;
  return {
    primary: hx(t.primary), primaryText: hx(primaryText), accent: hx(t.accent), onPrimary: hx(t.onPrimary),
    ink: hx(ink), muted: hx(dark ? '#64748b' : t.muted), surface: hx(dark ? '#f1f5f9' : t.surface), border: hx(dark ? '#e2e8f0' : t.border),
    primarySoft: hx(mix(t.primary, '#ffffff', 0.88)), bg: hx(bg),
  };
}

class WordBuilder {
  constructor(spec, ctx, assets, { tocPages = [], headings = [] } = {}) {
    this.spec = spec;
    this.ctx = ctx;
    this.assets = assets;
    this.C = wordColors(ctx.theme);
    this.F = { heading: ctx.theme.heading === 'serif' ? 'Georgia' : 'Calibri', body: 'Calibri', mono: 'Consolas' };
    const [w, h] = PAGE_MM[spec.page?.size] || PAGE_MM.A4;
    this.landscape = spec.page?.orientation === 'landscape';
    this.pageMm = this.landscape ? [h, w] : [w, h];
    this.marginMm = spec.template === 'certificate' ? 18 : 18;
    this.contentTw = tw(this.pageMm[0] - 2 * this.marginMm);
    this.contentPx = Math.floor(this.contentTw / PX_TW);
    this.bodyHeightPx = Math.floor(tw(this.pageMm[1] - 40) / PX_TW);
    this.listSeq = 0;
    this.headings = [];          // headings found while building (for the contents list)
    this.knownHeadings = headings; // from the first pass
    this.tocPages = tocPages;    // page numbers from the paginated HTML layout
    this.hasToc = false;
    this.warnings = [];
  }

  // ── text ────────────────────────────────────────────────────────────────

  face(name) { return { ascii: name, hAnsi: name, eastAsia: name, cs: 'Nirmala UI' }; }

  /** Plain text → runs (newlines become line breaks). */
  tr(text, o = {}) {
    const { font, ...rest } = o;
    return String(text ?? '').split('\n').map((part, i) => new TextRun({ text: part, ...(i ? { break: 1 } : {}), ...rest, ...(font ? { font: this.face(font) } : {}) }));
  }

  /** Inline markup (*bold*, _italic_, `code`, [text](url)) → runs. */
  runs(text, base = {}) {
    const s = String(text ?? '');
    const out = [];
    const re = /`([^`]+)`|\[([^\]]+)\]\((https?:[^)\s]+|mailto:[^)\s]+)\)|\*(?!\s)([^*]+?)\*(?!\w)|_(?!\s)([^_]+?)_(?!\w)/g;
    let last = 0, m;
    while ((m = re.exec(s))) {
      const prev = s[m.index - 1];
      if ((m[4] !== undefined && prev && /[\w*]/.test(prev)) || (m[5] !== undefined && prev && /\w/.test(prev))) { re.lastIndex = m.index + 1; continue; }
      if (m.index > last) out.push(...this.tr(s.slice(last, m.index), base));
      if (m[1] !== undefined) out.push(...this.tr(m[1], { ...base, font: this.F.mono, shading: { type: ShadingType.CLEAR, color: 'auto', fill: this.C.surface } }));
      else if (m[2] !== undefined) out.push(new ExternalHyperlink({ link: m[3], children: this.tr(m[2], { ...base, color: this.C.primaryText, underline: {} }) }));
      else if (m[4] !== undefined) out.push(...this.tr(m[4], { ...base, bold: true }));
      else out.push(...this.tr(m[5], { ...base, italics: true }));
      last = re.lastIndex;
    }
    if (last < s.length) out.push(...this.tr(s.slice(last), base));
    return out;
  }

  /** Paragraph from text (with inline markup) or ready-made children. o.run styles the text. */
  p(content, o = {}) {
    const { run, ...rest } = o;
    const children = Array.isArray(content) ? content : content === undefined || content === null ? [] : this.runs(content, run);
    return new Paragraph({ children, ...rest });
  }

  small(text, o = {}) { return this.p(text, { ...o, run: { size: 17, color: this.C.muted, ...(o.run || {}) }, spacing: { after: 20, ...(o.spacing || {}) } }); }

  boxTitle(text) { return this.p(String(text).toUpperCase(), { run: { bold: true, size: 17, color: this.C.primaryText, characterSpacing: 10 }, spacing: { before: 60, after: 40 }, keepNext: true }); }

  heading(text, level = 1, o = {}) {
    const lvl = Math.max(1, Math.min(3, level));
    const plain = String(text).replace(/[*_`]/g, '');
    let id;
    if (lvl <= 2) {
      id = `_Toc_${this.headings.length + 1}`;
      this.headings.push({ title: plain, level: lvl, href: id });
    }
    const children = this.runs(text, o.run);
    return new Paragraph({ heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][lvl - 1], children: id ? [new Bookmark({ id, children })] : children, keepNext: true, keepLines: true, ...(o.para || {}) });
  }

  // ── pictures ────────────────────────────────────────────────────────────

  /** A picture paragraph. size: { width } or { height } in CSS px (never upscaled past 2× the source). */
  picture(a, { width, height, maxHeight, align = AlignmentType.LEFT, para = {} } = {}) {
    if (!a) return new Paragraph({ children: [], ...para });
    let w = width ?? (height ? (a.width * height) / a.height : a.width);
    w = Math.min(w, this.contentPx);
    let h = (w * a.height) / a.width;
    if (maxHeight && h > maxHeight) { h = maxHeight; w = (h * a.width) / a.height; }
    return new Paragraph({ alignment: align, ...para, children: [new ImageRun({ type: a.type, data: a.data, transformation: { width: Math.round(w), height: Math.round(h) } })] });
  }

  image(src, opts) {
    const a = this.assets.image(src);
    if (!a && this.final && src) this.warnings.push({ path: 'image', message: `image not found or unreadable: ${src}` });
    return this.picture(a, opts);
  }

  // ── tables ──────────────────────────────────────────────────────────────

  /** rows: [{ cells: [{ children, fill, span, borders, valign, margins }], header, cantSplit, height }] */
  table(rows, { widths, borders = NO_BORDERS, margins = { top: 50, bottom: 50, left: 100, right: 100 }, align } = {}) {
    const fixed = widths.map((w) => Math.max(200, Math.round(w)));
    return new Table({
      width: { size: sum(fixed), type: WidthType.DXA }, columnWidths: fixed, layout: TableLayoutType.FIXED, borders, alignment: align,
      rows: rows.map((r) => {
        let col = 0;
        return new TableRow({
          tableHeader: r.header, cantSplit: r.cantSplit ?? true, height: r.height,
          children: r.cells.map((c) => {
            const span = c.span || 1;
            const width = sum(fixed.slice(col, col + span));
            col += span;
            const kids = (c.children || []).filter(Boolean);
            if (!kids.length || kids[kids.length - 1] instanceof Table) kids.push(new Paragraph({ children: [], spacing: { before: 0, after: 0 }, run: { size: 2 } }));
            return new TableCell({
              width: { size: width, type: WidthType.DXA }, columnSpan: span > 1 ? span : undefined, verticalAlign: c.valign,
              shading: c.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: c.fill } : undefined,
              borders: c.borders, margins: c.margins || margins, children: kids,
            });
          }),
        });
      }),
    });
  }

  /** A data grid: themed header row (repeats on every page), zebra rows, optional footer row. */
  grid({ head, rows, right = [], widths, footer, size = 19, striped = true, bold = [] }) {
    const C = this.C;
    const cell = (text, i, o = {}) => this.p(typeof text === 'object' && text && !Array.isArray(text) && text.runs ? text.runs : String(text ?? ''), {
      alignment: right[i] ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { before: 0, after: 0, line: 250, lineRule: 'auto' }, run: { size, ...o },
    });
    const out = [{ header: true, cells: head.map((h, i) => ({ fill: C.primary, children: [cell(h, i, { bold: true, color: C.onPrimary })] })) }];
    rows.forEach((r, ri) => out.push({ cells: head.map((_, i) => ({ fill: striped && ri % 2 ? C.surface : undefined, children: [cell(r[i], i, bold[i] ? { bold: true } : {})] })) }));
    if (footer) out.push({ cells: head.map((_, i) => ({ borders: { top: line(C.primary, 8) }, children: [cell(footer[i], i, { bold: true })] })) });
    const pad = size < 17 ? { top: 20, bottom: 20, left: 50, right: 50 } : { top: 60, bottom: 60, left: 100, right: 100 };
    return this.table(out, { widths, margins: pad, borders: { ...NO_BORDERS, bottom: line(C.border, 4), insideHorizontal: line(C.border, 4) } });
  }

  /** Column widths (twips) from content length, or from explicit widths (%, "14mm", null = share the rest). */
  widthsFor(cols, rows, explicit, total = this.contentTw) {
    if (Array.isArray(explicit)) {
      const set = cols.map((_, i) => {
        const w = explicit[i];
        if (typeof w === 'number') return (total * w) / 100;
        const m = /^([\d.]+)\s*(mm|px|%)$/.exec(String(w ?? '').trim());
        if (!m) return null;
        return m[2] === 'mm' ? tw(+m[1]) : m[2] === 'px' ? +m[1] * PX_TW : (total * +m[1]) / 100;
      });
      const used = sum(set.filter((x) => x !== null));
      const free = set.filter((x) => x === null).length;
      const rest = free ? Math.max(300, (total - used) / free) : 0;
      const ws = set.map((x) => (x === null ? rest : x));
      const k = total / sum(ws);
      return ws.map((x) => x * k);
    }
    const lens = cols.map((c, i) => Math.min(36, Math.max(4, String(c).length, ...rows.map((r) => String(r[i] ?? '').length))));
    return lens.map((l) => (total * l) / sum(lens));
  }

  dataTable(b) {
    const ctx = this.ctx;
    const cols = b.columns || [], rows = b.rows || [];
    const kinds = cols.map((c) => ((b.money || []).includes(c) ? 'money' : (b.percent || []).includes(c) ? 'percent' : null));
    const numeric = cols.map((_, i) => rows.some((r) => isNum(r[i])) && rows.every((r) => r[i] === '' || r[i] == null || isNum(r[i])));
    const text = rows.map((r) => cols.map((_, i) => cellText(r[i], kinds[i], ctx)));
    let footer;
    if (Array.isArray(b.footer)) footer = cols.map((_, i) => cellText(b.footer[i], kinds[i], ctx));
    else if (b.total) {
      footer = cols.map((_, i) => (numeric[i] && kinds[i] !== 'percent' ? cellText(rows.reduce((a, r) => a + (isNum(r[i]) ? r[i] : 0), 0), kinds[i], ctx) : ''));
      if (!numeric[0]) footer[0] = 'Total';
    }
    const out = [];
    if (b.caption) out.push(this.p(b.caption, { run: { bold: true, size: 20 }, keepNext: true, spacing: { before: 120, after: 60 } }));
    out.push(this.grid({ head: cols.map(String), rows: text, right: numeric, widths: this.widthsFor(cols, [cols.map(String), ...text], b.widths), footer, size: b.compact ? 15 : 19, striped: b.striped !== false }));
    out.push(this.gap());
    return out;
  }

  gap(after = 160) { return new Paragraph({ children: [], spacing: { before: 0, after }, run: { size: 4 } }); }

  // ── blocks ──────────────────────────────────────────────────────────────

  list(b) {
    const ordered = b.type === 'numbered';
    const instance = ++this.listSeq;
    const out = [];
    const ref = ordered ? 'numbers' : 'bullets';
    const items = b.items || [];
    items.forEach((x, i) => {
      const text = typeof x === 'string' ? x : x?.text;
      const sub = x && typeof x === 'object' && Array.isArray(x.items) ? x.items : [];
      out.push(this.p(text, { numbering: { reference: ref, level: 0, instance }, spacing: { after: i === items.length - 1 && !sub.length ? 160 : 50 } }));
      sub.forEach((y, j) => out.push(this.p(typeof y === 'string' ? y : y?.text, { numbering: { reference: ref, level: 1, instance }, spacing: { after: i === items.length - 1 && j === sub.length - 1 ? 160 : 40 } })));
    });
    return out;
  }

  signature({ name, role, date, image, label, align = 'left', inCell = false, width = 62 }) {
    const C = this.C;
    const ind = inCell ? {} : align === 'right' ? { left: this.contentTw - tw(width) } : { right: this.contentTw - tw(width) };
    const o = { indent: ind, keepNext: true, keepLines: true };
    const out = [];
    if (label) out.push(this.small(label, { ...o }));
    if (image) out.push(this.image(image, { height: 60, para: { ...o, spacing: { before: 80, after: 0 } } }));
    else out.push(new Paragraph({ children: [], ...o, spacing: { before: 620, after: 0 } }));
    out.push(this.p(name || '', { ...o, run: { bold: true }, border: { top: line(C.ink, 6) }, spacing: { before: 0, after: 0 } }));
    if (role) out.push(this.small(role, { ...o, keepNext: Boolean(date) }));
    if (date) out.push(this.small(date, { indent: ind }));
    out.push(this.gap(120));
    return out;
  }

  block(b) {
    const C = this.C;
    switch (b.type) {
      case 'heading': return [this.heading(b.text, b.level || 2)];
      case 'paragraph': return [this.p(b.text)];
      case 'bullets': case 'numbered': return this.list(b);
      case 'table': return this.dataTable(b);
      case 'chart': {
        const out = [];
        if (b.title) out.push(this.p(b.title, { run: { bold: true, size: 20 }, keepNext: true, spacing: { before: 120, after: 60 } }));
        out.push(this.picture(this.assets.chart(b, 680, 320), { width: 680, para: { spacing: { after: 200 } } }));
        return out;
      }
      case 'image': {
        const pct = b.width === 'small' ? 35 : b.width === 'medium' ? 65 : /^\d+%$/.test(b.width || '') ? parseInt(b.width, 10) : 100;
        const a = this.assets.image(b.src);
        if (!a && this.final) this.warnings.push({ path: 'image', message: `image not found or unreadable: ${b.src}` });
        const width = a ? Math.min((this.contentPx * pct) / 100, a.width) : 0;
        const out = [this.picture(a, { width, maxHeight: this.bodyHeightPx * 0.6, align: AlignmentType.CENTER, para: { keepNext: Boolean(b.caption), spacing: { before: 80, after: b.caption ? 40 : 200 } } })];
        if (b.caption) out.push(this.p(b.caption, { style: 'Caption', alignment: AlignmentType.CENTER }));
        return out;
      }
      case 'kv': {
        const items = b.items || [];
        const two = items.length > 4;
        const T = this.contentTw;
        const widths = two ? [T * 0.17, T * 0.33, T * 0.17, T * 0.33] : [T * 0.3, T * 0.7];
        const cell = (x, k) => (x ? [this.p(x[k], { spacing: { after: 0 }, run: k === 'label' ? { color: C.muted, size: 19 } : { size: 20 } })] : []);
        const rows = [];
        for (let i = 0; i < items.length; i += two ? 2 : 1) {
          const pair = two ? [items[i], items[i + 1]] : [items[i]];
          rows.push({ cells: pair.flatMap((x) => [{ children: cell(x, 'label') }, { children: cell(x, 'value') }]) });
        }
        return [this.table(rows, { widths, margins: { top: 40, bottom: 40, left: 60, right: 100 }, borders: { ...NO_BORDERS, insideHorizontal: line(C.border, 2) } }), this.gap()];
      }
      case 'stats': {
        const items = b.items || [];
        const n = Math.min(4, Math.max(1, items.length));
        const rows = [];
        for (let i = 0; i < items.length; i += n) {
          const chunk = items.slice(i, i + n);
          while (chunk.length < n) chunk.push(null);
          rows.push({ cells: chunk.map((x) => (x ? {
            fill: C.primarySoft, valign: VerticalAlign.CENTER,
            children: [this.p(x.value, { alignment: AlignmentType.CENTER, spacing: { after: 0 }, run: { bold: true, size: 40, color: C.primaryText, font: this.F.heading } }),
              this.p(x.label || '', { alignment: AlignmentType.CENTER, spacing: { after: 0 }, run: { size: 18, color: C.muted } })],
          } : { children: [] })) });
        }
        const white = line('FFFFFF', 36);
        return [this.table(rows, { widths: Array(n).fill(this.contentTw / n), margins: { top: 140, bottom: 140, left: 100, right: 100 }, borders: { ...NO_BORDERS, insideVertical: white, insideHorizontal: white } }), this.gap(200)];
      }
      case 'quote': {
        const bd = { left: { style: BorderStyle.SINGLE, size: 24, color: C.accent, space: 10 } };
        const sh = { type: ShadingType.CLEAR, color: 'auto', fill: C.surface };
        const out = [this.p(b.text, { border: bd, shading: sh, indent: { left: 200 }, keepNext: Boolean(b.author), spacing: { before: 80, after: b.author ? 0 : 200 }, run: { italics: true, size: 23 } })];
        if (b.author) out.push(this.p(`— ${b.author}`, { border: bd, shading: sh, indent: { left: 200 }, spacing: { after: 200 }, run: { size: 19, color: C.muted } }));
        return out;
      }
      case 'callout': {
        const [fill, edge] = TONES[b.tone] || TONES.info;
        const kids = [...(b.title ? [...this.runs(b.title, { bold: true }), new TextRun({ text: ' ' })] : []), ...this.runs(b.text)];
        return [this.p(kids, { border: { left: { style: BorderStyle.SINGLE, size: 24, color: edge, space: 10 } }, shading: { type: ShadingType.CLEAR, color: 'auto', fill }, indent: { left: 200 }, spacing: { before: 80, after: 200 } })];
      }
      case 'code': {
        const lines = String(b.text ?? '').split('\n');
        const bd = { top: line(C.border, 4), bottom: line(C.border, 4), left: line(C.border, 4), right: line(C.border, 4) };
        return lines.map((l, i) => new Paragraph({
          children: [new TextRun({ text: l || ' ', font: this.face(this.F.mono), size: 17 })], border: Object.fromEntries(Object.entries(bd).map(([k, v]) => [k, { ...v, space: 4 }])),
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: C.surface }, spacing: { before: 0, after: i === lines.length - 1 ? 200 : 0, line: 240, lineRule: 'auto' }, keepLines: true, keepNext: i < lines.length - 1 && lines.length < 25,
        }));
      }
      case 'divider': return [new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.border, space: 1 } }, spacing: { before: 120, after: 240 } })];
      case 'pagebreak': return [new Paragraph({ children: [new PageBreak()] })];
      case 'spacer': return [this.gap(b.size === 'large' ? 720 : b.size === 'small' ? 180 : 360)];
      case 'signature': return this.signature({ name: b.name, role: b.role, date: b.date, image: b.image });
      case 'toc': return this.toc(b.title);
      case 'qr': {
        const size = b.size === 'large' ? 180 : 120;
        const out = [this.picture(this.assets.qr(b.text, size), { width: size, para: { keepNext: Boolean(b.caption), spacing: { before: 80, after: b.caption ? 40 : 200 } } })];
        if (b.caption) out.push(this.p(b.caption, { style: 'Caption' }));
        return out;
      }
      default: return [];
    }
  }

  blocks(list) { return (list || []).flatMap((b) => this.block(b)); }

  sections() {
    const out = [];
    for (const s of this.spec.sections || []) {
      if (s.heading) out.push(this.heading(s.heading, 1));
      out.push(...this.blocks(s.blocks));
    }
    out.push(...this.blocks(this.spec.blocks));
    return out;
  }

  /** A real Word contents field, pre-filled so it shows before Word updates it. */
  toc(title = 'Contents') {
    this.hasToc = true;
    const pages = [...this.tocPages];
    const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
    const entries = this.knownHeadings.map((h) => {
      const at = pages.findIndex((x) => norm(x.text) === norm(h.title));
      const page = at >= 0 ? pages.splice(at, 1)[0].page : undefined;
      return { title: h.title, level: h.level, href: h.href, page };
    });
    return [
      this.p(title, { run: { bold: true, size: 30, color: this.C.primaryText, font: this.F.heading }, spacing: { after: 160 } }),
      new TableOfContents(title, { hyperlink: true, headingStyleRange: '1-2', cachedEntries: entries }),
      this.gap(200),
    ];
  }

  // ── shared pieces ───────────────────────────────────────────────────────

  money(n) { return formatMoney(n, { currency: this.ctx.currency, locale: this.ctx.locale }); }
  date(d) { return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? formatDate(d, { locale: this.ctx.locale }) : String(d || ''); }

  metaLines(rows) {
    return rows.filter(([, v]) => v).map(([k, v]) => this.p([new TextRun({ text: `${k}  `, size: 18, color: this.C.muted }), new TextRun({ text: String(v), size: 18, bold: true })], { alignment: AlignmentType.RIGHT, spacing: { after: 10 } }));
  }

  /** Brand block: logo (or initials) · name, tagline, address, contact · optional right column. */
  letterhead({ name, tagline, address, contact = [], right = [] }) {
    const C = this.C, b = this.spec.brand || {};
    const markW = tw(16);
    const rightW = right.length ? Math.round(this.contentTw * 0.4) : 0;
    const midW = this.contentTw - markW - rightW;
    let mark;
    if (b.logo) mark = [this.image(b.logo, { height: 46 })];
    else {
      const sq = tw(12);
      mark = [this.table([{ height: { value: sq, rule: HeightRule.EXACT }, cells: [{ fill: C.primary, valign: VerticalAlign.CENTER, margins: { top: 0, bottom: 0, left: 0, right: 0 }, children: [this.p(initials(name), { alignment: AlignmentType.CENTER, spacing: { after: 0 }, run: { bold: true, size: 28, color: C.onPrimary, font: this.F.heading } })] }] }], { widths: [sq] })];
    }
    const mid = [this.p(name || '', { spacing: { after: 0 }, run: { bold: true, size: 30, color: C.primaryText, font: this.F.heading } })];
    if (tagline) mid.push(this.p(tagline, { spacing: { after: 0 }, run: { bold: true, size: 18, color: C.accent } }));
    if (address) mid.push(this.small(address));
    if (contact.filter(Boolean).length) mid.push(this.small(contact.filter(Boolean).join(' · ')));
    const cells = [{ children: mark, margins: { top: 0, bottom: 120, left: 0, right: 100 } }, { children: mid, margins: { top: 0, bottom: 120, left: 60, right: 100 } }];
    if (right.length) cells.push({ children: right, margins: { top: 0, bottom: 120, left: 100, right: 0 } });
    return [this.table([{ cells }], { widths: [markW, midW, ...(right.length ? [rightW] : [])], borders: { ...NO_BORDERS, bottom: line(C.primary, 18) } }), this.gap(200)];
  }

  footer(text, { pages = true } = {}) {
    const C = this.C;
    const kids = [new TextRun({ text: text || '', size: 16, color: C.muted })];
    if (pages) kids.push(new TextRun({ children: ['\t', 'Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 16, color: C.muted }));
    return new Footer({ children: [new Paragraph({ children: kids, tabStops: [{ type: TabStopType.RIGHT, position: this.contentTw }], border: { top: { style: BorderStyle.SINGLE, size: 4, color: C.border, space: 4 } } })] });
  }

  header(left, right) {
    const C = this.C;
    return new Header({ children: [new Paragraph({ children: [new TextRun({ text: left || '', size: 16, color: C.muted }), new TextRun({ text: `\t${right || ''}`, size: 16, color: C.muted })], tabStops: [{ type: TabStopType.RIGHT, position: this.contentTw }] })] });
  }

  // ── templates ───────────────────────────────────────────────────────────

  invoice() {
    const s = this.spec, C = this.C, ctx = this.ctx;
    const isQuote = s.template === 'quotation';
    const seller = s.seller || {}, buyer = s.buyer || {};
    const sState = resolveState(seller);
    const bState = resolveState({ state: s.place_of_supply ?? buyer.state, gstin: buyer.gstin });
    const inv = computeInvoice({ items: s.items || [], sellerState: sState, buyerState: bState, defaultGst: s.gst ?? 0, currency: ctx.currency });
    const hasGst = inv.tax > 0;
    const title = isQuote ? 'QUOTATION' : hasGst || seller.gstin ? 'TAX INVOICE' : 'INVOICE';
    const right = [
      this.p(title, { alignment: AlignmentType.RIGHT, spacing: { after: 60 }, run: { bold: true, size: 32, color: C.primaryText, font: this.F.heading, characterSpacing: 20 } }),
      ...this.metaLines([[isQuote ? 'Quote no.' : 'Invoice no.', s.number], ['Date', this.date(s.date)], [isQuote ? 'Valid until' : 'Due date', this.date(isQuote ? s.valid_until : s.due)], ['Place of supply', bState ? `${bState.name} (${bState.code})` : '']]),
    ];
    const out = this.letterhead({ name: (s.brand || {}).name || seller.name, tagline: (s.brand || {}).tagline, address: seller.address, contact: [seller.phone, seller.email], right });

    const party = (label, p, st) => [
      this.p(label.toUpperCase(), { spacing: { after: 20 }, run: { size: 16, bold: true, color: C.muted, characterSpacing: 10 } }),
      this.p(p.name || '', { spacing: { after: 20 }, run: { bold: true, size: 21 } }),
      ...(p.address ? [this.p(addrLines(p.address).join('\n'), { spacing: { after: 20 }, run: { size: 18 } })] : []),
      ...(p.gstin ? [this.p([new TextRun({ text: 'GSTIN ', size: 18, color: C.muted }), new TextRun({ text: p.gstin, size: 18 })], { spacing: { after: 20 } })] : []),
      ...(st && !p.gstin ? [this.p([new TextRun({ text: 'State ', size: 18, color: C.muted }), new TextRun({ text: `${st.name} (${st.code})`, size: 18 })], { spacing: { after: 20 } })] : []),
      ...(p.phone || p.email ? [this.small([p.phone, p.email].filter(Boolean).join(' · '))] : []),
    ];
    const half = this.contentTw / 2;
    out.push(this.table([{ cells: [{ fill: C.surface, children: party(isQuote ? 'Quotation for' : 'Billed to', buyer, bState) }, { fill: C.surface, children: party(isQuote ? 'From' : 'Billed by', seller, sState) }] }],
      { widths: [half, half], margins: { top: 120, bottom: 120, left: 160, right: 160 }, borders: { ...NO_BORDERS, insideVertical: line('FFFFFF', 48) } }), this.gap(200));

    // Line items
    const showHsn = inv.lines.some((l) => l.hsn), showDisc = inv.lines.some((l) => l.discountPct > 0);
    const cols = [['#', 5], ['Item', null], ...(showHsn ? [['HSN/SAC', 10]] : []), ['Qty', 10], ['Rate', 12], ...(showDisc ? [['Disc.', 8]] : []), ...(hasGst ? [['Taxable', 13], ['GST', 7]] : []), ['Amount', 14]];
    const head = cols.map(([h]) => h);
    const rows = inv.lines.map((l, i) => [
      String(i + 1), { runs: this.runs(l.name || '', { bold: true, size: 18 }) }, ...(showHsn ? [l.hsn || ''] : []), `${l.qty}${l.unit ? ` ${l.unit}` : ''}`, this.money(l.rate),
      ...(showDisc ? [l.discountPct ? `${l.discountPct}%` : ''] : []), ...(hasGst ? [this.money(l.taxable), `${l.gst}%`] : []), this.money(hasGst ? l.total : l.taxable),
    ]);
    out.push(this.grid({ head, rows, right: head.map((h) => !['#', 'Item', 'HSN/SAC'].includes(h)), widths: this.widthsFor(head, [], cols.map(([, w]) => w)), size: 18 }), this.gap(160));

    // Amount in words + GST break-up | totals
    const leftW = this.contentTw * 0.56, rightW = this.contentTw - leftW;
    const left = [this.small('Amount in words'), this.p(inv.words, { spacing: { after: 100 }, run: { bold: true, size: 20 } })];
    if (hasGst) {
      const bh = ['GST rate', 'Taxable', ...(inv.interState ? ['IGST'] : ['CGST', 'SGST'])];
      const br = inv.taxBreakup.filter((r) => r.rate > 0).map((r) => [`${r.rate}%`, this.money(r.taxable), ...(inv.interState ? [this.money(r.igst)] : [this.money(r.cgst), this.money(r.sgst)])]);
      const w = leftW - 400;
      left.push(this.table([
        { cells: bh.map((h, i) => ({ borders: { bottom: line(C.border, 4) }, children: [this.p(h, { alignment: i ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: 0 }, run: { size: 16, bold: true, color: C.muted } })] })) },
        ...br.map((r) => ({ cells: r.map((v, i) => ({ borders: { bottom: line(C.border, 2) }, children: [this.p(v, { alignment: i ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: 0 }, run: { size: 17 } })] })) })),
      ], { widths: bh.map((_, i) => (i ? (w * 0.75) / (bh.length - 1) : w * 0.25)), margins: { top: 20, bottom: 20, left: 60, right: 60 } }));
    }
    const tot = [
      ...(showDisc ? [['Subtotal', this.money(inv.subtotal)], ['Discount', `− ${this.money(inv.discount)}`]] : []),
      [hasGst ? 'Taxable value' : 'Subtotal', this.money(inv.taxable)],
      ...(hasGst ? (inv.interState ? [['IGST', this.money(inv.igst)]] : [['CGST', this.money(inv.cgst)], ['SGST', this.money(inv.sgst)]]) : []),
      ...(inv.roundOff ? [['Round off', `${inv.roundOff > 0 ? '+' : '−'} ${this.money(Math.abs(inv.roundOff))}`]] : []),
    ];
    const tw2 = rightW - 200;
    const totRows = tot.map(([k, v]) => ({ cells: [{ children: [this.p(k, { spacing: { after: 0 }, run: { size: 19 } })] }, { children: [this.p(v, { alignment: AlignmentType.RIGHT, spacing: { after: 0 }, run: { size: 19 } })] }] }));
    totRows.push({ cells: [isQuote ? 'Total' : 'Grand total', this.money(inv.grandTotal)].map((t, i) => ({ borders: { top: line(C.primary, 12) }, children: [this.p(t, { alignment: i ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { before: 40, after: 0 }, run: { bold: true, size: 24, color: C.primaryText } })] })) });
    const totals = this.table(totRows, { widths: [tw2 * 0.5, tw2 * 0.5], margins: { top: 30, bottom: 30, left: 120, right: 120 }, borders: { top: line(C.border, 4), bottom: line(C.border, 4), left: line(C.border, 4), right: line(C.border, 4), insideHorizontal: NONE, insideVertical: NONE } });
    out.push(this.table([{ cells: [{ children: left, margins: { top: 0, bottom: 0, left: 0, right: 200 } }, { children: [totals], margins: { top: 0, bottom: 0, left: 200, right: 0 } }] }], { widths: [leftW, rightW] }), this.gap(200));

    // Payment
    const pay = s.payment || {};
    const bankRows = [['Bank', pay.bank], ['Account no.', pay.account], ['IFSC', pay.ifsc]].filter(([, v]) => v);
    if (pay.upi || bankRows.length || pay.terms) {
      const info = [...(!isQuote ? [this.boxTitle('Payment details')] : []), ...bankRows.map(([k, v]) => this.p([new TextRun({ text: `${k}: `, size: 18, color: C.muted }), new TextRun({ text: String(v), size: 18, bold: true })], { spacing: { after: 20 } })), ...(pay.terms ? [this.small(pay.terms)] : [])];
      const dashed = line(C.muted, 4, BorderStyle.DASHED);
      const box = { top: dashed, bottom: dashed, left: dashed, right: dashed, insideHorizontal: NONE, insideVertical: NONE };
      if (pay.upi) {
        const qrW = tw(46);
        const qr = [this.picture(this.assets.qr(upiLink({ vpa: pay.upi, name: seller.name, amount: inv.grandTotal, note: s.number }), 92), { width: 92, para: { spacing: { after: 20 } } }), this.p('Scan to pay', { spacing: { after: 0 }, run: { bold: true, size: 17 } }), this.small(pay.upi)];
        out.push(this.table([{ cells: [{ children: qr }, { children: info }] }], { widths: [qrW, this.contentTw - qrW], borders: box, margins: { top: 120, bottom: 120, left: 160, right: 160 } }));
      } else out.push(this.table([{ cells: [{ children: info }] }], { widths: [this.contentTw], borders: box, margins: { top: 120, bottom: 120, left: 160, right: 160 } }));
      out.push(this.gap(200));
    }

    // Notes, terms, signature
    if (s.notes) out.push(this.boxTitle('Notes'), ...[].concat(s.notes).map((t) => this.p(t, { run: { size: 19 }, spacing: { after: 80 } })));
    const terms = Array.isArray(s.terms) ? s.terms : s.terms ? [s.terms] : [];
    if (terms.length || isQuote) {
      out.push(this.boxTitle('Terms'));
      if (isQuote) out.push(this.p('This is a quotation, not a tax invoice.', { run: { size: 19 }, spacing: { after: 40 } }));
      terms.forEach((t, i) => out.push(this.p(`${i + 1}. ${t}`, { run: { size: 19 }, spacing: { after: 40 } })));
      out.push(this.gap(120));
    }
    const sig = s.signature || {};
    out.push(...this.signature({ label: `For ${seller.name || ''}`, name: sig.name || 'Authorised Signatory', role: sig.role, image: sig.image, align: 'right' }));
    return { body: out, foot: [seller.name, seller.gstin && `GSTIN ${seller.gstin}`].filter(Boolean).join(' · ') };
  }

  receipt() {
    const s = this.spec, C = this.C;
    const seller = s.seller || {};
    const amt = typeof s.amount === 'number' ? s.amount : 0;
    const right = [this.p('RECEIPT', { alignment: AlignmentType.RIGHT, spacing: { after: 60 }, run: { bold: true, size: 32, color: C.primaryText, font: this.F.heading, characterSpacing: 20 } }), ...this.metaLines([['Receipt no.', s.number], ['Date', this.date(s.date)]])];
    const out = this.letterhead({ name: (s.brand || {}).name || seller.name, tagline: (s.brand || {}).tagline, address: seller.address, contact: [seller.phone, seller.email], right });
    out.push(this.table([{ cells: [{ fill: C.primarySoft, children: [this.small('Amount received'), this.p(this.money(amt), { spacing: { after: 20 }, run: { bold: true, size: 52, color: C.primaryText, font: this.F.heading } }), this.p(amountInWords(amt, { currency: this.ctx.currency }), { spacing: { after: 0 }, run: { bold: true } })] }] }],
      { widths: [this.contentTw], margins: { top: 200, bottom: 200, left: 240, right: 240 } }), this.gap(200));
    out.push(...this.block({ type: 'kv', items: [['Received from', s.from], ['Towards', s.for], ['Payment mode', s.mode], ['Reference', s.reference]].filter(([, v]) => v).map(([label, value]) => ({ label, value })) }));
    const sig = s.signature || {};
    out.push(...this.signature({ label: `For ${seller.name || ''}`, name: sig.name || 'Authorised Signatory', role: sig.role, image: sig.image, align: 'right' }));
    return { body: out, foot: seller.name || '' };
  }

  resume() {
    const s = this.spec, C = this.C;
    const c = s.contact || {};
    const contact = [c.email, c.phone, c.location, c.linkedin, c.github, c.website].filter(Boolean).map((v) => String(v).replace(/^https?:\/\//, ''));
    const head = [
      this.p(s.name || '', { spacing: { after: 20 }, run: { bold: true, size: 52, color: C.primaryText, font: this.F.heading } }),
      ...(s.headline ? [this.p(s.headline, { spacing: { after: 60 }, run: { size: 23, color: C.ink } })] : []),
      ...(contact.length ? [this.p(contact.join('  ·  '), { spacing: { after: 0 }, run: { size: 18, color: C.muted } })] : []),
    ];
    const out = [];
    if (s.photo) {
      const pw = tw(32);
      out.push(this.table([{ cells: [{ children: head, valign: VerticalAlign.CENTER, margins: { top: 0, bottom: 0, left: 0, right: 120 } }, { children: [this.image(s.photo, { height: 110, align: AlignmentType.RIGHT })], margins: { top: 0, bottom: 0, left: 0, right: 0 } }] }], { widths: [this.contentTw - pw, pw] }));
    } else out.push(...head);
    out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: C.primary, space: 1 } }, spacing: { before: 60, after: 120 } }));
    const sec = (t) => this.heading(t, 1, { run: { size: 22, allCaps: true, characterSpacing: 30 }, para: { border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: C.border, space: 2 } }, spacing: { before: 240, after: 100 } } });
    const tabs = [{ type: TabStopType.RIGHT, position: this.contentTw }];
    const entry = (main, dates) => this.p([...main, ...(dates ? [new TextRun({ text: `\t${dates}`, size: 18, color: C.muted })] : [])], { tabStops: tabs, keepNext: true, keepLines: true, spacing: { before: 100, after: 40 } });

    if (s.summary) out.push(sec('Summary'), ...[].concat(s.summary).map((t) => this.p(t)));
    if (s.experience?.length) {
      out.push(sec('Experience'));
      for (const j of s.experience) {
        out.push(entry([...this.tr(j.role || '', { bold: true }), ...this.tr(j.company ? ` · ${j.company}` : '', { bold: true, color: C.primaryText }), ...this.tr(j.location ? `, ${j.location}` : '', { color: C.muted })], [j.start, j.end].filter(Boolean).join(' – ')));
        if (j.points?.length) out.push(...this.list({ type: 'bullets', items: j.points }));
      }
    }
    if (s.projects?.length) {
      out.push(sec('Projects'));
      for (const p of s.projects) {
        out.push(entry([...this.tr(p.name || '', { bold: true }), ...this.tr(p.link ? ` · ${p.link.replace(/^https?:\/\//, '')}` : '', { color: C.muted })]));
        if (p.description) out.push(this.p(p.description));
      }
    }
    if (s.education?.length) {
      out.push(sec('Education'));
      for (const e of s.education) {
        out.push(entry([...this.tr(e.degree || '', { bold: true }), ...this.tr(e.school ? ` · ${e.school}` : '', { bold: true, color: C.primaryText })], e.year));
        if (e.score) out.push(this.small(e.score, { spacing: { after: 80 } }));
      }
    }
    if (s.skills?.length) out.push(sec('Skills'), this.p(s.skills.join('  ·  ')));
    for (const [t, v] of [['Certifications', s.certifications], ['Languages', s.languages]]) if (v?.length) out.push(sec(t), this.p(v.join('  ·  ')));
    return { body: out, foot: s.name || '' };
  }

  letter() {
    const s = this.spec, C = this.C;
    const from = s.from || {}, to = s.to || {}, sig = s.signature || {}, b = s.brand || {};
    const out = b.name
      ? this.letterhead({ name: b.name, tagline: b.tagline, address: b.address || from.address, contact: [b.phone || from.phone, b.email || from.email, b.website] })
      : [this.p(from.name || '', { spacing: { after: 20 }, run: { bold: true, size: 30, color: C.primaryText, font: this.F.heading } }),
        ...(from.address ? [this.small(from.address)] : []),
        this.p([from.phone, from.email].filter(Boolean).join(' · '), { border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: C.primary, space: 4 } }, spacing: { after: 240 }, run: { size: 17, color: C.muted } })];
    out.push(this.p(this.date(s.date || new Date().toISOString().slice(0, 10)), { alignment: AlignmentType.RIGHT, spacing: { after: 240 } }));
    out.push(this.p('To,', { spacing: { after: 0 } }), this.p(to.name || '', { spacing: { after: 0 }, run: { bold: true } }));
    if (to.company) out.push(this.p(to.company, { spacing: { after: 0 } }));
    if (to.address) out.push(this.p(addrLines(to.address).join('\n'), { spacing: { after: 0 } }));
    out.push(this.gap(200));
    if (s.subject) out.push(this.p([new TextRun({ text: 'Subject: ', bold: true }), ...this.runs(s.subject, { bold: true })], { spacing: { after: 240 } }));
    out.push(this.p(s.salutation || 'Dear Sir/Madam,', { keepNext: true }));
    out.push(...[].concat(s.body || []).filter(Boolean).map((t) => this.p(t, { alignment: AlignmentType.JUSTIFIED, spacing: { after: 160, line: 290, lineRule: 'auto' } })));
    out.push(this.p(s.closing || 'Yours sincerely,', { keepNext: true, spacing: { before: 200, after: 0 } }));
    if (sig.image) out.push(this.image(sig.image, { height: 54, para: { keepNext: true, spacing: { before: 60, after: 0 } } }));
    else out.push(new Paragraph({ children: [], keepNext: true, spacing: { before: 520, after: 0 } }));
    out.push(this.p(sig.name || from.name || '', { keepNext: Boolean(sig.role), spacing: { after: 0 }, run: { bold: true } }));
    if (sig.role) out.push(this.small(sig.role));
    return { body: out, foot: b.name || from.name || '' };
  }

  report() {
    const s = this.spec, C = this.C, b = s.brand || {};
    const cover = [];
    if (s.cover !== false) {
      cover.push(this.gap(1600));
      if (b.logo) cover.push(this.image(b.logo, { height: 44, para: { spacing: { after: 120 } } }));
      if (b.name) cover.push(this.p(b.name, { spacing: { after: 240 }, run: { bold: true, size: 26, color: C.primaryText, font: this.F.heading } }));
      const band = [this.p(s.title || '', { spacing: { after: s.subtitle ? 120 : 0, line: 264, lineRule: 'auto' }, run: { bold: true, size: (s.title || '').length > 48 ? 48 : 60, color: C.onPrimary, font: this.F.heading } })];
      if (s.subtitle) band.push(this.p(s.subtitle, { spacing: { after: 0 }, run: { size: 28, color: C.onPrimary } }));
      cover.push(this.table([{ cells: [{ fill: C.primary, children: band }] }], { widths: [this.contentTw], margins: { top: 480, bottom: 480, left: 400, right: 400 } }));
      const meta = [s.author, s.date ? this.date(s.date) : ''].filter(Boolean);
      meta.forEach((m, i) => cover.push(this.p(m, { spacing: { before: i ? 0 : 360, after: 40 }, run: { size: 24, color: C.muted } })));
    }
    const body = [];
    const sections = s.sections || [];
    if (s.toc ?? sections.length >= 5) body.push(...this.toc('Contents'), new Paragraph({ children: [new PageBreak()] }));
    if (s.summary) {
      body.push(this.heading('Executive summary', 1));
      const bd = { left: { style: BorderStyle.SINGLE, size: 24, color: C.primary, space: 10 } };
      [].concat(s.summary).forEach((t, i, a) => body.push(this.p(t, { border: bd, shading: { type: ShadingType.CLEAR, color: 'auto', fill: C.primarySoft }, indent: { left: 200 }, spacing: { before: i ? 0 : 60, after: i === a.length - 1 ? 200 : 0 } })));
    }
    body.push(...this.sections());
    return { cover, body, head: [s.title, b.name], foot: s.author || b.name || '' };
  }

  custom() {
    const s = this.spec, C = this.C;
    const out = [];
    if (s.title) {
      out.push(this.p(s.title, { style: 'Title', keepNext: true }));
      if (s.subtitle) out.push(this.p(s.subtitle, { style: 'Subtitle', keepNext: true }));
      out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: C.primary, space: 1 } }, spacing: { before: 0, after: 200 } }));
    }
    out.push(...this.sections());
    return { body: out, foot: s.brand?.name || s.title || '' };
  }

  meetingNotes() {
    const s = this.spec, C = this.C;
    const out = [this.p(s.title || 'Meeting notes', { style: 'Title', keepNext: true })];
    if (s.date) out.push(this.p(this.date(s.date), { style: 'Subtitle', keepNext: true }));
    out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: C.primary, space: 1 } }, spacing: { before: 0, after: 200 } }));
    if (s.attendees?.length) out.push(this.heading('Attendees', 1), this.p(s.attendees.join(' · ')));
    if (s.agenda?.length) out.push(this.heading('Agenda', 1), ...this.list({ type: 'numbered', items: s.agenda }));
    if (s.notes) out.push(this.heading('Discussion', 1), ...[].concat(s.notes).map((t) => this.p(t)));
    if (s.decisions?.length) out.push(this.heading('Decisions', 1), ...this.list({ type: 'bullets', items: s.decisions }));
    if (s.actions?.length) out.push(this.heading('Action items', 1), ...this.dataTable({ columns: ['Task', 'Owner', 'Due'], rows: s.actions.map((a) => [a.task, a.owner || '', a.due ? this.date(a.due) : '']), widths: [60, 22, 18] }));
    out.push(...this.sections());
    return { body: out, foot: s.title || '' };
  }

  proposal() {
    const s = this.spec, C = this.C, b = s.brand || {}, client = s.client || {};
    const right = [this.p('PROPOSAL', { alignment: AlignmentType.RIGHT, spacing: { after: 60 }, run: { bold: true, size: 32, color: C.primaryText, font: this.F.heading, characterSpacing: 20 } }), ...this.metaLines([['Date', this.date(s.date)], ['Valid until', this.date(s.valid_until)]])];
    const out = this.letterhead({ name: b.name, tagline: b.tagline, address: b.address, contact: [b.phone, b.email, b.website], right });
    out.push(this.p(s.title || '', { spacing: { after: 40 }, run: { bold: true, size: 40, color: C.primaryText, font: this.F.heading } }));
    out.push(this.p([new TextRun({ text: 'Prepared for ', color: C.muted }), new TextRun({ text: client.name || '', bold: true }), ...(client.contact ? [new TextRun({ text: ` · ${client.contact}`, color: C.muted })] : [])], { spacing: { after: 240 } }));
    if (s.summary) out.push(this.heading('Summary', 1), ...[].concat(s.summary).map((t) => this.p(t)));
    out.push(...this.sections());
    if (s.timeline?.length) {
      out.push(this.heading('Timeline', 1));
      out.push(this.table(s.timeline.map((t) => ({ cells: [{ children: [this.p(t.label || '', { spacing: { after: 0 }, run: { bold: true, color: C.primaryText } })] }, { children: [this.p(t.text || '', { spacing: { after: 0 } })] }] })),
        { widths: [this.contentTw * 0.28, this.contentTw * 0.72], margins: { top: 60, bottom: 60, left: 160, right: 100 }, borders: { ...NO_BORDERS, left: line(C.primary, 24), insideHorizontal: line(C.border, 2) } }), this.gap(200));
    }
    if (s.pricing?.length) {
      const rows = s.pricing.map((p) => { const q = typeof p.qty === 'number' ? p.qty : 1; return [p.name, q, p.rate, round2(q * (p.rate || 0))]; });
      const sub = round2(rows.reduce((a, r) => a + r[3], 0));
      const gst = typeof s.gst === 'number' ? round2((sub * s.gst) / 100) : 0;
      out.push(this.heading('Pricing', 1), ...this.dataTable({ columns: ['Item', 'Qty', 'Rate', 'Amount'], rows, money: ['Rate', 'Amount'], widths: [52, 10, 18, 20] }));
      const w = this.contentTw * 0.5;
      const rowsT = [['Subtotal', this.money(sub)], ...(gst ? [[`GST ${s.gst}%`, this.money(gst)]] : [])].map(([k, v]) => ({ cells: [{ children: [this.p(k, { spacing: { after: 0 } })] }, { children: [this.p(v, { alignment: AlignmentType.RIGHT, spacing: { after: 0 } })] }] }));
      rowsT.push({ cells: ['Total', this.money(sub + gst)].map((t, i) => ({ borders: { top: line(C.primary, 12) }, children: [this.p(t, { alignment: i ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { before: 40, after: 0 }, run: { bold: true, size: 24, color: C.primaryText } })] })) });
      out.push(this.table(rowsT, { widths: [w / 2, w / 2], align: AlignmentType.RIGHT, margins: { top: 30, bottom: 30, left: 120, right: 120 } }), this.gap(240));
    }
    const cw = this.contentTw / 2;
    out.push(this.table([{ cells: [
      { children: this.signature({ name: s.signature?.name || b.name || '', role: s.signature?.role || `For ${b.name || ''}`, inCell: true }), margins: { top: 0, bottom: 0, left: 0, right: 600 } },
      { children: this.signature({ name: 'Accepted by', role: client.name || '', inCell: true }), margins: { top: 0, bottom: 0, left: 600, right: 0 } },
    ] }], { widths: [cw, cw] }));
    return { body: out, foot: `${b.name || ''} · Proposal for ${client.name || ''}` };
  }

  certificate() {
    const s = this.spec, C = this.C, b = s.brand || {};
    const center = AlignmentType.CENTER;
    const serif = 'Georgia';
    const out = [];
    const issuer = s.issuer || b.name;
    if (b.logo) out.push(this.image(b.logo, { height: 50, align: center, para: { spacing: { after: 80 } } }));
    if (issuer) out.push(this.p(issuer, { alignment: center, spacing: { after: 200 }, run: { bold: true, allCaps: true, characterSpacing: 40, size: 22, color: C.primaryText } }));
    const heading = s.heading || 'Certificate of Achievement';
    out.push(this.p(heading, { alignment: center, spacing: { after: 160 }, run: { bold: true, size: heading.length > 34 ? 44 : 56, color: C.primaryText, font: serif } }));
    out.push(this.p('This certificate is proudly presented to', { alignment: center, spacing: { after: 120 }, run: { italics: true, size: 24, color: C.muted } }));
    const nameLen = String(s.recipient || '').length || 1;
    const contentPt = (this.contentTw / 20) * 0.85;
    const namePt = Math.max(20, Math.min(40, Math.floor(contentPt / (nameLen * 0.55))));
    out.push(this.p(s.recipient || '', { alignment: center, spacing: { after: 0 }, run: { bold: true, size: namePt * 2, color: C.ink, font: serif } }));
    const ind = Math.round(this.contentTw * 0.3);
    out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: C.accent, space: 1 } }, indent: { left: ind, right: ind }, spacing: { before: 60, after: 200 } }));
    out.push(this.p(s.achievement || '', { alignment: center, spacing: { after: 480, line: 300, lineRule: 'auto' }, run: { size: 25 } }));
    const sigs = (s.signatures || []).slice(0, 3);
    const metaCell = [
      ...(s.date ? [this.small('Date', { alignment: center }), this.p(this.date(s.date), { alignment: center, spacing: { after: 80 }, run: { bold: true } })] : []),
      ...(s.id ? [this.small('Certificate no.', { alignment: center }), this.p(s.id, { alignment: center, spacing: { after: 0 }, run: { bold: true } })] : []),
    ];
    const cells = [];
    if (metaCell.length) cells.push({ children: metaCell, valign: VerticalAlign.BOTTOM });
    for (const g of sigs) {
      const kids = [g.image ? this.image(g.image, { height: 50, align: center }) : new Paragraph({ children: [], spacing: { before: 520, after: 0 } }),
        this.p(g.name || '', { alignment: center, border: { top: line(C.ink, 6) }, spacing: { after: 0 }, run: { bold: true } }), ...(g.role ? [this.small(g.role, { alignment: center })] : [])];
      cells.push({ children: kids, valign: VerticalAlign.BOTTOM });
    }
    if (cells.length) {
      const w = this.contentTw / cells.length;
      out.push(this.table([{ cells: cells.map((c) => ({ ...c, margins: { top: 0, bottom: 0, left: 300, right: 300 } })) }], { widths: Array(cells.length).fill(w) }));
    }
    return { body: out, certificate: true };
  }

  // ── document ────────────────────────────────────────────────────────────

  build() {
    const s = this.spec;
    const T = {
      invoice: 'invoice', quotation: 'invoice', receipt: 'receipt', resume: 'resume', letter: 'letter', report: 'report',
      proposal: 'proposal', certificate: 'certificate', 'meeting-notes': 'meetingNotes',
    }[s.template] || 'custom';
    tocTabPos = this.contentTw;
    const r = this[T]();
    const C = this.C, F = this.F;
    const [pw, ph] = PAGE_MM[s.page?.size] || PAGE_MM.A4;
    const m = tw(this.marginMm);
    const page = {
      size: { width: tw(pw), height: tw(ph), orientation: this.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
      margin: { top: tw(16), bottom: tw(16), left: m, right: m, header: tw(8), footer: tw(8) },
    };
    const sections = [];
    if (r.certificate) {
      const bd = { style: BorderStyle.DOUBLE, size: 18, color: C.primary, space: 24 };
      sections.push({
        properties: { page: { ...page, margin: { top: m, bottom: m, left: m, right: m }, borders: { pageBorders: { display: PageBorderDisplay.ALL_PAGES, offsetFrom: PageBorderOffsetFrom.PAGE, zOrder: PageBorderZOrder.FRONT }, pageBorderTop: bd, pageBorderBottom: bd, pageBorderLeft: bd, pageBorderRight: bd } }, verticalAlign: VerticalAlignSection.CENTER },
        children: r.body,
      });
    } else {
      if (r.cover?.length) sections.push({ properties: { page }, children: r.cover });
      const head = r.head ? { default: this.header(...r.head) } : undefined;
      sections.push({ properties: { page }, headers: head, footers: { default: this.footer(r.foot) }, children: r.body });
    }

    const heading = (size, color, before, after) => ({ run: { font: this.face(F.heading), size, bold: true, color }, paragraph: { spacing: { before, after }, keepNext: true, keepLines: true } });
    return new Document({
      creator: s.brand?.name || 'Opscode Document Studio',
      title: s.title || s.name || s.subject || s.template,
      description: 'Made with Opscode Document Studio',
      features: this.hasToc ? { updateFields: true } : undefined,
      styles: {
        default: {
          document: { run: { font: this.face(F.body), size: 21, color: C.ink }, paragraph: { spacing: { after: 120, line: 276, lineRule: 'auto' } } },
          title: { run: { font: this.face(F.heading), size: 48, bold: true, color: C.primaryText }, paragraph: { spacing: { after: 60 } } },
          heading1: heading(30, C.primaryText, 280, 100),
          heading2: heading(25, C.primaryText, 220, 80),
          heading3: heading(22, C.ink, 180, 60),
          hyperlink: { run: { color: C.primaryText, underline: { type: 'single' } } },
        },
        paragraphStyles: [
          { id: 'Subtitle', name: 'Subtitle', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 26, color: C.muted }, paragraph: { spacing: { after: 160 } } },
          { id: 'Caption', name: 'Caption', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { size: 17, color: C.muted }, paragraph: { spacing: { before: 40, after: 200 } } },
          { id: 'TOC1', name: 'toc 1', basedOn: 'Normal', next: 'Normal', run: { size: 21, bold: true }, paragraph: { spacing: { before: 80, after: 40 } } },
          { id: 'TOC2', name: 'toc 2', basedOn: 'Normal', next: 'Normal', run: { size: 20, color: C.muted }, paragraph: { spacing: { after: 30 }, indent: { left: 280 } } },
        ],
      },
      numbering: {
        config: [
          { reference: 'bullets', levels: [
            { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } }, run: { color: C.primary } } },
            { level: 1, format: LevelFormat.BULLET, text: '–', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 260 } }, run: { color: C.muted } } },
          ] },
          { reference: 'numbers', levels: [
            { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 300 } }, run: { color: C.primaryText, bold: true } } },
            { level: 1, format: LevelFormat.LOWER_LETTER, text: '%2.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 800, hanging: 300 } } } },
          ] },
        ],
      },
      sections,
    });
  }
}

/**
 * Write a .docx for a document or text spec.
 * options: { ctx, getBrowser (async, only called when pictures must be drawn), buildDir, tocPages: [{ text, level, page }] }
 */
export async function writeDocx(spec, file, { ctx, getBrowser, buildDir, tocPages = [] }) {
  const assets = new WordAssets(ctx.theme, ctx);
  const first = new WordBuilder(spec, ctx, assets, { tocPages });
  first.build(); // records the pictures and headings it needs
  await assets.resolve(getBrowser, buildDir);
  const final = new WordBuilder(spec, ctx, assets, { tocPages, headings: first.headings });
  final.final = true;
  const doc = final.build();
  fs.writeFileSync(file, await Packer.toBuffer(doc));
  return { warnings: final.warnings };
}
