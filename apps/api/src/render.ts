import { Resvg } from '@resvg/resvg-js';
import { zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheets, sheetSvg, alignEps, type Project } from '@panel/core';

const fontDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../packages/core/fonts');
const fonts = ['Barlow-Regular', 'Barlow-SemiBold', 'Barlow-Bold', 'BarlowCondensed-SemiBold', 'BarlowCondensed-Bold'].map((f) => path.join(fontDir, f + '.ttf'));
const png = (svg: string) => new Resvg(svg, { font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Barlow' } }).render().asPng();

/** Renders the four sheets with bundled fonts (no host fonts). `date` is a parameter so output is reproducible. */
export function renderSheets(P: Project, date: string) {
  const p = JSON.parse(JSON.stringify(P)) as Project; alignEps(p);
  return buildSheets(p, date).map((s) => ({ file: s.file, svg: sheetSvg(s), png: png(sheetSvg(s)) }));
}
export const zipSheets = (sheets: ReturnType<typeof renderSheets>, extra: Record<string, Uint8Array> = {}) =>
  zipSync({ ...Object.fromEntries(sheets.flatMap((s) => [[s.file, s.png], [s.file.replace('.png', '.svg'), new TextEncoder().encode(s.svg)]])), ...extra });
export async function pdfSheets(sheets: ReturnType<typeof renderSheets>) {
  const pdf = await PDFDocument.create();
  for (const s of sheets) { const img = await pdf.embedPng(s.png), pg = pdf.addPage([img.width, img.height]); pg.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height }); }
  return pdf.save();
}
