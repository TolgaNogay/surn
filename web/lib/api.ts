/** avatar is the address of the profile photo, or empty. */
export type User = { fullName: string; username: string; email: string; avatar: string };

export type RegisterInput = Omit<User, "avatar"> & { code: string; password: string; passwordConfirm: string };

/** Two-factor login: whether it is on, and how many recovery codes are left. */
export type TwoFactorStatus = { enabled: boolean; recoveryCodes: number };
/** A suggested secret, and the same as a link for the QR code. */
export type TwoFactorSetup = { secret: string; uri: string };

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
    /** The password was right, but signing in also needs a code. */
    readonly codeNeeded = false,
  ) {
    super(message);
  }
}

/** Fired on window when a request finds that the session has ended. */
export const SESSION_ENDED = "surn:session-ended";

async function request<T>(method: string, path: string, input?: unknown): Promise<T> {
  let res: Response;
  const isFile = input instanceof Blob;
  try {
    res = await fetch(path, {
      method,
      headers: input === undefined ? undefined : { "Content-Type": isFile ? input.type : "application/json" },
      body: input === undefined || isFile ? input : JSON.stringify(input),
    });
  } catch {
    throw new ApiError(0, "Sunucuya ulaşılamıyor");
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (res.ok && body !== null) return body;
  if (res.status === 401 && path !== "/api/login") window.dispatchEvent(new Event(SESSION_ENDED));
  throw new ApiError(res.status, body?.error ?? "Sunucuda bir hata oluştu.", body?.fields, body?.codeNeeded);
}

export const api = {
  setup: () => request<{ needed: boolean }>("GET", "/api/setup"),
  me: () => request<User>("GET", "/api/me"),
  register: (input: RegisterInput) => request<User>("POST", "/api/register", input),
  login: (login: string, password: string, code: string) =>
    request<User>("POST", "/api/login", { login, password, code }),
  logout: () => request<void>("POST", "/api/logout"),
  setAvatar: (photo: Blob) => request<User>("PUT", "/api/avatar", photo),
  deleteAvatar: () => request<User>("DELETE", "/api/avatar"),
  twoFactor: () => request<TwoFactorStatus>("GET", "/api/2fa"),
  setupTwoFactor: () => request<TwoFactorSetup>("POST", "/api/2fa/setup"),
  enableTwoFactor: (secret: string, password: string, code: string) =>
    request<{ recoveryCodes: string[] }>("POST", "/api/2fa/enable", { secret, password, code }),
  disableTwoFactor: (password: string, code: string) => request<void>("POST", "/api/2fa/disable", { password, code }),
};

export const errorMessage = (e: unknown) =>
  e instanceof ApiError ? e.message : "Beklenmeyen bir hata oluştu.";
