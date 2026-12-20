"use client";

import { useState } from "react";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { api, type Project } from "@/lib/api";

type Props = { project?: Project; onClose: () => void; onCreated?: (project: Project) => void; onChanged?: () => void };

/** Creates a project, or changes the given one. */
export function ProjectDialog({ project, onClose, onCreated, onChanged }: Props) {
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");

  async function submit() {
    if (project) {
      await api.updateProject(project.id, name, description);
      onChanged?.();
    } else {
      onCreated?.(await api.createProject(name, description));
    }
  }

  async function remove() {
    await api.deleteProject(project!.id);
    onChanged?.();
  }

  return (
    <FormDialog
      title={project ? "Proje ayarları" : "Yeni Proje"}
      submitLabel={project ? "Kaydet" : "Oluştur"}
      onSubmit={submit}
      onClose={onClose}
      deletion={project && { label: "Projeyi sil", run: remove }}
    >
      {(errors) => (
        <>
          <Field name="name" label="Proje adı" autoComplete="off" required error={errors.name} value={name} onChange={(e) => setName(e.target.value)} />
          <Field
            name="description"
            label="Açıklama (isteğe bağlı)"
            autoComplete="off"
            error={errors.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}
