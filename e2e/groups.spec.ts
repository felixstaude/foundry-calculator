import { expect, test, type Browser, type Page } from '@playwright/test';
import { germanUi, mockData } from './mockData';

// Runs against the group build served by the sync server (see playwright.config.ts).
const GROUPS_URL = `http://localhost:${Number(process.env.E2E_GROUPS_PORT ?? 4175)}/`;

async function open(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await mockData(page);
  await germanUi(page);
  await page.goto(GROUPS_URL);
  return page;
}

const addTarget = async (page: Page, name: string) => {
  await page.getByPlaceholder('Ziel hinzufügen …').fill(name);
  await page.keyboard.press('Enter');
};

test('two people plan the same factories through a group code', async ({ browser }) => {
  const a = await open(browser);
  await addTarget(a, 'Forschungspaket I');
  await a.getByRole('button', { name: 'Gruppe', exact: true }).click();
  await a.getByRole('button', { name: 'Neue Gruppe aus meinen Fabriken' }).click();
  const code = (await a.getByRole('dialog', { name: 'Gruppe' }).locator('.font-mono.text-base').textContent())!;
  expect(code).toMatch(/^\d{5}-\d{5}$/);
  await a.keyboard.press('Escape');

  const b = await open(browser);
  await b.getByRole('button', { name: 'Gruppe', exact: true }).click();
  await b.getByLabel('Gruppencode').fill(code.replace('-', ' '));
  await b.getByRole('button', { name: 'Beitreten' }).click();
  await expect(b.getByLabel('Rate in Stück pro Minute: Forschungspaket I')).toBeVisible();
  await expect(a.getByRole('button', { name: new RegExp(code) })).toContainText('2');

  // A change by B shows up at A, and the other way round.
  await addTarget(b, 'Bediener-Bot');
  await expect(a.getByLabel('Rate in Stück pro Minute: Bediener-Bot')).toBeVisible();
  await a.getByRole('button', { name: 'Neue Fabrik' }).click();
  await expect(b.getByRole('tablist', { name: 'Fabriken' }).getByRole('tab')).toHaveCount(2);

  // Settings are shared: hand crafting switched on by A is on for B too.
  await a.getByRole('tablist', { name: 'Fabriken' }).getByRole('tab').first().click();
  await a.getByLabel('Hand-Crafting erlauben').check();
  await expect(b.getByLabel('Hand-Crafting erlauben')).toBeChecked();

  // Back to the local factories: the group's are gone, the local ones are back.
  await b.getByRole('button', { name: new RegExp(code) }).click();
  await b.getByRole('button', { name: 'Lokal (dieser Browser)' }).click();
  await expect(b.getByLabel('Rate in Stück pro Minute: Bediener-Bot')).toHaveCount(0);
});

test('a factory can deviate from the shared settings and shows a hint', async ({ browser }) => {
  const a = await open(browser);
  await addTarget(a, 'Forschungspaket I');
  await expect(a.getByRole('note')).toHaveCount(0);
  await a.getByRole('radio', { name: 'Nur diese Fabrik' }).first().click();
  await a.getByLabel('Hand-Crafting erlauben').check();
  await expect(a.getByRole('note')).toContainText('weicht in 1 Einstellung von den Grundeinstellungen ab');
  await a.getByRole('button', { name: 'Neue Fabrik' }).click();
  await expect(a.getByLabel('Hand-Crafting erlauben')).not.toBeChecked();
  await expect(a.getByRole('note')).toHaveCount(0);
  await a.getByRole('tablist', { name: 'Fabriken' }).getByRole('tab').first().click();
  await a.getByRole('button', { name: 'Grundeinstellungen nutzen' }).click();
  await expect(a.getByLabel('Hand-Crafting erlauben')).not.toBeChecked();
  await expect(a.getByRole('note')).toHaveCount(0);
});

test('the game mod reports the research state into a group with its own mod code', async ({ browser }) => {
  const a = await open(browser);
  await addTarget(a, 'Forschungspaket I');
  await a.getByRole('button', { name: 'Gruppe', exact: true }).click();
  await a.getByRole('button', { name: 'Neue Gruppe aus meinen Fabriken' }).click();
  const dialog = a.getByRole('dialog', { name: 'Gruppe' });
  const code = (await dialog.locator('.font-mono.text-base').textContent())!.replace('-', '');
  await expect(dialog.getByTestId('mod-state')).toHaveText('Noch kein Forschungsstand aus dem Spiel.');
  await dialog.getByRole('button', { name: 'Mod-Code erzeugen' }).click();
  const mod = (await dialog.getByTestId('mod-code').textContent())!.replace('-', '');
  expect(mod).toMatch(/^\d{10}$/);
  expect(mod).not.toBe(code);

  const send = (body: unknown) => a.request.post(`${GROUPS_URL}api/mod/research`, { data: body });
  // The group code is no mod code; the answer never contains group data.
  expect((await send({ code, game: '0.6.0.26518', research: [] })).status()).toBe(404);
  const res = await send({ code: mod, game: '0.6.0.26518', research: [], unlocks: [], levels: {} });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  await expect(dialog.getByTestId('mod-state')).toContainText('0 Forschungen, Version 0.6.0.26518');
  await a.keyboard.press('Escape');

  // The plan follows the game: nothing is researched, so the research pack recipe does not run.
  await expect(a.getByLabel('Nach Forschungsstand im Spiel planen')).toBeChecked();
  await a.getByRole('tab', { name: 'Rezepte' }).click();
  await expect(a.getByText('🔒 Noch nicht erforscht').first()).toBeVisible();
  // Planning freely again (shared setting).
  await a.getByLabel('Nach Forschungsstand im Spiel planen').uncheck();
  await expect(a.getByText('🔒 Noch nicht erforscht')).toHaveCount(0);
});
