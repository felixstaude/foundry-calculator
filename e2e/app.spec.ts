import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const VERSION = 'v0.6.0.26518';
const fixture = (f: string) => readFileSync(new URL(`../test/fixtures/${f}`, import.meta.url), 'utf8');

/** Serves the data repo from the test fixtures so the test needs no network. */
async function mockData(page: Page) {
  await page.route('**/foundry-recipe-data/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith('/index.json')
      ? JSON.stringify({ latest: VERSION, versions: [{ version: VERSION, title: 'Update 4' }] })
      : fixture(path.split('/').pop()!);
    return route.fulfill({ contentType: 'application/json', body });
  });
}

test.beforeEach(async ({ page }) => {
  await mockData(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem('e2e-init')) {
      localStorage.setItem('e2e-init', '1');
      localStorage.setItem('foundry-calculator', JSON.stringify({ state: { lang: 'de' }, version: 1 }));
    }
  });
});

test('add a target and see machines, resources and the graph', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Operator Bot');
  await page.keyboard.press('Enter');

  await expect(page.getByText('Molten Technum').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Produktion' }).click();
  await expect(page.getByRole('cell', { name: 'Operator Bot' }).first()).toBeVisible();

  await page.getByRole('tab', { name: 'Graph' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible({ timeout: 15000 });

  expect(errors).toEqual([]);
});

test('a shared link restores the plan', async ({ page }) => {
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Science Pack I');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Molten Technum').first()).toBeVisible();

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Link kopieren' }).click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toContain('#p=');

  await page.evaluate(() => localStorage.clear());
  await page.goto(url);
  await expect(page.getByLabel('Rate in Stück pro Minute: Science Pack I')).toBeVisible();
});
