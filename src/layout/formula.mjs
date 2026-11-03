// Named-column formulas for spreadsheets.
//
// The model writes "[qty] * [rate]" (same-row cells), "[total:sum]" (whole column),
// or "[Sales!total:sum]" (another sheet). The engine compiles these to A1 references
// (=B2*C2, =SUM(D2:D9), =SUM('Sales'!D2:D9)) and can also evaluate them, so files carry
// cached values and the QA step can check totals.

export const AGG = { sum: 'SUM', avg: 'AVERAGE', min: 'MIN', max: 'MAX', count: 'COUNTA' };
const REF_RE = /\[(?:([^\]!\[]+)!)?\s*([^\]:!\[]+?)\s*(?::\s*(sum|avg|min|max|count))?\s*\]/gi;
const FUNCS = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'ABS', 'IF', 'AND', 'OR', 'NOT', 'COUNT', 'COUNTA', 'CONCAT', 'IFERROR', 'INT', 'MOD', 'TODAY', 'UPPER', 'LOWER', 'LEN', 'TRUE', 'FALSE']);

/** 0 → A, 25 → Z, 26 → AA. */
export function colLetter(index) {
  let n = index + 1, s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

export const slug = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'col';
const quoteSheet = (name) => `'${String(name).replace(/'/g, "''")}'`;

/** Find a column by key or header text (case/space-insensitive). */
export function findColumn(columns, name) {
  const want = slug(name);
  return columns.findIndex((c) => c.key === name || slug(c.key) === want || (c.header && slug(c.header) === want));
}

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
export function closest(name, options) {
  let best = null, bestD = Infinity;
  for (const o of options) { const d = editDistance(slug(name), slug(o)); if (d < bestD) { bestD = d; best = o; } }
  return bestD <= Math.max(2, Math.floor(String(name).length / 3)) ? best : null;
}

/**
 * Small models often write "qty * rate" or "=qty*rate". Wrap bare words that are column
 * keys in brackets (not function names). Returns the expression unchanged if it has refs.
 */
export function bracketBareRefs(expr, columns) {
  let e = String(expr).trim().replace(/^=/, '');
  if (e.includes('[')) return e;
  const keys = new Set(columns.flatMap((c) => [c.key, c.header].filter(Boolean).map((k) => k.toLowerCase())));
  return e.replace(/\b([A-Za-z_][A-Za-z0-9_]*)\b(?!\s*\()/g, (w) => (keys.has(w.toLowerCase()) && !FUNCS.has(w.toUpperCase()) ? `[${w}]` : w));
}

/** All references in an expression. */
export function parseRefs(expr) {
  const out = [];
  for (const m of String(expr).matchAll(REF_RE)) out.push({ raw: m[0], sheet: m[1]?.trim() || null, key: m[2].trim(), agg: m[3]?.toLowerCase() || null });
  return out;
}

/**
 * Problems with a formula: unknown columns/sheets (with suggestions), self-reference.
 * ctx: { columns, sheetName, sheets: { [name]: { columns } } }
 */
export function checkFormula(expr, { columns, sheetName, sheets = {}, selfKey }) {
  const problems = [];
  const e = bracketBareRefs(expr, columns);
  if (/[;{}]|\bhttps?:|\bcmd\b|\|/i.test(e)) problems.push({ problem: 'formula contains characters that are not allowed', fix: 'use only column references like [qty], numbers, + - * / ( ) and functions like SUM, ROUND, IF' });
  // Bare words left over are neither columns nor functions: Excel would show #NAME?.
  const leftover = e.replace(REF_RE, ' ').replace(/"[^"]*"/g, ' ');
  for (const m of leftover.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b(?!\s*\()/g)) {
    const w = m[1];
    if (FUNCS.has(w.toUpperCase())) continue;
    const sug = closest(w, columns.map((c) => c.key));
    problems.push({ problem: `unknown name "${w}"`, fix: sug ? `did you mean [${sug}]? Write column references in brackets: ${columns.map((c) => `[${c.key}]`).join(' ')}` : `write column references in brackets: ${columns.map((c) => `[${c.key}]`).join(' ')}` });
  }
  for (const r of parseRefs(e)) {
    let cols = columns, where = 'this sheet';
    if (r.sheet && r.sheet !== sheetName) {
      const sh = Object.keys(sheets).find((n) => slug(n) === slug(r.sheet));
      if (!sh) { problems.push({ problem: `unknown sheet "${r.sheet}"`, fix: `use one of: ${Object.keys(sheets).join(', ') || '(no other sheets)'}` }); continue; }
      cols = sheets[sh].columns; where = `sheet "${sh}"`;
    }
    const i = findColumn(cols, r.key);
    if (i < 0) {
      const sug = closest(r.key, cols.map((c) => c.key));
      problems.push({ problem: `unknown column [${r.key}] in ${where}`, fix: sug ? `did you mean [${sug}]? Columns: ${cols.map((c) => `[${c.key}]`).join(' ')}` : `use one of: ${cols.map((c) => `[${c.key}]`).join(' ')}` });
    } else if (!r.sheet && !r.agg && selfKey && cols[i].key === selfKey) {
      problems.push({ problem: `the formula of [${selfKey}] uses itself`, fix: 'refer to other columns only' });
    }
  }
  return problems;
}

/**
 * Compile to an Excel formula (with leading "=").
 * ctx: { columns, row, firstRow, lastRow, sheetName, sheets: { [name]: { columns, firstRow, lastRow } } }
 */
export function compileFormula(expr, ctx) {
  const e = bracketBareRefs(expr, ctx.columns);
  const body = e.replace(REF_RE, (_, sheet, key, agg) => {
    let cols = ctx.columns, first = ctx.firstRow, last = ctx.lastRow, prefix = '';
    if (sheet && slug(sheet) !== slug(ctx.sheetName || '')) {
      const name = Object.keys(ctx.sheets || {}).find((n) => slug(n) === slug(sheet));
      if (!name) throw new Error(`unknown sheet "${sheet}"`);
      const sh = ctx.sheets[name];
      cols = sh.columns; first = sh.firstRow; last = sh.lastRow; prefix = `${quoteSheet(name)}!`;
    }
    const i = findColumn(cols, key.trim());
    if (i < 0) throw new Error(`unknown column [${key.trim()}]`);
    const L = colLetter(i);
    if (agg) return `${AGG[agg.toLowerCase()]}(${prefix}${L}${first}:${L}${last})`;
    return `${prefix}${L}${ctx.row}`;
  });
  return `=${body}`;
}

/** Order formula columns so each is computed after the columns it uses. Throws on cycles. */
export function formulaOrder(columns) {
  const formulaKeys = columns.filter((c) => c.formula).map((c) => c.key);
  const deps = {};
  for (const c of columns) {
    if (!c.formula) continue;
    deps[c.key] = parseRefs(bracketBareRefs(c.formula, columns)).filter((r) => !r.sheet).map((r) => columns[findColumn(columns, r.key)]?.key).filter((k) => k && formulaKeys.includes(k) && k !== c.key);
  }
  const order = [], state = {};
  const visit = (k, chain) => {
    if (state[k] === 2) return;
    if (state[k] === 1) throw new Error(`formulas depend on each other in a loop: ${[...chain, k].map((x) => `[${x}]`).join(' → ')}`);
    state[k] = 1;
    for (const d of deps[k] || []) visit(d, [...chain, k]);
    state[k] = 2; order.push(k);
  };
  for (const k of formulaKeys) visit(k, []);
  return order;
}

// ── Evaluation (for cached values and QA) ──────────────────────────────────

class Unsupported extends Error {}

function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '[') { const j = src.indexOf(']', i); if (j < 0) throw new Unsupported('unclosed ['); toks.push({ t: 'ref', v: src.slice(i, j + 1) }); i = j + 1; continue; }
    if (c === '"') { const j = src.indexOf('"', i + 1); if (j < 0) throw new Unsupported('unclosed string'); toks.push({ t: 'str', v: src.slice(i + 1, j) }); i = j + 1; continue; }
    const num = src.slice(i).match(/^\d+(\.\d+)?|^\.\d+/);
    if (num) { toks.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    const id = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_.]*/);
    if (id) { toks.push({ t: 'id', v: id[0].toUpperCase() }); i += id[0].length; continue; }
    const op = src.slice(i).match(/^(<=|>=|<>|[-+*/^&(),<>=%])/);
    if (op) { toks.push({ t: 'op', v: op[0] }); i += op[0].length; continue; }
    throw new Unsupported(`unexpected "${c}"`);
  }
  return toks;
}

const num = (v) => (typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : v === '' || v == null ? 0 : Number.isFinite(Number(v)) ? Number(v) : NaN);
const flat = (args) => args.flat(Infinity);
const roundTo = (x, d, mode) => { const f = 10 ** d; const v = x * f; return (mode === 'up' ? Math.sign(v) * Math.ceil(Math.abs(v) - 1e-9) : mode === 'down' ? Math.trunc(v) : Math.round(v + Number.EPSILON * Math.sign(v))) / f; };

const FN = {
  SUM: (a) => flat(a).reduce((s, v) => s + (Number.isFinite(num(v)) ? num(v) : 0), 0),
  AVERAGE: (a) => { const v = flat(a).map(num).filter(Number.isFinite); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0; },
  MIN: (a) => Math.min(...flat(a).map(num).filter(Number.isFinite)),
  MAX: (a) => Math.max(...flat(a).map(num).filter(Number.isFinite)),
  COUNT: (a) => flat(a).filter((v) => typeof v === 'number').length,
  COUNTA: (a) => flat(a).filter((v) => v !== '' && v != null).length,
  ROUND: ([x, d = 0]) => roundTo(num(x), num(d)),
  ROUNDUP: ([x, d = 0]) => roundTo(num(x), num(d), 'up'),
  ROUNDDOWN: ([x, d = 0]) => roundTo(num(x), num(d), 'down'),
  INT: ([x]) => Math.floor(num(x)),
  MOD: ([x, y]) => num(x) - num(y) * Math.floor(num(x) / num(y)),
  ABS: ([x]) => Math.abs(num(x)),
  IF: ([c, a = true, b = false]) => (c ? a : b),
  AND: (a) => flat(a).every(Boolean),
  OR: (a) => flat(a).some(Boolean),
  NOT: ([x]) => !x,
  IFERROR: ([x, alt]) => (typeof x === 'number' && !Number.isFinite(x) ? alt : x),
  CONCAT: (a) => flat(a).join(''),
  UPPER: ([s]) => String(s ?? '').toUpperCase(),
  LOWER: ([s]) => String(s ?? '').toLowerCase(),
  LEN: ([s]) => String(s ?? '').length,
};

/**
 * Evaluate a named-column formula. env.cell(key) → value in this row;
 * env.column(sheet|null, key) → all values of a column. Returns null if unsupported.
 */
export function evaluateFormula(expr, env) {
  try {
    const toks = tokenize(String(expr).trim().replace(/^=/, ''));
    let p = 0;
    const peek = () => toks[p];
    const eat = (v) => { if (toks[p]?.v === v) { p++; return true; } return false; };
    const expect = (v) => { if (!eat(v)) throw new Unsupported(`expected ${v}`); };

    const ref = (raw) => {
      const r = parseRefs(raw)[0];
      if (!r) throw new Unsupported('bad reference');
      if (r.agg) {
        const vals = env.column(r.sheet, r.key);
        return FN[{ sum: 'SUM', avg: 'AVERAGE', min: 'MIN', max: 'MAX', count: 'COUNTA' }[r.agg]]([vals]);
      }
      if (r.sheet) throw new Unsupported('same-row reference to another sheet');
      return env.cell(r.key);
    };
    const primary = () => {
      const t = peek();
      if (!t) throw new Unsupported('unexpected end');
      p++;
      if (t.t === 'num' || t.t === 'str') return t.v;
      if (t.t === 'ref') return ref(t.v);
      if (t.t === 'op' && t.v === '(') { const v = comparison(); expect(')'); return v; }
      if (t.t === 'id') {
        if (t.v === 'TRUE') return true;
        if (t.v === 'FALSE') return false;
        if (!FN[t.v] && t.v !== 'TODAY') throw new Unsupported(`function ${t.v}`);
        expect('(');
        const args = [];
        if (!eat(')')) { do { args.push(comparison()); } while (eat(',')); expect(')'); }
        if (t.v === 'TODAY') throw new Unsupported('TODAY is not cached');
        return FN[t.v](args);
      }
      throw new Unsupported(`unexpected ${t.v}`);
    };
    const unary = () => {
      if (eat('-')) return -num(unary());
      if (eat('+')) return num(unary());
      let v = primary();
      while (eat('%')) v = num(v) / 100;
      return v;
    };
    const power = () => { let v = unary(); while (eat('^')) v = num(v) ** num(unary()); return v; };
    const term = () => { let v = power(); for (;;) { if (eat('*')) v = num(v) * num(power()); else if (eat('/')) { const d = num(power()); if (d === 0) env.onProblem?.('div0'); v = d === 0 ? NaN : num(v) / d; } else return v; } };
    const additive = () => { let v = term(); for (;;) { if (eat('+')) v = num(v) + num(term()); else if (eat('-')) v = num(v) - num(term()); else return v; } };
    const concat = () => { let v = additive(); while (eat('&')) v = String(v ?? '') + String(additive() ?? ''); return v; };
    const comparison = () => {
      const a = concat();
      for (const op of ['<=', '>=', '<>', '<', '>', '=']) {
        if (eat(op)) {
          const b = concat();
          const [x, y] = typeof a === 'string' || typeof b === 'string' ? [String(a), String(b)] : [num(a), num(b)];
          return { '<=': x <= y, '>=': x >= y, '<>': x !== y, '<': x < y, '>': x > y, '=': x === y }[op];
        }
      }
      return a;
    };
    const v = comparison();
    if (p !== toks.length) throw new Unsupported('extra input');
    if (typeof v === 'number' && !Number.isFinite(v)) return null;
    return typeof v === 'number' ? Math.round(v * 1e10) / 1e10 : v;
  } catch (e) {
    if (e instanceof Unsupported) { env.onProblem?.('unsupported', e.message); return null; }
    throw e;
  }
}
