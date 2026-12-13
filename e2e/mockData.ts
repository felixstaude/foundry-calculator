import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const VERSION = 'v0.6.0.26518';
const fixture = (f: string) => readFileSync(new URL(`../test/fixtures/${f}`, import.meta.url), 'utf8');

export interface MockOptions {
  /** logistics.json content; 404 when missing. */
  logistics?: object;
  /** Serve only the legacy root layout: v1/index.json answers 404. */
  legacy?: boolean;
}

/** Serves the data repo from the test fixtures so the tests need no network. */
export async function mockData(page: Page, { logistics, legacy }: MockOptions = {}) {
  await page.unrouteAll();
  await page.route('**/foundry-recipe-data/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/foundry-recipe-data\//, '');
    if (path.endsWith('/logistics.json')) {
      return logistics ? route.fulfill({ json: logistics }) : route.fulfill({ status: 404, body: 'Not found' });
    }
    if (path.startsWith('v1/')) {
      return legacy ? route.fulfill({ status: 404, body: 'Not found' }) : route.fulfill({ contentType: 'application/json', body: fixture(path) });
    }
    const body = path === 'index.json'
      ? JSON.stringify({ latest: VERSION, versions: [{ version: VERSION, title: 'Update 4' }] })
      : fixture(path.split('/').pop()!);
    return route.fulfill({ contentType: 'application/json', body });
  });
}

/** German UI on the first load of each test. */
export async function germanUi(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('e2e-init')) {
      localStorage.setItem('e2e-init', '1');
      localStorage.setItem('foundry-calculator', JSON.stringify({ state: { lang: 'de' }, version: 1 }));
    }
  });
}
