// Word and PowerPoint files → blocks/slides in our spec model (text, headings, lists, tables,
// images, charts, speaker notes). Styling is not kept: the document is re-made with a theme.
import fs from 'node:fs';
import path from 'node:path';
import { readZip } from './zip.mjs';
import { parseXml, kids, kid, all, first, textOf } from './xml.mjs';

const relsOf = (zip, part) => {
  const dir = path.posix.dirname(part);
  const relPath = `${dir}/_rels/${path.posix.basename(part)}.rels`;
  const out = {};
  if (!zip.has(relPath)) return out;
  for (const r of all(parseXml(zip.get(relPath).toString('utf8')), 'Relationship')) {
    const t = r.attrs.Target || '';
    out[r.attrs.Id] = { type: (r.attrs.Type || '').split('/').pop(), target: r.attrs.TargetMode === 'External' ? t : path.posix.normalize(t.startsWith('/') ? t.slice(1) : `${dir}/${t}`), external: r.attrs.TargetMode === 'External' };
  }
  return out;
};

/** Save an embedded picture into mediaDir; returns its path (or null). */
function saveMedia(zip, part, mediaDir, saved) {
  if (!mediaDir || !zip.has(part)) return null;
  if (saved[part]) return saved[part];
  fs.mkdirSync(mediaDir, { recursive: true });
  const file = path.join(mediaDir, path.posix.basename(part));
  fs.writeFileSync(file, zip.get(part));
  saved[part] = file;
  return file;
}

const isOn = (el) => el && !['0', 'false', 'off'].includes(String(el.attrs['w:val'] ?? 'true'));

// ── Word ──────────────────────────────────────────────────────────────────

export function readDocx(file, { mediaDir } = {}) {
  const zip = readZip(file);
  const docPart = 'word/document.xml';
  if (!zip.has(docPart)) throw new Error('this is not a Word document (word/document.xml missing)');
  const rels = relsOf(zip, docPart);
  const styles = {};
  if (zip.has('word/styles.xml')) for (const s of all(parseXml(zip.get('word/styles.xml').toString('utf8')), 'w:style')) styles[s.attrs['w:styleId']] = (kid(s, 'w:name')?.attrs['w:val'] || s.attrs['w:styleId'] || '').toLowerCase();
  // numId → { ilvl → 'bullet' | 'decimal' … }
  const numFmt = {};
  if (zip.has('word/numbering.xml')) {
    const nx = parseXml(zip.get('word/numbering.xml').toString('utf8'));
    const abs = {};
    for (const a of all(nx, 'w:abstractNum')) abs[a.attrs['w:abstractNumId']] = Object.fromEntries(kids(a, 'w:lvl').map((l) => [l.attrs['w:ilvl'], kid(l, 'w:numFmt')?.attrs['w:val'] || 'bullet']));
    for (const n of all(nx, 'w:num')) numFmt[n.attrs['w:numId']] = abs[kid(n, 'w:abstractNumId')?.attrs['w:val']] || {};
  }
  const saved = {};
  const images = [];

  const runText = (r) => {
    let s = '';
    for (const c of r.children) {
      if (c.name === 'w:t') s += textOf(c);
      else if (c.name === 'w:tab') s += '\t';
      else if (c.name === 'w:br' || c.name === 'w:cr') s += '\n';
    }
    const pr = kid(r, 'w:rPr');
    const t = s.trim();
    if (!t) return s;
    if (pr && isOn(kid(pr, 'w:b')) && !/\*/.test(t)) s = s.replace(t, `*${t}*`);
    else if (pr && isOn(kid(pr, 'w:i')) && !/_/.test(t)) s = s.replace(t, `_${t}_`);
    return s;
  };
  const paraText = (p) => {
    let s = '';
    for (const c of p.children) {
      if (c.name === 'w:r') {
        s += runText(c);
        for (const blip of all(c, 'a:blip')) {
          const rel = rels[blip.attrs['r:embed']];
          if (rel && !rel.external) { const f = saveMedia(zip, rel.target, mediaDir, saved); images.push(f || rel.target); p._img = f || rel.target; }
        }
      } else if (c.name === 'w:hyperlink') {
        const t = kids(c, 'w:r').map(runText).join('');
        const rel = rels[c.attrs['r:id']];
        s += rel?.external && t.trim() ? `[${t.replace(/[*_]/g, '')}](${rel.target})` : t;
      } else if (['w:ins', 'w:smartTag', 'w:sdt', 'w:fldSimple'].includes(c.name)) {
        s += all(c, 'w:r').map(runText).join('');
      }
    }
    return s.replace(/\*\*/g, '').replace(/[ \t]+\n/g, '\n').trim();
  };

  const blocks = [];
  let title = '', subtitle = '';
  const table = (tbl) => {
    const cells = kids(tbl, 'w:tr').map((tr) => kids(tr, 'w:tc').map((tc) => all(tc, 'w:p', ['w:tbl']).map(paraText).filter(Boolean)));
    if (!cells.length) return;
    const width = Math.max(...cells.map((r) => r.length));
    // Layout tables (one row or one column) are really text: keep each paragraph.
    if (width === 1 || cells.length === 1) { cells.flat(2).forEach((t) => blocks.push({ type: 'paragraph', text: t })); return; }
    const rows = cells.map((r) => r.map((ps) => ps.join(' ').replace(/[*_]/g, '')));
    const norm = rows.map((r) => [...r, ...Array(width - r.length).fill('')]);
    const columns = norm[0].map((c, i) => c || `Column ${i + 1}`);
    const money = moneyColumns(columns, norm.slice(1));
    blocks.push({ type: 'table', columns, rows: norm.slice(1).map((r) => r.map(cellValue)), ...(money.length ? { money } : {}) });
  };
  let list = null;
  const endList = () => { if (list) blocks.push(list); list = null; };
  const para = (p) => {
    const pr = kid(p, 'w:pPr');
    const styleId = kid(pr, 'w:pStyle')?.attrs['w:val'] || '';
    const style = styles[styleId] || styleId.toLowerCase();
    if (/^toc|table of contents/.test(style)) return;
    const text = paraText(p);
    if (!text) { if (p._img) { endList(); blocks.push({ type: 'image', src: p._img }); } return; }
    const outline = kid(pr, 'w:outlineLvl')?.attrs['w:val'];
    const hm = /heading\s*(\d)/.exec(style);
    const plainText = text.replace(/^\*(.*)\*$/, '$1');
    if (style === 'title') { endList(); if (!title) title = plainText; else blocks.push({ type: 'heading', text: plainText, level: 1 }); return; }
    if (style === 'subtitle') { endList(); if (!subtitle) subtitle = plainText; else blocks.push({ type: 'paragraph', text }); return; }
    if (hm || outline !== undefined) { endList(); blocks.push({ type: 'heading', text: plainText, level: hm ? +hm[1] : +outline + 1 }); return; }
    const num = kid(pr, 'w:numPr');
    if (num || /list/.test(style)) {
      const id = kid(num, 'w:numId')?.attrs['w:val'];
      const lvl = kid(num, 'w:ilvl')?.attrs['w:val'] || '0';
      const fmt = numFmt[id]?.[lvl] || (/number/.test(style) ? 'decimal' : 'bullet');
      const type = fmt === 'bullet' || fmt === 'none' ? 'bullets' : 'numbered';
      if (id === '0') { endList(); blocks.push({ type: 'paragraph', text }); return; }
      if (list?.type !== type) { endList(); list = { type, items: [] }; }
      if (lvl !== '0' && list.items.length) {
        const last = list.items[list.items.length - 1];
        const obj = typeof last === 'string' ? { text: last, items: [] } : last;
        obj.items.push(text);
        list.items[list.items.length - 1] = obj;
      } else list.items.push(text);
      return;
    }
    endList();
    if (/quote/.test(style)) blocks.push({ type: 'quote', text });
    else blocks.push({ type: 'paragraph', text });
    if (p._img) blocks.push({ type: 'image', src: p._img });
  };
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.name === 'w:p') para(c);
      else if (c.name === 'w:tbl') { endList(); table(c); }
      else if (c.name === 'w:sdt') walk(kid(c, 'w:sdtContent') || { children: [] });
      else if (c.name === 'w:customXml' || c.name === 'w:sdtContent') walk(c);
    }
  };
  const body = first(parseXml(zip.get(docPart).toString('utf8')), 'w:body');
  walk(body);
  endList();
  // First heading-like big paragraph as title when there is no Title style.
  if (!title && blocks[0]?.type === 'heading' && blocks[0].level === 1 && blocks.filter((b) => b.type === 'heading' && b.level === 1).length === 1) title = blocks.shift().text;
  return { kind: 'document', title, subtitle, blocks, images };
}

/** "₹1,200.00" → 1200, "45" → 45, "−3" → -3; anything else (incl. "007", phone numbers) stays text. */
export function cellValue(s) {
  const t = String(s ?? '').trim();
  const m = /^([-−])?\s*(?:₹|rs\.?|inr|\$)?\s*(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d+)?$/i.exec(t);
  if (!m || /^0\d/.test(m[2])) return t;
  const n = Number((m[2] + (m[3] || '')).replace(/,/g, ''));
  return m[1] ? -n : n;
}
const MONEY_CELL = /^[-−]?\s*(₹|rs\.?\s|inr\s)/i;
/** Columns whose cells were written as ₹ amounts. */
export const moneyColumns = (columns, rawRows) => columns.filter((_, i) => rawRows.some((r) => MONEY_CELL.test(String(r[i] ?? '').trim())));

/** Group heading-level-1 blocks into sections: [{ heading, blocks }]. */
export function toSections(blocks) {
  const sections = [];
  let cur = { blocks: [] };
  for (const b of blocks) {
    if (b.type === 'heading' && b.level === 1) { if (cur.heading || cur.blocks.length) sections.push(cur); cur = { heading: b.text, blocks: [] }; }
    else cur.blocks.push(b.type === 'heading' ? { ...b, level: Math.min(3, b.level) } : b);
  }
  if (cur.heading || cur.blocks.length) sections.push(cur);
  return sections;
}

// ── PowerPoint ────────────────────────────────────────────────────────────

const CHART_KIND = { 'c:barChart': 'column', 'c:bar3DChart': 'column', 'c:lineChart': 'line', 'c:line3DChart': 'line', 'c:pieChart': 'pie', 'c:pie3DChart': 'pie', 'c:doughnutChart': 'donut', 'c:areaChart': 'area' };

function readChart(xml) {
  const x = parseXml(xml);
  const plot = first(x, 'c:plotArea');
  const typeEl = kids(plot).find((c) => CHART_KIND[c.name]);
  if (!typeEl) return null;
  let chart = CHART_KIND[typeEl.name];
  if (chart === 'column') {
    if (kid(typeEl, 'c:barDir')?.attrs.val === 'bar') chart = 'bar';
    if (/stacked/i.test(kid(typeEl, 'c:grouping')?.attrs.val || '')) chart = 'stacked';
  }
  const pts = (n) => all(n, 'c:pt').sort((a, b) => +a.attrs.idx - +b.attrs.idx).map((p) => textOf(kid(p, 'c:v')));
  const series = kids(typeEl, 'c:ser').map((s) => ({ name: textOf(first(kid(s, 'c:tx') || { children: [] }, 'c:v')) || 'Series', values: pts(kid(s, 'c:val') || { children: [] }).map(Number) }));
  const labels = pts(kid(kids(typeEl, 'c:ser')[0], 'c:cat') || { children: [] });
  const title = textOf(first(x, 'c:title') || { children: [] }).trim();
  return { chart, labels, series, title };
}

export function readPptx(file, { mediaDir } = {}) {
  const zip = readZip(file);
  const pres = 'ppt/presentation.xml';
  if (!zip.has(pres)) throw new Error('this is not a PowerPoint file (ppt/presentation.xml missing)');
  const prels = relsOf(zip, pres);
  const px = parseXml(zip.get(pres).toString('utf8'));
  const order = all(px, 'p:sldId').map((s) => prels[s.attrs['r:id']]?.target).filter(Boolean);
  const slideH = +(first(px, 'p:sldSz')?.attrs.cy || 6858000);
  const saved = {};
  const slides = [];
  for (const part of order) {
    if (!zip.has(part)) continue;
    const rels = relsOf(zip, part);
    const x = parseXml(zip.get(part).toString('utf8'));
    const tree = first(x, 'p:spTree');
    let title = '', subtitle = '', isCover = false;
    const bodies = [];
    const s = {};
    const boxes = [];
    for (const sp of all(tree, 'p:sp')) {
      const ph = first(sp, 'p:ph');
      const type = ph?.attrs.type || (ph ? 'body' : 'text');
      const paras = all(sp, 'a:p').map((p) => ({ lvl: +(kid(p, 'a:pPr')?.attrs.lvl || 0), text: all(p, 'a:t').map(textOf).join('').trim() })).filter((p) => p.text);
      if (!paras.length) continue;
      const size = Math.max(0, ...[...all(sp, 'a:rPr'), ...all(sp, 'a:defRPr'), ...all(sp, 'a:endParaRPr')].map((r) => +(r.attrs.sz || 0))) / 100;
      const off = first(kid(sp, 'p:spPr') || { children: [] }, 'a:off');
      const y = +(off?.attrs.y || 0), x = +(off?.attrs.x || 0);
      if (['sldNum', 'dt', 'ftr'].includes(type)) continue;
      // Footers and slide numbers drawn as plain text boxes.
      if (type === 'text' && ((y > slideH * 0.88 && (!size || size <= 14)) || /^\d+\s*(\/|of)\s*\d+$/.test(paras.map((p) => p.text).join(' ')))) continue;
      boxes.push({ type, paras, size, y, x });
    }
    for (const b of boxes) {
      if (b.type === 'title' || b.type === 'ctrTitle') { title = b.paras.map((p) => p.text).join(' '); isCover ||= b.type === 'ctrTitle'; }
      else if (b.type === 'subTitle') subtitle = b.paras.map((p) => p.text).join(' ');
    }
    let rest = boxes.filter((b) => !['title', 'ctrTitle', 'subTitle'].includes(b.type));
    // Text boxes without placeholders: the largest text (then the topmost) is the title.
    if (!title && rest.length) {
      // Prefer text at the top of the slide (where titles sit); big numbers lower down are content.
      const top = rest.filter((b) => b.y < slideH * 0.18);
      const bySize = (list) => [...list].sort((a, b) => b.size - a.size || a.y - b.y)[0];
      const topT = top.length ? bySize(top) : null, bigT = bySize(rest);
      // …unless, on the first slide, the top text is a small label and much bigger text sits lower (cover).
      const t = topT && !(slides.length === 0 && bigT.size >= topT.size * 1.5) ? topT : bigT;
      title = t.paras[0].text;
      if (slides.length === 0 && t.size >= 32) isCover = true;
      rest = rest.map((b) => (b === t ? { ...b, paras: b.paras.slice(1) } : b)).filter((b) => b.paras.length);
      if (isCover && !subtitle) { const sub = rest.sort((a, b) => a.y - b.y).find((b) => b.y > t.y); if (sub) { subtitle = sub.paras.map((p) => p.text).join(' '); rest = rest.filter((b) => b !== sub); } }
    }
    // Reading order: column by column (1-inch buckets), top to bottom inside a column.
    const col = (b) => Math.round(b.x / 914400);
    rest.sort((a, b) => col(a) - col(b) || a.y - b.y).forEach((b) => bodies.push(b.paras));
    const items = bodies.flat();
    for (const gf of all(tree, 'p:graphicFrame')) {
      const tbl = first(gf, 'a:tbl');
      if (tbl) {
        const rows = all(tbl, 'a:tr').map((tr) => kids(tr, 'a:tc').map((tc) => all(tc, 'a:t').map(textOf).join(' ').trim()));
        if (rows.length > 1) { s.columns = rows[0]; s.rows = rows.slice(1).map((r) => r.map(cellValue)); s.money = moneyColumns(rows[0], rows.slice(1)); }
      }
      const cref = first(gf, 'c:chart');
      if (cref) { const rel = rels[cref.attrs['r:id']]; if (rel && zip.has(rel.target)) { const c = readChart(zip.get(rel.target).toString('utf8')); if (c) s.chartData = c; } }
    }
    const pic = first(tree, 'p:pic');
    if (pic) { const rel = rels[first(pic, 'a:blip')?.attrs['r:embed']]; if (rel && !rel.external) s.image = saveMedia(zip, rel.target, mediaDir, saved) || undefined; }
    // Speaker notes.
    const noteRel = Object.values(rels).find((r) => r.type === 'notesSlide');
    if (noteRel && zip.has(noteRel.target)) {
      const nx = parseXml(zip.get(noteRel.target).toString('utf8'));
      const body = all(nx, 'p:sp').filter((sp) => first(sp, 'p:ph')?.attrs.type === 'body');
      const notes = body.flatMap((sp) => all(sp, 'a:p').map((p) => all(p, 'a:t').map(textOf).join(''))).join('\n').trim();
      if (notes) s.notes = notes;
    }
    // Pick a layout from what is on the slide.
    let slide;
    if (s.chartData) slide = { layout: 'chart', title: title || s.chartData.title || 'Chart', chart: s.chartData.chart, labels: s.chartData.labels, series: s.chartData.series };
    else if (s.columns) slide = { layout: 'table', title: title || 'Table', columns: s.columns, rows: s.rows, ...(s.money?.length ? { money: s.money } : {}) };
    else if (isCover || (!items.length && (subtitle || slides.length === 0))) slide = { layout: 'title', title: title || 'Untitled', ...(subtitle || items.length ? { subtitle: subtitle || items.map((i) => i.text).join(' ') } : {}) };
    else if (items.length) slide = { layout: 'bullets', title: title || 'Slide', bullets: nestBullets(items) };
    else if (s.image) slide = { layout: 'image', title, image: s.image };
    else slide = { layout: 'section', title: title || 'Slide' };
    if (s.image && slide.layout === 'bullets') slide.image = s.image;
    if (s.notes) slide.notes = s.notes;
    slides.push(slide);
  }
  return { kind: 'presentation', title: slides[0]?.title || '', slides };
}

function nestBullets(items) {
  const out = [];
  for (const it of items) {
    if (it.lvl > 0 && out.length) {
      const last = out[out.length - 1];
      const obj = typeof last === 'string' ? { text: last, items: [] } : last;
      obj.items.push(it.text);
      out[out.length - 1] = obj;
    } else out.push(it.text);
  }
  return out;
}
