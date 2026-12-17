import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 4173);
const groupsPort = Number(process.env.E2E_GROUPS_PORT ?? 4175);

export default defineConfig({
  testDir: 'e2e',
  timeout: 30000,
  use: {
    baseURL: `http://localhost:${port}/foundry-calculator/`,
    trace: 'off',
    // Lets a pre-installed Chromium be used locally; CI installs its own.
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: [
    {
      command: `npm run build && npx vite preview --port ${port} --strictPort`,
      url: `http://localhost:${port}/foundry-calculator/`,
      reuseExistingServer: !process.env.CI,
      timeout: 120000,
    },
    {
      // The self-hosted build with groups, served by the sync server with a throwaway database.
      command: `npm run build:groups && node server/server.mjs`,
      url: `http://localhost:${groupsPort}/api/health`,
      env: { PORT: String(groupsPort), HOST: '127.0.0.1', STATIC_DIR: 'dist-groups', DATA_DIR: 'test-results/group-data' },
      reuseExistingServer: !process.env.CI,
      timeout: 120000,
    },
  ],
});
