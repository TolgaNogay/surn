export type User = { fullName: string; username: string; email: string };

export type RegisterInput = User & { code: string; password: string; passwordConfirm: string };

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** Fired on window when a request finds that the session has ended. */
export const SESSION_ENDED = "kloudera:session-ended";

async function request<T>(method: string, path: string, input?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: input === undefined ? undefined : { "Content-Type": "application/json" },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
  } catch {
    throw new ApiError(0, "Sunucuya ulaşılamıyor");
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (res.ok && body !== null) return body;
  if (res.status === 401 && path !== "/api/login") window.dispatchEvent(new Event(SESSION_ENDED));
  throw new ApiError(res.status, body?.error ?? "Sunucuda bir hata oluştu.", body?.fields);
}

export const api = {
  setup: () => request<{ needed: boolean }>("GET", "/api/setup"),
  me: () => request<User>("GET", "/api/me"),
  register: (input: RegisterInput) => request<User>("POST", "/api/register", input),
  login: (login: string, password: string) => request<User>("POST", "/api/login", { login, password }),
  logout: () => request<void>("POST", "/api/logout"),
};

export const errorMessage = (e: unknown) =>
  e instanceof ApiError ? e.message : "Beklenmeyen bir hata oluştu.";
