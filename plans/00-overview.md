# Document Studio Agent — Overview

A downloadable Opscode agent that creates documents in any common format: **PDF, Word (DOCX), Excel (XLSX/CSV), PowerPoint (PPTX), images (PNG/JPEG/WebP/SVG), HTML, Markdown and plain text**. It is **not** a default agent: users install it from the Agent Store. All of its code lives in its own repository (`opscode-doc-studio`), built and released the same way as Video Studio.

Goal: a **small, cheap or free model** can produce a professional invoice, resume, report, pitch deck, budget sheet or social-media post in one or two tool calls.

## 1. Why small models fail at documents today

Without this agent, a model must improvise: write Python with `python-docx`/`openpyxl`/`python-pptx`, or hand-write HTML and print it. Small models fail at each step:

| Problem | What goes wrong |
|---|---|
| Binary formats | DOCX/XLSX/PPTX are zip files of XML. `write_file` cannot create them; the model must write and debug library code. |
| Library knowledge | Long, version-specific APIs (`python-pptx` placeholders, `openpyxl` styles). Small models invent methods. |
| Missing setup | `pip install` fails, venv broken, no Python, no LibreOffice. One error and a small model gives up. |
| Layout | Text overflows slide boxes, tables run off the page, page breaks split headings from content. The model cannot measure text. |
| Spreadsheet maths | Off-by-one cell references (`=B2*C3`), wrong totals ranges, numbers stored as text, no number formats. |
| Design taste | Default styling looks bare (confirmed in the spike, see 09). Colour, spacing and typography need skill. |
| Self-checking | The model cannot see the result, so it cannot notice a broken layout. |
| Indian specifics | ₹ formatting with lakh/crore grouping, GST (CGST/SGST/IGST) maths, amount in words, Hindi text shaping. |

## 2. Design principle: move the skill into the tools (same as Video Studio)

The model only writes **one JSON "doc spec"**: what the document says and which template to use. The engine does everything that needs skill:

| Skill | Replaced by |
|---|---|
| Library code for each format | One command: `opscode-doc render spec.json` → any format |
| Design | Templates + themes, tested for every output format |
| Layout | Auto-fit text, auto-pagination, table column sizing, slide splitting |
| Spreadsheet maths | Named-column formulas (`"[qty] * [rate]"`) compiled to correct cell references; totals rows; number formats |
| Business maths | Invoice engine computes line totals, GST, round-off, grand total and amount in words |
| Error recovery | Normaliser fixes common mistakes; validation errors say exactly how to fix each field |
| Self-checking | `doc_preview` renders pages to images + returns measured issues (overflow, overlap, empty pages) |
| Setup | `doctor` finds/installs Chrome; no Python, no LibreOffice required |

## 3. Architecture

```
User prompt ──► Document Studio agent (any LLM)
                 │ 1. doc_templates {template}  → field reference + a complete example to copy
                 │ 2. write_file spec.json      → the model fills in the example
                 │ 3. doc_validate              → JSON errors with fix hints   (repair loop)
                 │ 4. doc_preview               → page images + layout issues  (repair loop)
                 │ 5. doc_render                → files (pdf, docx, xlsx, pptx, png …)
                 │ (optional) doc_read          → read existing PDF/DOCX/XLSX/PPTX to edit or summarise
                 │ (optional) doc_convert       → md→docx, docx→pdf, xlsx→csv, png→jpg …
                 ▼
          opscode-doc CLI (Node, bundled engine)
            ├─ schema/   normalise + validate (LLM-friendly errors)
            ├─ layout/   themes, fonts, auto-fit, pagination, number/currency formats
            ├─ render/
            │    ├─ html   → PDF, PNG/JPEG/WebP, HTML     (headless Chrome)
            │    ├─ docx   → Word                         (docx library)
            │    ├─ xlsx   → Excel, CSV                   (exceljs)
            │    ├─ pptx   → PowerPoint                   (pptxgenjs)
            │    └─ text   → Markdown, TXT, JSON
            ├─ qa/       measurements + contact sheet previews
            └─ read/     extract text/tables from existing documents
```

## 4. Output matrix (one spec, several formats)

| Spec `kind` | Primary outputs | Also possible |
|---|---|---|
| `document` (report, letter, invoice, resume, proposal, certificate …) | PDF, DOCX | HTML, Markdown, PNG of each page |
| `presentation` (pitch deck, training, lesson) | PPTX | PDF (one page per slide), PNG per slide |
| `spreadsheet` (budget, sales log, attendance, price list) | XLSX | CSV (per sheet), PDF table |
| `image` (social post, poster, banner, quote card, infographic, certificate, business card) | PNG, JPEG | WebP, SVG-in-HTML, PDF |
| `text` (notes, README, email, plain report) | TXT, Markdown | HTML, DOCX, PDF |

## 5. Measured facts this plan is built on (spike, see 09)

- Libraries chosen: `docx` (Word), `exceljs` (Excel), `pptxgenjs` (PowerPoint), `pdf-lib` (PDF post-processing), `playwright-core` + system Chrome (PDF/images). All MIT/Apache.
- Installed normally they take **122 MB**. Bundled with esbuild into one file the four document libraries are **2.1 MB (0.6 MB gzipped)** and still work. Target install size: **≈18 MB** (bundle + playwright-core + fonts).
- Generation is fast: DOCX 31 ms, XLSX 50 ms, PPTX 22 ms; Chrome image 0.4 s cold, PDF 26 ms warm.
- Pages loaded with `setContent` cannot load `file://` fonts (PDF fell back to Liberation/Lohit). The HTML engine must open pages from a build folder (as Video Studio does) or embed fonts as data URLs.
- Default DOCX/PPTX styling looks bare → themes and templates are mandatory, not optional.

## 6. Plan files

| File | Contents |
|---|---|
| 01-doc-spec-schema.md | The JSON spec, block vocabulary, per-kind structure, normaliser and validation rules |
| 02-templates-themes.md | Template catalogue, themes, fonts, Indian locale features |
| 03-renderers.md | How each format is produced, charts, fonts, auto-layout |
| 04-qa-preview.md | Measured checks, previews, contact sheets |
| 05-read-edit-convert.md | Reading existing documents, editing, converting |
| 06-agent-tools-prompt.md | Tools, their inputs/outputs, the small-model system prompt |
| 07-packaging-store-app.md | Repo layout, bundling, release, Agent Store entry, in-chat file cards |
| 08-testing-eval.md | Tests, golden files, free-model evaluation |
| 09-roadmap-status.md | Phases, acceptance criteria, spike results, status log |

## 7. Non-goals (v1)

- Pixel-perfect editing of arbitrary existing DOCX/PPTX layouts (v1 reads them and regenerates).
- Scanned-PDF OCR, digital signatures, password-protected files.
- AI image generation (photos/illustrations). Images are designed layouts with text, shapes, charts, icons and user-supplied pictures. A text-to-image provider can be added later as an optional source for `image` blocks.
