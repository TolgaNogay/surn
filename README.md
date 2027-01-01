<div align="center">

# Surn

**v0.4.91** · [Release notes / Sürüm notları](docs/releases/v0.4.91.md)

**Kendi sunucunda çalışan, tek binary'li, sıfır kesintili self-hosted dağıtım ve yönetim paneli.**  
**Self-hosted, single-binary, zero-downtime deployment & infrastructure control panel.**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPLv3-blue.svg?style=flat-square)](LICENSE)
[![Go](https://img.shields.io/badge/Go-1.26.12+-00ADD8?style=flat-square&logo=go&logoColor=white)](https://go.dev/)
[![Next.js](https://img.shields.io/badge/Next.js-Static%20Export-111111?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-WAL%20Embedded-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://sqlite.org/)
[![Languages](https://img.shields.io/badge/i18n-TR%20%7C%20EN%20%7C%20DE%20%7C%20FR%20%7C%20KO-30766f?style=flat-square)](#-panel-languages--diller)

[🇹🇷 Türkçe](#türkçe) · [🇬🇧 English](#english) · [🇩🇪 Deutsch](#deutsch) · [🇫🇷 Français](#français) · [🇰🇷 한국어](#한국어)

</div>

---

## Türkçe

**Surn**, doğrudan kendi Linux veya macOS sunucunda çalışan modern bir **PaaS / deploy kontrol panelidir**. Public ve private (SSH dağıtım anahtarı ile) Git depolarını `Dockerfile` üzerinden derler, sağlık kontrolünden geçirerek sıfır kesintiyle (zero-downtime) yayına alır ve Caddy aracılığıyla domain ve otomatik HTTPS sertifikası bağlar. Tüm web arayüzü statik olarak Go ikili dosyasının (`surn`) içine gömülüdür; çalışma zamanında harici Node.js, veritabanı sunucusu veya karmaşık bağımlılık gerektirmez.

### Öne Çıkan Özellikler

- **Tek Binary & Gömülü Mimari:** `CGO_ENABLED=0` Go ikili dosyası içinde statik Next.js arayüzü ve gömülü SQLite (`modernc.org/sqlite`, WAL modu). Çalıştırmak için yalnızca Docker (`git` ile) yeterlidir.
- **Sıfır Kesintili Yayın (Zero-Downtime):** Yeni sürüm sağlık kontrollerinden geçmeden eski container trafiği kesilmez; tek tıkla önceki dağıtımlara geri alma (**Rollback**), canlı derleme logları, başlatma/durdurma ve kaynak limitleri sunar.
- **Domain & Otomatik HTTPS:** Çoklu domain yönlendirme, HTTP → HTTPS yükseltme, özel port eşleme ve `.localhost` yerel geliştirme desteği.
- **Şifreli Ortam Değişkenleri & SSH Anahtarları:** Uygulama, proje ve global kapsamda AES-256-GCM şifreli değişkenler, `.env` içe/dışa aktarma, webhook tetikleyicileri ve SSH dağıtım anahtarı yönetimi (`/keys/ssh`).
- **Canlı İzleme & Web Terminal:** Sunucu ve container bazlı CPU, RAM, disk ve ağ metrikleri (`/monitoring/resources`), canlı sistem logları (`/monitoring/logs`), konteyner dosya gezgini ve WebSocket üzerinden tam PTY etkileşimli web terminal (`/terminal`).
- **Kimlik Doğrulama & Güvenlik:**
  - TOTP tabanlı iki adımlı doğrulama (2FA) ve kurtarma kodları, aktif oturum yönetimi ve denetim kayıtları.
  - **11 OAuth / OIDC Sağlayıcısı:** OpenID Connect, Authentik, Azure, Bitbucket, Clerk, Discord, GitHub, GitLab, Google, Infomaniak ve Zitadel (PKCE destekli).
  - İmaj tarama politikaları (`/settings/image-scanning`) ve gelişmiş sistem ayarları (`/settings/advanced`, yerleşik MCP ucu dahil).
- **İşlemsel E-posta & Bildirimler:**
  - **E-posta Ayarları (`/settings/email`):** Yok, **Resend** veya çoklu profilli **SMTP** (StartTLS / TLS / Yok, EHLO, zaman aşımı) ve Surn HTML kart şablonuyla test gönderimi.
  - **Bildirim Kanalları:** E-posta, Discord, Slack ve Webhook bildirimleri ile teslimat geçmişi ve yeniden deneme.
- **Otomatik Veritabanı & Tam Sunucu Yedekleme (`/settings/backup`):**
  - Çalışan veritabanı üzerinde kesintisiz SQLite `VACUUM INTO` anlık yedekleri, cron zamanlayıcı, S3 (SigV4) ve saklama kotaları.
  - **Tam Site / Sunucu Yedeği & Geri Yükleme:** Panel veritabanı, `secret.key`, mail sunucusu verisi ve tüm uygulama Docker birimlerini SHA-256 manifestolu `.tar.gz` arşivinde yedekleme, arşiv inceleme ve şifre onaylı geri yükleme öncesi otomatik güvenlik yedeği.
- **Dahili Mail Sunucusu (`/mail`):**
  - Tek tıkla **Stalwart + Roundcube** kurulumu, çoklu domain desteği, otomatik DKIM/SPF/DMARC/BIND kaydı üretimi, Cloudflare DNS aktarımı ve şifre onaylı güvenli silme.
- **Sunucu Eklentileri & Konteynerler (`/addons`, `/containers`):**
  - Cloudflare Tunnel, Tailscale, Dozzle, Netdata, CrowdSec + özel eklentiler ve dışarıya port açmadan kimlik doğrulamalı dahili UI proxy (`/api/addons/{id}/ui`).
  - Tüm Docker konteynerlerini imaj, durum ve portlarıyla izleme ve yönetme ekranı.
- **MCP Bağlantı Merkezi (`/keys/mcp`):**
  - Claude Code, Cursor, Windsurf, Codex CLI ve Antigravity için istemci kurulum sekmeleri, tek tıkla kopyalanabilir prompt ve 18 dahili MCP aracını canlı JSON-RPC ile test etme.

### Kurulum ve Çalıştırma

[SSH tüneli, HTTPS ve güvenlik duvarı yapılandırması](docs/panel-https.md)

Derleme için **Go 1.26.12+** ve **Node 24+** (yalnızca derleme aşamasında), dağıtımlar için ise **Git** ve çalışan bir **Docker** motoru (macOS'ta OrbStack / Docker Desktop) gerekir.

Linux'ta tek satır kurulum:

```bash
curl -fsSL https://surn.dev/install.sh | bash
```

Alan adıyla güvenli panel kurulumu için DNS kaydını sunucuya yönlendirip:

```bash
curl -fsSL https://surn.dev/install.sh | SURN_URL=https://panel.example.com bash
```

Kurulum paneli `8000` portunu public ağ arayüzüne açmaz; HTTPS trafiğini Surn Caddy'si üzerinden alan adına yönlendirir.

```bash
git clone https://github.com/TolgaNogay/surn.git
cd surn
make build
./surn serve
```

> Linux sistemlerde varsayılan veri dizini (`/var/lib/surn`) root yetkisi gerektirir. `sudo ./surn serve` kullanabilir veya `SURN_DATA_DIR` tanımlayabilirsin.

İlk çalıştırmada terminalde tek kullanımlık kurulum bağlantısı yazdırılır. Bu bağlantıyı açarak yönetici hesabını oluşturabilirsin (ilk yöneticiden sonra genel kayıt otomatik kapanır).

### CLI Komutları

| Komut | Açıklama |
|---|---|
| `surn serve` | Surn sunucusunu, zamanlayıcıları ve web panelini başlatır |
| `surn setup-link` | İlk yönetici kayıt bağlantısını terminalde tekrar gösterir |
| `surn reset-password` | Yönetici parolasını sıfırlar ve tüm aktif oturumları kapatır |
| `surn disable-2fa` | Telefon ve kurtarma kodlarına erişim kaybında 2FA'yı kapatır |

### Ortam Değişkenleri

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `SURN_ADDR` | `127.0.0.1:8000` | Panelin dinleyeceği adres ve port |
| `SURN_DATA_DIR` | Linux: `/var/lib/surn` · macOS: `~/.surn` | SQLite veritabanı, yedekler ve şifreleme anahtarları |
| `SURN_URL` | Dinlenen adresten türetilir | Kayıt ve bildirim linklerinde kullanılan panel URL'si |
| `SURN_TRUSTED_PROXIES` | Boş | Ters vekil IP/CIDR listesi (`loopback`, `private` desteklenir) |
| `SURN_TLS_CERT` / `SURN_TLS_KEY` | Boş | Doğrudan HTTPS için PEM sertifika ve gizli anahtar yolu |
| `SURN_HTTP_PORT` / `SURN_HTTPS_PORT` | `80` / `443` | Yayınlanan uygulamalar için HTTP/HTTPS portları |

### Geliştirme Komutları

```bash
make dev       # http://localhost:3000 (Next.js + Go canlı yenilemeli geliştirme)
make test      # Go (vet + race) ve Frontend (eslint + Vitest) testlerini çalıştırır
make e2e       # Derlenmiş binary ile gerçek Docker + Playwright Chrome testleri
make security  # Go govulncheck ve npm audit güvenlik taraması
```

---

## English

**Surn** is a self-hosted, single-binary **PaaS and deployment control panel** built to run directly on your own server. It builds Git repositories via `Dockerfile`, performs health-checked zero-downtime rollouts with Docker, and configures domains with automatic HTTPS via Caddy. The entire Next.js panel is statically exported and embedded inside one Go binary—no Node.js runtime or external database required in production.

### Key Capabilities

- **Single Binary & Embedded Architecture:** Static `CGO_ENABLED=0` Go binary with embedded UI and WAL-mode SQLite (`modernc.org/sqlite`). Only Docker and Git are needed on the host.
- **Zero-Downtime Rollouts & Rollback:** Traffic shifts only after the new container passes health checks, with one-click rollbacks, live build logs, container start/stop, and resource limits.
- **Domains & Automatic TLS:** Multi-domain routing, HTTP-to-HTTPS upgrades, domain redirects, custom internal ports, and `.localhost` local previews.
- **Encrypted Variables & SSH Keys:** AES-256-GCM encrypted variables scoped globally, per project, or per app, `.env` import/export, Git webhooks, and SSH deploy keys (`/keys/ssh`).
- **Live Monitoring & Web Terminal:** Host and container CPU, RAM, disk, and network charts (`/monitoring/resources`), live log viewer (`/monitoring/logs`), file browser, and interactive PTY WebSocket terminal (`/terminal`).
- **Authentication & Access Control:**
  - TOTP Two-Factor Authentication with recovery codes, active session revocation, and audit logs.
  - **11 OAuth / OIDC Providers:** OpenID Connect, Authentik, Azure, Bitbucket, Clerk, Discord, GitHub, GitLab, Google, Infomaniak, and Zitadel (with PKCE).
  - Image scanning policies (`/settings/image-scanning`) and advanced platform settings (`/settings/advanced`, including built-in MCP endpoint).
- **Transactional Email & Notifications:**
  - **Email Settings (`/settings/email`):** None, **Resend**, or multi-profile **SMTP** (StartTLS / TLS / None, EHLO domain, timeout) with Surn-styled HTML test emails.
  - **Notification Channels:** Email, Discord, Slack, and Webhook integrations with delivery history and retry support.
- **Automated Database & Full Server Backups (`/settings/backup`):**
  - Online atomic SQLite snapshots via `VACUUM INTO`, cron scheduling, retention policies, and S3 (AWS SigV4) uploads.
  - **Full Site / Server Backup & Restore:** Package SQLite DB, `secret.key`, mail data, and all Docker volumes into a SHA-256 verified `.tar.gz` archive with manifest inspection and password-confirmed restore with automatic safety snapshots.
- **Built-in Mail Server (`/mail`):**
  - One-click **Stalwart + Roundcube** setup, multi-domain mailboxes, automatic DKIM/SPF/DMARC/BIND generation, and one-click Cloudflare DNS push.
- **Server Add-ons & Container Manager (`/addons`, `/containers`):**
  - One-click Cloudflare Tunnel, Tailscale, Dozzle, Netdata, CrowdSec, custom add-ons, and authenticated UI proxying without exposing public ports.
- **MCP Connect Hub (`/keys/mcp`):**
  - Client guides for Claude Code, Cursor, Windsurf, Codex CLI, and Antigravity with copyable prompts and a live JSON-RPC runner for all 18 MCP tools.

### Quick Start

Requires **Go 1.26.12+** and **Node 24+** (build time only), plus **Git** and a running **Docker** daemon at runtime.

```bash
git clone https://github.com/TolgaNogay/surn.git
cd surn
make build
./surn serve
```

Open the setup link printed in your terminal to create the administrator account. Public registration locks automatically once the first admin signs up.

### CLI & Environment Variables

- **Commands:** `serve`, `setup-link`, `reset-password`, `disable-2fa`
- **Variables:** `SURN_ADDR` (`127.0.0.1:8000`), `SURN_DATA_DIR`, `SURN_URL`, `SURN_TRUSTED_PROXIES`, `SURN_TLS_CERT`, `SURN_TLS_KEY`, `SURN_HTTP_PORT` (`80`), `SURN_HTTPS_PORT` (`443`)
- **Development:** `make dev`, `make test`, `make e2e`, `make security`

---

## Deutsch

**Surn** ist ein selbst gehostetes **Deployment- und Infrastruktur-Kontrollpanel** in einer einzigen ausführbaren Go-Datei. Es baut Git-Repositories über `Dockerfile`, führt Zero-Downtime-Deployments mit Docker-Healthchecks durch und bindet Domains samt automatischem HTTPS über Caddy an.

### Hauptfunktionen

- **Einzelne Binary & Embedded SQLite:** Statische Go-Binary (`CGO_ENABLED=0`) mit eingebettetem Next.js-Frontend und WAL-SQLite. Zur Laufzeit wird nur Docker und Git benötigt.
- **Zero-Downtime-Deployments:** Verkehr wechselt erst nach erfolgreichem Healthcheck; inklusive Rollback, Live-Build-Logs, Container-Steuerung und Ressourcenlimits.
- **Verschlüsselte Variablen & SSH-Keys:** AES-256-GCM-verschlüsselte Umgebungsvariablen (global, pro Projekt, pro App), Webhooks und SSH-Deploy-Keys (`/keys/ssh`).
- **Monitoring & Web-Terminal:** Echtzeit-Metriken (`/monitoring/resources`), Logs (`/monitoring/logs`), Datei-Browser und interaktives WebSocket-PTY-Terminal (`/terminal`).
- **Sicherheit & OAuth / OIDC:** TOTP-2FA, Sitzungsverwaltung, Audit-Log sowie 11 OAuth/OIDC-Anbieter (OpenID Connect, Authentik, Azure, Bitbucket, Clerk, Discord, GitHub, GitLab, Google, Infomaniak, Zitadel) mit PKCE.
- **E-Mail, Benachrichtigungen & Backups:** Resend & Multi-Profil-SMTP (`/settings/email`), Benachrichtigungskanäle (Discord, Slack, Webhook, E-Mail) sowie geplante SQLite-`VACUUM INTO`-Backups mit S3-SigV4-Unterstützung und Aufbewahrungsregeln (`/settings/backup`).

### Schnellstart

```bash
git clone https://github.com/TolgaNogay/surn.git
cd surn
make build
./surn serve
```

Befehle: `serve`, `setup-link`, `reset-password`, `disable-2fa` · Entwicklung: `make dev`, `make test`, `make e2e`, `make security`.

---

## Français

**Surn** est un panneau de contrôle et de déploiement **auto-hébergé en un seul binaire Go**. Il compile vos dépôts Git via `Dockerfile`, déploie vos applications sans interruption de service (zero-downtime) avec Docker et configure automatiquement vos domaines et certificats HTTPS via Caddy.

### Fonctionnalités principales

- **Binaire unique & SQLite embarqué :** Interface Next.js statique intégrée dans le binaire Go (`CGO_ENABLED=0`) avec SQLite en mode WAL. Seuls Docker et Git sont nécessaires en production.
- **Déploiements sans coupure :** Basculement du trafic après validation des contrôles de santé, retour arrière (rollback), journaux en direct et gestion des domaines.
- **Variables chiffrées & Clés SSH :** Variables d'environnement chiffrées en AES-256-GCM (globales, projet, application), import/export `.env`, webhooks et clés SSH.
- **Supervision & Terminal Web :** Métriques CPU/RAM/Disque/Réseau (`/monitoring/resources`), journaux, explorateur de fichiers et terminal PTY via WebSocket (`/terminal`).
- **Authentification avancée :** 2FA TOTP, gestion des sessions, journal d'audit et 11 fournisseurs OAuth/OIDC (OpenID Connect, Authentik, Azure, Bitbucket, Clerk, Discord, GitHub, GitLab, Google, Infomaniak, Zitadel) avec PKCE.
- **E-mails transactionnels & Sauvegardes :** Resend et SMTP multi-profils (`/settings/email`), alertes (E-mail, Discord, Slack, Webhook) et sauvegardes atomiques SQLite `VACUUM INTO` planifiées par cron avec stockage local ou S3 (SigV4) et rétention automatique (`/settings/backup`).

### Démarrage rapide

```bash
git clone https://github.com/TolgaNogay/surn.git
cd surn
make build
./surn serve
```

---

## 한국어

**Surn**은 단일 Go 바이너리로 동작하는 **셀프 호스팅 PaaS 배포 및 인프라 제어 패널**입니다. `Dockerfile` 기반으로 Git 저장소를 빌드하고, Docker 헬스 체크를 통해 무중단(Zero-Downtime) 배포를 수행하며, Caddy를 통해 도메인과 자동 HTTPS 인증서를 연결합니다.

### 주요 기능

- **단일 바이너리 & 내장 SQLite:** 정적 내보내기된 Next.js UI와 WAL 모드 SQLite가 `CGO_ENABLED=0` Go 바이너리에 포함됩니다. 운영 서버에는 Docker와 Git만 있으면 됩니다.
- **무중단 배포 및 롤백:** 헬스 체크 통과 후 트래픽 전환, 원클릭 롤백, 실시간 빌드 로그, 도메인 및 리디렉션 관리.
- **암호화된 환경 변수 & SSH 키:** 전역·프로젝트·앱 단위의 AES-256-GCM 암호화 변수, `.env` 가져오기/내보내기, 웹훅 및 SSH 배포 키 관리.
- **모니터링 & 웹 터미널:** 실시간 CPU·RAM·디스크·네트워크 메트릭, 로그 뷰어, 파일 탐색기 및 WebSocket PTY 웹 터미널.
- **인증 및 보안:** TOTP 2단계 인증(2FA), 활성 세션 관리, 감사 로그 및 11개 OAuth/OIDC 공급자(OpenID Connect, Authentik, Azure, Bitbucket, Clerk, Discord, GitHub, GitLab, Google, Infomaniak, Zitadel, PKCE 지원).
- **트랜잭션 이메일 & 데이터베이스 백업:** Resend 및 다중 프로필 SMTP(`/settings/email`), 알림 채널(이메일·Discord·Slack·Webhook), `VACUUM INTO` 기반 SQLite 스냅샷, Cron 예약 백업 및 S3(SigV4) 원격 백업/보관 정책(`/settings/backup`).

### 빠른 시작

```bash
git clone https://github.com/TolgaNogay/surn.git
cd surn
make build
./surn serve
```

---

## Panel Languages / Diller

Surn arayüzünün tamamı aşağıdaki 5 dilde simetrik çeviri doğrulaması (`web/lib/text.test.ts`) ile sunulur:

| Kod | Dil | Dosya |
|---|---|---|
| `tr` | Türkçe | [`web/lang/tr.json`](web/lang/tr.json) |
| `en` | English | [`web/lang/en.json`](web/lang/en.json) |
| `de` | Deutsch | [`web/lang/de.json`](web/lang/de.json) |
| `fr` | Français | [`web/lang/fr.json`](web/lang/fr.json) |
| `ko` | 한국어 | [`web/lang/ko.json`](web/lang/ko.json) |

Yeni bir dil eklemek için [`web/lang/`](web/lang) altına çeviri dosyasını ekleyip [`web/lib/languages.ts`](web/lib/languages.ts) listesine kaydetmen yeterlidir.

---

## License, Trademark & Security

- **License:** [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE) — If you modify Surn and offer it as a network/SaaS service, you must make your modified source code publicly available under AGPL-3.0.
- **Trademark & Brand:** The **Surn** name, wordmark, logos, and official domains are protected under [`TRADEMARK.md`](TRADEMARK.md) and are not granted under the code license.
- **Security Disclosures:** Please report vulnerabilities privately per [`SECURITY.md`](SECURITY.md).
- **Contributing:** See [`CONTRIBUTING.md`](CONTRIBUTING.md) for local setup, tests, and PR guidelines.
