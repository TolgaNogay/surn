"use client";

import { useState } from "react";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { api, type App } from "@/lib/api";

/** "https://github.com/ada/Yeni_Site.git" suggests "yeni-site". */
const suggestName = (repo: string) =>
  (repo.trim().replace(/\/+$/, "").replace(/\.git$/, "").split("/").slice(3).at(-1) ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");

type Props = { environmentId: number; app?: App; onClose: () => void; onSaved: () => void };

/** Adds an app to an environment, or changes the given one. */
export function AppDialog({ environmentId, app, onClose, onSaved }: Props) {
  const [repo, setRepo] = useState(app?.repo ?? "");
  const [typedName, setTypedName] = useState(app?.name);
  const [branch, setBranch] = useState(app?.branch ?? "main");
  const [port, setPort] = useState(String(app?.port ?? 3000));
  const [domain, setDomain] = useState(app?.domain ?? "");
  const name = typedName ?? suggestName(repo);

  async function submit() {
    // The server explains what is wrong with a port that is not a number.
    const input = { name, repo, branch, domain, port: /^\d{1,9}$/.test(port.trim()) ? Number(port) : -1 };
    if (app) await api.updateApp(app.id, input);
    else await api.createApp(environmentId, input);
    onSaved();
  }

  const plain = { autoComplete: "off", autoCapitalize: "none", spellCheck: false };
  return (
    <FormDialog
      title={app ? "Uygulama ayarları" : "Yeni Kaynak"}
      submitLabel={app ? "Kaydet" : "Ekle"}
      onSubmit={submit}
      onClose={onClose}
      deletion={
        app && {
          label: "Uygulamayı sil",
          run: async () => {
            await api.deleteApp(app.id);
            onSaved();
          },
        }
      }
    >
      {(errors) => (
        <>
          <Field
            name="repo"
            label="Repo adresi"
            placeholder="https://github.com/kullanici/repo"
            inputMode="url"
            required
            {...plain}
            error={errors.repo}
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
          />
          <Field name="name" label="Ad" required {...plain} error={errors.name} value={name} onChange={(e) => setTypedName(e.target.value)} />
          <div className="grid grid-cols-2 items-start gap-4">
            <Field name="branch" label="Branch" required {...plain} error={errors.branch} value={branch} onChange={(e) => setBranch(e.target.value)} />
            <Field name="port" label="Port" inputMode="numeric" required {...plain} error={errors.port} value={port} onChange={(e) => setPort(e.target.value)} />
          </div>
          <Field
            name="domain"
            label="Domain (isteğe bağlı)"
            placeholder="blog.ornek.com"
            inputMode="url"
            {...plain}
            error={errors.domain}
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}
