import type { AppVariable } from "@/lib/api";

export type Variable = { name: string; value: string };

const start = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=[ \t]*(.*)$/;
const directive = /^\s*#\s*(?:surn|coolify):\s*(.+)$/i;

type Flags = { buildtime?: boolean; runtime?: boolean; literal?: boolean };

function parseFlags(spec: string): Flags {
  const flags: Flags = {};
  for (const token of spec.trim().split(/\s+/)) {
    const [rawKey, rawVal] = token.split("=");
    const key = rawKey.toLowerCase();
    const val = rawVal === undefined ? true : rawVal.toLowerCase() === "true";
    if (key === "buildtime" || key === "runtime" || key === "literal") {
      flags[key] = val;
    }
  }
  return flags;
}

function parseRich(text: string): { variables: AppVariable[]; badLine?: number } {
  const lines = text.split(/\r?\n/);
  const variables: AppVariable[] = [];
  let pending: Flags | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const dir = directive.exec(line);
    if (dir) {
      pending = { ...(pending ?? {}), ...parseFlags(dir[1]) };
      continue;
    }
    if (/^\s*(#|$)/.test(line)) {
      if (line.trim() === "") pending = null;
      continue;
    }
    const found = start.exec(line);
    if (!found) return { variables, badLine: i + 1 };
    const [, name, rest] = found;
    const quote = rest[0];
    let parsedValue: string;
    if (quote !== '"' && quote !== "'") {
      parsedValue = rest.replace(/(^|\s)#.*$/, "").trimEnd();
    } else {
      // A quoted value goes on until its quote, also over lines.
      const first = i;
      const closed = quote === '"' ? /^"((?:[^"\\]|\\[^])*)"\s*(#.*)?$/ : /^'([^']*)'\s*(#.*)?$/;
      let value = rest;
      while (!closed.test(value)) {
        if (++i === lines.length) return { variables, badLine: first + 1 };
        value += `\n${lines[i]}`;
      }
      const inside = closed.exec(value)![1];
      parsedValue = quote === '"' ? inside.replace(/\\([nrt"\\$])/g, (_, c: string) => ({ n: "\n", r: "\r", t: "\t" })[c] ?? c) : inside;
    }
    const flags = pending;
    pending = null;
    variables.push({
      name,
      value: parsedValue,
      ...(flags ? { buildtime: flags.buildtime ?? false, runtime: flags.runtime ?? true, literal: flags.literal ?? false } : {}),
    });
  }
  return { variables };
}

/** Reads the text of a .env file. badLine is the first line that makes no sense, counted from 1. */
export function parseDotenv(text: string): { variables: Variable[]; badLine?: number } {
  const res = parseRich(text);
  return {
    variables: res.variables.map(({ name, value }) => ({ name, value })),
    ...(res.badLine !== undefined ? { badLine: res.badLine } : {}),
  };
}

/** Reads .env text for Developer View, including optional `# surn:` directive lines. */
export function parseDeveloperDotenv(text: string): { variables: AppVariable[]; badLine?: number } {
  const res = parseRich(text);
  return {
    variables: res.variables.map((v) => ({
      name: v.name,
      value: v.value,
      buildtime: v.buildtime ?? false,
      runtime: v.runtime ?? true,
      literal: v.literal ?? false,
    })),
    ...(res.badLine !== undefined ? { badLine: res.badLine } : {}),
  };
}

function formatValue(value: string): string {
  if (value === "") return "";
  if (/[\n\r\t"'\\#]|^\s|\s$/.test(value)) {
    return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"`;
  }
  return value;
}

/** Serializes variables into .env text for Developer View. */
export function formatDeveloperDotenv(variables: AppVariable[]): string {
  return variables
    .map((v) => {
      const bt = v.buildtime ?? false;
      const rt = v.runtime ?? true;
      const lit = v.literal ?? false;
      const lines: string[] = [];
      if (bt || !rt || lit) {
        lines.push(`# surn: buildtime=${bt} runtime=${rt} literal=${lit}`);
      }
      lines.push(`${v.name}=${formatValue(v.value)}`);
      return lines.join("\n");
    })
    .join("\n");
}
