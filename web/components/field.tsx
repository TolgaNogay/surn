import type { ComponentProps, ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type FieldProps = Omit<ComponentProps<"input">, "id" | "name"> & {
  name: string;
  label: string;
  error?: string;
  /** Shown under the input when there is no error. */
  hint?: string;
  /** Colors the hint as a success. */
  ok?: boolean;
  /** Drawn over the right edge of the input. */
  action?: ReactNode;
};

export function Field({ name, label, error, hint, ok, action, className = "", ...input }: FieldProps) {
  const noteId = `${name}-note`;
  const note = error || hint;
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <div className="relative">
        <Input
          id={name}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          className={`h-10 px-3 ${className}`}
          {...input}
        />
        {action}
      </div>
      {note && (
        <p
          id={noteId}
          className={`text-sm ${error ? "text-destructive" : ok ? "text-primary" : "text-muted-foreground"}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}
