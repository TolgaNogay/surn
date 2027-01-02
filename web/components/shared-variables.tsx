"use client";

import { DIconClipboard, DIconEye, DIconEyeOff, DIconPencil, DIconPlus, DIconVariable } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { RichText } from "@/components/rich-text";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, toApiError, type ApiError, type AppVariable, type Project, type SharedVarMeta } from "@/lib/api";
import { parseDotenv } from "@/lib/dotenv";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

type DialogState = { mode: "edit"; item?: AppVariable } | { mode: "paste" } | null;

const nameExample = "DATABASE_URL";
const dotenvLabel = ".env";

export function GlobalVariablesPage() {
  const t = useText();
  const list = useCallback(() => api.globalVariables(), []);
  const reveal = useCallback((name: string) => api.globalVariable(name), []);
  const save = useCallback((vars: AppVariable[]) => api.setGlobalVariables(vars), []);
  const remove = useCallback((name: string) => api.deleteGlobalVariable(name), []);
  return (
    <SharedVariableBoard
      hint={t("sharedVars.globalHint")}
      load={list}
      reveal={reveal}
      save={save}
      remove={remove}
    />
  );
}

export function ProjectVariablesPage() {
  const t = useText();
  const { data: projects, error, reload } = useLoaded(api.projects);
  const [selectedId, setSelectedId] = useState<number>();

  if (error && !projects) return <LoadError problem={error} onRetry={reload} />;
  if (!projects) return <PageSkeleton rows={2} />;
  if (projects.length === 0) {
    return <EmptyPage icon={DIconVariable} title={t("projects.emptyTitle")} text={t("projects.emptyText")} />;
  }

  const active = projects.find((p) => p.id === selectedId) ?? projects[0];
  return <ProjectBoard projects={projects} active={active} onSelect={(id) => setSelectedId(id)} />;
}

function ProjectBoard({
  projects,
  active,
  onSelect,
}: {
  projects: Project[];
  active: Project;
  onSelect: (id: number) => void;
}) {
  const t = useText();
  const list = useCallback(() => api.projectVariables(active.id), [active.id]);
  const reveal = useCallback((name: string) => api.projectVariable(active.id, name), [active.id]);
  const save = useCallback((vars: AppVariable[]) => api.setProjectVariables(active.id, vars), [active.id]);
  const remove = useCallback((name: string) => api.deleteProjectVariable(active.id, name), [active.id]);

  return (
    <div className="space-y-4">
      <div className="max-w-xs space-y-1.5 text-sm">
        <span className="font-medium">{t("overview.project")}</span>
        <ChoiceMenu
          label={t("overview.project")}
          className="flex h-10 w-full"
          value={String(active.id)}
          options={projects.map((p) => [String(p.id), p.name])}
          onChange={(v) => onSelect(Number(v))}
        />
      </div>
      <SharedVariableBoard
        key={active.id}
        hint={t("sharedVars.projectHint", { project: active.name })}
        load={list}
        reveal={reveal}
        save={save}
        remove={remove}
      />
    </div>
  );
}

function SharedVariableBoard({
  hint,
  load,
  reveal,
  save,
  remove,
}: {
  hint: string;
  load: () => Promise<SharedVarMeta[]>;
  reveal: (name: string) => Promise<{ name: string; value: string; buildtime: boolean; runtime: boolean; literal: boolean }>;
  save: (vars: AppVariable[]) => Promise<void>;
  remove: (name: string) => Promise<void>;
}) {
  const t = useText();
  const { data, error, reload } = useLoaded(load);
  const [shown, setShown] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<DialogState>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  async function revealItem(meta: SharedVarMeta, then: (v: AppVariable) => void) {
    setFailure(null);
    try {
      const res = await reveal(meta.name);
      then(res);
    } catch (e) {
      setFailure(toApiError(e));
    }
  }

  function toggleShow(meta: SharedVarMeta) {
    if (meta.name in shown) {
      setShown(Object.fromEntries(Object.entries(shown).filter(([k]) => k !== meta.name)));
      return;
    }
    void revealItem(meta, (v) => setShown((prev) => ({ ...prev, [meta.name]: v.value })));
  }

  async function onSaved() {
    setDialog(null);
    setShown({});
    await reload();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{hint}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" onClick={() => setDialog({ mode: "paste" })}>
            <DIconClipboard />
            {t("variables.paste")}
          </Button>
          <Button size="lg" onClick={() => setDialog({ mode: "edit" })}>
            <DIconPlus />
            {t("variables.new")}
          </Button>
        </div>
      </div>

      <FormError problem={failure} />

      {data.length === 0 ? (
        <EmptyPage icon={DIconVariable} title={t("variables.emptyTitle")} text={t("variables.text")} />
      ) : (
        <SettingsCard title={t("variables.settings")}>
          {data.map((meta) => (
            <div key={meta.name} className="flex flex-wrap items-center gap-3">
              <div className="min-w-40 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-medium">{meta.name}</span>
                  {meta.buildtime && <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">{t("variables.badgeBuild")}</span>}
                  {meta.runtime && <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">{t("variables.badgeRun")}</span>}
                  {meta.literal && <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">{t("variables.badgeLiteral")}</span>}
                </div>
                {meta.name in shown && (
                  <p className="font-mono text-xs break-all whitespace-pre-wrap text-muted-foreground">{shown[meta.name] || "—"}</p>
                )}
              </div>
              <div className="flex gap-1.5">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t(meta.name in shown ? "variables.hide" : "variables.show", { name: meta.name })}
                  onClick={() => toggleShow(meta)}
                >
                  {meta.name in shown ? <DIconEyeOff /> : <DIconEye />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("variables.editOf", { name: meta.name })}
                  onClick={() => void revealItem(meta, (item) => setDialog({ mode: "edit", item }))}
                >
                  <DIconPencil />
                </Button>
              </div>
            </div>
          ))}
        </SettingsCard>
      )}

      {dialog?.mode === "edit" && (
        <SharedEditDialog
          initial={dialog.item}
          onClose={() => setDialog(null)}
          onSave={async (v) => {
            await save([v]);
            await onSaved();
          }}
          onDelete={
            dialog.item
              ? async () => {
                  await remove(dialog.item!.name);
                  await onSaved();
                }
              : undefined
          }
        />
      )}

      {dialog?.mode === "paste" && (
        <SharedPasteDialog
          onClose={() => setDialog(null)}
          onSave={async (vars) => {
            await save(vars);
            await onSaved();
          }}
        />
      )}
    </div>
  );
}

function SharedEditDialog({
  initial,
  onClose,
  onSave,
  onDelete,
}: {
  initial?: AppVariable;
  onClose: () => void;
  onSave: (v: AppVariable) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const t = useText();
  const [name, setName] = useState(initial?.name ?? "");
  const [value, setValue] = useState(initial?.value ?? "");
  const [buildtime, setBuildtime] = useState(initial?.buildtime ?? false);
  const [runtime, setRuntime] = useState(initial?.runtime ?? true);
  const [literal, setLiteral] = useState(initial?.literal ?? false);

  return (
    <FormDialog
      icon={DIconVariable}
      title={t(initial ? "variables.edit" : "variables.new")}
      text={t("variables.newText")}
      submitLabel={t(initial ? "action.save" : "action.add")}
      onClose={onClose}
      onSubmit={() => onSave({ name, value, buildtime, runtime, literal })}
      deletion={onDelete && { label: t("variables.delete"), run: onDelete }}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("variables.name")}
            placeholder={nameExample}
            readOnly={!!initial}
            required
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            name="value"
            label={t("variables.value")}
            multiline
            autoComplete="off"
            spellCheck={false}
            error={errors.value}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <div className="space-y-2 text-sm">
            {[
              [t("variables.buildtime"), buildtime, setBuildtime],
              [t("variables.runtime"), runtime, setRuntime],
              [t("variables.literal"), literal, setLiteral],
            ].map(([label, checked, setter]) => (
              <label key={String(label)} className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={Boolean(checked)}
                  onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                />
                <span>{String(label)}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </FormDialog>
  );
}

function SharedPasteDialog({ onClose, onSave }: { onClose: () => void; onSave: (vars: AppVariable[]) => Promise<void> }) {
  const t = useText();
  const [text, setText] = useState("");
  const [lineError, setLineError] = useState<string>();

  async function submit() {
    const parsed = parseDotenv(text);
    if (parsed.badLine !== undefined) {
      setLineError(t("variables.badLine", { line: parsed.badLine }));
      return;
    }
    if (parsed.variables.length === 0) {
      onClose();
      return;
    }
    await onSave(parsed.variables);
  }

  return (
    <FormDialog
      icon={DIconClipboard}
      title={t("variables.paste")}
      text={t("variables.pasteText")}
      submitLabel={t("action.add")}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <div className="space-y-1.5">
          <Field
            name="env"
            label={dotenvLabel}
            multiline
            autoComplete="off"
            spellCheck={false}
            error={lineError ?? errors.value}
            value={text}
            onChange={(e) => {
              setLineError(undefined);
              setText(e.target.value);
            }}
          />
          <p className="text-xs text-muted-foreground">
            <RichText text={t("variables.text")} />
          </p>
        </div>
      )}
    </FormDialog>
  );
}
