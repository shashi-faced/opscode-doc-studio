// Image templates → canvas HTML. All sizes are in "u" (1% of the canvas's short side),
// so one layout works from a 1050×600 card to a 1080×1920 story.
import { esc, inline, resolveSrc, iconSvg, renderBlocks } from './blocks.mjs';
import { renderChart } from './chart.mjs';
import { formatMoney, formatDate } from '../../layout/locale.mjs';

const showDate = (v, ctx) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v, { locale: ctx.locale }) : v);

const U = (n) => `calc(var(--u) * ${n})`;
const COLOR_THEMES = new Set(['bold', 'modern', 'festive', 'dark']);

function shapeOf([w, h]) {
  const r = w / h;
  return r > 2.6 ? 'ultra' : r > 1.25 ? 'wide' : r < 0.7 ? 'tall' : r < 0.9 ? 'portrait' : 'square';
}

function brandRow(spec, ctx) {
  const b = spec.brand || {};
  if (!b.name && !b.logo) return '';
  return `<div class="brand">${b.logo ? `<img src="${esc(resolveSrc(b.logo, ctx.baseDir))}" alt=""/>` : `<span class="brand-dot"></span>`}<span>${esc(b.name || '')}</span></div>`;
}
const img = (src, ctx, cls = 'photo', path = 'image') => (src ? `<div class="${cls}" data-path="${path}"><img src="${esc(resolveSrc(src, ctx.baseDir))}" alt=""/></div>` : '');

const BASE_CSS = `
.canvas{font-size:${U(4)};color:var(--txt);background:var(--canvas-bg)}
.canvas.mode-color{--txt:var(--on-primary);--txt-soft:color-mix(in srgb,var(--on-primary) 78%,transparent);--canvas-bg:linear-gradient(140deg,var(--primary) 0%,color-mix(in srgb,var(--primary) 70%,var(--accent)) 100%);--card:color-mix(in srgb,var(--on-primary) 12%,transparent)}
.canvas.mode-light{--txt:var(--ink);--txt-soft:var(--muted);--canvas-bg:var(--bg);--card:var(--surface)}
.canvas.theme-dark{--canvas-bg:radial-gradient(circle at 80% 10%,color-mix(in srgb,var(--primary) 45%,transparent),transparent 55%),radial-gradient(circle at 10% 90%,color-mix(in srgb,var(--accent) 35%,transparent),transparent 50%),var(--bg);--txt:var(--ink);--txt-soft:var(--muted)}
.canvas.theme-festive.mode-color{--canvas-bg:radial-gradient(circle at 15% 15%,color-mix(in srgb,var(--accent) 55%,transparent) 0 9%,transparent 9.5%),radial-gradient(circle at 88% 82%,color-mix(in srgb,var(--accent) 40%,transparent) 0 14%,transparent 14.5%),repeating-radial-gradient(circle at 50% 50%,transparent 0 ${U(3)},color-mix(in srgb,var(--on-primary) 6%,transparent) ${U(3)} ${U(3.4)}),linear-gradient(150deg,var(--primary),color-mix(in srgb,var(--primary) 60%,#7f1d1d))}
.inner{position:absolute;inset:${U(7)};display:flex;flex-direction:column;gap:${U(2.4)};z-index:1}
.brand{display:flex;align-items:center;gap:${U(1.6)};font-weight:700;font-family:var(--font-heading);font-size:${U(3.4)};letter-spacing:.02em}
.brand img{height:${U(6)};max-width:${U(26)};object-fit:contain}.brand-dot{width:${U(2.6)};height:${U(2.6)};border-radius:50%;background:var(--accent);box-shadow:0 0 0 ${U(0.8)} color-mix(in srgb,var(--accent) 35%,transparent)}
.kicker{align-self:flex-start;font-weight:700;font-size:${U(3.2)};letter-spacing:.08em;text-transform:uppercase;padding:${U(0.9)} ${U(2.4)};border-radius:999px;background:var(--card);color:var(--txt)}
.mode-light .kicker{background:var(--primary-soft);color:var(--primary-text)}
.headline{font-family:var(--font-display);font-weight:800;line-height:1.08;letter-spacing:-.01em;overflow:hidden;padding-bottom:.14em;flex-shrink:0}
.headline mark{background:none;color:var(--accent);padding:0}
.mode-light .headline{color:var(--ink)}.mode-light .headline mark{color:var(--primary-text)}
.mode-color .headline mark{background:linear-gradient(transparent 14%,var(--accent) 14%,var(--accent) 94%,transparent 94%);color:var(--on-accent);padding:0 .12em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.indic .headline,.indic .sub,.indic .qtext{line-height:1.32}
.theme-dark .headline mark{background:none;color:var(--accent);padding:0}
.sub{font-size:${U(4.4)};color:var(--txt-soft);line-height:1.35;overflow:hidden}
.cta{display:flex;align-items:center;justify-content:center;gap:${U(1.2)};text-align:center;font-weight:700;font-size:${U(3.8)};padding:${U(2.2)} ${U(3)};border-radius:${U(2)};background:var(--accent);color:var(--on-accent)}
.mode-light .cta{background:var(--primary);color:var(--on-primary)}
.badge{position:absolute;right:${U(6)};top:${U(6)};width:${U(17)};height:${U(17)};border-radius:50%;display:flex;align-items:center;justify-content:center;text-align:center;font-family:var(--font-display);font-weight:800;font-size:${U(4.2)};line-height:1;background:var(--accent);color:var(--on-accent);transform:rotate(-12deg);box-shadow:0 ${U(1)} ${U(3)} rgba(0,0,0,.25);padding:${U(1.5)};z-index:3;overflow:hidden}
.photo{border-radius:${U(3)};overflow:hidden;background:var(--card);box-shadow:0 ${U(1.2)} ${U(4)} rgba(0,0,0,.22);min-height:0}
.photo img{width:100%;height:100%;object-fit:cover;display:block}
.spacer{flex:1;min-height:0}
.foot{display:flex;justify-content:space-between;align-items:center;gap:${U(2)};font-size:${U(3)};color:var(--txt-soft)}
`;

// ── Social post / story ─────────────────────────────────────────────────

function socialPost(spec, ctx, size) {
  const shape = shapeOf(size);
  const hasImg = Boolean(spec.image);
  const text = `${spec.kicker ? `<div class="kicker" data-path="kicker">${esc(spec.kicker)}</div>` : ''}
<div class="headline" data-fit data-path="headline">${inline(spec.headline, { mark: true })}</div>
${spec.subhead ? `<div class="sub" data-path="subhead">${inline(spec.subhead)}</div>` : ''}`;
  const body = hasImg && (shape === 'wide' || shape === 'square' || shape === 'ultra')
    ? `<div class="split"><div class="col text">${text}</div>${img(spec.image, ctx, 'photo split-photo')}</div>`
    : hasImg ? `${img(spec.image, ctx, 'photo top-photo')}<div class="col text">${text}</div>` : `<div class="col text solo">${text}</div>`;
  const canvas = `${spec.badge ? `<div class="badge" data-path="badge">${esc(spec.badge)}</div>` : ''}<div class="inner">${brandRow(spec, ctx)}${body}${spec.cta ? `<div class="cta" data-path="cta">${inline(spec.cta)}</div>` : ''}</div><div class="deco d1"></div><div class="deco d2"></div>`;
  const css = `
.split{flex:1;min-height:0;display:grid;grid-template-columns:1.15fr 1fr;gap:${U(4)};align-items:stretch}
.col.text{display:flex;flex-direction:column;gap:${U(2.4)};min-height:0;justify-content:center}.col.solo{flex:1}
.col.text .headline{font-size:${U(shape === 'tall' ? 11 : hasImg ? 8.6 : 11.5)};max-height:100%;flex:0 1 auto}
.solo .headline{font-size:${U(shape === 'ultra' ? 15 : 12.5)}}
.top-photo{flex:1 1 46%}.col.text:not(.solo){flex:0 1 auto}
.tall .col.text .headline{max-height:${U(60)}}
.deco{position:absolute;border-radius:50%;pointer-events:none;z-index:0}
.mode-color .d1{width:${U(60)};height:${U(60)};right:${U(-22)};bottom:${U(-24)};background:color-mix(in srgb,var(--on-primary) 7%,transparent)}
.mode-color .d2{width:${U(26)};height:${U(26)};left:${U(-9)};top:${U(30)};background:color-mix(in srgb,var(--accent) 22%,transparent)}
.mode-light .d1{width:${U(46)};height:${U(46)};right:${U(-16)};top:${U(-16)};background:var(--primary-soft)}`;
  return { canvas, css, cls: shape };
}

// ── Offer ───────────────────────────────────────────────────────────────

function offer(spec, ctx, size) {
  const shape = shapeOf(size);
  const row = shape === 'wide' || shape === 'ultra';
  const canvas = `<div class="inner">${brandRow(spec, ctx)}
<div class="offer-main">
  <div class="burst" data-path="discount"><div class="burst-in" data-fit>${esc(spec.discount)}</div></div>
  <div class="offer-text"><div class="headline" data-fit data-path="headline">${inline(spec.headline, { mark: true })}</div>${spec.subhead ? `<div class="sub" data-path="subhead">${inline(spec.subhead)}</div>` : ''}${spec.validity ? `<div class="kicker validity" data-path="validity">${iconSvg('clock', { size: 18 })} ${esc(spec.validity)}</div>` : ''}</div>
</div>
${img(spec.image, ctx, 'photo offer-photo')}
${spec.cta ? `<div class="cta" data-path="cta">${inline(spec.cta)}</div>` : spec.brand?.phone ? `<div class="cta">${iconSvg('phone', { size: 20 })} ${esc(spec.brand.phone)}</div>` : ''}
</div><div class="lights">${Array.from({ length: 9 }, (_, i) => `<span style="left:${6 + i * 11}%"></span>`).join('')}</div>`;
  const css = `
.offer-main{flex:1;min-height:0;display:flex;flex-direction:${row ? 'row' : 'column'};align-items:${row ? 'center' : 'flex-start'};gap:${U(4)};justify-content:center}
.burst{flex:none;width:${U(shape === 'tall' ? 46 : 36)};height:${U(shape === 'tall' ? 46 : 36)};border-radius:50%;background:radial-gradient(circle,var(--accent) 60%,color-mix(in srgb,var(--accent) 60%,#fff) 61% 64%,var(--accent) 65%);display:flex;align-items:center;justify-content:center;transform:rotate(-10deg);box-shadow:0 0 0 ${U(1.4)} color-mix(in srgb,var(--accent) 30%,transparent),0 ${U(1.5)} ${U(5)} rgba(0,0,0,.3)}
.burst-in{font-family:var(--font-display);font-weight:800;font-size:${U(11)};line-height:.95;text-align:center;color:var(--on-accent);width:78%;height:62%;display:flex;align-items:center;justify-content:center;overflow:hidden}
.offer-text{display:flex;flex-direction:column;gap:${U(2)};min-width:0;min-height:0;${row ? '' : 'flex:1 1 auto;'}}
.offer-text .headline{font-size:${U(8.4)};max-height:${U(44)};flex:0 1 auto;min-height:0}
.offer-text .sub,.offer-text .validity{flex:none}
.validity{display:inline-flex;align-items:center;gap:${U(1)}}.validity svg{width:${U(3.6)};height:${U(3.6)}}
.offer-photo{flex:0 1 ${U(34)}}
.lights{position:absolute;top:0;left:0;right:0;height:${U(5)}}.lights span{position:absolute;top:${U(1.5)};width:${U(2)};height:${U(2.8)};border-radius:50% 50% 45% 45%;background:var(--accent);box-shadow:0 0 ${U(2)} var(--accent)}
.lights span:nth-child(odd){top:${U(2.6)}}`;
  return { canvas, css, cls: shape };
}

// ── Poster / event / announcement / banner ───────────────────────────────

function poster(spec, ctx, size) {
  const shape = shapeOf(size);
  const rows = [['calendar', showDate(spec.date, ctx)], ['pin', spec.venue]].filter(([, v]) => v);
  const canvas = `<div class="inner">${brandRow(spec, ctx)}
${img(spec.image, ctx, 'photo poster-photo')}
<div class="headline" data-fit data-path="title">${inline(spec.title || spec.headline, { mark: true })}</div>
${rows.length ? `<div class="facts">${rows.map(([ic, v]) => `<div class="fact">${iconSvg(ic, { size: 30 })}<span>${esc(v)}</span></div>`).join('')}</div>` : ''}
${spec.details?.length ? `<ul class="details" data-path="details">${spec.details.map((d) => `<li>${iconSvg('check', { size: 24 })}<span>${inline(d)}</span></li>`).join('')}</ul>` : ''}
<div class="spacer"></div>${spec.cta ? `<div class="cta" data-path="cta">${inline(spec.cta)}</div>` : ''}</div>`;
  const css = `.poster-photo{flex:0 1 ${U(shape === 'tall' || shape === 'portrait' ? 60 : 40)}}
.inner .headline{font-size:${U(shape === 'square' ? 10 : 11.5)};max-height:${U(40)};flex:none}
.facts{display:flex;flex-wrap:wrap;gap:${U(1.5)} ${U(5)};font-size:${U(4.2)};font-weight:600}.fact{display:flex;align-items:center;gap:${U(1.4)}}.fact svg{color:var(--accent);width:${U(5)};height:${U(5)}}
.details{list-style:none;display:flex;flex-direction:column;gap:${U(1.2)};font-size:${U(3.8)}}.details li{display:flex;gap:${U(1.4)};align-items:flex-start}.details svg{flex:none;color:var(--accent);width:${U(4.4)};height:${U(4.4)};margin-top:${U(0.4)}}`;
  return { canvas, css, cls: shape };
}

function announcement(spec, ctx, size) {
  const canvas = `<div class="inner center">${brandRow(spec, ctx)}<div class="spacer"></div>
${spec.kicker ? `<div class="kicker" data-path="kicker">${esc(spec.kicker)}</div>` : ''}
<div class="headline" data-fit data-path="headline">${inline(spec.headline, { mark: true })}</div>
${spec.text ? `<div class="sub" data-path="text">${inline(spec.text)}</div>` : ''}${spec.date ? `<div class="date">${iconSvg('calendar', { size: 28 })} ${esc(showDate(spec.date, ctx))}</div>` : ''}<div class="spacer"></div></div>`;
  return { canvas, css: `.center{align-items:center;text-align:center}.center .kicker{align-self:center}.center .headline{font-size:${U(11)};max-height:${U(48)}}.date{display:flex;align-items:center;gap:${U(1.4)};font-weight:600;font-size:${U(4)}}.date svg{width:${U(5)};height:${U(5)};color:var(--accent)}`, cls: shapeOf(size) };
}

function banner(spec, ctx) {
  const canvas = `<div class="inner row"><div class="b-text">${brandRow(spec, ctx)}<div class="headline" data-fit data-path="headline">${inline(spec.headline, { mark: true })}</div>${spec.subhead ? `<div class="sub" data-path="subhead">${inline(spec.subhead)}</div>` : ''}</div>${spec.cta ? `<div class="cta" data-path="cta">${inline(spec.cta)}</div>` : ''}${img(spec.image, ctx, 'photo b-photo')}</div>`;
  return { canvas, css: `.inner.row{flex-direction:row;align-items:center;gap:${U(8)}}.b-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:${U(4)};height:100%;justify-content:center}.b-text .headline{font-size:${U(24)};max-height:${U(44)}}.b-text .sub{font-size:${U(10)};flex-shrink:0;white-space:nowrap;text-overflow:ellipsis}.b-text .brand{font-size:${U(10)}}.row .cta{flex:none;font-size:${U(11)};padding:${U(5)} ${U(9)};border-radius:${U(5)}}.b-photo{height:100%;aspect-ratio:1/1;flex:none}`, cls: 'ultra' };
}

// ── YouTube thumbnail ───────────────────────────────────────────────────

function thumbnail(spec, ctx) {
  const brand = brandRow(spec, ctx);
  const canvas = `<div class="yt-bg"></div>${spec.image ? img(spec.image, ctx, 'yt-photo') : `<div class="yt-glyph">${iconSvg('zap', { size: 300, stroke: 1.4 })}</div>`}
<div class="yt-text"><div class="headline" data-fit data-fit-min="0.45" data-path="headline">${inline(String(spec.headline).toUpperCase(), { mark: true })}</div></div>
${spec.badge ? `<div class="yt-badge" data-path="badge">${esc(spec.badge)}</div>` : ''}${brand ? `<div class="yt-brand">${brand}</div>` : ''}`;
  const css = `.yt-bg{position:absolute;inset:0;background:radial-gradient(circle at 75% 45%,color-mix(in srgb,var(--accent) 45%,transparent),transparent 55%),linear-gradient(120deg,#0b0b12 0%,color-mix(in srgb,var(--primary) 55%,#0b0b12) 100%)}
.yt-photo{position:absolute;right:0;top:0;bottom:0;width:46%;-webkit-mask-image:linear-gradient(90deg,transparent,#000 22%);mask-image:linear-gradient(90deg,transparent,#000 22%)}.yt-photo img{width:100%;height:100%;object-fit:cover}
.yt-glyph{position:absolute;right:4%;top:50%;transform:translateY(-50%) rotate(8deg);color:var(--accent);opacity:.9;filter:drop-shadow(0 0 ${U(4)} var(--accent))}.yt-glyph svg{width:${U(70)};height:${U(70)}}
.yt-text{position:absolute;left:${U(6)};top:${U(8)};bottom:${U(8)};width:62%;display:flex;align-items:center}
.yt-text .headline{font-size:${U(19)};line-height:.98;color:#fff;max-height:100%;width:100%;text-shadow:0 ${U(0.8)} 0 #000,0 0 ${U(3)} rgba(0,0,0,.6);-webkit-text-stroke:${U(0.35)} #000;paint-order:stroke fill}
.yt-text .headline mark{background:linear-gradient(transparent 10%,var(--accent) 10%,var(--accent) 96%,transparent 96%);color:var(--on-accent);-webkit-text-stroke:0;text-shadow:none;padding:0 .1em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.yt-text .headline{line-height:1.04}
.yt-badge{position:absolute;right:${U(5)};top:${U(5)};background:var(--primary);color:var(--on-primary);font-family:var(--font-display);font-weight:800;font-size:${U(7)};padding:${U(1)} ${U(3.5)};border-radius:${U(2)};transform:rotate(4deg);box-shadow:0 ${U(1)} ${U(3)} rgba(0,0,0,.4)}
.yt-brand{position:absolute;left:${U(6)};bottom:${U(4)};color:#fff}`;
  return { canvas, css, cls: 'wide yt' };
}

// ── Quote card ──────────────────────────────────────────────────────────

function quoteCard(spec, ctx, size) {
  const brand = brandRow(spec, ctx);
  const canvas = `<div class="inner qc"><div class="qmark">“</div><div class="qtext" data-fit data-path="quote">${inline(spec.quote)}</div><div class="qby">${spec.author ? `<span class="qline"></span><span><strong>${esc(spec.author)}</strong>${spec.role ? `<br><span class="qrole">${esc(spec.role)}</span>` : ''}</span>` : ''}</div>${brand ? `<div class="qbrand">${brand}</div>` : ''}</div>`;
  const css = `.qc{justify-content:center}.qmark{font-family:var(--font-serif);font-size:${U(36)};line-height:.6;color:var(--accent);height:${U(14)}}
.qtext{font-family:var(--font-serif);font-size:${U(8.4)};line-height:1.3;max-height:${U(56)};overflow:hidden}
.mode-light .qtext{color:var(--ink)}.qby{display:flex;align-items:center;gap:${U(2.4)};font-size:${U(4.2)}}.qline{width:${U(8)};height:${U(0.6)};background:var(--accent)}.qrole{color:var(--txt-soft);font-size:${U(3.4)}}.qbrand{position:absolute;bottom:0;right:0}`;
  return { canvas, css, cls: shapeOf(size) };
}

// ── Infographic ─────────────────────────────────────────────────────────

function infographic(spec, ctx, size) {
  const items = spec.items || [];
  const cols = shapeOf(size) === 'wide' ? Math.min(4, items.length) : items.length <= 4 ? 1 : 2;
  const canvas = `<div class="inner">${brandRow(spec, ctx)}<div class="ig-head"><div class="headline" data-fit data-path="title">${inline(spec.title, { mark: true })}</div>${spec.subtitle ? `<div class="sub">${inline(spec.subtitle)}</div>` : ''}</div>
<div class="ig-grid" style="grid-template-columns:repeat(${cols},1fr)">${items.map((it, i) => `<div class="ig-item" data-path="items[${i}]"><div class="ig-icon">${iconSvg(it.icon || ['star', 'zap', 'users', 'shield', 'chart', 'heart'][i % 6], { size: 40 })}</div><div class="ig-body">${it.value ? `<div class="ig-value">${esc(it.value)}</div>` : ''}<div class="ig-label">${esc(it.label)}</div>${it.text ? `<div class="ig-text">${inline(it.text)}</div>` : ''}</div></div>`).join('')}</div>
${spec.source ? `<div class="foot"><span>${esc(spec.source)}</span></div>` : ''}</div>`;
  const css = `.ig-head .headline{font-size:${U(8.4)};max-height:${U(24)}}.ig-head{display:flex;flex-direction:column;gap:${U(1.2)}}
.ig-grid{flex:1;min-height:0;display:grid;gap:${U(2.4)};align-content:center}
.ig-item{display:flex;gap:${U(2.6)};align-items:center;background:var(--card);border-radius:${U(2.6)};padding:${U(2.6)} ${U(3)};min-height:0}
.mode-light .ig-item{background:var(--surface);border:1px solid var(--border)}
.ig-icon{flex:none;width:${U(11)};height:${U(11)};border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--accent);color:var(--on-accent)}.ig-icon svg{width:${U(6)};height:${U(6)}}
.ig-value{font-family:var(--font-display);font-weight:800;font-size:${U(6)};line-height:1}.mode-light .ig-value{color:var(--primary-text)}
.ig-body{line-height:1.25;min-width:0}.ig-label{font-weight:700;font-size:${U(4.2)}}.ig-text{font-size:${U(3.4)};color:var(--txt-soft);line-height:1.3}
.ig-value{margin-bottom:${U(0.4)}}`;
  return { canvas, css, cls: shapeOf(size) };
}

// ── Chart image ─────────────────────────────────────────────────────────

function chartImage(spec, ctx, size) {
  const [w, h] = size;
  const light = { ...ctx.theme, ink: '#0f172a', muted: '#64748b', border: '#e2e8f0', bg: '#ffffff' };
  // viewBox in CSS px of the card, so chart text is a real, readable size.
  const chart = renderChart(spec, { width: Math.round(w * 0.82), height: Math.round(h * 0.6), theme: light, currency: ctx.currency, locale: ctx.locale, fontSize: Math.round(Math.min(w, h) / 26) });
  const canvas = `<div class="inner">${brandRow(spec, ctx)}<div class="headline" data-fit data-path="title">${inline(spec.title, { mark: true })}</div><div class="chart-card">${chart}</div>${spec.source ? `<div class="foot"><span>${esc(spec.source)}</span></div>` : ''}</div>`;
  return { canvas, css: `.inner .headline{font-size:${U(7)};max-height:${U(20)};flex:none}.chart-card{flex:1;min-height:0;background:#fff;border-radius:${U(2.4)};padding:${U(1.5)};display:flex;align-items:center;justify-content:center}.chart-card svg{width:100%;height:100%}`, cls: shapeOf(size) };
}

// ── Business card ───────────────────────────────────────────────────────

function businessCard(spec, ctx) {
  const b = spec.brand || {};
  const logoSrc = spec.logo || b.logo;
  const rows = [['phone', spec.phone], ['mail', spec.email], ['globe', spec.website], ['pin', spec.address]].filter(([, v]) => v);
  const mark = String(spec.company || b.name || spec.name).split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  const canvas = `<div class="bc-stripe"></div><div class="inner bc">
<div class="bc-left">${logoSrc ? `<img class="bc-logo" src="${esc(resolveSrc(logoSrc, ctx.baseDir))}" alt=""/>` : `<div class="bc-mark">${esc(mark)}</div>`}<div class="bc-company">${esc(spec.company || b.name || '')}</div></div>
<div class="bc-right"><div class="bc-name" data-fit data-path="name">${esc(spec.name)}</div>${spec.role ? `<div class="bc-role">${esc(spec.role)}</div>` : ''}<div class="bc-rows">${rows.map(([ic, v]) => `<div class="bc-row">${iconSvg(ic, { size: 22 })}<span>${esc(v)}</span></div>`).join('')}</div></div></div>`;
  const css = `.canvas{background:var(--bg);color:var(--ink)}.bc-stripe{position:absolute;left:0;top:0;bottom:0;width:36%;background:linear-gradient(160deg,var(--primary),color-mix(in srgb,var(--primary) 70%,var(--accent)))}
.inner.bc{flex-direction:row;gap:${U(10)};align-items:center;inset:${U(8)} ${U(8)} ${U(8)} ${U(6)}}
.bc-left{width:calc(36% - ${U(10)});display:flex;flex-direction:column;align-items:center;gap:${U(3)};color:var(--on-primary);text-align:center}
.bc-logo{max-width:80%;max-height:${U(26)};object-fit:contain}.bc-mark{width:${U(24)};height:${U(24)};border-radius:${U(4)};border:${U(0.8)} solid var(--on-primary);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-weight:800;font-size:${U(10)}}
.bc-company{font-family:var(--font-heading);font-weight:700;font-size:${U(5)};line-height:1.15}
.bc-right{flex:1;min-width:0;display:flex;flex-direction:column;gap:${U(1.4)}}
.bc-name{font-family:var(--font-heading);font-weight:700;font-size:${U(9)};color:var(--primary-text);white-space:nowrap;overflow:hidden;line-height:1.2}
.bc-role{font-size:${U(4.6)};color:var(--muted);margin-bottom:${U(3)}}
.bc-rows{display:flex;flex-direction:column;gap:${U(1.8)};font-size:${U(4.2)}}.bc-row{display:flex;align-items:center;gap:${U(2)}}.bc-row svg{flex:none;width:${U(5)};height:${U(5)};color:var(--primary-text)}`;
  return { canvas, css, cls: 'card' };
}

// ── Menu ────────────────────────────────────────────────────────────────

function menu(spec, ctx, size) {
  const m = (n) => (typeof n === 'number' ? formatMoney(n, { currency: ctx.currency, locale: ctx.locale, decimals: Number.isInteger(n) ? 0 : 2 }) : esc(n || ''));
  const canvas = `<div class="inner">${brandRow(spec, ctx)}<div class="headline" data-fit data-path="title">${inline(spec.title, { mark: true })}</div>
<div class="menu-cols">${(spec.sections || []).map((s, si) => `<section class="menu-sec" data-path="sections[${si}]"><h3>${esc(s.name)}</h3>${(s.items || []).map((it) => `<div class="mi"><div class="mi-top">${it.veg === true ? '<span class="veg v"></span>' : it.veg === false ? '<span class="veg nv"></span>' : ''}<span class="mi-name">${esc(it.name)}</span><span class="mi-dots"></span><span class="mi-price">${m(it.price)}</span></div>${it.desc ? `<div class="mi-desc">${esc(it.desc)}</div>` : ''}</div>`).join('')}</section>`).join('')}</div>
${spec.note ? `<div class="foot"><span>${esc(spec.note)}</span></div>` : ''}</div>`;
  const css = `.inner .headline{font-size:${U(9)};text-align:center;flex:none;font-family:var(--font-serif);font-weight:400}.inner>.brand{justify-content:center}
.menu-cols{flex:1;min-height:0;column-count:${shapeOf(size) === 'wide' ? 3 : 2};column-gap:${U(5)};font-size:${U(3.3)}}
.menu-sec{break-inside:avoid;margin-bottom:${U(3)}}.menu-sec h3{font-family:var(--font-heading);font-size:${U(4.6)};color:var(--accent);border-bottom:${U(0.3)} solid var(--accent);margin-bottom:${U(1.4)};padding-bottom:${U(0.4)}}
.mode-light .menu-sec h3{color:var(--primary-text);border-color:var(--primary)}
.mi{margin-bottom:${U(1.2)}}.mi-top{display:flex;align-items:baseline;gap:${U(1)}}.mi-name{font-weight:600}.mi-dots{flex:1;border-bottom:${U(0.25)} dotted currentColor;opacity:.4;transform:translateY(-${U(0.6)})}.mi-price{font-weight:700}
.mi-desc{font-size:${U(2.8)};color:var(--txt-soft)}.veg{display:inline-block;width:${U(2.2)};height:${U(2.2)};border:${U(0.3)} solid;position:relative;flex:none;top:${U(0.2)}}.veg::after{content:'';position:absolute;inset:22%;border-radius:50%;background:currentColor}.veg.v{color:#16a34a}.veg.nv{color:#b91c1c}`;
  return { canvas, css, cls: shapeOf(size) };
}

// ── Custom image (blocks) ───────────────────────────────────────────────

function customImage(spec, ctx, size) {
  const canvas = `<div class="inner ci">${brandRow(spec, ctx)}<div class="ci-body" data-path="blocks">${renderBlocks(spec.blocks, ctx)}</div></div>`;
  const css = `.ci-body{flex:1;min-height:0;overflow:hidden;font-size:${U(3.6)}}.ci-body h2,.ci-body h3,.ci-body h4{font-family:var(--font-display);line-height:1.15;margin:${U(1.5)} 0}.ci-body h2{font-size:${U(8)}}.ci-body h3{font-size:${U(6)}}.ci-body p,.ci-body ul{margin:0 0 ${U(1.5)}}.ci-body ul{padding-left:${U(4)}}.ci-body .stats{display:grid;grid-template-columns:repeat(3,1fr);gap:${U(2)}}.ci-body .stat{background:var(--card);border-radius:${U(2)};padding:${U(2)}}.ci-body .stat .v{font-family:var(--font-display);font-weight:800;font-size:${U(6)}}.ci-body img{max-width:100%;border-radius:${U(2)}}.ci-body table{width:100%;border-collapse:collapse}.ci-body td,.ci-body th{padding:${U(0.8)};border-bottom:1px solid var(--card);text-align:left}`;
  return { canvas, css, cls: shapeOf(size) };
}

const IMAGES = { 'social-post': socialPost, story: socialPost, offer, poster, event: poster, announcement, banner, 'youtube-thumbnail': thumbnail, 'quote-card': quoteCard, infographic, 'chart-image': chartImage, 'business-card': businessCard, menu, 'custom-image': customImage };

/** Render an image spec → { canvas, css, cls }. */
export function renderImage(spec, ctx, size) {
  const fn = IMAGES[spec.template] || socialPost;
  const r = fn(spec, ctx, size);
  const mode = spec.template === 'business-card' ? 'mode-light' : COLOR_THEMES.has(ctx.theme.name) ? 'mode-color' : 'mode-light';
  const indic = /[ऀ-ॿ]/.test(JSON.stringify(spec)) ? ' indic' : '';
  return { canvas: r.canvas, css: BASE_CSS + r.css, cls: `${r.cls || ''} ${mode} theme-${ctx.theme.name}${indic}` };
}
