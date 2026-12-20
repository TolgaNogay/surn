/** avatar is the address of the profile photo, or empty. */
export type User = { fullName: string; username: string; email: string; avatar: string };

export type RegisterInput = Omit<User, "avatar"> & { code: string; password: string; passwordConfirm: string };

/** Two-factor login: whether it is on, and how many recovery codes are left. */
export type TwoFactorStatus = { enabled: boolean; recoveryCodes: number };
/** A suggested secret, and the same as a link for the QR code. */
export type TwoFactorSetup = { secret: string; uri: string };

export type Environment = { id: number; name: string };
export type Project = {
  id: number;
  name: string;
  description: string;
  /** Unix seconds */
  createdAt: number;
  /** Never empty, oldest first. */
  environments: Environment[];
  resources: number;
};
/** An empty branch means the default one of the repository. */
export type AppInput = { name: string; description: string; repo: string; branch: string; domain: string; port: number };
export type DeploymentStatus = "queued" | "building" | "starting" | "live" | "failed" | "cancelled" | "superseded";
export type App = AppInput & {
  id: number;
  environmentId: number;
  /** Whether the version that visitors see is running. Unknown while Docker cannot be reached. */
  live: "none" | "running" | "stopped" | "unknown";
  /** How the newest deployment is going, or empty before the first one. */
  latest: DeploymentStatus | "";
  /** Where visitors find it, or empty without a domain. */
  url: string;
  /** The name under which the other apps of the project reach it. */
  internal: string;
};
export type Deployment = {
  id: number;
  appId: number;
  status: DeploymentStatus;
  commit: string;
  message: string;
  /** The code of what went wrong, or empty. */
  problem: string;
  /** Unix seconds */
  createdAt: number;
  /** 0 while it is going on. */
  finishedAt: number;
};

/** Also says where the app belongs. */
export type RecentDeployment = Deployment & { app: string; project: string; environment: string };

/** A page of an app, see lib/app-menu.ts. */
export const appPath = (id: number, slug = "") => `/app${slug && `/${slug}`}?id=${id}`;
export const environmentPath = (id: number) => `/project?env=${id}`;

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
    /** What went wrong. lib/text.ts has the words for it. */
    readonly code: string,
    /** The same for each field of the form. */
    readonly fields: Record<string, string> = {},
    /** The password was right, but signing in also needs a code. */
    readonly codeNeeded = false,
    /** How long to wait after too many attempts. */
    readonly minutes = 0,
  ) {
    super(code);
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
    throw new ApiError(0, "unreachable");
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (res.ok && body !== null) return body;
  if (res.status === 401 && path !== "/api/login") window.dispatchEvent(new Event(SESSION_ENDED));
  throw new ApiError(res.status, body?.error ?? "internal", body?.fields, body?.codeNeeded, body?.minutes);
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
  projects: () => request<Project[]>("GET", "/api/projects"),
  createProject: (name: string, description: string) => request<Project>("POST", "/api/projects", { name, description }),
  updateProject: (id: number, name: string, description: string) =>
    request<void>("PUT", `/api/projects/${id}`, { name, description }),
  deleteProject: (id: number) => request<void>("DELETE", `/api/projects/${id}`),
  createEnvironment: (projectId: number, name: string) =>
    request<Environment>("POST", `/api/projects/${projectId}/environments`, { name }),
  renameEnvironment: (id: number, name: string) => request<void>("PUT", `/api/environments/${id}`, { name }),
  deleteEnvironment: (id: number) => request<void>("DELETE", `/api/environments/${id}`),
  apps: (environmentId: number) => request<App[]>("GET", `/api/environments/${environmentId}/apps`),
  createApp: (environmentId: number, app: AppInput) => request<App>("POST", `/api/environments/${environmentId}/apps`, app),
  updateApp: (id: number, app: AppInput) => request<void>("PUT", `/api/apps/${id}`, app),
  deleteApp: (id: number) => request<void>("DELETE", `/api/apps/${id}`),
  app: (id: number) => request<App>("GET", `/api/apps/${id}`),
  appLog: (id: number) => request<{ log: string }>("GET", `/api/apps/${id}/logs`),
  stopApp: (id: number) => request<void>("POST", `/api/apps/${id}/stop`),
  startApp: (id: number) => request<void>("POST", `/api/apps/${id}/start`),
  deployments: (appId: number) => request<Deployment[]>("GET", `/api/apps/${appId}/deployments`),
  deploy: (appId: number) => request<Deployment>("POST", `/api/apps/${appId}/deployments`),
  /** Also returns the log from a position on, and where the next part starts. */
  deployment: (id: number, from: number) =>
    request<{ deployment: Deployment; log: string; next: number }>("GET", `/api/deployments/${id}?from=${from}`),
  recentDeployments: () => request<RecentDeployment[]>("GET", "/api/deployments"),
  server: () => request<{ docker: boolean }>("GET", "/api/server"),
  /** Only the names. */
  variables: (appId: number) => request<string[]>("GET", `/api/apps/${appId}/variables`),
  variable: (appId: number, name: string) => request<{ value: string }>("GET", `/api/apps/${appId}/variables/${name}`),
  /** Adds them, or replaces their values. */
  setVariables: (appId: number, variables: { name: string; value: string }[]) =>
    request<void>("PUT", `/api/apps/${appId}/variables`, { variables }),
  deleteVariable: (appId: number, name: string) => request<void>("DELETE", `/api/apps/${appId}/variables/${name}`),
  cancelDeployment: (id: number) => request<void>("POST", `/api/deployments/${id}/cancel`),
};

export const toApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, "unexpected"));
