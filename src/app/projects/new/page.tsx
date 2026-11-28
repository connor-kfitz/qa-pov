import { PageHeader } from "@/components/page-header";
import { ProjectForm } from "@/components/project-form";

export default function NewProjectPage() {
  return (
    <>
      <PageHeader
        title="New project"
        crumbs={[{ href: "/", label: "Projects" }]}
        description="A deployed web app to test: its main branch and live URL, where its code is, and which test logins to use. Add more environments, like develop, here or from a new run."
      />
      <ProjectForm/>
    </>
  );
}
