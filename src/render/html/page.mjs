// HTML shell + base CSS for paged documents and fixed-size image canvases.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontFaceCss, themeVars } from '../theme.mjs';

const RUNTIME = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'runtime.js'), 'utf8');

export const PAGE_MM = { A4: [210, 297], A5: [148, 210], A3: [297, 420], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
export const MM_PX = 96 / 25.4;

export function pageSize(page = {}) {
  const [w, h] = PAGE_MM[page.size] || PAGE_MM.A4;
  return page.orientation === 'landscape' ? [h, w] : [w, h];
}

const DOC_CSS = (wmm, hmm) => `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#d9dde3}
body{font-family:var(--font-body);color:var(--ink);font-size:10.5pt;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact;text-rendering:geometricPrecision}
@page{size:${wmm}mm ${hmm}mm;margin:0}
#flow{display:none}
#pages{display:flex;flex-direction:column;align-items:center;gap:18px;padding:18px}
@media print{html,body{background:none}#pages{gap:0;padding:0;display:block}}
.page{width:${wmm}mm;height:${hmm}mm;background:var(--bg);position:relative;overflow:hidden;display:flex;flex-direction:column;padding:14mm 15mm 10mm;break-after:page;page-break-after:always}
.page:last-child{break-after:auto;page-break-after:auto}
.page-head{display:flex;justify-content:space-between;font-size:8pt;color:var(--muted);margin:-6mm 0 5mm;min-height:4mm}
.page-body{flex:1;min-height:0;overflow:hidden}
.page-foot{display:flex;justify-content:space-between;gap:12px;font-size:8pt;color:var(--muted);border-top:1px solid var(--border);padding-top:5px;margin-top:6px}
.cover-page{padding:0}.cover-page .page-head,.cover-page .page-foot{display:none}
h1,h2,h3,h4,h5,h6{font-family:var(--font-heading);color:var(--primary-text);line-height:1.25;font-weight:700}
h2{font-size:15pt;margin:14px 0 6px}h3{font-size:12.5pt;margin:12px 0 5px}h4{font-size:11pt;margin:10px 0 4px;color:var(--ink)}
.page-body>:first-child{margin-top:0}
p{margin:0 0 8px}
a{color:var(--primary-text);text-decoration:none}
mark{background:var(--accent-soft);color:inherit;padding:0 .15em;border-radius:3px}
code{font-family:var(--font-mono);font-size:.9em;background:var(--surface);padding:0 .25em;border-radius:3px}
ul,ol{margin:0 0 8px;padding-left:18px}li{margin:2px 0}li::marker{color:var(--primary)}
ul.cont,ol.cont{margin-top:0}
table.tbl{width:100%;border-collapse:collapse;font-size:9.5pt;margin:6px 0 12px}
table.tbl caption{text-align:left;font-weight:600;margin-bottom:4px;color:var(--ink)}
table.tbl th{background:var(--primary);color:var(--on-primary);text-align:left;font-weight:600;padding:6px 8px;font-family:var(--font-body)}
table.tbl td{padding:5px 8px;border-bottom:1px solid var(--border);vertical-align:top}
table.tbl.striped tbody tr:nth-child(even) td{background:var(--surface)}
table.tbl .num{text-align:right;white-space:nowrap}
table.tbl tfoot td{font-weight:700;border-top:2px solid var(--primary);border-bottom:none}
table.tbl.fixed{table-layout:fixed}
table.tbl.compact{font-size:7pt;table-layout:fixed}table.tbl.compact th,table.tbl.compact td{padding:2px 1px;text-align:center;white-space:pre-line;overflow:hidden}table.tbl.compact td:nth-child(2),table.tbl.compact th:nth-child(2){text-align:left;padding-left:3px}table.tbl.compact th{font-size:6.5pt;line-height:1.15}
figure{margin:8px 0 14px}figure.chart figcaption{font-weight:600;font-size:10pt;margin-bottom:4px}
figure.img{text-align:center}figure.img img{max-width:100%;max-height:120mm;border-radius:var(--radius)}
figcaption{font-size:8.5pt;color:var(--muted);margin-top:4px}
dl.kv{display:grid;grid-template-columns:1fr;gap:4px 18px;margin:4px 0 12px}dl.kv.two{grid-template-columns:1fr 1fr}
dl.kv div{display:flex;gap:10px;border-bottom:1px dashed var(--border);padding:3px 0}dl.kv dt{color:var(--muted);min-width:34%}dl.kv dd{font-weight:600}
.stats{display:grid;gap:10px;margin:6px 0 14px}.stats.n1{grid-template-columns:1fr}.stats.n2{grid-template-columns:repeat(2,1fr)}.stats.n3{grid-template-columns:repeat(3,1fr)}.stats.n4{grid-template-columns:repeat(4,1fr)}
.stat{background:var(--primary-soft);border-radius:var(--radius);padding:10px 12px}.stat .v{font-family:var(--font-heading);font-size:19pt;font-weight:700;color:var(--primary-text);line-height:1.1}.stat .l{font-size:9pt;color:var(--muted)}
blockquote{border-left:4px solid var(--accent);background:var(--surface);padding:10px 14px;margin:6px 0 12px;border-radius:0 var(--radius) var(--radius) 0}blockquote p{font-size:11.5pt;margin:0}blockquote cite{display:block;margin-top:4px;color:var(--muted);font-style:normal;font-size:9pt}
.callout{padding:9px 12px;border-radius:var(--radius);margin:6px 0 12px;border-left:4px solid}
.tone-info{background:#eff6ff;border-color:#3b82f6}.tone-success{background:#ecfdf5;border-color:#10b981}.tone-warning{background:#fffbeb;border-color:#f59e0b}.tone-danger{background:#fef2f2;border-color:#ef4444}
pre.code{font-family:var(--font-mono);font-size:8.5pt;background:var(--surface);border:1px solid var(--border);padding:8px 10px;border-radius:var(--radius);white-space:pre-wrap;margin:6px 0 12px}
hr{border:0;border-top:1px solid var(--border);margin:12px 0}
.signature{width:62mm;margin:18px 0 6px}.signature img{height:16mm;object-fit:contain}.sig-space{height:14mm}.sig-line{border-top:1px solid var(--ink);margin-bottom:3px}.sig-name{font-weight:600}.sig-role{font-size:9pt;color:var(--muted)}
nav.toc h2{margin-top:0}nav.toc ol{list-style:none;padding:0}nav.toc li{display:flex;align-items:baseline;gap:6px;margin:5px 0}nav.toc li.lvl2{padding-left:16px;font-size:.95em;color:var(--muted)}
.toc-dots{flex:1;border-bottom:1px dotted var(--muted);transform:translateY(-3px)}.toc-page{min-width:16px;text-align:right}
figure.qr{display:inline-block;text-align:center}
`;

const IMG_CSS = (w, h) => `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#d9dde3;width:${w}px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:${w}px ${h}px;margin:0}
body{font-family:var(--font-body);color:var(--ink);text-rendering:geometricPrecision}
.canvas{width:${w}px;height:${h}px;position:relative;overflow:hidden;background:var(--bg);--u:${Math.min(w, h) / 100}px;--w:${w}px;--h:${h}px}
mark{background:none;color:var(--accent)}
`;

/** Full HTML for a paged document. flow = blocks HTML; head/foot = page template parts. */
export function documentHtml({ title, theme, page, flow, head = '', foot = '', extraCss = '', fontUrl }) {
  const [w, h] = pageSize(page);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title || 'Document'}</title>
<style>${fontFaceCss(fontUrl)}\n${themeVars(theme)}\n${DOC_CSS(w, h)}\n${extraCss}</style></head><body>
<template id="page-tpl"><section class="page"><header class="page-head">${head}</header><div class="page-body"></div><footer class="page-foot">${foot}<span class="pn"></span></footer></section></template>
<main id="pages"></main>
<div id="flow">${flow}</div>
<script>${RUNTIME}</script></body></html>`;
}

/** Full HTML for a fixed-size image canvas. */
export function imageHtml({ title, theme, size, canvas, extraCss = '', fontUrl, canvasClass = '' }) {
  const [w, h] = size;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title || 'Image'}</title>
<style>${fontFaceCss(fontUrl)}\n${themeVars(theme)}\n${IMG_CSS(w, h)}\n${extraCss}</style></head><body>
<div class="canvas ${canvasClass}">${canvas}</div>
<script>${RUNTIME}</script></body></html>`;
}
