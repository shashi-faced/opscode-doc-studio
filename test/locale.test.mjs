import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/layout/locale.mjs';

test('money uses Indian grouping', () => {
  assert.equal(L.formatMoney(1250000), '₹12,50,000.00');
  assert.equal(L.formatMoney(99.5), '₹99.50');
  assert.equal(L.formatMoney(1234567.5, { currency: 'USD', locale: 'en-US' }), '$1,234,567.50');
  assert.equal(L.formatNumber(12345678), '1,23,45,678');
});

test('parseNumber understands what people write', () => {
  const cases = [['₹ 1,200.50', 1200.5], ['Rs. 950/-', 950], ['1.5 lakh', 150000], ['2 crore', 2e7], ['10k', 10000], ['(500)', -500], ['INR 3,999', 3999], [42, 42]];
  for (const [input, want] of cases) assert.equal(L.parseNumber(input), want, String(input));
  assert.equal(L.parseNumber('12%'), 0.12);
  assert.equal(L.parseNumber('abc'), null);
  assert.equal(L.parseNumber('5 apples'), null);
});

test('amount in words (Indian system, paise, crore)', () => {
  assert.equal(L.amountInWords(8680.5), 'Rupees Eight Thousand Six Hundred Eighty and Fifty Paise Only');
  assert.equal(L.amountInWords(125000050), 'Rupees Twelve Crore Fifty Lakh Fifty Only');
  assert.equal(L.amountInWords(100), 'Rupees One Hundred Only');
  assert.equal(L.wordsIndian(1e9), 'One Hundred Crore');
  assert.equal(L.amountInWords(1500000, { currency: 'USD' }), 'US Dollars One Million Five Hundred Thousand Only');
});

test('dates are day-first and validated', () => {
  for (const s of ['12/11/2026', '12-11-2026', '2026-11-12', '12 Nov 2026', '12th November 2026', 'Nov 12, 2026', '12.11.26']) assert.equal(L.parseDate(s), '2026-11-12', s);
  assert.equal(L.parseDate('31/02/2026'), null);
  assert.equal(L.parseDate('soon'), null);
  assert.equal(L.parseDate('today', { today: new Date(2026, 10, 12) }), '2026-11-12');
  assert.equal(L.formatDate('2026-11-12'), '12 Nov 2026');
  assert.equal(L.formatDate('2026-11-12', { style: 'numeric' }), '12/11/2026');
  assert.equal(L.addDays('2026-11-25', 10), '2026-12-05');
  assert.equal(L.financialYear('2026-11-12'), 'FY 2026-27');
  assert.equal(L.financialYear('2027-03-31'), 'FY 2026-27');
  assert.equal(L.financialYear('2027-04-01'), 'FY 2027-28');
});

test('GSTIN check character and state lookup', () => {
  const g = '08AAKFS1234M1Z' + L.gstinCheckChar('08AAKFS1234M1Z');
  assert.deepEqual(L.checkGstin(g), { valid: true });
  assert.equal(L.checkGstin('08AAKFS1234M1Z0').valid, false);
  assert.equal(L.checkGstin('99AAKFS1234M1ZX').valid, false);
  assert.equal(L.checkGstin('12345').valid, false);
  assert.equal(L.resolveState({ gstin: g }).name, 'Rajasthan');
  assert.equal(L.resolveState({ state: 'MH' }).code, '27');
  assert.equal(L.resolveState({ state: 'new delhi' }).code, '07');
  assert.equal(L.resolveState({ state: 'Bengaluru' }).code, '29');
  assert.equal(L.resolveState({ state: '8' }).name, 'Rajasthan');
  assert.equal(L.resolveState({ state: 'Atlantis' }), null);
});

test('invoice maths: intra-state CGST+SGST, inter-state IGST, discount, round-off', () => {
  const items = [{ qty: 4, rate: 950, gst: 5 }, { qty: 10, rate: 280, gst: 5 }, { qty: 14, rate: 45, gst: 18, discount: 10 }];
  const inter = L.computeInvoice({ items, sellerState: { code: '08' }, buyerState: { code: '07' } });
  assert.equal(inter.interState, true);
  assert.equal(inter.subtotal, 7230);
  assert.equal(inter.discount, 63);
  assert.equal(inter.taxable, 7167);
  assert.equal(inter.igst, 432.06);
  assert.equal(inter.cgst, 0);
  assert.equal(inter.grandTotal, Math.round(7167 + 432.06));
  assert.equal(inter.roundOff, -0.06);
  assert.deepEqual(inter.taxBreakup.map((r) => r.rate), [5, 18]);
  const intra = L.computeInvoice({ items, sellerState: { code: '08' }, buyerState: { code: '08' } });
  assert.equal(intra.interState, false);
  assert.equal(Math.round((intra.cgst + intra.sgst) * 100) / 100, inter.igst);
  assert.equal(intra.grandTotal, inter.grandTotal);
  assert.match(intra.words, /^Rupees Seven Thousand Five Hundred Ninety Nine Only$/);
});

test('UPI link', () => {
  assert.equal(L.upiLink({ vpa: 'shop@okhdfc', name: 'Sharma Sweets', amount: 7599 }), 'upi://pay?pa=shop%40okhdfc&pn=Sharma+Sweets&cu=INR&am=7599.00');
});
