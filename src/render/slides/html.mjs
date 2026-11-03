// Slide model → HTML (1280×720 per slide). Used for PDF/PNG output and to measure text:
// the page runtime shrinks [data-fit] boxes, and the fitted sizes go into the PPTX.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontFaceCss, themeVars } from '../theme.mjs';
import { renderChart } from '../html/chart.mjs';
import { esc, resolveSrc, cellText } from '../html/blocks.mjs';

const RUNTIME = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'html', 'runtime.js'), 'utf8');
const PX = 96;               // CSS px per inch
const PT = 96 / 72;          // CSS px per point
const px = (inch) => +(inch * PX).toFixed(2);
const box = (e) => `left:${px(e.x)}px;top:${px(e.y)}px;width:${px(e.w)}px;height:${px(e.h)}px`;

function runsHtml(runs, { heading, accent }) {
  return runs.map((r) => (r.strong ? (heading ? `<b style="color:#${accent}">${esc(r.text)}</b>` : `<b>${esc(r.text)}</b>`) : esc(r.text))).join('');
}

function element(e, deck, ctx, slideBg) {
  const C = deck.colors;
  const fontFamily = (f) => (f === 'heading' ? (deck.fonts.heading === 'Rozha One' ? "'Rozha One','Hind',serif" : "'Poppins','Hind',sans-serif") : "'Hind','Poppins',sans-serif");
  switch (e.t) {
    case 'rect': case 'ellipse':
      return `<div class="el" style="${box(e)};background:#${e.fill};opacity:${(100 - (e.transparency || 0)) / 100};border-radius:${e.t === 'ellipse' ? '50%' : `${px(e.radius || 0)}px`};${e.line ? `border:1.5px solid #${e.line};` : ''}"></div>`;
    case 'text': {
      const jc = e.valign === 'middle' ? 'safe center' : e.valign === 'bottom' ? 'safe flex-end' : 'flex-start';
      return `<div class="el txt" ${e.fit ? 'data-fit data-fit-min="0.4"' : ''} data-id="${e.id}" data-path="slides[${e.slide}]" style="${box(e)};font-size:${(e.size * PT).toFixed(2)}px;font-family:${fontFamily(e.font)};color:#${e.color};font-weight:${e.bold ? 700 : 400};text-align:${e.align};justify-content:${jc};line-height:${e.lineSpacing}"><span>${runsHtml(e.runs, { heading: e.font === 'heading', accent: e.accent })}</span></div>`;
    }
    case 'bullets': {
      const tag = e.numbered ? 'ol' : 'ul';
      return `<div class="el bl" data-fit data-fit-min="0.45" data-id="${e.id}" data-path="slides[${e.slide}]" style="${box(e)};font-size:${(e.size * PT).toFixed(2)}px;color:#${e.color};--dot:#${e.dot}"><${tag}>${e.items.map((r) => `<li>${runsHtml(r, { heading: false })}</li>`).join('')}</${tag}></div>`;
    }
    case 'image': {
      const src = esc(resolveSrc(e.src, ctx.baseDir));
      return `<div class="el img" data-path="slides[${e.slide}].image" style="${box(e)};border-radius:${e.circle ? '50%' : `${px(e.radius || 0)}px`}"><img src="${src}" style="object-fit:${e.sizing === 'contain' ? 'contain' : 'cover'}" alt=""/></div>`;
    }
    case 'chart': {
      const darkBg = slideBg && (parseInt(slideBg.slice(0, 2), 16) + parseInt(slideBg.slice(2, 4), 16) + parseInt(slideBg.slice(4, 6), 16)) < 300;
      const theme = { ...ctx.theme, ink: darkBg ? '#f1f5f9' : '#0f172a', muted: darkBg ? '#94a3b8' : '#64748b', border: darkBg ? '#334155' : '#e2e8f0', bg: `#${slideBg || 'ffffff'}` };
      return `<div class="el chart" style="${box(e)}">${renderChart(e.chart, { width: Math.round(px(e.w)), height: Math.round(px(e.h)), theme, currency: ctx.currency, locale: ctx.locale, fontSize: 17 })}</div>`;
    }
    case 'table': {
      const kinds = e.columns.map((c) => ((e.money || []).includes(c) ? 'money' : null));
      const num = e.columns.map((_, i) => e.rows.some((r) => typeof r[i] === 'number'));
      return `<div class="el tblw" data-fit data-fit-min="0.55" data-id="${e.id}" data-path="slides[${e.slide}]" style="${box(e)};font-size:${((e.size || 16) * PT).toFixed(2)}px"><table><thead><tr>${e.columns.map((c, i) => `<th class="${num[i] ? 'n' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${e.rows.map((r) => `<tr>${e.columns.map((_, i) => `<td class="${num[i] ? 'n' : ''}">${esc(cellText(r[i], kinds[i], ctx))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    default: return '';
  }
}

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#d9dde3;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:1280px 720px;margin:0}
body{font-family:'Hind',sans-serif;text-rendering:geometricPrecision}
#deck{display:flex;flex-direction:column;align-items:center;gap:20px;padding:20px}
@media print{html,body{background:none}#deck{gap:0;padding:0;display:block}}
.slide{width:1280px;height:720px;position:relative;overflow:hidden;break-after:page;page-break-after:always}
.slide:last-child{break-after:auto;page-break-after:auto}
.el{position:absolute;overflow:hidden}
.txt{display:flex;flex-direction:column;white-space:pre-wrap;padding-bottom:.1em}
.bl ul,.bl ol{list-style:none;display:flex;flex-direction:column;gap:.45em;line-height:1.25}
.bl li{position:relative;padding-left:1.15em}
.bl ul li::before{content:'';position:absolute;left:.15em;top:.48em;width:.42em;height:.42em;border-radius:50%;background:var(--dot)}
.bl ol{counter-reset:n}.bl ol li{counter-increment:n}.bl ol li::before{content:counter(n) '.';position:absolute;left:0;color:var(--dot);font-weight:700}
.img img{width:100%;height:100%;display:block}
.chart svg{width:100%;height:100%}
.tblw table{width:100%;border-collapse:collapse;line-height:1.3}
.tblw th{background:var(--primary);color:var(--on-primary);text-align:left;padding:.45em .7em;font-weight:600}
.tblw td{padding:.4em .7em;border-bottom:1px solid var(--border)}
.tblw tbody tr:nth-child(even) td{background:var(--surface)}
.tblw .n{text-align:right;white-space:nowrap}
`;

export function deckHtml(deck, ctx, { title } = {}) {
  const slides = deck.slides.map((s, i) => `<section class="slide" data-n="${i + 1}" style="background:#${s.bg}">${s.els.map((e) => element({ ...e, slide: i }, deck, ctx, s.bg)).join('')}</section>`).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title || 'Presentation')}</title><style>${fontFaceCss()}\n${themeVars(ctx.theme)}\n${CSS}</style></head><body><main id="deck">${slides}</main><script>${RUNTIME}</script></body></html>`;
}
