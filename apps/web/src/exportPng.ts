import { Resvg, initWasm } from '@resvg/resvg-wasm';
import wasmUrl from '@resvg/resvg-wasm/index_bg.wasm?url';
import { buildSheets, sheetSvg, embedFonts, fileBase, type Project } from '@panel/core';
import f1 from '../../../packages/core/fonts/Barlow-Regular.ttf?url';
import f2 from '../../../packages/core/fonts/Barlow-SemiBold.ttf?url';
import f3 from '../../../packages/core/fonts/Barlow-Bold.ttf?url';
import f4 from '../../../packages/core/fonts/BarlowCondensed-SemiBold.ttf?url';
import f5 from '../../../packages/core/fonts/BarlowCondensed-Bold.ttf?url';

let fontData: Promise<Uint8Array[]> | null = null;
// same order as SHEET_FONTS
const loadFonts = () => (fontData ??= Promise.all([f1, f2, f3, f4, f5].map(async (u) => {
  const r = await fetch(u); if (!r.ok) { fontData = null; throw new Error('Could not load the drawing fonts'); }
  return new Uint8Array(await r.arrayBuffer());
})));
let wasm: Promise<void> | null = null;
const initRenderer = () => (wasm ??= initWasm(fetch(wasmUrl)));
const base64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
function download(name: string, blob: Blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
/** Renders the same four sheets as the server/CLI, with bundled fonts, entirely in the browser. */
export async function exportAll(P: Project, kind: 'png' | 'svg', onProgress: (s: string) => void, name?: string) {
  const base = fileBase(name);
  const date = new Date().toISOString().slice(0, 10);
  const sheets = buildSheets(P, date);
  const fonts = await loadFonts();
  if (kind === 'png') await initRenderer();
  const encoded = kind === 'svg' ? fonts.map(base64) : [];
  for (const [i, s] of sheets.entries()) {
    onProgress(`Rendering ${i + 1} of ${sheets.length}…`);
    const svg = sheetSvg(s), file = s.file.replace('lv-panel', () => base);
    if (kind === 'svg') download(file.replace(/\.png$/, '.svg'), new Blob([embedFonts(svg, encoded)], { type: 'image/svg+xml' }));
    else {
      const png = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: 'Barlow' } }).render().asPng();
      download(file, new Blob([png as BlobPart], { type: 'image/png' }));
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}
