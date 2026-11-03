// Workbook model: one computed view of every sheet, used by the XLSX, CSV and PDF writers.
// Rows get fixed positions, named-column formulas are compiled to A1 references, and every
// formula is also evaluated so files carry real values (and CSV/PDF show the same numbers).
import { compileFormula, evaluateFormula, formulaOrder, parseRefs, findColumn, colLetter, slug, AGG } from '../../layout/formula.mjs';
import { round2 } from '../../layout/locale.mjs';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** A single cell's own formula, written in a row as "=[Income!planned:sum] - [Expenses!planned:sum]". */
export const isCellFormula = (v) => typeof v === 'string' && /^=\s*\S/.test(v);
const TOTAL_FN = { sum: (a) => a.reduce((s, v) => s + v, 0), avg: (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0), min: (a) => (a.length ? Math.min(...a) : 0), max: (a) => (a.length ? Math.max(...a) : 0), count: (a) => a.length };

/** Title rows above the header: title, then a subtitle line. */
function titleRows(spec, sheet, index) {
  const title = sheet.title ?? (index === 0 ? spec.title : null);
  if (!title) return { title: null, subtitle: null, offset: 0 };
  const sub = sheet.subtitle ?? (index === 0 ? [spec.period, spec.employee && `Employee: ${spec.employee}`, spec.person, spec.class && `Class ${spec.class}`, spec.brand?.name].filter(Boolean).join(' · ') : '');
  return { title, subtitle: sub || null, offset: sub ? 3 : 2 };
}

/** Order sheets so a sheet is computed after the sheets its formulas read. */
function sheetOrder(sheets) {
  const names = sheets.map((s) => s.name);
  const exprs = (s) => [...(s.columns || []).map((c) => c.formula).filter(Boolean), ...(s.rows || []).flatMap((r) => Object.values(r || {}).filter(isCellFormula).map((v) => v.slice(1)))];
  const deps = new Map(sheets.map((s) => [s.name, new Set(exprs(s).flatMap((f) => parseRefs(f).filter((r) => r.sheet).map((r) => names.find((n) => slug(n) === slug(r.sheet)))).filter((n) => n && n !== s.name))]));
  const out = [], seen = new Set();
  const visit = (n, stack = new Set()) => { if (seen.has(n) || stack.has(n)) return; stack.add(n); for (const d of deps.get(n) || []) visit(d, stack); seen.add(n); out.push(n); };
  names.forEach((n) => visit(n));
  return out.map((n) => sheets.find((s) => s.name === n));
}

export function buildWorkbook(spec) {
  const sheets = spec.template === 'attendance' ? [attendanceSheet(spec)] : (spec.sheets || []);
  // Positions first (cross-sheet formulas need every sheet's row range).
  const models = sheets.map((sh, index) => {
    const t = titleRows(spec, sh, index);
    const headerRow = t.offset + 1;
    const firstRow = headerRow + 1;
    const rows = sh.rows || [];
    const lastRow = Math.max(firstRow, firstRow + rows.length - 1);
    const hasTotals = sh.totals && Object.keys(sh.totals).length > 0;
    return { name: sh.name, index, title: t.title, subtitle: t.subtitle, headerRow, firstRow, lastRow, totalRow: hasTotals ? lastRow + 1 : null, columns: sh.columns, rows: rows.map((r) => ({ ...r })), formulas: rows.map(() => ({})), problems: {}, totals: {}, freeze: sh.freeze !== false, filter: sh.filter !== false && rows.length > 1, chart: sh.chart, special: sh.special };
  });
  const byName = Object.fromEntries(models.map((m) => [m.name, m]));
  const sheetsCtx = Object.fromEntries(models.map((m) => [m.name, { columns: m.columns, firstRow: m.firstRow, lastRow: m.lastRow }]));
  const columnValues = (m, key) => {
    const c = m.columns[findColumn(m.columns, key)];
    return c ? m.rows.map((r) => r[c.key]).filter((v) => v !== undefined && v !== null && v !== '') : [];
  };

  for (const m of sheetOrder(models)) {
    if (m.special) { attendanceFormulas(m); continue; } // attendance: COUNTIF formulas, values already counted
    const order = formulaOrder(m.columns);
    for (const key of order) {
      const col = m.columns.find((c) => c.key === key);
      m.rows.forEach((row, i) => {
        if (isCellFormula(row[key])) return; // this row has its own formula for the column
        const excelRow = m.firstRow + i;
        // Stored formulas have no leading "=" (the XLSX format; Excel reports a broken file otherwise).
        m.formulas[i][key] = compileFormula(col.formula, { columns: m.columns, row: excelRow, firstRow: m.firstRow, lastRow: m.lastRow, sheetName: m.name, sheets: sheetsCtx }).replace(/^=/, '');
        const env = {
          cell: (k) => { const c = m.columns[findColumn(m.columns, k)]; const v = c ? row[c.key] : undefined; return v === undefined ? 0 : v; },
          column: (sheet, k) => (sheet && slug(sheet) !== slug(m.name) ? columnValues(byName[Object.keys(byName).find((n) => slug(n) === slug(sheet))], k) : columnValues(m, k)),
        };
        env.onProblem = (kind, detail) => {
          const p = (m.problems[key] ||= { div0: [], unsupported: null });
          if (kind === 'div0') { if (!p.div0.includes(i)) p.div0.push(i); } else p.unsupported = detail;
        };
        const v = evaluateFormula(col.formula, env);
        row[key] = typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v;
      });
    }
    // Cell formulas (a row value starting with "="), after the column formulas they may read.
    m.rows.forEach((row, i) => {
      for (const col of m.columns) {
        const raw = row[col.key];
        if (!isCellFormula(raw)) continue;
        const expr = raw.trim().slice(1);
        m.formulas[i][col.key] = compileFormula(expr, { columns: m.columns, row: m.firstRow + i, firstRow: m.firstRow, lastRow: m.lastRow, sheetName: m.name, sheets: sheetsCtx }).replace(/^=/, '');
        const env = {
          cell: (k) => { const c = m.columns[findColumn(m.columns, k)]; const v = c ? row[c.key] : undefined; return v === undefined || isCellFormula(v) ? 0 : v; },
          column: (sheet, k) => (sheet && slug(sheet) !== slug(m.name) ? columnValues(byName[Object.keys(byName).find((n) => slug(n) === slug(sheet))], k) : columnValues(m, k)),
          onProblem: (kind, detail) => {
            const p = (m.problems[col.key] ||= { div0: [], unsupported: null });
            if (kind === 'div0') { if (!p.div0.includes(i)) p.div0.push(i); } else p.unsupported = detail;
          },
        };
        const v = evaluateFormula(expr, env);
        row[col.key] = typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v;
      }
    });
    // Totals row.
    for (const [key, fn] of Object.entries(spec.template === 'attendance' ? {} : (sheets[m.index].totals || {}))) {
      const ci = m.columns.findIndex((c) => c.key === key);
      if (ci < 0) continue;
      const L = colLetter(ci);
      const vals = m.rows.map((r) => r[key]).filter(isNum);
      const value = fn === 'count' ? m.rows.filter((r) => r[key] !== undefined && r[key] !== '' && r[key] !== null).length : round2(TOTAL_FN[fn](vals));
      m.totals[key] = { fn, value, formula: m.rows.length ? `${AGG[fn]}(${L}${m.firstRow}:${L}${m.lastRow})` : '0' };
    }
  }
  return { sheets: models };
}

// ── Attendance grid ───────────────────────────────────────────────────────

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function monthIndex(m) {
  if (typeof m === 'number') return m >= 1 && m <= 12 ? m - 1 : -1;
  const s = String(m).trim().toLowerCase();
  if (/^\d{1,2}$/.test(s)) return +s >= 1 && +s <= 12 ? +s - 1 : -1;
  return MONTHS.findIndex((x) => x.startsWith(s.slice(0, 3)));
}

/** One column per day; Sundays/holidays are marked; P/A/L counts and % per person. */
function attendanceSheet(spec) {
  const mi = Math.max(0, monthIndex(spec.month));
  const year = Number(spec.year) || new Date().getFullYear();
  const days = new Date(Date.UTC(year, mi + 1, 0)).getUTCDate();
  const holidays = new Set((spec.holidays || []).map(Number));
  const dayInfo = Array.from({ length: days }, (_, i) => {
    const d = i + 1, dow = new Date(Date.UTC(year, mi, d)).getUTCDay();
    return { d, dow, off: dow === 0 || holidays.has(d), label: 'SMTWTFS'[dow] };
  });
  const working = dayInfo.filter((x) => !x.off).length;
  const columns = [
    { key: 'sno', header: 'No.', type: 'number' }, { key: 'name', header: 'Name', type: 'text' },
    ...dayInfo.map((x) => ({ key: `d${x.d}`, header: `${x.d}\n${x.label}`, type: 'text', day: x })),
    { key: 'present', header: 'Present', type: 'number' }, { key: 'absent', header: 'Absent', type: 'number' }, { key: 'leave', header: 'Leave', type: 'number' }, { key: 'pct', header: 'Attendance', type: 'percent' },
  ];
  const marks = spec.marks || {};
  const rows = (spec.people || []).map((name, i) => {
    const row = { sno: i + 1, name };
    const given = String(Object.entries(marks).find(([k]) => slug(k) === slug(name))?.[1] ?? '').toUpperCase().replace(/[^PAL]/g, '');
    let w = 0;
    for (const x of dayInfo) {
      if (x.off) { row[`d${x.d}`] = x.dow === 0 ? 'S' : 'H'; continue; }
      row[`d${x.d}`] = given[w] || '';
      w++;
    }
    const all = dayInfo.filter((x) => !x.off).map((x) => row[`d${x.d}`]);
    row.present = all.filter((v) => v === 'P').length;
    row.absent = all.filter((v) => v === 'A').length;
    row.leave = all.filter((v) => v === 'L').length;
    row.pct = working ? round2(row.present / working) : 0;
    return row;
  });
  const name = `${MONTHS[mi][0].toUpperCase()}${MONTHS[mi].slice(1, 3)} ${year}`;
  return {
    name, columns, rows, freeze: true, filter: false,
    title: spec.title || 'Attendance', subtitle: [`${MONTHS[mi][0].toUpperCase()}${MONTHS[mi].slice(1)} ${year}`, spec.class && `Class ${spec.class}`, `${working} working days`].filter(Boolean).join(' · '),
    special: { kind: 'attendance', working, firstDayCol: 2, lastDayCol: 1 + days },
  };
}

/** Attendance formulas (COUNTIF across the day columns), filled after positions are known. */
export function attendanceFormulas(m) {
  const sp = m.special;
  const first = colLetter(sp.firstDayCol), last = colLetter(sp.lastDayCol);
  const ci = (k) => colLetter(m.columns.findIndex((c) => c.key === k));
  m.rows.forEach((_, i) => {
    const r = m.firstRow + i;
    m.formulas[i].present = `COUNTIF(${first}${r}:${last}${r},"P")`;
    m.formulas[i].absent = `COUNTIF(${first}${r}:${last}${r},"A")`;
    m.formulas[i].leave = `COUNTIF(${first}${r}:${last}${r},"L")`;
    m.formulas[i].pct = `IF(${sp.working}=0,0,${ci('present')}${r}/${sp.working})`;
  });
}
