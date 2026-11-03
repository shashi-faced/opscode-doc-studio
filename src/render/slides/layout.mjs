// Slide layout model: every slide becomes a list of positioned elements on a 16:9 grid
// (inches, 13.333 × 7.5). The same model is drawn as HTML (PDF/PNG + text measurement)
// and as native PowerPoint shapes, so both always match.
import { LIMITS } from '../../schema/spec.mjs';

export const W = 13.333, H = 7.5;
const M = 0.6;                       // side margin
const TITLE = { x: M, y: 0.45, w: W - 2 * M, h: 0.85 };
const BODY = { x: M, y: 1.65, w: W - 2 * M, h: 5.05 };
const strip = (h) => String(h || '').replace(/^#/, '');

/** "*bold*" → runs. In titles the starred part is drawn in the accent colour. */
export function runs(text) {
  const out = [];
  const re = /\*(?!\s)([^*]+?)\*/g;
  let last = 0, m;
  const s = String(text ?? '');
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ text: m[1], strong: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out.length ? out : [{ text: '' }];
}
const plain = (t) => String(t ?? '').replace(/\*(\S[^*]*?)\*/g, '$1');

/**
 * Split a list into chunks by a weight budget (long items count more), then even the
 * chunks out: 10 bullets become 5 + 5, not 7 + 3.
 */
function chunk(items, budget, weight = (x) => Math.max(1, Math.ceil(plain(typeof x === 'string' ? x : x?.text || '').length / 95))) {
  const greedy = [[]];
  let used = 0;
  for (const it of items) {
    const w = weight(it);
    if (greedy[greedy.length - 1].length && used + w > budget) { greedy.push([]); used = 0; }
    greedy[greedy.length - 1].push(it);
    used += w;
  }
  const parts = greedy.length;
  if (parts < 2) return greedy;
  const total = items.reduce((a, it) => a + weight(it), 0);
  const target = total / parts;
  const out = [[]];
  let acc = 0;
  items.forEach((it, i) => {
    const w = weight(it);
    const left = items.length - i;
    if (out[out.length - 1].length && acc + w > target + 0.01 && out.length < parts && left >= parts - out.length) { out.push([]); acc = 0; }
    out[out.length - 1].push(it);
    acc += w;
  });
  return out.every((p) => p.reduce((a, it) => a + weight(it), 0) <= budget) ? out : greedy;
}

export function buildDeck(spec, theme) {
  const dark = theme.name === 'dark';
  const C = {
    primary: strip(theme.primary), accent: strip(theme.accent), ink: strip(theme.ink), muted: strip(theme.muted), bg: strip(theme.bg),
    surface: strip(theme.surface), border: strip(theme.border), onPrimary: strip(theme.onPrimary), onAccent: strip(theme.onAccent),
    soft: strip(dark ? theme.surface : theme.primarySoft), title: strip(theme.primaryText),
  };
  const fonts = { heading: theme.heading === 'serif' ? 'Rozha One' : 'Poppins', body: 'Hind' };
  const brand = spec.brand?.name || '';
  const slides = [];
  const notes = [];
  let n = 0;
  const id = () => `e${slides.length}-${n++}`;

  const text = (s, box, o = {}) => ({ t: 'text', id: id(), ...box, runs: runs(s), size: o.size || 18, bold: !!o.bold, color: o.color || C.ink, accent: o.accent || C.accent, font: o.font || 'body', align: o.align || 'left', valign: o.valign || 'top', fit: o.fit !== false, lineSpacing: o.lineSpacing || 1.12 });
  const bullets = (items, box, o = {}) => ({ t: 'bullets', id: id(), ...box, items: items.map((x) => runs(typeof x === 'string' ? x : x?.text || '')), size: o.size || 22, color: o.color || C.ink, dot: o.dot || C.accent, font: 'body', numbered: !!o.numbered });
  const rect = (box, fill, o = {}) => ({ t: o.ellipse ? 'ellipse' : 'rect', ...box, fill, radius: o.radius || 0, transparency: o.transparency || 0, line: o.line });

  function newSlide(kind, s, bg = C.bg) {
    n = 0;
    const slide = { kind, bg, els: [], notes: s?.notes || '', src: Array.isArray(spec.slides) ? spec.slides.indexOf(s) : -1 };
    slides.push(slide);
    return slide;
  }
  function chrome(slide, title, { cont = false } = {}) {
    if (title !== undefined && title !== null && title !== '') {
      slide.els.push(text(cont ? `${plain(title)} (cont.)` : title, TITLE, { size: 32, bold: true, color: C.title, font: 'heading', valign: 'bottom' }));
      slide.els.push(rect({ x: M, y: 1.38, w: 0.9, h: 0.07 }, C.accent));
    }
    slide.footer = true;
  }
  function coverDeco(slide) {
    slide.els.push(rect({ x: 8.9, y: -1.8, w: 6.4, h: 6.4 }, C.onPrimary, { ellipse: true, transparency: 90 }));
    slide.els.push(rect({ x: 10.6, y: 4.6, w: 3.6, h: 3.6 }, C.accent, { ellipse: true, transparency: 55 }));
  }

  const layouts = {
    title(s) {
      const sl = newSlide('title', s, C.primary);
      coverDeco(sl);
      if (brand) sl.els.push(text(brand, { x: M + 0.2, y: 0.55, w: 6, h: 0.5 }, { size: 16, bold: true, color: C.onPrimary, font: 'heading' }));
      const w = s.image ? 6.6 : 10.2;
      sl.els.push(text(s.title, { x: M + 0.2, y: 2.0, w, h: 2.0 }, { size: 46, bold: true, color: C.onPrimary, font: 'heading', valign: 'bottom', accent: C.accent }));
      if (s.subtitle) sl.els.push(text(s.subtitle, { x: M + 0.2, y: 4.15, w, h: 1.0 }, { size: 22, color: C.onPrimary }));
      if (s.date) sl.els.push(text(s.date, { x: M + 0.2, y: 5.3, w, h: 0.5 }, { size: 15, color: C.onPrimary }));
      if (s.image) sl.els.push({ t: 'image', src: s.image, x: 7.9, y: 1.3, w: 4.8, h: 4.9, sizing: 'cover', radius: 0.25 });
    },
    section(s) {
      const sl = newSlide('section', s, C.soft);
      sl.els.push(rect({ x: 0, y: 0, w: 0.28, h: H }, C.primary));
      sl.els.push(text(s.title, { x: 1.2, y: 2.4, w: 10.5, h: 1.6 }, { size: 42, bold: true, color: C.title, font: 'heading', valign: 'bottom' }));
      if (s.subtitle) sl.els.push(text(s.subtitle, { x: 1.2, y: 4.15, w: 10.5, h: 1.0 }, { size: 22, color: C.muted }));
      sl.footer = true;
    },
    bullets(s) {
      const parts = chunk(s.bullets || [], 7);
      parts.forEach((items, i) => {
        const sl = newSlide('bullets', s);
        chrome(sl, s.title, { cont: i > 0 });
        const withImg = s.image && i === 0;
        // Fewer bullets → larger text (fitting only ever shrinks).
        const size = items.length <= 3 ? 30 : items.length <= 5 ? 27 : 24;
        sl.els.push(bullets(items, withImg ? { ...BODY, w: 6.9 } : BODY, { size }));
        if (withImg) sl.els.push({ t: 'image', src: s.image, x: 7.95, y: BODY.y, w: 4.78, h: BODY.h, sizing: 'cover', radius: 0.18 });
      });
    },
    'two-column'(s) {
      const sl = newSlide('two-column', s);
      chrome(sl, s.title);
      const colW = (BODY.w - 0.4) / 2;
      [s.left, s.right].forEach((side, i) => {
        const x = BODY.x + i * (colW + 0.4);
        sl.els.push(rect({ x, y: BODY.y, w: colW, h: BODY.h }, C.surface, { radius: 0.15 }));
        let y = BODY.y + 0.3;
        if (side?.heading) { sl.els.push(text(side.heading, { x: x + 0.35, y, w: colW - 0.7, h: 0.7 }, { size: 22, bold: true, color: C.title, font: 'heading' })); y += 0.85; }
        const box = { x: x + 0.35, y, w: colW - 0.7, h: BODY.y + BODY.h - y - 0.25 };
        if (side?.bullets?.length) sl.els.push(bullets(side.bullets, box, { size: 20 }));
        else if (side?.text) sl.els.push(text(side.text, box, { size: 20 }));
      });
    },
    image(s) {
      const sl = newSlide('image', s);
      if (s.title) chrome(sl, s.title); else sl.footer = true;
      const top = s.title ? BODY.y : 0.5, bottom = s.caption ? 6.25 : 6.7;
      sl.els.push({ t: 'image', src: s.image, x: M, y: top, w: W - 2 * M, h: bottom - top, sizing: 'contain', radius: 0.12 });
      if (s.caption) sl.els.push(text(s.caption, { x: M, y: 6.3, w: W - 2 * M, h: 0.45 }, { size: 15, color: C.muted, align: 'center' }));
    },
    'image-left'(s) {
      const sl = newSlide('image-left', s);
      chrome(sl, s.title);
      sl.els.push({ t: 'image', src: s.image, x: M, y: BODY.y, w: 5.9, h: BODY.h, sizing: 'cover', radius: 0.18 });
      const box = { x: 6.9, y: BODY.y, w: W - M - 6.9, h: BODY.h };
      if (s.bullets?.length) sl.els.push(bullets(s.bullets.slice(0, LIMITS.slideBullets), box, { size: 22 }));
      else if (s.text) sl.els.push(text(s.text, box, { size: 22, valign: 'middle' }));
    },
    chart(s) {
      const sl = newSlide('chart', s);
      chrome(sl, s.title);
      const h = s.caption ? BODY.h - 0.55 : BODY.h;
      sl.els.push({ t: 'chart', x: M, y: BODY.y, w: BODY.w, h, chart: { chart: s.chart, labels: s.labels, series: s.series, money: s.money, percent: s.percent, title: s.title } });
      if (s.caption) sl.els.push(text(s.caption, { x: M, y: BODY.y + h + 0.1, w: BODY.w, h: 0.45 }, { size: 15, color: C.muted, align: 'center' }));
    },
    table(s) {
      const parts = (s.rows || []).length ? chunk(s.rows, 9, () => 1) : [[]];
      parts.forEach((rows, i) => {
        const sl = newSlide('table', s);
        chrome(sl, s.title, { cont: i > 0 });
        // Short tables get larger text; fitting shrinks it if a cell is long.
        const size = rows.length <= 4 ? 21 : rows.length <= 7 ? 18 : 16;
        sl.els.push({ t: 'table', id: id(), x: M, y: BODY.y, w: BODY.w, h: BODY.h - (s.caption ? 0.5 : 0), columns: s.columns, rows, money: s.money || [], size });
        if (s.caption) sl.els.push(text(s.caption, { x: M, y: 6.3, w: BODY.w, h: 0.45 }, { size: 15, color: C.muted }));
      });
    },
    stats(s) {
      const sl = newSlide('stats', s);
      chrome(sl, s.title);
      const items = (s.stats || []).slice(0, 4);
      const gap = 0.35, cw = (BODY.w - gap * (items.length - 1)) / Math.max(1, items.length), ch = 2.9, y = BODY.y + 0.55;
      items.forEach((st, i) => {
        const x = BODY.x + i * (cw + gap);
        sl.els.push(rect({ x, y, w: cw, h: ch }, C.soft, { radius: 0.18 }));
        sl.els.push(rect({ x, y, w: cw, h: 0.1 }, C.accent));
        sl.els.push(text(st.value, { x: x + 0.3, y: y + 0.45, w: cw - 0.6, h: 1.3 }, { size: 54, bold: true, color: C.title, font: 'heading', valign: 'middle' }));
        sl.els.push(text(st.label || '', { x: x + 0.3, y: y + 1.8, w: cw - 0.6, h: 0.85 }, { size: 19, color: C.muted }));
      });
      if (s.caption) sl.els.push(text(s.caption, { x: M, y: y + ch + 0.4, w: BODY.w, h: 0.8 }, { size: 18, color: C.ink, align: 'center' }));
    },
    quote(s) {
      const sl = newSlide('quote', s, C.soft);
      sl.els.push(text('“', { x: 1.0, y: 0.7, w: 1.6, h: 1.6 }, { size: 120, color: C.accent, font: 'heading', fit: false }));
      const w = s.image ? 7.9 : 10.6;
      sl.els.push(text(s.quote, { x: 1.4, y: 2.0, w, h: 3.2 }, { size: 32, color: C.ink, font: theme.heading === 'serif' ? 'heading' : 'body', valign: 'middle', lineSpacing: 1.2 }));
      if (s.author) sl.els.push(text(`— *${plain(s.author)}*${s.role ? `, ${plain(s.role)}` : ''}`, { x: 1.4, y: 5.4, w, h: 0.6 }, { size: 19, color: C.muted }));
      if (s.image) sl.els.push({ t: 'image', src: s.image, x: 9.9, y: 2.2, w: 2.6, h: 2.6, sizing: 'cover', circle: true });
      sl.footer = true;
    },
    timeline(s) {
      chunk(s.steps || [], 6, () => 1).forEach((steps, ci) => {
        const sl = newSlide('timeline', s);
        chrome(sl, s.title, { cont: ci > 0 });
        const lineY = 3.75, step = BODY.w / steps.length;
        sl.els.push(rect({ x: BODY.x, y: lineY - 0.03, w: BODY.w, h: 0.06 }, C.border));
        steps.forEach((st, i) => {
          const cx = BODY.x + step * (i + 0.5);
          sl.els.push(rect({ x: cx - 0.22, y: lineY - 0.22, w: 0.44, h: 0.44 }, i % 2 ? C.accent : C.primary, { ellipse: true }));
          sl.els.push(text(st.label, { x: cx - step / 2 + 0.1, y: 2.4, w: step - 0.2, h: 1.0 }, { size: 22, bold: true, color: C.title, font: 'heading', align: 'center', valign: 'bottom' }));
          sl.els.push(text(st.text, { x: cx - step / 2 + 0.1, y: 4.25, w: step - 0.2, h: 2.2 }, { size: 17, color: C.ink, align: 'center' }));
        });
      });
    },
    team(s) {
      chunk(s.people || [], 8, () => 1).forEach((people, ci) => {
        const sl = newSlide('team', s);
        chrome(sl, s.title, { cont: ci > 0 });
        const perRow = Math.min(4, people.length), rowsN = Math.ceil(people.length / perRow);
        const cw = BODY.w / perRow, ch = BODY.h / rowsN;
        people.forEach((p, i) => {
          const r = Math.floor(i / perRow), c = i % perRow;
          const inRow = Math.min(perRow, people.length - r * perRow);
          const cx = BODY.x + (BODY.w - cw * inRow) / 2 + cw * c + cw / 2, top = BODY.y + ch * r + 0.15; // last row centred
          const d = Math.min(1.9, ch - 1.4);
          if (p.image) sl.els.push({ t: 'image', src: p.image, x: cx - d / 2, y: top, w: d, h: d, sizing: 'cover', circle: true });
          else {
            sl.els.push(rect({ x: cx - d / 2, y: top, w: d, h: d }, C.soft, { ellipse: true }));
            sl.els.push(text(String(p.name || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase(), { x: cx - d / 2, y: top, w: d, h: d }, { size: 34, bold: true, color: C.title, font: 'heading', align: 'center', valign: 'middle', fit: false }));
          }
          sl.els.push(text(p.name, { x: cx - cw / 2 + 0.1, y: top + d + 0.12, w: cw - 0.2, h: 0.55 }, { size: 20, bold: true, color: C.ink, font: 'heading', align: 'center' }));
          if (p.role) sl.els.push(text(p.role, { x: cx - cw / 2 + 0.1, y: top + d + 0.62, w: cw - 0.2, h: 0.5 }, { size: 15, color: C.muted, align: 'center' }));
        });
      });
    },
    comparison(s) {
      const sl = newSlide('comparison', s);
      chrome(sl, s.title);
      const opts = (s.options || []).slice(0, 4);
      const gap = 0.35, cw = (BODY.w - gap * (opts.length - 1)) / Math.max(1, opts.length);
      opts.forEach((o, i) => {
        const x = BODY.x + i * (cw + gap), hi = !!o.highlight;
        sl.els.push(rect({ x, y: BODY.y, w: cw, h: BODY.h }, hi ? C.primary : C.surface, { radius: 0.18, line: hi ? undefined : C.border }));
        sl.els.push(text(o.name, { x: x + 0.3, y: BODY.y + 0.25, w: cw - 0.6, h: 0.8 }, { size: 24, bold: true, color: hi ? C.onPrimary : C.title, font: 'heading' }));
        sl.els.push(bullets(o.points || [], { x: x + 0.3, y: BODY.y + 1.15, w: cw - 0.6, h: BODY.h - 1.4 }, { size: 19, color: hi ? C.onPrimary : C.ink, dot: hi ? C.onPrimary : C.accent }));
      });
    },
    closing(s) {
      const sl = newSlide('closing', s, C.primary);
      coverDeco(sl);
      sl.els.push(text(s.title, { x: 1.2, y: 2.2, w: 10.9, h: 1.7 }, { size: 52, bold: true, color: C.onPrimary, font: 'heading', align: 'center', valign: 'bottom' }));
      if (s.subtitle) sl.els.push(text(s.subtitle, { x: 1.2, y: 4.05, w: 10.9, h: 0.9 }, { size: 22, color: C.onPrimary, align: 'center' }));
      if (s.contact) sl.els.push(text(s.contact, { x: 1.2, y: 5.1, w: 10.9, h: 0.6 }, { size: 18, bold: true, color: C.onPrimary, align: 'center' }));
    },
  };

  for (const s of spec.slides || []) (layouts[s.layout] || layouts.bullets)(s);
  // Slide numbers and footers.
  const total = slides.length;
  slides.forEach((sl, i) => {
    sl.number = i + 1;
    if (sl.footer) {
      sl.els.push(text(brand || plain(spec.title || ''), { x: M, y: 6.95, w: 6, h: 0.35 }, { size: 11, color: C.muted, fit: false }));
      sl.els.push(text(`${i + 1} / ${total}`, { x: W - M - 2, y: 6.95, w: 2, h: 0.35 }, { size: 11, color: C.muted, align: 'right', fit: false }));
    }
  });
  // Slides that had to continue on extra "(cont.)" slides (reported, not errors).
  const per = {};
  for (const sl of slides) if (sl.src >= 0) per[sl.src] = (per[sl.src] || 0) + 1;
  for (const [i, k] of Object.entries(per)) if (k > 1) notes.push({ severity: 'warning', where: `slides[${i}]`, problem: `too much for one slide, continued on ${k} slides`, fix: 'fine as is; or cut it to the key points' });
  return { slides, colors: C, fonts, notes };
}
