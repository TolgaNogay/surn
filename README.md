# Surn

Kendi sunucunda çalışan deploy paneli. Herkese açık bir Git reposunu `Dockerfile` ile derler, çalıştırır ve domain'ine bağlar. Yeni sürüm cevap vermeden eskisi kapanmaz.

## Çalıştırma

Go 1.26.12+ ve Node 24+ gerekir. Node yalnızca derlerken kullanılır. Yayın için `git` ve çalışan bir Docker da gerekir (Mac'te OrbStack).

```
make build
./surn serve
```

Linux'ta varsayılan veri klasörü root yetkisi ister: `sudo` ile çalıştır veya `SURN_DATA_DIR` ver.

Terminalde çıkan linki aç ve admin hesabını oluştur. İlk kayıttan sonra kayıt kapanır. Linki kaybedersen `./surn setup-link` tekrar gösterir.

Şifreni unutursan: `./surn reset-password`

İki adımlı doğrulama açıkken telefonunu ve yedek kodlarını kaybedersen: `./surn disable-2fa`

| Ayar | Varsayılan |
|---|---|
| `SURN_ADDR` | `127.0.0.1:8000`, yalnızca bu bilgisayardan erişilir |
| `SURN_URL` | Linklerde gösterilecek panel adresi, boşsa dinlenen adresten üretilir |
| `SURN_DATA_DIR` | Linux'ta `/var/lib/surn`, macOS'ta `~/.surn` |
| `SURN_HTTP_PORT`, `SURN_HTTPS_PORT` | Yayınlanan sitelerin portları, `80` ve `443` |

Panel şimdilik HTTP ile çalışır, internete açma. Yayınladığın siteler ise HTTPS sertifikasını kendiliğinden alır; `.localhost` ile biten domainler bu bilgisayarda denemek içindir ve HTTP kullanır.

## Geliştirme

- `make dev`: panel `http://localhost:3000` adresinde açılır, kod değiştikçe kendini yeniler. `./surn serve` ile aynı hesabı kullanır. Durdurmak için Ctrl-C.
- `make test`: Go ve panel testleri.
- `make security`: paketlerde ve Go sürümünde bilinen güvenlik açığı var mı bakar.
- `make e2e`: derlenmiş programı gerçek Chrome ve Docker ile dener, kendi container'larını sonra siler. Ekran görüntüleri `web/test-results/` klasörüne yazılır.

Tasarım ve planlar `docs/superpowers/` altında.

## Diller

Panelin bütün metinleri `web/lang/` içinde: `tr`, `en`, `de`, `fr`, `ko`. Yeni bir dil için dosyasını ekle ve `web/lib/languages.ts` listesine yaz. Testler eksik çeviriyi söyler. Terminal komutları İngilizcedir.
