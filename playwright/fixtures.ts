import { test as base } from "@playwright/test";
import { bypassSecret, loadRunTargetSync } from "../src/lib/app-config";
import { routeBypass } from "./sign-in";

const secret = bypassSecret(loadRunTargetSync().env);

export const test = base.extend({
  context: async ({ context, baseURL }, provide) => {
    if (secret && baseURL) await routeBypass(context, baseURL, secret);
    await provide(context);
  }
});

export { expect } from "@playwright/test";
