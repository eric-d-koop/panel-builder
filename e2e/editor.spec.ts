import { test, expect } from '@playwright/test';
import { seedExample } from './seed';

test.beforeEach(async ({ context }) => { await seedExample(context); });

test('loads reference project, wires, undoes, drags along rail', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:5173');
  await expect(page.getByText('21 wires')).toBeVisible();
  await page.screenshot({ path: 'out/editor.png' });

  // create a wire: hub1 t5 -> hub2 t5 via clicking terminals
  const a = page.locator('[data-t="hub1:t5"]'), b = page.locator('[data-t="hub2:t5"]');
  await a.dispatchEvent('pointerdown', { bubbles: true }); 
  await b.dispatchEvent('pointerdown', { bubbles: true });
  await expect(page.getByText('22 wires')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Wire', exact: true })).toBeVisible();

  // undo
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('21 wires')).toBeVisible();

  // recolour a wire from the list
  await page.locator('tbody tr').nth(1).click();
  await page.getByRole('button', { name: 'Green' }).click();

  // autosave persisted
  await expect(page.locator('#status')).toHaveText('Saved in this browser');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('panel-builder-v1')!));
  expect(saved.wires).toHaveLength(21);

  // drag the power assembly down the rail; position must stay clamped inside the rail
  const before = saved.pos.pwr;
  const target = page.locator('[data-dev="pwr"] rect').nth(3);
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  await page.mouse.move(box!.x + 20, box!.y + 20); await page.mouse.down();
  await page.mouse.move(box!.x + 20, box!.y + 3000, { steps: 5 }); await page.mouse.up();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('panel-builder-v1')!).pos.pwr)).toBeGreaterThan(before);
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('panel-builder-v1')!).pos.pwr);
  expect(after).toBeGreaterThan(before);
  expect(after).toBeLessThanOrEqual(92 + 955 - 170.95);
  expect(errors).toEqual([]);
});

test('SVG export carries its own fonts', async ({ page }) => {
  await page.goto('http://localhost:5173');
  const first = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export SVGs' }).click();
  const path = await (await first).path();
  const { readFileSync } = await import('node:fs');
  const svg = readFileSync(path!, 'utf8');
  expect(svg.match(/@font-face/g)).toHaveLength(5);
  // opened as a standalone file, the embedded fonts load and are used
  await page.setContent(svg);
  const loaded = await page.evaluate(async () => { await Promise.all([...document.fonts].map((f) => f.load())); return [...document.fonts].filter((f) => f.status === 'loaded').length; });
  expect(loaded).toBe(5);
  await page.screenshot({ path: 'out/svg-export.png' });
});

test('DXF export downloads one file with the layers', async ({ page }) => {
  await page.goto('http://localhost:5173');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export DXF' }).click();
  const d = await dl; expect(d.suggestedFilename()).toBe('lv-panel.dxf');
  const { readFileSync } = await import('node:fs');
  const text = readFileSync((await d.path())!, 'utf8');
  for (const s of ['AC1009', 'WIRE-BLUE', 'DOOR_HUB_1', 'POWER_SUPPLY', 'EOF']) expect(text).toContain(s);
});

test('status changes never move the drawing', async ({ page }) => {
  await page.goto('http://localhost:5173');
  const at = async () => (await page.locator('svg.paper').boundingBox())!.y;
  for (const width of [1280, 1360, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.reload();
    const before = await at();
    await page.getByRole('button', { name: 'Show direct lines' }).or(page.getByRole('button', { name: 'Clean up wiring' })).click();
    await expect(page.locator('#status')).toHaveText('Saved in this browser');
    expect(await at(), `at ${width}px`).toBeCloseTo(before, 0);
  }
});

test('PNG export produces 5 downloads', async ({ page }) => {
  await page.goto('http://localhost:5173');
  const names: string[] = [];
  page.on('download', (d) => names.push(d.suggestedFilename()));
  await page.getByRole('button', { name: 'Export PNGs' }).click();
  await expect.poll(() => names.length, { timeout: 30000 }).toBe(5);
  expect(names.sort()).toEqual(['lv-panel-1-wiring.png', 'lv-panel-2-layout.png', 'lv-panel-3-detail-a.png', 'lv-panel-4-bom.png', 'lv-panel-5-dimensions.png']);
});

test('validation panel warns on a bad wire and clears on undo', async ({ page }) => {
  await page.goto('http://localhost:5173');
  await page.evaluate(() => localStorage.clear()); await page.reload();
  await expect(page.getByText('No problems found.')).toBeVisible();
  await page.locator('[data-t="pwr:k1"]').dispatchEvent('pointerdown', { bubbles: true });
  await page.locator('[data-t="hub1:t4"]').dispatchEvent('pointerdown', { bubbles: true });
  await expect(page.getByText(/powered 12 V output/)).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('No problems found.')).toBeVisible();
});

test('power supply configurator: add, jumper, remove with wires, undo, persists', async ({ page }) => {
  await page.goto('http://localhost:5173'); await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.getByRole('button', { name: 'Power supply', exact: true }).click();
  await expect(page.getByText(/Length 17[01]\.\d mm/)).toBeVisible();
  await page.getByRole('button', { name: '+ Fuse terminal UT 4-HESI' }).click();
  await expect(page.locator('[data-t="pwr:k12"]')).toHaveCount(1);

  // removing a wired terminal asks first; declining changes nothing
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'Remove Feed-through UT 4 orange 6' }).click();
  await expect(page.getByText('21 wires')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Remove Feed-through UT 4 orange 6' }).click();
  await expect(page.getByText('19 wires')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('21 wires')).toBeVisible();

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByText('Nothing on the rail yet.')).toBeVisible();
  await expect(page.locator('[data-t^="pwr:"]')).toHaveCount(0);

  await page.getByRole('button', { name: '+ Fuse terminal UT 4-HESI' }).click();
  await page.getByRole('button', { name: '+ Fuse terminal UT 4-HESI' }).click();
  await page.getByLabel('Jumper from terminal 1').selectOption({ label: 'Red jumper to 2' });
  await page.getByRole('button', { name: '+ Custom part…' }).click();
  await page.locator('#cp').fill('PS-1'); await page.getByRole('button', { name: 'Add to rail' }).click();
  await expect(page.locator('[data-t$="-ac"]')).toHaveCount(1);
  await expect(page.locator('#status')).toHaveText('Saved in this browser');
  await page.reload();
  await expect(page.locator('[data-t$="-ac"]')).toHaveCount(1);
});

test('a hub cannot be dragged on top of the power supply', async ({ page }) => {
  await page.goto('http://localhost:5173');
  const body = page.locator('[data-dev="hub2"] rect').nth(1);
  const box = (await body.boundingBox())!;
  const pwr = (await page.locator('[data-dev="pwr"]').boundingBox())!;
  const x = box.x + box.width - 12, y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x, y + (pwr.y - box.y), { steps: 8 }); await page.mouse.up(); // aim straight at it
  const after = (await body.boundingBox())!;
  expect(after.y).toBeGreaterThan(box.y);                                  // it moved
  const overlaps = after.y < pwr.y + pwr.height && after.y + after.height > pwr.y;
  expect(overlaps).toBe(false);
});

test('door continuous power toggle removes and restores the power terminals', async ({ page }) => {
  await page.goto('http://localhost:5173');
  await page.locator('[data-ep="door1"] rect').first().dispatchEvent('pointerdown', { bubbles: true });
  await page.locator('svg.paper').dispatchEvent('pointerup', { bubbles: true });
  await page.getByRole('group', { name: 'Needs continuous power' }).getByRole('button', { name: 'No' }).click();
  await expect(page.locator('[data-t="door1:d0"]')).toHaveCount(0);
  await expect(page.locator('[data-ep="door1"]')).not.toContainText('Power +');
  await expect(page.getByText('19 wires')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('21 wires')).toBeVisible();

  await page.locator('[data-ep="door1"] rect').first().dispatchEvent('pointerdown', { bubbles: true });
  await page.locator('svg.paper').dispatchEvent('pointerup', { bubbles: true });
  const strip = page.locator('[data-t^="pwr:k"]');
  await expect(strip).toHaveCount(12); // the saved reference strip, until an option changes
  await page.getByRole('group', { name: 'Trigger needs power' }).getByRole('button', { name: 'No' }).click();
  await expect(strip).toHaveCount(14); // re-wired: 3 fuses (F1P, F2P, F2T), 3 x 0V, 1 x TRG
  await expect(page.locator('[data-ep="door1"]')).not.toContainText('+24V');
});
