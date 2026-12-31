# Ev Isıtma – MQTT izleme v0.8

`index.html` CC1101 v3.12 /app görünümünün salt okunur MQTT uyarlamasıdır. v0.4 mevcut arayüzü koruyarak dört BLE termometresini ayrı bir ID1–ID4 ölçüm bölümünde gösterir; oda eşlemesi varsayılmaz. `ble_legacy.html` önceki doğrudan BLE sayfasının değiştirilmemiş arşividir.

## Bağlantı
- Mevcut EMQX WSS brokerı, MQTT 3.1.1.
- Açılışta yalnızca MQTT şifresi sorulur. Kullanıcı adı `termometre_aile` olarak sabittir; bu hesabın EMQX üzerinde oluşturulması ve yalnızca aşağıda belirtilen iki durum konusuna abone olma ve yalnız telemetri istek konusuna yayın izni verilmesi gerekir.
- Şifre GitHub kaynaklarına yazılmaz. Başarılı MQTT bağlantısı ve konu aboneliğinden sonra tarayıcının `localStorage` alanına kaydedilir; sonraki ziyaretlerde 3 saniyelik bekleme sonunda otomatik bağlantı kurulur. Bu bekleme sırasında kayıtlı şifre unutulabilir veya Bağlan düğmesi ile hemen bağlantı başlatılabilir. Ortak cihazlarda **Kayıtlı şifreyi unut** kullanılmalıdır. Tarayıcı depolaması engellenirse yeniden şifre girilmesi gerekebilir.
- GitHub Pages arayüzü statiktir; gerçek erişim denetimi broker hesabı ve MQTT konu izinleriyle sağlanır. Tarayıcıda saklanan şifre şifrelenmiş değildir.
- BLE termometre gösterimi WOL v1.3.14 veya uyumlu bir yayıncı gerektirir. CC1101 durum yayını gelene kadar mevcut oda kontrol/izleme kartları doğrulanmamış kalır.
- Mod, RF, hedef ve program değiştirme işlemi yoktur. UI hiçbir kontrol komutu yayınlamaz; yalnız izleme isteği gönderir.
- Sıcaklık grafiği yalnızca sayfa açıkken alınan geçerli örnekleri (en çok son iki saat) içerir; S3'ün flash geçmişi değildir.
- RF TX durumu röle/kombi geri bildirimi değildir.

## WOL → MQTT veri sözleşmesi (v1)
WOL v1.3.15, geçerli izleme isteği varken BLE Gateway ölçümlerini yaklaşık 10 saniyede bir yayınlar. Eski v1.3.14 sürümü ile 30 saniyelik sürekli yayın devam eder. Bu arayüz cihazdan kontrol komutu beklemez. CC1101 için ayrı telemetri sözleşmesi aşağıda korunmuştur.

`ev/termometre/gateway/status`:

    {"schema":1,"ts":1798200000,"source_online":true,"sensors":[{"id":1,"seen":true,"fresh":true,"temp":25.35,"rh":28.58,"battery_v":3.598,"rssi":-39,"age_s":8,"fw":"v2.4.1","target":"v2.4.1","fw_status":"match","fw_fresh":true},...]}

Gerçek mesaj tam dört benzersiz sensör ID'si içerir (1–4). `ts` UTC Unix saniyesidir. Kaynak erişilemezse, mesaj 90 saniyeyi veya ölçüm yaşı 95 saniyeyi geçerse, yahut sensör görülmemiş/geçersizse ilgili ölçümler gösterilmez. Geçerli retained mesaj "Son kayıt" olarak işaretlenir; tek başına canlı WOL bağlantısını doğrulamaz. `battery_v:null` çizgi olarak gösterilir. Eski `{"schema":1,"online":true,"observed_at":1798200000}` heartbeat ve `{"schema":1,"online":false}` LWT biçimleri geriye dönük olarak kabul edilir.

`ev/termometre/cc1101/status`:

    {"schema":1,"observed_at":1798200000,"c3_reachable":true,"status":{"fw":"v3.12","mode":"LEGACY","rooms":[...]}}

`status`, mevcut CC1101 /api/pilot/status JSON içeriğidir. Üç oda dizisi gerekir. Program ve ayrıntılı tanılama alanları korunabilir; sayfa durum değişikliklerini görüntüler, komut vermez. Başarısız HTTP sorgusunda eski sıcaklıkları yeniden zaman damgalamayın; `c3_reachable:false` ve geçerli `observed_at` ile yayınlayın. Retain olarak alınan veri kendi başına çevrimiçi olmayı doğrulamaz. 20 saniyeyi geçen telemetri ve 130 saniyeyi geçen BLE örneği güncel kabul edilmez. WOL bağlantı guard, Pushover ve LEGACY geçişleri ayrı firmware aşamasıdır; bu web sürümü bunları uygulamaz.


## İzleme oturumu (v0.5 + WOL v1.3.15)
- Başarılı MQTT giriş ve abonelikten itibaren en fazla 15 dakika (mutlak zaman); bağlantı kesilip yeniden kurulması süreyi uzatmaz. Kalan süre durum kartındadır.
- Sayfa, abonelikten hemen sonra ve her 10 saniyede, görünürlük değişiminde ve geri dönüşte `ev/termometre/telemetry/request` konusuna QoS 1, retain=false ile `view-v1:V:<unix_s>:<oturum_bitis_unix_s>` (arka planda B) yollar.
- WOL, son geçerli isteği görünür sayfa için en çok 30 saniye, arka plan için en çok 120 saniye geçerli sayar; her durumda oturum bitişine kadar. Birden çok istemcinin geçerli süreleri birleşir. WOL'un MQTT bağlantısı ve yerel HTTP okuması sürekli kalır; diğer mevcut MQTT yayınları değişmez.
- Arka plana geçiş bağlantıyı kapatmaz. Tarayıcı/işletim sistemi askıya alırsa ağ ve zamanlayıcılar durabilir; bu durumda WOL geçerlilik süresi dolunca yayını keser, sayfa süre dolmadan geri dönerse yeniden ister. MQTT keepalive 180 saniye.
- 15 dakika dolduğunda sayfa MQTT bağlantısını kapatır, otomatik yeniden bağlantıyı engeller, görüntüyü kilitler ve sekmeyi kapatmayı dener. Tarayıcı normal açılmış sekmeyi JavaScript ile kapatmaya izin vermeyebilir; bu durumda süre doldu ekranı kalır. Sayfayı yeniden açmak veya yenilemek gerekir.
- EMQX ACL: termometre_aile Publish Allow ve esp32_wol Subscribe Allow, tam konu `ev/termometre/telemetry/request`. Durum konularının mevcut izinleri korunur.


## Geçmiş veriler (v0.7 + WOL v1.3.18)
Termometreler kartındaki Geçmiş veriler düğmesi, 15 dk / 60 dk / 3 saat / 8 saat / Tümü aralıklarını seçer. Getir ile tek seferlik MQTT aktarımı başlatılır. Sıcaklık varsayılan; nem, RSSI, tahmini paket kaybı ve dört ID seçimi alınan veri üzerinde yerel çalışır. CSV indir, alınan ham satırları saklar.
- Web `ev/termometre/history/request` konusuna Publish Allow ve `ev/termometre/history/response` Subscribe Allow; WOL ters izinlere ihtiyaç duyar. Eksik arşiv izni normal canlı veri aboneliğini etkilemez.
- WOL mevcut Gateway /history.csv arşivinden parçalı ve non-retained yanıt yollar. ID, parça sırası ve son satır sayısı doğrulanır. Tam arşivde en çok 12288 kayıt; zaman bilgisi olmayan kayıtlar Tümü CSV'sinde yer alır ancak grafikte gösterilmez.
- 15 dakikalık web oturumu değişmez. Tam arşiv isteği normal canlı yerel HTTP okumalarını geçici geciktirebilir. Arşiv aktarımı MQTT kotası kullanır; yalnızca Getir düğmesiyle başlar.
- Paket kaybı gerçek geçmiş kayıp sayacı değildir; ardışık sıra numarası farkından hesaplanan tahmindir. Reset/uyumsuz sıra farkları dışlanır. 5 dk, tüm aralıkta 15 dk gruplar.

## Canlı paket kaybı (v0.8 + WOL v1.3.19)
Termometre kartları canlı MQTT içindeki loss_pct değerini gösterir: Gateway açılışından itibaren 100*missed/(received+missed). Eski veya görülmeyen sensörlerde çizgi gösterilir. Geçmiş paket kaybı ayrı dönemsel Seq tahminidir; geçmiş aralıklar ve ACL değişmez.

## Ana ekran uygulaması (PWA)
Ev Isıtma, Android Chrome ve iPhone Safari için manifest/standalone ve lacivert ev-termometre simgesi kullanır. Android: Chrome menüsündeki yükle/ana ekrana ekle seçeneği. iPhone: Safari Paylaş → Ana Ekrana Ekle, varsa Web Uygulaması Olarak Aç. Daha önce oluşturulan kısayol eski simgeyi tutarsa kaldırıp yeniden ekleyin.
Service worker yalnızca herkese açık statik uygulama kabuğunu önbelleğe alır; MQTT, şifre, geçmiş veri ve API isteklerini önbelleğe almaz. Çevrimdışı canlı veri yoktur. Mevcut 15 dakikalık izleme süresi ve bağlantı kuralları değişmez.
