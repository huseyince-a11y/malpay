# Finansal Kontrol Paneli

120 (alıcılar) ve 320 (satıcılar) hesap dökümlerinden açık alacak, borç, gecikme ve Makul Açı hesaplayan tarayıcı uygulaması.

## Kullanım

`dashboard_v7.html` dosyasını çift tıklayarak açın, **Veri** sekmesinden Excel dökümlerini yükleyin. `css` ve `js` klasörleri dosyanın yanında durmalıdır. Excel okuma ve grafik kitaplıkları internetten indirilir; yüklediğiniz veriler bilgisayarınızdan çıkmaz, tarayıcıda saklanır.

## Dosyalar

| Dosya | Görevi |
|---|---|
| `js/hesap.js` | Tüm hesaplar: FIFO, vade, gecikme maliyeti, CEI, Makul Açı |
| `js/excel.js` | Muavin ve yevmiye dökümlerini okuma |
| `js/cizim.js` | Göstergeler, risk haritası, grafikler |
| `js/ekran.js` | Sekmelerin içeriği |
| `js/uygulama.js` | Veri saklama, dosya yükleme, düğmeler, Excel raporu |
| `test/hesap.test.js` | Hesap ve dosya okuma testleri |

Testler: `node --test` (Node.js 18 veya üstü).

## Hesap kuralları

- Ödemeler en eski faturadan başlayarak kapatılır (FIFO).
- Muavinde yazılmayan önceki dönem devri, ilk satırın bakiyesinden bulunur. Devir bakiyeye girer, o ayın satışı sayılmaz.
- Ödenmemiş gün makaledeki gibi ay ay hesaplanır: önceki aydan kalan alacak o ayın satışına eklenir. Makul Açı ise son üç ayın toplamını kullanır.
- Avans bakiyeleri net duruma ve müşteri metriklerine katılmaz.
- Gecikmeler, sağ üstteki hesap tarihine göre bulunur.
