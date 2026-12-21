# Surn güvenlik incelemesi

Tarih: 21 Aralık 2026. Kapsam: bu çalışma dizinindeki Go/React kaynak kodu, yeni güncelleme akışı ve bağımlılık kayıtları. Önceden yapılmış değişiklikler korundu. Bu rapor yayın öncesi incelemeyi anlatır; canlı sunucuda kurulum yapılmadı.

## Sonuç

İncelenen 9 gruplanmış XSS çıktı bağlamında doğrulanmış XSS bulunmadı. Ayrıca uzak deploy, kimlik bilgisi işleme ve konteyner çıktısı sınırlandırmasıyla ilgili aşağıdaki sorunlar giderildi. Bu sonuç eksiksiz bir penetrasyon testi veya saldırı olmayacağı garantisi değildir.

## Giderilen sorunlar

### 1. Uzak deploy sırasında kabuk komutu enjeksiyonu

- Kaynak: `internal/deployer/remote.go`, `internal/project/validate.go`.
- Koşul: image alanının yönetici/API erişimiyle veya bu alanı etkileyen başka bir açıkla değiştirilmesi. Kimlik doğrulamasız RCE saptanmadı.
- Sorun: Go `%q` çıktısı POSIX shell literal'i değildir. Çift tırnak içindeki `$()` ve backtick ifadeleri uzak `sh` tarafından yorumlanabilirdi. Önceki image doğrulaması bu karakterleri kabul ediyordu.
- Düzeltme: image/repo/branch argümanları POSIX tek tırnak kaçışlamasıyla aktarılıyor. Image karakterleri sınırlandırıldı. SSH kullanıcı adı ortak allowlist ile doğrulanıyor; SSH hedefinden önce `--` kullanılıyor. Eski depolanmış değerler için de çalıştırma sınırında kaçışlama var.
- Doğrulama: gerçek uzak sunucu yerine geçici dizinde shell-function Docker/Git benzetimleriyle oluşturulan deploy script'i çalıştırıldı. Komut benzeri image değeri iki çağrıda da literal argüman olarak kaldı.

### 2. Uzak Git checkout'unda erişim anahtarının kalıcı dosyalara taşınması

- Kaynak: `internal/deployer/remote.go`.
- Koşul: GitHub anahtarıyla yapılan uzak private-repo deploy'u. Önceki token içeren clone URL'si `.git/config` içinde kalabilirdi; `.git` dizinini dışlamayan `COPY . .` gibi bir Dockerfile bunu uygulama imajına da taşıyabilirdi. Etki kullanılan anahtarın yetkilerine bağlıdır.
- Düzeltme: token repo URL'sinden çıkarıldı. Git yetkilendirme başlığı yalnızca clone sürecine geçici environment configuration olarak veriliyor; clone URL'si temiz kalıyor. Uzak çalışma dizini 0700, yeni dosyalar kısıtlı umask ile oluşturuluyor. `.env` atomik olarak 0600 dosyayla değiştiriliyor.
- Doğrulama: sahte Git sürecine geçici yapılandırmanın ulaştığı, clone argümanlarının token/header içermediği ve `.env` izninin 0600 olduğu doğrulandı.
- Operasyonel sınır: bu değişiklik önceden oluşmuş uzak checkout/imajları geriye dönük temizlemez. Bu eski akışla private repo deploy edildiyse eski `.git/config`/imaj kopyaları incelenmeli; açığa çıkmış anahtar varsa ilgili sağlayıcıdan yenilenmelidir. Bu incelemede canlı sunucu veya gerçek anahtarlar incelenmedi.

### 3. Konteyner dosya çıktısında sınırsız bellek tüketimi

- Kaynak: `internal/docker/files.go`, `internal/server/app_inspect.go`.
- Koşul: oturum açmış kullanıcının dosya incelemesini tetiklemesi ve konteynerin/büyüyen dosyanın beklenenden fazla çıktı üretmesi.
- Sorun: boyut kontrolü, sınırsız `bytes.Buffer` dolduktan sonra yapılıyordu. Konteynerin kendi boyut ölçümüne güvenmek host belleğini sınırlandırmıyordu.
- Düzeltme: stdout/stderr host tarafında yazım sırasında sınırlandırılıyor. Dizin listesi 1 MiB, stderr 64 KiB; dosya çıktısı mevcut indirme sınırıyla tutuluyor. Listeleme 15, okuma 30 saniyeyle sınırlı. Fazla liste çıktısı 413 olarak yanıtlanıyor.
- Doğrulama: istenen boyutu dikkate almayan sahte Docker çıktısı, büyük bir buffer oluşturulmadan reddedildi.

### Ek sıkılaştırma: OIDC endpoint URL'leri

`internal/server/oauth.go` artık discovery belgesindeki üç endpoint'i ve yetkilendirme yönlendirmesini mutlak HTTP(S), geçerli host/hostname, userinfo ve fragment bulunmaması açısından doğruluyor. Önceki davranıştan tarayıcıda script çalıştırıldığı gösterilmedi; bu madde doğrulanmış XSS olarak sayılmıyor. Yerel discovery benzetimiyle tehlikeli/bozuk URL şemaları için regresyon testi eklendi.

## İncelenen mevcut korumalar

- React metin kaçışlaması; yayın notlarında ham HTML kullanılmaması ve bağlantı şeması kısıtları.
- Avatar, takım ve proje görsellerinin JPEG olarak yeniden kodlanması; HTML/SVG upload sunulmaması.
- Yönetim rotalarının merkezi oturum/API-key kontrolü; kritik güncelleme işlemlerinde ek şifre onayı.
- JSON boyut/Content-Type sınırları, cross-origin protection, HttpOnly/SameSite oturum çerezleri, yapılandırılmış proxy güven sınırı.
- CSP, nosniff ve indirilen konteyner/yedek dosyalarının attachment olarak sunulması.
- Parametreli SQLite sorguları; Git/Docker argümanları ve konteyner yollarının doğrulanması.
- Terminalin origin/locality, oturum ve şifre kontrolleri; xterm'ın metin render akışı.

## Doğrulama

- `go test -race ./cmd/... ./internal/...`: tüm paketler geçti. Son uzak dosya izinleri değişikliği için deployer regresyonları ayrıca geçti.
- `go vet ./cmd/... ./internal/...`: geçti.
- `npm audit --json`: production ve development bağımlılıkları için 0 bildirim.
- `go run golang.org/x/vuln/cmd/govulncheck@latest ./cmd/... ./internal/...`: kullanılan kod yollarında bilinen açık bildirilmedi.
- XSS URL/ham HTML regresyonları, OIDC endpoint doğrulaması, oturumsuz hassas uç kontrolleri, SSH kullanıcı adı, image ve uzak script testleri eklendi.
- `npm test -- --run`: son tam çalıştırmada 37 dosya / 201 test geçti. İlk geniş çalıştırmada eski haber ekranına ait test beklentisi güncellendi; oturum yönlendirme testi ilk geniş çalıştırmada başarısız olup bağımsız tekrarda ve son tam çalıştırmada geçti. Bu tek seferlik başarısızlık not olarak korundu.
- TypeScript ve değişen test dosyalarının ESLint denetimi geçti.
- ESLint: 0 hata; `web/components/integrations-github.tsx:125` içinde bu incelemeyle ilgisiz mevcut Next.js yönlendirme uyarısı var.

## Sınırlar

Canlı ağ taraması, gerçek uzak deploy, gerçek self-update, kurulu Docker/SSH/Caddy işletim sistemi sürümlerinin denetimi ve internete açık ortamın TLS/firewall ayarları bu kaynak incelemesinde doğrulanmadı. Yönetici tarafından yapılandırılan private SMTP/S3/OIDC/SSH adresleri ürünün bilinçli güven sınırıdır; tüm private adresler topluca engellenmedi. Bilinmeyen bağımlılık açıkları ve tedarik zinciri olayları bu taramalarla dışlanamaz.

Ayrıntılar: [mimari](architecture.md), [XSS incelemesi](xss-results.md).
