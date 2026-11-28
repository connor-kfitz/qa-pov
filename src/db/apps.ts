import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { primaryUrl } from "@/lib/helpers";

import type { AppConfig } from "@/types/shared.types";

export async function findApp(slug: string) {
  const [row] = await db.select().from(schema.apps).where(eq(schema.apps.slug, slug));
  return row ?? null;
}

export async function upsertApp(app: AppConfig) {
  const [row] = await db
    .insert(schema.apps)
    .values({ slug: app.slug, name: app.name, baseUrl: primaryUrl(app), repoPath: app.repoPath })
    .onConflictDoUpdate({ target: schema.apps.slug, set: { name: app.name, baseUrl: primaryUrl(app), repoPath: app.repoPath } })
    .returning();
  return row;
}
