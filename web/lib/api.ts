import type { Config, Delivery } from "./notifications";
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
export type AppInput = {
  name: string;
  description: string;
  repo: string;
  branch: string;
  domain: string;
  port: number;
  sshKeyId?: number;
};
export type DeploymentStatus = "queued" | "building" | "starting" | "live" | "failed" | "cancelled" | "superseded";
export type DomainRecord = { host: string; http: boolean; path: string; port: number; redirect: boolean; permanent: boolean; noIndex: boolean };
export type App = AppInput & {
  domains?: DomainRecord[];
  links?: string[];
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
  healthPath?: string;
  healthTimeout?: number;
  memoryMb?: number;
  cpus?: number;
  pidsLimit?: number;
};
export type Deployment = {
  id: number;
  appId: number;
  status: DeploymentStatus;
  commit: string;
  message: string;
  rollbackFrom?: number;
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

export type AppVariable = { name: string; value: string; buildtime?: boolean; runtime?: boolean; literal?: boolean };
export type VariableMeta = { name: string; position: number; buildtime: boolean; runtime: boolean; literal: boolean };
export type VariableSettings = {
  order: "name" | "created";
  buildSecrets: "args" | "secrets";
  includeDefaults: boolean;
  logValues: "hide" | "show";
};
export type VariableConfig = { settings: VariableSettings; variables: VariableMeta[] };
export type WebhookConfig = {
  appId: number;
  enabled: boolean;
  token: string;
  path: string;
  branch: string;
  lastTriggeredAt: number;
  lastStatus: string;
  lastEvent: string;
};
export type AppVolume = { id: number; appId: number; name: string; mountPath: string; createdAt: number };
export type AppUsage = {
  appId: number;
  running: boolean;
  docker: boolean;
  sample: Sample & { Memory: number; Capacity: number; Used: number; Total: number; Uptime: number };
  container: { Name: string; CPUPerc: string; MemUsage: string; NetIO: string; BlockIO: string } | null;
  limits: { memoryMb: number; cpus: number; pidsLimit: number };
};
export type ContainerFile = { name: string; kind: "dir" | "file" | "link"; size: number };
export type SharedVarMeta = { name: string; buildtime: boolean; runtime: boolean; literal: boolean };
export type SSHKey = { id: number; name: string; publicKey: string; fingerprint: string; createdAt: number };
export type SessionInfo = { id: string; createdAt: number; lastSeenAt: number; ip: string; userAgent: string; current: boolean };
export type AuditEntry = { id: number; createdAt: number; action: string; target: string; ip: string; detail: string };
export type GeneralSettings = {
  panelUrl: string;
  name: string;
  timezone: string;
  publicIpv4: string;
  publicIpv6: string;
  updatedAt: number;
};

export type AdvancedSettings = {
  registration: string;
  oauthPasswordRegistration: string;
  destructiveConfirmation: string;
  passkeys: string;
  apiAccess: string;
  mcpServer: string;
  allowedIps: string;
  dnsValidation: string;
  customDnsServers: string;
  allowedInternalTargets: string;
  localhostTargets: string;
  navigation: string;
  anonymousTelemetry: string;
  sponsorshipReminders: string;
  imageStorage: string;
  imageCdnUrl: string;
  downloadMethod: string;
  updatedAt: number;
};

export type UpdateSettings = {
  channel: string;
  checkFrequency: string;
  dockerRegistry: string;
  automaticUpdates: string;
  updateFrequency: string;
  lastCheckedAt: number;
  latestVersion: string;
  currentVersion: string;
  upToDate: boolean;
  updatedAt: number;
};

export type ScanningSettings = {
  blockDeploys: string;
  onError: string;
  countMedium: string;
  updatedAt: number;
};

export type OAuthProvider = {
  provider: string;
  enabled: boolean;
  clientId: string;
  hasSecret: boolean;
  extraUrl: string;
  scopes: string;
  clockSkew: number;
  buttonLabel: string;
  allowCreate: boolean;
  usePkce: boolean;
  requireVerified: boolean;
  autoJoin: boolean;
  updatedAt: number;
};

export type AuthSettingsData = {
  disablePasswordOnOAuth: boolean;
  updatedAt: number;
  providers: OAuthProvider[];
};

export type PublicAuthProvider = {
  provider: string;
  label: string;
  buttonLabel: string;
};

export type SMTPServer = {
  id: number;
  name: string;
  host: string;
  port: number;
  encryption: string;
  username: string;
  hasPassword: boolean;
  timeoutSec: number;
  ehloDomain: string;
  updatedAt: number;
};

export type EmailSettingsData = {
  deliveryMode: string;
  fromName: string;
  fromAddress: string;
  notifFromName: string;
  notifFromAddress: string;
  hasResendKey: boolean;
  activeSmtpId: number;
  servers: SMTPServer[];
  updatedAt: number;
};

export type Sample = { At: number; CPU: number; RAM: number; Disk: number; Rx: number; Tx: number; Read: number; Write: number };
export type Resources = {
  current: Sample & { Memory: number; Capacity: number; Used: number; Total: number; Uptime: number };
  history: Sample[];
  docker: boolean;
  containers: { Name: string; CPUPerc: string; MemUsage: string; NetIO: string; BlockIO: string }[] | null;
  labels: Record<string, string>;
};
export type LogEntry = { At: number; Source: string; Text: string; AppID: number };
export type BackupRetention = {
  backupsToKeep: number;
  daysToKeep: number;
  maxStorageGb: number;
};

export type BackupS3Settings = {
  enabled: boolean;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKey: string;
  hasSecretKey: boolean;
  forcePathStyle: boolean;
  validated: boolean;
  validatedAt: number;
};

export type BackupExecution = {
  id: number;
  status: string;
  databaseName: string;
  archive: string;
  sizeBytes: number;
  durationMs: number;
  localAvailable: boolean;
  s3Available: boolean;
  errorMessage: string;
  startedAt: number;
  finishedAt: number;
};

export type BackupSettingsData = {
  instanceName: string;
  description: string;
  instanceUuid: string;
  user: string;
  enabled: boolean;
  frequency: string;
  timezone: string;
  timeoutSec: number;
  missingAlertAfterSec: number;
  s3: BackupS3Settings;
  localRetention: BackupRetention;
  s3Retention: BackupRetention;
  backupBeforeUpdate: boolean;
  updatedAt: number;
  now: number;
  executions: BackupExecution[];
  totalExecutions: number;
};

export const api = {
  notification: (channel:string) => request<Config>("GET", "/api/notifications/"+channel),
  saveNotification: (channel:string, config:Config) => request<void>("PUT", "/api/notifications/"+channel, config),
  testNotification: (channel:string) => request<{id:number}>("POST", "/api/notifications/"+channel+"/test"),
  emailHistory: () => request<Delivery[]>("GET", "/api/notifications/history?channel=email"),
  history: () => request<Delivery[]>("GET", "/api/notifications/history"),
  retryNotification: (id:number) => request<void>("POST", "/api/notifications/history/"+id+"/retry"),
  resources: (span: number) => request<Resources>("GET", "/api/monitoring/resources?span=" + span),
  monitorLogs: (params: URLSearchParams) => request<{rows: LogEntry[]; apps: RecentDeployment[]; partial: boolean}>("GET", "/api/monitoring/logs?" + params),
  targets: () => request<{ containers: {id: string; name: string}[]; docker: boolean }>("GET", "/api/terminal"),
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
  deleteProject: (id: number, password: string) => request<void>("DELETE", `/api/projects/${id}`, { password }),
  createEnvironment: (projectId: number, name: string) =>
    request<Environment>("POST", `/api/projects/${projectId}/environments`, { name }),
  renameEnvironment: (id: number, name: string) => request<void>("PUT", `/api/environments/${id}`, { name }),
  deleteEnvironment: (id: number, password: string) => request<void>("DELETE", `/api/environments/${id}`, { password }),
  apps: (environmentId: number) => request<App[]>("GET", `/api/environments/${environmentId}/apps`),
  createApp: (environmentId: number, app: AppInput) => request<App>("POST", `/api/environments/${environmentId}/apps`, app),
  updateApp: (id: number, app: AppInput) => request<void>("PUT", `/api/apps/${id}`, app),
  deleteApp: (id: number, password: string) => request<void>("DELETE", `/api/apps/${id}`, { password }),
  app: (id: number) => request<App>("GET", `/api/apps/${id}`),
  setDomains: (id: number, domains: DomainRecord[]) => request<void>("PUT", `/api/apps/${id}/domains`, { domains }),
  dns: (id: number) => request<Record<string, string[] | null>>("GET", `/api/apps/${id}/dns`),
  appLog: (id: number) => request<{ log: string }>("GET", `/api/apps/${id}/logs`),
  stopApp: (id: number) => request<void>("POST", `/api/apps/${id}/stop`),
  startApp: (id: number) => request<void>("POST", `/api/apps/${id}/start`),
  deployments: (appId: number) => request<Deployment[]>("GET", `/api/apps/${appId}/deployments`),
  deploy: (appId: number) => request<Deployment>("POST", `/api/apps/${appId}/deployments`),
  rollback: (appId: number, deploymentId: number) => request<Deployment>("POST", `/api/apps/${appId}/rollback`, { deploymentId }),
  webhook: (appId: number) => request<WebhookConfig>("GET", `/api/apps/${appId}/webhook`),
  saveWebhook: (appId: number, input: { enabled: boolean; branch: string }) =>
    request<WebhookConfig>("PUT", `/api/apps/${appId}/webhook`, input),
  webhookSecret: (appId: number) => request<{ secret: string }>("GET", `/api/apps/${appId}/webhook/secret`),
  rotateWebhook: (appId: number, input: { token?: boolean; secret?: boolean }) =>
    request<WebhookConfig & { secret: string }>("POST", `/api/apps/${appId}/webhook/rotate`, input),
  /** Also returns the log from a position on, and where the next part starts. */
  deployment: (id: number, from: number) =>
    request<{ deployment: Deployment; log: string; next: number }>("GET", `/api/deployments/${id}?from=${from}`),
  recentDeployments: () => request<RecentDeployment[]>("GET", "/api/deployments"),
  server: () => request<{ docker: boolean }>("GET", "/api/server"),
  /** Only the names. */
  variables: (appId: number) => request<string[]>("GET", `/api/apps/${appId}/variables`),
  variablesConfig: (appId: number) => request<VariableConfig>("GET", `/api/apps/${appId}/variables-config`),
  setVariablesConfig: (appId: number, settings: VariableSettings) =>
    request<void>("PUT", `/api/apps/${appId}/variables-config`, settings),
  variablesExport: (appId: number) => request<{ variables: AppVariable[] }>("GET", `/api/apps/${appId}/variables-export`),
  replaceVariables: (appId: number, variables: AppVariable[]) =>
    request<void>("PUT", `/api/apps/${appId}/variables-replace`, { variables }),
  variable: (appId: number, name: string) =>
    request<{ name?: string; value: string; buildtime?: boolean; runtime?: boolean; literal?: boolean }>(
      "GET",
      `/api/apps/${appId}/variables/${name}`,
    ),
  /** Adds them, or replaces their values. */
  setVariables: (appId: number, variables: AppVariable[]) =>
    request<void>("PUT", `/api/apps/${appId}/variables`, { variables }),
  deleteVariable: (appId: number, name: string) => request<void>("DELETE", `/api/apps/${appId}/variables/${name}`),
  cancelDeployment: (id: number) => request<void>("POST", `/api/deployments/${id}/cancel`),
  volumes: (appId: number) => request<AppVolume[]>("GET", `/api/apps/${appId}/volumes`),
  addVolume: (appId: number, name: string, mountPath: string) =>
    request<AppVolume>("POST", `/api/apps/${appId}/volumes`, { name, mountPath }),
  deleteVolume: (appId: number, volumeId: number) => request<void>("DELETE", `/api/apps/${appId}/volumes/${volumeId}`),
  updateHealth: (appId: number, healthPath: string, healthTimeout: number) =>
    request<void>("PUT", `/api/apps/${appId}/health`, { healthPath, healthTimeout }),
  updateLimits: (appId: number, input: { memoryMb: number; cpus: number; pidsLimit: number }) =>
    request<void>("PUT", `/api/apps/${appId}/limits`, input),
  appTerminal: (appId: number) => request<{ id: string; name: string }>("GET", `/api/apps/${appId}/terminal`),
  appUsage: (appId: number) => request<AppUsage>("GET", `/api/apps/${appId}/usage`),
  appFiles: (appId: number, path: string) =>
    request<{ path: string; files: ContainerFile[] }>("GET", `/api/apps/${appId}/files?path=${encodeURIComponent(path)}`),
  appFileDownloadUrl: (appId: number, path: string) => `/api/apps/${appId}/files/download?path=${encodeURIComponent(path)}`,
  globalVariables: () => request<SharedVarMeta[]>("GET", "/api/variables/global"),
  globalVariable: (name: string) =>
    request<{ name: string; value: string; buildtime: boolean; runtime: boolean; literal: boolean }>(
      "GET",
      `/api/variables/global/${encodeURIComponent(name)}`,
    ),
  setGlobalVariables: (variables: AppVariable[]) => request<void>("PUT", "/api/variables/global", { variables }),
  deleteGlobalVariable: (name: string) => request<void>("DELETE", `/api/variables/global/${encodeURIComponent(name)}`),
  projectVariables: (projectId: number) => request<SharedVarMeta[]>("GET", `/api/projects/${projectId}/variables`),
  projectVariable: (projectId: number, name: string) =>
    request<{ name: string; value: string; buildtime: boolean; runtime: boolean; literal: boolean }>(
      "GET",
      `/api/projects/${projectId}/variables/${encodeURIComponent(name)}`,
    ),
  setProjectVariables: (projectId: number, variables: AppVariable[]) =>
    request<void>("PUT", `/api/projects/${projectId}/variables`, { variables }),
  deleteProjectVariable: (projectId: number, name: string) =>
    request<void>("DELETE", `/api/projects/${projectId}/variables/${encodeURIComponent(name)}`),
  sshKeys: () => request<SSHKey[]>("GET", "/api/ssh-keys"),
  createSSHKey: (name: string, privateKey = "") => request<SSHKey>("POST", "/api/ssh-keys", { name, privateKey }),
  deleteSSHKey: (id: number) => request<void>("DELETE", `/api/ssh-keys/${id}`),
  sessions: () => request<SessionInfo[]>("GET", "/api/sessions"),
  revokeSession: (sid: string) => request<void>("DELETE", `/api/sessions/${encodeURIComponent(sid)}`),
  revokeOtherSessions: (password: string) => request<void>("POST", "/api/sessions/revoke-others", { password }),
  auditLogs: () => request<AuditEntry[]>("GET", "/api/audit"),
  generalSettings: () => request<GeneralSettings>("GET", "/api/settings/general"),
  saveGeneralSettings: (input: Omit<GeneralSettings, "updatedAt">) =>
    request<GeneralSettings>("PUT", "/api/settings/general", input),
  detectGeneralIPs: () => request<GeneralSettings>("POST", "/api/settings/general/detect"),
  advancedSettings: () => request<AdvancedSettings>("GET", "/api/settings/advanced"),
  saveAdvancedSettings: (input: Omit<AdvancedSettings, "updatedAt">) =>
    request<AdvancedSettings>("PUT", "/api/settings/advanced", input),
  updateSettings: () => request<UpdateSettings>("GET", "/api/settings/updates"),
  saveUpdateSettings: (input: {
    channel: string;
    checkFrequency: string;
    dockerRegistry: string;
    automaticUpdates: string;
    updateFrequency: string;
  }) => request<UpdateSettings>("PUT", "/api/settings/updates", input),
  checkUpdates: () => request<UpdateSettings>("POST", "/api/settings/updates/check"),
  scanningSettings: () => request<ScanningSettings>("GET", "/api/settings/scanning"),
  saveScanningSettings: (input: Omit<ScanningSettings, "updatedAt">) =>
    request<ScanningSettings>("PUT", "/api/settings/scanning", input),
  authSettings: () => request<AuthSettingsData>("GET", "/api/settings/authentication"),
  saveAuthSettings: (disablePasswordOnOAuth: boolean) =>
    request<{ disablePasswordOnOAuth: boolean; updatedAt: number }>("PUT", "/api/settings/authentication", {
      disablePasswordOnOAuth,
    }),
  saveOAuthProvider: (
    provider: string,
    input: {
      enabled: boolean;
      clientId: string;
      clientSecret: string;
      extraUrl: string;
      scopes: string;
      clockSkew: number;
      buttonLabel: string;
      allowCreate: boolean;
      usePkce: boolean;
      requireVerified: boolean;
      autoJoin: boolean;
    },
  ) => request<OAuthProvider>("PUT", `/api/settings/authentication/${encodeURIComponent(provider)}`, input),
  oauthProviderSecret: (provider: string) =>
    request<{ clientSecret: string }>("GET", `/api/settings/authentication/${encodeURIComponent(provider)}/secret`),
  publicAuthProviders: () =>
    request<{ disablePasswordOnOAuth: boolean; providers: PublicAuthProvider[] }>("GET", "/api/auth/providers"),
  emailSettings: () => request<EmailSettingsData>("GET", "/api/settings/email"),
  saveEmailSettings: (input: {
    deliveryMode: string;
    fromName: string;
    fromAddress: string;
    notifFromName: string;
    notifFromAddress: string;
    resendApiKey: string;
    activeSmtpId: number;
    smtp?: {
      id: number;
      host: string;
      port: number;
      encryption: string;
      username: string;
      password: string;
      timeoutSec: number;
      ehloDomain: string;
    };
  }) => request<EmailSettingsData>("PUT", "/api/settings/email", input),
  createSMTPServer: (name: string) => request<EmailSettingsData>("POST", "/api/settings/email/servers", { name }),
  renameSMTPServer: (id: number, name: string) =>
    request<EmailSettingsData>("PUT", `/api/settings/email/servers/${id}`, { name }),
  emailSecret: (kind: "resend" | "smtp", serverId?: number) =>
    request<{ secret: string }>(
      "GET",
      kind === "resend" ? "/api/settings/email/secret?kind=resend" : `/api/settings/email/secret?kind=smtp&serverId=${serverId}`,
    ),
  sendTestEmail: (to: string) => request<void>("POST", "/api/settings/email/test", { to }),
  backupSettings: (limit = 10, offset = 0) =>
    request<BackupSettingsData>("GET", `/api/settings/backup?limit=${limit}&offset=${offset}`),
  saveBackupSettings: (input: {
    enabled?: boolean;
    frequency: string;
    timezone: string;
    timeoutSec: number;
    missingAlertAfterSec: number;
    s3Enabled?: boolean;
    localRetention: BackupRetention;
    s3Retention: BackupRetention;
    backupBeforeUpdate: boolean;
  }) => request<BackupSettingsData>("PUT", "/api/settings/backup", input),
  runBackupNow: () => request<BackupSettingsData>("POST", "/api/settings/backup/run"),
  saveBackupS3: (input: {
    enabled: boolean;
    endpoint: string;
    region: string;
    bucket: string;
    prefix: string;
    accessKey: string;
    secretKey: string;
    forcePathStyle: boolean;
  }) => request<BackupSettingsData>("PUT", "/api/settings/backup/s3", input),
  validateBackupS3: () => request<BackupSettingsData>("POST", "/api/settings/backup/s3/validate"),
  backupS3Secret: () => request<{ secret: string }>("GET", "/api/settings/backup/s3/secret"),
  deleteBackupExecution: (id: number, limit = 10, offset = 0) =>
    request<BackupSettingsData>("DELETE", `/api/settings/backup/executions/${id}?limit=${limit}&offset=${offset}`),
  cleanFailedBackups: (limit = 10, offset = 0) =>
    request<BackupSettingsData>("POST", `/api/settings/backup/executions/clean-failed?limit=${limit}&offset=${offset}`),
  cleanDeletedBackups: (limit = 10, offset = 0) =>
    request<BackupSettingsData>("POST", `/api/settings/backup/executions/clean-deleted?limit=${limit}&offset=${offset}`),
};

export const toApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, "unexpected"));
