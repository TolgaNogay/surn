"use client";

import { DIconCamera } from "@dokedu/icons/react";
import { useRef, useState, type ChangeEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Avatar } from "@/components/avatar";
import { useSetUser, useUser } from "@/components/session-gate";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError, type User } from "@/lib/api";
import { useText } from "@/lib/language";
import { squarePhoto } from "@/lib/photo";

export function Profile() {
  const t = useText();
  const user = useUser();
  const setUser = useSetUser();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function save(request: () => Promise<User>) {
    setError(null);
    setBusy(true);
    try {
      setUser(await request());
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // so that the same file can be chosen again
    if (!file) return;
    let photo: Blob;
    try {
      photo = await squarePhoto(file);
    } catch {
      setError(new ApiError(0, "photo_not_opened"));
      return;
    }
    await save(() => api.setAvatar(photo));
  }

  const rows = [
    [t("register.fullName"), user.fullName],
    [t("register.username"), user.username],
    [t("register.email"), user.email],
  ];
  return (
    <div className="max-w-xl rounded-xl border bg-card px-5 sm:px-6">
      <div className="flex flex-wrap items-center gap-4 py-5">
        <Avatar user={user} className="size-16 text-xl" />
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/*" aria-label={t("profile.choose")} className="sr-only" tabIndex={-1} onChange={choose} />
          <Button variant="secondary" size="lg" disabled={busy} onClick={() => input.current?.click()}>
            <DIconCamera />
            {t(user.avatar ? "profile.change" : "profile.upload")}
          </Button>
          {user.avatar && (
            <Button variant="ghost" size="lg" disabled={busy} onClick={() => save(api.deleteAvatar)}>
              {t("profile.remove")}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <div className="pb-5">
          <FormError problem={error} />
        </div>
      )}
      <dl className="divide-y border-t">
        {rows.map(([name, value]) => (
          <div key={name} className="flex flex-wrap justify-between gap-x-4 py-4 text-sm">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="min-w-0 font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
