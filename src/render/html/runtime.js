// In-page runtime (plain browser JS, inlined into every page).
// 1. waits for fonts/images  2. fits [data-fit] text  3. paginates #flow into .page
// 4. fills page numbers and the table of contents  5. measures problems → window.__doc
(() => {
  const issues = [];
  const doc = (window.__doc = { ready: false, pages: 0, issues });
  const issue = (severity, where, problem, fix) => issues.push({ severity, where, problem, fix });
  const label = (el) => el.dataset.path || (el.className && String(el.className).split(' ').filter((c) => c !== 'blk')[0]) || el.tagName.toLowerCase();

  // ── Text fitting ──────────────────────────────────────────────────────
  function fit(el) {
    const min = parseFloat(el.dataset.fitMin || '0.35');
    const base = parseFloat(getComputedStyle(el).fontSize);
    // Tight line-heights let glyphs poke out of their line boxes (up to ~20% of the font size)
    // even when the text fits; a real overflow is at least one whole line (≈ font size).
    let size = base, guard = 0;
    const over = () => el.scrollHeight - el.clientHeight > Math.max(2, size * 0.3) || el.scrollWidth - el.clientWidth > 2;
    while (over() && size > base * min && guard++ < 80) { size *= 0.95; el.style.fontSize = `${size}px`; }
    if (over()) issue('error', label(el), 'text does not fit even at the smallest size', 'shorten this text');
    else if (size < base * 0.7) issue('warning', label(el), `text was shrunk to ${Math.round((size / base) * 100)}% to fit`, 'shorter text would look better');
  }
  const fitAll = (root) => root.querySelectorAll('[data-fit]').forEach(fit);

  // ── Pagination ────────────────────────────────────────────────────────
  function paginate() {
    const flow = document.getElementById('flow');
    const tpl = document.getElementById('page-tpl');
    const pagesEl = document.getElementById('pages');
    if (!flow || !tpl || !pagesEl) return;
    let page, body, fresh;
    const newPage = () => {
      page = tpl.content.firstElementChild.cloneNode(true);
      pagesEl.appendChild(page);
      body = page.querySelector('.page-body');
      fresh = true;
    };
    const overflows = () => body.scrollHeight > body.clientHeight + 0.5;
    const has = (el, c) => el.classList && el.classList.contains(c);

    function splitRows(el) {
      const tbody = el.tBodies[0];
      if (!tbody || tbody.rows.length < 2) return undefined;
      const first = el.cloneNode(false);
      if (el.caption) first.appendChild(el.caption.cloneNode(true));
      if (el.tHead) first.appendChild(el.tHead.cloneNode(true));
      const fb = document.createElement('tbody');
      first.appendChild(fb);
      body.appendChild(first);
      let moved = 0;
      while (tbody.rows.length > 1) {
        fb.appendChild(tbody.rows[0]);
        if (overflows()) { tbody.insertBefore(fb.lastElementChild, tbody.firstChild); break; }
        moved++;
      }
      if (!moved) { body.removeChild(first); return undefined; }
      if (el.caption) el.caption.remove();
      el.classList.add('cont');
      return el;
    }
    function splitItems(el) {
      const items = [...el.children];
      if (items.length < 2) return undefined;
      const first = el.cloneNode(false);
      body.appendChild(first);
      let moved = 0;
      for (const li of items) {
        first.appendChild(li);
        if (overflows()) { el.insertBefore(li, el.firstChild); break; }
        moved++;
        if (moved === items.length - 1) break;
      }
      if (!moved) { body.removeChild(first); return undefined; }
      if (el.tagName === 'OL') el.start = (first.start || 1) + moved;
      el.classList.add('cont');
      return el;
    }
    function splitText(el) {
      // Word boundaries across text nodes, so inline markup survives the split.
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const bounds = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const re = /\s+/g; let m;
        while ((m = re.exec(n.data))) bounds.push([n, m.index]);
      }
      if (bounds.length < 2) return undefined;
      const first = el.cloneNode(false);
      body.appendChild(first);
      const prefix = (k) => { const r = document.createRange(); r.setStart(el, 0); r.setEnd(bounds[k][0], bounds[k][1]); return r; };
      let lo = 0, hi = bounds.length - 1, best = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        first.replaceChildren(prefix(mid).cloneContents());
        if (overflows()) hi = mid - 1; else { best = mid; lo = mid + 1; }
      }
      if (best < 0 || best < 3) { body.removeChild(first); return undefined; }
      first.replaceChildren(prefix(best).cloneContents());
      prefix(best).deleteContents();
      el.classList.add('cont');
      return el;
    }

    function place(el) {
      if (has(el, 'pagebreak')) { if (!fresh) newPage(); return null; }
      if (has(el, 'own-page')) {
        if (!fresh) newPage();
        page.classList.add('cover-page');
        body.appendChild(el);
        newPage();
        return null;
      }
      body.appendChild(el);
      if (!overflows()) { if (!has(el, 'keep-next')) fresh = false; return null; }
      body.removeChild(el);
      const rest = has(el, 'split-rows') ? splitRows(el) : has(el, 'split-items') ? splitItems(el) : has(el, 'split-text') ? splitText(el) : undefined;
      if (rest !== undefined) { const carry = takeKeepNext(true); newPage(); carry.forEach((c) => body.appendChild(c)); return rest; }
      if (fresh) {
        body.appendChild(el);
        fresh = false;
        issue('error', label(el), 'this block is taller than a page and was cut off', 'make it smaller (fewer rows/points, smaller image) or split it into two blocks');
        return null;
      }
      const carry = takeKeepNext(false);
      newPage();
      carry.forEach((c) => body.appendChild(c));
      return el;
    }
    // Headings stay with the block after them.
    function takeKeepNext(afterSplit) {
      if (afterSplit) return [];
      const carry = [];
      while (body.lastElementChild && has(body.lastElementChild, 'keep-next') && body.children.length > 1) carry.unshift(body.removeChild(body.lastElementChild));
      return carry;
    }

    newPage();
    for (const el of [...flow.children]) { let pending = el, guard = 0; while (pending && guard++ < 500) pending = place(pending); }
    flow.remove();
    // Drop a trailing empty page.
    const pages = [...pagesEl.querySelectorAll('.page')];
    const last = pages[pages.length - 1];
    if (pages.length > 1 && !last.querySelector('.page-body').children.length) last.remove();
  }

  function numberPages() {
    const pages = [...document.querySelectorAll('#pages .page')];
    const numbered = pages.filter((p) => !p.classList.contains('cover-page'));
    numbered.forEach((p, i) => { const pn = p.querySelector('.pn'); if (pn) pn.textContent = numbered.length > 1 ? `Page ${i + 1} of ${numbered.length}` : ''; });
    doc.pages = pages.length;
    // Table of contents: page numbers as printed (cover pages are not counted).
    document.querySelectorAll('[data-toc] li[data-target]').forEach((li) => {
      const h = document.getElementById(li.dataset.target);
      const p = h && h.closest('.page');
      const n = p ? numbered.indexOf(p) + 1 : 0;
      const span = li.querySelector('.toc-page');
      if (span) span.textContent = n > 0 ? String(n) : '';
    });
  }
  function buildToc() {
    const navs = document.querySelectorAll('[data-toc]');
    if (!navs.length) return;
    const heads = [...document.querySelectorAll('#flow [data-toc-level]')].filter((h) => +h.dataset.tocLevel <= 2);
    navs.forEach((nav) => {
      const ol = nav.querySelector('ol');
      ol.innerHTML = heads.map((h) => `<li class="lvl${h.dataset.tocLevel}" data-target="${h.id}"><span class="toc-text">${h.textContent}</span><span class="toc-dots"></span><span class="toc-page"></span></li>`).join('');
    });
  }

  // ── Checks ────────────────────────────────────────────────────────────
  function check() {
    document.querySelectorAll('img').forEach((img) => {
      if (!img.complete || img.naturalWidth === 0) issue('error', img.closest('[data-path]')?.dataset.path || 'image', `image could not be loaded: ${decodeURI(img.getAttribute('src') || '').replace(/^file:\/\//, '').slice(0, 120)}`, 'check the path or URL, or remove the image');
    });
    document.fonts.forEach((f) => { if (f.status === 'error') issue('warning', 'fonts', `font ${f.family} could not be loaded; a fallback font was used`, 'reinstall the agent (fonts folder missing)'); });
    const pageEls = [...document.querySelectorAll('#pages .page')];
    const isHead = (el) => /^H[1-6]$/.test(el.tagName);
    document.querySelectorAll('.page-body').forEach((b, i) => {
      const box = b.getBoundingClientRect();
      [...b.children].forEach((el) => {
        if (el.getBoundingClientRect().width <= box.width + 2) return;
        if (el.tagName === 'TABLE') {
          const cols = el.tHead?.rows[0]?.cells.length || el.rows[0]?.cells.length || 0;
          issue('warning', label(el), `table with ${cols} columns is wider than the page on page ${i + 1}`, cols > 7 ? 'set page.orientation to "landscape", add "compact": true, or split it into two tables' : 'shorten the longest cell texts or add "compact": true');
        } else issue('warning', label(el), `wider than the page on page ${i + 1}`, 'use a smaller width or shorter text');
      });
      const kids = [...b.children].filter((el) => !el.classList.contains('spacer'));
      const p = b.closest('.page');
      if (!p.classList.contains('cover-page') && kids.length && kids.every(isHead)) issue('warning', `page ${i + 1}`, 'page has only a heading', 'remove the pagebreak after this heading, or add content under it');
      // A heading as the last thing on a page (its content starts on the next page).
      const last = kids[kids.length - 1];
      if (last && isHead(last) && i < pageEls.length - 1 && kids.length > 1) issue('warning', `page ${i + 1}`, `heading "${last.textContent.trim().slice(0, 40)}" is alone at the bottom of the page`, 'add "pagebreak" before it, or shorten the content above');
      if (!p.classList.contains('cover-page') && b.innerText.trim().length < 40 && !b.querySelector('img,svg,table') && document.querySelectorAll('#pages .page').length > 1) issue('warning', `page ${i + 1}`, 'page is almost empty', 'remove a pagebreak or move content');
    });
    // Slides: every element must stay inside its slide.
    document.querySelectorAll('.slide').forEach((sl, i) => {
      const sb = sl.getBoundingClientRect();
      sl.querySelectorAll('.el.txt, .el.bl, .el.tblw, .el.chart').forEach((el) => { // decorations may bleed off the edge
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > sb.right + 2 || r.bottom > sb.bottom + 2)) issue('error', el.dataset.path || `slides[${i}]`, `goes outside slide ${i + 1}`, 'shorten this text or use fewer items');
      });
    });
    const canvas = document.querySelector('.canvas');
    if (canvas) {
      const cb = canvas.getBoundingClientRect();
      canvas.querySelectorAll('[data-path]').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > cb.right + 2 || r.bottom > cb.bottom + 2 || r.left < cb.left - 2 || r.top < cb.top - 2)) { issue('error', el.dataset.path, 'goes outside the image', 'shorten this text'); return; }
        // Squeezed by the layout: the text is there but (partly) hidden inside its own box.
        if (el.hasAttribute('data-fit') || !el.textContent.trim()) return;
        const fs = parseFloat(getComputedStyle(el).fontSize) || 16;
        if (el.scrollHeight - el.clientHeight > Math.max(4, fs * 0.5) && getComputedStyle(el).overflow !== 'visible') issue('error', el.dataset.path, r.height < fs ? 'has no room and is not shown' : 'is cut off (not enough room)', 'shorten this text or the headline, or remove a field');
      });
    }
  }

  async function run() {
    try {
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
      fitAll(document);
      buildToc();
      paginate();
      const pagesEl = document.getElementById('pages');
      if (pagesEl) fitAll(pagesEl); // covers/certificates are only laid out once paginated
      numberPages();
      check();
    } catch (e) {
      issue('error', 'engine', `layout failed: ${e && e.message}`, 'report this as an engine bug with the spec');
    }
    doc.ready = true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
