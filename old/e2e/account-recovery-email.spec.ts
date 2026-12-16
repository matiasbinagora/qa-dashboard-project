import { expect, test } from "@playwright/test";

test("[SCRUM-5] Recovery email content stays neutral and does not disclose account existence", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Account recovery" })).toBeVisible();

  const emailField = page.getByRole("textbox", { name: /email/i });
  await expect(emailField).toBeVisible();
  await emailField.fill("known.user@example.com");

  const submitButton = page.getByRole("button", { name: /recover|reset|send/i });
  await expect(submitButton).toBeEnabled();
  await submitButton.click();

  const emailPreview = page.getByRole("region", { name: /recovery email/i });
  await expect(emailPreview).toBeVisible();
  await expect(emailPreview).not.toContainText(/does not exist|not found|unknown email|no account/i);
});
