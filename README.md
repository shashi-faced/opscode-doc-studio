# Opscode Document Studio Agent

A downloadable Opscode agent that creates PDF, Word, Excel, PowerPoint, image (PNG/JPEG/WebP), HTML, Markdown and text documents from one JSON spec, designed to work with small and free AI models.

Status: P6 done (QA: measured problems with fixes, contact sheets, optional LibreOffice real-app preview with `opscode-doc preview <spec> --real`): documents and images (PDF, Word, PNG/JPG/WebP, HTML, Markdown), spreadsheets (XLSX, CSV, PDF) and presentations (PPTX, PDF, PNG) via `opscode-doc render <spec>`. P7 done: read any PDF/Word/Excel/PowerPoint/CSV/Markdown/HTML file into an editable spec (`doc_read`), convert between formats and edit PDFs (`doc_convert`), fill your own Word/PowerPoint/Excel template with `{{placeholders}}` (`template_file` + `fields`), and save web pages (`doc_capture`). P8: released in the Opscode Agent Store. P9: evaluated with a free model; 9 problems found and fixed (v0.1.1). See [plans/00-overview.md](plans/00-overview.md) and the roadmap in [plans/09-roadmap-status.md](plans/09-roadmap-status.md).

## Try it

```bash
npm install --ignore-scripts && npm run build:vendor
node bin/opscode-doc.mjs doctor
node bin/opscode-doc.mjs templates invoice
node bin/opscode-doc.mjs init invoice my-invoice.doc.json
node bin/opscode-doc.mjs validate my-invoice.doc.json
node bin/opscode-doc.mjs render my-invoice.doc.json --output pdf,png
npm test
```
