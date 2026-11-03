import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../src/layout/formula.mjs';

const cols = [{ key: 'item', header: 'Item' }, { key: 'qty', header: 'Qty' }, { key: 'unit_price', header: 'Unit Price' }, { key: 'total', header: 'Total', formula: '[qty] * [unit_price]' }];
const ctx = { columns: cols, row: 5, firstRow: 2, lastRow: 9, sheetName: 'Sales', sheets: { Summary: { columns: [{ key: 'grand' }], firstRow: 2, lastRow: 3 } } };

test('column letters', () => {
  assert.deepEqual([0, 25, 26, 51, 701, 702].map(F.colLetter), ['A', 'Z', 'AA', 'AZ', 'ZZ', 'AAA']);
});

test('compile named references to A1', () => {
  assert.equal(F.compileFormula('[qty] * [unit_price]', ctx), '=B5 * C5');
  assert.equal(F.compileFormula('=qty*unit_price', ctx), '=B5*C5');
  assert.equal(F.compileFormula('[Unit Price] + 1', ctx), '=C5 + 1');
  assert.equal(F.compileFormula('[total:sum]', ctx), '=SUM(D2:D9)');
  assert.equal(F.compileFormula('ROUND([total:avg], 2)', ctx), '=ROUND(AVERAGE(D2:D9), 2)');
  assert.equal(F.compileFormula('[Summary!grand:sum]', ctx), "=SUM('Summary'!A2:A3)");
  assert.equal(F.compileFormula('[qty:count]', ctx), '=COUNTA(B2:B9)');
});

test('formula problems come with suggestions', () => {
  const unknownCol = F.checkFormula('[qty] * [unit_prise]', { columns: cols, sheetName: 'Sales' });
  assert.equal(unknownCol.length, 1);
  assert.match(unknownCol[0].fix, /did you mean \[unit_price\]/);
  const bare = F.checkFormula('qty * prise', { columns: cols, sheetName: 'Sales' });
  assert.match(bare[0].problem, /unknown name "prise"/);
  assert.match(F.checkFormula('[Budget!x:sum]', { columns: cols, sheetName: 'Sales', sheets: {} })[0].problem, /unknown sheet/);
  assert.match(F.checkFormula('[total] + 1', { columns: cols, sheetName: 'Sales', selfKey: 'total' })[0].problem, /uses itself/);
  assert.deepEqual(F.checkFormula('IF([qty] > 10, "bulk", "single")', { columns: cols, sheetName: 'Sales' }), []);
});

test('formula order and cycles', () => {
  assert.deepEqual(F.formulaOrder([{ key: 'a' }, { key: 'c', formula: '[b] * 2' }, { key: 'b', formula: '[a] + 1' }]), ['b', 'c']);
  assert.throws(() => F.formulaOrder([{ key: 'a', formula: '[b]' }, { key: 'b', formula: '[a]' }]), /loop/);
});

test('evaluate formulas for cached values', () => {
  const row = { qty: 4, unit_price: 950, total: 3800, item: 'Kaju' };
  const env = { cell: (k) => row[cols[F.findColumn(cols, k)]?.key ?? k], column: () => [3800, 3200, 1680] };
  const cases = [['[qty] * [unit_price]', 3800], ['ROUND([total] * 18%, 2)', 684], ['[total:sum]', 8680], ['[total:avg]', 8680 / 3], ['MAX([qty], 10)', 10], ['2 ^ 3 + 1', 9], ['-[qty] + 1', -3], ['IF([qty] > 3, "bulk", "single")', 'bulk'], ['[item] & " box"', 'Kaju box'], ['ROUNDUP(2.341, 1)', 2.4]];
  for (const [expr, want] of cases) assert.equal(F.evaluateFormula(expr, env), Math.round(want * 1e10) / 1e10 || want, expr);
  assert.equal(F.evaluateFormula('[qty] / 0', env), null);
  assert.equal(F.evaluateFormula('TODAY()', env), null);
  assert.equal(F.evaluateFormula('VLOOKUP(1, 2)', env), null);
});
