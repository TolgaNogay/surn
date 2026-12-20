import type { Icon } from "@dokedu/icons/react";
import type { ReactNode } from "react";

export function EmptyPage({ icon: PageIcon, title, text, action }: { icon: Icon; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="grid flex-1 place-items-center rounded-xl border border-dashed p-8 text-center">
      <div className="space-y-1">
        <PageIcon className="mx-auto mb-4 size-10 text-muted-foreground/60" strokeWidth={1} />
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
        {action && <div className="pt-4">{action}</div>}
      </div>
    </div>
  );
}
