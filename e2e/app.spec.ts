import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const VERSION = 'v0.6.0.26518';
const fixture = (f: string) => readFileSync(new URL(`../test/fixtures/${f}`, import.meta.url), 'utf8');

/** Serves the data repo from the test fixtures so the test needs no network. logistics.json is 404 unless given. */
async function mockData(page: Page, logistics?: object) {
  await page.unrouteAll();
  await page.route('**/foundry-recipe-data/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/logistics.json')) {
      return logistics ? route.fulfill({ json: logistics }) : route.fulfill({ status: 404, body: 'Not found' });
    }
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

  await page.getByRole('tab', { name: 'Übersicht' }).click();
  await expect(page.getByText('noch keine Daten zu Bändern und Minern')).toBeVisible();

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

  // Opens as a new factory named after the first target; the existing one stays.
  await page.getByRole('button', { name: 'Neue Fabrik' }).click();
  await page.goto('about:blank');
  await page.goto(url);
  await expect(page.getByLabel('Rate in Stück pro Minute: Science Pack I')).toBeVisible();
  const tab = page.getByRole('tablist', { name: 'Fabriken' }).getByRole('tab');
  await expect(tab).toHaveText(['Fabrik 1', 'Fabrik 2', 'Science Pack I']);
  await expect(tab.last()).toHaveAttribute('aria-selected', 'true');
  expect(page.url()).not.toContain('#p=');
});

// Test values only, not game data.
const testLogistics = {
  belts: [
    { id: 'belt_a', name: 'Test Belt A', itemsPerMinute: 120 },
    { id: 'belt_b', name: 'Test Belt B', itemsPerMinute: 240 },
  ],
  pipes: [{ id: 'pipe', name: 'Test Pipe', litersPerMinute: 1800 }],
  miners: [
    { id: 'miner_x', name: 'Test Miner X', outputs: [{ itemId: '_base_molten_te', perMinute: 360 }] },
    {
      id: 'miner_y',
      name: 'Test Miner Y',
      outputs: [
        { itemId: '_base_molten_te', perMinute: 180 },
        { itemId: '_base_molten_xf', perMinute: 450 },
      ],
    },
  ],
};

test('shows belts and miners when logistics data exists', async ({ page }) => {
  await mockData(page, testLogistics);
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Science Pack I');
  await page.keyboard.press('Enter');

  // 720 Molten Technum/min: 2 × Miner X (fastest), 4 × Miner Y when chosen.
  const technum = page.getByRole('row', { name: /Molten Technum/ });
  const minerSelect = page.getByLabel('Miner für Molten Technum');
  await expect(minerSelect).toHaveValue('miner_x');
  const minerCount = technum.getByRole('cell').last().locator('span').first();
  await expect(minerCount).toHaveText('2');
  await expect(technum).toContainText('0,4 Rohre');
  await minerSelect.selectOption('miner_y');
  await expect(minerCount).toHaveText('4');
  await expect(page.getByRole('row', { name: /Molten Xenoferrite/ })).toContainText('Test Miner Y');

  await page.getByRole('tab', { name: 'Produktion' }).click();
  await expect(page.getByText('1 Band').first()).toBeVisible();
  await page.getByLabel('Förderband').selectOption('belt_a');
  await expect(page.getByText('2 Bänder').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Graph' }).click();
  await expect(page.getByText('Technum Rods 240/min · 2 × Test Belt A')).toBeVisible({ timeout: 15000 });
});

test('maximize mode scales targets to the resource limits', async ({ page }) => {
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Science Pack I');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Molten Technum').first()).toBeVisible();

  await page.getByRole('radio', { name: 'Maximieren' }).click();
  await expect(page.getByText('Nichts begrenzt die Ziele')).toBeVisible();

  // Limit every resource the plan can switch to; each limit can bring in an alternative route.
  const limit = (item: string) => page.getByLabel(`Limit pro Minute für ${item}`);
  await limit('Molten Technum').fill('360');
  await limit('Molten Xenoferrite').fill('450');
  for (const item of ['Crystal I', 'Rubble Technum', 'Rubble Xenoferrite']) await limit(item).fill('0');

  // 60 Science Packs need 720 Technum and 900 Xenoferrite, so half fits.
  const result = page.getByRole('list', { name: 'Maximiert' });
  await expect(page.getByText('Maximiert: Faktor × 0,5')).toBeVisible();
  await expect(result).toContainText('Science Pack I');
  await expect(result).toContainText('30 /min');
  await expect(page.getByText('Nichts begrenzt die Ziele')).toHaveCount(0);

  // Back to exact: the full rate needs more than the limits allow, and the overview says which limits break.
  await page.getByRole('radio', { name: 'Genau' }).click();
  await expect(page.getByText(/nötig, aber auf .*\/min begrenzt/).first()).toBeVisible();
  await expect(page.getByText('Maximiert: Faktor')).toHaveCount(0);
});

test('factories keep separate plans and undo works per factory', async ({ page }) => {
  await page.goto('./');
  const factories = page.getByRole('tablist', { name: 'Fabriken' });
  await expect(factories.getByRole('tab', { name: 'Fabrik 1' })).toHaveAttribute('aria-selected', 'true');

  await page.getByPlaceholder('Ziel hinzufügen …').fill('Science Pack I');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Rate in Stück pro Minute: Science Pack I')).toBeVisible();

  await page.getByRole('button', { name: 'Neue Fabrik' }).click();
  await expect(factories.getByRole('tab', { name: 'Fabrik 2' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Rate in Stück pro Minute: Science Pack I')).toHaveCount(0);

  await page.getByPlaceholder('Ziel hinzufügen …').fill('Operator Bot');
  await page.keyboard.press('Enter');
  const bot = page.getByLabel('Rate in Stück pro Minute: Operator Bot');
  await expect(bot).toBeVisible();

  await factories.getByRole('tab', { name: 'Fabrik 1' }).click();
  await expect(page.getByLabel('Rate in Stück pro Minute: Science Pack I')).toBeVisible();
  await factories.getByRole('tab', { name: 'Fabrik 2' }).click();
  await expect(bot).toBeVisible();

  // Focus outside text fields, then undo the target add with the keyboard; redo with the button.
  await page.locator('h1').click();
  await page.keyboard.press('Control+z');
  await expect(bot).toHaveCount(0);
  await page.getByRole('button', { name: /^Wiederholen/ }).click();
  await expect(bot).toBeVisible();

  // Rename inline, reload: factories are persisted.
  await factories.getByRole('tab', { name: 'Fabrik 2' }).dblclick();
  await page.getByLabel('Name der Fabrik').fill('Bots');
  await page.keyboard.press('Enter');
  await page.reload();
  await expect(factories.getByRole('tab', { name: 'Bots' })).toHaveAttribute('aria-selected', 'true');
  await expect(bot).toBeVisible();
});
