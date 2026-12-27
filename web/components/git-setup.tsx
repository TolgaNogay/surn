"use client";

import { DIconPlug } from "@dokedu/icons/react";
import { useEffect, useEffectEvent, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { GitHubManifestDialog, startGitHubOAuth } from "@/components/integrations-github";
import { PasswordInput } from "@/components/password-input";
import { ServiceIcon } from "@/components/service-icon";
import { Button } from "@/components/ui/button";
import { api, toApiError, type ApiError, type GitConnection, type ResourceCatalogItem } from "@/lib/api";
import { useText } from "@/lib/language";

export function providerFor(id: string) {
  switch (id) {
    case "github-app": return "github";
    case "gitlab-app": return "gitlab";
    case "gitea-app": return "gitea";
    default: return null;
  }
}

const exampleOrigin = "https://codeberg.org";
const names = { github: "GitHub", gitlab: "GitLab", gitea: "Gitea / Forgejo" };

type Props = {
  item: ResourceCatalogItem;
  onClose: () => void;
  onReady: (account: GitConnection | null) => void;
};

export function GitSetup({ item, onClose, onReady }: Props) {
  const t = useText();
  const provider = providerFor(item.id);
  const [step, setStep] = useState<"check" | "confirm" | "setup">("check");
  const [error, setError] = useState<ApiError | null>(null);
  const [showLoading, setShowLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [oauth, setOAuth] = useState(false);
  const [origin, setOrigin] = useState(provider === "gitlab" ? "https://gitlab.com" : "");
  const [token, setToken] = useState("");
  const ready = useEffectEvent(onReady);

  useEffect(() => {
    if (!provider || step !== "check") return;
    let active = true;
    const timer = window.setTimeout(() => setShowLoading(true), 200);
    async function check() {
      if (provider === "github") {
        const result = await api.githubIntegrations();
        if (!active) return;
        if (result.items.length) return ready(null);
        setOAuth(result.oauthConfigured);
      } else if (provider) {
        const result = await api.gitConnection(provider);
        if (!active) return;
        if (result.connection) return ready(result.connection);
      }
      setStep("confirm");
    }
    void check().catch(err => {
      if (active) setError(toApiError(err));
    });
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [provider, step, attempt]);

  if (!provider || (step === "check" && !showLoading && !error)) return null;
  const name = names[provider];
  const icon = <ServiceIcon id={item.id} category={item.category} />;
  if (step === "setup") {
    if (provider === "github") return <GitHubManifestDialog onClose={onClose} />;
    return (
      <FormDialog
        key="setup"
        icon={DIconPlug}
        headerIcon={icon}
        title={name}
        text={t("gitSetup.scopes", { scopes: provider === "gitlab" ? "read_user, read_repository" : "read:user, read:repository" })}
        submitLabel={t("gitSetup.connect")}
        submitDisabled={!origin.trim() || !token.trim()}
        onClose={onClose}
        onSubmit={async () => onReady(await api.connectGit(provider, origin.trim(), token.trim()))}
      >
        {() => (
          <>
            <Field name="origin" label={t("gitSetup.origin")} type="url" required placeholder={exampleOrigin}
              value={origin} onChange={e => setOrigin(e.target.value)} />
            <PasswordInput name="token" label={t("githubInt.token")} autoComplete="new-password" required
              value={token} onChange={e => setToken(e.target.value)} />
          </>
        )}
      </FormDialog>
    );
  }
  return (
    <FormDialog
      key={step + attempt}
      compact
      icon={DIconPlug}
      headerIcon={icon}
      title={step === "check" ? name : t("gitSetup.ask", { name })}
      text={step === "check" ? (error ? t("gitSetup.checkFailed") : t("loading")) : t("gitSetup.explain")}
      submitLabel={error ? t("action.retry") : t("gitSetup.connect")}
      submitDisabled={step === "check" && !error}
      onClose={onClose}
      footerAction={
        <Button
          type="button"
          variant="ghost"
          className="text-muted-foreground hover:text-foreground max-sm:order-last max-sm:col-span-2 sm:mr-auto sm:-ml-3"
          onClick={() => onReady(null)}
        >
          {t("gitSetup.skip")}
        </Button>
      }
      onSubmit={async () => {
        if (error) {
          setError(null);
          setAttempt(n => n + 1);
        } else if (oauth) {
          startGitHubOAuth();
        } else {
          setStep("setup");
        }
      }}
    >
      {() => <FormError problem={error} />}
    </FormDialog>
  );
}
