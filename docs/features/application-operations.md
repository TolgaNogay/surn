# Uygulama yedekleri, görevler, passkey ve etiketler

## Kalıcı veri yedekleri

Uygulamanın **Yedekler** sekmesinde, **Kalıcı Depolama** bölümünde tanımlanan bir alanın `.tar.gz` yedeği oluşturulabilir. Önce uygulamayı durdur, **Yedek oluştur** düğmesine bas ve alanı seç. İşlem boyunca uygulama durmuş halde kalır. Geçmişten yedekler indirilebilir ve silinebilir.

**Geri yükle**, yönetici şifresi ister. Kaynak arşiv doğrulandıktan sonra mevcut verilerin güvenlik yedeği oluşturulur. Bu yedek başarıyla diske yazılmadan veri değiştirilmeye başlanmaz. Ardından aynı depolama alanının içeriği değiştirilir. Son eklenen, aynı depolama alanına ait yedek geri yükleme öncesindeki verileri içerir. İşlem başarısız olursa uygulamayı başlatmadan önce bu güvenlik yedeğini geri yükleyebilirsin.

- Yerel, yönetilen Docker volume'leri desteklenir. Uzak sunucu, Docker Compose ve harici bind mount verileri bu kapsama girmez.
- Her yedek tek depolama alanını içerir. Birden fazla alan ayrı ayrı yedeklenir. Ayarlar, ortam değişkenleri, imajlar ve harici veritabanları dahil değildir.
- Sıkıştırılmış ve açılmış boyut sınırı 5 GiB; arşiv başına dosya/dizin sayısı sınırı 100.000'dir. Özel aygıt dosyaları ve güvenli biçimde geri yüklenemeyen bağlantılar reddedilir.
- Yedekler panelin veri dizininde saklanır. Uygulama silinirse yerel uygulama yedekleri de kaldırılır. Sunucu kaybına karşı arşivleri ayrıca indirip başka bir yerde sakla.
- Arayüzden geri yükleme, panelde kayıtlı yerel arşivler ve asıl depolama alanı için çalışır. Arşiv yükleme, S3'e uygulama yedeği gönderme ve otomatik uygulama yedekleme henüz yoktur. **Ayarlar → Yedekleme** panelin SQLite veritabanını ayrıca yedekler.

## Zamanlanmış görevler

Uygulamanın **Zamanlanmış görevler** sekmesinden ad, komut, cron ifadesi, saat dilimi ve 5–3600 saniye arasında zaman aşımı girilir. `0 3 * * *`, seçilen saat diliminde her gün 03:00'te çalışır. **Şimdi çalıştır** zamanlamayı beklemeden çalıştırır; **Duraklatıldı** yalnızca otomatik çalışmayı kapatır.

Komutlar çalışan yerel uygulama konteynerinde yürütülür. İmajda `sh`, `setsid`, `timeout` ve yazılabilir `/tmp` bulunmalıdır. Uzak sunucu ve Compose uygulamaları henüz desteklenmez. Gizli değerleri komut metnine yazmak yerine uygulamanın ortam değişkenlerinden kullan.

Aynı görev eşzamanlı çalıştırılmaz; panel genelinde en fazla dört görev çalışır. Zaman aşımı veya iptal durumunda konteynerdeki görev süreç grubu temizlenir. Panel yeniden başladığında yarıda kalan görevler temizlenir ve geçmişte kesildi olarak işaretlenir. Panel kapalıyken kaçırılan saatler sonradan çalıştırılmaz.

Her görev için son 50 sonuç korunur; ekran uygulamanın en yeni 50 sonucunu gösterir. Standart çıktı ve hata çıktısı birlikte kaydedilir. Çıktı 32 KiB ile sınırlıdır; bilinen ortam değişkeni sırları kaydedilmeden maskelenir. Bir yayınlama veya uygulamayı durdurma işlemi devam eden komutu kesebilir.

## Passkey ile giriş

**Güvenlik → Passkey anahtarları → Passkey ekle** yolundan bir ad ve mevcut şifreni gir. Tarayıcının parmak izi, yüz tanıma veya güvenlik anahtarı yönergesini tamamla. En fazla 20 anahtar kaydedilebilir. Aynı ekrandan son kullanım görülebilir ve şifre onayıyla bir anahtar kaldırılabilir.

Giriş ekranındaki **Passkey ile giriş yap**, cihazda kullanıcı doğrulaması gerektirir ve şifre + TOTP yerine kullanılabilir. Şifreyle giriş mevcut kalır. Anahtarlar panelin alan adına bağlıdır: HTTPS kullanan bir alan adı veya geliştirmede `http://localhost` gerekir; IP adresi üzerinden kayıt desteklenmez. Ters vekil kullanıyorsan panel URL'si tarayıcıda açtığın adresle eşleşmelidir. Özellik **Gelişmiş ayarlar → Passkey anahtarları** ile kapatılabilir.

Sunucudaki doğrulama [go-webauthn v0.18.2](https://pkg.go.dev/github.com/go-webauthn/webauthn@v0.18.2/webauthn) ile yapılır. Kayıt için yönetici oturumu ve şifre onayı gerekir. İstekler kısa ömürlü, tek kullanımlı ve kayıt sırasında oturuma bağlıdır. Sunucuda yalnızca açık anahtar kaydı tutulur; özel anahtar cihazda kalır.

## Uygulama etiketleri

Uygulamanın **Etiketler** sekmesinde mevcut etiketleri ara, seç ve **Kaydet** düğmesine bas. **Etiket Oluştur** yeni bir etiketi seçime ekler; atamak için yine kaydetmek gerekir. Değişiklikler yalnızca açık uygulamayı etkiler. Diğer uygulama, proje ve sunucuların atamaları korunur. Genel **Etiketler** sayfası aynı kayıtları kullanır.
