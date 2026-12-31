import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:4173/Retraceline/";

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    trace: "retain-on-failure",
    // Playwright の版に合うブラウザを取得できない環境では、手元の Chromium を指定する
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // 公開するものと同じビルド結果を検証する。先に npm run build が必要
  webServer: {
    command: "npm run preview -- --strictPort",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
