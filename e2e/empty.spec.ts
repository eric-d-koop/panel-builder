import { test, expect } from '@playwright/test';

test('starts empty; Add door adds a hub with it; removing the door removes the hub', async ({ page }) => {
  await page.goto('http://localhost:5173');
  await expect(page.getByText('0 wires')).toBeVisible();
  await expect(page.locator('[data-dev]')).toHaveCount(0);
  await expect(page.getByText('0× UniFi Door Hub')).toBeVisible();

  await page.getByRole('button', { name: 'Add door' }).click();
  await page.getByRole('button', { name: 'Add door' }).click();
  await expect(page.locator('[data-dev^="hub"]')).toHaveCount(2);
  await expect(page.locator('[data-ep^="ep"]')).toHaveCount(2);

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Remove', exact: true }).click(); // Door 2 is selected
  await expect(page.locator('[data-dev^="hub"]')).toHaveCount(1);
  await expect(page.locator('[data-ep^="ep"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-dev^="hub"]')).toHaveCount(2);
});
