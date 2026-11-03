import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'opscode-doc.mjs');
const run = (args, opts = {}) => {
  try { return { code: 0, out: execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8', ...opts }) }; }
  catch (e) { return { code: e.status, out: e.stdout }; }
};
const lastJson = (out) => JSON.parse(out.trim().split('\n').pop());

test('the last stdout line is always JSON', () => {
  for (const args of [['help'], ['templates'], ['templates', 'invoice'], ['tools'], ['nonsense']]) {
    const r = run(args);
    assert.equal(typeof lastJson(r.out).ok, 'boolean', args.join(' '));
  }
});

test('validate exit codes', () => {
  assert.equal(run(['validate', path.join(ROOT, 'examples', 'invoice.json')]).code, 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-'));
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{ "template": "invoice", // comment\n "items": [], }');
  const r = run(['validate', bad]);
  assert.equal(r.code, 2);
  const j = lastJson(r.out);
  assert.ok(j.errors.length >= 3); // seller, buyer, items (number and date have defaults)
});

test('init + tool bridge as the Opscode app calls it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docstudio-'));
  assert.equal(lastJson(run(['init', 'resume', path.join(dir, 'cv.doc.json')]).out).ok, true);
  const b64 = Buffer.from(JSON.stringify({ spec: 'cv.doc.json' })).toString('base64');
  const j = lastJson(run(['tool', 'doc_validate', '--b64', b64, '--cwd', dir, '--quiet', '--image-path']).out);
  assert.equal(j.ok, true);
  assert.match(j.text, /^OK: resume \(document\) → pdf, docx/);
  const t = lastJson(run(['tool', 'doc_templates', '--b64', Buffer.from(JSON.stringify({ template: 'cv' })).toString('base64')]).out);
  assert.match(t.text, /Template "resume"/);
  assert.match(t.text, /"name": "Priya Nair"/);
  const missing = lastJson(run(['tool', 'doc_read', '--b64', Buffer.from(JSON.stringify({ path: 'nope.docx' })).toString('base64'), '--cwd', dir]).out);
  assert.equal(missing.ok, false);
  assert.match(missing.text, /File not found/);
});

test('agent-manifest lists only working tools', () => {
  const j = lastJson(run(['agent-manifest']).out);
  assert.equal(j.manifest.id, 'doc-studio');
  assert.deepEqual(j.manifest.package.tools.map((t) => t.name), ['doc_templates', 'doc_validate', 'doc_preview', 'doc_render', 'doc_read', 'doc_convert', 'doc_capture']);
  assert.ok(['doc_read', 'doc_convert', 'doc_capture'].every((t) => j.manifest.allowedTools.includes(t)));
  assert.equal(j.manifest.package.entry, 'bin/opscode-doc.mjs');
});
