import type { ReactNode } from "react";

/** The box and headings of a table. On narrow screens it scrolls sideways by itself. */
export function Table({ headings, children }: { headings: ReactNode[]; children: ReactNode }) {
  return (
    // relative keeps the texts for screen readers inside of what scrolls.
    <div className="relative min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-b-2 bg-card">
      <table className="w-full min-w-lg text-left text-sm">
        <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
          <tr>
            {headings.map((heading, i) => (
              <th key={i} scope="col" className="px-4 py-2.5 font-medium">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">{children}</tbody>
      </table>
    </div>
  );
}
