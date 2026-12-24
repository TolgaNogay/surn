# Security Policy

## Supported Versions

Security updates and patches are provided for the latest minor release line:

| Version | Supported |
|---|---|
| `0.4.x` | Yes |
| `< 0.4.0` | No (upgrade to `0.4.2+`) |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Because Surn manages Docker containers, TLS certificates, encryption keys, mail servers, and server backups, responsible private disclosure is critical.

Please send vulnerability reports via:
- **GitHub Private Vulnerability Reporting:** Use the **Security → Advisories → Report a vulnerability** button on this repository, or
- **Email:** `security@surn.dev`

### What to Include

- A clear description of the vulnerability and affected component/endpoint.
- Steps to reproduce or a minimal proof of concept.
- Potential impact (authentication bypass, privilege escalation, secret exposure, RCE, path traversal, etc.).
- Affected Surn version (`surn version`) and OS/Docker environment.

### Response Timeline

- **Acknowledgment:** Within 48 hours of receiving your report.
- **Triage & Fix:** Critical and high-severity issues are prioritized for immediate patch releases.
- **Disclosure:** Once a fix is released, we coordinate public disclosure and credit researchers (unless anonymity is requested).

## Security Architecture Highlights

- Master sealing key (`secret.key`, `0600`) with AES-256-GCM authenticated encryption (`auth.Seal` / `auth.Unseal`) for S3, DKIM, Cloudflare, GitHub, and add-on secrets.
- Password-confirmed destructive actions (full backup restore, mail domain/mailbox deletion, 2FA changes, update execution).
- SHA-256 verified full-site backup manifests and path-traversal guards on archive extraction.
- Authenticated internal add-on UI proxying without exposing add-on ports directly to the public internet.
