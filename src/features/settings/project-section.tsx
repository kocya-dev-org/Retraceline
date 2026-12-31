import { useLiveQuery } from "dexie-react-hooks";
import type { FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createProject } from "@/db/projects";
import { db } from "@/db/schema";
import { ProjectEditor } from "./project-editor";
import { useAction } from "./use-action";

export function ProjectSection() {
  const projects = useLiveQuery(() => db.projects.toArray());
  const { error, pending, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get("name");
    if (typeof name !== "string" || name.trim() === "") return;
    run(async () => {
      await createProject(db, name.trim());
      form.reset();
    });
  }

  return (
    <>
      {projects
        ?.toSorted((a, b) => a.name.localeCompare(b.name))
        .map((project) => (
          <ProjectEditor key={project.id} project={project} />
        ))}
      <Card aria-labelledby="new-project-heading">
        <h2 id="new-project-heading" className="text-lg font-semibold">
          プロジェクトの追加
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted-foreground">
          分析はプロジェクト単位で行います。1つのプロジェクトに複数のリポジトリを入れられます。
        </p>
        <form onSubmit={submit} className="flex items-end gap-2">
          <Field label="プロジェクト名" name="name" required className="flex-1" />
          <Button type="submit" disabled={pending}>
            追加
          </Button>
        </form>
        {error && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </Card>
    </>
  );
}
