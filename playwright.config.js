import { defineConfig, devices } from '@playwright/test';

// PW_CHROME=/đường/dẫn/chrome  -> dùng Chrome có sẵn cho project Chromium thay vì tải về
// PW_PORT=4174                 -> đổi cổng test server khi chạy nhiều agent song song
// PW_REUSE=1                   -> tái dùng server sẵn có (mặc định tắt để luôn build mới)
// PW_CROSS=1                   -> bật thêm project firefox và webkit (Safari engine)
const exe = process.env.PW_CHROME;
const PORT = Number(process.env.PW_PORT) || 4173;
const chromeLaunch = exe ? { launchOptions: { executablePath: exe } } : {};
if (process.argv.some(a => /\b(firefox|webkit)\b/.test(a))) process.env.PW_CROSS = '1';
const cross = process.env.PW_CROSS === '1';

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    acceptDownloads: true,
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
    { name: 'desktop', testIgnore: /mobile\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 }, ...chromeLaunch } },
    { name: 'mobile', testMatch: /mobile\.spec/, use: { ...devices['iPhone 13'], browserName: 'chromium', ...chromeLaunch } },
    ...(cross ? [
      { name: 'firefox', testIgnore: [/mobile\.spec/, /perf\.spec/], use: { ...devices['Desktop Firefox'], viewport: { width: 1400, height: 900 } } },
      { name: 'webkit', testIgnore: [/mobile\.spec/, /perf\.spec/], use: { ...devices['Desktop Safari'], viewport: { width: 1400, height: 900 } } },
    ] : []),
  ],
});
