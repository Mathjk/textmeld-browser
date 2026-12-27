import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:14272/textmeld-browser/'

export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 75_000,
  expect: { timeout: 20_000 },
  use: { baseURL, browserName: 'chromium', viewport: { width: 1366, height: 820 }, screenshot: 'only-on-failure' },
  webServer: {
    command: 'npm run preview -- --base /textmeld-browser/ --host 127.0.0.1 --port 14272 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
})
