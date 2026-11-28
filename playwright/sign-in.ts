import type { BrowserContext, Page } from "@playwright/test";
import type { LoginRoleConfig } from "../src/types/shared.types";

export async function signIn(page: Page, role: Pick<LoginRoleConfig, "loginUrl" | "selectors">, email: string, password: string, onStep: (step: string) => void = () => {}) {
  onStep("open the login page");
  await page.goto(role.loginUrl);
  const loginPath = new URL(page.url()).pathname;

  const emailField = role.selectors?.email ? page.locator(role.selectors.email) : page.getByRole("textbox", { name: /^e-?mail( address)?$/i });
  const passwordField = role.selectors?.password ? page.locator(role.selectors.password) : page.getByRole("textbox", { name: /^password$/i });
  const submit = role.selectors?.submit ? page.locator(role.selectors.submit) : page.getByRole("button", { name: /sign in|log in|login/i });

  onStep("find the email field");
  await emailField.fill(email);
  onStep("find the password field");
  await passwordField.fill(password);
  onStep("find the sign-in button");
  await submit.click();
  onStep("leave the login page");
  await page.waitForURL((url) => url.pathname !== loginPath);
  return loginPath;
}

export async function routeBypass(context: BrowserContext, baseURL: string, secret: string) {
  await context.route(`${new URL(baseURL).origin}/**`, (route) => route.continue({ headers: { ...route.request().headers(), "x-vercel-protection-bypass": secret, "x-vercel-set-bypass-cookie": "true" } }));
}
