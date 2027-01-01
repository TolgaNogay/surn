import type { ComponentProps, ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type FieldProps = Omit<ComponentProps<"input">, "id" | "name"> & {
  name: string;
  label: string;
  error?: string;
  /** Shown under the input when there is no error. */
  hint?: string;
  /** Colors the hint as a success. */
  ok?: boolean;
  /** Gives room for a few lines, or for that many. */
  multiline?: boolean | number;
  /** Drawn over the right edge of the input. */
  action?: ReactNode;
  labelAction?: ReactNode;
};

export function Field({ name, label, error, hint, ok, multiline, action, labelAction, className = "", ...input }: FieldProps) {
  const noteId = `${name}-note`;
  const note = error || hint;
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
        <Label htmlFor={name}>{label}</Label>
        {labelAction}
      </div>
      <div className="relative">
        <Input
          id={name}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          render={multiline ? <textarea rows={multiline === true ? 3 : multiline} /> : undefined}
          className={cn("h-10 px-3", input.readOnly && "bg-muted text-muted-foreground dark:bg-muted", multiline && "block h-auto resize-none py-2.5", className)}
          {...input}
        />
        {action}
      </div>
      {note && (
        <p
          id={noteId}
          className={`text-sm [overflow-wrap:anywhere] ${error ? "text-destructive" : ok ? "text-primary" : "text-muted-foreground"}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}
