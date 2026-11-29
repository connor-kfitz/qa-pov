import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageHeader, Skeleton } from "@/components/page-header";
import { JiraSettings } from "@/components/jira-settings";
import { ProjectForm } from "@/components/project-form";
import { findApp } from "@/db/apps";
import { loadAppConfig } from "@/lib/app-config";
import { listBranches } from "@/lib/git";
import { jiraSecretNames, loginNames, loginRoles, secretEnvNames } from "@/lib/helpers";
import { getSecrets, secretStatus } from "@/lib/secrets";

export default function EditProjectPage({ params }: PageProps<"/projects/[slug]/edit">) {
  return (
    <Suspense fallback={<Skeleton rows={6}/>}>
      <EditProject params={params}/>
    </Suspense>
  );
}

async function EditProject({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await connection();
  const config = await loadAppConfig(slug).catch(() => null);
  if (!config) notFound();

  const app = await findApp(slug);
  const emailNames = config.environments.flatMap((env) => loginRoles(config).map((role) => loginNames(slug, env, role).emailEnv));
  const jira = jiraSecretNames(slug);
  const [savedSecrets, emails, branches, jiraSaved] = await Promise.all([
    secretStatus(app?.id ?? null, secretEnvNames(config)),
    app ? getSecrets(app.id, emailNames).catch(() => ({})) : {},
    listBranches(config.repoPath),
    app ? getSecrets(app.id, [jira.baseUrl, jira.email, jira.projects]).catch((): Record<string, string> => ({})) : Promise.resolve<Record<string, string>>({})
  ]);

  return (
    <>
      <PageHeader
        title={`Edit ${config.name}`}
        crumbs={[
          { href: "/", label: "Projects" },
          { href: `/projects/${slug}`, label: config.name }
        ]}
        description="Changes apply to future runs; past runs keep the settings they ran with. Saved passwords stay hidden; type over one to replace it."
      />
      <ProjectForm project={{ config, savedSecrets, emails }} branches={branches}/>
      <JiraSettings data={{ slug, baseUrl: jiraSaved[jira.baseUrl] ?? "", email: jiraSaved[jira.email] ?? "", projects: jiraSaved[jira.projects] ?? "", tokenSaved: savedSecrets[jira.token] ?? false }}/>
    </>
  );
}
