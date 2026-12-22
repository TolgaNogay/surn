# Destek bağlantıları

Paneldeki `/sponsor` sayfası bireysel destek, düzenli sponsorluk ve iletişim için ortak giriş noktasıdır. Ödeme hesapları açılıp gerçek profil bağlantıları hazır olduğunda aşağıdaki derleme değişkenleri kullanılabilir:

Resmî Buy Me a Coffee profili `https://buymeacoffee.com/surndev` varsayılan olarak ana destek düğmesidir. GitHub için `.github/FUNDING.yml` dosyası `buy_me_a_coffee: surndev` kaydını içerir.

| Değişken | Kullanım |
| --- | --- |
| `NEXT_PUBLIC_SURN_SUPPORT_URL` | Herkese açık Surn destek sayfasının HTTPS adresi |
| `NEXT_PUBLIC_SURN_COFFEE_URL` | Gerçek Buy Me a Coffee profilinin HTTPS adresi |
| `NEXT_PUBLIC_SURN_SPONSORS_URL` | Gerçek GitHub Sponsors profilinin HTTPS adresi |

Değerler `web/.env.local` içinde tanımlanabilir. Bunlar Next.js statik arayüzü derlenirken pakete alınır; değiştirdikten sonra paneli yeniden derlemek gerekir. Dağıtılmış Go binary'sine çalışma anında ortam değişkeni vermek bu bağlantıları değiştirmez.

Boş veya geçersiz adreslerin düğmeleri gösterilmez. Buy Me a Coffee için `buymeacoffee.com/profil`, GitHub Sponsors için `github.com/sponsors/profil` biçimi kabul edilir. `help@surn.dev` iletişim bağlantısı her durumda kullanılabilir. Panel kart verisi toplamaz; etkin destek bağlantıları sağlayıcının kendi sayfasını yeni sekmede açar.

Tanıtım sitesi yayınlandığında ortak bir destek sayfası kullanmak, panelden, dokümantasyondan ve sosyal hesaplardan aynı adrese yönlendirmeyi sağlar. Tanıtım sitesinin internette yayınlanması ile kaynak deposunun herkese açılması ayrı işlemlerdir; bu ayarlar ikisini de otomatik yapmaz.
