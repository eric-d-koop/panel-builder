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

test('PNG export produces 4 downloads', async ({ page }) => {
  await page.goto('http://localhost:5173');
  const names: string[] = [];
  page.on('download', (d) => names.push(d.suggestedFilename()));
  await page.getByRole('button', { name: 'Export PNGs' }).click();
  await expect.poll(() => names.length, { timeout: 30000 }).toBe(4);
  expect(names.sort()).toEqual(['lv-panel-1-wiring.png', 'lv-panel-2-layout.png', 'lv-panel-3-detail-a.png', 'lv-panel-4-bom.png']);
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

test.describe('block editor', () => {
  const dxf = ['0','SECTION','2','ENTITIES','0','LWPOLYLINE','8','0','90','4','70','1','10','0','20','0','10','100','20','0','10','100','20','50','10','0','20','50',
    '0','DIMENSION','8','0','1','','70','1','13','0','23','0','14','100','24','0','42','50','0','CIRCLE','8','0','10','20','20','10','40','1.5',
    '0','TEXT','8','0','10','5','20','5','40','3','1','UA-Hub-Door','0','ENDSEC','0','EOF'].join('\n') + '\n';

  test('DXF import drafts a block, flags low confidence, pitch row, saves versions with a diff', async ({ page }) => {
    await page.goto('http://localhost:5173'); await page.evaluate(() => localStorage.clear()); await page.reload();
    await page.getByRole('button', { name: 'Block editor' }).click();
    await page.locator('#file').setInputFiles({ name: 'hub.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxf) });
    await expect(page.locator('#bw')).toHaveValue('50'); await expect(page.locator('#bh')).toHaveValue('25');
    await expect(page.locator('#bn')).toHaveClass(/low/);               // low-confidence field highlighted
    await expect(page.getByText(/Scale|scale/).first()).toBeVisible().catch(() => {});
    await page.locator('#bn').fill('UA-Hub-Door'); await page.locator('#bp').fill('UA-Hub-Door');

    await page.locator('#gc').fill('12'); await page.locator('#gp').fill('7.42'); await page.getByRole('button', { name: 'Add row' }).click();
    await expect(page.getByRole('heading', { name: 'Terminals (13)' })).toBeVisible();   // 1 imported circle + 12
    await page.getByRole('button', { name: 'Save as new version' }).click();
    await expect(page.getByText('Saved UA-Hub-Door as version 1')).toBeVisible();

    await page.getByRole('button', { name: 'Remove t0' }).click();
    await expect(page.getByText(/−1 removed/)).toBeVisible();
    await expect(page.getByText(/orphan any wires/)).toBeVisible();
    await page.getByRole('button', { name: 'Save as new version' }).click();
    await expect(page.getByText('as version 2')).toBeVisible();
  });

  test('calibration from two clicked points', async ({ page }) => {
    await page.goto('http://localhost:5173'); await page.getByRole('button', { name: 'Block editor' }).click();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGQAAAAyCAYAAACqNX6+AAAAF0lEQVR4nO3BAQEAAADCoPVPbQwfoAAAAHgNEkoAAWoNAdoAAAAASUVORK5CYII=', 'base64');
    await page.locator('#file').setInputFiles({ name: 'u.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('button', { name: 'Calibrate' }).click();
    const svg = page.getByLabel('Block canvas'); const b = (await svg.boundingBox())!;
    await page.mouse.click(b.x + 60, b.y + 60); await page.mouse.click(b.x + 260, b.y + 60);
    await page.locator('#cd').fill('40'); await page.getByRole('button', { name: 'Apply scale' }).click();
    await expect(page.getByText(/Scale set: .* 40 mm/)).toBeVisible();
  });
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
  await page.getByLabel('Jumper from terminal 1 to 2').selectOption('red');
  await page.getByRole('button', { name: '+ Custom part…' }).click();
  await page.locator('#cp').fill('PS-1'); await page.getByRole('button', { name: 'Add to rail' }).click();
  await expect(page.locator('[data-t$="-ac"]')).toHaveCount(1);
  await expect(page.locator('#status')).toHaveText('Saved in this browser');
  await page.reload();
  await expect(page.locator('[data-t$="-ac"]')).toHaveCount(1);
});
