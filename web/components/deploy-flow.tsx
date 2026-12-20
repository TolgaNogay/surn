import { Check, GitCommitHorizontal, Package, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Decorative picture of what Kloudera does, shown beside the auth forms. */
export function DeployFlow() {
  return (
    <div className="w-full max-w-md">
      <Step icon={GitCommitHorizontal} title="Kodunu gönder">
        <Log lines={["$ git push origin main"]} />
      </Step>
      <Step icon={Package} title="Kloudera hazırlasın">
        <Log lines={["Build tamam", "Sağlık kontrolü geçti", "Trafik yeni sürümde"]} />
      </Step>
      <Step icon={Check} title="Siten yayında" last>
        <div className="overflow-hidden rounded-lg bg-white">
          <p className="flex items-center gap-2 bg-teal-100 px-3 py-2 text-sm text-teal-950">
            <i className="size-2 rounded-full bg-teal-600" />
            blog.site.com
          </p>
          <div className="space-y-2 px-3 pt-4 pb-5">
            <i className="block h-4 w-1/2 rounded bg-teal-800" />
            <i className="block h-2 rounded bg-teal-100" />
            <i className="block h-2 w-3/4 rounded bg-teal-100" />
          </div>
        </div>
      </Step>
    </div>
  );
}

type StepProps = { icon: LucideIcon; title: string; last?: boolean; children: ReactNode };

function Step({ icon: Icon, title, last, children }: StepProps) {
  return (
    <div className="relative flex gap-4 pb-7 last:pb-0">
      {!last && <i className="absolute top-0 bottom-0 left-[19px] w-0.5 bg-teal-700" />}
      <span
        className={`relative grid size-10 shrink-0 place-items-center rounded-full ${last ? "bg-teal-300 text-teal-950" : "bg-teal-700"}`}
      >
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-lg leading-10 font-medium">{title}</p>
        {children}
      </div>
    </div>
  );
}

function Log({ lines }: { lines: string[] }) {
  return (
    <div className="rounded-lg bg-teal-950 px-3.5 py-2.5 font-mono text-[13px] leading-6 text-teal-100">
      {lines.map((line) => (
        <p key={line} className="truncate">
          {line}
        </p>
      ))}
    </div>
  );
}
