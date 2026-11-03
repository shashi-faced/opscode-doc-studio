# Changelog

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
