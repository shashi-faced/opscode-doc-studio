// Theme tokens shared by every renderer. Brand colours override the palette; text
// colours on coloured backgrounds are picked for contrast automatically.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const FONT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fonts');

const BASE = {
  corporate: { primary: '#1e3a8a', accent: '#0ea5e9', ink: '#0f172a', muted: '#64748b', bg: '#ffffff', surface: '#f1f5f9', border: '#e2e8f0', heading: 'sans', radius: 6 },
  modern: { primary: '#4f46e5', accent: '#8b5cf6', ink: '#111827', muted: '#6b7280', bg: '#ffffff', surface: '#f5f6ff', border: '#e5e7ff', heading: 'sans', radius: 12 },
  minimal: { primary: '#111827', accent: '#6b7280', ink: '#111827', muted: '#6b7280', bg: '#ffffff', surface: '#f9fafb', border: '#e5e7eb', heading: 'sans', radius: 4 },
  elegant: { primary: '#7c2d12', accent: '#b45309', ink: '#292524', muted: '#78716c', bg: '#fffbf5', surface: '#fbf3e6', border: '#eadfcc', heading: 'serif', radius: 4 },
  bold: { primary: '#e11d48', accent: '#f59e0b', ink: '#0f172a', muted: '#475569', bg: '#ffffff', surface: '#fff1f2', border: '#fecdd3', heading: 'sans', radius: 14 },
  festive: { primary: '#c2410c', accent: '#eab308', ink: '#3b0a0a', muted: '#7c5a45', bg: '#fff7ed', surface: '#ffedd5', border: '#fed7aa', heading: 'serif', radius: 12 },
  dark: { primary: '#6366f1', accent: '#22d3ee', ink: '#f1f5f9', muted: '#94a3b8', bg: '#0b1020', surface: '#151b2e', border: '#26304a', heading: 'sans', radius: 10 },
};

// ── Colour helpers ────────────────────────────────────────────────────────

const NAMED = { red: '#dc2626', blue: '#2563eb', green: '#16a34a', orange: '#ea580c', purple: '#7c3aed', pink: '#db2777', black: '#111827', white: '#ffffff', gold: '#ca8a04', yellow: '#eab308', teal: '#0d9488', navy: '#1e3a8a', maroon: '#7f1d1d', saffron: '#f97316', grey: '#6b7280', gray: '#6b7280', brown: '#78350f', indigo: '#4f46e5', cyan: '#0891b2' };

export function hex(c) {
  if (!c) return null;
  let s = String(c).trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  if (!s.startsWith('#')) s = `#${s}`;
  if (/^#[0-9a-f]{3}$/.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return /^#[0-9a-f]{6}$/.test(s) ? s : null;
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
export function luminance(h) {
  const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
/** Mix two colours (t = 0 → a, 1 → b). */
export function mix(a, b, t) { const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b); return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t); }
function toHsl(h) {
  let [r, g, b] = rgb(h).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const hue = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, s, l];
}
function fromHsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return toHex(f(0) * 255, f(8) * 255, f(4) * 255);
}
/** A pleasant accent for a brand colour: hue shifted ~35°, kept saturated (blue → violet, saffron → gold). */
export function deriveAccent(primary) {
  const [h, s, l] = toHsl(primary);
  if (s < 0.12) return '#f59e0b'; // greys/black: warm amber accent
  return fromHsl((h + 35) % 360, Math.max(s, 0.65), Math.min(0.62, Math.max(0.5, l)));
}

/** White or dark text, whichever reads better on this background. */
export function onColor(bg, dark = '#0f172a') { return contrast(bg, '#ffffff') >= contrast(bg, dark) ? '#ffffff' : dark; }

/** Resolve theme tokens for a spec. */
export function resolveTheme(spec) {
  const name = BASE[spec.theme] ? spec.theme : 'corporate';
  const t = { name, ...BASE[name] };
  const brand = spec.brand || {};
  const warnings = [];
  const bp = hex(brand.color), ba = hex(brand.accent);
  if (bp) t.primary = bp;
  if (ba) t.accent = ba;
  else if (bp) t.accent = deriveAccent(bp);
  // Keep the primary readable as text on the page background.
  if (contrast(t.primary, t.bg) < 3) {
    t.primaryText = mix(t.primary, name === 'dark' ? '#ffffff' : '#000000', 0.45);
    warnings.push(`brand colour ${t.primary} is too light for text; a darker shade is used for headings`);
  } else t.primaryText = t.primary;
  t.onPrimary = onColor(t.primary);
  t.onAccent = onColor(t.accent);
  t.primarySoft = mix(t.primary, t.bg, 0.88);
  t.accentSoft = mix(t.accent, t.bg, 0.85);
  t.chart = [t.primary, t.accent, mix(t.primary, t.accent, 0.5), '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#a855f7'];
  t.fonts = {
    heading: t.heading === 'serif' ? "'Rozha One', 'Hind', serif" : "'Poppins', 'Hind', sans-serif",
    body: "'Hind', 'Poppins', sans-serif",
    display: "'Poppins', 'Hind', sans-serif",
    serif: "'Rozha One', 'Hind', serif",
    mono: "'JetBrains Mono', monospace",
  };
  t.warnings = warnings;
  return t;
}

/** @font-face rules pointing at the packaged fonts (pages are opened from disk). */
export function fontFaceCss(fontUrl = pathToFileURL(FONT_DIR).href) {
  const f = (family, file, weight, range) => `@font-face{font-family:'${family}';src:url('${fontUrl}/${file}') format('woff2');font-weight:${weight};font-style:normal;font-display:block;${range ? `unicode-range:${range};` : ''}}`;
  const DEV = 'U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20A8,U+20B9,U+25CC,U+A830-A839,U+A8E0-A8FF';
  return [
    f('Poppins', 'poppins-latin-600-normal.woff2', 600), f('Poppins', 'poppins-latin-700-normal.woff2', 700), f('Poppins', 'poppins-latin-700-normal.woff2', 800),
    f('Hind', 'hind-latin-400-normal.woff2', 400), f('Hind', 'hind-latin-600-normal.woff2', 600), f('Hind', 'hind-latin-700-normal.woff2', 700),
    f('Hind', 'hind-devanagari-400-normal.woff2', 400, DEV), f('Hind', 'hind-devanagari-600-normal.woff2', 600, DEV), f('Hind', 'hind-devanagari-600-normal.woff2', 700, DEV),
    f('Rozha One', 'rozha-one-latin-400-normal.woff2', 400), f('Rozha One', 'rozha-one-devanagari-400-normal.woff2', 400, DEV),
    f('JetBrains Mono', 'jetbrains-mono-latin-400-normal.woff2', 400), f('JetBrains Mono', 'jetbrains-mono-latin-600-normal.woff2', 600),
  ].join('\n');
}

/** CSS custom properties for a theme. */
export function themeVars(t) {
  return `:root{--primary:${t.primary};--primary-text:${t.primaryText};--on-primary:${t.onPrimary};--accent:${t.accent};--on-accent:${t.onAccent};--ink:${t.ink};--muted:${t.muted};--bg:${t.bg};--surface:${t.surface};--border:${t.border};--primary-soft:${t.primarySoft};--accent-soft:${t.accentSoft};--radius:${t.radius}px;--font-heading:${t.fonts.heading};--font-body:${t.fonts.body};--font-display:${t.fonts.display};--font-serif:${t.fonts.serif};--font-mono:${t.fonts.mono};}`;
}
