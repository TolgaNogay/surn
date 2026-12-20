export function EmptyPage({ title, text }: { title: string; text: string }) {
  return (
    <div className="grid flex-1 place-items-center rounded-xl border border-dashed p-8 text-center">
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}
