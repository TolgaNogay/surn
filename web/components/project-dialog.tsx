"use client";

import { DIconGrid } from "@dokedu/icons/react";
import { useState } from "react";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { api, type Project } from "@/lib/api";
import { useText } from "@/lib/language";

type Props = { project?: Project; onClose: () => void; onCreated?: (project: Project) => void; onChanged?: () => void };

/** Creates a project, or changes the given one. */
export function ProjectDialog({ project, onClose, onCreated, onChanged }: Props) {
  const t = useText();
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
      icon={DIconGrid}
      title={t(project ? "projects.settings" : "projects.new")}
      text={project ? project.name : t("projects.newText")}
      submitLabel={t(project ? "action.save" : "action.create")}
      onSubmit={submit}
      onClose={onClose}
      deletion={project && { label: t("projects.delete"), run: remove }}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("projects.name")}
            placeholder={t("projects.nameExample")}
            autoComplete="off"
            required
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            name="description"
            label={t("projects.description")}
            placeholder={t("projects.descriptionExample")}
            autoComplete="off"
            multiline
            error={errors.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}
