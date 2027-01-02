"use client";

import { DIconClipboard, DIconCode, DIconEye, DIconEyeOff, DIconPencil, DIconPlus, DIconVariable } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { useApp } from "@/components/app";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { RichText } from "@/components/rich-text";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, toApiError, type AppVariable, type VariableMeta, type VariableSettings } from "@/lib/api";
import { formatDeveloperDotenv, parseDeveloperDotenv, parseDotenv } from "@/lib/dotenv";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";
import { problemText } from "@/lib/text";

const example = "DATABASE_URL";
const file = ".env";

type Filter = "all" | "buildtime" | "runtime";
type Window = { name: "edit"; variable?: AppVariable } | { name: "paste" } | null;

/** The environment variables of the open app. Values come from the server only when asked for. */
export function Variables() {
  const t = useText();
  const { app, markNeedsRestart } = useApp();
  const { data, error, reload } = useLoaded(useCallback(() => api.variablesConfig(app.id), [app.id]));
  const [shown, setShown] = useState<Record<string, string>>({});
  const [window, setWindow] = useState<Window>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedNote, setSavedNote] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [devMode, setDevMode] = useState(false);
  const [devText, setDevText] = useState("");
  const [devError, setDevError] = useState<string | null>(null);

  async function withValue(meta: VariableMeta, then: (v: AppVariable) => void) {
    setFailure(null);
    try {
      const res = await api.variable(app.id, meta.name);
      then({
        name: meta.name,
        value: res.value,
        buildtime: res.buildtime ?? meta.buildtime,
        runtime: res.runtime ?? meta.runtime,
        literal: res.literal ?? meta.literal,
      });
    } catch (e) {
      setFailure(toApiError(e));
    }
  }

  function toggle(meta: VariableMeta) {
    if (meta.name in shown) {
      setShown(Object.fromEntries(Object.entries(shown).filter(([other]) => other !== meta.name)));
    } else {
      void withValue(meta, (v) => setShown((all) => ({ ...all, [meta.name]: v.value })));
    }
  }

  async function saved() {
    setWindow(null);
    setShown({});
    setSavedNote(true);
    markNeedsRestart(true);
    await reload();
  }

  async function updateSettings(next: VariableSettings) {
    setFailure(null);
    setSavedNote(false);
    setBusy(true);
    try {
      await api.setVariablesConfig(app.id, next);
      markNeedsRestart(true);
      await reload();
      setSavedNote(true);
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function openDeveloperView() {
    setFailure(null);
    setDevError(null);
    setSavedNote(false);
    setBusy(true);
    try {
      const res = await api.variablesExport(app.id);
      setDevText(formatDeveloperDotenv(res.variables));
      setDevMode(true);
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveDeveloperView() {
    setFailure(null);
    setDevError(null);
    setSavedNote(false);
    const { variables, badLine } = parseDeveloperDotenv(devText);
    if (badLine) {
      setDevError(t("variables.badLine", { line: badLine }));
      return;
    }
    setBusy(true);
    try {
      await api.replaceVariables(app.id, variables);
      setShown({});
      markNeedsRestart(true);
      await reload();
      setSavedNote(true);
    } catch (e) {
      const err = toApiError(e);
      const fieldMsg = err.fields.name ?? err.fields.value;
      if (fieldMsg) setDevError(problemText(t, { code: fieldMsg }));
      else setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={4} />;

  const { settings, variables } = data;
  const visible = variables.filter((v) => {
    if (!matches(v.name, search)) return false;
    if (filter === "buildtime") return v.buildtime;
    if (filter === "runtime") return v.runtime;
    return true;
  });

  return (
    <>
      <section className="min-w-0 rounded-2xl border border-b-2 bg-muted/50 p-1.5">
        <header className="flex flex-wrap items-center gap-2 px-3 pt-1.5 pb-2.5">
          <h2 className="mr-auto text-sm font-medium">{t("variables.settings")}</h2>
          <span role="status" className="text-xs text-muted-foreground">
            {savedNote && t("general.saved")}
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => (devMode ? setDevMode(false) : void openDeveloperView())}
          >
            <DIconCode />
            {t(devMode ? "variables.normalView" : "variables.developerView")}
          </Button>
        </header>
        {devMode ? (
          <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <p className="rounded-xl border bg-muted/40 px-3.5 py-2.5 text-sm text-muted-foreground">
              <RichText text={t("variables.devNote")} />
            </p>
            <Field
              name="dev"
              label={t("variables.devLabel")}
              multiline={14}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="font-mono text-sm"
              error={devError ?? undefined}
              value={devText}
              onChange={(e) => {
                setDevError(null);
                setSavedNote(false);
                setDevText(e.target.value);
              }}
            />
            <div className="flex items-center gap-3">
              <Button type="button" size="lg" className="px-4" disabled={busy} onClick={() => void saveDeveloperView()}>
                {t("action.save")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 text-sm font-medium">
                <span className="block leading-none">{t("variables.order")}</span>
                <ChoiceMenu
                  label={t("variables.order")}
                  className="h-10 w-full"
                  disabled={busy}
                  value={settings.order}
                  options={[
                    ["name", t("variables.orderName")],
                    ["created", t("variables.orderCreated")],
                  ]}
                  onChange={(order) => void updateSettings({ ...settings, order: order as "name" | "created" })}
                />
              </div>
              <div className="space-y-2 text-sm font-medium">
                <span className="block leading-none">{t("variables.buildSecrets")}</span>
                <ChoiceMenu
                  label={t("variables.buildSecrets")}
                  className="h-10 w-full"
                  disabled={busy}
                  value={settings.buildSecrets}
                  options={[
                    ["args", t("variables.buildSecretsArgs")],
                    ["secrets", t("variables.buildSecretsKit")],
                  ]}
                  onChange={(buildSecrets) => void updateSettings({ ...settings, buildSecrets: buildSecrets as "args" | "secrets" })}
                />
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border">
              <VariableSwitch
                label={t("variables.includeDefaults")}
                detail={t("variables.includeDefaultsHint")}
                checked={settings.includeDefaults}
                disabled={busy}
                onChange={(includeDefaults) => void updateSettings({ ...settings, includeDefaults })}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 text-sm font-medium">
                <span className="block leading-none">{t("variables.logValues")}</span>
                <ChoiceMenu
                  label={t("variables.logValues")}
                  className="h-10 w-full"
                  disabled={busy}
                  value={settings.logValues}
                  options={[
                    ["hide", t("variables.logValuesHide")],
                    ["show", t("variables.logValuesShow")],
                  ]}
                  onChange={(logValues) => void updateSettings({ ...settings, logValues: logValues as "hide" | "show" })}
                />
              </div>
            </div>
          </div>
        )}
      </section>

      <FormError problem={failure} />

      {!devMode && (
        <>
          {variables.length === 0 ? (
            <EmptyPage
              icon={DIconVariable}
              title={t("variables.emptyTitle")}
              text={t("variables.text")}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" size="lg" className="px-3" onClick={() => setWindow({ name: "paste" })}>
                    <DIconClipboard />
                    {t("variables.paste")}
                  </Button>
                  <Button size="lg" className="px-3" onClick={() => setWindow({ name: "edit" })}>
                    <DIconPlus />
                    {t("variables.new")}
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 basis-full sm:basis-52 sm:flex-1">
                  <SearchInput label={t("variables.search")} value={search} onChange={setSearch} />
                </div>
                <ChoiceMenu
                  label={t("variables.filter")}
                  className="h-9"
                  value={filter}
                  options={[
                    ["all", t("variables.filterAll")],
                    ["buildtime", t("variables.filterBuildtime")],
                    ["runtime", t("variables.filterRuntime")],
                  ]}
                  onChange={(v) => setFilter(v as Filter)}
                />
                <Button variant="outline" size="lg" className="px-3" onClick={() => setWindow({ name: "paste" })}>
                  <DIconClipboard />
                  {t("variables.paste")}
                </Button>
                <Button size="lg" className="px-3" onClick={() => setWindow({ name: "edit" })}>
                  <DIconPlus />
                  {t("variables.new")}
                </Button>
              </div>
              {visible.length === 0 ? (
                <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{t("variables.noMatches")}</div>
              ) : (
                <ul className="divide-y rounded-xl border border-b-2 bg-card text-sm">
                  {visible.map((meta) => (
                    <li key={meta.name} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5 pr-2 pl-4">
                      <span className="flex min-w-0 basis-full flex-wrap items-center gap-2 sm:basis-44 sm:flex-1">
                        <span className="font-mono text-xs font-medium break-all">{meta.name}</span>
                        {meta.buildtime && (
                          <span className="rounded-md border bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {t("variables.badgeBuild")}
                          </span>
                        )}
                        {meta.runtime && (
                          <span className="rounded-md border bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {t("variables.badgeRun")}
                          </span>
                        )}
                        {meta.literal && (
                          <span className="rounded-md border bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {t("variables.badgeLiteral")}
                          </span>
                        )}
                      </span>
                      <span className="max-h-40 min-w-0 basis-full overflow-y-auto font-mono text-xs break-all whitespace-pre-wrap text-muted-foreground sm:basis-40 sm:flex-2">
                        {shown[meta.name] ?? "••••••••"}
                      </span>
                      <span className="flex">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t(meta.name in shown ? "variables.hide" : "variables.show", { name: meta.name })}
                          onClick={() => toggle(meta)}
                        >
                          {meta.name in shown ? <DIconEyeOff /> : <DIconEye />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t("variables.editOf", { name: meta.name })}
                          onClick={() => void withValue(meta, (variable) => setWindow({ name: "edit", variable }))}
                        >
                          <DIconPencil />
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}

      {window?.name === "edit" && <VariableDialog appId={app.id} variable={window.variable} onClose={() => setWindow(null)} onSaved={saved} />}
      {window?.name === "paste" && <PasteDialog appId={app.id} onClose={() => setWindow(null)} onSaved={saved} />}
    </>
  );
}

function VariableSwitch({
  label,
  detail,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-muted/40">
      <span className="min-w-0 font-medium">
        {label}
        {detail && <span className="mt-0.5 block text-xs font-normal break-words text-muted-foreground">{detail}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden
        className="flex h-5 w-9 shrink-0 items-center rounded-full bg-muted-foreground/40 p-0.5 transition-colors peer-checked:bg-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-checked:*:translate-x-4"
      >
        <span className="size-4 rounded-full bg-white shadow-sm motion-safe:transition-transform" />
      </span>
    </label>
  );
}

type DialogProps = { appId: number; variable?: AppVariable; onClose: () => void; onSaved: () => Promise<void> };

function VariableDialog({ appId, variable, onClose, onSaved }: DialogProps) {
  const t = useText();
  const [name, setName] = useState(variable?.name ?? "");
  const [value, setValue] = useState(variable?.value ?? "");
  const [buildtime, setBuildtime] = useState(variable?.buildtime ?? false);
  const [runtime, setRuntime] = useState(variable?.runtime ?? true);
  const [literal, setLiteral] = useState(variable?.literal ?? false);
  const plain = { autoComplete: "off", autoCapitalize: "none", spellCheck: false, className: "font-mono text-sm" };
  return (
    <FormDialog
      icon={DIconVariable}
      title={t(variable ? "variables.edit" : "variables.new")}
      text={variable ? `\`${variable.name}\`` : t("variables.newText")}
      submitLabel={t(variable ? "action.save" : "action.add")}
      onClose={onClose}
      onSubmit={async () => {
        await api.setVariables(appId, [{ name, value, buildtime, runtime, literal }]);
        await onSaved();
      }}
      deletion={
        variable && {
          label: t("variables.delete"),
          run: async () => {
            await api.deleteVariable(appId, variable.name);
            await onSaved();
          },
        }
      }
    >
      {(errors) => (
        <>
          {!variable && (
            <Field name="name" label={t("variables.name")} placeholder={example} required {...plain} error={errors.name} value={name} onChange={(e) => setName(e.target.value)} />
          )}
          <Field name="value" label={t("variables.value")} multiline {...plain} error={errors.value} value={value} onChange={(e) => setValue(e.target.value)} />
          <div className="divide-y overflow-hidden rounded-xl border">
            <VariableSwitch label={t("variables.buildtime")} checked={buildtime} onChange={setBuildtime} />
            <VariableSwitch label={t("variables.runtime")} checked={runtime} onChange={setRuntime} />
            <VariableSwitch label={t("variables.literal")} checked={literal} onChange={setLiteral} />
          </div>
        </>
      )}
    </FormDialog>
  );
}

function PasteDialog({ appId, onClose, onSaved }: DialogProps) {
  const t = useText();
  const [text, setText] = useState("");
  const { variables, badLine } = parseDotenv(text);
  return (
    <FormDialog
      icon={DIconClipboard}
      title={t("variables.paste")}
      text={t("variables.pasteText")}
      submitLabel={t("action.add")}
      onClose={onClose}
      onSubmit={async () => {
        if (badLine) throw new ApiError(422, "form_invalid", { text: "form_invalid" });
        await api.setVariables(appId, variables);
        await onSaved();
      }}
    >
      {(errors) => (
        <Field
          name="text"
          label={file}
          multiline={8}
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="font-mono text-sm"
          error={errors.name ?? errors.value ?? (errors.text && badLine ? t("variables.badLine", { line: badLine }) : undefined)}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
    </FormDialog>
  );
}
