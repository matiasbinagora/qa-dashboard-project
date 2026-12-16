import { expect, test, type Page } from "@playwright/test";

const validUser = {
  email: "existing.user@example.com",
  password: "Password123!",
};

const invalidUser = {
  email: "existing.user@example.com",
  password: "wrong-password",
};

async function openLoginFlow(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /log in|login|sign in/i })).toBeVisible();
}

async function login(page: Page, credentials: { email: string; password: string }) {
  await openLoginFlow(page);

  await page.getByRole("textbox", { name: /email/i }).fill(credentials.email);
  await page.getByLabel(/password/i).fill(credentials.password);
  await page.getByRole("button", { name: /log in|login|sign in/i }).click();
}

test("[SCRUM-7] Existing user can log in with a valid email and password and reach the dashboard", async ({ page }) => {
  await login(page, validUser);

  await expect(page).toHaveURL(/dashboard/i);
  await expect(page.getByRole("heading", { name: /dashboard/i })).toBeVisible();
});

test("[SCRUM-7] Invalid credentials show a clear error and do not grant dashboard access", async ({ page }) => {
  await login(page, invalidUser);

  await expect(page.getByRole("alert")).toContainText(/invalid|incorrect|try again|unable/i);
  await expect(page).not.toHaveURL(/dashboard/i);
});

test("[SCRUM-7] Login form exposes email and password fields", async ({ page }) => {
  await openLoginFlow(page);

  await expect(page.getByRole("textbox", { name: /email/i })).toBeVisible();
  await expect(page.getByLabel(/password/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /log in|login|sign in/i })).toBeVisible();
});
