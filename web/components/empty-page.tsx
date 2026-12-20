import type { Icon } from "@dokedu/icons/react";

export function EmptyPage({ icon: PageIcon, title, text }: { icon: Icon; title: string; text: string }) {
  return (
    <div className="grid flex-1 place-items-center rounded-xl border border-dashed p-8 text-center">
      <div className="space-y-1">
        <PageIcon className="mx-auto mb-4 size-10 text-muted-foreground/60" strokeWidth={1} />
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}
