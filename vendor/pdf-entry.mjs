// pdf.js for use inside Chrome pages (reading and drawing PDFs). The worker code runs on the
// page itself ("fake worker"), so nothing has to be loaded from file:// URLs.
import * as pdfjsLib from 'pdfjs-dist/build/pdf.min.mjs';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';
globalThis.pdfjsWorker = pdfjsWorker;
globalThis.pdfjsLib = pdfjsLib;
