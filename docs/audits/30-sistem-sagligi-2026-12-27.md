# Surn Ubuntu sunucusu — #30 ara raporu

27 Aralık 2026, 08.07 UTC ve sonrası · İlk ölçüm ve kullanıcının paylaştığı takip verileri · Ubuntu 22.04.5 LTS, x86_64, 5.15.0-217-generic

## Yönetici özeti

Bellek ve disk baskısı düşük. CPU beklemesi izlenmeli. Kullanıcı Watchtower’ı kaldırarak yeniden başlatma döngüsünü sonlandırdı. Kullanıcının yeniden başlatmasının ardından yeni çekirdek etkinleşti. Panelin doğrudan erişim sınırı ve başarılı SSH girişleri henüz doğrulanmadı. Denetim yalnızca paylaşılan çıktılara dayanıyor.

## Öncelikler

Kritik 0 · Yüksek 1 · Orta 0 · Düşük 0 · Bilgi 1. Bunlar inceleme öncelikleridir. Yüksek öncelik, internetten erişimin doğrulandığı anlamına gelmez.

| Öncelik | Kanıt ve olası etki | Sonraki adım ve değişiklik etkisi |
|---|---|---|
| Yüksek | Surn tüm arayüzlerde dinliyor. Ağ kuralları izin veriyorsa doğrudan panel bağlantısı ön proxy kontrollerinin dışında kalabilir. | Etkin erişim politikası ve HTTPS yolunu doğrula. Erişimi kısıtlamak yönetim bağlantısını kesebilir. Alternatif erişim ve onay gerekir. |
| Bilgi | SSH günlüklerinde kimlik doğrulama öncesi başarısız denemeler var. Başarılı girişler bu hata kesitinde görünmüyor. | Yetkili oturum kayıtlarını sistem sahibiyle karşılaştır. Erişim politikası değişiklikleri öncesinde yönetim erişimini koru ve onay al. |

## Sistem sağlığı

- 1 vCPU, yük ortalamaları 0,79 / 0,47 / 0,43. Son dört vmstat aralığında CPU boşta %73–99, I/O bekleme %0.
- 1,9 GiB RAM, 1,2 GiB kullanılabilir. 2 GiB swap alanında 28 MiB kullanım. Son dört aralıkta swap trafiği yok. Paylaşılan kesitte OOM kaydı yok.
- Kök disk %28 dolu, 21 GiB kullanılabilir. Inode kullanımı %7. Journal 80 MiB. Tek örnekten büyüme eğilimi hesaplanamaz.
- Çalışma süresi 10 saat 40 dakika. NTP eşitlenmiş. Başarısız systemd birimi yok. Başlangıçtaki sistem veri yolu ve overlayfs mesajlarının tekrarı bilinmiyor.
- İlk ölçümde beş konteynerden uygulama sağlıklı olarak raporlandı. Caddy, Dozzle ve CrowdSec çalışıyor. Bu durum hizmetlerin işlevini veya erişim politikasını tek başına doğrulamaz.

### Takip ölçümü

- Yerel APT önbelleğinde 0 yükseltme görünüyor. Son kaydedilen işlem 26 Aralık 2026 saat 21.41.55. Paket dizininin güncelliği doğrulanmadı.
- Zombi süreç sayısı 0. Bellek PSI ortalamaları sıfır. Disk I/O için 300 saniyelik some %0,06 ve full %0,04.
- [Linux PSI](https://docs.kernel.org/accounting/psi.html) CPU some ortalamaları 10, 60 ve 300 saniyede sırasıyla %10,38, %11,42 ve %10,34. En az bir çalışabilir görevin CPU beklediği zaman oranıdır. Watchtower ile nedensel ilişki kurulamadı. Normal yükte ve dağıtım sırasında tekrar ölçülmeli.

### Yeniden başlatma sonrası · 08.15 UTC

- F-003 kapandı. Önceki çekirdek 5.15.0-208-generic, etkin çekirdek 5.15.0-217-generic. Önceki bildirimde libc6 ve linux-base de vardı. Yeni yeniden başlatma bildirimi yok.
- Surn ve Docker etkin, başarısız systemd birimi yok. Uygulama healthy, Caddy, Dozzle ve CrowdSec çalışıyor. Dış erişim sınanmadı.
- 1,2 GiB kullanılabilir RAM, swap kullanımı 0. Açılıştan iki dakika sonra yük ortalamaları 16,42 / 5,39 / 1,93. Kalıcılığı ve nedeni bilinmiyor. Açılıştan 10–15 dakika sonra yük ve vmstat tekrar ölçülmeli.

### F-002 kapandı · Watchtower kaldırıldı

Önceki ölçümde Watchtower 535 yeniden başlatma sonrasında da hata veriyordu. Sunucu yeniden başlatıldığında döngü sürdü. Kullanıcı konteyneri ve imajı kaldırdı. Docker silme işlemini doğruladı. Surn kurulum kaydını silen SQL işlemi hatasız tamamlandı. Son listede yalnızca CrowdSec, Dozzle, Caddy ve sağlıklı görünen uygulama kaldı.

Hatanın kök nedeni belirlenmedi. Bu sunucuda Watchtower üzerinden otomatik güncelleme yapılmayacak. Surn eklenti kataloğu değişmedi. CPU yükünün sonraki ölçümü bekleniyor.

### Aşama 02 — SSH ve erişim güvenliği

- `PermitRootLogin yes` ve `PasswordAuthentication yes`. Root hesabıyla parola girişi mümkün.
- SSH `0.0.0.0:22` ve `[::]:22` üzerinde dinliyor. UFW aktif değil.
- UFW CLI `inactive` döndürse de nftables/iptables içinde `INPUT` ve `FORWARD` varsayılan politikası `DROP`, UFW zincirleri ve sayaçları yüklü. Etkin izin kuralları ayrıca ayrıştırılmadan firewall kapalı kabul edilemez.
- `/root/.ssh` izinleri `0700`, `authorized_keys` izinleri `0600` ve iki anahtar satırı mevcut. Anahtar ile yeni bir oturum açılabildiği henüz doğrulanmadı.
- Son başarılı giriş kaydında root parola oturumu bulunuyor. Bunun sistem sahibine ait olduğu doğrulanmalı.
- Son saatlerde `root`, `admin`, `pi`, `test`, `telnet` ve `username` gibi hesaplarla tekrarlanan başarısız denemeler var. Bu, internete açık SSH brute-force taramasını doğruluyor.
- `PubkeyAuthentication yes` açık, fakat root için kullanılabilir anahtarın gerçekten bulunduğu henüz doğrulanmadı.

Bu bulgular erişim yüzeyi açısından **Yüksek** önceliklidir. Root parolası ve UFW değişiklikleri canlı SSH bağlantısını kesebilir. Önce anahtar erişimi, aktif oturumun sahibi ve sağlayıcı güvenlik grubu doğrulanmalı. Sonraki düzeltme planı root parola girişini kapatmak, ayrı bir sudo kullanıcısı veya güvenli anahtar erişimini doğrulamak ve yalnızca gerekli SSH erişimini firewall ile sınırlamaktır. Bu işlemler kullanıcı onayı ve açık bir geri dönüş oturumu gerektirir.

### Aşama 03 — Kullanıcılar ve zamanlanmış işler

- UID 0 olarak yalnızca `root` bulundu.
- UID 1000 ve üzerindeki etkileşimli kullanıcı listesi boş çıktı. Sunucu yönetimi root hesabına bağımlı görünüyor. Bu, doğrudan bir saldırı kanıtı değil, erişim sürekliliği ve en az yetki açısından orta öncelikli bir tasarım riski.
- `sudo` grubunda üye yok. `/etc/sudoers.d` içinde yalnızca Ubuntu tarafından bırakılan README dosyası görüldü.
- Cron girdileri `apt`, `logrotate`, `man-db`, `dpkg`, `apport` ve `e2scrub` gibi sistem bileşenleriyle sınırlı görünüyor.
- 15 systemd timer bulundu. Başarısız systemd servisi yok. Özel veya bilinmeyen timer görülmedi.
- SUID listesi ve `surn.service` birim içeriği takip çıktısında yer almadı, ayrıca doğrulanacak.
- Takip çıktısındaki SUID listesi Ubuntu'nun standart `mount`, `su`, `sudo`, `passwd`, `pkexec`, `polkit` ve benzeri sistem araçlarıyla sınırlı. Bilinmeyen uygulama binary'si veya yazılabilir bir dizinden gelen SUID dosyası görülmedi.
- `surn.service` root kullanıcı/grup belirtmeden root olarak çalışıyor. `NoNewPrivileges`, `PrivateTmp`, `ProtectHome` ve `ProtectSystem` etkin değil. Bu ayarlar Docker ve `/var/lib/surn` erişimiyle uyumluluk değerlendirilerek genel systemd şablonunda sertleştirilmeli.
- Surn kendi logunda panelin `http://212.64.201.177:8000` üzerinden şifrelenmemiş ve ağdan erişilebilir olduğunu açıkça bildiriyor. Bu, ürünün HTTPS/proxy kurulumu yapılmadan public IP ile başlatılabildiğini doğruluyor. Yeni kurulum varsayılanları ve kurulum uyarıları yüksek öncelikli ürün iyileştirmesidir.

### Aşama 04 — Docker güvenliği

- Docker Engine 29.10.2, cgroup v2 ve AppArmor/seccomp/cgroupns etkin. Docker rootless değil. `docker.sock` root:docker olarak mevcut.
- Hiçbir konteyner `Privileged=true` veya `host` network kullanmıyor. Bu olumlu bulgu.
- Dozzle, `/var/run/docker.sock` soketini `:ro` mount ediyor. Dosya mount'ının salt okunur olması Docker API yetkilerini salt okunur yapmaz. Bu nedenle Dozzle konteyneri ele geçirilirse Docker daemon üzerinden host üzerinde yüksek etkili işlemler yapılabilir. Bu **Yüksek** öncelikli, genel Surn mimarisi bulgusudur. Docker dokümantasyonu socket mount'ının daemon üzerinde tam erişim verebildiğini açıkça belirtir. [Docker container run dokümantasyonu](https://docs.docker.com/reference/cli/docker/container/run/)
- Uygulama konteyneri `CAP_CHOWN`, `CAP_DAC_OVERRIDE`, `CAP_FOWNER`, `CAP_KILL`, `CAP_NET_ADMIN`, `CAP_NET_BIND_SERVICE`, `CAP_NET_RAW`, `CAP_SETFCAP`, `CAP_SETGID`, `CAP_SETUID` ve `CAP_SYS_NICE` alıyor. `Privileged` değil ve `no-new-privileges` açık, ancak bu capability seti uygulama ihtiyacıyla tek tek doğrulanmalı.
- Caddy 80/443'ü tüm host arayüzlerinde yayınlıyor. CrowdSec ve Dozzle portları loopback'e bağlı. Uygulama portu loopback'e bağlı.
- İmajların tümü tag tabanlı, digest ile sabitlenmemiş. Bu, tedarik zinciri ve tekrarlanabilirlik açısından takip bulgusudur.
- Docker daemon `LiveRestore=false`. Daemon yeniden başlatmalarında çalışan konteyner kesintisi yaşanabilir.
- `/etc/docker/daemon.json` yok ve 2375/2376 üzerinde Docker TCP API dinlemesi görülmedi. Bu olumlu bir bulgu, ancak Docker socket erişimi nedeniyle Dozzle riski devam ediyor.
- Uygulama konteyneri `CapDrop=[ALL]` üzerine yukarıdaki capability'leri ekliyor ve `no-new-privileges` kullanıyor. Bu, `Privileged` çalıştırmaya göre daha iyi; yine de capability listesi gereksinim bazında daraltılmalı.
- Çalışan imajlar digest ile çözümlenmiş. Surn'un yerel build imajı için registry digest'i yok; bu beklenen olabilir. Tag'lerin dağıtım manifestosunda digest ile sabitlenmesi ayrıca değerlendirilmelidir.
- CrowdSec logunda console enrollment yapılmadığı mesajı var. Console entegrasyonu amaçlanmıyorsa bilgi seviyesinde, amaçlanıyorsa yapılandırma eksikliği.
- Caddy logunda Pi-hole upstream'ine iki `502` ve `connection refused` kaydı var. Bu, Pi-hole erişilebilirliği için orta öncelikli kullanılabilirlik bulgusudur; doğrudan güvenlik açığı kanıtı değildir.

### Aşama 05 — Ağ, DNS ve TLS

- Caddy yapılandırması yalnızca `http://pi-hole-14d3a512.212.64.201.177.sslip.io` tanımlıyor.
- Caddy doğrulaması başarılı, ancak HTTP-only server nedeniyle otomatik HTTPS uygulanmıyor.
- HTTP isteği `200 OK` dönüyor. HTTPS bağlantısı `unexpected eof` ile başarısız.
- Sertifika dosyası bulunmadı.
- DNS adı sunucu IP'sine çözülüyor.

Bu, canlı kurulumda panel/uygulama trafiğinin şifrelenmeden sunulduğunu doğrulayan **Yüksek** öncelikli bulgudur. Surn genelinde alan adı ve HTTPS kurulumu tamamlanmadan public HTTP yayını güvenli varsayılmamalı. Uygulama Caddy yapılandırması üretilirken `http://` zorlaması ve HTTPS kurulumu ayrıca ele alınmalı.

## Kapsam ve puanlama

Ağ erişimi, oturum kayıtları, güncelleme durumu, yedeklerin geri yüklenebilirliği ve uzun dönem ölçümler eksik. Nihai güvenlik puanı verilmedi. IP adresleri, oturum bilgileri ve ham günlükler rapora alınmadı.

Başvuru kaynakları olarak [Ubuntu güvenlik duvarı](https://documentation.ubuntu.com/server/how-to/security/firewalls/), [Ubuntu OpenSSH](https://documentation.ubuntu.com/server/how-to/security/openssh-server/) ve [Docker yeniden başlatma politikaları](https://docs.docker.com/engine/containers/start-containers-automatically/) kullanıldı.
