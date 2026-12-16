import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3217";

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["**/old/**", "**/.phase1-local/**", "**/.worktrees/**"],
  workers: 1,
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: {viewport: {width: 1440, height: 980}} },
    { name: "mobile", use: {viewport: {width: 375, height: 812}, isMobile: true, hasTouch: true} },
  ],
  webServer: {
    command: "npm run start -- --port 3217",
    env: { DAYMARK_TEST: "1" },
    url: baseURL,
    reuseExistingServer: false,
  },
});
