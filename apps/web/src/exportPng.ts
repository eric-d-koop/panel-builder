import { Resvg, initWasm } from '@resvg/resvg-wasm';
import wasmUrl from '@resvg/resvg-wasm/index_bg.wasm?url';
import { buildSheets, sheetSvg, type Project } from '@panel/core';
import f1 from '../../../packages/core/fonts/Barlow-Regular.ttf?url';
import f2 from '../../../packages/core/fonts/Barlow-SemiBold.ttf?url';
import f3 from '../../../packages/core/fonts/Barlow-Bold.ttf?url';
import f4 from '../../../packages/core/fonts/BarlowCondensed-SemiBold.ttf?url';
import f5 from '../../../packages/core/fonts/BarlowCondensed-Bold.ttf?url';

let ready: Promise<Uint8Array[]> | null = null;
function init() {
  return (ready ??= (async () => {
    await initWasm(fetch(wasmUrl));
    return Promise.all([f1, f2, f3, f4, f5].map(async (u) => new Uint8Array(await (await fetch(u)).arrayBuffer())));
  })());
}
function download(name: string, blob: Blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
/** Renders the same four sheets as the server/CLI, with bundled fonts, entirely in the browser. */
export async function exportAll(P: Project, kind: 'png' | 'svg', onProgress: (s: string) => void) {
  const date = new Date().toISOString().slice(0, 10);
  const sheets = buildSheets(P, date);
  const fonts = kind === 'png' ? await init() : [];
  for (const [i, s] of sheets.entries()) {
    onProgress(`Rendering ${i + 1} of ${sheets.length}…`);
    const svg = sheetSvg(s);
    if (kind === 'svg') download(s.file.replace('.png', '.svg'), new Blob([svg], { type: 'image/svg+xml' }));
    else {
      const png = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: 'Barlow' } }).render().asPng();
      download(s.file, new Blob([png as BlobPart], { type: 'image/png' }));
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}
