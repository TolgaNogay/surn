"use client";

import { DIconClipboard, DIconEye, DIconEyeOff, DIconPencil, DIconPlus, DIconVariable } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { useApp } from "@/components/app";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError } from "@/lib/api";
import { parseDotenv, type Variable } from "@/lib/dotenv";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

const example = "DATABASE_URL";
const file = ".env";

type Window = { name: "edit"; variable?: Variable } | { name: "paste" } | null;

/** The environment variables of the open app. Values come from the server only when asked for. */
export function Variables() {
  const t = useText();
  const { app } = useApp();
  const { data: names, error, reload } = useLoaded(useCallback(() => api.variables(app.id), [app.id]));
  const [shown, setShown] = useState<Record<string, string>>({});
  const [window, setWindow] = useState<Window>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);

  async function withValue(name: string, then: (value: string) => void) {
    setFailure(null);
    try {
      then((await api.variable(app.id, name)).value);
    } catch (e) {
      setFailure(toApiError(e));
    }
  }
  function toggle(name: string) {
    if (name in shown) setShown(Object.fromEntries(Object.entries(shown).filter(([other]) => other !== name)));
    else void withValue(name, (value) => setShown((all) => ({ ...all, [name]: value })));
  }
  async function saved() {
    setWindow(null);
    setShown({});
    await reload();
  }

  if (error && !names) return <LoadError problem={error} onRetry={reload} />;
  if (!names) return null;
  const buttons = (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="lg" className="px-3" onClick={() => setWindow({ name: "paste" })}>
        <DIconClipboard />
        {t("variables.paste")}
      </Button>
      <Button size="lg" className="px-3" onClick={() => setWindow({ name: "edit" })}>
        <DIconPlus />
        {t("variables.new")}
      </Button>
    </div>
  );
  return (
    <>
      {names.length === 0 ? (
        <EmptyPage icon={DIconVariable} title={t("variables.emptyTitle")} text={t("variables.text")} action={<div className="flex justify-center">{buttons}</div>} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{t("variables.text")}</p>
            {buttons}
          </div>
          <FormError problem={failure} />
          <ul className="divide-y rounded-xl border border-b-2 bg-card text-sm">
            {names.map((name) => (
              <li key={name} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 pr-2 pl-4">
                <span className="min-w-40 flex-1 font-mono text-xs font-medium break-all">{name}</span>
                <span className="max-h-40 min-w-40 flex-2 overflow-y-auto font-mono text-xs break-all whitespace-pre-wrap text-muted-foreground">
                  {shown[name] ?? "••••••••"}
                </span>
                <span className="flex">
                  <Button variant="ghost" size="icon" aria-label={t(name in shown ? "variables.hide" : "variables.show", { name })} onClick={() => toggle(name)}>
                    {name in shown ? <DIconEyeOff /> : <DIconEye />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("variables.editOf", { name })}
                    onClick={() => void withValue(name, (value) => setWindow({ name: "edit", variable: { name, value } }))}
                  >
                    <DIconPencil />
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {window?.name === "edit" && <VariableDialog appId={app.id} variable={window.variable} onClose={() => setWindow(null)} onSaved={saved} />}
      {window?.name === "paste" && <PasteDialog appId={app.id} onClose={() => setWindow(null)} onSaved={saved} />}
    </>
  );
}

type DialogProps = { appId: number; variable?: Variable; onClose: () => void; onSaved: () => Promise<void> };

function VariableDialog({ appId, variable, onClose, onSaved }: DialogProps) {
  const t = useText();
  const [name, setName] = useState(variable?.name ?? "");
  const [value, setValue] = useState(variable?.value ?? "");
  const plain = { autoComplete: "off", autoCapitalize: "none", spellCheck: false, className: "font-mono text-sm" };
  return (
    <FormDialog
      icon={DIconVariable}
      title={t(variable ? "variables.edit" : "variables.new")}
      text={variable ? `\`${variable.name}\`` : t("variables.newText")}
      submitLabel={t(variable ? "action.save" : "action.add")}
      onClose={onClose}
      onSubmit={async () => {
        await api.setVariables(appId, [{ name, value }]);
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
