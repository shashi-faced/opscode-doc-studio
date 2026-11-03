// Blocks → HTML. Class names tell the page runtime how a block may be split across
// pages: split-text (paragraph by words), split-items (lists), split-rows (tables),
// keep (never split), keep-next (stay with the following block), pagebreak.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatMoney, formatNumber, formatPercent } from '../../layout/locale.mjs';
import { renderChart } from './chart.mjs';
import { qrcode } from '../../../vendor/engine.mjs';

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Inline markup: *bold*, _italic_, `code`, [text](url). `mark` turns *x* into a highlight instead. */
export function inline(text, { mark = false } = {}) {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+|mailto:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, mark ? '$1<mark>$2</mark>' : '$1<strong>$2</strong>');
  s = s.replace(/(^|[^\w])_(?!\s)([^_]+?)_(?!\w)/g, '$1<em>$2</em>');
  return s;
}
/** Text or a list of paragraphs → <p> elements. */
export const paras = (text, cls = 'blk split-text') => (Array.isArray(text) ? text : [text]).filter(Boolean).map((p) => `<p class="${cls}">${inline(p)}</p>`).join('');

export function resolveSrc(src, baseDir) {
  if (!src) return '';
  if (/^(https?:|data:)/i.test(src)) return src;
  const p = src.replace(/^file:\/\//, '').replace(/^~(?=\/)/, process.env.HOME || '~');
  return pathToFileURL(path.resolve(baseDir || process.cwd(), p)).href;
}

export function qrSvg(text, { size = 120, color = '#0f172a', bg = '#ffffff' } = {}) {
  const q = qrcode(0, 'M');
  q.addData(String(text));
  q.make();
  const n = q.getModuleCount(), m = 2, cell = 1;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h${cell}v${cell}h-${cell}z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${bg}"/><path d="${d}" fill="${color}"/></svg>`;
}

// Simple stroke icons (24×24 grid), drawn for this project.
const ICONS = {
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z"/>',
  rocket: '<path d="M12 3c3.5 2 5 5.5 5 9.5l-2.5 3h-5L7 12.5C7 8.5 8.5 5 12 3z"/><circle cx="12" cy="10" r="1.8"/><path d="M9.5 15.5L7 20l3-1.5M14.5 15.5L17 20l-3-1.5"/>',
  users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="9.5" r="2.6"/><path d="M15.5 14.2c2.4-.2 4.4 1.3 5 4.8"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6"/>',
  rupee: '<path d="M7 5h10M7 9h10M7 5c5 0 7 1.6 7 4s-2 4-7 4l7 6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  shield: '<path d="M12 3.5l7 3v5.2c0 4.4-3 7.6-7 8.8-4-1.2-7-4.4-7-8.8V6.5z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>',
  layout: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.5h16M10 9.5V20"/>',
  pencil: '<path d="M15.5 4.5l4 4L9 19H5v-4z"/><path d="M13.5 6.5l4 4"/>',
  download: '<path d="M12 4v10.5M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.3a10 10 0 005.2 5.2l1.3-2 4 1.5v3a2 2 0 01-2 2C10.5 18.5 5.5 13.5 4.5 5.5a2 2 0 012-2z"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.6 3.5 5.4 3.5 8.5s-1.1 5.9-3.5 8.5c-2.4-2.6-3.5-5.4-3.5-8.5s1.1-5.9 3.5-8.5z"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0113 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  chart: '<path d="M4.5 19.5h15"/><rect x="6" y="11" width="3" height="6.5" rx="1"/><rect x="10.5" y="7" width="3" height="10.5" rx="1"/><rect x="15" y="4.5" width="3" height="13" rx="1"/>',
  zap: '<path d="M13 3L5.5 13.5H12L11 21l7.5-10.5H12z"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3.5 9h17M12 9v11M12 9c-1.5-3.5-5.5-4-5.5-1.5S10 9 12 9zm0 0c1.5-3.5 5.5-4 5.5-1.5S14 9 12 9z"/>',
  heart: '<path d="M12 19.5s-7.5-4.6-7.5-10A4.3 4.3 0 0112 7a4.3 4.3 0 017.5 2.5c0 5.4-7.5 10-7.5 10z"/>',
  truck: '<path d="M3.5 6.5h10v9h-10zM13.5 10h4l3 3v2.5h-7"/><circle cx="7" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/>',
  leaf: '<path d="M5 19c0-8 5-13.5 14-14-.5 9-6 14-14 14z"/><path d="M5 19l7-7"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  bulb: '<path d="M9 17.5h6M10 20.5h4M12 3.5a5.5 5.5 0 00-3.5 9.8c.7.6 1 1.4 1 2.2h5c0-.8.3-1.6 1-2.2A5.5 5.5 0 0012 3.5z"/>',
  award: '<circle cx="12" cy="9" r="5.5"/><path d="M9 13.8L7.5 21l4.5-2.5 4.5 2.5-1.5-7.2"/>',
  cart: '<path d="M3.5 4.5h2.5l2.2 10.5h9.3l2-7.5H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="16.5" cy="19" r="1.4"/>',
  book: '<path d="M5 4.5h6.5a2.5 2.5 0 012.5 2.5v13a2 2 0 00-2-2H5zM19 4.5h-5"/><path d="M19 4.5v13.5h-5"/>',
  home: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6.5 9.5V19.5h11V9.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V7.5a4 4 0 018 0v3"/>',
};
const ICON_ALIASES = { tick: 'check', done: 'check', money: 'rupee', inr: 'rupee', price: 'rupee', people: 'users', team: 'users', person: 'user', time: 'clock', fast: 'zap', speed: 'zap', secure: 'shield', security: 'shield', safe: 'shield', email: 'mail', web: 'globe', website: 'globe', location: 'pin', address: 'pin', map: 'pin', date: 'calendar', growth: 'chart', analytics: 'chart', idea: 'bulb', trophy: 'award', prize: 'award', delivery: 'truck', eco: 'leaf', goal: 'target', shop: 'cart', learn: 'book', education: 'book', edit: 'pencil', write: 'pencil', template: 'layout', love: 'heart', offer: 'gift', launch: 'rocket', privacy: 'lock' };

export function iconSvg(name, { size = 24, color = 'currentColor', stroke = 2 } = {}) {
  const k = String(name || '').toLowerCase().trim();
  const body = ICONS[k] || ICONS[ICON_ALIASES[k]] || ICONS.star;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** A table cell value formatted for display. */
export function cellText(v, kind, ctx) {
  if (v === null || v === undefined) return '';
  if (kind === 'money' && isNum(v)) return formatMoney(v, { currency: ctx.currency, locale: ctx.locale });
  if (kind === 'percent' && isNum(v)) return formatPercent(v > 1 ? v / 100 : v, { locale: ctx.locale });
  if (isNum(v)) return formatNumber(v, { locale: ctx.locale });
  if (typeof v === 'boolean') return v ? '✓' : '';
  return String(v);
}

export function renderTable(b, ctx, { cls = 'blk tbl split-rows' } = {}) {
  const cols = b.columns || [];
  const kinds = cols.map((c) => ((b.money || []).includes(c) ? 'money' : (b.percent || []).includes(c) ? 'percent' : null));
  const numericCol = cols.map((_, i) => b.rows.some((r) => isNum(r[i])) && b.rows.every((r) => r[i] === '' || r[i] == null || isNum(r[i])));
  const head = `<thead><tr>${cols.map((c, i) => `<th class="${numericCol[i] ? 'num' : ''}">${inline(c)}</th>`).join('')}</tr></thead>`;
  const body = `<tbody>${b.rows.map((r) => `<tr>${cols.map((_, i) => `<td class="${numericCol[i] ? 'num' : ''}">${inline(cellText(r[i], kinds[i], ctx))}</td>`).join('')}</tr>`).join('')}</tbody>`;
  let foot = '';
  if (Array.isArray(b.footer)) {
    foot = `<tfoot><tr>${cols.map((_, i) => `<td class="${numericCol[i] ? 'num' : ''}">${inline(cellText(b.footer[i], kinds[i], ctx))}</td>`).join('')}</tr></tfoot>`;
  } else if (b.total) {
    const totals = cols.map((_, i) => (numericCol[i] && kinds[i] !== 'percent' ? b.rows.reduce((a, r) => a + (isNum(r[i]) ? r[i] : 0), 0) : null));
    foot = `<tfoot><tr>${cols.map((_, i) => `<td class="${numericCol[i] ? 'num' : ''}">${i === 0 && totals[0] === null ? 'Total' : totals[i] === null ? '' : cellText(totals[i], kinds[i], ctx)}</td>`).join('')}</tr></tfoot>`;
  }
  const caption = b.caption ? `<caption>${inline(b.caption)}</caption>` : '';
  // Optional column widths: numbers are percentages, strings are CSS lengths ("14mm"), null = share the rest.
  const colgroup = Array.isArray(b.widths) ? `<colgroup>${cols.map((_, i) => { const w = b.widths[i]; return `<col${w == null ? '' : ` style="width:${typeof w === 'number' ? `${w}%` : esc(w)}"`}/>`; }).join('')}</colgroup>` : '';
  return `<table class="${cls}${b.striped === false ? '' : ' striped'}${b.compact ? ' compact' : ''}${colgroup ? ' fixed' : ''}">${caption}${colgroup}${head}${body}${foot}</table>`;
}

let headingSeq = 0;

export function renderBlock(b, ctx) {
  switch (b.type) {
    case 'heading': {
      const lvl = Math.min(4, (b.level || 2) + 1);
      return `<h${lvl} class="blk keep-next" id="h-${++headingSeq}" data-toc-level="${b.level || 2}">${inline(b.text)}</h${lvl}>`;
    }
    case 'paragraph': return `<p class="blk split-text">${inline(b.text)}</p>`;
    case 'bullets': case 'numbered': {
      const tag = b.type === 'bullets' ? 'ul' : 'ol';
      const li = (x) => (typeof x === 'string' ? `<li>${inline(x)}</li>` : `<li>${inline(x.text)}${Array.isArray(x.items) && x.items.length ? `<${tag}>${x.items.map((y) => `<li>${inline(typeof y === 'string' ? y : y.text)}</li>`).join('')}</${tag}>` : ''}</li>`);
      return `<${tag} class="blk split-items">${(b.items || []).map(li).join('')}</${tag}>`;
    }
    case 'table': return renderTable(b, ctx);
    case 'chart': return `<figure class="blk keep chart">${b.title ? `<figcaption>${inline(b.title)}</figcaption>` : ''}${renderChart(b, { width: 680, height: 320, theme: ctx.theme, currency: ctx.currency, locale: ctx.locale })}</figure>`;
    case 'image': {
      const w = b.width === 'small' ? '35%' : b.width === 'medium' ? '65%' : /^\d+%$/.test(b.width || '') ? b.width : '100%';
      return `<figure class="blk keep img"><img src="${esc(resolveSrc(b.src, ctx.baseDir))}" alt="${esc(b.alt || b.caption || '')}" style="max-width:${w}"/>${b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : ''}</figure>`;
    }
    case 'kv': return `<dl class="blk keep kv${(b.items || []).length > 4 ? ' two' : ''}">${(b.items || []).map((x) => `<div><dt>${inline(x.label)}</dt><dd>${inline(x.value)}</dd></div>`).join('')}</dl>`;
    case 'stats': return `<div class="blk keep stats n${Math.min(4, (b.items || []).length)}">${(b.items || []).map((x) => `<div class="stat"><div class="v">${inline(x.value)}</div><div class="l">${inline(x.label || '')}</div></div>`).join('')}</div>`;
    case 'quote': return `<blockquote class="blk keep"><p>${inline(b.text)}</p>${b.author ? `<cite>— ${inline(b.author)}</cite>` : ''}</blockquote>`;
    case 'callout': return `<div class="blk keep callout tone-${b.tone || 'info'}">${b.title ? `<strong>${inline(b.title)}</strong> ` : ''}${inline(b.text)}</div>`;
    case 'code': return `<pre class="blk keep code"><code>${esc(b.text)}</code></pre>`;
    case 'divider': return '<hr class="blk"/>';
    case 'pagebreak': return '<div class="blk pagebreak"></div>';
    case 'spacer': return `<div class="blk spacer" style="height:${b.size === 'large' ? 48 : b.size === 'small' ? 12 : 24}px"></div>`;
    case 'signature': return `<div class="blk keep signature">${b.image ? `<img src="${esc(resolveSrc(b.image, ctx.baseDir))}" alt=""/>` : '<div class="sig-space"></div>'}<div class="sig-line"></div><div class="sig-name">${inline(b.name)}</div>${b.role ? `<div class="sig-role">${inline(b.role)}</div>` : ''}${b.date ? `<div class="sig-role">${inline(b.date)}</div>` : ''}</div>`;
    case 'toc': return `<nav class="blk toc" data-toc><h2>${inline(b.title || 'Contents')}</h2><ol></ol></nav>`;
    case 'qr': return `<figure class="blk keep qr">${qrSvg(b.text, { size: b.size === 'large' ? 180 : 120, color: ctx.theme.ink === '#f1f5f9' ? '#0f172a' : ctx.theme.ink })}${b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : ''}</figure>`;
    default: return '';
  }
}

export const renderBlocks = (blocks, ctx) => (blocks || []).map((b) => renderBlock(b, ctx)).join('\n');
