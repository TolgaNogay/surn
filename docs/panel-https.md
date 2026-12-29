# Paneli HTTPS üzerinden açma

Yeni kurulumlarda alan adı verilmezse panel yalnızca `127.0.0.1:8000` üzerinde dinler. `SURN_URL=https://panel.example.com` verildiğinde panel public `0.0.0.0:8000` adresine açılmaz; Linux'ta Docker bridge gateway'ine bağlanır ve Surn Caddy'si panel alan adını otomatik olarak panele yönlendirir. Böylece panel yalnızca HTTPS alan adı üzerinden yayınlanır; ayrıca `panel-proxy` veya `socat` gerekmez.

## Alan adıyla erişim

Alan adını sunucuya yönlendir. Aşağıdaki [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy) örneği sunucunun ağ alanında çalışan bir Caddy içindir. Surn'un uygulama yönlendiricisi 80 ve 443 portlarını kullanıyorsa ikinci bir Caddy başlatma. Mevcut ön proxy ile port paylaşımını önce planla. Ayrı bir Docker ağındaki Caddy'nin localhost adresi kendi konteynerine aittir.

```caddyfile
panel.example.com {
    reverse_proxy 172.17.0.1:8000
}
```

Yeni kurulumda betiğe `SURN_URL=https://panel.example.com` ver. Mevcut systemd kurulumunda önce SSH tünelini doğrula. Ardından `sudo systemctl edit surn` ile aşağıdaki değerleri tanımla ve `sudo systemctl restart surn` çalıştır.

```ini
[Service]
Environment=SURN_ADDR=127.0.0.1:8000
Environment=SURN_URL=https://panel.example.com
Environment=SURN_TRUSTED_PROXIES=127.0.0.1
```

## Erişim kontrolü

- `ss -ltn` çıktısında panel portunun public `0.0.0.0` veya `[::]` üzerinde dinlemediğini kontrol et. Docker bridge gateway'i (`172.17.0.1`) kurulumdan sunucuya göre değişebilir; özel port seçtiysen örneklerdeki 8000 değerini değiştir.
- [UFW](https://documentation.ubuntu.com/server/how-to/security/firewalls/) etkinse `sudo ufw status numbered` ile mevcut kuralları incele. SSH farklı bir portta çalışıyorsa ve panel portu yalnızca Surn'a aitse `sudo ufw insert 1 deny in 8000/tcp` ile dış erişimi engelle. SSH erişimini doğrulamadan güvenlik duvarını etkinleştirme. Bulut güvenlik grubunda da panel portunu kapat.
- HTTPS üzerinden giriş yap. Oturum çerezinde Secure, HttpOnly ve SameSite=Lax değerlerini kontrol et.
- Dozzle ve Netdata arayüzlerine paneldeki bağlantıdan eriş. Özel eklentilerde `9001:9001` gibi eşlemeler yalnızca yerelde yayınlanır. Mevcut konteynerlerin portları kendiliğinden değişmez. Genel IP içeren eski eşlemeleri yerel biçime dönüştürüp ilgili konteyneri yeniden oluştur.
