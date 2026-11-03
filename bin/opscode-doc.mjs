#!/usr/bin/env node
// opscode-doc CLI. The LAST line of stdout is always one JSON result object, so the
// Opscode app (and scripts) can parse results reliably.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTool, TOOL_DEFS, ALL_TOOLS } from '../src/tools.mjs';
import { validateFile, loadSpec } from '../src/schema/validate.mjs';
import { normalizeSpec } from '../src/schema/normalize.mjs';
import { catalogDoc, templateDoc, resolveTemplate, loadExample } from '../src/docs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const cmd = argv[0];
const flags = {};
const pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) { const [k, v] = a.slice(2).split('='); flags[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true); }
  else pos.push(a);
}
const done = (obj, code = 0) => { process.stdout.write(JSON.stringify(obj) + '\n'); process.exit(code); };

const HELP = `opscode-doc — one JSON spec to PDF, Word, Excel, PowerPoint, images and text

  doctor [--install]              check / install Chrome; report optional LibreOffice
  templates [name]                list templates, or one template's fields + example
  init <template> [file.json]     write the template's example spec to start from
  validate <spec.json>            validate, with fix hints
  normalize <spec.json>           print the cleaned-up spec the engine will use
  tool <name> --b64 <params>      generic bridge used by the Opscode app (--cwd, --image-path)
  tools                           tool definitions (JSON)
  agent-manifest                  manifest + tools for the Opscode app

  render <spec.json> [--output pdf,png] [--out path]   build the files
  preview <spec.json> [--real]    lay out, report problems, write a contact sheet
                                  (--real: open the Word/PowerPoint/Excel files in LibreOffice)

  Reading, converting, template filling and web capture are agent tools:
  opscode-doc tool doc_read '{"path":"budget.xlsx"}'
  opscode-doc tool doc_convert '{"input":"a.pdf,b.pdf","to":"pdf","page_numbers":true}'
  opscode-doc tool doc_capture '{"url":"https://example.com","out":"page.png"}'`;

async function main() {
  try {
    switch (cmd) {
      case 'templates': {
        const t = pos[0] ? resolveTemplate(pos[0]) : null;
        if (pos[0] && !t) return done({ ok: false, error: `no template like "${pos[0]}"`, fix: 'run opscode-doc templates' }, 1);
        if (flags.json) return done({ ok: true, template: t, example: t ? loadExample(t) : null });
        process.stdout.write((t ? templateDoc(t) : catalogDoc()) + '\n');
        return done({ ok: true });
      }
      case 'init': {
        const t = resolveTemplate(pos[0]);
        if (!t) return done({ ok: false, error: `no template like "${pos[0] ?? ''}"`, fix: 'run opscode-doc templates' }, 1);
        const ex = loadExample(t);
        if (!ex) return done({ ok: false, error: `template "${t}" has no example yet`, fix: 'see opscode-doc templates ' + t }, 1);
        const file = path.resolve(pos[1] || `${t}.doc.json`);
        if (fs.existsSync(file) && !flags.force) return done({ ok: false, error: `${file} exists`, fix: 'use --force to overwrite' }, 1);
        fs.writeFileSync(file, JSON.stringify(ex, null, 2) + '\n');
        return done({ ok: true, spec: file, template: t });
      }
      case 'validate': {
        if (!pos[0]) return done({ ok: false, error: 'no spec file given', fix: 'opscode-doc validate <spec.json>' }, 1);
        const r = validateFile(pos[0]);
        return done({ ok: r.ok, template: r.spec?.template, kind: r.spec?.kind, output: r.spec?.output, errors: r.errors, warnings: r.warnings }, r.ok ? 0 : 2);
      }
      case 'normalize': {
        const warnings = [];
        const spec = normalizeSpec(loadSpec(pos[0]), warnings);
        if (!flags.quiet) process.stdout.write(JSON.stringify(spec, null, 2) + '\n');
        return done({ ok: true, warnings });
      }
      case 'render':
      case 'preview': {
        if (!pos[0]) return done({ ok: false, error: 'no spec file given', fix: `opscode-doc ${cmd} <spec.json>` }, 1);
        const r = await runTool(cmd === 'render' ? 'doc_render' : 'doc_preview', { spec: pos[0], output: flags.output, out: flags.out, real: flags.real === true || flags.real === 'true' }, { cwd: process.cwd() });
        if (!flags.quiet) process.stdout.write(r.text + '\n');
        return done({ ok: r.ok, files: r.files, contactSheet: r.imageFile, ...r.data }, r.ok ? 0 : 2);
      }
      case 'tools':
        return done({ ok: true, tools: TOOL_DEFS, upcoming: ALL_TOOLS.filter((t) => !t.ready).map((t) => t.name) });
      case 'agent-manifest': {
        // Read by the Opscode app after install: manifest + tool definitions + entry point.
        const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'agent', 'manifest.json'), 'utf8'));
        const ready = new Set(TOOL_DEFS.map((t) => t.name));
        manifest.allowedTools = manifest.allowedTools.filter((t) => !t.startsWith('doc_') || ready.has(t));
        return done({ ok: true, manifest: { ...manifest, package: { installDir: ROOT, entry: 'bin/opscode-doc.mjs', runtime: 'node', nodePath: process.execPath, tools: TOOL_DEFS } } });
      }
      case 'doctor': {
        const r = await runTool('doc_doctor', { install: !!flags.install });
        if (!flags.quiet) process.stdout.write(r.text + '\n');
        return done({ ok: r.ok, ...r.data }, r.ok ? 0 : 1);
      }
      case 'tool': {
        const name = pos[0];
        let params = {};
        const raw = pos[1] ?? flags.params;
        if (flags.b64) params = JSON.parse(Buffer.from(String(flags.b64), 'base64').toString('utf8'));
        else if (raw) params = raw.startsWith('@') ? JSON.parse(fs.readFileSync(raw.slice(1), 'utf8')) : JSON.parse(raw);
        const r = await runTool(name, params, { cwd: flags.cwd || process.cwd() });
        // --image-path: images as file paths, so hosts with output limits (the app keeps 64 KB) get a small line.
        if (flags['image-path']) return done({ ok: r.ok, text: r.text, imageFile: r.imageFile, files: r.files, data: r.data });
        return done({ ok: r.ok, text: r.text, image: r.image, files: r.files, data: r.data });
      }
      case undefined: case 'help': case '--help': case '-h':
        process.stdout.write(HELP + '\n');
        return done({ ok: true, root: ROOT });
      default:
        return done({ ok: false, error: `unknown command "${cmd}"`, fix: 'run opscode-doc help' }, 1);
    }
  } catch (e) {
    return done({ ok: false, error: e.message, fix: e.fix }, 1);
  }
}
main();
