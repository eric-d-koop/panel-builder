import { Resvg } from '@resvg/resvg-js';
import { zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheets, sheetSvg, alignEps, embedFonts, SHEET_FONTS, type Project } from '@panel/core';

const fontDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../packages/core/fonts');
const fonts = SHEET_FONTS.map(([, , file]) => path.join(fontDir, file + '.ttf'));
let encoded: string[] | null = null;
const encodedFonts = () => (encoded ??= fonts.map((f) => readFileSync(f).toString('base64')));
const png = (svg: string) => new Resvg(svg, { font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Barlow' } }).render().asPng();

/** Renders the four sheets with bundled fonts (no host fonts). `date` is a parameter so output is reproducible. */
export function renderSheets(P: Project, date: string) {
  const p = JSON.parse(JSON.stringify(P)) as Project; alignEps(p);
  return buildSheets(p, date).map((s) => ({ file: s.file, svg: sheetSvg(s), png: png(sheetSvg(s)) }));
}
export const zipSheets = (sheets: ReturnType<typeof renderSheets>, extra: Record<string, Uint8Array> = {}) =>
  zipSync({ ...Object.fromEntries(sheets.flatMap((s) => [[s.file, s.png], [s.file.replace('.png', '.svg'), new TextEncoder().encode(embedFonts(s.svg, encodedFonts()))]])), ...extra });
export async function pdfSheets(sheets: ReturnType<typeof renderSheets>) {
  const pdf = await PDFDocument.create();
  for (const s of sheets) { const img = await pdf.embedPng(s.png), pg = pdf.addPage([img.width, img.height]); pg.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height }); }
  return pdf.save();
}
