import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ClaudeSettings } from "@/components/claude-settings";
import { PageHeader, Skeleton } from "@/components/page-header";
import { JiraSettings } from "@/components/jira-settings";
import { ProjectForm } from "@/components/project-form";
import { findApp } from "@/db/apps";
import { loadAppConfig } from "@/lib/app-config";
import { listBranches } from "@/lib/git";
import { claudeModes, claudeSecretNames, jiraSecretNames, loginNames, loginRoles, modelChoices, secretEnvNames } from "@/lib/helpers";
import { getSecrets, secretStatus } from "@/lib/secrets";

export default function EditProjectPage({ params, searchParams }: PageProps<"/projects/[slug]/edit">) {
  return (
    <Suspense fallback={<Skeleton rows={6}/>}>
      <EditProject params={params} searchParams={searchParams}/>
    </Suspense>
  );
}

async function EditProject({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ slug }, { tab }] = await Promise.all([params, searchParams]);
  await connection();
  const config = await loadAppConfig(slug).catch(() => null);
  if (!config) notFound();

  const app = await findApp(slug);
  const emailNames = config.environments.flatMap((env) => loginRoles(config).map((role) => loginNames(slug, env, role).emailEnv));
  const jira = jiraSecretNames(slug);
  const claude = claudeSecretNames(slug);
  const [savedSecrets, emails, branches, jiraSaved, claudeSaved] = await Promise.all([
    secretStatus(app?.id ?? null, secretEnvNames(config)),
    app ? getSecrets(app.id, emailNames).catch(() => ({})) : {},
    listBranches(config.repoPath),
    app ? getSecrets(app.id, [jira.baseUrl, jira.email, jira.projects]).catch((): Record<string, string> => ({})) : Promise.resolve<Record<string, string>>({}),
    app ? getSecrets(app.id, [claude.mode, claude.baseUrl, claude.auth, ...modelChoices.map((choice) => claude[choice])]).catch((): Record<string, string> => ({})) : Promise.resolve<Record<string, string>>({})
  ]);
  const claudeMode = claudeModes.find((mode) => mode === claudeSaved[claude.mode]) ?? "login";
  const claudeModels = Object.fromEntries(modelChoices.flatMap((choice) => (claudeSaved[claude[choice]] ? [[choice, claudeSaved[claude[choice]]]] : [])));

  const jiraData = { slug, baseUrl: jiraSaved[jira.baseUrl] ?? "", email: jiraSaved[jira.email] ?? "", projects: jiraSaved[jira.projects] ?? "", tokenSaved: savedSecrets[jira.token] ?? false };
  const panels = [
    { id: "claude", label: "Claude", content: <ClaudeSettings data={{ slug, mode: claudeMode, baseUrl: claudeSaved[claude.baseUrl] ?? "", auth: claudeSaved[claude.auth] === "x-api-key" ? "x-api-key" : "bearer", models: claudeModels, apiKeySaved: savedSecrets[claude.apiKey] ?? false, gatewayKeySaved: savedSecrets[claude.gatewayKey] ?? false }}/> },
    { id: "jira", label: "Jira", connected: Boolean(jiraData.baseUrl) && jiraData.tokenSaved, content: <JiraSettings data={jiraData}/> }
  ];

  return (
    <>
      <PageHeader
        title="Settings"
        crumbs={[
          { href: "/", label: "Projects" },
          { href: `/projects/${slug}`, label: config.name }
        ]}
        description="Changes apply to future runs; past runs keep the settings they ran with. Saved passwords stay hidden; type over one to replace it."
      />
      <ProjectForm project={{ config, savedSecrets, emails }} branches={branches} initialTab={typeof tab === "string" ? tab : undefined} panels={panels}/>
    </>
  );
}
