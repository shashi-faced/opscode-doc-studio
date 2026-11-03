# 09 — Roadmap, acceptance criteria and status

## 1. Phases

The HTML engine comes first because it powers PDFs, images, slide PDFs, chart images and every preview/QA check for the other formats.

| Phase | Scope | Size | Done when |
|---|---|---|---|
| **P0** Spike + plan | Library choice, size, speed, font/Hindi checks | S | ✅ This document set; results in §3 |
| **P1** Foundation ✅ | Repo scaffold, CLI + tool protocol (from Video Studio), `schema/` normalise + validate, `layout/locale.mjs` (₹, words, GST, dates), vendor bundle build, `doctor` (Chrome) | M | `opscode-doc validate examples/*.json` all OK; locale/formula unit tests pass |
| **P2** HTML engine → PDF + images ✅ | Themes/tokens, fonts from build folder, blocks, SVG charts, fitText, pagination; templates: report, letter, invoice, resume, certificate, custom; images: social-post, story, poster, offer, quote-card, youtube-thumbnail, infographic | L | Examples render to PDF/PNG/JPG/WebP; `pdffonts` shows Poppins/Hind embedded; Hindi correct |
| **P3** Spreadsheets ✅ | exceljs renderer, CSV, named-column formulas, totals, formats, conditional formats, chart sheet; templates: budget, sales-log, inventory, attendance, price-list, expense-claim, gst-summary | M | LibreOffice recalculation equals engine values for every example |
| **P4** Presentations ✅ | pptxgenjs masters + 14 layouts, native charts, Chrome text measurement, split-on-overflow, notes; PDF/PNG from the same grid; templates: pitch-deck, product-launch, training, lesson, project-status | L | Every example opens in LibreOffice without overflow; PDF matches PPTX positions |
| **P5** Word ✅ | docx renderer for every document template, styles, lists, tables, images, TOC, headers/footers, page numbers | M | DOCX of each example converts cleanly in LibreOffice; styles editable in Word |
| **P6** QA + previews ✅ | All checks in 04, contact sheets, optional LibreOffice real preview | M | Each check has a failing fixture that produces the right fix hint |
| **P7** Read / convert ✅ | `doc_read` (xlsx/csv/docx/pptx/pdf), `doc_convert`, DOCX/PPTX placeholder fill, pdf-lib merge/split/stamp, pdfjs bundle | M | Round-trip tests: read → spec → render keeps all text/tables |
| **P8** ✅ App + release | File cards, open types, safe tools, catalog entry, GitHub repo + tag, in-app install test | S | Install from Store, render each kind, cards open files |
| **P9** Free-model eval ✅ | Run the 8 prompts in 08, tune examples/normaliser/errors | M | Targets in 08 met |

### Releases

- **v0.1.0**: P1 + P2 + P3 + P8 → PDF documents (invoice, resume, report, letter, certificate), images, Excel/CSV. Most-requested formats first.
- **v0.2.0**: P4 + P5 + P6 → PowerPoint, Word, full QA.
- **v0.3.0**: P7 + P9 → read/edit/convert, tuned for free models.

## 2. Open decisions

1. **Repo name / owner**: `github.com/shashi-faced/opscode-doc-studio` (same account as Video Studio)?
2. **Native Excel charts**: v1 uses a chart image sheet. Native charts later by injecting chart XML from a template workbook (exceljs doesn't write charts).
3. **Shared code with Video Studio** (locate/doctor/fonts/CLI protocol): copy for v1 (independent releases); extract to a shared `@opscode/agent-kit` package once both are stable.
4. **AI images** inside documents (photos/illustrations): out of scope for v1; an `image: { prompt }` source can call an image model later.

## 3. Spike results (2026-11-02)

Run in an isolated scratch folder with `npm install --ignore-scripts`.

| Item | Result |
|---|---|
| Versions | docx 9.15.1, exceljs 4.4.0, pptxgenjs 4.0.1, pdf-lib 1.17.1, playwright-core 1.64.1 (MIT / Apache-2.0) |
| Installed size (node_modules, 210 packages) | 122 MB (docx 20, exceljs 23, pptxgenjs 5.3, pdf-lib 24, playwright-core 14) |
| esbuild bundle of docx + exceljs + pptxgenjs + pdf-lib | **2.1 MB, 0.6 MB gzipped**, works from the bundle |
| Generation time from bundle | DOCX 31 ms, XLSX 50 ms (formula round-trip OK: `SUM(D2:D4)`), PPTX 22 ms (native bar chart), pdf-lib 13 ms |
| Chrome (system google-chrome) | launch + 2 images 0.44 s; A4 PDF 26 ms |
| Hindi | Devanagari shaped correctly in Chrome image and PDF |
| Fonts | `setContent` page could not load `file://` fonts → fallback Liberation/Lohit. **Must render from a build folder or data-URL fonts.** |
| LibreOffice (optional) | DOCX + PPTX + XLSX → PDF in 1.1 s; ₹ format and formulas computed correctly (₹8,680.00) |
| Default styling | DOCX and PPTX defaults look bare → theme layer required |

## 4. Status log

| Date | Change |
|---|---|
| 2026-11-02 | P0 done: spike + plans 00-09 written. Next: P1 foundation. |
| 2026-11-02 | P1 done: CLI (`opscode-doc`), tool bridge (`doc_templates`, `doc_validate`), spec vocabulary, normaliser (aliases, ₹/dates/percent parsing, markdown → blocks, slide layout inference, sheet rows/totals shorthands, tolerant JSON), validator (path/problem/fix), 40 templates (10 document, 6 presentation, 9 spreadsheet, 14 image, 1 text; 26 have a ready example), 18 example files (all valid, 0 warnings), locale (₹ lakh/crore, words, dates, FY, GSTIN check, state lookup, invoice GST maths, UPI), named-column formula compiler + evaluator, doctor, vendor bundle (2.0 MB). 26 tests pass. Next: P2 HTML engine → PDF + images. |
| 2026-11-03 | P2 done: HTML engine with its own paginator (tables split by rows with repeated headers, lists by items, paragraphs by words keeping markup, headings kept with the next block, cover pages, page X of Y, table of contents), text fitting, page checks; 7 themes with brand colours, contrast-safe text and derived accents; fonts embedded in PDFs (Poppins/Hind/Rozha One verified with pdffonts); SVG charts (column, bar, stacked, line, area, pie, donut) with Indian compact numbers; UPI QR codes. Templates rendered: invoice/quotation (GST, IGST vs CGST+SGST, tax breakup, words, UPI QR), receipt, resume, letter, report, proposal, certificate, meeting notes, custom/note; images: social post, story, offer, poster, event, announcement, banner, YouTube thumbnail, quote card, infographic, chart image, business card, menu, custom. Outputs: PDF, PNG/JPG/WebP (per page), standalone HTML, Markdown/TXT. Tools doc_preview + doc_render live. 33 tests pass; every example + 12 extra template specs render without layout errors (0.35–0.7 s each). Next: P3 spreadsheets. |
| 2026-11-03 | P3 done: workbook model (fixed row positions, named-column formulas compiled to A1 without "=", every formula evaluated so files carry real values, cross-sheet totals, sheet dependency order), XLSX writer (themed header/title, ₹ lakh/crore and Indian number formats, dates, totals row, frozen header, filter, zebra rows, conditional formats, Yes/No and P/A/L validation, A4 fit-to-width print with repeating header, page footer, chart image beside the table), CSV per sheet (UTF-8 BOM, computed values, totals row), spreadsheet PDF via the HTML engine (tables with totals footer, charts, compact attendance grid with column widths). Attendance builder (days, Sundays/holidays, COUNTIF counts, %). 5 new examples (inventory, price-list, expense-claim, gst-summary, timesheet) + sheet charts. Verified: LibreOffice recalculated 92/92 formula cells to the engine's values. Fixed during review: formulas stored with a leading "=" (Excel would flag the file). 41 tests pass. Next: P4 presentations. |
| 2026-11-03 | P4 done: slide layout model (14 layouts on a 16:9 inch grid: title, section, bullets, two-column, image, image-left, chart, table, stats, quote, timeline, team, comparison, closing; cover decorations; footer with brand and slide number), drawn twice from the same model: HTML in Chrome (PDF, 1920×1080 PNG per slide, text fitting) and PPTX via pptxgenjs (native text, shapes, images incl. circle/cover/contain, editable native charts with ₹ formats, native tables, speaker notes). Chrome-fitted font sizes are written into the PPTX. Long bullets/tables/timelines/teams continue on balanced "(cont.)" slides (10 → 5+5). Remote slide images are downloaded for embedding. 2 new examples (lesson, project-status). Verified: LibreOffice opens and renders every deck; a 12-slide stress deck in the dark theme became 15 balanced slides with no layout issues. Fixed in review: single-series charts coloured per bar, pie labels in money format, lopsided splits, small text on short lists/tables. 45 tests pass. Next: P5 Word. |
| 2026-11-03 | P5 done: Word writer for every document template (invoice/quotation, receipt, resume, letter, report, proposal, certificate, meeting notes, custom/note/text). Theme → Word styles (Title, Subtitle, Heading 1-3, Caption, contents styles), real bullet/number lists (each numbered list restarts), data tables with a repeating header row, zebra rows and totals, borderless layout tables for letterheads, parties, totals and signatures, stats tiles, quotes, callouts, code, QR codes, header/footer with Page X of Y, cover page as its own section, certificate in landscape with a double page border. Charts, QR codes and WebP/SVG/remote images are drawn as PNG in Chrome. The contents list is a real Word field that opens pre-filled with page numbers from the paginated layout (Word refreshes it on open). Fonts: Calibri / Georgia / Consolas, Nirmala UI for Hindi, so files look right on any Windows/Mac Office. Verified: every document example plus a 6-page stress report (dark theme, Hindi, 45-row table across pages, WebP/SVG/PNG images, every block type), proposal, quotation and meeting notes open in LibreOffice with no layout problems. Fixed in review: line spacing without an explicit rule (LibreOffice read it as exact, squashing pictures and large text), contents dot leaders stopping short of the margin. 49 tests pass. Next: P6 QA and previews. |
| 2026-11-03 | P6 done: QA checks with exact fixes, each covered by a failing fixture (test/qa.test.mjs): text overflow, block taller than a page, table wider than the page (column count, landscape/compact advice), images that cannot load, fonts that fail to load, near-empty pages, heading alone at a page bottom or on its own page (also kept automatically by the paginator), slide elements outside the slide (decorations excluded), slides continued on extra slides (note), formula division by zero (Excel #DIV/0!, with an IF() fix naming the column) and formulas the engine cannot pre-calculate, invoice totals typed by the model compared with the engine ("you wrote ₹8,500 but the items add up to ₹8,680", per-item qty × rate too), too-light brand colours. doc_preview of a spreadsheet now includes a text summary (sheets, columns, first rows, totals) for small models. Optional real-app preview (doc_preview real:true / `preview --real`): builds the Word/PowerPoint/Excel files, opens them in LibreOffice with a private profile, thumbnails the pages and flags page-count differences (≈3 s per file). All 25 examples preview with no issues (no false alarms). 61 tests pass. Next: P7 read/convert. |
| 2026-11-03 | P7 done. doc_read: Word (headings by style or outline, bold/italic, links, nested lists by numbering format, tables with ₹ money columns, images saved next to the draft, content controls, TOC skipped), PowerPoint (slide order, placeholders or plain text boxes: title by position and size, footers and slide numbers dropped, column reading order, native chart data, tables, pictures, speaker notes → layouts), Excel (merged title cells, header row detection, number formats → money/percent, same-row formulas translated to named formulas like [qty] * [rate], totals row → totals), CSV (quotes, BOM, delimiter detection, Indian dates), PDF (pdf.js inside Chrome, text rebuilt into lines and columns per page, scanned-PDF detection), Markdown (now with tables and code fences), HTML (read in Chrome, scripts off), images (size). Output is paged (pages, sheet, max_chars) and a draft spec is saved next to the file; every draft validates and renders. doc_convert: md/txt/html/docx/pptx/xlsx/csv/pdf → pdf/docx/md/txt/png/xlsx/csv/pptx via read → spec → render; Office → PDF exactly through LibreOffice when installed (private profile); HTML → PDF/PNG as the browser shows it; PNG/JPG/WebP conversion with resize and quality; images → one A4 PDF; PDF → page images; PDF merge, keep pages, page numbers, watermark (pdf-lib). Template filling: doc_render with { template_file, fields } replaces {{placeholders}} in the user's own docx/pptx/xlsx, also when Word splits them across runs, in headers/footers/tables/notes, with line breaks; reports missing and unused fields; optional PDF. doc_capture: web page or local app → full-page PNG/JPG or PDF. New pieces: own zip reader/writer, small XML parser, pdf.js 5.7.284 bundled for Chrome (vendor/pdf.browser.js, 1.5 MB, loaded only for PDFs). 74 tests pass. Next: P8 app integration and release. |
| 2026-11-03 | P8 done: released v0.1.0 on github.com/shashi-faced/opscode-doc-studio (tag archive 1.7 MB; installed size 19 MB with playwright-core). App: Agent Store entry doc-studio (category docs, tag tarball); package tools' files[] pass through to the chat as file cards (type icon or first-page thumbnail, pages, size, path, Open, Show in folder; images inline; more than 8 folded); open_local_file allows docx/xlsx/pptx/odt/ods/odp/html (macro formats stay blocked) and opens through explorer.exe on Windows instead of cmd /C start; doc_templates/doc_validate/doc_preview/doc_read need no approval in Ask mode. doctor checks pdf.js. Verified: the app's install script against the published release, all 7 tools from the installed copy. Not yet verified by clicking: Store install and file cards inside the desktop app. Next: P9 free-model evaluation. |
| 2026-11-03 | P9 done (eval log below). 81 tests pass. Released as v0.1.1. |

## Free-model evaluation (P9, 2026-11-03)

Setup: the gateway's dynamic route, as the agent sees it: agent instructions + `doc_templates` catalog → template choice; agent instructions + template guide + request → spec; then the real `doc_validate` / `doc_preview` / `doc_render`. Model: **LongCat-2.0**. Nemotron 3.5 Lightning (free) could not be scored: it spends the whole reply budget on visible reasoning and times out.

| # | Task | Template picked | First spec | Repair rounds (after fixes) | Result |
|---|---|---|---|---|---|
| 1 | GST invoice, 5 items, 12% + 18% | invoice ✓ | valid | 0 | ₹13,678, CGST+SGST correct |
| 2 | Fresher resume, Word + PDF | resume ✓ | valid | 0 | 1 page, no issues |
| 3 | 8-slide pitch deck with growth chart | pitch-deck ✓ | valid | 0 | 8 slides, chart, no issues |
| 4 | Household budget | budget ✓ | valid | 0 | totals were wrong (engine) → fixed |
| 5 | Diwali offer post, Hindi + English | offer ✓ | valid | 0 | subhead/validity hidden (engine) → fixed |
| 6 | Attendance, 30 students | attendance ✓ | ```json fence | 0 (was 1) | fence now stripped |
| 7 | Certificate of participation | certificate ✓ | valid | 0 | no issues |
| 8 | Summarise a PDF into 5 slides | custom-deck ✓ | valid | 0 | real figures, nothing invented |
| + | Sales sheet + Summary sheet | custom-sheet | invented `amount_formula` | 0 (with new guide) | summary showed sales as GST (engine) → fixed |

Against the targets in 08: template choice 8/8; valid spec within 2 rounds 100% (all 0 after fixes); files rendered 100%; no QA errors in final previews; maths correct 100% after the budget fix; 5 tool calls per task (templates, write, validate, preview, render); free model, so no cost.

Problems found and fixed:
1. **Budget totals added income and expenses together** (₹1,27,700 "planned"). Budgets are now Summary (total income, total expenses, balance) + Income + Expenses sheets, all live formulas; LibreOffice recalculation matches.
2. **Image text squeezed to zero height** (offer subhead and validity silently missing, also in the shipped example). Layout fixed; new check reports any image text that is cut off or not shown.
3. **Per-row formulas** were impossible, so summary sheets showed the same total on every row. New: a cell value "=…" is that cell's own formula (overrides the column formula); `<column>_formula` row fields are converted; a column formula made only of whole-column totals is warned; the guide shows the summary pattern.
4. **Spec inside a ```json fence** failed to parse. Fences and surrounding text are stripped.
5. **Leftover placeholders** ("[Add contact details]", "Your GSTIN") and **the example's sample details** (its phone, bank account, IFSC) were printed silently. Both are now listed by doc_validate as "details to get from the user".
6. **"gst": true** (meaning "this is a GST invoice") was an error; now ignored when every item has a rate (false = 0%).
7. **Invoice number and date** made the model ask needless questions; they now default (today, INV-YYYYMMDD-01) with a note.
8. **Two-column slides**: column titles written as bullets; short first items now become headings and the guide documents { heading, bullets }.
9. **Agent instructions**: never invent details or keep sample values; make the document with what is known; ask once, only for details the document cannot be right without.

Known limits: models still add plausible extras (LinkedIn URLs, internship dates) when not told; the warnings cover placeholders and sample data but not every invention. Logo initials in a PDF are read as text ("OT Opscode Technologies"). Only one model could be scored this round; rerun with 2–3 more free models when the gateway route allows.
