import { vi } from "vitest";

type Reply = { status: number; body?: unknown };

/** Replaces fetch with canned replies keyed by "METHOD /path". */
export function stubApi(replies: Record<string, Reply>) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const reply = replies[`${init?.method ?? "GET"} ${path}`];
    if (!reply) throw new TypeError("Failed to fetch");
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export const ada = { fullName: "Ada Lovelace", username: "ada", email: "ada@example.com", avatar: "" };
export const unauthorized = { status: 401, body: { error: "Oturum açman gerekiyor." } };
