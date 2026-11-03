# Changelog

## v0.1.1 (2026-11-03)

Fixes from the free-model evaluation (LongCat-2.0, 8 everyday tasks; all now valid with zero repair rounds):
- Budgets: Summary (total income, total expenses, balance) + Income + Expenses sheets; totals no longer add income and expenses together.
- Spreadsheets: a cell value starting with "=" is that cell's own formula (summary sheets with a different total per row); `<column>_formula` row fields are understood; a warning when a column formula gives every row the same value.
- Images: the offer layout no longer hides the subhead and validity; any image text that is cut off or not shown is reported.
- Validation: specs inside ```json fences load; leftover placeholders and the template example's sample details (phone, bank account, IFSC, UPI, GSTIN) are listed as details to get from the user; "gst": true/false understood; invoice/quotation/receipt number and date default to a generated number and today.
- Slides: two-column slides take column headings from short first items; the guide documents { heading, bullets }.
- Agent instructions: never invent details or keep sample values; make the document with what is known and ask only for what it cannot be right without.

## v0.1.0 (2026-11-03)

First release of the Opscode Document Studio agent.

**Make documents from one JSON spec** (40 templates, 7 themes, Indian formats: ₹ lakh/crore, GST, amount in words, UPI QR):
- PDF and Word: invoice, quotation, receipt, resume, letter, report, proposal, certificate, meeting notes, custom documents
- Excel and CSV: budget, sales log, inventory, attendance, price list, expense claim, GST summary, timesheet, custom sheets with named-column formulas (`[qty] * [rate]`) that Excel recalculates
- PowerPoint (plus PDF and PNG per slide): 14 layouts, native editable charts and tables, speaker notes, text sized to fit
- Images: social posts, stories, offers, posters, thumbnails, quote cards, infographics, business cards (PNG, JPG, WebP, PDF)
- Markdown, text and self-contained HTML

**Built for small models**: validation with an exact fix per error, a preview that reports layout, formula and invoice problems with fixes, contact-sheet pictures, an optional real-app preview through LibreOffice.

**Work with existing files**: `doc_read` (PDF, Word, Excel, PowerPoint, CSV, Markdown, HTML, images → text + an editable draft spec), `doc_convert` (between formats, PDF merge/pages/page numbers/watermark, PNG/JPG/WebP), filling the user's own Word/PowerPoint/Excel templates with `{{placeholders}}`, `doc_capture` for web pages.

Requires Node.js 18+ and Chrome/Chromium (downloaded if missing). LibreOffice is optional.
