"use client";

import { DIconGrid, DIconShieldAlert } from "@dokedu/icons/react";
import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { PasswordInput } from "@/components/password-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, projectSettingsPath, type Project } from "@/lib/api";
import { useText } from "@/lib/language";

type Props = { project?: Project; onClose: () => void; onCreated?: (project: Project) => void; onChanged?: () => void };

/** Creates a project, or changes the given one. */
export function ProjectDialog({ project, onClose, onCreated, onChanged }: Props) {
  const t = useText();
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  async function submit() {
    if (project) {
      await api.updateProject(project.id, name, description);
      onChanged?.();
    } else {
      onCreated?.(await api.createProject(name, description));
    }
  }

  async function remove() {
    await api.deleteProject(project!.id, confirmPassword);
    onChanged?.();
  }

  if (project && confirmingDelete) {
    return (
      <FormDialog
        key="delete"
        icon={DIconShieldAlert}
        title={t("projects.delete")}
        text={t("projects.deleteConfirm", { project: project.name })}
        submitLabel={t("projects.deleteAction")}
        submitVariant="destructive"
        submitDisabled={confirmName !== project.name || confirmPassword === ""}
        onSubmit={remove}
        onClose={onClose}
        footerAction={
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="mr-auto px-3"
            onClick={() => {
              setConfirmingDelete(false);
              setConfirmName("");
              setConfirmPassword("");
            }}
          >
            {t("action.back")}
          </Button>
        }
      >
        {(errors) => (
          <>
            <Field
              name="confirmName"
              label={t("projects.deleteTypeName", { project: project.name })}
              placeholder={project.name}
              autoComplete="off"
              required
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
            />
            <PasswordInput
              name="password"
              label={t("login.password")}
              autoComplete="current-password"
              required
              error={errors.password}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </>
        )}
      </FormDialog>
    );
  }

  return (
    <FormDialog
      key="edit"
      icon={DIconGrid}
      title={t(project ? "projects.settings" : "projects.new")}
      text={project ? project.name : t("projects.newText")}
      submitLabel={t(project ? "action.save" : "action.create")}
      onSubmit={submit}
      onClose={onClose}
      footerAction={
        project && (
          <div className="mr-auto flex items-center gap-2">
            <Button type="button" variant="destructive" size="lg" className="px-3" onClick={() => setConfirmingDelete(true)}>
              {t("projects.delete")}
            </Button>
            <Link href={projectSettingsPath(project.id)} onClick={onClose} className={buttonVariants({ variant: "outline", size: "lg" })}>
              {t("projects.openSettings")}
            </Link>
          </div>
        )
      }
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
