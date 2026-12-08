import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ProjectSchema, buildSheets, sheetSvg, alignEps } from '../src/index';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FONT_DIR = path.join(here, '../fonts');
export const fonts = ['Barlow-Regular', 'Barlow-SemiBold', 'Barlow-Bold', 'BarlowCondensed-SemiBold', 'BarlowCondensed-Bold'].map((f) => path.join(FONT_DIR, f + '.ttf'));

export function toPng(svg: string) {
  return new Resvg(svg, { font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Barlow' } }).render().asPng();
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const P = ProjectSchema.parse(JSON.parse(readFileSync(path.join(here, '../../../data/reference-project.json'), 'utf8')));
  alignEps(P);
  const out = path.join(here, '../../../out'); mkdirSync(out, { recursive: true });
  for (const s of buildSheets(P, process.argv[2] ?? '2026-12-04')) { writeFileSync(path.join(out, s.file), toPng(sheetSvg(s))); console.log('wrote', s.file); }
}
