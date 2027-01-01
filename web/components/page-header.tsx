import type { ReactNode } from "react";

type Props = { title: string; above?: string; below?: ReactNode; beside?: ReactNode; actions?: ReactNode };

export function PageHeader({ title, above, below, beside, actions }: Props) {
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 max-w-full">
        {above && <p className="mb-1 text-sm text-muted-foreground">{above}</p>}
        <div className="flex items-center gap-1.5">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{title}</h1>
          {beside}
        </div>
        {below && <p className="mt-1 text-sm text-muted-foreground">{below}</p>}
      </div>
      {actions && <div className="flex w-full min-w-0 flex-wrap items-center gap-2 [&>*]:max-w-full sm:w-auto">{actions}</div>}
    </header>
  );
}
