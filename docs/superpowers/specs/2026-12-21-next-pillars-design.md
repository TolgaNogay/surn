# Surn: Sıradaki 4 Temel Modül Tasarımı

Tarih: 2026-12-21  
Kapsam: Uygulama dayanıklılığı, konteyner içi inceleme araçları, ortak değişkenler/özel repolar ve panel güvenliği.

## Genel Bakış

Bu tasarım Surn panelinde sırada bekleyen 4 ana modülü mevcut mimariyi (Go + SQLite + Docker + Caddy + gömülü statik Next.js 16) bozmadan ve geriye dönük uyumluluğu koruyarak tamamlar:

1. **Modül 1 — Kalıcı Depolama (`/app/storage`), Sağlık Kontrolü (`/app/health`) & Kaynak Sınırları (`/app/limits`)**
2. **Modül 2 — Uygulama Terminali (`/app/terminal`), Uygulama Kaynakları (`/app/usage`) & Dosya Gezgini (`/app/files`)**
3. **Modül 3 — Ortak Değişkenler (`/variables/global`, `/variables/project`) & Özel Repo SSH Anahtarları (`/keys/ssh`)**
4. **Modül 4 — Güvenlik: Uygulama/Ortam Silme Onayı, Aktif Oturum Yönetimi & Denetim Logu (Audit Log)**

---

## Veritabanı Şeması (`internal/store/schema/13.sql`, `schemaVersion = 13`)

- **Uygulama ayarları (`ALTER TABLE app`):**
  - `health_path TEXT NOT NULL DEFAULT '/'`
  - `health_timeout INTEGER NOT NULL DEFAULT 60` (`5..300` sn; `0` olmayan varsayılan 60 sn)
  - `memory_mb INTEGER NOT NULL DEFAULT 0` (`0` = varsayılan 1024 MiB)
  - `cpus REAL NOT NULL DEFAULT 0` (`0` = sınırsız)
  - `pids_limit INTEGER NOT NULL DEFAULT 0` (`0` = varsayılan 512)
  - `ssh_key_id INTEGER NOT NULL DEFAULT 0` (`0` = HTTPS herkese açık repo; `> 0` = `ssh_key.id`)
- **Kalıcı depolama (`app_volume`):**
  - `id INTEGER PRIMARY KEY AUTOINCREMENT`, `app_id REFERENCES app(id) ON DELETE CASCADE`, `name`, `mount_path`, `created_at`
  - `UNIQUE (app_id, name)` ve `UNIQUE (app_id, mount_path)`
  - Docker volume adı: `<instance>-vol-<id>` (etiketler: `surn.instance`, `surn.app=<app_id>`). Eski adla yeniden oluşturma veri çakışması yaratmaz.
- **Ortak değişkenler (`shared_variable`):**
  - `id`, `scope CHECK (scope IN ('global', 'project'))`, `project_id` (`0` global için), `name`, `sealed BLOB`, `buildtime`, `runtime`, `literal`
  - `UNIQUE (scope, project_id, name)`
- **SSH anahtarları (`ssh_key`):**
  - `id`, `name UNIQUE`, `public_key`, `fingerprint`, `sealed_key BLOB` (AES-256-GCM), `created_at`
- **Aktif oturumlar (`ALTER TABLE session`) & Denetim logu (`audit_log`):**
  - `session`: `session_id TEXT NOT NULL DEFAULT ''`, `created_at`, `last_seen_at`, `ip`, `user_agent`
  - `audit_log`: `id`, `created_at`, `action`, `target`, `ip`, `detail` (otomatik son 500 kayıt korunur)

---

## Modül 1: Kalıcı Depolama, Sağlık Kontrolü & Kaynak Sınırları

- **Kalıcı Depolama (`/app/storage`):**
  - Kullanıcı mantıksal ad (slug: `[a-z0-9-]`) ve konteyner içi mutlak bağlama yolu (`/data`, `/app/uploads` vb.) ekler veya kaldırır.
  - Güvenlik: Bağlama yolu `/` veya sistem klasörleri (`/`, `/proc`, `/sys`, `/dev`, `/etc`, `/var/run/docker.sock`) olamaz; `..` içeremez.
  - `docker.Start`, tanımlı her kayıt için `--mount type=volume,src=<instance>-vol-<id>,dst=<mount_path>` ekler. Yeni yayında eski konteyner silinir ama volume verisi korunur.
  - Kullanıcı volume’u panelden silerse veya uygulama tamamen silinirse `docker volume rm` ile temizlenir.
- **Sağlık Kontrolü (`/app/health`):**
  - `healthPath` (`/` ile başlamalı, boşluk/kontrol karakteri yok, en fazla 256 karakter) ve `healthTimeout` (`5..300` sn) ayarlanır.
  - `Deployer.waitHealthy` ve `docker.Probe`, `http://127.0.0.1:<hostPort><healthPath>` adresini `min(appTimeout, timing.Health)` veya `max`? Üretimde `time.Duration(healthTimeout) * time.Second` (testlerde kısa `timing.Health` korunur: `healthTimeout` yalnızca kullanıcı değiştirdiğinde veya `timing == Usual` iken override edilir, aksi halde `timing.Health` üst sınırı bozulmaz).
- **Kaynak Sınırları (`/app/limits`):**
  - `memoryMb` (`0` veya `64..65536`), `cpus` (`0` veya `0.1..64.0`), `pidsLimit` (`0` veya `32..16384`).
  - `docker.Start`: `memoryMb == 0` iken mevcut `--memory 1g --memory-swap 1g` ve `pidsLimit == 0` iken `--pids-limit 512` davranışı birebir korunur; doluysa ilgili `--memory`, `--memory-swap`, `--cpus`, `--pids-limit` bayrakları geçilir.

---

## Modül 2: Uygulama Terminali, Kaynakları & Dosyalar

- **Uygulama Terminali (`/app/terminal`):**
  - Çalışan uygulamanın konteyneri için (`app.Live != 0`) `GET /api/apps/{id}/terminal` konteyner ID’sini ve adını döner.
  - Mevcut `/api/terminal/{target}` WebSocket PTY altyapısı (yalnızca loopback, admin şifre onayı, 5 sn oturum doğrulaması) doğrudan uygulama sayfasının içine gömülür.
- **Uygulama Kaynakları (`/app/usage`):**
  - `GET /api/apps/{id}/usage`: Sunucudaki anlık `monitor.Latest()` metriklerinden ilgili konteynere (`surn-<instance>-<liveId>`) ait `CPUPerc`, `MemUsage`, `NetIO`, `BlockIO` değerlerini ve uygulamanın tanımlı limitlerini (`memoryMb || 1024`, `cpus`, `pidsLimit || 512`) döner.
- **Dosya Gezgini (`/app/files`):**
  - `GET /api/apps/{id}/files?path=/...`: Çalışan konteynerde `docker exec <container> sh -c '...' _ <path>` ile klasör içeriğini okur (ad, tür `dir|file|link`, boyut, yetki). Kabuk enjeksiyonuna karşı yol her zaman pozisyonel argüman `$1` ile verilir; `path` yalnızca normalize edilmiş mutlak yol olabilir (`..` temizlenir).
  - `GET /api/apps/{id}/files/download?path=/...`: Tekil dosyayı (`<= 25 MiB` kontrolü ile) `Content-Disposition: attachment` ve `X-Content-Type-Options: nosniff` başlıklarıyla indirir.

---

## Modül 3: Ortak Değişkenler & Özel Repo SSH Anahtarları

- **Ortak Değişkenler (`/variables/global` ve `/variables/project`):**
  - `GET/PUT/DELETE` uçları ile `global` ve `project:{projectId}` değişkenleri `auth.Seal` (`sharedvar:<scope>:<projectId>:<name>`) ile AES-256-GCM şifreli saklanır.
  - Değerler gizli tutulur (`show` istendiğinde açılır).
  - Derleme ve çalışma anında birleştirme sırası (en yüksek öncelik en altta):
    1. Surn varsayılanları (`SURN_*`, açıksa)
    2. Global değişkenler (`/variables/global`)
    3. Proje değişkenleri (`/variables/project`)
    4. Uygulama değişkenleri (`/app/variables`)
  - `Deployer.Masker` loglarda global + proje + uygulama gizli değerlerinin tamamını sansürler.
- **SSH Anahtarları (`/keys/ssh` & `/app/source`):**
  - Panel içinden tek tıkla **Ed25519** SSH anahtar çifti üretilebilir veya mevcut OpenSSH private key içe aktarılabilir. Private key `auth.Seal` (`sshkey:<id>`) ile şifrelenir; public key + SHA-256 fingerprint panelde kopyalanabilir.
  - Uygulamanın `Git kaynağı` (`/app/source`) ve `Yeni Kaynak` diyalogunda isteğe bağlı SSH anahtarı seçilebilir (`sshKeyId`).
  - Güvenlik: `sshKeyId == 0` iken repo doğrulaması mevcut katı HTTPS-only kuralını korur. `sshKeyId > 0` iken temiz `git@host:owner/repo(.git)` ve `ssh://git@host/owner/repo(.git)` adreslerine izin verilir (`ext::`, boşluk, `-` ile başlayan argümanlar reddedilir).
  - `docker.Checkout` / `CheckoutCommit`, geçici `0600` anahtar dosyası ve `GIT_SSH_COMMAND="ssh -i <key> -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=<dataDir>/known_hosts -o BatchMode=yes"` ile `ssh` protokolünü güvenli kullanır; geçici anahtar işlem biter bitmez silinir.

---

## Modül 4: Panel Güvenliği Sertleştirmeleri

- **Uygulama & Ortam Silme Onayı:**
  - `DELETE /api/apps/{id}` ve `DELETE /api/environments/{id}` uçları `DELETE /api/projects/{id}` gibi JSON `{"password":"..."}` bekler ve `confirmPassword` ile doğrular.
  - Arayüzde `/app/danger` ve ortam ayarları diyaloğu silme öncesinde uygulama/ortam adının birebir yazılmasını + yönetici şifresini ister.
- **Aktif Oturum Yönetimi (`/settings/security`):**
  - `session` tablosunda oturum ID’si, oluşturulma, son görülme, istemci IP ve User-Agent tutulur (`session` kontrolü son görülme zamanını günceller).
  - `GET /api/sessions`: Aktif oturumları listeler (mevcut oturum işaretli).
  - `DELETE /api/sessions/{sessionId}`: Belirli oturumu sonlandırır.
  - `POST /api/sessions/revoke-others`: Mevcut oturum hariç diğer tüm cihazları/oturumları şifre onayıyla kapatır.
- **Denetim Logu (Audit Log — `/settings/security`):**
  - Giriş, 2FA değişimi, oturum kapatma, proje/ortam/uygulama silme, SSH anahtarı ekleme/silme, değişken/storage/health/limit güncelleme, webhook değişimi ve geri alma işlemleri zaman damgası ve IP ile kaydedilir (`GET /api/audit`).

---

## Doğrulama Planı

- Tüm yeni store, validation, docker/git, deployer ve server uçları için Go unit + race testleri (`go test -race ./cmd/... ./internal/...`).
- Tüm yeni React bileşenleri ve sayfalar için Vitest + Testing Library testleri ve 5 dil anahtar tutarlılığı (`npm run lint && npm test -- --run`).
- `go build -o /dev/null ./cmd/surn` ile tam derleme doğrulaması.
