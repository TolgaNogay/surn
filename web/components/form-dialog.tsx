"use client";

import { Dialog } from "@base-ui/react/dialog";
import { DIconClose, DIconLoader, type Icon } from "@dokedu/icons/react";
import { useState, type FormEvent, type ReactNode } from "react";
import { FormError } from "@/components/auth-shell";
import { RichText } from "@/components/rich-text";
import { Button } from "@/components/ui/button";
import { toApiError, type ApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { cn } from "@/lib/utils";
import { fieldTexts } from "@/lib/text";

type Props = {
  wide?: boolean;
  compact?: boolean;
  footerAction?: ReactNode;
  icon: Icon;
  headerIcon?: ReactNode;
  title: string;
  /** One line about what the form is for. Backticks mark code. */
  text: string;
  submitLabel: string;
  submitVariant?: "default" | "destructive";
  submitDisabled?: boolean;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  /** Adds a delete button that asks once more. */
  deletion?: { label: string; run: () => Promise<void> };
  /** Receives the text of what is wrong with each field. */
  children: (errors: Record<string, string>) => ReactNode;
};

/** A form in a window. Show it by rendering it, and stop rendering it in onClose. */
export function FormDialog({ wide, compact, footerAction, icon: TitleIcon, headerIcon, title, text, submitLabel, submitVariant = "default", submitDisabled = false, onSubmit, onClose, deletion, children }: Props) {
  const t = useText();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fields = fieldTexts(t, error?.fields);

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setBusy(false);
      setAsking(false);
      setError(toApiError(e));
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-black/40 backdrop-blur-xs duration-200 motion-safe:animate-in motion-safe:fade-in" />
        <Dialog.Viewport className="fixed inset-0 grid place-items-center p-2 sm:p-4">
          <Dialog.Popup style={wide ? { maxWidth: "42rem" } : undefined} className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-2xl outline-none duration-200 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95">
            <header className="flex items-start gap-3.5 pt-5 pr-14 pl-5 sm:pt-6 sm:pl-6">
              {headerIcon ?? (
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <TitleIcon className="size-5" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <Dialog.Title className="text-lg leading-6 font-semibold tracking-tight">{title}</Dialog.Title>
                <Dialog.Description className={cn("text-sm break-words text-muted-foreground", compact ? "mt-1.5 leading-relaxed" : "mt-0.5")}>
                  <RichText text={text} />
                </Dialog.Description>
              </div>
            </header>
            <form
              aria-busy={busy}
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void run(onSubmit);
              }}
              className="flex min-h-0 flex-col"
            >
              <div className={cn("min-h-0 space-y-5 overflow-y-auto overscroll-contain px-4 sm:px-6", compact ? "py-4 empty:py-2.5" : "py-6")}>
                {children(fields)}
                <FormError problem={Object.keys(fields).length === 0 ? error : null} />
              </div>
              <footer className={cn(
                "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-muted/50 px-4 [&>button]:max-w-full [&>button]:whitespace-normal max-sm:[&>button]:min-h-11 sm:px-6",
                compact ? "py-3.5" : "py-4",
              )}>
                {footerAction}
                {deletion && (
                  <Button
                    variant="destructive"
                    size="lg"
                    className="mr-auto px-3"
                    disabled={busy}
                    onClick={() => (asking ? void run(deletion.run) : setAsking(true))}
                  >
                    {busy ? (
                      <>
                        <DIconLoader className="motion-safe:animate-spin" />
                        {t("loading")}
                      </>
                    ) : asking ? (
                      t("action.confirmDelete")
                    ) : (
                      deletion.label
                    )}
                  </Button>
                )}
                <Button variant="outline" size="lg" className="px-3" onClick={onClose} disabled={busy}>
                  {t("action.cancel")}
                </Button>
                <Button type="submit" variant={submitVariant} size="lg" className="px-4" disabled={busy || submitDisabled}>
                  {busy ? (
                    <>
                      <DIconLoader className="motion-safe:animate-spin" />
                      {t("loading")}
                    </>
                  ) : (
                    submitLabel
                  )}
                </Button>
              </footer>
            </form>
            {/* Last, so that the first field gets the focus. */}
            <Dialog.Close
              aria-label={t("action.close")}
              render={<Button variant="ghost" size="icon" className="absolute top-4 right-4 text-muted-foreground" disabled={busy} />}
            >
              <DIconClose />
            </Dialog.Close>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
