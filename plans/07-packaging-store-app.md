# 07 — Packaging, Agent Store and app integration

## 1. Repository layout (mirrors opscode-video-studio)

```
opscode-doc-studio/
  agent/manifest.json        id doc-studio, name "Document Studio Agent", 📄, category docs, prompt, allowedTools
  bin/opscode-doc.mjs        CLI: doctor, templates, tools, agent-manifest, validate, preview, render, read, convert, tool <name>
  src/
    schema/   spec.mjs, normalize.mjs, validate.mjs
    templates/ <one file per template>: fields, example, defaults, business logic (invoice.mjs, resume.mjs …)
    themes/   tokens.mjs (palette, fonts, sizes) → css.mjs / docx-styles.mjs / pptx-master.mjs / xlsx-styles.mjs
    layout/   locale.mjs (₹, lakh/crore, words, dates, GST), measure.mjs, paginate.mjs
    render/   html.mjs (+ page runtime), pdf.mjs, image.mjs, docx.mjs, xlsx.mjs, pptx.mjs, text.mjs, chart-svg.mjs
    qa/       checks.mjs, contact-sheet.mjs
    read/     xlsx.mjs, csv.mjs, docx.mjs, pptx.mjs, pdf.mjs
    convert/  index.mjs
    deps/     locate.mjs, doctor.mjs (shared design with Video Studio: find/install Chrome)
    tools.mjs, docs.mjs
  vendor/engine.mjs          esbuild bundle of docx + exceljs + pptxgenjs + pdf-lib (+ pdfjs-dist later)
  fonts/                     OFL fonts (from Video Studio) + licences
  examples/                  one spec per template (also used as doc_templates examples and test fixtures)
  test/                      node --test
  plans/                     these files
```

## 2. Size budget

| Part | Size |
|---|---|
| `vendor/engine.mjs` (4 libraries, minified) | 2.1 MB (measured) |
| `pdfjs-dist` legacy build for reading/rasterising PDFs | ≈3 MB (to measure in phase 5) |
| `playwright-core` (only runtime npm dependency) | 14 MB (measured) |
| fonts + templates + code | ≈1.5 MB |
| **Total installed** | **≈20 MB** (same as Video Studio; the unbundled libraries would be 122 MB) |

Bundling happens at release time (`npm run build:vendor`), and the bundle is committed to the release tag, so `npm install --omit=dev` on the user's machine only fetches `playwright-core`.

## 3. Release and Store entry

- New GitHub repo `opscode-doc-studio`, tag `v0.1.0`; the app downloads the tag archive (same flow as Video Studio, verified working).
- `src/models/agentStoreCatalog.ts`: add to `DOWNLOADABLE_AGENTS`:
  `{ id: 'doc-studio', name: 'Document Studio Agent', icon: '📄', category: 'docs', downloadSize: '~20 MB', package: { runtime: 'node', entry: 'bin/opscode-doc.mjs', tarball: '…/archive/refs/tags/v0.1.0.tar.gz' } }`.
- No other agent-specific app code: install/uninstall/tool routing already work through the generic package-agent hook (`services/packageAgents.ts`).

## 4. App changes (generic, benefit every package agent)

1. **Files in tool results**: package tools may return `files: [{ path, kind, pages?, thumbnail? }]`. `runPackageTool` passes them through as `ToolExecutionResult.files` → `AgentToolCall.files`.
2. **File cards in chat**: like the video card, one card per file: type icon (📄 PDF, 📝 DOCX, 📊 XLSX, 📽️ PPTX, 🖼️ image), name, size/pages, clickable path, **Open** and **Show in folder**, first-page thumbnail. Images (PNG/JPEG/WebP) show inline with the existing `MediaImage` viewer; the full file is only loaded when opened (memory).
3. **Open in default app**: extend the safe list of `open_local_file` (Rust) with `docx, xlsx, pptx, odt, ods, odp, html`. Scripts/executables stay blocked.
4. **Safe tools**: add `doc_templates, doc_validate, doc_preview, doc_read` to the read-only tool list (no approval prompt in Ask mode).
5. **Text paths**: already clickable in all agents (done).

## 5. Optional system tools (never required)

- LibreOffice: exact DOCX/PPTX/XLSX → PDF conversion and "real" previews.
- `pdftotext`/`pdftoppm`: faster PDF reading/rasterising.
`doctor` reports them as "optional, found/not found".
