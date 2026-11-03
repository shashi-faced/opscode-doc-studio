// Everything the renderers need from npm, bundled into vendor/engine.mjs at release time
// (≈2 MB instead of ≈110 MB of node_modules on the user's machine).
export * as docx from 'docx';
export { default as ExcelJS } from 'exceljs';
export { default as PptxGenJS } from 'pptxgenjs';
export * as pdflib from 'pdf-lib';
export { default as qrcode } from 'qrcode-generator';
