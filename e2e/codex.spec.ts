import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const VERSION = 'v0.6.0.26518';
const fixture = (f: string) => readFileSync(new URL(`../test/fixtures/${f}`, import.meta.url), 'utf8');

/** Serves the data repo from the test fixtures (same as app.spec.ts), without logistics.json. */
async function mockData(page: Page) {
  await page.route('**/foundry-recipe-data/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/logistics.json')) return route.fulfill({ status: 404, body: 'Not found' });
    const body = path.endsWith('/index.json')
      ? JSON.stringify({ latest: VERSION, versions: [{ version: VERSION, title: 'Update 4' }] })
      : fixture(path.split('/').pop()!);
    return route.fulfill({ contentType: 'application/json', body });
  });
}

async function startWith(page: Page, target: string) {
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill(target);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Molten Technum').first()).toBeVisible();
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

test('item drawer: open from the production table, navigate to an ingredient, add it as target', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await startWith(page, 'Science Pack I');

  await page.getByRole('tab', { name: 'Produktion' }).click();
  await page.getByRole('table').getByRole('button', { name: 'Science Pack I', exact: true }).click();

  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: 'Science Pack I' })).toBeVisible();
  const producedBy = drawer.getByRole('region', { name: 'Hergestellt durch' });
  await expect(producedBy).toContainText('Technum Rods');
  await expect(producedBy.getByText('aktiv')).toBeVisible();

  await producedBy.getByRole('button', { name: 'Technum Rods' }).first().click();
  await expect(drawer.getByRole('heading', { name: 'Technum Rods' })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Verwendet in' })).toContainText('Science Pack I');

  await drawer.getByRole('button', { name: 'Als Ziel hinzufügen' }).click();
  await expect(drawer.getByRole('button', { name: '✓ Ist Ziel' })).toBeDisabled();
  await expect(page.getByLabel('Rate in Stück pro Minute: Technum Rods')).toBeVisible();

  await drawer.getByRole('button', { name: /Zurück/ }).click();
  await expect(drawer.getByRole('heading', { name: 'Science Pack I' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  expect(errors).toEqual([]);
});

test('item drawer: disable a recipe, close by clicking outside', async ({ page }) => {
  await startWith(page, 'Science Pack I');
  await page.getByRole('button', { name: 'Science Pack I', exact: true }).first().click();
  const drawer = page.getByRole('dialog');
  const toggle = drawer.getByRole('checkbox', { name: 'Rezept verwenden: Science Pack I' });
  await toggle.uncheck();
  await expect(drawer.getByText('deaktiviert')).toBeVisible();
  await expect(page.getByText(/Kein aktiviertes Rezept stellt Science Pack I her/)).toBeVisible();
  await toggle.check();

  await page.getByTestId('codex-backdrop').click({ position: { x: 20, y: 300 } });
  await expect(drawer).toBeHidden();
});

test('codex tab lists, filters and opens items', async ({ page }) => {
  await startWith(page, 'Science Pack I');
  await page.getByRole('tab', { name: 'Kodex' }).click();
  await page.getByRole('button', { name: 'Flüssigkeiten' }).click();
  await expect(page.getByRole('tabpanel').getByRole('button', { name: /Molten Technum/ })).toBeVisible();
  await expect(page.getByRole('tabpanel').getByRole('button', { name: /^Science Pack I\b/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Im Plan' }).click();
  await page.getByRole('searchbox', { name: 'Gegenstände suchen' }).fill('science pack i');
  await page.getByRole('tabpanel').getByRole('button', { name: /^Science Pack I\b/ }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Science Pack I' })).toBeVisible();
});

test('CSV download and summary copy', async ({ page }) => {
  await startWith(page, 'Science Pack I');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Produktionstabelle als CSV herunterladen' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('foundry-production.csv');
  const csv = readFileSync((await download.path())!, 'utf8');
  expect(csv.split('\r\n')[0]).toBe('﻿Rezept;Maschine;Maschinen;Gebäude;Eingänge /min;Ausgänge /min');
  expect(csv).toMatch(/\r\nScience Pack I;[^;]+;[\d,]+;\d+;/);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Zusammenfassung kopieren' }).click();
  await expect(page.getByRole('button', { name: '✓ Kopiert' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Ziele:\n- 60/min Science Pack I');
  expect(text).toContain('Molten Technum');
  expect(text).toContain('#p=');
});

test('graph: PNG download and node click opens the drawer', async ({ page }) => {
  await startWith(page, 'Science Pack I');
  await page.getByRole('tab', { name: 'Graph' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible({ timeout: 15000 });
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.getByRole('button', { name: 'Graph als PNG herunterladen' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('foundry-graph.png');
  const png = readFileSync((await download.path())!);
  expect(png.subarray(1, 4).toString()).toBe('PNG');

  const node = page.locator('.react-flow__node').first();
  const title = (await node.getAttribute('data-id'))!;
  await node.click();
  await expect(page.getByRole('dialog').getByRole('heading', { level: 2 })).toBeVisible();
  expect(title).toMatch(/^(recipe|import|target|surplus):/);
});
