import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { germanUi, mockData } from './mockData';

async function startWith(page: Page, target: string) {
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill(target);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Geschmolzenes Technum').first()).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await mockData(page);
  await germanUi(page);
});

test('item drawer: open from the production table, navigate to an ingredient, add it as target', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await startWith(page, 'Forschungspaket I');

  await page.getByRole('tab', { name: 'Produktion' }).click();
  await page.getByRole('table').getByRole('button', { name: 'Forschungspaket I', exact: true }).click();

  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: 'Forschungspaket I' })).toBeVisible();
  const producedBy = drawer.getByRole('region', { name: 'Hergestellt durch' });
  await expect(producedBy).toContainText('Technum-Stäbe');
  await expect(producedBy.getByText('aktiv')).toBeVisible();

  await producedBy.getByRole('button', { name: 'Technum-Stäbe' }).first().click();
  await expect(drawer.getByRole('heading', { name: 'Technum-Stäbe' })).toBeVisible();
  await expect(drawer.getByText('Freigeschaltet durch: Erzveredelung')).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Verwendet in' })).toContainText('Forschungspaket I');

  await drawer.getByRole('button', { name: 'Als Ziel hinzufügen' }).click();
  await expect(drawer.getByRole('button', { name: '✓ Ist Ziel' })).toBeDisabled();
  await expect(page.getByLabel('Rate in Stück pro Minute: Technum-Stäbe')).toBeVisible();

  await drawer.getByRole('button', { name: /Zurück/ }).click();
  await expect(drawer.getByRole('heading', { name: 'Forschungspaket I' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  expect(errors).toEqual([]);
});

test('item drawer: disable a recipe, close by clicking outside', async ({ page }) => {
  await startWith(page, 'Forschungspaket I');
  await page.getByRole('button', { name: 'Forschungspaket I', exact: true }).first().click();
  const drawer = page.getByRole('dialog');
  const toggle = drawer.getByRole('checkbox', { name: 'Rezept verwenden: Forschungspaket I' });
  await toggle.uncheck();
  await expect(drawer.getByText('deaktiviert')).toBeVisible();
  await expect(page.getByText(/Kein aktiviertes Rezept stellt Forschungspaket I her/)).toBeVisible();
  await toggle.check();

  await page.getByTestId('codex-backdrop').click({ position: { x: 20, y: 300 } });
  await expect(drawer).toBeHidden();
});

test('codex tab lists, filters and opens items', async ({ page }) => {
  await startWith(page, 'Forschungspaket I');
  await page.getByRole('tab', { name: 'Kodex' }).click();
  await page.getByRole('button', { name: 'Flüssigkeiten', exact: true }).click();
  await expect(page.getByRole('tabpanel').getByRole('button', { name: /Geschmolzenes Technum/ })).toBeVisible();
  await expect(page.getByRole('tabpanel').getByRole('button', { name: /^Forschungspaket I\b/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Im Plan' }).click();
  await page.getByRole('searchbox', { name: 'Gegenstände suchen' }).fill('forschungspaket i');
  await page.getByRole('tabpanel').getByRole('button', { name: /^Forschungspaket I\b/ }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Forschungspaket I' })).toBeVisible();
});

test('CSV download and summary copy', async ({ page }) => {
  await startWith(page, 'Forschungspaket I');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Produktionstabelle als CSV herunterladen' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('foundry-production.csv');
  const csv = readFileSync((await download.path())!, 'utf8');
  expect(csv.split('\r\n')[0]).toBe('﻿Rezept;Maschine;Maschinen;Gebäude;Eingänge /min;Ausgänge /min');
  expect(csv).toMatch(/\r\nForschungspaket I;[^;]+;[\d,]+;\d+;/);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Zusammenfassung kopieren' }).click();
  await expect(page.getByRole('button', { name: '✓ Kopiert' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Ziele:\n- 60/min Forschungspaket I');
  expect(text).toContain('Geschmolzenes Technum');
  expect(text).toContain('#s=');
});

test('graph: PNG download and node click opens the drawer', async ({ page }) => {
  await startWith(page, 'Forschungspaket I');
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
