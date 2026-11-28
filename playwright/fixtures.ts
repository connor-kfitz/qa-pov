import { test as base } from "@playwright/test";
import { bypassSecret, loadAppConfigSync } from "../src/lib/app-config";
import { routeBypass } from "./sign-in";

const secret = bypassSecret(loadAppConfigSync(process.env.QA_APP!));

export const test = base.extend({
  context: async ({ context, baseURL }, provide) => {
    if (secret && baseURL) await routeBypass(context, baseURL, secret);
    await provide(context);
  }
});

export { expect } from "@playwright/test";
