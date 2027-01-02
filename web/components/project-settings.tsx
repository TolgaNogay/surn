"use client";

import { DIconCheck, DIconGrid, DIconShieldAlert, DIconTrash } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Breadcrumb } from "@/components/breadcrumb";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { PageHeader } from "@/components/page-header";
import { PasswordInput } from "@/components/password-input";
import { PhotoCrop } from "@/components/photo-crop";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { api, ApiError, projectIconPath, toApiError, type Project } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts } from "@/lib/text";

const iconAccept = "image/jpeg,image/png,image/webp";

export function ProjectSettings() {
  const params = useSearchParams();
  const id = Number(params.get("id"));
  return <ProjectSettingsView key={id} id={id} />;
}

function ProjectSettingsView({ id }: { id: number }) {
  const t = useText();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: projects, error, reload } = useLoaded(useCallback(() => api.projects(), []));

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [descDraft, setDescDraft] = useState<string | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const project = projects?.find((p) => p.id === id);
  const missing = (error && !projects && error.code === "not_found") || (!!projects && !project);

  useEffect(() => {
    if (missing) router.replace("/");
  }, [missing, router]);

  if (missing) return null;

  if (error && !projects) {
    return (
      <>
        <LoadError problem={error} onRetry={reload} />
        <Link href="/projects" className="mt-4 inline-block text-sm font-medium text-primary hover:underline">
          {t("environment.back")}
        </Link>
      </>
    );
  }
  if (!projects || !project) return <PageSkeleton rows={2} />;

  const curName = nameDraft ?? project.name;
  const curDesc = descDraft ?? project.description;
  const dirty = curName !== project.name || curDesc !== project.description;
  const fields = fieldTexts(t, failure?.fields);
  const iconUrl = projectIconPath(project);

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      await api.updateProject(project!.id, curName, curDesc);
      await reload();
      setNameDraft(null);
      setDescDraft(null);
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFailure(null);
    setCropFile(file);
  }

  async function removeIcon() {
    setFailure(null);
    setSaved(false);
    setBusy(true);
    try {
      await api.deleteProjectIcon(project!.id);
      await reload();
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Breadcrumb projects={projects} project={project} settingsPage />
      <PageHeader title={project.name} below={t("projects.settings")} />

      <div className="space-y-6">
        <SettingsCard
          header={
            <div className="space-y-0.5">
              <h2 className="text-sm font-medium">{t("projects.details")}</h2>
              <p className="text-xs text-muted-foreground">{t("projects.detailsHint")}</p>
            </div>
          }
        >
          <form onSubmit={(e) => void saveDetails(e)} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="project-icon-input">{t("projects.icon")}</Label>
              <div className="flex flex-wrap items-center gap-4">
                <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border bg-muted/40 text-muted-foreground">
                  {iconUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={iconUrl} alt={project.name} className="size-full object-cover" />
                  ) : (
                    <DIconGrid className="size-6" />
                  )}
                </span>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileRef}
                      id="project-icon-input"
                      type="file"
                      accept={iconAccept}
                      aria-label={t("projects.iconBrowse")}
                      className="sr-only"
                      tabIndex={-1}
                      onChange={pickFile}
                    />
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
                      {t("projects.iconBrowse")}
                    </Button>
                    {iconUrl && (
                      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void removeIcon()}>
                        <DIconTrash className="size-4" />
                        {t("profile.remove")}
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{t("projects.iconHint")}</p>
                </div>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                name="name"
                label={t("projects.name")}
                placeholder={t("projects.nameExample")}
                autoComplete="off"
                required
                error={fields.name}
                value={curName}
                onChange={(e) => {
                  setNameDraft(e.target.value);
                  setSaved(false);
                }}
              />
              <Field
                name="description"
                label={t("projects.description")}
                placeholder={t("projects.descriptionExample")}
                autoComplete="off"
                error={fields.description}
                value={curDesc}
                onChange={(e) => {
                  setDescDraft(e.target.value);
                  setSaved(false);
                }}
              />
            </div>

            {Object.keys(fields).length === 0 && <FormError problem={failure} />}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={!dirty || busy}>
                {t("action.save")}
              </Button>
              {saved && (
                <p role="status" className="inline-flex items-center gap-1.5 text-sm text-primary">
                  <DIconCheck className="size-4" />
                  {t("general.saved")}
                </p>
              )}
            </div>
          </form>
        </SettingsCard>

        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-destructive/30 bg-destructive/5 px-5 py-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-destructive">{t("projects.delete")}</h2>
            <p className="text-xs text-destructive/80">
              {project.resources > 0 ? t("projects.emptyBeforeDelete") : t("projects.deleteHint")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={busy || project.resources > 0}
            className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => setConfirmDelete(true)}
          >
            {t("projects.delete")}
          </Button>
        </section>
      </div>

      {cropFile && (
        <PhotoCrop
          file={cropFile}
          rounded={false}
          onClose={() => setCropFile(null)}
          onSave={async (blob) => {
            await api.setProjectIcon(project.id, blob);
            await reload();
            setSaved(true);
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmDeleteProject
          project={project}
          onClose={() => setConfirmDelete(false)}
          onDeleted={() => router.push("/projects")}
        />
      )}
    </>
  );
}

function ConfirmDeleteProject({
  project,
  onClose,
  onDeleted,
}: {
  project: Project;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useText();
  const [confirmName, setConfirmName] = useState("");
  const [password, setPassword] = useState("");

  async function remove() {
    await api.deleteProject(project.id, password);
    onDeleted();
  }

  return (
    <FormDialog
      icon={DIconShieldAlert}
      title={t("projects.delete")}
      text={t("projects.deleteConfirm", { project: project.name })}
      submitLabel={t("projects.deleteAction")}
      submitVariant="destructive"
      submitDisabled={confirmName !== project.name || password === ""}
      onSubmit={remove}
      onClose={onClose}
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
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}
