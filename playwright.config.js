import { defineConfig, devices } from '@playwright/test';

// PW_CHROME=/đường/dẫn/chrome  -> dùng Chrome có sẵn thay vì trình duyệt Playwright tải về
// PW_PORT=4174                 -> đổi cổng test server khi chạy nhiều agent song song
// PW_REUSE=1                   -> tái dùng server sẵn có (mặc định tắt để luôn build mới)
const exe = process.env.PW_CHROME;
const PORT = Number(process.env.PW_PORT) || 4173;

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    acceptDownloads: true,
    launchOptions: exe ? { executablePath: exe } : {},
    trace: 'retain-on-failure',
  },
  // test chạy trên bản PWA (có đủ tính năng, kể cả OCR)
  webServer: {
    command: `npm run build:pwa && npx vite preview --mode pwa --outDir dist-pwa --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: process.env.PW_REUSE === '1',
    timeout: 180_000,
  },
  projects: [
    { name: 'desktop', testIgnore: /mobile\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } } },
    { name: 'mobile', testMatch: /mobile\.spec/, use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
});
