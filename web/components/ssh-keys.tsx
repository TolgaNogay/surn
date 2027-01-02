"use client";

import { DIconCheck, DIconCopy, DIconKey, DIconPlus } from "@dokedu/icons/react";
import { useState } from "react";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

export function SSHKeysPage() {
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(api.sshKeys);
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<number>();
  const [copiedId, setCopiedId] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  async function copyPub(id: number, pub: string) {
    try {
      if (!(await copyToClipboard(pub))) throw new Error("copy failed");
      setCopiedId(id);
      setTimeout(() => setCopiedId(undefined), 2000);
    } catch {
      setFailure(new ApiError(0, "copy_failed"));
    }
  }

  async function remove(id: number) {
    if (asking !== id) {
      setAsking(id);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await api.deleteSSHKey(id);
      setAsking(undefined);
      await reload();
    } catch (e) {
      setAsking(undefined);
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{t("ssh.description")}</p>
        <Button size="lg" onClick={() => setAdding(true)}>
          <DIconPlus />
          {t("ssh.add")}
        </Button>
      </div>

      <FormError problem={failure} />

      {data.length === 0 ? (
        <EmptyPage icon={DIconKey} title={t("ssh.emptyTitle")} text={t("ssh.emptyText")} />
      ) : (
        <SettingsCard title={t("menu.sshKeys")}>
          {data.map((key) => (
            <div key={key.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{key.name}</p>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                    {key.fingerprint} ·{" "}
                    {new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(key.createdAt * 1000)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => void copyPub(key.id, key.publicKey)}>
                    {copiedId === key.id ? <DIconCheck /> : <DIconCopy />}
                    {t(copiedId === key.id ? "twoFactor.copied" : "twoFactor.copy")}
                  </Button>
                  {asking === key.id && (
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => setAsking(undefined)}>
                      {t("action.cancel")}
                    </Button>
                  )}
                  <Button variant="destructive" size="sm" disabled={busy} onClick={() => void remove(key.id)}>
                    {t(asking === key.id ? "action.confirmDelete" : "profile.remove")}
                  </Button>
                </div>
              </div>
              <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-2.5 font-mono text-xs text-muted-foreground">
                {key.publicKey}
              </pre>
            </div>
          ))}
        </SettingsCard>
      )}

      {adding && (
        <AddSSHKeyDialog
          onClose={() => setAdding(false)}
          onCreated={async () => {
            setAdding(false);
            await reload();
          }}
        />
      )}
    </div>
  );
}

const keyNameExample = "github-deploy";

function AddSSHKeyDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => Promise<void> }) {
  const t = useText();
  const [name, setName] = useState("");
  const [privateKey, setPrivateKey] = useState("");

  async function submit() {
    await api.createSSHKey(name, privateKey);
    await onCreated();
  }

  return (
    <FormDialog
      icon={DIconKey}
      title={t("ssh.add")}
      text={t("ssh.addText")}
      submitLabel={t("action.create")}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("projects.name")}
            placeholder={keyNameExample}
            autoComplete="off"
            required
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            name="privateKey"
            label={t("ssh.privateKey")}
            hint={t("ssh.privateKeyHint")}
            multiline
            autoComplete="off"
            spellCheck={false}
            error={errors.privateKey}
            value={privateKey}
            onChange={(e) => setPrivateKey(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}
