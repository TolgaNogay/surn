"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useState, type FormEvent, type ReactNode } from "react";
import { FormError } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { ApiError, errorMessage } from "@/lib/api";

type Props = {
  title: string;
  submitLabel: string;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  /** Adds a delete button that asks once more. */
  deletion?: { label: string; run: () => Promise<void> };
  /** Receives the server's message for each field. */
  children: (errors: Record<string, string>) => ReactNode;
};

/** A form in a window. Show it by rendering it, and stop rendering it in onClose. */
export function FormDialog({ title, submitLabel, onSubmit, onClose, deletion, children }: Props) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fields = error?.fields ?? {};

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setBusy(false);
      setAsking(false);
      setError(e instanceof ApiError ? e : new ApiError(0, errorMessage(e)));
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-black/40" />
        <Dialog.Popup className="fixed inset-x-4 top-[8vh] mx-auto max-h-[84vh] max-w-md overflow-y-auto rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg outline-none sm:p-6">
          <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run(onSubmit);
            }}
            className="mt-5 space-y-5"
          >
            {children(fields)}
            <FormError message={error && Object.keys(fields).length === 0 ? error.message : ""} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="lg" disabled={busy}>
                {submitLabel}
              </Button>
              <Button variant="ghost" size="lg" onClick={onClose}>
                Vazgeç
              </Button>
              {deletion && (
                <Button
                  variant="destructive"
                  size="lg"
                  className="ml-auto"
                  disabled={busy}
                  onClick={() => (asking ? void run(deletion.run) : setAsking(true))}
                >
                  {asking ? "Evet, sil" : deletion.label}
                </Button>
              )}
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
