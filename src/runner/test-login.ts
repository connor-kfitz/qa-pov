import { chromium } from "@playwright/test";
import { stripAnsi } from "@/lib/helpers";
import { routeBypass, signIn } from "../../playwright/sign-in";
import type { LoginCheckInput, LoginCheckResult } from "@/types/shared.types";

const stepTimeoutMs = 20_000;

async function checkLogin(input: LoginCheckInput): Promise<LoginCheckResult> {
  const browser = await chromium.launch();
  let step = "start the browser";
  try {
    const context = await browser.newContext({ baseURL: input.baseUrl });
    if (input.bypassSecret) await routeBypass(context, input.baseUrl, input.bypassSecret);
    const page = await context.newPage();
    page.setDefaultTimeout(stepTimeoutMs);

    try {
      const loginPath = await signIn(page, input, input.email, input.password, (current) => (step = current));
      return { ok: true, message: `Signed in. ${loginPath} redirected to ${new URL(page.url()).pathname}.` }
    } catch (err) {
      return { ok: false, message: describeFailure(step, new URL(page.url()).pathname, err) }
    }
  } finally {
    await browser.close();
  }
}

function describeFailure(step: string, path: string, err: unknown) {
  if (step === "leave the login page") return `Still on ${path} after ${stepTimeoutMs / 1000}s. Check the email and password.`;
  if (step === "open the login page") return `Couldn't open the login page: ${stripAnsi(err instanceof Error ? err.message : String(err)).split("\n")[0]}`;
  return `Couldn't ${step} on ${path}. Check the login path.`;
}

async function readStdin() {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

readStdin()
  .then((raw) => checkLogin(JSON.parse(raw)))
  .then((result) => {
    console.log(JSON.stringify(result));
    process.exit(0);
  });
