"use client";

import { DIconFolderGit } from "@dokedu/icons/react";
import { useState } from "react";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { api, type App } from "@/lib/api";
import { useText } from "@/lib/language";

/** "https://github.com/ada/Yeni_Site.git" suggests "yeni-site". */
const suggestName = (repo: string) =>
  (repo.trim().replace(/\/+$/, "").replace(/\.git$/, "").split("/").slice(3).at(-1) ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");

type Props = {
  environmentId: number;
  app?: App;
  onClose: () => void;
  onSaved: (id: number) => void;
  onDeleted?: () => void;
};

/** Adds an app to an environment, or changes the given one. */
export function AppDialog({ environmentId, app, onClose, onSaved, onDeleted }: Props) {
  const t = useText();
  const [repo, setRepo] = useState(app?.repo ?? "");
  const [typedName, setTypedName] = useState(app?.name);
  const [branch, setBranch] = useState(app?.branch ?? "");
  const [port, setPort] = useState(String(app?.port ?? 3000));
  const [domain, setDomain] = useState(app?.domain ?? "");
  const name = typedName ?? suggestName(repo);

  async function submit() {
    // The server explains what is wrong with a port that is not a number.
    const input = { name, repo, branch, domain, port: /^\d{1,9}$/.test(port.trim()) ? Number(port) : -1 };
    if (app) {
      await api.updateApp(app.id, input);
      onSaved(app.id);
    } else onSaved((await api.createApp(environmentId, input)).id);
  }

  const plain = { autoComplete: "off", autoCapitalize: "none", spellCheck: false };
  return (
    <FormDialog
      icon={DIconFolderGit}
      text={t(app ? "app.settingsText" : "resource.newText")}
      title={t(app ? "resource.settings" : "resource.new")}
      submitLabel={t(app ? "action.save" : "action.add")}
      onSubmit={submit}
      onClose={onClose}
      deletion={
        app && {
          label: t("resource.delete"),
          run: async () => {
            await api.deleteApp(app.id);
            onDeleted?.();
          },
        }
      }
    >
      {(errors) => (
        <>
          <Field
            name="repo"
            label={t("resource.repo")}
            placeholder={t("resource.repoExample")}
            inputMode="url"
            required
            {...plain}
            error={errors.repo}
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
          />
          <Field name="name" label={t("resource.name")} required {...plain} error={errors.name} value={name} onChange={(e) => setTypedName(e.target.value)} />
          <div className="grid grid-cols-2 items-start gap-4">
            <Field name="branch" label={t("resource.branch")} placeholder={t("resource.branchDefault")} {...plain} error={errors.branch} value={branch} onChange={(e) => setBranch(e.target.value)} />
            <Field name="port" label={t("resource.port")} inputMode="numeric" required {...plain} error={errors.port} value={port} onChange={(e) => setPort(e.target.value)} />
          </div>
          <Field
            name="domain"
            label={t("resource.domainOptional")}
            placeholder={t("resource.domainExample")}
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
