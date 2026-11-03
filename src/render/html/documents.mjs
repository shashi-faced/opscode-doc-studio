// Document templates → flow HTML (paginated by the runtime) + page header/footer.
import { esc, inline, paras, renderBlocks, renderTable, resolveSrc, qrSvg, iconSvg } from './blocks.mjs';
import { computeInvoice, resolveState, formatMoney, formatDate, upiLink, amountInWords, round2 } from '../../layout/locale.mjs';

const money = (n, ctx) => formatMoney(n, { currency: ctx.currency, locale: ctx.locale });
const date = (d, ctx) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? formatDate(d, { locale: ctx.locale }) : esc(d || ''));
const lines = (s) => String(s || '').split(/\s*[,\n]\s*(?=[^,\n]{6,})/).filter(Boolean).map(esc).join('<br>');
const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function logo(spec, ctx, size = 46) {
  const b = spec.brand || {};
  if (b.logo) return `<img class="logo" src="${esc(resolveSrc(b.logo, ctx.baseDir))}" alt="" style="height:${size}px"/>`;
  return `<div class="logo-mark" style="width:${size}px;height:${size}px">${esc(initials(b.name || spec.seller?.name || spec.title))}</div>`;
}

/** Letterhead used by invoice, receipt, letter, proposal. */
function letterhead(spec, ctx, { name, address, contact = [], right = '' } = {}) {
  const b = spec.brand || {};
  const nm = name || b.name || spec.seller?.name || '';
  const addr = address || b.address || spec.seller?.address || '';
  const c = contact.length ? contact : [b.phone || spec.seller?.phone, b.email || spec.seller?.email, b.website].filter(Boolean);
  return `<header class="blk keep lh"><div class="lh-brand">${logo(spec, ctx)}<div><div class="lh-name">${esc(nm)}</div>${b.tagline ? `<div class="lh-tag">${esc(b.tagline)}</div>` : ''}${addr ? `<div class="lh-addr">${esc(addr)}</div>` : ''}${c.length ? `<div class="lh-addr">${c.map(esc).join(' · ')}</div>` : ''}</div></div>${right ? `<div class="lh-right">${right}</div>` : ''}</header>`;
}

const meta = (rows) => `<table class="meta">${rows.filter(([, v]) => v).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</table>`;

// ── Invoice / quotation ──────────────────────────────────────────────────

function invoice(spec, ctx) {
  const isQuote = spec.template === 'quotation';
  const seller = spec.seller || {}, buyer = spec.buyer || {};
  const sState = resolveState(seller);
  const bState = resolveState({ state: spec.place_of_supply ?? buyer.state, gstin: buyer.gstin });
  const inv = computeInvoice({ items: spec.items || [], sellerState: sState, buyerState: bState, defaultGst: spec.gst ?? 0, currency: ctx.currency });
  ctx.computed = { invoice: inv };
  const hasGst = inv.tax > 0;
  const title = isQuote ? 'QUOTATION' : hasGst || seller.gstin ? 'TAX INVOICE' : 'INVOICE';
  const showHsn = inv.lines.some((l) => l.hsn), showDisc = inv.lines.some((l) => l.discountPct > 0), showGst = hasGst;
  const right = `<div class="doc-title">${title}</div>${meta([
    [isQuote ? 'Quote no.' : 'Invoice no.', esc(spec.number)], ['Date', date(spec.date, ctx)],
    [isQuote ? 'Valid until' : 'Due date', date(isQuote ? spec.valid_until : spec.due, ctx)],
    ['Place of supply', bState ? `${esc(bState.name)} (${bState.code})` : ''],
  ])}`;
  const party = (label, p, st) => `<div class="party"><div class="party-label">${label}</div><div class="party-name">${esc(p.name || '')}</div>${p.address ? `<div>${lines(p.address)}</div>` : ''}${p.gstin ? `<div><span class="muted">GSTIN</span> ${esc(p.gstin)}</div>` : ''}${st && !p.gstin ? `<div><span class="muted">State</span> ${esc(st.name)} (${st.code})</div>` : ''}${p.phone || p.email ? `<div class="muted">${[p.phone, p.email].filter(Boolean).map(esc).join(' · ')}</div>` : ''}</div>`;
  const head = ['#', 'Item', ...(showHsn ? ['HSN/SAC'] : []), 'Qty', 'Rate', ...(showDisc ? ['Disc.'] : []), ...(showGst ? ['Taxable', 'GST'] : []), 'Amount'];
  const numCol = (h) => !['#', 'Item', 'HSN/SAC'].includes(h);
  const rows = inv.lines.map((l, i) => [
    i + 1, `<div class="item-name">${inline(l.name || '')}</div>`, ...(showHsn ? [esc(l.hsn || '')] : []),
    `${esc(l.qty)}${l.unit ? ` <span class="muted">${esc(l.unit)}</span>` : ''}`, money(l.rate, ctx), ...(showDisc ? [l.discountPct ? `${l.discountPct}%` : ''] : []),
    ...(showGst ? [money(l.taxable, ctx), `${l.gst}%`] : []), money(showGst ? l.total : l.taxable, ctx),
  ]);
  const items = `<table class="blk tbl split-rows items"><thead><tr>${head.map((h) => `<th class="${numCol(h) ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${numCol(head[i]) ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const tot = [
    ...(showDisc ? [['Subtotal', money(inv.subtotal, ctx)], ['Discount', `− ${money(inv.discount, ctx)}`]] : []),
    [hasGst ? 'Taxable value' : 'Subtotal', money(inv.taxable, ctx)],
    ...(hasGst ? (inv.interState ? [['IGST', money(inv.igst, ctx)]] : [['CGST', money(inv.cgst, ctx)], ['SGST', money(inv.sgst, ctx)]]) : []),
    ...(inv.roundOff ? [['Round off', `${inv.roundOff > 0 ? '+' : '−'} ${money(Math.abs(inv.roundOff), ctx)}`]] : []),
  ];
  const breakup = hasGst ? `<table class="breakup"><thead><tr><th>GST rate</th><th class="num">Taxable</th>${inv.interState ? '<th class="num">IGST</th>' : '<th class="num">CGST</th><th class="num">SGST</th>'}</tr></thead><tbody>${inv.taxBreakup.filter((r) => r.rate > 0).map((r) => `<tr><td>${r.rate}%</td><td class="num">${money(r.taxable, ctx)}</td>${inv.interState ? `<td class="num">${money(r.igst, ctx)}</td>` : `<td class="num">${money(r.cgst, ctx)}</td><td class="num">${money(r.sgst, ctx)}</td>`}</tr>`).join('')}</tbody></table>` : '';
  const summary = `<div class="blk keep inv-summary"><div class="inv-words"><div class="muted small">Amount in words</div><div class="words">${esc(inv.words)}</div>${breakup}</div><div class="inv-totals">${tot.map(([k, v]) => `<div class="trow"><span>${k}</span><span>${v}</span></div>`).join('')}<div class="trow grand"><span>${isQuote ? 'Total' : 'Grand total'}</span><span>${money(inv.grandTotal, ctx)}</span></div></div></div>`;
  const pay = spec.payment || {};
  const upi = pay.upi ? `<div class="upi">${qrSvg(upiLink({ vpa: pay.upi, name: seller.name, amount: inv.grandTotal, note: spec.number }), { size: 92 })}<div class="small"><strong>Scan to pay</strong><br>${esc(pay.upi)}</div></div>` : '';
  const bank = pay.bank || pay.account || pay.ifsc ? meta([['Bank', esc(pay.bank || '')], ['Account no.', esc(pay.account || '')], ['IFSC', esc(pay.ifsc || '')]]) : '';
  const payBlock = upi || bank || pay.terms ? `<div class="blk keep inv-pay">${upi}<div>${!isQuote ? '<div class="box-title">Payment details</div>' : ''}${bank}${pay.terms ? `<div class="small">${esc(pay.terms)}</div>` : ''}</div></div>` : '';
  const notes = spec.notes || spec.terms || isQuote ? `<div class="blk keep inv-notes">${spec.notes ? `<div><div class="box-title">Notes</div>${paras(spec.notes, '')}</div>` : ''}${spec.terms || isQuote ? `<div><div class="box-title">Terms</div>${isQuote ? '<p>This is a quotation, not a tax invoice.</p>' : ''}${(Array.isArray(spec.terms) ? spec.terms : spec.terms ? [spec.terms] : []).map((t, i) => `<p>${i + 1}. ${inline(t)}</p>`).join('')}</div>` : ''}</div>` : '';
  const sig = spec.signature || {};
  const sign = `<div class="blk keep inv-sign"><div class="muted small">For ${esc(seller.name || '')}</div>${sig.image ? `<img src="${esc(resolveSrc(sig.image, ctx.baseDir))}" alt=""/>` : '<div class="sig-space"></div>'}<div class="sig-line"></div><div class="sig-name">${esc(sig.name || 'Authorised Signatory')}</div>${sig.role ? `<div class="sig-role">${esc(sig.role)}</div>` : ''}</div>`;
  const flow = [letterhead(spec, ctx, { name: (spec.brand || {}).name || seller.name, address: seller.address, contact: [seller.phone, seller.email].filter(Boolean), right }),
    `<div class="blk keep parties">${party(isQuote ? 'Quotation for' : 'Billed to', buyer, bState)}${party(isQuote ? 'From' : 'Billed by', seller, sState)}</div>`,
    items, summary, payBlock, notes, sign].join('\n');
  return { flow, foot: `<span>${esc(seller.name || '')}${seller.gstin ? ` · GSTIN ${esc(seller.gstin)}` : ''}</span>`, css: INVOICE_CSS };
}

const LH_CSS = `
.lh{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:10px;border-bottom:3px solid var(--primary);margin-bottom:12px}
.lh-brand{display:flex;gap:12px;align-items:flex-start}.logo{object-fit:contain}
.logo-mark{border-radius:var(--radius);background:var(--primary);color:var(--on-primary);display:flex;align-items:center;justify-content:center;font-family:var(--font-heading);font-weight:700;font-size:15pt;flex:none}
.lh-name{font-family:var(--font-heading);font-weight:700;font-size:15pt;color:var(--primary-text);line-height:1.2}.lh-tag{font-size:9pt;color:var(--accent);font-weight:600}.lh-addr{font-size:8.5pt;color:var(--muted)}
.lh-right{text-align:right}.doc-title{font-family:var(--font-heading);font-weight:700;font-size:16pt;color:var(--primary-text);letter-spacing:.04em;margin-bottom:4px}
table.meta{border-collapse:collapse;font-size:9pt;margin-left:auto}table.meta th{color:var(--muted);font-weight:400;text-align:right;padding:1px 8px 1px 0}table.meta td{font-weight:600;text-align:right;padding:1px 0}
.muted{color:var(--muted)}.small{font-size:8.5pt}.box-title{font-weight:700;font-size:9pt;text-transform:uppercase;letter-spacing:.05em;color:var(--primary-text);margin-bottom:3px}
.sig-space{height:12mm}.sig-line{border-top:1px solid var(--ink);margin-bottom:2px}.sig-name{font-weight:600}.sig-role{font-size:8.5pt;color:var(--muted)}
`;
const INVOICE_CSS = `${LH_CSS}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}.party{background:var(--surface);border-radius:var(--radius);padding:9px 11px;font-size:9pt;line-height:1.45}
.party-label{font-size:8pt;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:600}.party-name{font-weight:700;font-size:10.5pt}
table.items td{font-size:9pt}.item-name{font-weight:600}
.inv-summary{display:grid;grid-template-columns:1.25fr 1fr;gap:16px;margin-top:4px}.words{font-weight:600;margin-bottom:8px}
table.breakup{border-collapse:collapse;font-size:8.5pt;width:100%}table.breakup th{text-align:left;color:var(--muted);font-weight:600;border-bottom:1px solid var(--border);padding:2px 4px}table.breakup td{padding:2px 4px;border-bottom:1px solid var(--border)}table.breakup .num{text-align:right}
.inv-totals{border:1px solid var(--border);border-radius:var(--radius);padding:6px 10px}.trow{display:flex;justify-content:space-between;padding:3px 0;font-size:9.5pt}
.trow.grand{border-top:2px solid var(--primary);margin-top:4px;padding-top:6px;font-weight:700;font-size:12pt;color:var(--primary-text)}
.inv-pay{display:flex;gap:16px;align-items:flex-start;margin-top:14px;padding:10px;border:1px dashed var(--border);border-radius:var(--radius)}.upi{display:flex;gap:10px;align-items:center}
.inv-pay table.meta{margin-left:0}.inv-pay table.meta th,.inv-pay table.meta td{text-align:left}
.inv-notes{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:12px;font-size:8.5pt}.inv-notes p{margin:0 0 2px}
.inv-sign{width:62mm;margin:16px 0 0 auto;text-align:right}.inv-sign img{height:14mm}
`;

// ── Receipt ──────────────────────────────────────────────────────────────

function receipt(spec, ctx) {
  const seller = spec.seller || {};
  const right = `<div class="doc-title">RECEIPT</div>${meta([['Receipt no.', esc(spec.number)], ['Date', date(spec.date, ctx)]])}`;
  const amt = typeof spec.amount === 'number' ? spec.amount : 0;
  const sig = spec.signature || {};
  const flow = [
    letterhead(spec, ctx, { name: (spec.brand || {}).name || seller.name, address: seller.address, contact: [seller.phone, seller.email].filter(Boolean), right }),
    `<div class="blk keep rc-amount"><div class="muted small">Amount received</div><div class="rc-big">${money(amt, ctx)}</div><div class="words">${esc(amountInWords(amt, { currency: ctx.currency }))}</div></div>`,
    `<dl class="blk keep kv rc-kv">${[['Received from', spec.from], ['Towards', spec.for], ['Payment mode', spec.mode], ['Reference', spec.reference]].filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`,
    `<div class="blk keep inv-sign"><div class="muted small">For ${esc(seller.name || '')}</div>${sig.image ? `<img src="${esc(resolveSrc(sig.image, ctx.baseDir))}" alt=""/>` : '<div class="sig-space"></div>'}<div class="sig-line"></div><div class="sig-name">${esc(sig.name || 'Authorised Signatory')}</div>${sig.role ? `<div class="sig-role">${esc(sig.role)}</div>` : ''}</div>`,
  ].join('\n');
  return { flow, foot: `<span>${esc(seller.name || '')}</span>`, css: `${INVOICE_CSS}.rc-amount{background:var(--primary-soft);border-radius:var(--radius);padding:14px 16px;margin:6px 0 14px}.rc-big{font-family:var(--font-heading);font-weight:700;font-size:26pt;color:var(--primary-text);line-height:1.2}.rc-kv dt{min-width:30%}` };
}

// ── Resume ───────────────────────────────────────────────────────────────

function resume(spec, ctx) {
  const c = spec.contact || {};
  const contact = [['mail', c.email], ['phone', c.phone], ['pin', c.location], ['globe', c.linkedin], ['globe', c.github], ['globe', c.website]].filter(([, v]) => v)
    .map(([ic, v]) => `<span class="ci">${iconSvg(ic, { size: 13, color: 'var(--primary)' })}${esc(String(v).replace(/^https?:\/\//, ''))}</span>`).join('');
  const sec = (title) => `<h2 class="blk keep-next cv-h">${esc(title)}</h2>`;
  const out = [`<header class="blk keep cv-head"><div><h1 class="cv-name">${esc(spec.name)}</h1>${spec.headline ? `<div class="cv-headline">${esc(spec.headline)}</div>` : ''}<div class="cv-contact">${contact}</div></div>${spec.photo ? `<img class="cv-photo" src="${esc(resolveSrc(spec.photo, ctx.baseDir))}" alt=""/>` : ''}</header>`];
  if (spec.summary) out.push(sec('Summary'), paras(spec.summary));
  if (spec.experience?.length) {
    out.push(sec('Experience'));
    for (const j of spec.experience) out.push(`<div class="blk keep job"><div class="job-top"><div><span class="job-role">${esc(j.role)}</span> · <span class="job-co">${esc(j.company)}</span>${j.location ? `<span class="muted">, ${esc(j.location)}</span>` : ''}</div><div class="job-dates">${esc([j.start, j.end].filter(Boolean).join(' – '))}</div></div>${j.points?.length ? `<ul>${j.points.map((p) => `<li>${inline(p)}</li>`).join('')}</ul>` : ''}</div>`);
  }
  if (spec.projects?.length) {
    out.push(sec('Projects'));
    for (const p of spec.projects) out.push(`<div class="blk keep job"><div class="job-top"><div><span class="job-role">${esc(p.name)}</span>${p.link ? ` · <span class="muted">${esc(p.link.replace(/^https?:\/\//, ''))}</span>` : ''}</div></div>${p.description ? `<p>${inline(p.description)}</p>` : ''}</div>`);
  }
  if (spec.education?.length) {
    out.push(sec('Education'));
    for (const e of spec.education) out.push(`<div class="blk keep job"><div class="job-top"><div><span class="job-role">${esc(e.degree)}</span> · <span class="job-co">${esc(e.school)}</span></div><div class="job-dates">${esc(e.year || '')}</div></div>${e.score ? `<div class="muted small">${esc(e.score)}</div>` : ''}</div>`);
  }
  if (spec.skills?.length) out.push(sec('Skills'), `<div class="blk keep chips">${spec.skills.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>`);
  const extra = [['Certifications', spec.certifications], ['Languages', spec.languages]].filter(([, v]) => v?.length);
  if (extra.length) out.push(`<div class="blk keep cv-extra">${extra.map(([t, v]) => `<div><h2 class="cv-h">${t}</h2><p>${v.map(esc).join(' · ')}</p></div>`).join('')}</div>`);
  return {
    flow: out.join('\n'), foot: `<span>${esc(spec.name)}</span>`,
    css: `.muted{color:var(--muted)}.small{font-size:8.5pt}
.cv-head{display:flex;justify-content:space-between;gap:16px;align-items:center;padding-bottom:10px;border-bottom:3px solid var(--primary);margin-bottom:6px}
.cv-name{font-size:24pt;line-height:1.1;margin:0}.cv-headline{font-size:11pt;color:var(--accent);font-weight:600;margin-top:2px}
.cv-contact{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:8.5pt;color:var(--muted);margin-top:6px}.ci{display:inline-flex;align-items:center;gap:4px}
.cv-photo{width:26mm;height:26mm;border-radius:50%;object-fit:cover;border:3px solid var(--primary-soft)}
h2.cv-h{font-size:11pt;text-transform:uppercase;letter-spacing:.08em;margin:12px 0 5px;padding-bottom:2px;border-bottom:1px solid var(--border)}
.job{margin-bottom:8px}.job-top{display:flex;justify-content:space-between;gap:10px;align-items:baseline}.job-role{font-weight:700}.job-co{font-weight:600;color:var(--primary-text)}.job-dates{font-size:9pt;color:var(--muted);white-space:nowrap}
.job ul{margin:3px 0 0}.job li{font-size:9.8pt;margin:1px 0}.job p{margin:2px 0 0;font-size:9.8pt}
.chips{display:flex;flex-wrap:wrap;gap:5px}.chip{background:var(--primary-soft);color:var(--primary-text);border-radius:999px;padding:2px 10px;font-size:9pt;font-weight:600}
.cv-extra{display:grid;grid-template-columns:1fr 1fr;gap:16px}`,
  };
}

// ── Letter ───────────────────────────────────────────────────────────────

function letter(spec, ctx) {
  const from = spec.from || {}, to = spec.to || {}, sig = spec.signature || {};
  const b = spec.brand || {};
  const head = b.name ? letterhead(spec, ctx, { name: b.name, address: b.address || from.address, contact: [b.phone || from.phone, b.email || from.email, b.website].filter(Boolean) })
    : `<header class="blk keep lt-from"><div class="lh-name">${esc(from.name || '')}</div>${from.address ? `<div class="lh-addr">${esc(from.address)}</div>` : ''}<div class="lh-addr">${[from.phone, from.email].filter(Boolean).map(esc).join(' · ')}</div></header>`;
  const out = [head,
    `<div class="blk keep lt-date">${date(spec.date || new Date().toISOString().slice(0, 10), ctx)}</div>`,
    `<div class="blk keep lt-to"><div>To,</div><div class="strong">${esc(to.name || '')}</div>${to.company ? `<div>${esc(to.company)}</div>` : ''}${to.address ? `<div>${lines(to.address)}</div>` : ''}</div>`,
    spec.subject ? `<div class="blk keep lt-subject"><strong>Subject:</strong> ${inline(spec.subject)}</div>` : '',
    `<p class="blk keep-next">${esc(spec.salutation || 'Dear Sir/Madam,')}</p>`,
    paras(spec.body),
    `<div class="blk keep lt-close"><p>${esc(spec.closing || 'Yours sincerely,')}</p>${sig.image ? `<img src="${esc(resolveSrc(sig.image, ctx.baseDir))}" alt=""/>` : '<div class="sig-space"></div>'}<div class="sig-name">${esc(sig.name || from.name || '')}</div>${sig.role ? `<div class="sig-role">${esc(sig.role)}</div>` : ''}</div>`,
  ];
  return { flow: out.join('\n'), foot: `<span>${esc(b.name || from.name || '')}</span>`, css: `${LH_CSS}.lt-from{margin-bottom:14px}.lt-date{text-align:right;margin:6px 0 12px}.lt-to{margin-bottom:12px;line-height:1.45}.strong{font-weight:700}.lt-subject{margin:4px 0 12px}.lt-close{margin-top:14px}.lt-close p{margin-bottom:0}.lt-close img{height:14mm}.page-body p{text-align:justify}` };
}

// ── Report / custom / note ───────────────────────────────────────────────

function sectionsHtml(spec, ctx) {
  const out = [];
  for (const s of spec.sections || []) {
    if (s.heading) out.push(`<h2 class="blk keep-next" id="sec-${out.length}" data-toc-level="1">${inline(s.heading)}</h2>`);
    out.push(renderBlocks(s.blocks, ctx));
  }
  if (spec.blocks) out.push(renderBlocks(spec.blocks, ctx));
  return out.join('\n');
}

function report(spec, ctx) {
  const b = spec.brand || {};
  const cover = spec.cover !== false ? `<section class="blk own-page cover"><div class="cover-band"></div><div class="cover-inner">${b.logo || b.name ? `<div class="cover-brand">${logo(spec, ctx, 40)}<span>${esc(b.name || '')}</span></div>` : ''}<h1 class="cover-title" data-fit data-fit-min="0.5">${esc(spec.title)}</h1>${spec.subtitle ? `<div class="cover-sub">${esc(spec.subtitle)}</div>` : ''}<div class="cover-meta">${[spec.author, spec.date ? date(spec.date, ctx) : ''].filter(Boolean).join(' · ')}</div></div></section>` : `<header class="blk keep rp-head"><h1>${esc(spec.title)}</h1>${spec.subtitle ? `<div class="cover-sub">${esc(spec.subtitle)}</div>` : ''}<div class="muted">${[spec.author, spec.date ? date(spec.date, ctx) : ''].filter(Boolean).join(' · ')}</div></header>`;
  const sections = spec.sections || [];
  const toc = spec.toc ?? sections.length >= 5; // short reports don't need a contents page
  const out = [cover];
  if (toc) out.push('<nav class="blk toc keep" data-toc><h2>Contents</h2><ol></ol></nav>', '<div class="blk pagebreak"></div>');
  if (spec.summary) out.push(`<h2 class="blk keep-next" id="sec-summary" data-toc-level="1">Executive summary</h2>`, `<div class="blk summary">${paras(spec.summary, '')}</div>`);
  out.push(sectionsHtml(spec, ctx));
  return {
    flow: out.join('\n'), head: `<span>${esc(spec.title)}</span><span>${esc(b.name || '')}</span>`, foot: `<span>${esc(spec.author || b.name || '')}</span>`,
    css: `.muted{color:var(--muted)}
.cover{position:relative;height:100%;background:var(--bg)}.cover-band{position:absolute;inset:0 0 auto 0;height:42%;background:linear-gradient(135deg,var(--primary),var(--accent))}
.cover-inner{position:absolute;left:18mm;right:18mm;top:30%;background:var(--bg);border-radius:var(--radius);padding:14mm 12mm;box-shadow:0 10px 30px rgba(15,23,42,.12)}
.cover-brand{display:flex;align-items:center;gap:10px;font-weight:700;color:var(--primary-text);margin-bottom:8mm}.cover-title{font-size:30pt;line-height:1.12;height:34mm;overflow:hidden;margin:0}
.cover-sub{font-size:13pt;color:var(--accent);font-weight:600;margin-top:4mm}.cover-meta{margin-top:10mm;color:var(--muted)}
.rp-head{border-bottom:3px solid var(--primary);padding-bottom:8px;margin-bottom:10px}.rp-head h1{font-size:22pt}
.summary{background:var(--primary-soft);border-radius:var(--radius);padding:10px 14px;margin-bottom:12px}.summary p:last-child{margin:0}
.logo-mark{border-radius:var(--radius);background:var(--primary);color:var(--on-primary);display:flex;align-items:center;justify-content:center;font-family:var(--font-heading);font-weight:700;font-size:13pt}.logo{object-fit:contain}`,
  };
}

function custom(spec, ctx) {
  const header = spec.title ? `<header class="blk keep cu-head"><h1>${esc(spec.title)}</h1>${spec.subtitle ? `<div class="cu-sub">${esc(spec.subtitle)}</div>` : ''}</header>` : '';
  return { flow: header + sectionsHtml(spec, ctx), foot: `<span>${esc(spec.brand?.name || spec.title || '')}</span>`, css: '.cu-head{border-bottom:3px solid var(--primary);padding-bottom:6px;margin-bottom:10px}.cu-head h1{font-size:20pt}.cu-sub{color:var(--muted);font-size:11pt}' };
}

// ── Proposal ─────────────────────────────────────────────────────────────

function proposal(spec, ctx) {
  const b = spec.brand || {}, client = spec.client || {};
  const right = `<div class="doc-title">PROPOSAL</div>${meta([['Date', date(spec.date, ctx)], ['Valid until', date(spec.valid_until, ctx)]])}`;
  const out = [letterhead(spec, ctx, { right }), `<header class="blk keep pr-title"><h1>${esc(spec.title)}</h1><div class="muted">Prepared for <strong>${esc(client.name || '')}</strong>${client.contact ? ` · ${esc(client.contact)}` : ''}</div></header>`];
  if (spec.summary) out.push('<h2 class="blk keep-next">Summary</h2>', paras(spec.summary));
  out.push(sectionsHtml(spec, ctx));
  if (spec.timeline?.length) out.push('<h2 class="blk keep-next">Timeline</h2>', `<div class="blk keep tl">${spec.timeline.map((t) => `<div class="tl-item"><div class="tl-label">${esc(t.label)}</div><div>${inline(t.text)}</div></div>`).join('')}</div>`);
  if (spec.pricing?.length) {
    const rows = spec.pricing.map((p) => { const q = typeof p.qty === 'number' ? p.qty : 1; return [p.name, q, p.rate, round2(q * (p.rate || 0))]; });
    const sub = round2(rows.reduce((a, r) => a + r[3], 0));
    const gst = typeof spec.gst === 'number' ? round2((sub * spec.gst) / 100) : 0;
    out.push('<h2 class="blk keep-next">Pricing</h2>', renderTable({ columns: ['Item', 'Qty', 'Rate', 'Amount'], rows, money: ['Rate', 'Amount'] }, ctx));
    out.push(`<div class="blk keep inv-totals pr-tot"><div class="trow"><span>Subtotal</span><span>${money(sub, ctx)}</span></div>${gst ? `<div class="trow"><span>GST ${spec.gst}%</span><span>${money(gst, ctx)}</span></div>` : ''}<div class="trow grand"><span>Total</span><span>${money(sub + gst, ctx)}</span></div></div>`);
  }
  out.push(`<div class="blk keep pr-sign"><div><div class="sig-space"></div><div class="sig-line"></div><div class="sig-name">${esc(spec.signature?.name || b.name || '')}</div><div class="sig-role">${esc(spec.signature?.role || `For ${b.name || ''}`)}</div></div><div><div class="sig-space"></div><div class="sig-line"></div><div class="sig-name">Accepted by</div><div class="sig-role">${esc(client.name || '')}</div></div></div>`);
  return { flow: out.join('\n'), foot: `<span>${esc(b.name || '')} · Proposal for ${esc(client.name || '')}</span>`, css: `${INVOICE_CSS}.pr-title{margin:4px 0 10px}.pr-title h1{font-size:20pt}.tl{border-left:3px solid var(--primary);padding-left:12px;margin:4px 0 12px}.tl-item{margin-bottom:6px}.tl-label{font-weight:700;color:var(--primary-text)}.pr-tot{width:60%;margin:0 0 12px auto}.pr-sign{display:grid;grid-template-columns:1fr 1fr;gap:30mm;margin-top:16mm}` };
}

// ── Certificate ──────────────────────────────────────────────────────────

function certificate(spec, ctx) {
  const b = spec.brand || {};
  const sigs = (spec.signatures || []).slice(0, 3);
  const flow = `<section class="blk own-page cert"><div class="cert-frame"><div class="cert-inner">
${b.logo || b.name || spec.issuer ? `<div class="cert-org">${b.logo ? `<img src="${esc(resolveSrc(b.logo, ctx.baseDir))}" alt=""/>` : ''}<span>${esc(spec.issuer || b.name || '')}</span></div>` : ''}
<div class="cert-heading" data-fit data-fit-min="0.5">${esc(spec.heading || 'Certificate of Achievement')}</div>
<div class="cert-pre">This certificate is proudly presented to</div>
<div class="cert-name" data-fit data-fit-min="0.4">${esc(spec.recipient)}</div>
<div class="cert-rule"></div>
<div class="cert-text" data-fit data-fit-min="0.6">${inline(spec.achievement)}</div>
<div class="cert-foot"><div class="cert-meta">${spec.date ? `<div><span>Date</span>${date(spec.date, ctx)}</div>` : ''}${spec.id ? `<div><span>Certificate no.</span>${esc(spec.id)}</div>` : ''}</div>
<div class="cert-sigs">${sigs.map((s) => `<div class="cert-sig">${s.image ? `<img src="${esc(resolveSrc(s.image, ctx.baseDir))}" alt=""/>` : '<div class="sig-space"></div>'}<div class="sig-line"></div><div class="sig-name">${esc(s.name)}</div>${s.role ? `<div class="sig-role">${esc(s.role)}</div>` : ''}</div>`).join('')}</div></div>
</div></div><div class="cert-seal">${iconSvg('award', { size: 64, color: 'var(--on-primary)', stroke: 1.6 })}</div></section>`;
  return {
    flow, foot: '',
    css: `.cert{position:relative;height:100%;background:var(--bg);padding:9mm}
.cert-frame{height:100%;border:2.5mm solid var(--primary);padding:2.5mm;border-radius:2mm}
.cert-inner{height:100%;border:.6mm solid var(--accent);display:flex;flex-direction:column;align-items:center;text-align:center;padding:10mm 18mm 8mm;background:radial-gradient(circle at 50% 40%,var(--bg) 55%,var(--primary-soft))}
.cert-org{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--primary-text);font-size:11pt}.cert-org img{height:14mm}
.cert-heading{font-family:var(--font-serif);font-size:34pt;color:var(--primary-text);margin-top:7mm;line-height:1.15;height:17mm;width:100%;overflow:hidden}
.cert-pre{margin-top:5mm;color:var(--muted);font-size:12pt;letter-spacing:.04em}
.cert-name{font-family:var(--font-serif);font-size:40pt;color:var(--ink);margin-top:3mm;line-height:1.2;height:20mm;width:100%;overflow:hidden;white-space:nowrap}
.cert-rule{width:45%;height:.5mm;background:linear-gradient(90deg,transparent,var(--accent),transparent);margin:3mm 0}
.cert-text{font-size:13pt;max-width:78%;height:16mm;overflow:hidden;line-height:1.4}
.cert-foot{margin-top:auto;width:100%;display:flex;justify-content:space-between;align-items:flex-end;gap:10mm}
.cert-meta{text-align:left;font-size:10pt}.cert-meta div{margin-top:2px}.cert-meta span{display:block;color:var(--muted);font-size:8pt;text-transform:uppercase;letter-spacing:.06em}
.cert-sigs{display:flex;gap:12mm}.cert-sig{width:48mm;text-align:center}.cert-sig img{height:12mm}.sig-space{height:12mm}.sig-line{border-top:1px solid var(--ink);margin-bottom:2px}.sig-name{font-weight:600}.sig-role{font-size:9pt;color:var(--muted)}
.cert-seal{position:absolute;right:20mm;top:20mm;width:30mm;height:30mm;border-radius:50%;background:var(--primary);display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2mm var(--accent-soft)}`,
  };
}

// ── Meeting notes ────────────────────────────────────────────────────────

function meetingNotes(spec, ctx) {
  const out = [`<header class="blk keep cu-head"><h1>${esc(spec.title)}</h1><div class="cu-sub">${date(spec.date, ctx)}</div></header>`];
  if (spec.attendees?.length) out.push('<h2 class="blk keep-next">Attendees</h2>', `<div class="blk keep chips">${spec.attendees.map((a) => `<span class="chip">${esc(a)}</span>`).join('')}</div>`);
  if (spec.agenda?.length) out.push('<h2 class="blk keep-next">Agenda</h2>', renderBlocks([{ type: 'numbered', items: spec.agenda }], ctx));
  if (spec.notes) out.push('<h2 class="blk keep-next">Discussion</h2>', paras(spec.notes));
  if (spec.decisions?.length) out.push('<h2 class="blk keep-next">Decisions</h2>', renderBlocks([{ type: 'bullets', items: spec.decisions }], ctx));
  if (spec.actions?.length) out.push('<h2 class="blk keep-next">Action items</h2>', renderTable({ columns: ['Task', 'Owner', 'Due'], rows: spec.actions.map((a) => [a.task, a.owner || '', a.due ? formatDate(a.due, { locale: ctx.locale }) : '']) }, ctx));
  return { flow: out.join('\n'), foot: `<span>${esc(spec.title)}</span>`, css: '.cu-head{border-bottom:3px solid var(--primary);padding-bottom:6px;margin-bottom:10px}.cu-head h1{font-size:20pt}.cu-sub{color:var(--muted)}.chips{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px}.chip{background:var(--primary-soft);color:var(--primary-text);border-radius:999px;padding:2px 10px;font-size:9pt;font-weight:600}' };
}

const DOCS = { invoice, quotation: invoice, receipt, resume, letter, report, proposal, certificate, 'meeting-notes': meetingNotes, custom, note: custom };

/** Render a document spec → { flow, head, foot, css }. */
export function renderDocument(spec, ctx) {
  const fn = DOCS[spec.template] || custom;
  return fn(spec, ctx);
}
