// Locale helpers: numbers, money (₹ with lakh/crore grouping), amount in words,
// dates, financial year and GST. Pure functions, no dependencies.

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// ── Numbers ───────────────────────────────────────────────────────────────

const SUFFIX = [
  [/^(k|thousand|hazaar|hazar)$/i, 1e3],
  [/^(l|lac|lacs|lakh|lakhs)$/i, 1e5],
  [/^(cr|crs|crore|crores)$/i, 1e7],
  [/^(m|mn|million|millions)$/i, 1e6],
  [/^(b|bn|billion|billions)$/i, 1e9],
];

/**
 * Parse what a model writes for a number: 1200, "1,200", "₹ 1,200.50", "Rs. 950/-",
 * "1.5 lakh", "2 crore", "10k", "12%" (→ 0.12 when percent is true). Null if not a number.
 */
export function parseNumber(value, { percent = false } = {}) {
  if (isNum(value)) return value;
  if (typeof value !== 'string') return null;
  let s = value.trim();
  if (!s) return null;
  const hasPct = s.endsWith('%');
  s = s.replace(/%$/, '')
    .replace(/^(rs\.?|inr|usd|eur|gbp|₹|\$|€|£)\s*/i, '')
    .replace(/\s*(\/-|only)$/i, '')
    .replace(/[₹$€£]/g, '')
    .trim();
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  const m = s.match(/^([-+]?[\d,]*\.?\d+)\s*([a-z]+)?$/i);
  if (!m) return null;
  let n = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  if (m[2]) {
    const hit = SUFFIX.find(([re]) => re.test(m[2]));
    if (!hit) return null;
    n *= hit[1];
  }
  if (neg) n = -n;
  if (hasPct || percent) return hasPct ? n / 100 : n;
  return n;
}

export function formatNumber(n, { decimals, locale = 'en-IN' } = {}) {
  if (!isNum(n)) return String(n ?? '');
  const opts = decimals === undefined ? { maximumFractionDigits: 2 } : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  return new Intl.NumberFormat(locale, opts).format(n);
}

/** ₹12,50,000.00 for INR in en-IN; other currencies use the locale's style. */
export function formatMoney(n, { currency = 'INR', locale = 'en-IN', decimals = 2 } = {}) {
  if (!isNum(n)) return String(n ?? '');
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
  } catch {
    return `${currency} ${formatNumber(n, { decimals, locale })}`;
  }
}

export function formatPercent(n, { decimals = 0, locale = 'en-IN' } = {}) {
  if (!isNum(n)) return String(n ?? '');
  return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: decimals, maximumFractionDigits: Math.max(decimals, 2) }).format(n);
}

/** Excel number format for a currency (₹ uses Indian grouping). */
export function excelMoneyFormat(currency = 'INR') {
  if (currency === 'INR') return '[$₹-4009] #,##,##0.00';
  const sym = { USD: '$', EUR: '€', GBP: '£', AED: 'AED ', SGD: 'S$' }[currency] || `${currency} `;
  return `"${sym}"#,##0.00`;
}

// ── Amount in words ───────────────────────────────────────────────────────

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n) {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '');
}
function below1000(n) {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}

/** Indian system: crore, lakh, thousand, hundred. 125000050 → "Twelve Crore Fifty Lakh Fifty". */
export function wordsIndian(n) {
  n = Math.floor(Math.abs(n));
  if (n === 0) return 'Zero';
  const parts = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${crore >= 100 ? wordsIndian(crore) : below100(crore)} Crore`);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5); if (lakh) parts.push(`${below100(lakh)} Lakh`); n %= 1e5;
  const thousand = Math.floor(n / 1e3); if (thousand) parts.push(`${below100(thousand)} Thousand`); n %= 1e3;
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

/** International system: million, billion. */
export function wordsInternational(n) {
  n = Math.floor(Math.abs(n));
  if (n === 0) return 'Zero';
  const scales = [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']];
  const parts = [];
  for (const [v, name] of scales) {
    const q = Math.floor(n / v);
    if (q) { parts.push(`${below1000(q)} ${name}`); n %= v; }
  }
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

const CURRENCY_WORDS = { INR: ['Rupees', 'Paise'], USD: ['US Dollars', 'Cents'], EUR: ['Euros', 'Cents'], GBP: ['Pounds', 'Pence'], AED: ['Dirhams', 'Fils'], SGD: ['Singapore Dollars', 'Cents'] };

/** "Rupees Eight Thousand Six Hundred Eighty and Fifty Paise Only". */
export function amountInWords(amount, { currency = 'INR' } = {}) {
  if (!isNum(amount)) return '';
  const [major, minor] = CURRENCY_WORDS[currency] || [currency, 'Cents'];
  const words = currency === 'INR' ? wordsIndian : wordsInternational;
  const whole = Math.floor(Math.abs(round2(amount)));
  const fraction = Math.round((Math.abs(round2(amount)) - whole) * 100);
  let s = `${major} ${words(whole)}`;
  if (fraction) s += ` and ${below100(fraction)} ${minor}`;
  return `${amount < 0 ? 'Minus ' : ''}${s} Only`;
}

// ── Dates ─────────────────────────────────────────────────────────────────

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
};
const year4 = (y) => (y < 100 ? 2000 + y : y);

/**
 * Parse dates the way people in India write them (day first): 12/11/2026, 12-11-26,
 * 2026-11-12, 12 Nov 2026, Nov 12, 2026, "today", "tomorrow". Returns YYYY-MM-DD or null.
 */
export function parseDate(value, { today = new Date() } = {}) {
  if (value instanceof Date) return iso(value.getFullYear(), value.getMonth() + 1, value.getDate());
  if (typeof value !== 'string') return null;
  const s = value.trim().toLowerCase();
  if (s === 'today' || s === 'aaj') return iso(today.getFullYear(), today.getMonth() + 1, today.getDate());
  if (s === 'tomorrow' || s === 'kal') { const t = new Date(today); t.setDate(t.getDate() + 1); return iso(t.getFullYear(), t.getMonth() + 1, t.getDate()); }
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return iso(year4(+m[3]), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{2,4})$/);
  if (m && MONTHS.includes(m[2].slice(0, 3))) return iso(year4(+m[3]), MONTHS.indexOf(m[2].slice(0, 3)) + 1, +m[1]);
  m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})$/);
  if (m && MONTHS.includes(m[1].slice(0, 3))) return iso(year4(+m[3]), MONTHS.indexOf(m[1].slice(0, 3)) + 1, +m[2]);
  return null;
}

/** long: "12 Nov 2026", numeric: "12/11/2026", full: "12 November 2026". */
export function formatDate(isoDate, { style = 'long', locale = 'en-IN' } = {}) {
  if (!isoDate) return '';
  const [y, mo, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const opts = style === 'numeric' ? { day: '2-digit', month: '2-digit', year: 'numeric' }
    : style === 'full' ? { day: 'numeric', month: 'long', year: 'numeric' }
    : { day: 'numeric', month: 'short', year: 'numeric' };
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(dt);
}

export function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Indian financial year (April–March): 2026-11-12 → "FY 2026-27". */
export function financialYear(isoDate) {
  const [y, m] = isoDate.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `FY ${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

// ── GST ───────────────────────────────────────────────────────────────────

export const STATE_CODES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
};
const STATE_ABBR = {
  jk: '01', hp: '02', pb: '03', ch: '04', uk: '05', ut: '05', hr: '06', dl: '07', 'new delhi': '07', ncr: '07', rj: '08',
  up: '09', br: '10', sk: '11', ar: '12', nl: '13', mn: '14', mz: '15', tr: '16', ml: '17', as: '18', wb: '19', jh: '20',
  od: '21', or: '21', orissa: '21', cg: '22', ct: '22', mp: '23', gj: '24', dd: '26', dn: '26', mh: '27', ka: '29',
  ga: '30', ld: '31', kl: '32', tn: '33', py: '34', pondicherry: '34', an: '35', ts: '36', tg: '36', ap: '37', la: '38',
  bombay: '27', mumbai: '27', bangalore: '29', bengaluru: '29', chennai: '33', madras: '33', kolkata: '19', calcutta: '19',
  hyderabad: '36', jaipur: '08', lucknow: '09', noida: '09', gurgaon: '06', gurugram: '06', pune: '27', ahmedabad: '24',
};

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** GSTIN check character (15th) for the first 14 characters. */
export function gstinCheckChar(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = B36.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return B36[(36 - (sum % 36)) % 36];
}

/** { valid, problem } for a GSTIN (format, state code and check character). */
export function checkGstin(gstin) {
  const g = String(gstin || '').trim().toUpperCase();
  if (!GSTIN_RE.test(g)) return { valid: false, problem: 'GSTIN must be 15 characters like 08ABCDE1234F1Z5' };
  if (!STATE_CODES[g.slice(0, 2)]) return { valid: false, problem: `GSTIN state code ${g.slice(0, 2)} does not exist` };
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return { valid: false, problem: 'GSTIN check character does not match (typo?)' };
  return { valid: true };
}

/** Resolve a state from a GSTIN, code ("08"), name ("Rajasthan") or abbreviation/city ("RJ", "Jaipur"). */
export function resolveState({ state, gstin } = {}) {
  const g = String(gstin || '').trim().toUpperCase();
  if (/^\d{2}/.test(g) && STATE_CODES[g.slice(0, 2)]) return { code: g.slice(0, 2), name: STATE_CODES[g.slice(0, 2)] };
  if (state === undefined || state === null || state === '') return null;
  const s = String(state).trim();
  const code = s.match(/^\d{1,2}$/) ? s.padStart(2, '0') : null;
  if (code && STATE_CODES[code]) return { code, name: STATE_CODES[code] };
  const lower = s.toLowerCase().replace(/\s*\(\d+\)\s*$/, '').replace(/&/g, 'and');
  for (const [c, name] of Object.entries(STATE_CODES)) if (name.toLowerCase() === lower) return { code: c, name };
  if (STATE_ABBR[lower]) return { code: STATE_ABBR[lower], name: STATE_CODES[STATE_ABBR[lower]] };
  for (const [c, name] of Object.entries(STATE_CODES)) if (lower.includes(name.toLowerCase())) return { code: c, name };
  return null;
}

/**
 * Invoice maths. Items: { qty, rate, gst?, discount? (percent) }. Intra-state → CGST + SGST,
 * inter-state (or unknown buyer state with a different place of supply) → IGST.
 */
export function computeInvoice({ items = [], sellerState, buyerState, defaultGst = 0, roundOff = true, currency = 'INR' } = {}) {
  const interState = Boolean(sellerState && buyerState && sellerState.code !== buyerState.code);
  const lines = items.map((it) => {
    const qty = parseNumber(it.qty) ?? 1;
    const rate = parseNumber(it.rate) ?? 0;
    const gst = parseNumber(it.gst ?? defaultGst) ?? 0;
    const discountPct = parseNumber(it.discount) ?? 0;
    const amount = round2(qty * rate);
    const discount = round2(amount * discountPct / 100);
    const taxable = round2(amount - discount);
    const tax = round2(taxable * gst / 100);
    const cgst = interState ? 0 : round2(tax / 2);
    const sgst = interState ? 0 : round2(tax - cgst);
    const igst = interState ? tax : 0;
    return { ...it, qty, rate, gst, discountPct, amount, discount, taxable, cgst, sgst, igst, tax, total: round2(taxable + tax) };
  });
  const sum = (k) => round2(lines.reduce((a, l) => a + l[k], 0));
  const byRate = {};
  for (const l of lines) {
    const r = (byRate[l.gst] ||= { rate: l.gst, taxable: 0, cgst: 0, sgst: 0, igst: 0 });
    r.taxable = round2(r.taxable + l.taxable); r.cgst = round2(r.cgst + l.cgst); r.sgst = round2(r.sgst + l.sgst); r.igst = round2(r.igst + l.igst);
  }
  const beforeRound = round2(sum('taxable') + sum('tax'));
  const grandTotal = roundOff ? Math.round(beforeRound) : beforeRound;
  return {
    interState,
    lines,
    subtotal: sum('amount'),
    discount: sum('discount'),
    taxable: sum('taxable'),
    cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'), tax: sum('tax'),
    taxBreakup: Object.values(byRate).sort((a, b) => a.rate - b.rate),
    roundOff: round2(grandTotal - beforeRound),
    grandTotal,
    words: amountInWords(grandTotal, { currency }),
  };
}

/** UPI payment link for a QR code. */
export function upiLink({ vpa, name, amount, note }) {
  const q = new URLSearchParams({ pa: vpa, pn: name || '', cu: 'INR' });
  if (amount) q.set('am', round2(amount).toFixed(2));
  if (note) q.set('tn', note);
  return `upi://pay?${q.toString()}`;
}
