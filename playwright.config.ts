import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30000,
  use: {
    baseURL: 'http://localhost:4173/foundry-calculator/',
    trace: 'off',
    // Lets a pre-installed Chromium be used locally; CI installs its own.
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/foundry-calculator/',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
