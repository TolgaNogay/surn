export type Variable = { name: string; value: string };

const start = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=[ \t]*(.*)$/;

/** Reads the text of a .env file. badLine is the first line that makes no sense, counted from 1. */
export function parseDotenv(text: string): { variables: Variable[]; badLine?: number } {
  const lines = text.split(/\r?\n/);
  const variables: Variable[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(#|$)/.test(lines[i])) continue;
    const found = start.exec(lines[i]);
    if (!found) return { variables, badLine: i + 1 };
    const [, name, rest] = found;
    const quote = rest[0];
    if (quote !== '"' && quote !== "'") {
      variables.push({ name, value: rest.replace(/(^|\s)#.*$/, "").trimEnd() });
      continue;
    }
    // A quoted value goes on until its quote, also over lines.
    const first = i;
    const closed = quote === '"' ? /^"((?:[^"\\]|\\[^])*)"\s*(#.*)?$/ : /^'([^']*)'\s*(#.*)?$/;
    let value = rest;
    while (!closed.test(value)) {
      if (++i === lines.length) return { variables, badLine: first + 1 };
      value += `\n${lines[i]}`;
    }
    const inside = closed.exec(value)![1];
    variables.push({ name, value: quote === '"' ? inside.replace(/\\([nrt"\\$])/g, (_, c: string) => ({ n: "\n", r: "\r", t: "\t" })[c] ?? c) : inside });
  }
  return { variables };
}
