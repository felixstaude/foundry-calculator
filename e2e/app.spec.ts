import { readFileSync } from 'node:fs';
import lz from 'lz-string';
import { expect, test } from '@playwright/test';
import { germanUi, mockData } from './mockData';

test.beforeEach(async ({ page }) => {
  await mockData(page);
  await germanUi(page);
});

test('add a target and see machines, resources and the graph', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Bediener-Bot');
  await page.keyboard.press('Enter');

  await expect(page.getByText('Geschmolzenes Technum').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Produktion' }).click();
  await expect(page.getByRole('cell', { name: 'Bediener-Bot' }).first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Strom' })).toBeVisible();

  await page.getByRole('tab', { name: 'Graph' }).click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible({ timeout: 15000 });

  await page.getByRole('tab', { name: 'Übersicht' }).click();
  await expect(page.getByText('noch keine Daten zu Bändern und Minern')).toBeVisible();
  await expect(page.getByText('Strombedarf')).toBeVisible();

  // Names follow the UI language without reloading the data.
  await page.getByRole('group', { name: 'Sprache' }).getByRole('button', { name: 'en' }).click();
  await expect(page.getByText('Molten Technum').first()).toBeVisible();
  await expect(page.getByText('Power use')).toBeVisible();

  expect(errors).toEqual([]);
});

test('falls back to the legacy export when v1 is missing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await mockData(page, { legacy: true });
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Operator Bot');
  await page.keyboard.press('Enter');

  await expect(page.getByText('Molten Technum').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Produktion' }).click();
  await expect(page.getByRole('cell', { name: 'Operator Bot' }).first()).toBeVisible();


  await page.getByRole('tab', { name: 'Übersicht' }).click();
  await expect(page.getByText('noch keine Daten zu Bändern und Minern')).toBeVisible();
  // The legacy export has no power data.
  await expect(page.getByText('Strombedarf')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('a shared link restores the plan', async ({ page }) => {
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Forschungspaket I');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Geschmolzenes Technum').first()).toBeVisible();

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Link kopieren' }).click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toContain('#s=');
  expect(url.length).toBeLessThan(200);

  // Opens as a new factory named after the first target; the existing one stays.
  await page.getByRole('button', { name: 'Neue Fabrik' }).click();
  await page.goto('about:blank');
  await page.goto(url);
  await expect(page.getByLabel('Rate in Stück pro Minute: Forschungspaket I')).toBeVisible();
  const tab = page.getByRole('tablist', { name: 'Fabriken' }).getByRole('tab');
  // Unnamed factories show their outputs; the empty one keeps its default name.
  await expect(tab).toHaveText(['Forschungspaket I', 'Fabrik 2', 'Forschungspaket I']);
  await expect(tab.last()).toHaveAttribute('aria-selected', 'true');
  expect(page.url()).not.toContain('#s=');
});

test('old long links (#p=) still open', async ({ page }) => {
  // Encoded with the original long format: lz-string of {v:1, plan} with Forschungspaket I at 60/min.
  const old = lz.compressToEncodedURIComponent(
    JSON.stringify({ v: 1, plan: { targets: [{ itemId: '_base_science_pack_i', rate: 60 }] } }),
  );
  await page.goto(`./#p=${old}`);
  await expect(page.getByLabel('Rate in Stück pro Minute: Forschungspaket I')).toBeVisible();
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
  await mockData(page, { logistics: testLogistics });
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Forschungspaket I');
  await page.keyboard.press('Enter');

  // 720 Geschmolzenes Technum/min: 2 × Miner X (fastest), 4 × Miner Y when chosen.
  const technum = page.getByRole('row', { name: /Geschmolzenes Technum/ });
  const minerSelect = page.getByLabel('Miner für Geschmolzenes Technum');
  await expect(minerSelect).toHaveValue('miner_x');
  const minerCount = technum.getByRole('cell').last().locator('span').first();
  await expect(minerCount).toHaveText('2');
  await expect(technum).toContainText('0,4 Rohre');
  await minerSelect.selectOption('miner_y');
  await expect(minerCount).toHaveText('4');
  await expect(page.getByRole('row', { name: /Geschmolzenes Xenoferrit/ })).toContainText('Test Miner Y');

  await page.getByRole('tab', { name: 'Produktion' }).click();
  await expect(page.getByText('1 Band').first()).toBeVisible();
  await page.getByLabel('Förderband').selectOption('belt_a');
  await expect(page.getByText('2 Bänder').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Graph' }).click();
  await expect(page.getByText('Technum-Stäbe 240/min · 2 × Test Belt A')).toBeVisible({ timeout: 15000 });
});

test('blast furnace from logistics data replaces molten metal imports', async ({ page }) => {
  const draft = JSON.parse(readFileSync(new URL('../test/fixtures/v1/logistics-draft-beta.json', import.meta.url), 'utf8'));
  await mockData(page, { logistics: draft });
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Technum-Stäbe');
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Produktion' }).click();
  const furnaceRow = page.getByRole('row', { name: /Hochofen: Technum/ });
  await expect(furnaceRow).toBeVisible();
  await expect(furnaceRow.getByRole('combobox')).toHaveValue('_base_blast_furnace_base_1#5');
  await expect(page.getByRole('row', { name: /Luftansaugung/ })).toBeVisible();
  await page.getByLabel('Maschinenstufe für Hochofen').selectOption('_base_blast_furnace_base_1#2');
  await expect(furnaceRow.getByRole('combobox')).toHaveValue('_base_blast_furnace_base_1#2');
});

test('maximize mode scales targets to the resource limits', async ({ page }) => {
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Forschungspaket I');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Geschmolzenes Technum').first()).toBeVisible();

  await page.getByRole('radio', { name: 'Maximieren' }).click();
  await expect(page.getByText('Nichts begrenzt die Ziele')).toBeVisible();

  // Limit every resource the plan can switch to (alternative recipes are off, so no xeno crystals).
  const limit = (item: string) => page.getByLabel(`Limit pro Minute für ${item}`);
  await limit('Geschmolzenes Technum').fill('360');
  await limit('Geschmolzenes Xenoferrit').fill('450');
  for (const item of ['Technum-Erz-Schotter', 'Xenoferrit-Erz-Schotter']) await limit(item).fill('0');

  // 60 Science Packs need 720 Technum and 900 Xenoferrite, so half fits.
  const result = page.getByRole('list', { name: 'Maximiert' });
  await expect(page.getByText('Maximiert: Faktor × 0,5')).toBeVisible();
  await expect(result).toContainText('Forschungspaket I');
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

  await page.getByPlaceholder('Ziel hinzufügen …').fill('Forschungspaket I');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Rate in Stück pro Minute: Forschungspaket I')).toBeVisible();

  // The tab title follows the outputs while the factory has no name of its own.
  await expect(factories.getByRole('tab', { name: 'Forschungspaket I' })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Neue Fabrik' }).click();
  await expect(factories.getByRole('tab', { name: 'Fabrik 2' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Rate in Stück pro Minute: Forschungspaket I')).toHaveCount(0);

  await page.getByPlaceholder('Ziel hinzufügen …').fill('Bediener-Bot');
  await page.keyboard.press('Enter');
  const bot = page.getByLabel('Rate in Stück pro Minute: Bediener-Bot');
  await expect(bot).toBeVisible();

  await factories.getByRole('tab', { name: 'Forschungspaket I' }).click();
  await expect(page.getByLabel('Rate in Stück pro Minute: Forschungspaket I')).toBeVisible();
  await factories.getByRole('tab', { name: 'Bediener-Bot' }).click();
  await expect(bot).toBeVisible();

  // Focus outside text fields, then undo the target add with the keyboard; redo with the button.
  await page.locator('h1').click();
  await page.keyboard.press('Control+z');
  await expect(bot).toHaveCount(0);
  await page.getByRole('button', { name: /^Wiederholen/ }).click();
  await expect(bot).toBeVisible();

  // Rename inline, reload: factories are persisted.
  await factories.getByRole('tab', { name: 'Bediener-Bot' }).dblclick();
  await page.getByLabel('Name der Fabrik').fill('Bots');
  await page.keyboard.press('Enter');
  await page.reload();
  await expect(factories.getByRole('tab', { name: 'Bots' })).toHaveAttribute('aria-selected', 'true');
  await expect(bot).toBeVisible();

  // Closing a tab removes that factory.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Fabrik schließen: Bots' }).click();
  await expect(factories.getByRole('tab')).toHaveText(['Forschungspaket I']);
});

test('defaults to the newest update, beta included', async ({ page }) => {
  const index = JSON.parse(readFileSync(new URL('../test/fixtures/v1/index.json', import.meta.url), 'utf8'));
  const stable = index.versions[0];
  const beta = { ...stable, version: 'v0.6.0.29665', gameVersion: '0.6.0.29665', channel: 'beta', title: 'Update 5' };
  const loaded: string[] = [];
  // Registered after mockData, so these handlers win; the beta reuses the stable fixture files.
  await page.route('**/foundry-recipe-data/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/foundry-recipe-data\//, '');
    if (path === 'v1/index.json') return route.fulfill({ json: { ...index, latest: stable.version, versions: [stable, beta] } });
    if (path.startsWith('v1/v0.6.0.29665/')) {
      loaded.push(path);
      return route.fallback({ url: route.request().url().replace('v0.6.0.29665', stable.version) });
    }
    return route.fallback();
  });

  await page.goto('./');
  const select = page.getByRole('combobox', { name: 'Spielversion' });
  await expect(select).toHaveValue('v0.6.0.29665');
  await expect(select.locator('option:checked')).toHaveText(/Update 5.*\(Beta\)/);
  expect(loaded.length).toBeGreaterThan(0);
});

test('power calculator: plants, fuel and supply chain for a power output', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const draft = JSON.parse(readFileSync(new URL('../test/fixtures/v1/logistics-draft-beta.json', import.meta.url), 'utf8'));
  await mockData(page, { logistics: draft });
  await page.goto('./');
  await page.getByRole('tab', { name: 'Strom' }).click();

  await page.getByLabel('Kraftwerk').selectOption('_base_turbine_i');
  await page.getByLabel('Leistung').fill('36');
  await page.getByLabel('Einheit').selectOption('MW');
  await page.getByLabel('Brennstoff / Dampfquelle').selectOption('_base_boiler_i:_base_coked_ignium');

  // 36 MW are 10 turbines; the chain's own use (water pumps …) needs a bit more.
  await expect(page.getByTestId('power-breakdown')).toContainText('Bedarf 36 MW + Eigenverbrauch');
  await expect(page.getByRole('listitem').filter({ hasText: /^Dampfturbine\s*10,7 \(11\)$/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Kessel: Verkoktes Ignium/ }).first()).toBeVisible();
  // Reloading keeps the inputs.
  await page.reload();
  await page.getByRole('tab', { name: 'Strom' }).click();
  await expect(page.getByLabel('Leistung')).toHaveValue('36');
  expect(errors).toEqual([]);
});

test('power calculator: solar panels with batteries for the night', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const draft = JSON.parse(readFileSync(new URL('../test/fixtures/v1/logistics-draft-beta.json', import.meta.url), 'utf8'));
  await mockData(page, { logistics: draft });
  await page.goto('./');
  await page.getByRole('tab', { name: 'Strom' }).click();
  await page.getByLabel('Kraftwerk').selectOption('_base_solar_panel_ii');
  await page.getByLabel('Leistung', { exact: true }).fill('10');
  await page.getByLabel('Einheit').selectOption('MW');

  // 10 MW around the clock: 10 MW × 1800 s / 825 s / 650 kW = 33.57 panels, 10 MW × 975 s / 1000 MJ = 9.75 batteries.
  const card = page.getByTestId('solar-storage');
  await expect(card).toContainText('33,57 (34)');
  await expect(card).toContainText('9,75 (10)');
  await expect(card).toContainText('3,44 Module pro Batterie');
  // Without the night only the daytime panels remain.
  await page.getByRole('checkbox', { name: 'Auch nachts (mit Batterien)' }).uncheck();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: /15,38 \(16\)$/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('core mining adds fracking liquid and towers', async ({ page }) => {
  const u5 = JSON.parse(readFileSync(new URL('../test/fixtures/v1/logistics-v0.6.0.29665.json', import.meta.url), 'utf8'));
  await mockData(page, { logistics: u5 });
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Mineralgestein');
  await page.keyboard.press('Enter');
  await page.getByRole('checkbox', { name: /Kernabbau/ }).check();
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Kernabbau (Fracking)' }) });
  await expect(card).toContainText('Frackingflüssigkeit');
  await expect(card).toContainText('Türmen');
  await page.getByRole('tab', { name: 'Produktion' }).click();
  await expect(page.getByRole('row', { name: /Frackingflüssigkeit/ }).first()).toBeVisible();
  // The production tab has the plan totals too, with the miners' power use.
  await expect(page.getByText('Strombedarf')).toBeVisible();
  await expect(page.getByText(/^Maschinen .* · Miner .*W$/)).toBeVisible();
  // Miners are listed on the production tab too.
  const mining = page.locator('section', { has: page.getByRole('heading', { name: /^Abbau/ }) });
  await expect(mining.getByRole('combobox', { name: 'Miner für Mineralgestein' })).toHaveValue('_base_ore_vein_miner_i');
});

test('research calculator: servers for a pack rate', async ({ page }) => {
  await mockData(page);
  await page.goto('./');
  await page.getByRole('tab', { name: 'Forschung', exact: true }).click();
  await page.getByRole('combobox', { name: 'Forschung', exact: true }).selectOption('_base_assembler_ii');
  await page.getByLabel('Vorgabe').selectOption('packs');
  await page.getByLabel('Anzahl').fill('40');
  // 15 s per pack: one server uses 4 packs/min of each type.
  await expect(page.getByTestId('research-servers')).toContainText('10');
  await page.getByRole('button', { name: 'Pakete als Ziele in die Fabrik' }).click();
  await expect(page.getByRole('tab', { name: 'Produktion' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel(/Forschungspaket II/).first()).toBeVisible();
});

test('power calculator takes the factory demand and adds the chain\'s own use', async ({ page }) => {
  const draft = JSON.parse(readFileSync(new URL('../test/fixtures/v1/logistics-draft-beta.json', import.meta.url), 'utf8'));
  await mockData(page, { logistics: draft });
  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Forschungspaket I');
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Übersicht' }).click();
  const tile = page.locator('div.rounded-lg', { has: page.getByText('Strombedarf', { exact: true }) });
  const factory = (await tile.locator('.text-2xl').textContent())!.trim();

  await page.getByRole('tab', { name: 'Strom' }).click();
  await expect(page.getByLabel('Bedarf der aktiven Fabrik übernehmen')).toBeChecked();
  await expect(page.getByTestId('power-demand')).toHaveText(factory);
  await expect(page.getByTestId('power-breakdown')).toContainText(`Bedarf ${factory} + Eigenverbrauch`);

  // Unticked, the manual input is back.
  await page.getByLabel('Bedarf der aktiven Fabrik übernehmen').uncheck();
  await expect(page.getByLabel('Leistung')).toBeVisible();
});

test('assembly line mode: own factory tabs, lines on the production tab, parts as own factories', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('./');
  await page.getByPlaceholder('Ziel hinzufügen …').fill('Fertiger');
  await page.keyboard.press('Enter');
  const tabs = page.getByRole('tablist', { name: 'Fabriken' });
  const mode = page.getByRole('group', { name: 'Modus' });
  await expect(tabs.getByRole('tab')).toHaveCount(1);

  await mode.getByRole('button', { name: 'Assembly Line' }).click();
  await expect(mode.getByRole('button', { name: 'Assembly Line' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Fertigungslinien planen' })).toBeVisible();
  await expect(tabs.getByRole('tab')).toHaveCount(1);
  await expect(tabs.getByRole('tab', { name: /Fertiger/ })).toHaveCount(0);

  // Only robots can be picked here.
  await page.getByPlaceholder('Roboter hinzufügen …').fill('Fertiger');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
  await page.getByPlaceholder('Roboter hinzufügen …').fill('Abbauroboter');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await page.getByPlaceholder('Roboter hinzufügen …').fill('');
  await page.getByRole('button', { name: '+ 1 Linie: Abbauroboter' }).click();

  await page.getByRole('tab', { name: 'Produktion' }).click();
  const card = page.locator('section', { has: page.getByRole('heading', { name: /Abbauroboter.*Linie/ }) });
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading')).toContainText('1 Linie');
  await expect(card.getByRole('row')).toHaveCount(11);
  await expect(card.getByText('fasst 400 Roboter')).toBeVisible();

  await card.getByRole('button', { name: 'Jedes Teil als eigene Fabrik' }).click();
  await expect(tabs.getByRole('tab', { name: 'Abbauroboter-Arm' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Jedes Teil als eigene Fabrik' })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: 'In dieser Fabrik herstellen' }).click();
  await expect(tabs.getByRole('tab', { name: 'Abbauroboter-Arm' })).toHaveCount(0);

  // Back to crafting: its own factory again.
  await mode.getByRole('button', { name: 'Crafting' }).click();
  await expect(tabs.getByRole('tab', { name: /Fertiger/ })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: /Abbauroboter/ })).toHaveCount(0);

  expect(errors).toEqual([]);
});
