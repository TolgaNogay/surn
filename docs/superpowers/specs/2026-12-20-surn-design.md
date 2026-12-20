# Surn: İlk Sürüm Tasarımı

Tarih: 2026-12-20
Durum: Onaylandı (2026-12-20). Aynı gün güncellendi: panel ve kayıt ekranı ilk aşamaya alındı.

"(Öneri)" işaretli maddeler konuşmada geçmedi. Claude'un kararıdır, değiştirilebilir.

## Amaç

Coolify ve Dokploy benzeri, kendi sunucunda çalışan bir deploy paneli. Her iş panelden yapılır. Temel söz: **push yap, yayında olsun.**

Kullanıcı: tek sunucuyu yöneten tek admin. İlk kayıt olan admin olur, sonra kayıt kapanır. Deploy edilen repolar adminin güvendiği kodlardır. Sistem, birbirine güvenmeyen müşterileri ayırmak için tasarlanmıyor.

## Hedefler

- Boş bir Linux sunucuya tek komutla kurulmak
- GitHub reposunu build edip domain üzerinden SSL ile yayınlamak
- `git push` ile otomatik deploy, kesintisiz geçiş, tek tıkla geri dönüş
- Tek tıkla PostgreSQL, MySQL, Redis ve zamanlanmış yedek
- Ortam değişkenleri, canlı loglar, CPU/RAM kullanımı, yeniden başlatma

## İlk sürümde olmayacaklar

Çoklu sunucu, ekip ve yetki yönetimi, ödeme, hazır uygulama mağazası, Kubernetes, GitHub dışındaki Git servisleri, docker-compose projeleri, uzak depolamaya (S3) yedek.

## Başarısızlık sayılacaklar

- Bozuk bir deploy'un çalışan siteyi düşürmesi
- Panel kapandığında veya güncellendiğinde yayındaki sitelerin de kapanması
- Şifrelerin loglarda veya veritabanında açık halde görünmesi

## Değerlendirilen yollar

1. **Go + statik Next.js (seçilen):** Tek dosya kurulum, düşük RAM, güçlü Docker desteği. Bedeli iki dil kullanmak.
2. **Baştan sona TypeScript:** Tek dil, rahat panel geliştirme. Bedeli daha çok RAM ve daha parçalı kurulum.
3. **Coolify fork'u:** Çoğu özellik hazır. Bedeli büyük bir PHP/Laravel kod tabanını devralmak.
4. **Rust + statik Next.js:** Biraz daha az RAM, daha sıkı derleyici. Bedeli daha yavaş geliştirme ve Docker tarafında daha az hazır kütüphane.

Arka planda Go kullanıcının kararıdır. Next.js'i kullanıcı istedi, statik çıktı olarak kullanılması Claude'un önerisidir.

## Mimari

```
 tarayıcı / GitHub
        │
   Caddy (container) ── 80/443, SSL
        ├── panel domaini ──► surn (sunucuda servis)
        └── site domainleri ─► uygulama container'ları

 surn ──► SQLite
          └─► Docker ──► build, uygulamalar, veritabanları, Caddy
```

`surn` tek bir Go programıdır. Systemd servisi olarak çalışır.

Panel Next.js ile yazılır, statik dosya olarak derlenip Go programının içine gömülür. Sunucuda Node çalışmaz. Bu yüzden Next.js'in sunucu tarafı özellikleri (API route, server action, middleware) kullanılmaz, panel tüm veriyi Go API'sinden alır.

| Parça | Görevi |
|---|---|
| API | Giriş, panelin istekleri, GitHub webhook'ları, canlı log akışı |
| Store | SQLite okuma/yazma, gizli değerleri şifreleme |
| Deployer | Deploy kuyruğu ve adımların yönetimi |
| Runner | Sunucuda iş yapan tek parça: build, container, ağ, disk |
| Proxy | Caddy ayarını üretme ve yükleme |

Runner bir arayüzün arkasında durur. İleride çoklu sunucu gelirse uzaktaki bir ajanla değiştirilebilir. İlk sürümde ajan yazılmaz.

## Deploy akışı

1. Panelden veya push ile deploy kaydı oluşur, kuyruğa girer. Aynı anda tek build çalışır. (Öneri)
2. Repo ilgili commit'ten çekilir.
3. Dockerfile varsa onunla, yoksa Railpack ile imaj üretilir.
4. Yeni container, eskisi çalışırken başlatılır.
5. Sağlık kontrolü: ayarlanan adres (varsayılan `/`) 60 saniye içinde 500'ün altında bir yanıt vermelidir. (Öneri)
6. Başarılıysa Caddy yeni container'a yönlendirilir, eskisi 10 saniye sonra durdurulur.
7. Başarısızsa yeni container silinir. Eskisi hiç etkilenmez ve hata panelde görünür.

Aynı uygulamaya kuyruktayken yeni push gelirse bekleyen eski deploy iptal edilir. (Öneri)

**Durumlar:** `queued`, `building`, `starting`, `live`, `failed`, `cancelled`, `superseded`.

**Geri dönüş:** Son 5 başarılı imaj saklanır. Geri dönüş eski imajı *güncel* ortam değişkenleriyle, aynı sağlık kontrolünden geçirerek başlatır. Veritabanı içeriğini geri almaz. (Öneri)

**Panel yeniden başlarsa:** Yarım kalan deploy'lar `failed` olur, artıkları temizlenir. Caddy ve uygulamalar ayrı çalıştığı için siteler açık kalır.

## Kayıt ve giriş

- Panel ilk açıldığında kayıt ekranı gelir: ad soyad, kullanıcı adı, e-posta, şifre, şifre tekrar.
- Şifre en az 12 karakterdir; büyük harf, küçük harf, rakam ve özel işaret içerir. Kurallar yazarken canlı işaretlenir, sunucu ayrıca kontrol eder. (Rakam ve özel işaret: Öneri)
- İlk kayıttan sonra kayıt kalıcı olarak kapanır. Bunu veritabanı garanti eder, aynı anda gelen iki kayıttan yalnızca biri geçer.
- Giriş kullanıcı adı veya e-posta ile yapılır. (Öneri)
- E-posta doğrulaması yoktur, çünkü mail sunucusu gerektirir. Şifre unutulursa sunucudaki bir komutla sıfırlanır. (Öneri)

## Uygulamalar

- Ayarlar: repo, branch, klasör, port, domainler, sağlık kontrolü adresi, ortam değişkenleri, RAM/CPU sınırı
- Port, uygulamaya `PORT` değişkeniyle de verilir.
- Ortam değişkeni değişikliği bir sonraki deploy'da geçerli olur. Panel bunu hatırlatır.
- Kalıcı klasör tanımlanabilir, yoksa yüklenen dosyalar her deploy'da silinirdi. Geçişte eski ve yeni sürüm bu klasörü kısa süre birlikte kullanır. (Öneri)

## Domain ve SSL

- Caddy ayarı her seferinde veritabanından baştan üretilir, doğrulanır ve kesintisiz yüklenir. Geçersiz ayar uygulanmaz.
- Caddy'nin yönetim arayüzü yalnızca kendi container'ının içinden erişilebilir. Yükleme `docker exec` ile yapılır.
- Panel, domainin DNS kaydı sunucuyu göstermiyorsa uyarır.

## GitHub

- İkinci aşamada yalnızca herkese açık repolar desteklenir.
- Üçüncü aşamada GitHub App bağlanır: özel repolar, repo/branch seçimi ve push bildirimi.
- Webhook imzası doğrulanır. Aynı bildirimin tekrar gelmesi ikinci bir deploy başlatmaz.

## Veritabanları ve yedek

- PostgreSQL, MySQL ve Redis kalıcı diskle ve rastgele üretilmiş şifreyle kurulur.
- Dış dünyaya kapalıdır. Yalnızca aynı projedeki uygulamalar bağlanabilir.
- Yedekler zamanlanır, varsayılan olarak son 7 tanesi tutulur. Panelden indirilebilir ve geri yüklenebilir. (Öneri)
- **Bilinen sınır:** Yedekler aynı sunucudadır. Sunucu diski giderse yedekler de gider, önemli veriler için yedek ayrıca indirilmelidir.

## Veri modeli

- `project`: uygulama ve veritabanlarını gruplar, kendi Docker ağı vardır
- `app`, `domain`, `env_var`, `volume`
- `deployment`: commit, imaj, durum, zamanlar, log dosyası
- `database`, `backup`
- `admin`, `session`, `setting`

Deploy logları dosyada tutulur, SQLite'a yazılmaz.

## Güvenlik

- Kayıt yalnızca kurulumun verdiği, içinde tek kullanımlık kod olan linkle yapılır. Böylece başkası önce davranamaz.
- Parola Argon2id ile saklanır, giriş denemeleri sınırlandırılır, oturum çerezi `HttpOnly` ve `SameSite` olur.
- İki adımlı doğrulama isteğe bağlıdır (TOTP ve 10 yedek kod). Her kod bir kez çalışır, yanlış kodlar tüm adreslerden toplam sınırlıdır. Açmak ve kapatmak şifreyi tekrar ister. Telefon ve yedek kodlar kaybolursa sunucuda `surn disable-2fa` çalıştırılır.
- Gizli değerler AES-256-GCM ile şifrelenir. Anahtar yalnızca root'un okuyabildiği ayrı bir dosyadadır. Anahtar kaybolursa bu değerler kurtarılamaz.
- Bilinen gizli değerler loglarda maskelenir.
- Uygulamalara Docker erişimi ve ayrıcalıklı mod verilmez.
- `surn` Docker'ı yönettiği için sunucuda root yetkisine denktir. Panelin güvenliği sunucunun güvenliğidir.
- Panel internete hiçbir zaman şifresiz HTTP ile açılmaz. Kurulum panel domainini sorar ve HTTPS ile açar. Domain yoksa panel yalnızca sunucunun içinden veya SSH tüneliyle erişilir. (Öneri)
- HTTPS ile birlikte oturum çerezi `Secure` ve `__Host-` önekli olur, HSTS açılır. Giriş deneme sınırı gerçek istemci IP'sini yalnızca Caddy'den geliyorsa kabul eder.
- Panel yalnızca kendi dosyalarını ve derlemede üretilen scriptleri çalıştırır (CSP). Girişler IP adresiyle loglanır, yazılan ad ve şifre loglanmaz.
- Go sürümü ve paketler `make security` ile taranır. Her aşama sıfır bilinen açıkla biter.

### Çalıştırılan uygulamalar (2. aşamadan itibaren, Öneri)

- Container'lar `no-new-privileges` ile başlar, gereksiz Linux yetkileri kapatılır, işlem sayısı ve RAM sınırı vardır. Biri çökerse veya ele geçirilirse sunucuyu kilitleyememelidir.
- Sunucunun klasörleri bağlanamaz, yalnızca Surn'ün oluşturduğu kalıcı diskler kullanılır.
- Uygulamalar panele, Caddy yönetimine ve başka projelerin ağlarına erişemez. Bu, testle doğrulanır.
- Ortam değişkenleri şifreli saklanır, panelde gizli gösterilir, build ve uygulama loglarında maskelenir.
- Repo adresi, branch, domain ve klasör girdileri komuta veya Caddy ayarına karışamayacak şekilde doğrulanır.

## Desteklenen ortam

- Ubuntu 22.04+ ve Debian 12+, amd64 ve arm64
- Boş 80 ve 443 portları
- Geliştirme: macOS üzerinde Docker. SSL, systemd ve kurulum testi için gerçek bir Linux sunucu gerekir.

## Yapım sırası

Her aşama tek başına çalışır durumda biter ve kendi planını alır.

1. **Panelin temeli:** Kayıt, giriş, çıkış, boş ana ekran.
2. **Panelden deploy:** Projeler, Dockerfile'lı uygulamalar, canlı loglar, domain, ortam değişkenleri, kesintisiz geçiş, yeniden başlatma, kalıcı klasör, RAM/CPU sınırı.
3. **GitHub:** GitHub App, push ile otomatik deploy, geri dönüş, eski imaj temizliği.
4. **Veritabanları:** Kurulum, yedek, geri yükleme.
5. **Son rötuş:** Railpack, CPU/RAM grafikleri, tek komutla kurulum ve güncelleme.

## Test

- Deploy durumları ve Caddy ayarı için birim testleri
- Gerçek Docker ile uçtan uca testler: başarılı deploy, build hatası, sağlık kontrolü hatası, panelin yarıda kapanması
- Kesintisiz geçiş testi: deploy sırasında siteye sürekli istek atılır, hiçbiri hata almamalıdır

## Yapana bırakılanlar

Go ve Next.js kütüphaneleri, API yollarının adları, klasör düzeni, panelin görsel ayrıntıları.
