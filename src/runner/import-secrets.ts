import "dotenv/config";

import { upsertApp } from "@/db/apps";
import { listAppConfigs } from "@/lib/app-config";
import { removeEnvLines } from "@/lib/env-file";
import { secretEnvNames } from "@/lib/helpers";
import { getSecrets, saveSecrets } from "@/lib/secrets";

async function main() {
  for (const config of await listAppConfigs()) {
    const values = Object.fromEntries(secretEnvNames(config).flatMap((name) => (process.env[name] ? [[name, process.env[name]!]] : [])));
    const names = Object.keys(values);
    if (names.length === 0) {
      console.log(`${config.slug}: nothing in .env to import`);
      continue;
    }

    const appRow = await upsertApp(config);
    await saveSecrets(appRow.id, values);
    const stored = await getSecrets(appRow.id, names);
    const mismatched = names.filter((name) => stored[name] !== values[name]);
    if (mismatched.length > 0) throw new Error(`${config.slug}: ${mismatched.join(", ")} didn't read back correctly, so .env was left as it was`);

    await removeEnvLines(names);
    console.log(`${config.slug}: encrypted ${names.join(", ")} into the database and removed them from .env`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
