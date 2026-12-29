// Package catalog holds the built-in application source types, databases, and 1-click services.
package catalog

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"slices"
)

// Kind groups resources on the chooser and environment table.
type Kind string

const (
	KindApplication Kind = "application"
	KindDatabase    Kind = "database"
	KindService     Kind = "service"
)

// EnvVar defines a variable provisioned automatically when creating a template resource.
type EnvVar struct {
	Name           string `json:"name"`
	Value          string `json:"value,omitempty"`
	GenerateHex    int    `json:"-"` // random hex byte count when Value is empty
	GenerateBase64 int    `json:"-"` // random base64 byte count when Value is empty
	HashBcryptOf   string `json:"-"` // bcrypt hash of another provisioned EnvVar's value
	Literal        bool   `json:"literal,omitempty"`
}

// Template describes an application type, database, or 1-click service.
type Template struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Kind           Kind     `json:"kind"`
	Category       string   `json:"category"`
	SourceType     string   `json:"sourceType"` // git, dockerfile, compose, image
	Subtitle       string   `json:"subtitle,omitempty"`
	Description    string   `json:"description"`
	Repository     string   `json:"repository,omitempty"`
	Image          string   `json:"image,omitempty"`
	Command        string   `json:"command,omitempty"`
	ComposeYAML    string   `json:"composeYaml,omitempty"`
	PrimaryService string   `json:"primaryService,omitempty"`
	DefaultPort    int      `json:"defaultPort"`
	HealthMode     string   `json:"healthMode"` // http or tcp
	HealthPath     string   `json:"healthPath"`
	Volumes        []string `json:"volumes,omitempty"`
	Env            []EnvVar `json:"env,omitempty"`
	DocsURL        string   `json:"docsUrl,omitempty"`
	WebsiteURL     string   `json:"websiteUrl,omitempty"`
	RequiresSSH    bool     `json:"requiresSsh,omitempty"`
	NeedsHostIP    bool     `json:"needsHostIp,omitempty"`
	Beta           bool     `json:"beta,omitempty"`
	ExtraCaps      []string `json:"-"`
	Sysctls        []string `json:"-"`
	ExtraPorts     []string `json:"-"`
	ExtraBinds     []string `json:"-"`
	DefaultTimeout int      `json:"-"`
}

// GenerateValue produces the initial value for an EnvVar, creating cryptographically random secrets when needed.
func (v EnvVar) GenerateValue() string {
	if v.GenerateHex > 0 {
		buf := make([]byte, v.GenerateHex)
		_, _ = rand.Read(buf)
		return hex.EncodeToString(buf)
	}
	if v.GenerateBase64 > 0 {
		buf := make([]byte, v.GenerateBase64)
		_, _ = rand.Read(buf)
		return base64.RawURLEncoding.EncodeToString(buf)
	}
	return v.Value
}

// List returns a copy of all catalog templates in display order.
func List() []Template {
	return slices.Clone(templates)
}

// Find returns a template by its ID, or false when unknown.
func Find(id string) (Template, bool) {
	for _, item := range templates {
		if item.ID == id {
			return item, true
		}
	}
	return Template{}, false
}

var templates = []Template{
	// Applications
	{
		ID:          "public-git",
		Name:        "Public Git Repository",
		Kind:        KindApplication,
		Category:    "git",
		SourceType:  "git",
		Subtitle:    "Git source",
		Description: "Deploy any public Git repository. Surn builds it from source with Dockerfile or auto-detection.",
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/",
	},
	{
		ID:          "private-git-ssh",
		Name:        "Private Git Repository (with Deploy Key)",
		Kind:        KindApplication,
		Category:    "git",
		SourceType:  "git",
		Subtitle:    "Git source",
		Description: "Deploy a private repository over SSH with a deploy key saved in Surn.",
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/",
		RequiresSSH: true,
	},
	{
		ID:          "github-app",
		Name:        "Git Repository (GitHub)",
		Kind:        KindApplication,
		Category:    "git",
		SourceType:  "git",
		Subtitle:    "Git source",
		Description: "Deploy public or private GitHub repositories with webhook push deploys.",
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/",
		DocsURL:     "https://docs.github.com",
	},
	{
		ID:          "gitlab-app",
		Name:        "Git Repository (GitLab)",
		Kind:        KindApplication,
		Category:    "git",
		SourceType:  "git",
		Subtitle:    "Git source",
		Description: "Deploy public or private GitLab repositories with push webhook triggers.",
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/",
		DocsURL:     "https://docs.gitlab.com",
	},
	{
		ID:          "gitea-app",
		Name:        "Git Repository (Gitea / Forgejo)",
		Kind:        KindApplication,
		Category:    "git",
		SourceType:  "git",
		Subtitle:    "Git source",
		Description: "Deploy public or private Gitea, Forgejo, or Codeberg repositories.",
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/",
	},
	{
		ID:          "dockerfile",
		Name:        "Dockerfile",
		Kind:        KindApplication,
		Category:    "docker",
		SourceType:  "dockerfile",
		Subtitle:    "Docker source",
		Description: "Deploy an application using a custom inline Dockerfile without a Git repository.",
		ComposeYAML: "FROM nginx:alpine\nEXPOSE 80\n",
		DefaultPort: 80,
		HealthMode:  "http",
		HealthPath:  "/",
	},
	{
		ID:             "docker-compose",
		Name:           "Docker Compose",
		Kind:           KindApplication,
		Category:       "docker",
		SourceType:     "compose",
		Subtitle:       "Docker source",
		Description:    "Deploy a multi-container application using a Docker Compose YAML file.",
		PrimaryService: "app",
		ComposeYAML:    "services:\n  app:\n    image: nginx:alpine\n    restart: unless-stopped\n",
		DefaultPort:    80,
		HealthMode:     "http",
		HealthPath:     "/",
	},
	{
		ID:          "docker-image",
		Name:        "Docker Image",
		Kind:        KindApplication,
		Category:    "docker",
		SourceType:  "image",
		Subtitle:    "Docker source",
		Description: "Deploy an application using a prebuilt image from Docker Hub, GHCR, or any registry.",
		Image:       "nginx:alpine",
		DefaultPort: 80,
		HealthMode:  "http",
		HealthPath:  "/",
	},

	// Databases
	{
		ID:          "postgresql",
		Name:        "PostgreSQL",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "An extensible relational database with strong SQL support.",
		Image:       "postgres:16-alpine",
		DefaultPort: 5432,
		HealthMode:  "tcp",
		HealthPath:  "/",
		Volumes:     []string{"/var/lib/postgresql/data"},
		Env: []EnvVar{
			{Name: "POSTGRES_USER", Value: "postgres"},
			{Name: "POSTGRES_DB", Value: "app"},
			{Name: "POSTGRES_PASSWORD", GenerateHex: 16},
		},
		DocsURL:    "https://www.postgresql.org/docs/",
		WebsiteURL: "https://www.postgresql.org/",
	},
	{
		ID:          "mysql",
		Name:        "MySQL",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "A relational database for web and general-purpose applications.",
		Image:       "mysql:8.4",
		DefaultPort: 3306,
		HealthMode:  "tcp",
		HealthPath:  "/",
		Volumes:     []string{"/var/lib/mysql"},
		Env: []EnvVar{
			{Name: "MYSQL_DATABASE", Value: "app"},
			{Name: "MYSQL_USER", Value: "mysql"},
			{Name: "MYSQL_PASSWORD", GenerateHex: 16},
			{Name: "MYSQL_ROOT_PASSWORD", GenerateHex: 16},
		},
		DocsURL:    "https://dev.mysql.com/doc/",
		WebsiteURL: "https://www.mysql.com/",
	},
	{
		ID:          "mariadb",
		Name:        "MariaDB",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "A relational database and drop-in replacement for MySQL.",
		Image:       "mariadb:11",
		DefaultPort: 3306,
		HealthMode:  "tcp",
		HealthPath:  "/",
		Volumes:     []string{"/var/lib/mysql"},
		Env: []EnvVar{
			{Name: "MARIADB_DATABASE", Value: "app"},
			{Name: "MARIADB_USER", Value: "mariadb"},
			{Name: "MARIADB_PASSWORD", GenerateHex: 16},
			{Name: "MARIADB_ROOT_PASSWORD", GenerateHex: 16},
		},
		DocsURL:    "https://mariadb.com/kb/en/",
		WebsiteURL: "https://mariadb.org/",
	},
	{
		ID:          "redis",
		Name:        "Redis / Valkey",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "An in-memory key-value store for caching, queues, and sessions.",
		Image:       "valkey/valkey:8-alpine",
		Command:     "valkey-server --appendonly yes",
		DefaultPort: 6379,
		HealthMode:  "tcp",
		HealthPath:  "/",
		Volumes:     []string{"/data"},
		DocsURL:     "https://valkey.io/docs/",
		WebsiteURL:  "https://valkey.io/",
	},
	{
		ID:          "keydb",
		Name:        "KeyDB",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "A multithreaded, Redis-compatible in-memory store.",
		Image:       "eqalpha/keydb:latest",
		DefaultPort: 6379,
		HealthMode:  "tcp",
		HealthPath:  "/",
		Volumes:     []string{"/data"},
		DocsURL:     "https://docs.keydb.dev/",
		WebsiteURL:  "https://keydb.dev/",
	},
	{
		ID:          "dragonfly",
		Name:        "Dragonfly",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "An in-memory datastore compatible with Redis and Memcached.",
		Image:       "docker.dragonflydb.io/dragonflydb/dragonfly:latest",
		DefaultPort: 6379,
		HealthMode:  "tcp",
		HealthPath:  "/",
		Volumes:     []string{"/data"},
		DocsURL:     "https://www.dragonflydb.io/docs",
		WebsiteURL:  "https://www.dragonflydb.io/",
	},
	{
		ID:          "mongodb",
		Name:        "MongoDB",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "A NoSQL database that stores JSON-like documents.",
		Image:       "mongo:7",
		DefaultPort: 27017,
		HealthMode:  "tcp",
		HealthPath:  "/",
		Volumes:     []string{"/data/db"},
		Env: []EnvVar{
			{Name: "MONGO_INITDB_ROOT_USERNAME", Value: "root"},
			{Name: "MONGO_INITDB_ROOT_PASSWORD", GenerateHex: 16},
		},
		DocsURL:    "https://www.mongodb.com/docs/",
		WebsiteURL: "https://www.mongodb.com/",
	},
	{
		ID:          "clickhouse",
		Name:        "ClickHouse",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "A column-oriented database for real-time analytics.",
		Image:       "clickhouse/clickhouse-server:latest",
		DefaultPort: 8123,
		HealthMode:  "http",
		HealthPath:  "/ping",
		Volumes:     []string{"/var/lib/clickhouse"},
		Env: []EnvVar{
			{Name: "CLICKHOUSE_USER", Value: "default"},
			{Name: "CLICKHOUSE_PASSWORD", GenerateHex: 16},
		},
		DocsURL:    "https://clickhouse.com/docs",
		WebsiteURL: "https://clickhouse.com/",
	},
	{
		ID:          "sqlite",
		Name:        "SQLite",
		Kind:        KindDatabase,
		Category:    "database",
		SourceType:  "image",
		Description: "A lightweight relational database stored in a single file with HTTP API (libSQL / sqld).",
		Image:       "ghcr.io/tursodatabase/libsql-server:latest",
		DefaultPort: 8080,
		HealthMode:  "http",
		HealthPath:  "/health",
		Volumes:     []string{"/var/lib/sqld"},
		Env: []EnvVar{
			{Name: "SQLD_NODE", Value: "primary"},
			{Name: "SQLD_HTTP_LISTEN_ADDR", Value: "0.0.0.0:8080"},
		},
		Beta:       true,
		DocsURL:    "https://docs.turso.tech/",
		WebsiteURL: "https://www.sqlite.org/",
	},

	// Services (1-Click Self-Hosted Catalog)
	{
		ID:          "pursae",
		Name:        "Pursae",
		Kind:        KindService,
		Category:    "cms",
		SourceType:  "git",
		Subtitle:    "Go tabanlı CMS",
		Description: "A 1:1 WordPress clone rewritten in Go.",
		Repository:  "https://github.com/pursae/pursae",
		DefaultPort: 8080,
		HealthMode:  "http",
		HealthPath:  "/",
		DocsURL:     "https://github.com/pursae/pursae",
		WebsiteURL:  "https://pursae.com/",
	},
	{
		ID:          "activepieces",
		Name:        "Activepieces",
		Kind:        KindService,
		Category:    "automation",
		SourceType:  "image",
		Description: "Open source no-code business automation.",
		Image:       "ghcr.io/activepieces/activepieces:latest",
		DefaultPort: 80,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/root/.activepieces"},
		Env: []EnvVar{
			{Name: "AP_ENCRYPTION_KEY", GenerateHex: 16},
			{Name: "AP_JWT_SECRET", GenerateHex: 16},
			{Name: "AP_DB_TYPE", Value: "SQLITE3"},
		},
		DocsURL:    "https://www.activepieces.com/docs",
		WebsiteURL: "https://www.activepieces.com/",
	},
	{
		ID:          "actualbudget",
		Name:        "Actual Budget",
		Kind:        KindService,
		Category:    "productivity",
		SourceType:  "image",
		Description: "A local-first personal finance app.",
		Image:       "actualbudget/actual-server:latest",
		DefaultPort: 5006,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/data"},
		DocsURL:     "https://actualbudget.org/docs/",
		WebsiteURL:  "https://actualbudget.org/",
	},
	{
		ID:          "anythingllm",
		Name:        "AnythingLLM",
		Kind:        KindService,
		Category:    "ai",
		SourceType:  "image",
		Description: "The easiest to use, all-in-one AI application that can do RAG, AI Agents, and much more.",
		Image:       "mintplexlabs/anythingllm:latest",
		DefaultPort: 3001,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/app/server/storage"},
		Env: []EnvVar{
			{Name: "STORAGE_DIR", Value: "/app/server/storage"},
		},
		DocsURL:    "https://docs.anythingllm.com/",
		WebsiteURL: "https://anythingllm.com/",
	},
	{
		ID:          "appsmith",
		Name:        "Appsmith",
		Kind:        KindService,
		Category:    "devtools",
		SourceType:  "image",
		Description: "A low-code application platform for building internal tools.",
		Image:       "appsmith/appsmith-ce:latest",
		DefaultPort: 80,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/appsmith-stacks"},
		DocsURL:     "https://docs.appsmith.com/",
		WebsiteURL:  "https://www.appsmith.com/",
	},
	{
		ID:          "audiobookshelf",
		Name:        "Audiobookshelf",
		Kind:        KindService,
		Category:    "media",
		SourceType:  "image",
		Description: "Self-hosted audiobook, ebook, and podcast server.",
		Image:       "ghcr.io/advplyr/audiobookshelf:latest",
		DefaultPort: 80,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/config", "/metadata", "/audiobooks", "/podcasts"},
		DocsURL:     "https://www.audiobookshelf.org/docs/",
		WebsiteURL:  "https://www.audiobookshelf.org/",
	},
	{
		ID:             "authentik",
		Name:           "Authentik",
		Kind:           KindService,
		Category:       "security",
		SourceType:     "compose",
		PrimaryService: "server",
		Description:    "An open-source Identity Provider, focused on flexibility and versatility.",
		ComposeYAML: `services:
  postgresql:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: authentik
      POSTGRES_USER: authentik
      POSTGRES_PASSWORD: ${PG_PASS}
    volumes:
      - authentik_db:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U authentik -d authentik"]
      interval: 5s
      timeout: 5s
      retries: 20
      start_period: 10s
  redis:
    image: valkey/valkey:8-alpine
    restart: unless-stopped
    command: --save 60 1 --loglevel warning
    healthcheck:
      test: ["CMD", "valkey-cli", "ping"]
      interval: 5s
      timeout: 5s
      retries: 10
  server:
    image: ghcr.io/goauthentik/server:latest
    restart: unless-stopped
    command: server
    depends_on:
      postgresql:
        condition: service_healthy
      redis:
        condition: service_healthy
    environment:
      AUTHENTIK_REDIS__HOST: redis
      AUTHENTIK_POSTGRESQL__HOST: postgresql
      AUTHENTIK_POSTGRESQL__USER: authentik
      AUTHENTIK_POSTGRESQL__NAME: authentik
      AUTHENTIK_POSTGRESQL__PASSWORD: ${PG_PASS}
      AUTHENTIK_SECRET_KEY: ${AUTHENTIK_SECRET_KEY}
    volumes:
      - authentik_media:/media
      - authentik_templates:/templates
volumes:
  authentik_db:
  authentik_media:
  authentik_templates:
`,
		DefaultPort: 9000,
		HealthMode:  "http",
		HealthPath:  "/-/health/live/",
		Env: []EnvVar{
			{Name: "PG_PASS", GenerateHex: 16},
			{Name: "AUTHENTIK_SECRET_KEY", GenerateBase64: 32},
		},
		DocsURL:    "https://docs.goauthentik.io/",
		WebsiteURL: "https://goauthentik.io/",
	},
	{
		ID:          "dashy",
		Name:        "Dashy",
		Kind:        KindService,
		Category:    "productivity",
		SourceType:  "image",
		Description: "A feature-rich, self-hosted personal dashboard for your homelab and services.",
		Image:       "lissy93/dashy:latest",
		DefaultPort: 8080,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/app/user-data"},
		Env: []EnvVar{
			{Name: "NODE_ENV", Value: "production"},
		},
		DocsURL:    "https://dashy.to/docs/",
		WebsiteURL: "https://dashy.to/",
	},
	{
		ID:             "directus",
		Name:           "Directus",
		Kind:           KindService,
		Category:       "cms",
		SourceType:     "compose",
		PrimaryService: "directus",
		Description:    "Real-time API and App dashboard for managing SQL databases and headless content.",
		ComposeYAML: `services:
  database:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: directus
      POSTGRES_PASSWORD: ${DB_PASSWORD}
      POSTGRES_DB: directus
    volumes:
      - directus_db:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U directus -d directus"]
      interval: 5s
      timeout: 5s
      retries: 20
      start_period: 10s
  directus:
    image: directus/directus:latest
    restart: unless-stopped
    depends_on:
      database:
        condition: service_healthy
    environment:
      KEY: ${DIRECTUS_KEY}
      SECRET: ${DIRECTUS_SECRET}
      DB_CLIENT: pg
      DB_HOST: database
      DB_PORT: "5432"
      DB_DATABASE: directus
      DB_USER: directus
      DB_PASSWORD: ${DB_PASSWORD}
      ADMIN_EMAIL: admin@example.com
      ADMIN_PASSWORD: ${ADMIN_PASSWORD}
    volumes:
      - directus_uploads:/directus/uploads
volumes:
  directus_db:
  directus_uploads:
`,
		DefaultPort: 8055,
		HealthMode:  "http",
		HealthPath:  "/server/health",
		Env: []EnvVar{
			{Name: "DB_PASSWORD", GenerateHex: 16},
			{Name: "DIRECTUS_KEY", GenerateHex: 16},
			{Name: "DIRECTUS_SECRET", GenerateBase64: 24},
			{Name: "ADMIN_PASSWORD", GenerateHex: 12},
		},
		DocsURL:    "https://docs.directus.io/",
		WebsiteURL: "https://directus.io/",
	},
	{
		ID:             "ghost",
		Name:           "Ghost",
		Kind:           KindService,
		Category:       "cms",
		SourceType:     "compose",
		PrimaryService: "ghost",
		Description:    "Modern open-source publishing platform for blogs, newsletters, and memberships.",
		ComposeYAML: `services:
  db:
    image: mysql:8.4
    restart: unless-stopped
    environment:
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
      MYSQL_DATABASE: ghost
      MYSQL_USER: ghost
      MYSQL_PASSWORD: ${MYSQL_PASSWORD}
    volumes:
      - ghost_db:/var/lib/mysql
    healthcheck:
      test: ["CMD-SHELL", "mysqladmin ping -h 127.0.0.1 -u root -p$$MYSQL_ROOT_PASSWORD --silent"]
      interval: 5s
      timeout: 5s
      retries: 20
      start_period: 15s
  ghost:
    image: ghost:5-alpine
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      database__client: mysql
      database__connection__host: db
      database__connection__user: ghost
      database__connection__password: ${MYSQL_PASSWORD}
      database__connection__database: ghost
      url: ${SURN_URL}
    volumes:
      - ghost_content:/var/lib/ghost/content
volumes:
  ghost_db:
  ghost_content:
`,
		DefaultPort: 2368,
		HealthMode:  "http",
		HealthPath:  "/",
		Env: []EnvVar{
			{Name: "MYSQL_ROOT_PASSWORD", GenerateHex: 16},
			{Name: "MYSQL_PASSWORD", GenerateHex: 16},
		},
		DocsURL:    "https://ghost.org/docs/",
		WebsiteURL: "https://ghost.org/",
	},
	{
		ID:          "gitea",
		Name:        "Gitea",
		Kind:        KindService,
		Category:    "devtools",
		SourceType:  "image",
		Description: "Painless self-hosted all-in-one software development and Git hosting service.",
		Image:       "gitea/gitea:latest",
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/data"},
		DocsURL:     "https://docs.gitea.com/",
		WebsiteURL:  "https://about.gitea.com/",
	},
	{
		ID:          "grafana",
		Name:        "Grafana",
		Kind:        KindService,
		Category:    "monitoring",
		SourceType:  "image",
		Description: "Open-source analytics, observability dashboards, and alerting platform.",
		Image:       "grafana/grafana:latest",
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/api/health",
		Volumes:     []string{"/var/lib/grafana"},
		Env: []EnvVar{
			{Name: "GF_SECURITY_ADMIN_USER", Value: "admin"},
			{Name: "GF_SECURITY_ADMIN_PASSWORD", GenerateHex: 12},
		},
		DocsURL:    "https://grafana.com/docs/",
		WebsiteURL: "https://grafana.com/",
	},
	{
		ID:          "home-assistant",
		Name:        "Home Assistant",
		Kind:        KindService,
		Category:    "automation",
		SourceType:  "image",
		Description: "Open source home automation platform that puts local control and privacy first.",
		Image:       "ghcr.io/home-assistant/home-assistant:stable",
		DefaultPort: 8123,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/config"},
		Env: []EnvVar{
			{Name: "TZ", Value: "UTC"},
		},
		DocsURL:    "https://www.home-assistant.io/docs/",
		WebsiteURL: "https://www.home-assistant.io/",
	},
	{
		ID:          "jellyfin",
		Name:        "Jellyfin",
		Kind:        KindService,
		Category:    "media",
		SourceType:  "image",
		Description: "The volunteer-built free software media system to stream movies, TV, and music.",
		Image:       "jellyfin/jellyfin:latest",
		DefaultPort: 8096,
		HealthMode:  "http",
		HealthPath:  "/health",
		Volumes:     []string{"/config", "/cache", "/media"},
		DocsURL:     "https://jellyfin.org/docs/",
		WebsiteURL:  "https://jellyfin.org/",
	},
	{
		ID:          "memos",
		Name:        "Memos",
		Kind:        KindService,
		Category:    "productivity",
		SourceType:  "image",
		Description: "Privacy-first, lightweight note-taking service built with Markdown.",
		Image:       "neosmemo/memos:stable",
		DefaultPort: 5230,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/var/opt/memos"},
		DocsURL:     "https://www.usememos.com/docs",
		WebsiteURL:  "https://www.usememos.com/",
	},
	{
		ID:          "metabase",
		Name:        "Metabase",
		Kind:        KindService,
		Category:    "analytics",
		SourceType:  "image",
		Description: "Business intelligence, SQL dashboards, and data visualization tool.",
		Image:       "metabase/metabase:latest",
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/api/health",
		Volumes:     []string{"/metabase-data"},
		Env: []EnvVar{
			{Name: "MB_DB_FILE", Value: "/metabase-data/metabase.db"},
		},
		DocsURL:    "https://www.metabase.com/docs/latest/",
		WebsiteURL: "https://www.metabase.com/",
	},
	{
		ID:          "minio",
		Name:        "MinIO",
		Kind:        KindService,
		Category:    "storage",
		SourceType:  "image",
		Description: "High-performance, S3-compatible object storage with web console.",
		Image:       "minio/minio:latest",
		Command:     "server /data --console-address :9001",
		DefaultPort: 9001,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/data"},
		Env: []EnvVar{
			{Name: "MINIO_ROOT_USER", Value: "minioadmin"},
			{Name: "MINIO_ROOT_PASSWORD", GenerateHex: 16},
		},
		DocsURL:    "https://min.io/docs/minio/linux/index.html",
		WebsiteURL: "https://min.io/",
	},
	{
		ID:          "n8n",
		Name:        "n8n",
		Kind:        KindService,
		Category:    "automation",
		SourceType:  "image",
		Description: "Fair-code workflow automation platform with native AI capabilities and 400+ integrations.",
		Image:       "n8nio/n8n:latest",
		DefaultPort: 5678,
		HealthMode:  "http",
		HealthPath:  "/healthz",
		Volumes:     []string{"/home/node/.n8n"},
		Env: []EnvVar{
			{Name: "N8N_ENCRYPTION_KEY", GenerateHex: 16},
			{Name: "GENERIC_TIMEZONE", Value: "UTC"},
			{Name: "N8N_SECURE_COOKIE", Value: "false"},
		},
		DocsURL:    "https://docs.n8n.io/",
		WebsiteURL: "https://n8n.io/",
	},
	{
		ID:             "nextcloud",
		Name:           "Nextcloud",
		Kind:           KindService,
		Category:       "storage",
		SourceType:     "image",
		Description:    "Self-hosted productivity platform, file sync & share, calendar, and collaboration suite.",
		Image:          "nextcloud:stable",
		DefaultPort:    80,
		HealthMode:     "http",
		HealthPath:     "/",
		DefaultTimeout: 180,
		Volumes:        []string{"/var/www/html"},
		DocsURL:        "https://docs.nextcloud.com/",
		WebsiteURL:     "https://nextcloud.com/",
	},
	{
		ID:          "ntfy",
		Name:        "ntfy",
		Kind:        KindService,
		Category:    "monitoring",
		SourceType:  "image",
		Description: "Simple HTTP-based pub-sub notification service to send push alerts to phone or desktop.",
		Image:       "binwiederhier/ntfy:latest",
		Command:     "serve",
		DefaultPort: 80,
		HealthMode:  "http",
		HealthPath:  "/v1/health",
		Volumes:     []string{"/var/cache/ntfy", "/etc/ntfy"},
		Env: []EnvVar{
			{Name: "TZ", Value: "UTC"},
			{Name: "NTFY_CACHE_FILE", Value: "/var/cache/ntfy/cache.db"},
		},
		DocsURL:    "https://docs.ntfy.sh/",
		WebsiteURL: "https://ntfy.sh/",
	},
	{
		ID:          "paperless-ngx",
		Name:        "Paperless-ngx",
		Kind:        KindService,
		Category:    "productivity",
		SourceType:  "image",
		Description: "Community-supported document management system that transforms physical docs into searchable archives.",
		Image:       "ghcr.io/paperless-ngx/paperless-ngx:latest",
		DefaultPort: 8000,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/usr/src/paperless/data", "/usr/src/paperless/media", "/usr/src/paperless/consume"},
		Env: []EnvVar{
			{Name: "PAPERLESS_SECRET_KEY", GenerateHex: 24},
			{Name: "PAPERLESS_ADMIN_USER", Value: "admin"},
			{Name: "PAPERLESS_ADMIN_PASSWORD", GenerateHex: 12},
		},
		DocsURL:    "https://docs.paperless-ngx.com/",
		WebsiteURL: "https://docs.paperless-ngx.com/",
	},
	{
		ID:             "pi-hole",
		Name:           "Pi-hole",
		Kind:           KindService,
		Category:       "network",
		SourceType:     "image",
		Description:    "Network-wide DNS sinkhole and ad blocker with a built-in web admin interface.",
		Image:          "pihole/pihole:latest",
		DefaultPort:    80,
		HealthMode:     "http",
		HealthPath:     "/admin/",
		DefaultTimeout: 120,
		Volumes:        []string{"/etc/pihole", "/etc/dnsmasq.d"},
		Env: []EnvVar{
			{Name: "TZ", Value: "UTC"},
			{Name: "FTLCONF_dns_listeningMode", Value: "all"},
			{Name: "FTLCONF_webserver_api_password", GenerateHex: 12},
			{Name: "WEBPASSWORD", GenerateHex: 12},
		},
		ExtraCaps:  []string{"NET_ADMIN", "NET_RAW", "SETFCAP", "SYS_NICE"},
		DocsURL:    "https://docs.pi-hole.net/",
		WebsiteURL: "https://pi-hole.net/",
	},
	{
		ID:          "pocketbase",
		Name:        "PocketBase",
		Kind:        KindService,
		Category:    "devtools",
		SourceType:  "image",
		Description: "Open source backend in 1 file with embedded SQLite, real-time subscriptions, auth, and admin UI.",
		Image:       "ghcr.io/muchobien/pocketbase:latest",
		DefaultPort: 8090,
		HealthMode:  "http",
		HealthPath:  "/api/health",
		Volumes:     []string{"/pb_data"},
		DocsURL:     "https://pocketbase.io/docs/",
		WebsiteURL:  "https://pocketbase.io/",
	},
	{
		ID:          "portainer",
		Name:        "Portainer",
		Kind:        KindService,
		Category:    "devtools",
		SourceType:  "image",
		Description: "Universal container management UI for Docker environments, stacks, and volumes.",
		Image:       "portainer/portainer-ce:latest",
		DefaultPort: 9000,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/data"},
		ExtraBinds:  []string{"/var/run/docker.sock:/var/run/docker.sock"},
		DocsURL:     "https://docs.portainer.io/",
		WebsiteURL:  "https://www.portainer.io/",
	},
	{
		ID:          "searxng",
		Name:        "SearXNG",
		Kind:        KindService,
		Category:    "network",
		SourceType:  "image",
		Description: "Privacy-respecting, hackable metasearch engine aggregating results from 70+ search services.",
		Image:       "searxng/searxng:latest",
		DefaultPort: 8080,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/etc/searxng"},
		Env: []EnvVar{
			{Name: "SEARXNG_SECRET", GenerateHex: 24},
		},
		DocsURL:    "https://docs.searxng.org/",
		WebsiteURL: "https://github.com/searxng/searxng",
	},
	{
		ID:          "stirling-pdf",
		Name:        "Stirling PDF",
		Kind:        KindService,
		Category:    "productivity",
		SourceType:  "image",
		Description: "Locally hosted all-in-one PDF manipulation suite for merging, splitting, OCR, and signing.",
		Image:       "stirlingtools/stirling-pdf:latest",
		DefaultPort: 8080,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/usr/share/tessdata", "/configs"},
		DocsURL:     "https://docs.stirlingpdf.com/",
		WebsiteURL:  "https://www.stirlingpdf.com/",
	},
	{
		ID:             "strapi",
		Name:           "Strapi",
		Kind:           KindService,
		Category:       "cms",
		SourceType:     "compose",
		PrimaryService: "strapi",
		Description:    "Leading open-source headless CMS for building customizable REST and GraphQL APIs.",
		ComposeYAML: `services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: strapi
      POSTGRES_USER: strapi
      POSTGRES_PASSWORD: ${DATABASE_PASSWORD}
    volumes:
      - strapi_db:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U strapi -d strapi"]
      interval: 5s
      timeout: 5s
      retries: 20
      start_period: 10s
  strapi:
    image: naskio/strapi:latest
    restart: unless-stopped
    depends_on:
      postgres:
        condition: service_healthy
    environment:
      DATABASE_CLIENT: postgres
      DATABASE_HOST: postgres
      DATABASE_PORT: "5432"
      DATABASE_NAME: strapi
      DATABASE_USERNAME: strapi
      DATABASE_PASSWORD: ${DATABASE_PASSWORD}
      APP_KEYS: ${APP_KEYS}
      API_TOKEN_SALT: ${API_TOKEN_SALT}
      ADMIN_JWT_SECRET: ${ADMIN_JWT_SECRET}
      JWT_SECRET: ${JWT_SECRET}
    volumes:
      - strapi_app:/srv/app
volumes:
  strapi_db:
  strapi_app:
`,
		DefaultPort: 1337,
		HealthMode:  "http",
		HealthPath:  "/",
		Env: []EnvVar{
			{Name: "DATABASE_PASSWORD", GenerateHex: 16},
			{Name: "APP_KEYS", GenerateBase64: 24},
			{Name: "API_TOKEN_SALT", GenerateBase64: 16},
			{Name: "ADMIN_JWT_SECRET", GenerateBase64: 24},
			{Name: "JWT_SECRET", GenerateBase64: 24},
		},
		DocsURL:    "https://docs.strapi.io/",
		WebsiteURL: "https://strapi.io/",
	},
	{
		ID:             "supabase",
		Name:           "Supabase",
		Kind:           KindService,
		Category:       "devtools",
		SourceType:     "compose",
		PrimaryService: "studio",
		Description:    "Open-source Firebase alternative with PostgreSQL, Studio UI, Auth, and PostgREST API.",
		ComposeYAML: `services:
  db:
    image: supabase/postgres:15.6.1.143
    restart: unless-stopped
    environment:
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: postgres
      JWT_SECRET: ${JWT_SECRET}
      JWT_EXP: "3600"
    volumes:
      - supabase_db:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d postgres"]
      interval: 5s
      timeout: 5s
      retries: 20
      start_period: 15s
  auth:
    image: supabase/gotrue:v2.164.0
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      GOTRUE_API_HOST: 0.0.0.0
      GOTRUE_API_PORT: "9999"
      API_EXTERNAL_URL: ${SURN_URL}
      GOTRUE_DB_DRIVER: postgres
      GOTRUE_DB_DATABASE_URL: postgres://supabase_auth_admin:${POSTGRES_PASSWORD}@db:5432/postgres
      GOTRUE_SITE_URL: ${SURN_URL}
      GOTRUE_JWT_SECRET: ${JWT_SECRET}
  rest:
    image: postgrest/postgrest:v12.2.3
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      PGRST_DB_URI: postgres://authenticator:${POSTGRES_PASSWORD}@db:5432/postgres
      PGRST_DB_SCHEMAS: public,storage,graphql_public
      PGRST_DB_ANON_ROLE: anon
      PGRST_JWT_SECRET: ${JWT_SECRET}
  meta:
    image: supabase/postgres-meta:v0.84.2
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      PG_META_PORT: "8080"
      PG_META_DB_HOST: db
      PG_META_DB_PORT: "5432"
      PG_META_DB_NAME: postgres
      PG_META_DB_USER: supabase_admin
      PG_META_DB_PASSWORD: ${POSTGRES_PASSWORD}
  studio:
    image: supabase/studio:20241029-46e1e40
    restart: unless-stopped
    depends_on:
      - meta
    environment:
      STUDIO_PG_META_URL: http://meta:8080
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      DEFAULT_ORGANIZATION_NAME: Surn
      DEFAULT_PROJECT_NAME: Default Project
      SUPABASE_URL: http://rest:3000
      SUPABASE_PUBLIC_URL: ${SURN_URL}
volumes:
  supabase_db:
`,
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/",
		Env: []EnvVar{
			{Name: "POSTGRES_PASSWORD", GenerateHex: 16},
			{Name: "JWT_SECRET", GenerateBase64: 32},
		},
		DocsURL:    "https://supabase.com/docs",
		WebsiteURL: "https://supabase.com/",
	},
	{
		ID:             "umami",
		Name:           "Umami",
		Kind:           KindService,
		Category:       "analytics",
		SourceType:     "compose",
		PrimaryService: "umami",
		Description:    "Simple, fast, privacy-focused alternative to Google Analytics.",
		ComposeYAML: `services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: umami
      POSTGRES_USER: umami
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - umami_db:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U umami -d umami"]
      interval: 5s
      timeout: 5s
      retries: 20
      start_period: 10s
  umami:
    image: ghcr.io/umami-software/umami:postgresql-latest
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      DATABASE_URL: postgresql://umami:${POSTGRES_PASSWORD}@db:5432/umami
      DATABASE_TYPE: postgresql
      APP_SECRET: ${APP_SECRET}
volumes:
  umami_db:
`,
		DefaultPort: 3000,
		HealthMode:  "http",
		HealthPath:  "/api/heartbeat",
		Env: []EnvVar{
			{Name: "POSTGRES_PASSWORD", GenerateHex: 16},
			{Name: "APP_SECRET", GenerateBase64: 24},
		},
		DocsURL:    "https://umami.is/docs",
		WebsiteURL: "https://umami.is/",
	},
	{
		ID:          "uptime-kuma",
		Name:        "Uptime Kuma",
		Kind:        KindService,
		Category:    "monitoring",
		SourceType:  "image",
		Description: "A fancy self-hosted uptime monitoring tool with status pages and multi-channel alerts.",
		Image:       "louislam/uptime-kuma:1",
		DefaultPort: 3001,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/app/data"},
		DocsURL:     "https://github.com/louislam/uptime-kuma/wiki",
		WebsiteURL:  "https://uptime.kuma.pet/",
	},
	{
		ID:          "vaultwarden",
		Name:        "Vaultwarden",
		Kind:        KindService,
		Category:    "security",
		SourceType:  "image",
		Description: "Unofficial Bitwarden compatible password manager server written in Rust.",
		Image:       "vaultwarden/server:latest",
		DefaultPort: 80,
		HealthMode:  "http",
		HealthPath:  "/alive",
		Volumes:     []string{"/data"},
		Env: []EnvVar{
			{Name: "ADMIN_TOKEN", GenerateBase64: 24},
		},
		DocsURL:    "https://github.com/dani-garcia/vaultwarden/wiki",
		WebsiteURL: "https://github.com/dani-garcia/vaultwarden",
	},
	{
		ID:          "wg-easy",
		Name:        "WireGuard Easy (VPN + Admin UI)",
		Kind:        KindService,
		Category:    "network",
		SourceType:  "image",
		Description: "The easiest way to run WireGuard VPN with a built-in web-based Admin UI for client QR codes.",
		Image:       "ghcr.io/wg-easy/wg-easy:latest",
		DefaultPort: 51821,
		HealthMode:  "http",
		HealthPath:  "/",
		Volumes:     []string{"/etc/wireguard"},
		Env: []EnvVar{
			{Name: "WG_HOST", Value: "vpn.example.com"},
			{Name: "WG_PORT", Value: "51820"},
			{Name: "WG_ADMIN_PASSWORD", GenerateHex: 8},
			{Name: "PASSWORD_HASH", HashBcryptOf: "WG_ADMIN_PASSWORD", Literal: true},
		},
		NeedsHostIP: true,
		ExtraCaps:   []string{"NET_ADMIN", "SYS_MODULE", "NET_RAW"},
		Sysctls:     []string{"net.ipv4.ip_forward=1", "net.ipv4.conf.all.src_valid_mark=1"},
		ExtraPorts:  []string{"51820:51820/udp"},
		DocsURL:     "https://github.com/wg-easy/wg-easy",
		WebsiteURL:  "https://github.com/wg-easy/wg-easy",
	},
	{
		ID:             "wordpress",
		Name:           "WordPress",
		Kind:           KindService,
		Category:       "cms",
		SourceType:     "compose",
		PrimaryService: "wordpress",
		DefaultTimeout: 180,
		Description:    "Open-source CMS and website builder powered by PHP and MariaDB.",
		ComposeYAML: `services:
  db:
    image: mariadb:11
    restart: unless-stopped
    environment:
      MARIADB_DATABASE: wordpress
      MARIADB_USER: wordpress
      MARIADB_PASSWORD: ${WORDPRESS_DB_PASSWORD}
      MARIADB_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
    volumes:
      - wp_db:/var/lib/mysql
    healthcheck:
      test: ["CMD-SHELL", "mariadb-admin ping -h 127.0.0.1 -u root -p$$MYSQL_ROOT_PASSWORD --silent"]
      interval: 5s
      timeout: 5s
      retries: 20
      start_period: 15s
  wordpress:
    image: wordpress:latest
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      WORDPRESS_DB_HOST: db:3306
      WORDPRESS_DB_USER: wordpress
      WORDPRESS_DB_PASSWORD: ${WORDPRESS_DB_PASSWORD}
      WORDPRESS_DB_NAME: wordpress
    volumes:
      - wp_html:/var/www/html
volumes:
  wp_db:
  wp_html:
`,
		DefaultPort: 80,
		HealthMode:  "http",
		HealthPath:  "/",
		Env: []EnvVar{
			{Name: "WORDPRESS_DB_PASSWORD", GenerateHex: 16},
			{Name: "MYSQL_ROOT_PASSWORD", GenerateHex: 16},
		},
		DocsURL:    "https://wordpress.org/documentation/",
		WebsiteURL: "https://wordpress.org/",
	},
}
