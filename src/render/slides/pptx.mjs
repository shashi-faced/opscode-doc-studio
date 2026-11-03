// Slide model → .pptx (pptxgenjs): native text boxes, shapes, images, editable charts and
// tables, speaker notes. Font sizes come from the Chrome-fitted layout when available.
import fs from 'node:fs';
import path from 'node:path';
import { PptxGenJS } from '../../../vendor/engine.mjs';
import { cellText } from '../html/blocks.mjs';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function textRuns(runs, { heading, accent, color }) {
  return runs.map((r) => ({ text: r.text, options: r.strong ? (heading ? { color: accent, bold: true } : { bold: true }) : {} }));
}

/** Resolve an image source to something pptxgenjs can embed (local file or data URL). */
function imageSource(src, baseDir) {
  if (!src) return null;
  if (/^data:image\//.test(src)) return { data: src.replace(/^data:/, '') };
  if (/^https?:/i.test(src)) return null; // downloaded earlier by the renderer (see localImages)
  const p = path.resolve(baseDir, src.replace(/^file:\/\//, '').replace(/^~(?=\/)/, process.env.HOME || '~'));
  return fs.existsSync(p) ? { path: p } : null;
}

const CHART_TYPE = { bar: 'bar', column: 'bar', stacked: 'bar', line: 'line', area: 'area', pie: 'pie', donut: 'doughnut' };

export async function writePptx(deck, file, { spec, ctx, sizes = {}, images = {} }) {
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE'; // 13.333 × 7.5 in
  p.author = spec.brand?.name || 'Opscode Document Studio';
  p.company = spec.brand?.name || '';
  p.title = spec.title || 'Presentation';
  const C = deck.colors;
  const face = (f) => (f === 'heading' ? deck.fonts.heading : deck.fonts.body);
  const fitted = (e) => (sizes[e.id] ? Math.max(8, Math.round(sizes[e.id] * 10) / 10) : e.size);
  const money = ctx.currency === 'INR' ? '₹#,##,##0' : '#,##0';

  deck.slides.forEach((s) => {
    const sl = p.addSlide();
    sl.background = { color: s.bg };
    for (const e of s.els) {
      switch (e.t) {
        case 'rect': case 'ellipse': {
          const shape = e.t === 'ellipse' ? p.ShapeType.ellipse : e.radius ? p.ShapeType.roundRect : p.ShapeType.rect;
          sl.addShape(shape, { x: e.x, y: e.y, w: e.w, h: e.h, fill: { color: e.fill, transparency: e.transparency || 0 }, line: e.line ? { color: e.line, width: 1 } : { type: 'none' }, ...(e.radius && e.t !== 'ellipse' ? { rectRadius: Math.min(0.5, e.radius / Math.min(e.w, e.h)) } : {}) });
          break;
        }
        case 'text':
          sl.addText(textRuns(e.runs, { heading: e.font === 'heading', accent: e.accent, color: e.color }), {
            x: e.x, y: e.y, w: e.w, h: e.h, fontFace: face(e.font), fontSize: fitted(e), color: e.color, bold: e.bold,
            align: e.align, valign: e.valign, margin: 0, lineSpacingMultiple: e.lineSpacing, fit: e.fit ? 'shrink' : undefined,
          });
          break;
        case 'bullets': {
          const size = fitted(e);
          const items = e.items.map((r, i) => textRuns(r, { heading: false }).map((run, j, arr) => ({
            text: run.text,
            options: { ...run.options, ...(j === 0 ? { bullet: e.numbered ? { type: 'number' } : { code: '25CF' }, paraSpaceAfter: size * 0.45 } : {}), ...(j === arr.length - 1 && i < e.items.length - 1 ? { breakLine: true } : {}) },
          }))).flat();
          sl.addText(items, { x: e.x, y: e.y, w: e.w, h: e.h, fontFace: face('body'), fontSize: size, color: e.color, valign: 'top', margin: 0, lineSpacingMultiple: 1.15, fit: 'shrink' });
          break;
        }
        case 'image': {
          const src = images[e.src] ? { path: images[e.src] } : imageSource(e.src, ctx.baseDir);
          if (!src) break;
          sl.addImage({ ...src, x: e.x, y: e.y, w: e.w, h: e.h, sizing: { type: e.sizing === 'contain' ? 'contain' : 'cover', w: e.w, h: e.h }, rounding: !!e.circle });
          break;
        }
        case 'chart': {
          const c = e.chart;
          const type = CHART_TYPE[c.chart] || 'bar';
          const data = (c.series || []).map((sr) => ({ name: sr.name || ' ', labels: (c.labels || []).map(String), values: sr.values.map((v) => (isNum(v) ? v : 0)) }));
          const isMoney = c.money === true || (Array.isArray(c.money) && c.money.length > 0) || /₹|\brs\b\.?|\binr\b|revenue|sales|amount|price|cost|profit|income|expense|budget|salary|fees?\b/i.test(`${c.title || ''} ${data.map((d) => d.name).join(' ')}`);
          const fmt = c.percent ? '0%' : isMoney ? money : '#,##0';
          const pieFmt = '0%'; // pie/donut labels are shares of the whole
          const pie = type === 'pie' || type === 'doughnut';
          sl.addChart(p.ChartType[type], pie ? data.slice(0, 1) : data, {
            x: e.x, y: e.y, w: e.w, h: e.h,
            barDir: c.chart === 'bar' ? 'bar' : 'col', barGrouping: c.chart === 'stacked' ? 'stacked' : 'clustered',
            // One series = one colour (otherwise PowerPoint may colour every bar differently).
            chartColors: (pie || data.length > 1 ? ctx.theme.chart : ctx.theme.chart.slice(0, 1)).map((h) => h.replace('#', '')),
            showValue: !pie && data.length <= 2 && (c.labels || []).length <= 12, showPercent: pie, showLegend: pie || data.length > 1, legendPos: pie ? 'r' : 'b',
            dataLabelFormatCode: pie ? pieFmt : fmt, valAxisLabelFormatCode: fmt, dataLabelFontSize: pie ? 14 : 12, dataLabelColor: pie ? 'FFFFFF' : C.ink,
            catAxisLabelFontSize: 13, valAxisLabelFontSize: 12, catAxisLabelColor: C.ink, valAxisLabelColor: C.muted, legendFontSize: 13, legendColor: C.ink,
            valGridLine: { color: C.border, size: 0.75 }, catGridLine: { style: 'none' }, holeSize: 55,
            lineSize: 3, lineDataSymbol: 'circle', lineDataSymbolSize: 8, barGapWidthPct: 60,
            catAxisLabelFontFace: deck.fonts.body, valAxisLabelFontFace: deck.fonts.body, dataLabelFontFace: deck.fonts.body, legendFontFace: deck.fonts.body,
          });
          break;
        }
        case 'table': {
          const size = fitted(e);
          const kinds = e.columns.map((c) => ((e.money || []).includes(c) ? 'money' : null));
          const num = e.columns.map((_, i) => e.rows.some((r) => isNum(r[i])));
          const head = e.columns.map((c, i) => ({ text: String(c), options: { bold: true, color: C.onPrimary, fill: { color: C.primary }, align: num[i] ? 'right' : 'left' } }));
          const body = e.rows.map((r, ri) => e.columns.map((_, i) => ({ text: cellText(r[i], kinds[i], ctx), options: { color: C.ink, fill: { color: ri % 2 ? C.surface : C.bg }, align: num[i] ? 'right' : 'left' } })));
          // Column widths from content length.
          const lens = e.columns.map((c, i) => Math.max(String(c).length, ...e.rows.map((r) => cellText(r[i], kinds[i], ctx).length), 3));
          const sum = lens.reduce((a, b) => a + b, 0);
          sl.addTable([head, ...body], { x: e.x, y: e.y, w: e.w, colW: lens.map((l) => +(e.w * l / sum).toFixed(3)), fontFace: deck.fonts.body, fontSize: size, border: { type: 'solid', pt: 0.5, color: C.border }, margin: [4, 8, 4, 8], autoPage: false });
          break;
        }
        default: break;
      }
    }
    if (s.notes) sl.addNotes(s.notes);
  });
  const buf = await p.write({ outputType: 'nodebuffer' });
  fs.writeFileSync(file, buf);
}
