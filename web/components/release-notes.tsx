import { Fragment, type ReactNode } from "react";

function safeLink(raw: string) {
  try {
    const url = new URL(raw, "https://github.com/TolgaNogay/surn-releases/");
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch { return undefined; }
}

// Render release Markdown as React elements. Raw HTML stays inert text.
function inline(text: string): ReactNode {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|!?\[[^\]]+\]\([^\s)]+\))/g).map((part, i) => {
    if (part.startsWith("`")) return <code key={i} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>;
    const link = part.match(/^!?\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const href = safeLink(link[2]);
      return href ? <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary">{link[1]}</a> : <Fragment key={i}>{link[1]}</Fragment>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function ReleaseNotes({ body }: { body: string }) {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const key = i;
    if (!line.trim()) { i++; continue; }
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++;
      blocks.push(<pre key={key} className="overflow-x-auto rounded-xl border bg-muted/50 p-4 text-sm leading-7"><code>{code.join("\n")}</code></pre>);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const Heading = heading[1].length <= 2 ? "h2" : "h3";
      blocks.push(<Heading key={key} className="pt-4 text-lg font-semibold tracking-tight text-foreground first:pt-0 sm:text-xl">{inline(heading[2])}</Heading>);
      i++; continue;
    }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) { blocks.push(<hr key={key} className="border-border" />); i++; continue; }
    if (/^\s*([-*+]\s+|\d+\.\s+)/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: ReactNode[] = [];
      const pattern = ordered ? /^\s*\d+\.\s+/ : /^\s*[-*+]\s+/;
      while (i < lines.length && pattern.test(lines[i])) {
        const text = [lines[i++].replace(pattern, "")];
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]\s+|\d+\.\s+|```)/.test(lines[i])) text.push(lines[i++].trim());
        items.push(<li key={i} className="pl-1">{inline(text.join(" "))}</li>);
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(<List key={key} className={`${ordered ? "list-decimal" : "list-disc"} space-y-2 pl-5 marker:text-primary/60`}>{items}</List>);
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push(<blockquote key={key} className="border-l-2 border-primary/30 pl-4 italic">{inline(quote.join("\n"))}</blockquote>);
      continue;
    }
    const paragraph = [lines[i++]];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*[-*+]\s|\s*\d+\.\s|>)/.test(lines[i])) paragraph.push(lines[i++]);
    blocks.push(<p key={key} className="whitespace-pre-wrap">{inline(paragraph.join("\n"))}</p>);
  }
  return <div className="space-y-5 text-sm leading-7 break-words text-muted-foreground sm:text-base sm:leading-8">{blocks}</div>;
}
