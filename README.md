# Ev Isıtma – MQTT izleme v0.3

`index.html` CC1101 v3.12 /app görünümünün salt okunur MQTT uyarlamasıdır. `ble_legacy.html` önceki doğrudan BLE sayfasının değiştirilmemiş arşividir.

## Bağlantı
- Mevcut EMQX WSS brokerı, MQTT 3.1.1.
- Açılışta yalnızca MQTT şifresi sorulur. Kullanıcı adı `termometre_aile` olarak sabittir; bu hesabın EMQX üzerinde oluşturulması ve yalnızca aşağıda belirtilen iki durum konusuna abone olma izni verilmesi gerekir.
- Şifre GitHub kaynaklarına yazılmaz. Başarılı MQTT bağlantısı ve konu aboneliğinden sonra tarayıcının `localStorage` alanına kaydedilir; sonraki ziyaretlerde 3 saniyelik bekleme sonunda otomatik bağlantı kurulur. Bu bekleme sırasında kayıtlı şifre unutulabilir veya Bağlan düğmesi ile hemen bağlantı başlatılabilir. Ortak cihazlarda **Kayıtlı şifreyi unut** kullanılmalıdır. Tarayıcı depolaması engellenirse yeniden şifre girilmesi gerekebilir.
- GitHub Pages arayüzü statiktir; gerçek erişim denetimi broker hesabı ve MQTT konu izinleriyle sağlanır. Tarayıcıda saklanan şifre şifrelenmiş değildir.
- C3 ve WOL firmware değişiklikleri bu web sürümünde yoktur. WOL telemetri yayını hazır olana kadar canlı değerler gösterilmez.
- Mod, RF, hedef ve program değiştirme işlemi yoktur. UI hiçbir MQTT komutu yayınlamaz.
- Sıcaklık grafiği yalnızca sayfa açıkken alınan geçerli örnekleri (en çok son iki saat) içerir; S3'ün flash geçmişi değildir.
- RF TX durumu röle/kombi geri bildirimi değildir.

## WOL → MQTT veri sözleşmesi (v1)
WOL, yerel CC1101 GET /api/pilot/status (192.168.1.222) yanıtından 5 saniyede bir telemetri üretir. MQTT mesajının JSON `observed_at` alanı gerçek UTC Unix saniyesi olmalıdır. Bu arayüz cihazdan kontrol komutu beklemez.

`ev/termometre/gateway/status`:

    {"schema":1,"online":true,"observed_at":1798200000}

Çevrimdışı LWT: `{"schema":1,"online":false}`. Çevrimiçi heartbeat 5 saniyede bir yayınlanır.

`ev/termometre/cc1101/status`:

    {"schema":1,"observed_at":1798200000,"c3_reachable":true,"status":{"fw":"v3.12","mode":"LEGACY","rooms":[...]}}

`status`, mevcut CC1101 /api/pilot/status JSON içeriğidir. Üç oda dizisi gerekir. Program ve ayrıntılı tanılama alanları korunabilir; sayfa durum değişikliklerini görüntüler, komut vermez. Başarısız HTTP sorgusunda eski sıcaklıkları yeniden zaman damgalamayın; `c3_reachable:false` ve geçerli `observed_at` ile yayınlayın. Retain olarak alınan veri kendi başına çevrimiçi olmayı doğrulamaz. 20 saniyeyi geçen telemetri ve 130 saniyeyi geçen BLE örneği güncel kabul edilmez. WOL bağlantı guard, Pushover ve LEGACY geçişleri ayrı firmware aşamasıdır; bu web sürümü bunları uygulamaz.

