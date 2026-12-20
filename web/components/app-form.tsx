"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useApp } from "@/components/app";
import { FormError } from "@/components/auth-shell";
import { Field, type FieldProps } from "@/components/field";
import { Button } from "@/components/ui/button";
import { api, toApiError, type ApiError, type AppInput } from "@/lib/api";
import { useText } from "@/lib/language";
import { fieldTexts } from "@/lib/text";

type Name = keyof AppInput;
type Props = {
  fields: (Omit<FieldProps, "name" | "value" | "onChange" | "error"> & { name: Name })[];
  extra?: Partial<AppInput>;
  extraDirty?: boolean;
  onSaved?: () => void;
  children?: ReactNode;
};

/** Changes some settings of the open app and leaves the others as they are. */
export function AppForm({ fields, extra, extraDirty = false, onSaved, children }: Props) {
  const t = useText();
  const { app, reload } = useApp();
  const [typed, setTyped] = useState<Partial<Record<Name, string>>>({});
  const [state, setState] = useState<{ busy?: boolean; saved?: boolean; error?: ApiError }>({});
  const errors = fieldTexts(t, state.error?.fields);
  const value = (name: Name) => typed[name] ?? String(app[name]);
  const changed = extraDirty || fields.some(({ name }) => value(name) !== String(app[name]));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState({ busy: true });
    const port = value("port").trim();
    try {
      await api.updateApp(app.id, {
        name: value("name"), description: value("description"), repo: value("repo"), branch: value("branch"), domain: value("domain"),
        // The server explains what is wrong with a port that is not a number.
        port: /^\d{1,9}$/.test(port) ? Number(port) : -1,
        ...extra,
      });
      await reload();
      setTyped({}); // the server may have tidied what was typed
      onSaved?.();
      setState({ saved: true });
    } catch (e) {
      setState({ error: toApiError(e) });
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {fields.map((field) => (
        <Field
          key={field.name}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          {...field}
          error={errors[field.name]}
          value={value(field.name)}
          onChange={(e) => {
            setState({});
            setTyped({ ...typed, [field.name]: e.target.value });
          }}
        />
      ))}
      {children}
      <FormError problem={Object.keys(errors).length === 0 ? (state.error ?? null) : null} />
      <div className="flex items-center gap-3">
        <Button type="submit" size="lg" className="px-4" disabled={!changed || state.busy}>
          {t("action.save")}
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {state.saved && t("general.saved")}
        </span>
      </div>
    </form>
  );
}
