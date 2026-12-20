# Kloudera

Kendi sunucunda çalışan deploy paneli. Şu an ilk aşamada: kayıt, giriş ve boş ana ekran var. Proje ekleme ve deploy bir sonraki aşamada geliyor.

## Çalıştırma

Go 1.26.12+ ve Node 24+ gerekir. Node yalnızca derlerken kullanılır.

```
make build
./kloudera serve
```

Linux'ta varsayılan veri klasörü root yetkisi ister: `sudo` ile çalıştır veya `KLOUDERA_DATA_DIR` ver.

Terminalde çıkan linki aç ve admin hesabını oluştur. İlk kayıttan sonra kayıt kapanır. Linki kaybedersen `./kloudera setup-link` tekrar gösterir.

Şifreni unutursan: `./kloudera reset-password`

| Ayar | Varsayılan |
|---|---|
| `KLOUDERA_ADDR` | `127.0.0.1:8000`, yalnızca bu bilgisayardan erişilir |
| `KLOUDERA_URL` | Linklerde gösterilecek panel adresi, boşsa dinlenen adresten üretilir |
| `KLOUDERA_DATA_DIR` | Linux'ta `/var/lib/kloudera`, macOS'ta `~/.kloudera` |

Panel şimdilik HTTP ile çalışır, internete açma. HTTPS, domain desteğiyle birlikte gelecek.

## Geliştirme

- `make dev`: panel `http://localhost:3000` adresinde açılır, kod değiştikçe kendini yeniler. `./kloudera serve` ile aynı hesabı kullanır. Durdurmak için Ctrl-C.
- `make test`: Go ve panel testleri.
- `make security`: paketlerde ve Go sürümünde bilinen güvenlik açığı var mı bakar.
- `make e2e`: derlenmiş programı gerçek Chrome ile dener. Ekran görüntüleri `web/test-results/` klasörüne yazılır.

Tasarım ve planlar `docs/superpowers/` altında.
