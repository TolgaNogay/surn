# Architecture: Surn

## Technology Stack

| Category | Details |
|---|---|
| Languages | Go 1.26.12; TypeScript, React 19.3.1 |
| Frameworks | Go net/http ServeMux; Next.js 16.5.3 static export; Base UI |
| Database | Embedded SQLite, WAL, numbered transactional migrations, modernc.org/sqlite |
| Authentication | Single administrator, server-side sessions, optional TOTP/OAuth/OIDC; bearer API keys |
| Infrastructure | Go binary embeds exported UI; Docker runs applications; Caddy routes application domains; optional surn.service |
| External services | Git hosting/GitHub API, OAuth providers, notification webhooks/SMTP/Resend, S3-compatible storage, SSH remote servers |

## Architecture Overview

One privileged deployment-control process serves JSON and static UI, persists state in SQLite, and orchestrates local Docker and configured SSH hosts. The React panel consumes authenticated JSON endpoints. CLI handles startup and recovery. Background workers deploy applications, collect metrics, send notifications, back up the database and execute explicitly queued panel updates.

## Data Flow

- First administrator registration requires the setup code; subsequent registration closes. Login issues an HttpOnly session cookie. The API validates sessions or enabled bearer API keys.
- Project/application settings flow from JSON through server validation to parameterized SQLite operations, then to Docker/Git/Caddy operations.
- Remote repository contents, application logs, filenames and GitHub release Markdown enter as untrusted data and are displayed by the panel.
- Uploads flow through avatar/image normalization into stored image bytes. Container files are downloaded as attachments.
- Update plans are password-confirmed, persisted in the data directory and executed only for managed Linux systemd installations. Release assets come from the fixed public repository; verification, backup and restart are separate phases.

## Entry Points

| Entry Point | Type | Auth Required | Description |
|---|---|---|---|
| setup/register/login | HTTP JSON | No; setup code/password as applicable | Bootstrap and authentication |
| /auth/{provider}, callback | HTTP | Provider/browser flow | Configured OAuth login |
| /api/projects, apps, settings, integrations, team, sessions | HTTP JSON | Session/API key | Administrative control plane |
| /api/terminal/{target} | WebSocket | Session and password; additional locality checks | Privileged interactive terminal |
| /api/webhooks/deploy/{token}, /api/webhooks/github | HTTP | Webhook-specific authorization | Deploy triggers |
| /mcp | HTTP | Feature gate and authentication | Tool integration |
| static HTML/assets | HTTP | No | UI shell; backend authorization remains required |
| surn CLI, deployment/backup/update workers | Local/process | Host permissions/configuration | Operational actions |

## Trust Boundaries

1. Browser/network to authenticated Go handlers: JSON, cookies, paths, headers and uploads.
2. Reverse proxy to server: forwarded headers trusted only for configured peers.
3. Persistent user-controlled state to React/HTML and notification email output.
4. User/repository/container data to local commands and filesystem operations.
5. Configured external endpoints to privileged process, including private services intentionally configured by the administrator.
6. Untrusted application containers and their logs/files to the management interface.
7. Official release data and downloaded executables to the updater.

## Sensitive Data Inventory

| Data Type | Where Stored | How Accessed | Protection |
|---|---|---|---|
| Administrator credentials | SQLite | Login/password confirmation | Password verifier; bounded concurrency and rate limits |
| Sessions and API keys | SQLite/browser | Cookie or bearer auth | Token hashes in DB; HttpOnly/SameSite cookies, conditional Secure |
| Environment variables, SSH/OAuth/storage secrets | SQLite and data directory | Administrative APIs/workers | Existing encrypted storage; permissions; secret-specific endpoints |
| Database snapshots and update state | Data directory | Backup APIs/background updater | Restricted files; authenticated download/management |
| Logs and audit records | Memory/SQLite | Authenticated APIs | React text rendering; deploy secret masking |

Scope: authored application source, excluding generated/bundled output and duplicate `* 2.*` files. This document maps architecture; findings belong in the assessment reports.
