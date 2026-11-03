// Headless Chrome session: open a built page from disk, wait for layout, capture.
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { findChrome } from '../deps/locate.mjs';

export class UserError extends Error {
  constructor(message, fix, details) { super(message); this.fix = fix; this.details = details; }
}

export async function launch() {
  const executablePath = findChrome();
  if (!executablePath) throw new UserError('Chrome or Chromium was not found (needed for PDF and images).', 'run doc_doctor with install=true (or: opscode-doc doctor --install), or set OPSCODE_DOC_CHROME');
  const browser = await chromium.launch({
    executablePath, headless: true,
    args: ['--force-color-profile=srgb', '--hide-scrollbars', '--disable-gpu', '--font-render-hinting=none', '--allow-file-access-from-files', '--disable-web-security'],
  });
  return browser;
}

/** Open an HTML file and wait for the runtime (window.__doc.ready). */
export async function openBuilt(browser, htmlFile, { width, height }) {
  const page = await browser.newPage({ viewport: { width: Math.ceil(width), height: Math.ceil(height) }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__doc && window.__doc.ready, null, { timeout: 60000 });
  const doc = await page.evaluate(() => ({ pages: window.__doc.pages, issues: window.__doc.issues }));
  if (errors.length) doc.issues.push({ severity: 'error', where: 'engine', problem: `page script error: ${errors[0]}`, fix: 'report this as an engine bug with the spec' });
  const cdp = await page.context().newCDPSession(page);
  return {
    page, doc,
    /** Boxes of every .page (documents) or the .canvas (images), in CSS px. */
    async boxes(selector) {
      return page.evaluate((sel) => [...document.querySelectorAll(sel)].map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height }; }), selector);
    },
    async shot(box, { format = 'png', quality, scale = 1 } = {}) {
      const { data } = await cdp.send('Page.captureScreenshot', { format, quality: format === 'png' ? undefined : quality ?? 90, captureBeyondViewport: true, clip: { ...box, scale } });
      return Buffer.from(data, 'base64');
    },
  };
}
