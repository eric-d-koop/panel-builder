import { test, expect, type Page } from '@playwright/test';
import { seedExample } from './seed';
const URL_ = 'http://localhost:5174';
const wire = async (page: Page, a: string, b: string) => {
  await page.locator(`[data-t="${a}"]`).dispatchEvent('pointerdown', { bubbles: true });
  await page.locator(`[data-t="${b}"]`).dispatchEvent('pointerdown', { bubbles: true });
};

test.beforeEach(async ({ context }) => { await seedExample(context); });

test('server projects: autosave, reload, named revision, restore, stale tab is refused', async ({ page, context }) => {
  await page.goto(URL_);
  await expect(page.getByText('21 wires')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByText('Revision 1', { exact: true })).toBeVisible(); // opening a project creates no revision

  const stale = await context.newPage(); await stale.goto(URL_); await expect(stale.getByText('21 wires')).toBeVisible();

  await wire(page, 'hub1:t5', 'hub2:t5');
  await expect(page.locator('#status')).toHaveText('Saved (revision 2)');
  await page.reload(); await expect(page.getByText('22 wires')).toBeVisible(); // persisted on the server

  // the stale tab may not overwrite
  await wire(stale, 'hub1:t8', 'hub2:t8');
  await expect(stale.getByRole('alert')).toContainText('Conflict');
  await page.reload(); await expect(page.getByText('22 wires')).toBeVisible();
  await stale.getByRole('button', { name: 'Load latest' }).click();
  await expect(stale.getByRole('alert')).toHaveCount(0); await expect(stale.getByText('22 wires')).toBeVisible();
  await stale.close();

  page.once('dialog', (d) => d.accept('Issued to customer'));
  await page.getByRole('button', { name: 'Save named revision' }).click();
  await expect(page.getByText('Revision 3', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('cell', { name: 'Issued to customer' })).toBeVisible();
  await page.getByRole('row').filter({ has: page.getByRole('cell', { name: '1', exact: true }) }).getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('21 wires')).toBeVisible();
  await expect(page.getByText('Revision 4', { exact: true })).toBeVisible(); // restore appends

  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill('Second site');
  await page.getByRole('button', { name: 'Start empty' }).click();
  await expect(page.getByText('0 wires')).toBeVisible();
  await expect(page.locator('[data-dev]')).toHaveCount(0);
  await expect(page.locator('[data-ep^="out"]')).toHaveCount(2);
  await expect(page.locator('[data-ep]')).toHaveCount(2);

  page.once('dialog', (d) => d.accept('Lobby panel'));
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.locator('#proj option:checked')).toHaveText('Lobby panel');
  page.once('dialog', (d) => d.dismiss());
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#proj option')).toHaveCount(2);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#proj option')).toHaveCount(1);
  await expect(page.getByText('21 wires')).toBeVisible(); // falls back to the remaining project
});

test('wizard: 28 inch is limited to 2 doors; builds a wired panel with named doors', async ({ page }) => {
  await page.goto(URL_);
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill('Wizard job');
  await page.getByRole('button', { name: '4 doors' }).click();
  await page.getByRole('button', { name: '28 inch' }).click();
  await expect(page.getByRole('button', { name: '3 doors' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '2 doors' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Door 1 name').fill('Front entry');
  await page.getByRole('button', { name: 'Build panel' }).click();
  await expect(page.getByText('21 wires')).toBeVisible();
  await expect(page.getByText('On-Q EN2800 · 2× UniFi Door Hub')).toBeVisible();
  await expect(page.getByText('No problems found.')).toBeVisible();
  await expect(page.locator('[data-ep="door1"]')).toContainText('Front entry');
  await page.reload();
  await expect(page.getByText('On-Q EN2800 · 2× UniFi Door Hub')).toBeVisible(); // size is saved
});

test('downloads are named after the project, including after a rename', async ({ page }) => {
  await page.goto(URL_);
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill('Smith Residence');
  await page.getByRole('button', { name: 'Build panel' }).click();
  await expect(page.getByText('On-Q EN4280')).toBeVisible();
  const one = async (button: string) => { const d = page.waitForEvent('download'); await page.getByRole('button', { name: button }).click(); return (await d).suggestedFilename(); };
  expect(await one('Export DXF')).toBe('Smith Residence.dxf');
  expect(await one('BOM CSV')).toBe('Smith Residence-bom.csv');
  expect(await one('Download CSV')).toBe('Smith Residence-wire-list.csv');
  expect(await one('Export SVGs')).toBe('Smith Residence-1-wiring.svg');
  await page.waitForTimeout(2000); // let the remaining sheets finish
  page.once('dialog', (d) => d.accept('Smith Gate'));
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.locator('#proj option:checked')).toHaveText('Smith Gate');
  expect(await one('Export PNGs')).toBe('Smith Gate-1-wiring.png');
});
