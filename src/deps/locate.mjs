// Find Chrome (required for PDF/images) and optional tools (LibreOffice, poppler).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const HOME_DIR = process.env.OPSCODE_DOC_HOME || path.join(os.homedir(), '.opscode', 'agents', 'doc-studio');

const which = (cmd) => {
  try { return execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/)[0].trim() || null; }
  catch { return null; }
};
const exists = (p) => (p && fs.existsSync(p) ? p : null);

function walk(dir, re, depth = 0) {
  if (depth > 6) return null;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && re.test(e.name)) return path.join(dir, e.name);
  for (const e of entries) if (e.isDirectory()) { const r = walk(path.join(dir, e.name), re, depth + 1); if (r) return r; }
  return null;
}

export function findChrome() {
  if (exists(process.env.OPSCODE_DOC_CHROME)) return process.env.OPSCODE_DOC_CHROME;
  // Our own download, then Video Studio's (shared machine), then Playwright's cache.
  for (const own of [path.join(HOME_DIR, 'browsers'), path.join(os.homedir(), '.opscode', 'agents', 'video-studio', 'browsers')]) {
    if (fs.existsSync(own)) { const hit = walk(own, /^(chrome-headless-shell|chrome|chrome\.exe|chrome-headless-shell\.exe)$/); if (hit) return hit; }
  }
  const pwCache = process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Caches/ms-playwright')
    : process.platform === 'win32' ? path.join(os.homedir(), 'AppData/Local/ms-playwright') : path.join(os.homedir(), '.cache/ms-playwright');
  if (fs.existsSync(pwCache)) { const hit = walk(pwCache, /^(chrome|headless_shell|chrome-headless-shell|chrome\.exe)$/); if (hit) return hit; }
  const candidates = {
    linux: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map(which),
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    win32: [
      path.join(process.env.PROGRAMFILES || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
      path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
    ],
  }[process.platform] || [];
  for (const c of candidates) if (exists(c)) return c;
  return null;
}

/** Optional helpers: never required, used for exact Office → PDF conversion and faster PDF reading. */
export function findOptional() {
  const office = which('soffice') || which('libreoffice')
    || exists('/Applications/LibreOffice.app/Contents/MacOS/soffice')
    || exists(path.join(process.env.PROGRAMFILES || 'C:/Program Files', 'LibreOffice/program/soffice.exe'));
  return { libreoffice: office || null, pdftotext: which('pdftotext'), pdftoppm: which('pdftoppm'), pdfinfo: which('pdfinfo') };
}
