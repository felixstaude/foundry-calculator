import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: 'e2e',
  timeout: 30000,
  use: {
    baseURL: `http://localhost:${port}/foundry-calculator/`,
    trace: 'off',
    // Lets a pre-installed Chromium be used locally; CI installs its own.
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}/foundry-calculator/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
