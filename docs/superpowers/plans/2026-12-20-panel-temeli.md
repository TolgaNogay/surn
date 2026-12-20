# Panelin Temeli (1. Aşama) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tarayıcıdan açılan panelde ilk kullanıcı kayıt olup admin olur, kayıt kapanır, admin giriş ve çıkış yapabilir.

**Architecture:** Tek Go programı hem JSON API'yi hem de içine gömülü statik Next.js panelini sunar. Veriler SQLite'ta durur. Oturum, sunucuda saklanan rastgele bir anahtar ve `HttpOnly` çerez ile yürür.

**Tech Stack:** Go 1.25 (`net/http`), `modernc.org/sqlite`, `golang.org/x/crypto/argon2`, `golang.org/x/text/unicode/norm`; Next.js 16, TypeScript, Tailwind 4, shadcn/ui; Vitest, Playwright

**Spec:** `docs/superpowers/specs/2026-12-20-kloudera-design.md`

**Bu aşamada yok:** proje ve uygulama ekleme, Docker, Caddy, panel domaini ve HTTPS (2. aşama); Linux kurulum komutu (5. aşama). Docker gerekmez.

## Global Constraints

- Kod, yorum ve commit mesajları İngilizce. Kullanıcının gördüğü her metin Türkçe, `<html lang="tr">`.
- cgo yok: `CGO_ENABLED=0 GOOS=linux go build ./cmd/kloudera` her zaman çalışmalı.
- Sunucuda Node çalışmaz. Next.js `output: "export"` ile derlenir; API route, server action ve middleware kullanılmaz.
- Şifre: en az 12, en çok 128 karakter; en az bir büyük harf, küçük harf, rakam ve özel işaret. Karakter sayısı bayt değil Unicode karakteridir. Türkçe harfler harf sayılır.
- Kullanıcı adı: `^[a-z][a-z0-9_-]{2,31}$`, küçük harfe çevrilerek saklanır. E-posta da küçük harfle saklanır.
- Argon2id: 19 MiB bellek, 2 tur, 1 iş parçacığı, 16 bayt salt, 32 bayt çıktı, standart `$argon2id$...` biçiminde.
- Oturum: 32 bayt rastgele, veritabanında yalnızca SHA-256 özeti, süresi 30 gün. Çerez `kloudera_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`.
- Şifre, kayıt kodu ve oturum anahtarı hiçbir zaman loglanmaz. Tek istisna, kayıt linkinin açılışta terminale yazılmasıdır.
- `KLOUDERA_ADDR` varsayılanı `127.0.0.1:8000`. `KLOUDERA_DATA_DIR` yoksa Linux'ta `/var/lib/kloudera`, macOS'ta `~/.kloudera`. Klasör `0700`, içindeki dosyalar `0600`.
- Next.js 16 ve TypeScript 7 yeni sürümlerdir. Ezberden değil, kurulu paketin belgelerine bakılarak yazılır.

## Review Focus

1. İki kişi aynı anda kayıt formunu gönderir: yalnızca biri admin olur. (Görev 1)
2. Türkçe klavyeyle `Şifre` gibi harfler: şifre kuralları panelde ve sunucuda aynı sonucu verir. (Görev 2 ve 4)
3. Kayıt sayfası kodsuz veya eski linkle açılır: boş hata yerine ne yapılacağı yazmalı. (Görev 4)
4. Kayıttan sonra `/register` yeniden açılır: giriş sayfasına yönlendirmeli. (Görev 4)
5. Oturumun süresi dolmuşken panel kullanılır: beyaz ekran yerine giriş sayfası gelmeli. (Görev 4)

## Dosya yapısı

| Dosya | Sorumluluğu |
|---|---|
| `cmd/kloudera/main.go` | Sinyaller, `cli.Run` |
| `internal/cli/` | `serve`, `setup-link`, `reset-password` |
| `internal/store/` | SQLite şeması, admin ve oturum sorguları |
| `internal/auth/` | Form doğrulama, şifre özeti, kayıt kodu, deneme sınırı |
| `internal/server/` | API, güvenlik başlıkları, statik dosyalar |
| `internal/panel/` | `dist/` klasörünü programa gömer |
| `web/` | Next.js paneli |
| `testdata/password_cases.json` | Go ve TypeScript'in ortak şifre testleri |
| `Makefile` | `make build`, `make test`, `make e2e`, `make dev` |

---

### Task 1: İskelet ve veritabanı

**Files:**
- Create: `go.mod` (modül `kloudera`), `.gitignore`, `internal/store/schema.sql`, `internal/store/store.go`, `internal/store/admin.go`, `internal/store/session.go`
- Test: `internal/store/store_test.go`

**Interfaces:**
- Produces:

```go
type Admin struct {
	FullName, Username, Email, PasswordHash string
	CreatedAt time.Time
}
var ErrNotFound, ErrAdminExists error

func Open(path string) (*Store, error)
func (s *Store) Close() error
func (s *Store) HasAdmin(ctx context.Context) (bool, error)
func (s *Store) CreateAdmin(ctx context.Context, a Admin) error              // ErrAdminExists
func (s *Store) AdminByLogin(ctx context.Context, login string) (Admin, error) // username or email
func (s *Store) Admin(ctx context.Context) (Admin, error)
func (s *Store) SetPassword(ctx context.Context, hash string) error          // also deletes every session
func (s *Store) CreateSession(ctx context.Context, tokenHash []byte, expires time.Time) error
func (s *Store) SessionValid(ctx context.Context, tokenHash []byte, now time.Time) (bool, error)
func (s *Store) DeleteSession(ctx context.Context, tokenHash []byte) error
func (s *Store) DeleteExpiredSessions(ctx context.Context, now time.Time) error
```

Tek admin kuralı şemadadır: `admin(id INTEGER PRIMARY KEY CHECK (id = 1), ...)`. Şema sürümü `PRAGMA user_version` ile izlenir. WAL, `foreign_keys=ON`, `busy_timeout=5000`.

- [ ] **Step 1:** `git init -b main`, `go mod init kloudera`, `.gitignore` (`/kloudera`, `.DS_Store`, `node_modules`, `web/.next`, `web/out`, `internal/panel/dist/*`, `!internal/panel/dist/.gitkeep`, `test-results`). `docs/` ile ilk commit: `docs: add design and plans`.
- [ ] **Step 2: Başarısız testleri yaz**

```go
TestAdminSurvivesReopen
TestSecondAdminRejected         // ErrAdminExists
TestConcurrentCreateAdmin       // 20 goroutines: exactly 1 nil, 19 ErrAdminExists
TestAdminByUsernameAndEmail     // both find the admin, unknown gives ErrNotFound
TestSessionLifecycle            // valid, then expired at now+31 days, then deleted
TestSetPasswordDropsSessions
TestDatabaseFileMode            // 0600
TestOpenRejectsNewerSchema      // user_version 999: error, file untouched
```

- [ ] **Step 3:** `go test ./internal/store/` çalıştır. Beklenen: derleme hatası.
- [ ] **Step 4:** Paketi yaz.
- [ ] **Step 5:** `go test -race ./internal/store/` çalıştır. Beklenen: PASS.
- [ ] **Step 6:** Commit: `feat: add sqlite store for admin and sessions`

---

### Task 2: Kayıt kuralları ve şifreler

**Files:**
- Create: `internal/auth/validate.go`, `internal/auth/password.go`, `internal/auth/setupcode.go`, `internal/auth/limiter.go`, `testdata/password_cases.json`
- Test: her dosya için yanında `_test.go`

**Interfaces:**
- Produces:

```go
type Registration struct { FullName, Username, Email, Password, PasswordConfirm string }
func (r Registration) Validate() (clean Registration, fields map[string]string) // keys are the JSON field names
func CheckPassword(password, confirm string) map[string]string // keys password, passwordConfirm
func HashPassword(password string) (string, error)
func VerifyPassword(hash, password string) bool
func LoadOrCreateSetupCode(dataDir string) (string, error) // file setup-code, 32 random bytes, base64url
func SetupCodeMatches(dataDir, code string) bool           // constant time; false when the file is missing
func DeleteSetupCode(dataDir string) error
type Limiter struct{ ... }
func NewLimiter(max int, window time.Duration, now func() time.Time) *Limiter
func (l *Limiter) Allowed(key string) (ok bool, retryAfter time.Duration)
func (l *Limiter) Fail(key string)
func (l *Limiter) Reset(key string)
```

Ortak şifre testleri, `testdata/password_cases.json`:

```json
[
  {"password": "Kloudera2026!", "failed": []},
  {"password": "Şeker-Çayı-42", "failed": []},
  {"password": "Aa1!Aa1!Aa1", "failed": ["length"]},
  {"password": "Şşğ1!Şşğ1!ç", "failed": ["length"]},
  {"password": "kloudera2026!", "failed": ["upper"]},
  {"password": "KLOUDERA2026!", "failed": ["lower"]},
  {"password": "Kloudera-Panel", "failed": ["digit"]},
  {"password": "Kloudera20266", "failed": ["special"]},
  {"password": "Kloudera 2026", "failed": ["special"]},
  {"password": "", "failed": ["length", "upper", "lower", "digit", "special"]}
]
```

Boşluk kullanılabilir ama özel işaret sayılmaz.

- [ ] **Step 1: Başarısız testleri yaz**

```go
TestPasswordCases            // every row of password_cases.json
TestPasswordTooLong          // 129 characters
TestPasswordMismatch         // passwordConfirm: "Şifreler aynı değil"
TestValidateCleansInput      // " Ada Lovelace ", "Ada_L", "Ada@Example.com" -> trimmed name, "ada_l", "ada@example.com"
TestValidateErrors           // username "ab", "1ada", "ada lovelace", "şükrü"; email "ada", "ada@x", "Ada <ada@x.com>"; empty name
TestHashAndVerify            // right password true, wrong false, two hashes differ, prefix "$argon2id$v=19$m=19456,t=2,p=1$"
TestVerifyNormalizesUnicode  // hash of composed "Ş..." accepts the decomposed form
TestSetupCode                // same code on second call, mode 0600, wrong, empty and deleted code do not match
TestLimiter                  // blocked after max failures, open again after the window, Reset clears
```

- [ ] **Step 2:** `go test ./internal/auth/` çalıştır. Beklenen: derleme hatası.
- [ ] **Step 3:** Paketi yaz. Şifre hem kontrolden hem özetten önce NFC biçimine çevrilir.
- [ ] **Step 4:** `go test ./internal/auth/` çalıştır. Beklenen: PASS.
- [ ] **Step 5:** Commit: `feat: add registration rules and password hashing`

---

### Task 3: API ve sunucu

**Files:**
- Create: `internal/server/server.go`, `internal/server/auth.go`, `internal/server/static.go`, `internal/panel/panel.go`, `internal/panel/dist/.gitkeep`
- Test: `internal/server/auth_test.go`, `internal/server/static_test.go`

**Interfaces:**
- Consumes: Görev 1 ve 2
- Produces: `func New(st *store.Store, dataDir string, panel fs.FS) http.Handler`, `panel.FS() fs.FS`

| İstek | Başarı | Hatalar |
|---|---|---|
| `GET /api/setup` | 200 `{"needed": bool}` | |
| `POST /api/register` `{code, fullName, username, email, password, passwordConfirm}` | 201 kullanıcı + çerez | 403 kod yanlış, 409 kayıt kapalı, 422 alan hataları |
| `POST /api/login` `{login, password}` | 200 kullanıcı + çerez | 401, 429 + `Retry-After` |
| `POST /api/logout` | 204, oturum silinir | |
| `GET /api/me` | 200 kullanıcı | 401 |

Kullanıcı: `{"fullName", "username", "email"}`. Hata: `{"error": "Türkçe mesaj", "fields": {"username": "..."}}`.

- Kontrol sırası kayıtta: 409, 403, 422. Başarılı kayıttan sonra kayıt kodu silinir.
- Giriş hatası tek mesajdır: "Kullanıcı adı veya şifre yanlış." Kullanıcı yoksa da bir Argon2 hesabı yapılır, yanıt süresi ipucu vermez.
- Deneme sınırı: IP başına 15 dakikada 10 hatalı giriş. IP `RemoteAddr`'dan alınır, `X-Forwarded-For`'a güvenilmez. IPv6'da /64 öneki kullanılır. 2. aşamada panel Caddy arkasına geçince bu yeniden ele alınır.
- Başka siteden gelen istekler `http.NewCrossOriginProtection()` ile reddedilir. Gövde en çok 64 KiB ve `application/json` olmalıdır.
- Çerez, istek HTTPS ise `Secure` olur.
- Başlıklar: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` (kayıt kodu adreste olduğu için), `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. API yanıtları `Cache-Control: no-store`.
- Statik dosyalar: `/login` isteği `login.html` dosyasını verir. `/_next/static/` uzun süre önbelleklenir, HTML önbelleklenmez. Bilinmeyen `/api/*` JSON 404 döner. `dist` boşsa "Panel derlenmemiş, `make build` çalıştır" yazar.

- [ ] **Step 1: Başarısız testleri yaz** (`httptest`, gerçek Store)

```go
TestRegisterThenMe            // 201, cookie HttpOnly and Lax, /api/me returns the user without any hash
TestRegisterClosesAfterFirst  // second attempt with the original code: 409; setup needed=false; code file gone
TestRegisterWrongCode         // 403 and no admin created
TestRegisterFieldErrors       // 422, fields has password and username
TestLoginByUsernameAndEmail   // "ADA" also works
TestLoginSameErrorForUnknown  // identical status and body for unknown user and wrong password
TestLoginRateLimit            // 11th attempt 429 with Retry-After, even with the right password
TestLogoutInvalidatesSession  // the old cookie gives 401
TestCrossOriginPostRejected   // Origin http://evil.example: 403
TestRequiresJSON              // form encoded body: 415
TestStaticRoutes              // fstest.MapFS: "/", "/login", "/_next/static/a.js", unknown page 404.html, "/api/x" JSON 404
TestSecurityHeaders
```

- [ ] **Step 2:** `go test ./internal/server/` çalıştır. Beklenen: derleme hatası.
- [ ] **Step 3:** Paketleri yaz. `panel.go` gömme satırı `//go:embed all:dist` olmalı; `all:` olmazsa `_next` klasörü atlanır.
- [ ] **Step 4:** `go test -race ./internal/server/` çalıştır. Beklenen: PASS.
- [ ] **Step 5:** Commit: `feat: add auth api and static server`

---

### Task 4: Panel ekranları

**Files:**
- Create: `web/` (create-next-app: TypeScript, Tailwind, App Router, npm), `web/lib/api.ts`, `web/lib/password.ts`, `web/components/session-gate.tsx`, `web/components/password-input.tsx`, `web/app/register/page.tsx`, `web/app/login/page.tsx`, `web/app/page.tsx`
- Test: `web/lib/password.test.ts`, `web/components/session-gate.test.tsx`, `web/app/register/register.test.tsx`

**Interfaces:**
- Consumes: Görev 3'teki API tablosu
- Produces:

```ts
export type User = { fullName: string; username: string; email: string };
export class ApiError extends Error { status: number; fields: Record<string, string> }
export const api: {
  setup(): Promise<{ needed: boolean }>; me(): Promise<User>;
  register(input: RegisterInput): Promise<User>; login(login: string, password: string): Promise<User>;
  logout(): Promise<void>;
};
export type PasswordRule = "length" | "upper" | "lower" | "digit" | "special";
export function failedRules(password: string): PasswordRule[];
```

**Ekranlar:**
- **Kayıt:** ad soyad, kullanıcı adı, e-posta, şifre, şifre tekrar, "Hesabı oluştur". Beş şifre kuralı yazarken işaretlenir. Sunucudan gelen alan hataları ilgili alanın altında görünür. Kod adresten (`?code=`) okunur. Kod yoksa form yerine şu yazar: "Kayıt için kurulumun verdiği linki aç. Linki sunucuda `kloudera setup-link` komutuyla görebilirsin."
- **Giriş:** "Kullanıcı adı veya e-posta", şifre, "Giriş yap", altında "Şifreni mi unuttun? Sunucuda `kloudera reset-password` çalıştır."
- **Ana ekran:** solda logo ve "Projeler", altta kullanıcı adı ve "Çıkış yap". Ortada "Henüz projen yok. Proje ekleme bir sonraki sürümde geliyor." Çalışmayan menü veya düğme konmaz.
- **Yönlendirme (`SessionGate`):** kurulum gerekiyorsa `/register`, oturum yoksa `/login`, oturum varsa `/`. Herhangi bir istek 401 dönerse `/login`. Kontrol sürerken yükleniyor göstergesi, sunucuya ulaşılamıyorsa "Sunucuya ulaşılamıyor" ve "Tekrar dene".
- Görünüm sistemin açık/koyu tercihine uyar, telefonda da kullanılabilir. Alanlarda doğru `autocomplete` (`new-password`, `current-password`, `username`, `email`) ve `label` bulunur. Şifre göster/gizle düğmesi klavyeyle çalışır.

- [ ] **Step 1:** Projeyi ve shadcn/ui'ı kur, Vitest ile Testing Library ekle. `next.config.ts`: üretimde `output: "export"`, geliştirmede `/api/*` isteklerini `http://127.0.0.1:8000` adresine yönlendir.
- [ ] **Step 2: Başarısız testleri yaz**

```ts
"matches the shared password cases"          // reads ../testdata/password_cases.json
"redirects to /register when setup is needed"
"redirects to /login on 401"
"redirects /register to /login once setup is done"
"shows retry when the server is unreachable"
"register without code shows the setup-link help and no form"
"register shows a server field error under its field"
"register keeps the typed values after an error"
```

- [ ] **Step 3:** `npm test -- --run` çalıştır (`web/` içinde). Beklenen: FAIL.
- [ ] **Step 4:** Ekranları yaz.
- [ ] **Step 5:** `npm test -- --run`, `npm run lint`, `npm run build` çalıştır. Beklenen: PASS ve `web/out/` altında `index.html`, `login.html`, `register.html`.
- [ ] **Step 6:** Commit: `feat: add register, login and home screens`

---

### Task 5: Komutlar, tek program ve uçtan uca test

**Files:**
- Create: `internal/cli/cli.go`, `cmd/kloudera/main.go`, `Makefile`, `web/e2e/auth.spec.ts`, `web/playwright.config.ts`, `README.md`
- Test: `internal/cli/cli_test.go`

**Interfaces:**
- Consumes: önceki görevlerin tamamı
- Produces: `func Run(ctx context.Context, args []string, env func(string) string, stdin io.Reader, stdout, stderr io.Writer) int`

| Komut | Davranış |
|---|---|
| `kloudera serve` | Sunucuyu açar. Admin yoksa kayıt linkini yazar: `http://localhost:8000/register?code=...` |
| `kloudera setup-link` | Aynı linki yazar. Admin varsa "Kayıt kapalı" der, çıkış kodu 1 |
| `kloudera reset-password` | Yeni şifreyi iki kez gizli sorar, kuralları uygular, tüm oturumları kapatır |

`make build` paneli derler, `web/out` içeriğini `internal/panel/dist` içine kopyalar ve Go programını üretir. `make dev` Go sunucusunu ve `next dev`'i birlikte çalıştırır.

- [ ] **Step 1: Başarısız testleri yaz**

```go
TestServePrintsSetupLinkOnlyWithoutAdmin
TestServeShutsDownOnCancel      // returns 0 within 5s
TestServePortInUse              // exit 1, message contains the address
TestSetupLinkAfterRegistration  // exit 1, "Kayıt kapalı"
TestResetPassword               // old password fails, new one works, old session invalid; weak password rejected
TestUnknownCommand              // exit 2 and usage
```

- [ ] **Step 2:** `go test ./internal/cli/` çalıştır. Beklenen: derleme hatası.
- [ ] **Step 3:** `cli.go`, `main.go` ve `Makefile` yaz. Sunucuda `ReadHeaderTimeout` 10 saniye olur. Terminal değilse şifre stdin'den satır satır okunur.
- [ ] **Step 4:** `go test ./internal/cli/` çalıştır. Beklenen: PASS.
- [ ] **Step 5: Playwright testini yaz.** Derlenmiş programı geçici veri klasörü ve boş portla başlatır:

```ts
"first user registers, the panel opens, registration closes"
  // open the printed link, weak password shows unmet rules, then register, home shows the username,
  // log out, /register goes to /login, log in with the email, home again
"home without a session goes to login"
"register form works at 375px width"   // no horizontal scroll, submit button reachable
```

- [ ] **Step 6:** `make e2e` çalıştır. Beklenen: PASS.
- [ ] **Step 7:** README yaz: `make build`, `./kloudera serve`, şifre sıfırlama, `make dev`, testler.
- [ ] **Step 8:** `go vet ./...`, `go test -race ./...`, `CGO_ENABLED=0 GOOS=linux go build -o /dev/null ./cmd/kloudera` çalıştır. Hepsi hatasız olmalı. Kayıt, giriş ve ana ekranın açık ve koyu görünümde ekran görüntülerini alıp gözle kontrol et.
- [ ] **Step 9:** Commit: `feat: add serve command and end-to-end tests`
