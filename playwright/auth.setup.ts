import path from "node:path";

import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { authStatePath, loadRunTargetSync } from "../src/lib/app-config";
import { loginNames } from "../src/lib/helpers";
import { test as setup } from "./fixtures";
import { signIn } from "./sign-in";

const { app, env } = loadRunTargetSync();

function saveState(page: Page, role: string) {
  const file = authStatePath(app.slug, env.branch, role);
  mkdirSync(path.dirname(file), { recursive: true });
  return page.context().storageState({ path: file });
}

for (const [role, cfg] of Object.entries(app.roles)) {
  if ("skip" in cfg) {
    setup(`open the app as ${role}`, async ({ page }) => {
      await page.goto("/");
      await saveState(page, role);
    });
    continue;
  }

  setup(`sign in as ${role}`, async ({ page }) => {
    const names = loginNames(app.slug, env, role);
    const email = process.env[names.emailEnv];
    const password = process.env[names.passwordEnv];
    if (!email || !password) throw new Error(`No saved login for ${role} on ${env.branch}. Add it on the project's edit page.`);

    await signIn(page, cfg, email, password);
    await saveState(page, role);
  });
}
