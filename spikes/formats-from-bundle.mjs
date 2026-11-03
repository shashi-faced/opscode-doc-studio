import fs from 'fs';
const outDir = process.argv[3];
const { docx, ExcelJS, PptxGenJS, pdflib } = await import(process.argv[2]);
const t = {};
const time = async (k, fn) => { const s = Date.now(); await fn(); t[k] = Date.now() - s; };

await time('docx', async () => {
  const { Document, Packer, Paragraph, HeadingLevel, TextRun, Table, TableRow, TableCell, WidthType } = docx;
  const cell = (s, bold) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: s, bold })] })] });
  const doc = new Document({ sections: [{ children: [
    new Paragraph({ text: 'Quarterly Report', heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ children: [new TextRun('Revenue grew '), new TextRun({ text: '32%', bold: true }), new TextRun(' this quarter.')] }),
    new Paragraph({ text: 'Launched Video Studio', bullet: { level: 0 } }),
    new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: [cell('Month', true), cell('Revenue (₹)', true)] }), new TableRow({ children: [cell('Oct'), cell('₹12,50,000')] })] }),
    new Paragraph({ text: 'हिंदी पाठ: यह एक परीक्षण है।' }),
  ] }] });
  fs.writeFileSync(`${outDir}/report.docx`, await Packer.toBuffer(doc));
});

await time('xlsx', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sales');
  ws.columns = [{ header: 'Item', key: 'item', width: 22 }, { header: 'Qty', key: 'qty', width: 8 }, { header: 'Price', key: 'price', width: 14 }, { header: 'Total', key: 'total', width: 16 }];
  [['Kaju Katli', 4, 950], ['Gulab Jamun', 10, 320], ['Rasgulla', 6, 280]].forEach(([item, qty, price], i) => ws.addRow({ item, qty, price, total: { formula: `B${i + 2}*C${i + 2}` } }));
  ws.addRow({ item: 'Grand total', total: { formula: 'SUM(D2:D4)' } });
  ['C', 'D'].forEach(c => ws.getColumn(c).numFmt = '[$₹-4009] #,##,##0.00');
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F6EF2' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = 'A1:D4';
  await wb.xlsx.writeFile(`${outDir}/sales.xlsx`);
  const back = new ExcelJS.Workbook(); await back.xlsx.readFile(`${outDir}/sales.xlsx`);
  t.xlsx_formula_roundtrip = back.getWorksheet('Sales').getCell('D5').formula;
});

await time('pptx', async () => {
  const p = new PptxGenJS(); p.layout = 'LAYOUT_WIDE';
  const s1 = p.addSlide(); s1.background = { color: '0F172A' };
  s1.addText('Opscode Agent', { x: 0.6, y: 2.4, w: 12, h: 1.2, fontSize: 48, bold: true, color: 'FFFFFF', fit: 'shrink' });
  const s2 = p.addSlide();
  s2.addText('Growth', { x: 0.6, y: 0.4, w: 12, h: 0.8, fontSize: 32, bold: true });
  s2.addChart(p.ChartType.bar, [{ name: 'Users', labels: ['Jan', 'Feb', 'Mar'], values: [120, 340, 910] }], { x: 0.8, y: 1.4, w: 11, h: 5 });
  await p.writeFile({ fileName: `${outDir}/deck.pptx` });
});

await time('pdflib', async () => {
  const pdf = await pdflib.PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  page.drawText('pdf-lib page stamp', { x: 50, y: 790, size: 18 });
  fs.writeFileSync(`${outDir}/stamp.pdf`, await pdf.save());
});
console.log(JSON.stringify(t));
