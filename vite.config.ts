/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { iconsPlugin } from './iconsPlugin';

export default defineConfig({
  // GitHub Pages serves the app under /foundry-calculator/.
  base: process.env.BASE_PATH ?? '/foundry-calculator/',
  plugins: [react(), tailwindcss(), iconsPlugin()],
  worker: { format: 'es' },
  test: {
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
    testTimeout: 20000,
  },
});
