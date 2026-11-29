import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { and, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { updateEnvFile } from "@/lib/env-file";
import type { ProjectSecret } from "@/types/shared.types";

const algorithm = "aes-256-gcm";
const keyEnv = "QA_SECRET_KEY";

export async function saveSecrets(appId: string, values: Record<string, string>) {
  const entries = Object.entries(values);
  if (entries.length === 0) return;

  const key = await ensureKey();
  for (const [name, value] of entries) {
    const encrypted = encrypt(key, appId, name, value);
    await db
      .insert(schema.projectSecrets)
      .values({ appId, name, ...encrypted })
      .onConflictDoUpdate({ target: [schema.projectSecrets.appId, schema.projectSecrets.name], set: { ...encrypted, updatedAt: new Date() } });
  }
}

export async function getSecrets(appId: string, names: string[]) {
  if (names.length === 0) return {}
  const rows = await db.select().from(schema.projectSecrets).where(and(eq(schema.projectSecrets.appId, appId), inArray(schema.projectSecrets.name, names)));
  if (rows.length === 0) return {}

  const key = readKey();
  if (!key) throw new Error(`Saved logins can't be decrypted because ${keyEnv} is missing from .env.`);
  return Object.fromEntries(rows.map((row) => [row.name, decrypt(key, appId, row)]));
}

export async function secretStatus(appId: string | null, names: string[]) {
  const rows = appId && names.length > 0 ? await db.select({ name: schema.projectSecrets.name }).from(schema.projectSecrets).where(and(eq(schema.projectSecrets.appId, appId), inArray(schema.projectSecrets.name, names))) : [];
  return Object.fromEntries(names.map((name) => [name, rows.some((row) => row.name === name)]));
}

export async function deleteSecrets(appId: string, names: string[]) {
  if (names.length === 0) return;
  await db.delete(schema.projectSecrets).where(and(eq(schema.projectSecrets.appId, appId), inArray(schema.projectSecrets.name, names)));
}

export async function pruneSecrets(appId: string, keep: string[]) {
  const unused = keep.length > 0 ? notInArray(schema.projectSecrets.name, keep) : undefined;
  await db.delete(schema.projectSecrets).where(and(eq(schema.projectSecrets.appId, appId), unused));
}

function encrypt(key: Buffer, appId: string, name: string, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, key, iv);
  cipher.setAAD(Buffer.from(`${appId}:${name}`));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv: iv.toString("base64"), authTag: cipher.getAuthTag().toString("base64") }
}

function decrypt(key: Buffer, appId: string, row: Pick<ProjectSecret, "name" | "ciphertext" | "iv" | "authTag">) {
  try {
    const decipher = createDecipheriv(algorithm, key, Buffer.from(row.iv, "base64"));
    decipher.setAAD(Buffer.from(`${appId}:${row.name}`));
    decipher.setAuthTag(Buffer.from(row.authTag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(row.ciphertext, "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new Error(`Couldn't decrypt ${row.name}. ${keyEnv} in .env doesn't match the key it was saved with.`);
  }
}

function readKey() {
  const raw = process.env[keyEnv];
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error(`${keyEnv} must be 32 bytes, base64-encoded.`);
  return key;
}

async function ensureKey() {
  const existing = readKey();
  if (existing) return existing;

  const [saved] = await db.select({ id: schema.projectSecrets.id }).from(schema.projectSecrets).limit(1);
  if (saved) throw new Error(`Saved logins exist but ${keyEnv} is missing from .env. Restore the key, or clear the project_secrets table and re-enter the logins.`);

  const key = randomBytes(32);
  await updateEnvFile({ [keyEnv]: key.toString("base64") });
  return key;
}
