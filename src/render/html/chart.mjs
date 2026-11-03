// Small deterministic SVG chart renderer (no library): column, bar, stacked, line,
// area, pie, donut. Uses theme colours and Indian number formatting.
import { formatMoney, formatNumber } from '../../layout/locale.mjs';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 1250000 → "12.5L", 42000000 → "4.2Cr", 12500 → "12.5K" (money/number axes). */
export function compact(n, { money = false, currency = 'INR', locale = 'en-IN' } = {}) {
  const a = Math.abs(n);
  const sym = money ? (currency === 'INR' ? '₹' : currency === 'USD' ? '$' : '') : '';
  const fmt = (v, s) => `${n < 0 ? '-' : ''}${sym}${(+v.toFixed(v >= 100 ? 0 : 1)).toString()}${s}`;
  if (currency === 'INR' || !money) {
    if (a >= 1e7) return fmt(a / 1e7, 'Cr');
    if (a >= 1e5) return fmt(a / 1e5, 'L');
  } else {
    if (a >= 1e9) return fmt(a / 1e9, 'B');
    if (a >= 1e6) return fmt(a / 1e6, 'M');
  }
  if (a >= 1e4) return fmt(a / 1e3, 'K');
  return money ? formatMoney(n, { currency, locale, decimals: Number.isInteger(n) ? 0 : 2 }) : formatNumber(n, { locale });
}

function niceScale(min, max, ticks = 5) {
  if (min === max) { max = min === 0 ? 1 : min * 1.2; }
  const range = max - min;
  const rough = range / ticks;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) || 10 * pow;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10));
  return { lo, hi, step, ticks: out };
}

/**
 * Render a chart. spec: { chart, labels, series: [{name, values}], title?, money?, percent? }
 * opts: { width, height, theme, currency, locale, fontSize }
 */
export function renderChart(spec, { width = 640, height = 360, theme, currency = 'INR', locale = 'en-IN', fontSize = 13, dark = false } = {}) {
  const type = spec.chart || 'column';
  const labels = (spec.labels || []).map(String);
  const series = (spec.series || []).filter((s) => Array.isArray(s.values)).map((s) => ({ name: s.name || '', values: s.values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)) }));
  const colors = theme.chart;
  const ink = theme.ink, muted = theme.muted, grid = theme.border;
  const money = spec.money === true || (Array.isArray(spec.money) && spec.money.length > 0) || /₹|\brs\b\.?|\binr\b|revenue|sales|amount|price|cost|profit|income|expense|budget|salary|fees?\b/i.test(`${spec.title || ''} ${series.map((s) => s.name).join(' ')}`);
  const pct = spec.percent === true;
  const fmt = (v) => (pct ? `${+(v * (Math.abs(v) <= 1 ? 100 : 1)).toFixed(1)}%` : compact(v, { money, currency, locale }));
  const font = `font-family="Hind, Poppins, sans-serif"`;
  const parts = [];
  const legendItems = type === 'pie' || type === 'donut' ? labels : series.length > 1 ? series.map((s) => s.name) : [];
  const legendH = legendItems.length ? fontSize * 2 : 0;

  if (type === 'pie' || type === 'donut') {
    const values = series[0]?.values || [];
    const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const cx = width * 0.36, cy = (height - legendH) / 2 + 4, r = Math.min(width * 0.32, (height - legendH) / 2 - 8);
    let angle = -Math.PI / 2;
    values.forEach((v, i) => {
      const frac = Math.max(0, v) / total;
      if (frac <= 0) return;
      const a2 = angle + frac * Math.PI * 2;
      const large = a2 - angle > Math.PI ? 1 : 0;
      const p1 = [cx + r * Math.cos(angle), cy + r * Math.sin(angle)], p2 = [cx + r * Math.cos(a2), cy + r * Math.sin(a2)];
      const d = frac >= 0.9999 ? `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0` : `M ${cx} ${cy} L ${p1[0]} ${p1[1]} A ${r} ${r} 0 ${large} 1 ${p2[0]} ${p2[1]} Z`;
      parts.push(`<path d="${d}" fill="${colors[i % colors.length]}" stroke="${theme.bg}" stroke-width="2"/>`);
      if (frac > 0.06) {
        const mid = (angle + a2) / 2, lr = type === 'donut' ? r * 0.8 : r * 0.62;
        parts.push(`<text x="${cx + lr * Math.cos(mid)}" y="${cy + lr * Math.sin(mid) + fontSize * 0.35}" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="#fff" ${font}>${Math.round(frac * 100)}%</text>`);
      }
      angle = a2;
    });
    if (type === 'donut') parts.push(`<circle cx="${cx}" cy="${cy}" r="${r * 0.58}" fill="${theme.bg}"/><text x="${cx}" y="${cy + fontSize * 0.4}" text-anchor="middle" font-size="${fontSize * 1.3}" font-weight="700" fill="${ink}" ${font}>${esc(fmt(total))}</text>`);
    // Legend on the right for pies.
    labels.forEach((l, i) => {
      // Legend sized to the chart: readable in a document and in a social image.
      const y = cy - (labels.length * fontSize * 1.9) / 2 + i * fontSize * 1.9 + fontSize;
      parts.push(`<rect x="${width * 0.72}" y="${y - fontSize * 0.8}" width="${fontSize}" height="${fontSize}" rx="3" fill="${colors[i % colors.length]}"/><text x="${width * 0.72 + fontSize * 1.5}" y="${y + 1}" font-size="${fontSize}" fill="${ink}" ${font}>${esc(l)} <tspan fill="${muted}">${esc(fmt(values[i] ?? 0))}</tspan></text>`);
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${esc(spec.title || 'chart')}">${parts.join('')}</svg>`;
  }

  const horizontal = type === 'bar';
  const stacked = type === 'stacked';
  const all = stacked ? labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i] || 0), 0)) : series.flatMap((s) => s.values);
  const minV = Math.min(0, ...all), maxV = Math.max(0, ...all);
  const sc = niceScale(minV, maxV);
  const labelW = horizontal ? Math.min(width * 0.32, Math.max(...labels.map((l) => l.length), 3) * fontSize * 0.55 + 12) : 0;
  const axisW = horizontal ? 0 : Math.max(...sc.ticks.map((t) => fmt(t).length)) * fontSize * 0.58 + 10;
  const pad = { l: (horizontal ? labelW : axisW) + 6, r: 16, t: 14, b: (horizontal ? fontSize * 1.8 : fontSize * 2.2) + legendH };
  const W = width - pad.l - pad.r, H = height - pad.t - pad.b;
  const valPos = (v) => (horizontal ? pad.l + ((v - sc.lo) / (sc.hi - sc.lo)) * W : pad.t + H - ((v - sc.lo) / (sc.hi - sc.lo)) * H);

  // Grid + value axis.
  for (const tk of sc.ticks) {
    if (horizontal) {
      const x = valPos(tk);
      parts.push(`<line x1="${x}" y1="${pad.t}" x2="${x}" y2="${pad.t + H}" stroke="${grid}" stroke-width="1"/><text x="${x}" y="${pad.t + H + fontSize * 1.3}" text-anchor="middle" font-size="${fontSize * 0.85}" fill="${muted}" ${font}>${esc(fmt(tk))}</text>`);
    } else {
      const y = valPos(tk);
      parts.push(`<line x1="${pad.l}" y1="${y}" x2="${pad.l + W}" y2="${y}" stroke="${grid}" stroke-width="1"/><text x="${pad.l - 8}" y="${y + fontSize * 0.32}" text-anchor="end" font-size="${fontSize * 0.85}" fill="${muted}" ${font}>${esc(fmt(tk))}</text>`);
    }
  }
  const n = labels.length || 1;
  const band = (horizontal ? H : W) / n;
  const labelEvery = !horizontal && band < fontSize * 3.2 ? Math.ceil((fontSize * 3.2) / band) : 1;
  labels.forEach((l, i) => {
    const c = (horizontal ? pad.t : pad.l) + band * (i + 0.5);
    if (horizontal) parts.push(`<text x="${pad.l - 8}" y="${c + fontSize * 0.35}" text-anchor="end" font-size="${fontSize}" fill="${ink}" ${font}>${esc(l)}</text>`);
    else if (i % labelEvery === 0) parts.push(`<text x="${c}" y="${pad.t + H + fontSize * 1.4}" text-anchor="middle" font-size="${fontSize}" fill="${ink}" ${font}>${esc(l)}</text>`);
  });

  const zero = valPos(Math.max(sc.lo, 0));
  if (type === 'line' || type === 'area') {
    series.forEach((s, si) => {
      const pts = s.values.map((v, i) => [pad.l + band * (i + 0.5), valPos(v)]);
      const col = colors[si % colors.length];
      if (type === 'area') parts.push(`<path d="M ${pts[0][0]} ${zero} ${pts.map((p) => `L ${p[0]} ${p[1]}`).join(' ')} L ${pts[pts.length - 1][0]} ${zero} Z" fill="${col}" opacity="0.18"/>`);
      parts.push(`<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${col}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`);
      pts.forEach((p, i) => {
        parts.push(`<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${theme.bg}" stroke="${col}" stroke-width="2.5"/>`);
        if (series.length === 1 && n <= 12) parts.push(`<text x="${p[0]}" y="${p[1] - 10}" text-anchor="middle" font-size="${fontSize * 0.85}" font-weight="600" fill="${ink}" ${font}>${esc(fmt(s.values[i]))}</text>`);
      });
    });
  } else {
    const groups = stacked ? 1 : series.length;
    const barBand = band * 0.72, gap = band * 0.14;
    labels.forEach((_, i) => {
      let acc = 0;
      series.forEach((s, si) => {
        const v = s.values[i] || 0;
        const col = colors[si % colors.length];
        const thick = barBand / groups;
        const off = (horizontal ? pad.t : pad.l) + band * i + gap + (stacked ? 0 : thick * si);
        const from = stacked ? valPos(acc) : zero, to = stacked ? valPos(acc + Math.max(0, v)) : valPos(v);
        acc += stacked ? Math.max(0, v) : 0;
        const [a, b] = from < to ? [from, to] : [to, from];
        const rect = horizontal ? `<rect x="${a}" y="${off}" width="${Math.max(0, b - a)}" height="${thick * 0.92}" rx="3" fill="${col}"/>` : `<rect x="${off}" y="${a}" width="${thick * 0.92}" height="${Math.max(0, b - a)}" rx="3" fill="${col}"/>`;
        parts.push(rect);
        if (!stacked && groups <= 2 && n <= 12) {
          const lbl = esc(fmt(v));
          parts.push(horizontal
            ? `<text x="${(v >= 0 ? b : a) + (v >= 0 ? 6 : -6)}" y="${off + thick * 0.46 + fontSize * 0.35}" text-anchor="${v >= 0 ? 'start' : 'end'}" font-size="${fontSize * 0.85}" font-weight="600" fill="${ink}" ${font}>${lbl}</text>`
            : `<text x="${off + thick * 0.46}" y="${(v >= 0 ? a : b) + (v >= 0 ? -6 : fontSize)}" text-anchor="middle" font-size="${fontSize * 0.85}" font-weight="600" fill="${ink}" ${font}>${lbl}</text>`);
        }
      });
    });
    parts.push(horizontal ? `<line x1="${zero}" y1="${pad.t}" x2="${zero}" y2="${pad.t + H}" stroke="${muted}" stroke-width="1.2"/>` : `<line x1="${pad.l}" y1="${zero}" x2="${pad.l + W}" y2="${zero}" stroke="${muted}" stroke-width="1.2"/>`);
  }

  if (legendItems.length) {
    let x = pad.l;
    const y = height - fontSize * 0.6;
    legendItems.forEach((name, i) => {
      parts.push(`<rect x="${x}" y="${y - fontSize * 0.8}" width="${fontSize}" height="${fontSize}" rx="3" fill="${colors[i % colors.length]}"/><text x="${x + fontSize * 1.4}" y="${y + 1}" font-size="${fontSize}" fill="${ink}" ${font}>${esc(name)}</text>`);
      x += fontSize * 2.4 + String(name).length * fontSize * 0.55;
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${esc(spec.title || 'chart')}">${parts.join('')}</svg>`;
}
