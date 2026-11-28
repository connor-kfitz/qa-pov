import { z } from "zod";
import { bypassSecretEnvName, defaultLoginNames, environmentTreeProblem, gateSteps, parseGates, savedSecretMask } from "@/lib/helpers";
import type { EnvironmentInput, NewEnvironmentInput, ProjectInput } from "@/types/dashboard.types";
import type { AppConfig, EnvironmentConfig, RoleConfig } from "@/types/shared.types";

const branchSchema = z
  .string()
  .trim()
  .min(1, "Every environment needs a branch.")
  .regex(/^[^\s~^:?*[\\]+$/, "Branch names can't contain spaces or ~ ^ : ? * [ \\.");

const roleInputSchema = z.object({
  originalName: z.string().optional(),
  name: z
    .string()
    .trim()
    .min(1, "Every role needs a name.")
    .regex(/^[a-z][a-z0-9_-]*$/, "Role names use lowercase letters, numbers, - and _ (e.g. admin)."),
  loginUrl: z.string().trim(),
  skip: z.boolean()
});

const loginInputSchema = z.object({
  role: z.string(),
  email: z.union([z.literal(""), z.email("Check the login email for each role.")]),
  password: z.string()
});

const environmentFields = {
  branch: branchSchema,
  parent: z.string().trim(),
  readOnly: z.boolean(),
  protectedPreview: z.boolean(),
  bypassSecret: z.string(),
  logins: z.array(loginInputSchema)
}

const environmentInputSchema = z.object({
  ...environmentFields,
  originalBranch: z.string().optional(),
  copyFrom: z.string().default(""),
  baseUrl: z.union([z.literal(""), z.url("Each environment URL must be a full URL, like https://develop.example.com.")])
});

export const newEnvironmentSchema = z.object({
  ...environmentFields,
  baseUrl: z.url("The new environment needs a full URL, like https://develop.example.com."),
  copyFrom: z.string()
});

export const projectInputSchema = z.object({
  name: z.string().trim().min(1, "Give the project a name."),
  repoUrl: z.union([z.literal(""), z.url("GitHub repo must be a full URL, like https://github.com/org/repo.")]),
  repoPath: z.string().trim().min(1, "Add the local repo path so the runner can read the code."),
  pauseBefore: z.array(z.enum(gateSteps)),
  roles: z.array(roleInputSchema).min(1, "Add at least one role."),
  environments: z.array(environmentInputSchema).min(1, "Add the main environment.")
});

const jsonField = z.string().transform((raw, ctx) => {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    ctx.addIssue({ code: "custom", message: "Couldn't read the form." });
    return z.NEVER;
  }
});

export function parseProjectForm(formData: FormData): ProjectInput | string {
  const fields = Object.fromEntries(formData);
  const roles = jsonField.safeParse(fields.roles);
  const environments = jsonField.safeParse(fields.environments);
  const parsed = projectInputSchema.safeParse({
    ...fields,
    pauseBefore: parseGates(formData.getAll("pauseBefore")),
    roles: roles.success ? roles.data : [],
    environments: environments.success ? environments.data : []
  });
  if (!parsed.success) return parsed.error.issues[0].message;

  const roleNames = parsed.data.roles.map((role) => role.name);
  if (new Set(roleNames).size !== roleNames.length) return "Role names must be unique.";
  const branches = parsed.data.environments.map((env) => env.branch);
  if (new Set(branches).size !== branches.length) return "Each environment needs its own branch.";
  const tree = parsed.data.environments.map((env, i) => ({ branch: env.branch, parent: i === 0 ? undefined : env.parent || undefined }));
  const missingParent = tree.find((env, i) => i > 0 && !env.parent);
  if (missingParent) return `Pick a parent environment for ${missingParent.branch}.`;
  return environmentTreeProblem(tree, branches[0]) ?? parsed.data;
}

export function parseNewEnvironment(raw: FormDataEntryValue | null): NewEnvironmentInput | string {
  const json = jsonField.safeParse(raw);
  if (!json.success) return "Couldn't read the new environment.";
  const parsed = newEnvironmentSchema.safeParse(json.data);
  return parsed.success ? parsed.data : parsed.error.issues[0].message;
}

export function buildAppConfig(slug: string, input: ProjectInput, existing: AppConfig | null): AppConfig {
  const roles = Object.fromEntries(
    input.roles.map((role): [string, RoleConfig] => {
      if (role.skip) return [role.name, { skip: true }];
      const previous = role.originalName ? existing?.roles[role.originalName] : undefined;
      const selectors = previous && !("skip" in previous) ? previous.selectors : undefined;
      return [role.name, { loginUrl: role.loginUrl || "/login", ...(selectors && { selectors }) }];
    })
  );

  return {
    slug,
    name: input.name,
    ...(input.repoUrl && { repoUrl: input.repoUrl }),
    repoPath: input.repoPath,
    mainBranch: input.environments[0].branch,
    ...(input.pauseBefore.length > 0 && { pauseBefore: input.pauseBefore }),
    roles,
    environments: input.environments.map((env, i) => {
      const previous = env.originalBranch ? existing?.environments.find((candidate) => candidate.branch === env.originalBranch) : undefined;
      return buildEnvironment(slug, input, { ...env, parent: i === 0 ? "" : env.parent }, previous);
    })
  }
}

function buildEnvironment(slug: string, input: Pick<ProjectInput, "roles">, env: Omit<EnvironmentInput, "originalBranch">, previous: EnvironmentConfig | undefined): EnvironmentConfig {
  const logins = Object.fromEntries(
    input.roles
      .filter((role) => !role.skip)
      .map((role) => {
        const kept = previous && role.originalName ? previous.logins[role.originalName] : undefined;
        return [role.name, kept ?? defaultLoginNames(slug, env.branch, role.name)];
      })
  );
  return {
    branch: env.branch,
    ...(env.parent && { parent: env.parent }),
    ...(env.baseUrl && { baseUrl: env.baseUrl }),
    readOnly: env.readOnly,
    ...(env.protectedPreview && { bypassSecretEnv: previous?.bypassSecretEnv ?? bypassSecretEnvName(slug, env.branch) }),
    logins
  }
}

export function addEnvironment(config: AppConfig, input: NewEnvironmentInput): AppConfig {
  const roles = Object.entries(config.roles).map(([name, role]) => ({ originalName: name, name, loginUrl: "skip" in role ? "" : role.loginUrl, skip: "skip" in role }));
  const env = buildEnvironment(config.slug, { roles }, { ...input, logins: [] }, undefined);
  return { ...config, environments: [...config.environments, env] }
}

export function environmentSecretUpdates(env: EnvironmentConfig, input: Pick<EnvironmentInput, "logins" | "bypassSecret">, current: Record<string, string | undefined>) {
  const updates: Record<string, string> = {};
  const set = (name: string, value: string | undefined) => {
    if (value && value !== savedSecretMask && value !== current[name]) updates[name] = value;
  }
  for (const login of input.logins) {
    const names = env.logins[login.role];
    if (!names) continue;
    set(names.emailEnv, login.email);
    set(names.passwordEnv, login.password);
  }
  if (env.bypassSecretEnv) set(env.bypassSecretEnv, input.bypassSecret);
  return updates;
}

export function secretUpdates(config: AppConfig, input: ProjectInput, current: Record<string, string | undefined>) {
  const updates: Record<string, string> = Object.assign({}, ...config.environments.map((env, i) => environmentSecretUpdates(env, input.environments[i], current)));

  input.environments.forEach((envInput, i) => {
    const sourceIndex = envInput.copyFrom ? input.environments.findIndex((candidate) => candidate.branch === envInput.copyFrom) : -1;
    if (sourceIndex === -1 || sourceIndex === i) return;
    const target = config.environments[i];
    const source = config.environments[sourceIndex];
    const typed = input.environments[sourceIndex];
    const copy = (to: string, from: string, typedValue: string | undefined) => {
      if (updates[to] || current[to]) return;
      const value = typedValue && typedValue !== savedSecretMask ? typedValue : current[from];
      if (value) updates[to] = value;
    }

    for (const [role, to] of Object.entries(target.logins)) {
      const from = source.logins[role];
      if (!from) continue;
      const login = typed.logins.find((entry) => entry.role === role);
      copy(to.emailEnv, from.emailEnv, login?.email);
      copy(to.passwordEnv, from.passwordEnv, login?.password);
    }
    if (target.bypassSecretEnv && source.bypassSecretEnv) copy(target.bypassSecretEnv, source.bypassSecretEnv, typed.bypassSecret);
  });
  return updates;
}
