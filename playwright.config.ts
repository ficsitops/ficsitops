import { defineConfig, devices } from '@playwright/test';

const url = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './apps/web/test',
  use: { ...devices['Desktop Chrome'], baseURL: url },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url,
    timeout: 30_000,
  },
});
