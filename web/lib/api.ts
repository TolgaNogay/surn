import type { Config, Delivery } from "./notifications";
import type { CreationOptionsJSON, RequestOptionsJSON } from "./passkeys";
export type Passkey = { id: number; name: string; createdAt: number; lastUsedAt: number };
export type AppBackup = { id: number; appId: number; volumeId: number; volumeName: string; mountPath: string; size: number; createdAt: number };
export type ReadinessCheck = { code: "source" | "port" | "domain" | "runtime" | "storage" | "variables"; status: "ready" | "warning" | "error" | "info" };
export type AppTask = { id: number; appId: number; name: string; command: string; cron: string; timezone: string; timeoutSec: number; enabled: boolean };
export type AppTaskRun = { id: number; taskId: number; status: "running" | "succeeded" | "failed"; output: string; problem: string; startedAt: number; finishedAt: number };
export type Feedback={id:number;kind:"bug"|"idea"|"question";title:string;message:string;page:string;created:number;state:"draft"|"sent"|"failed";sent:number};
export type AnalyticsStat={name:string;requests:number;bytes:number};
export type AnalyticsPoint={at:number;requests:number;errors:number};
export type Analytics={from:number;until:number;requests:number;uniqueVisitors:number;bandwidth:number;errorRate:number;p95Latency:number;series:AnalyticsPoint[];statuses:AnalyticsStat[];hosts:AnalyticsStat[];applications:AnalyticsStat[];locations:AnalyticsStat[];cities:AnalyticsStat[];devices:AnalyticsStat[];httpVersions:AnalyticsStat[];cacheStatuses:AnalyticsStat[];referrers:AnalyticsStat[];browsers:AnalyticsStat[];operatingSystems:AnalyticsStat[];bots:AnalyticsStat[];ips:AnalyticsStat[];partial:boolean};
export type GeoLocation = {
  ip: string;
  country: string;
  countryCode: string;
  city: string;
  isp: string;
  lat: number;
  lon: number;
  known: boolean;
};

export type TrafficPeer = {
  ip: string;
  scope: "public" | "local";
  direction: "inbound" | "outbound" | "both";
  connections: number;
  ports: number[];
  country?: string;
  countryCode?: string;
  city?: string;
  isp?: string;
  lat?: number;
  lon?: number;
  geoKnown: boolean;
};

export type TrafficSnapshot = {
  timestamp: number;
  origin: GeoLocation;
  peers: TrafficPeer[];
  inboundCount: number;
  outboundCount: number;
  localCount: number;
};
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
  icon?: string;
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
  serverId?: number;
  kind?: "application" | "database" | "service";
  sourceType?: "git" | "dockerfile" | "compose" | "image";
  templateId?: string;
  image?: string;
  composeYaml?: string;
  command?: string;
  primaryService?: string;
  healthMode?: "http" | "tcp";
  deployNow?: boolean;
  domainHttp?: boolean;
  env?: Record<string, string>;
};
export type ResourceCatalogItem = {
  id: string;
  name: string;
  kind: "application" | "database" | "service";
  category: string;
  sourceType: "git" | "dockerfile" | "compose" | "image";
  subtitle?: string;
  description: string;
  repository?: string;
  image?: string;
  command?: string;
  composeYaml?: string;
  primaryService?: string;
  defaultPort: number;
  healthMode: "http" | "tcp";
  healthPath: string;
  volumes?: string[];
  env?: { name: string; value?: string; literal?: boolean }[];
  docsUrl?: string;
  websiteUrl?: string;
  requiresSsh?: boolean;
  needsHostIp?: boolean;
  beta?: boolean;
};
export type ResourceCatalogResponse = {
  items: ResourceCatalogItem[];
  publicIpv4: string;
};
export type MigrationSource = {
  id: string;
  name: string;
  kind: "application" | "database" | "service";
  domain?: string;
  repository?: string;
  branch?: string;
  composeYaml?: string;
  image?: string;
};
export type DeploymentStatus = "queued" | "building" | "starting" | "live" | "failed" | "cancelled" | "superseded";
export type DomainRecord = { host: string; http: boolean; path: string; port: number; redirect: boolean; permanent: boolean; noIndex: boolean };
export type DnsCheckRecord = {
  type: string;
  host: string;
  target: string;
  resolved: string[];
  status: "verified" | "proxied" | "rejected" | "unverified";
};
export type DnsCheckResult = {
  host: string;
  serverIp: string;
  records: DnsCheckRecord[];
};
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
export const projectSettingsPath = (projectId: number) => `/project/settings?id=${projectId}`;
export const projectIconPath = (project: { id: number; icon?: string }) =>
  project.icon ? `/api/projects/${project.id}/icon?v=${encodeURIComponent(project.icon)}` : "";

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
  const isForm = typeof FormData !== "undefined" && input instanceof FormData;
  try {
    res = await fetch(path, {
      method,
      headers: input === undefined || isForm ? undefined : { "Content-Type": isFile ? input.type : "application/json" },
      body: input === undefined || isFile || isForm ? (input as BodyInit | undefined) : JSON.stringify(input),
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
export type APIKey = {
  id: number;
  name: string;
  prefix: string;
  scopes: "read" | "write" | "deploy" | "admin";
  expiresAt: number;
  lastUsedAt: number;
  lastUsedIp?: string;
  createdAt: number;
};
export type APIKeysResponse = { keys: APIKey[]; apiAccess: boolean };
export type CreateAPIKeyResponse = { key: APIKey; token: string };
export type GitProvider = "gitlab" | "gitea";
export type GitConnection = { provider: GitProvider; origin: string; account: string };

export type GitHubIntegration = {
  id: number;
  name: string;
  account: string;
  apiUrl: string;
  appId: string;
  installationId: string;
  clientId: string;
  hasToken: boolean;
  hasWebhookSecret: boolean;
  lastCheckedAt: number;
  lastStatus: string;
  createdAt: number;
};
export type GitHubIntegrationsResponse = { items: GitHubIntegration[]; oauthConfigured: boolean };
export type GitHubRepo = {
  id: number;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  cloneUrl: string;
  sshUrl: string;
};
export type StorageIntegration = {
  id: number;
  name: string;
  provider: "s3" | "r2" | "minio" | "spaces" | "b2" | "other";
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKey: string;
  hasSecret: boolean;
  forcePathStyle: boolean;
  validated: boolean;
  validatedAt: number;
  createdAt: number;
};
export type TagResource = { resourceType: "project" | "app" | "server"; resourceId: number };
export type TagItem = {
  id: number;
  name: string;
  color: "slate" | "blue" | "emerald" | "amber" | "rose" | "violet";
  createdAt: number;
  resources: TagResource[];
};
export type TagResourceOption = { id: number; name: string };
export type TagsOverview = {
  tags: TagItem[];
  projects: TagResourceOption[];
  apps: TagResourceOption[];
  servers: TagResourceOption[];
};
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
  monitorWarningPercent: number;
  monitorCriticalPercent: number;
  updatedAt: number;
};

export type ReleaseDetails = {
  canUpdate?: boolean;
  id: string;
  version: string;
  title: string;
  body: string;
  publishedAt: string;
  url: string;
  prerelease: boolean;
};

export type UpdateJob = {
  version: string;
  phase: "queued" | "scheduled" | "downloading" | "verifying" | "backing_up" | "installing" | "restarting" | "completed" | "failed" | "cancelled";
  scheduledAt: number;
  startedAt: number;
  finishedAt: number;
  error?: string;
};
export type UpdateJobStatus = { supported: boolean; currentVersion: string; job: UpdateJob | null };

export type UpdateSettings = {
  releaseId: string;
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
  thresholds: { warning: number; critical: number };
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

export type ServerDetails = {
  hostname: string;
  os: string;
  arch: string;
  cpus: number;
  dockerReady: boolean;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
};

export type ServerNode = {
  id: number;
  isLocal: boolean;
  name: string;
  description: string;
  provider: string;
  hasAddress: boolean;
  sshKeyId: number;
  sshUser: string;
  sshPort: number;
  timeoutSec: number;
  timezone: string;
  wildcardDomain: string;
  imageScanning: boolean;
  reachable: boolean;
  dockerReady: boolean;
  resources: number;
  lastValidatedAt: number;
  updatedAt: number;
};

export type ServerNodeInput = {
  name: string;
  description: string;
  provider: string;
  address: string;
  sshKeyId: number;
  sshUser: string;
  sshPort: number;
  timeoutSec: number;
  timezone: string;
  wildcardDomain: string;
  imageScanning: boolean;
};

export type TeamSettings = {
  name: string;
  description: string;
  avatar: string;
  mcpEnabled: boolean;
  buildFallback: "deployment" | "dedicated" | "disabled";
  twoFactorPolicy: "optional" | "required";
  scanNewServers: boolean;
  scanBlockPolicy: string;
  scanFailPolicy: string;
  scanCountMedium: string;
  updatedAt: number;
};

export type TeamMember = {
  id: number;
  name: string;
  email: string;
  role: "owner" | "admin" | "member";
  twoFactor: boolean;
  isOwner: boolean;
  createdAt: number;
};

export type TeamInvite = {
  id: number;
  email: string;
  role: "admin" | "member";
  scopes: string;
  token: string;
  createdAt: number;
  expiresAt: number;
  acceptedAt?: number;
};

export type MailDNSRecord = {
  type: string;
  host: string;
  value: string;
  priority?: number;
  verified: boolean;
};

export type MailService = {
  enabled: boolean;
  hostname: string;
  roundcubeEnabled: boolean;
  roundcubeDomain: string;
  updatedAt: number;
};

export type MailDomain = {
  id: number;
  domain: string;
  dkimSelector: string;
  dkimPublicKey: string;
  dnsVerified: boolean;
  createdAt: number;
  records: MailDNSRecord[];
};

export type MailMailbox = {
  id: number;
  domainId: number;
  domain: string;
  localPart: string;
  email: string;
  fullName: string;
  quotaMb: number;
  createdAt: number;
};

export type ServerAddon = {
  id: string;
  custom?: boolean;
  requiresToken?: boolean;
  name?: string;
  description?: string;
  image: string;
  selectedImage?: string;
  command?: string;
  ports?: string;
  enabled: boolean;
  hasToken: boolean;
  hostname: string;
  runtime: {
    installed: boolean;
    running: boolean;
    state: string;
    image: string;
  };
  history?: { action: "install" | "update"; image: string; at: number }[];
  updatedAt: number;
};

export type FullBackupSummary = {
  projects: number;
  apps: number;
  domains: number;
  mailDomains: number;
  mailboxes: number;
  volumes: number;
};

export type FullBackupManifestEntry = {
  path: string;
  kind: "db" | "secret" | "mail" | "volume";
  label: string;
  sizeBytes: number;
  sha256: string;
  volumeId?: number;
  appId?: number;
  mountPath?: string;
};

export type FullBackupManifest = {
  version: string;
  createdAt: number;
  instanceUuid: string;
  surnVersion?: string;
  scopes: {
    database: boolean;
    secrets: boolean;
    mail: boolean;
    volumes: boolean;
  };
  summary: FullBackupSummary;
  entries: FullBackupManifestEntry[];
};

export type FullBackupExecution = {
  id: number;
  status: string;
  archive: string;
  s3Key: string;
  sizeBytes: number;
  durationMs: number;
  localAvailable: boolean;
  s3Available: boolean;
  includeDb: boolean;
  includeSecrets: boolean;
  includeMail: boolean;
  includeVolumes: boolean;
  manifestJson: string;
  errorMessage: string;
  startedAt: number;
  finishedAt: number;
};

export type FullBackupOverview = {
  executions: FullBackupExecution[];
  totalExecutions: number;
  summary: FullBackupSummary;
  s3Ready: boolean;
  mailEnabled: boolean;
};

export type FullBackupInspectResult = {
  valid: boolean;
  archiveSize: number;
  checksumErrors: string[];
  manifest: FullBackupManifest;
};

export type FullBackupRestoreResult = {
  safetyBackup: FullBackupExecution;
  restoredEntries: number;
  manifest: FullBackupManifest;
};

export type ContainerInfo = {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
  createdAt: string;
};

export type CloudflareIntegration = {
  id: number;
  name: string;
  createdAt: number;
  updatedAt: number;
};

export type MailOverview = {
  service: MailService;
  disk: { totalMb: number; freeMb: number; usedPercent: number };
  serverIp: string;
  availableDomains: string[];
  domains: MailDomain[];
  mailboxes: MailMailbox[];
  port25Open: boolean;
  cloudflareConfigured?: boolean;
};

export type TeamOverview = {
  team: TeamSettings;
  members: TeamMember[];
  invites: TeamInvite[];
  emailConfigured: boolean;
};

export type ServerSettingsData = {
  name: string;
  description: string;
  hasAddress: boolean;
  sshUser: string;
  sshPort: number;
  timeoutSec: number;
  timezone: string;
  wildcardDomain: string;
  reachable: boolean;
  lastValidatedAt: number;
  updatedAt: number;
  details?: ServerDetails;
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
  passkeyStatus: () => request<{ available: boolean }>("GET", "/api/passkeys/status"),
  passkeys: () => request<{ available: boolean; keys: Passkey[] }>("GET", "/api/passkeys"),
  beginPasskeyRegistration: (name: string, password: string) => request<{ publicKey: CreationOptionsJSON }>("POST", "/api/passkeys/register/begin", { name, password }),
  finishPasskeyRegistration: (credential: unknown) => request<Passkey>("POST", "/api/passkeys/register/finish", credential),
  deletePasskey: (id: number, password: string) => request<void>("DELETE", `/api/passkeys/${id}`, { password }),
  beginPasskeyLogin: () => request<{ publicKey: RequestOptionsJSON }>("POST", "/api/passkeys/login/begin"),
  finishPasskeyLogin: (credential: unknown) => request<User>("POST", "/api/passkeys/login/finish", credential),
  notification: (channel:string) => request<Config>("GET", "/api/notifications/"+channel),
  saveNotification: (channel:string, config:Config) => request<void>("PUT", "/api/notifications/"+channel, config),
  testNotification: (channel:string) => request<{id:number}>("POST", "/api/notifications/"+channel+"/test"),
  emailHistory: () => request<Delivery[]>("GET", "/api/notifications/history?channel=email"),
  history: () => request<Delivery[]>("GET", "/api/notifications/history"),
  retryNotification: (id:number) => request<void>("POST", "/api/notifications/history/"+id+"/retry"),
  resources: (span: number) => request<Resources>("GET", "/api/monitoring/resources?span=" + span),
  monitorTraffic: () => request<TrafficSnapshot>("GET", "/api/monitoring/traffic"),
  analytics: (span: number) => request<Analytics>("GET", "/api/monitoring/analytics?span=" + span),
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
  feedback: () => request<Feedback[]>("GET","/api/feedback"),
  createFeedback: (entry:Omit<Feedback,"id"|"created"|"state"|"sent">) => request<{id:number}>("POST","/api/feedback",entry),
  updateProfile: (profile: Pick<User,"fullName"|"username"|"email">) => request<User>("PUT","/api/me",profile),
  changePassword: (password:string,newPassword:string,passwordConfirm:string) => request<void>("POST","/api/password",{password,newPassword,passwordConfirm}),
  disableTwoFactor: (password: string, code: string) => request<void>("POST", "/api/2fa/disable", { password, code }),
  projects: () => request<Project[]>("GET", "/api/projects"),
  createProject: (name: string, description: string) => request<Project>("POST", "/api/projects", { name, description }),
  updateProject: (id: number, name: string, description: string) =>
    request<void>("PUT", `/api/projects/${id}`, { name, description }),
  deleteProject: (id: number, password: string) => request<void>("DELETE", `/api/projects/${id}`, { password }),
  setProjectIcon: (id: number, photo: Blob) => request<{ icon: string }>("PUT", `/api/projects/${id}/icon`, photo),
  deleteProjectIcon: (id: number) => request<void>("DELETE", `/api/projects/${id}/icon`),
  createEnvironment: (projectId: number, name: string) =>
    request<Environment>("POST", `/api/projects/${projectId}/environments`, { name }),
  renameEnvironment: (id: number, name: string) => request<void>("PUT", `/api/environments/${id}`, { name }),
  deleteEnvironment: (id: number, password: string) => request<void>("DELETE", `/api/environments/${id}`, { password }),
  apps: (environmentId: number) => request<App[]>("GET", `/api/environments/${environmentId}/apps`),
  resourceCatalog: () => request<ResourceCatalogResponse>("GET", "/api/resources/catalog"),
  scanMigrationSource: (provider: "coolify" | "dokploy", baseUrl: string, token: string) =>
    request<{ provider: string; items: MigrationSource[] }>("POST", "/api/migrations/scan", { provider, baseUrl, token }),
  createApp: (environmentId: number, app: AppInput) => request<App>("POST", `/api/environments/${environmentId}/apps`, app),
  updateApp: (id: number, app: AppInput) => request<void>("PUT", `/api/apps/${id}`, app),
  deleteApp: (id: number, password: string) => request<void>("DELETE", `/api/apps/${id}`, { password }),
  app: (id: number) => request<App>("GET", `/api/apps/${id}`),
  setDomains: (id: number, domains: DomainRecord[]) => request<void>("PUT", `/api/apps/${id}/domains`, { domains }),
  dns: (id: number) => request<Record<string, string[] | null>>("GET", `/api/apps/${id}/dns`),
  checkDomainDns: (id: number, host: string) =>
    request<DnsCheckResult>("GET", `/api/apps/${id}/dns/check?host=${encodeURIComponent(host)}`),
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
  appBackups: (appId: number) => request<AppBackup[]>("GET", `/api/apps/${appId}/backups`),
  appReadiness: (appId: number) => request<{ checks: ReadinessCheck[] }>("GET", `/api/apps/${appId}/readiness`),
  appHealth: (appId: number) => request<{ supported: boolean; healthy: boolean; status: number; checkedAt: number; probeError: boolean }>("GET", `/api/apps/${appId}/health`),
  appTasks: (appId: number) => request<{ tasks: AppTask[]; runs: AppTaskRun[] }>("GET", `/api/apps/${appId}/tasks`),
  appTags: (appId: number) => request<{ tags: TagItem[]; selected: number[] }>("GET", `/api/apps/${appId}/tags`),
  setAppTags: (appId: number, tagIds: number[]) => request<void>("PUT", `/api/apps/${appId}/tags`, { tagIds }),
  saveAppTask: (appId: number, task: Omit<AppTask, "appId">) => request<AppTask>(task.id ? "PUT" : "POST", `/api/apps/${appId}/tasks${task.id ? `/${task.id}` : ""}`, task),
  deleteAppTask: (appId: number, id: number) => request<void>("DELETE", `/api/apps/${appId}/tasks/${id}`),
  runAppTask: (appId: number, id: number) => request<AppTaskRun>("POST", `/api/apps/${appId}/tasks/${id}/run`),
  createAppBackup: (appId: number, volumeId: number) => request<AppBackup>("POST", `/api/apps/${appId}/backups`, { volumeId }),
  restoreAppBackup: (appId: number, id: number, password: string) => request<AppBackup>("POST", `/api/apps/${appId}/backups/${id}/restore`, { password }),
  verifyAppBackup: (appId: number, id: number) => request<{ backupId: number; verified: boolean; verifiedAt: number }>("POST", `/api/apps/${appId}/backups/${id}/verify`),
  deleteAppBackup: (appId: number, id: number) => request<void>("DELETE", `/api/apps/${appId}/backups/${id}`),
  appBackupDownloadUrl: (appId: number, id: number) => `/api/apps/${appId}/backups/${id}/download`,
  addVolume: (appId: number, name: string, mountPath: string) =>
    request<AppVolume>("POST", `/api/apps/${appId}/volumes`, { name, mountPath }),
  deleteVolume: (appId: number, volumeId: number) => request<void>("DELETE", `/api/apps/${appId}/volumes/${volumeId}`),
  updateHealth: (appId: number, healthPath: string, healthTimeout: number, healthMode?: "http" | "tcp") =>
    request<void>("PUT", `/api/apps/${appId}/health`, healthMode ? { healthPath, healthTimeout, healthMode } : { healthPath, healthTimeout }),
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
  apiKeys: () => request<APIKeysResponse>("GET", "/api/api-keys"),
  createAPIKey: (name: string, scopes: string, expiresInDays: number) =>
    request<CreateAPIKeyResponse>("POST", "/api/api-keys", { name, scopes, expiresInDays }),
  deleteAPIKey: (id: number) => request<void>("DELETE", `/api/api-keys/${id}`),
  gitConnection: (provider: GitProvider) =>
    request<{ connection: GitConnection | null }>("GET", `/api/integrations/git/${provider}`),
  connectGit: (provider: GitProvider, origin: string, token: string) =>
    request<GitConnection>("POST", `/api/integrations/git/${provider}`, { origin, token }),
  disconnectGit: (provider: GitProvider) => request<void>("DELETE", `/api/integrations/git/${provider}`),
  githubIntegrations: () => request<GitHubIntegrationsResponse>("GET", "/api/integrations/github"),
  prepareGitHubManifest: (name: string, organization = "") =>
    request<{ actionUrl: string; manifest: string }>("POST", "/api/integrations/github/manifest/prepare", {
      name,
      organization,
    }),
  createGitHubIntegration: (input: {
    name: string;
    account?: string;
    apiUrl?: string;
    appId?: string;
    installationId?: string;
    clientId?: string;
    token: string;
    webhookSecret?: string;
  }) => request<GitHubIntegration>("POST", "/api/integrations/github", input),
  updateGitHubIntegration: (
    id: number,
    input: {
      name: string;
      account?: string;
      apiUrl?: string;
      appId?: string;
      installationId?: string;
      clientId?: string;
      token?: string;
      webhookSecret?: string;
    },
  ) => request<GitHubIntegration>("PUT", `/api/integrations/github/${id}`, input),
  deleteGitHubIntegration: (id: number) => request<void>("DELETE", `/api/integrations/github/${id}`),
  testGitHubIntegration: (id: number) =>
    request<{ ok: boolean; account?: string; status?: string; message?: string }>(
      "POST",
      `/api/integrations/github/${id}/test`,
    ),
  githubIntegrationRepos: (id: number) => request<GitHubRepo[]>("GET", `/api/integrations/github/${id}/repos`),
  storageIntegrations: () => request<StorageIntegration[]>("GET", "/api/integrations/storage"),
  createStorageIntegration: (input: {
    name: string;
    provider: string;
    endpoint: string;
    region: string;
    bucket: string;
    prefix?: string;
    accessKey: string;
    secretKey: string;
    forcePathStyle: boolean;
  }) => request<StorageIntegration>("POST", "/api/integrations/storage", input),
  updateStorageIntegration: (
    id: number,
    input: {
      name: string;
      provider: string;
      endpoint: string;
      region: string;
      bucket: string;
      prefix?: string;
      accessKey: string;
      secretKey?: string;
      forcePathStyle: boolean;
    },
  ) => request<StorageIntegration>("PUT", `/api/integrations/storage/${id}`, input),
  validateStorageIntegration: (id: number) =>
    request<StorageIntegration>("POST", `/api/integrations/storage/${id}/validate`),
  deleteStorageIntegration: (id: number) => request<void>("DELETE", `/api/integrations/storage/${id}`),
  tagsOverview: () => request<TagsOverview>("GET", "/api/tags"),
  createTag: (name: string, color: string) => request<TagItem>("POST", "/api/tags", { name, color }),
  updateTag: (id: number, name: string, color: string) => request<void>("PUT", `/api/tags/${id}`, { name, color }),
  setTagResources: (id: number, resources: TagResource[]) =>
    request<void>("PUT", `/api/tags/${id}/resources`, { resources }),
  deleteTag: (id: number) => request<void>("DELETE", `/api/tags/${id}`),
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
  updateNotice: () => request<UpdateSettings>("GET", "/api/updates"),
  releaseDetails: (id: string) => request<ReleaseDetails>("GET", `/api/updates/${encodeURIComponent(id)}`),
  updateJob: () => request<UpdateJobStatus>("GET", "/api/update-job"),
  startUpdate: (releaseId: string, password: string, scheduledAt?: string) => request<UpdateJobStatus>("POST", "/api/update-job", { releaseId, password, scheduledAt }),
  cancelUpdate: (password: string) => request<UpdateJobStatus>("DELETE", "/api/update-job", { password }),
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
  applyStorageToBackup: (id: number) =>
    request<BackupSettingsData>("POST", `/api/settings/backup/s3/from-integration/${id}`),
  backupS3Secret: () => request<{ secret: string }>("GET", "/api/settings/backup/s3/secret"),
  deleteBackupExecution: (id: number, limit = 10, offset = 0) =>
    request<BackupSettingsData>("DELETE", `/api/settings/backup/executions/${id}?limit=${limit}&offset=${offset}`),
  cleanFailedBackups: (limit = 10, offset = 0) =>
    request<BackupSettingsData>("POST", `/api/settings/backup/executions/clean-failed?limit=${limit}&offset=${offset}`),
  cleanDeletedBackups: (limit = 10, offset = 0) =>
    request<BackupSettingsData>("POST", `/api/settings/backup/executions/clean-deleted?limit=${limit}&offset=${offset}`),
  fullBackups: (limit = 10, offset = 0) =>
    request<FullBackupOverview>("GET", `/api/settings/backup/full?limit=${limit}&offset=${offset}`),
  runFullBackup: (input: {
    includeDb: boolean;
    includeSecrets: boolean;
    includeMail: boolean;
    includeVolumes: boolean;
    uploadToS3: boolean;
  }) => request<FullBackupExecution>("POST", "/api/settings/backup/full/run", input),
  inspectFullBackup: (id: number) =>
    request<FullBackupInspectResult>("GET", `/api/settings/backup/full/${id}/inspect`),
  inspectUploadedFullBackup: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<FullBackupInspectResult>("POST", "/api/settings/backup/full/inspect", fd);
  },
  restoreFullBackup: (
    id: number,
    input: {
      password: string;
      restoreDb: boolean;
      restoreSecrets: boolean;
      restoreMail: boolean;
      restoreVolumes: boolean;
    },
  ) => request<FullBackupRestoreResult>("POST", `/api/settings/backup/full/${id}/restore`, input),
  restoreUploadedFullBackup: (
    file: File,
    input: {
      password: string;
      restoreDb: boolean;
      restoreSecrets: boolean;
      restoreMail: boolean;
      restoreVolumes: boolean;
    },
  ) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("password", input.password);
    fd.append("restoreDb", String(input.restoreDb));
    fd.append("restoreSecrets", String(input.restoreSecrets));
    fd.append("restoreMail", String(input.restoreMail));
    fd.append("restoreVolumes", String(input.restoreVolumes));
    return request<FullBackupRestoreResult>("POST", "/api/settings/backup/full/restore-upload", fd);
  },
  deleteFullBackup: (id: number) => request<void>("DELETE", `/api/settings/backup/full/${id}`),
  serverSettings: () => request<ServerSettingsData>("GET", "/api/servers"),
  saveServerSettings: (input: {
    name: string;
    description: string;
    address: string;
    sshUser: string;
    sshPort: number;
    timeoutSec: number;
    timezone: string;
    wildcardDomain: string;
  }) => request<ServerSettingsData>("PUT", "/api/servers", input),
  serverAddress: () => request<{ address: string }>("GET", "/api/servers/address"),
  validateServer: () => request<ServerSettingsData>("POST", "/api/servers/validate"),
  fetchServerDetails: () => request<ServerSettingsData>("POST", "/api/servers/details"),
  serverNodes: () => request<ServerNode[]>("GET", "/api/servers/nodes"),
  createServerNode: (input: ServerNodeInput) => request<ServerNode>("POST", "/api/servers/nodes", input),
  updateServerNode: (id: number, input: ServerNodeInput) => request<ServerNode>("PUT", `/api/servers/nodes/${id}`, input),
  deleteServerNode: (id: number) => request<void>("DELETE", `/api/servers/nodes/${id}`),
  serverNodeAddress: (id: number) => request<{ address: string }>("GET", `/api/servers/nodes/${id}/address`),
  validateServerNode: (id: number) => request<ServerNode>("POST", `/api/servers/nodes/${id}/validate`),
  team: () => request<TeamOverview>("GET", "/api/team"),
  saveTeam: (input: Partial<TeamSettings>) => request<TeamSettings>("PUT", "/api/team", input),
  setTeamAvatar: (photo: Blob) => request<{ avatar: string }>("PUT", "/api/team/avatar", photo),
  deleteTeamAvatar: () => request<void>("DELETE", "/api/team/avatar"),
  createTeamInvite: (input: { email: string; role: "admin" | "member"; scopes: string }) =>
    request<TeamInvite>("POST", "/api/team/invites", input),
  teamInviteLookup: (token: string) =>
    request<{ teamName: string; email: string; role: "admin" | "member"; scopes: string; expiresAt: number }>(
      "GET",
      `/api/team/invite?token=${encodeURIComponent(token)}`,
    ),
  acceptTeamInvite: (input: {
    token: string;
    name: string;
    username: string;
    password: string;
    passwordConfirm: string;
  }) => request<User>("POST", "/api/team/invite/accept", input),
  deleteTeamInvite: (id: number) => request<void>("DELETE", `/api/team/invites/${id}`),
  updateTeamMember: (id: number, role: "admin" | "member") => request<void>("PUT", `/api/team/members/${id}`, { role }),
  deleteTeamMember: (id: number) => request<void>("DELETE", `/api/team/members/${id}`),
  addons: () => request<ServerAddon[]>("GET", "/api/addons"),
  createCustomAddon: (input: {
    name: string;
    description?: string;
    image: string;
    command?: string;
    ports?: string;
    token?: string;
  }) => request<ServerAddon>("POST", "/api/addons/custom", input),
  installAddon: (id: string, input: { token?: string; hostname?: string; tag?: string }) =>
    request<ServerAddon>("POST", `/api/addons/${encodeURIComponent(id)}/install`, input),
  updateAddon: (id: string, input: { tag?: string } = {}) =>
    request<ServerAddon>("POST", `/api/addons/${encodeURIComponent(id)}/update`, input),
  stopAddon: (id: string) =>
    request<void>("POST", `/api/addons/${encodeURIComponent(id)}/stop`),
  removeAddon: (id: string) =>
    request<void>("DELETE", `/api/addons/${encodeURIComponent(id)}`),
  containers: () => request<ContainerInfo[]>("GET", "/api/containers"),
  containerAction: (id: string, action: "start" | "stop" | "restart" | "remove") =>
    request<void>("POST", `/api/containers/${encodeURIComponent(id)}/${action}`),
  containerLogs: (id: string, tail = 200) =>
    request<{ logs: string }>("GET", `/api/containers/${encodeURIComponent(id)}/logs?tail=${tail}`),
  cloudflareIntegrations: () => request<CloudflareIntegration[]>("GET", "/api/integrations/cloudflare"),
  createCloudflareIntegration: (input: { name: string; token: string }) =>
    request<CloudflareIntegration>("POST", "/api/integrations/cloudflare", input),
  testCloudflareIntegration: (id: number) =>
    request<{ ok: boolean; error?: string }>("POST", `/api/integrations/cloudflare/${id}/test`),
  deleteCloudflareIntegration: (id: number) =>
    request<void>("DELETE", `/api/integrations/cloudflare/${id}`),
  syncMailDomainCloudflare: (id: number) =>
    request<{ zoneId: string; created: number; updated: number; verified: boolean; records: MailDNSRecord[] }>(
      "POST",
      `/api/mail/domains/${id}/cloudflare`,
    ),
  mailStatus: () => request<{ enabled: boolean }>("GET", "/api/mail/status"),
  mail: (checkPort25 = false) => request<MailOverview>("GET", checkPort25 ? "/api/mail?checkPort25=1" : "/api/mail"),
  enableMail: (input: { hostname: string; roundcubeEnabled: boolean; roundcubeDomain: string }) =>
    request<MailService>("POST", "/api/mail/enable", input),
  disableMail: (purge: boolean) => request<void>("POST", "/api/mail/disable", { purge }),
  createMailDomain: (domain: string) => request<MailDomain>("POST", "/api/mail/domains", { domain }),
  verifyMailDomain: (id: number) =>
    request<{ verified: boolean; records: MailDNSRecord[] }>("POST", `/api/mail/domains/${id}/verify`),
  deleteMailDomain: (id: number, input: { domain: string; password: string }) =>
    request<void>("DELETE", `/api/mail/domains/${id}`, input),
  createMailMailbox: (input: {
    domainId: number;
    localPart: string;
    fullName: string;
    password: string;
    quotaMb: number;
  }) => request<MailMailbox>("POST", "/api/mail/mailboxes", input),
  updateMailMailbox: (
    id: number,
    input: {
      fullName: string;
      password?: string;
      quotaMb: number;
    },
  ) => request<MailMailbox>("PUT", `/api/mail/mailboxes/${id}`, input),
  deleteMailMailbox: (id: number, input: { email: string; password: string }) =>
    request<void>("DELETE", `/api/mail/mailboxes/${id}`, input),
  syncMail: () => request<{ domains: number; mailboxes: number }>("POST", "/api/mail/sync"),
};

export const toApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, "unexpected"));
