import { expect, test, type Page } from "@playwright/test";

const knownEmail = "known.user@example.com";
const unknownEmail = "unknown.user@example.com";

async function openRecoveryFlow(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Account recovery" })).toBeVisible();
}

async function submitRecoveryRequest(page: Page, email: string) {
  await openRecoveryFlow(page);

  const emailField = page.getByRole("textbox", { name: /email/i });
  await expect(emailField).toBeVisible();
  await emailField.fill(email);

  const submitButton = page.getByRole("button", { name: /recover|reset|send/i });
  await expect(submitButton).toBeEnabled();
  await submitButton.click();
}

function recoveryFeedback(page: Page) {
  return page.locator('[role="status"], [role="alert"]').first();
}

test("[SCRUM-5] Existing account can request account recovery and sees the neutral confirmation message", async ({ page }) => {
  await submitRecoveryRequest(page, knownEmail);

  const confirmation = recoveryFeedback(page);
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText(/./);
  await expect(confirmation).not.toContainText(/does not exist|not found|unknown email|no account/i);
});

test("[SCRUM-5] Unknown email returns the same neutral confirmation message as an existing account", async ({ browser }) => {
  const knownPage = await browser.newPage();
  await submitRecoveryRequest(knownPage, knownEmail);
  const knownConfirmation = recoveryFeedback(knownPage);
  await expect(knownConfirmation).toBeVisible();
  const knownMessage = (await knownConfirmation.textContent())?.trim();
  expect(knownMessage).toBeTruthy();

  const unknownPage = await browser.newPage();
  await submitRecoveryRequest(unknownPage, unknownEmail);
  const unknownConfirmation = recoveryFeedback(unknownPage);
  await expect(unknownConfirmation).toBeVisible();
  await expect(unknownConfirmation).toHaveText(knownMessage ?? "");
});

test("[SCRUM-5] Recovery request triggers the recovery mechanism for a known account", async ({ page }) => {
  await openRecoveryFlow(page);

  const emailField = page.getByRole("textbox", { name: /email/i });
  await expect(emailField).toBeVisible();
  await emailField.fill(knownEmail);

  const recoveryRequest = page.waitForRequest((request) => {
    const { pathname } = new URL(request.url());
    return request.method() === "POST" && /recover|reset|forgot-password/i.test(pathname);
  });

  const submitButton = page.getByRole("button", { name: /recover|reset|send/i });
  await expect(submitButton).toBeEnabled();
  await submitButton.click();

  const request = await recoveryRequest;
  expect(request.postData() ?? "").toContain(knownEmail);
});
