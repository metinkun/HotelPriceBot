# Raporlar ve Grafikler — Ürün Analizi ve Tasarım (Aralık 2026)

## 1. Amaç

Müşteri (acente veya otel) elindeki fiyat gözlemlerini zaman içinde ve siteler arasında görsel olarak karşılaştırabilsin;
admin aynı görünümü her müşteri için ve sistem geneli için görebilsin. "Bir otelin bir sitedeki fiyatı aylar içinde nasıl
değişti?", "Hangi site çoğunlukla en ucuz?", "Rakip otel benim otelimden ne kadar ucuz?", "Hangi oda tipi ne kadar?" sorularına
tek ekranda cevap.

## 2. Elimizdeki veri (müşteri başına)

| Kaynak | Alanlar | Grafikte ne olur |
|---|---|---|
| `searches` (anlık + planlı aramalar, sonucu JSON) | arama zamanı, kaynak (planlı/anlık), konaklama (giriş/çıkış veya +gün/gece), kişi; otel × site: lider fiyat, liste fiyatı, indirim %, müsaitlik, oda adı/pansiyon, **tüm oda teklifleri (`rooms[]`)**, site yanıt süresi, önbellek, hata | Fiyat zaman serileri (x: arama tarihi veya konaklama tarihi), site karşılaştırması, oda bazlı seriler, müsaitlik oranı, site performansı, en ucuz site dağılımı |
| `schedules` | ad, gün/saat, +gün/gece kuralı | "Planlı aramaya göre aylık değişim": aynı kuralla her hafta/gün alınan gözlemler tutarlı bir seri verir |
| `client_hotels` / `hotels` | otel listesi, OTEL türü müşteride "kendi oteli" | Filtre; otel türünde kendi otel vs rakip farkı |
| `client_daily` | gün bazında arama / planlı çalışma / API işi / site çağrısı | Kullanım grafikleri (müşteri ve admin) |
| `hotel_detail_changes`, `notifications` | gün, otel, acente, tür (yorum/puan/etkinlik/kampanya/detay) | Değişiklik aktivitesi (ileride) |
| Siteler | görünen ad, açık/kapalı | Seri etiketleri ve renkleri |

Bir "gözlem" = (arama, otel, site) üçlüsü. Tüm raporlar bu gözlem listesinden türetilir (sunucuda `internal/reports`).

## 3. Kullanıcılar ve ihtiyaçlar

- **Acente**: takip ettiği oteller için hangi site ucuz, fiyat trendi yukarı mı aşağı mı, kampanya dönemleri; planlı aramaları
  kurup haftalık grafiği izlemek. Dışa aktarma (CSV) isteyebilir.
- **Otel**: kendi oteli ile rakiplerin aynı sitedeki fiyat farkı, zaman içinde makas; hangi sitede kendi fiyatı yanlış/pahalı.
- **Admin**: müşterinin gördüğünü görmek (destek), sistem geneli kullanım ve site performansı (yanıt süresi, hata, müsaitlik),
  hangi oteller/siteler sorgulanıyor.

## 4. Ekranlar

### 4.1 Geçmiş sayfasına gömülü "Fiyat değişimi" paneli (ilk teslim)
Portal > Geçmiş'in üstünde kart. Varsayılan: listedeki ilk otel, tüm siteler, son 90 gün, kaynak = tümü, x = arama tarihi,
metrik = en uygun fiyat (konaklama toplamı). Çizgi grafik, site başına bir seri; noktaya tıklayınca o arama seçilir
(sağdaki detay açılır). Üstte 4 KPI: son fiyat, dönem min/max, değişim % (ilk→son), en ucuz site (gözlem sayısına göre).
Aynı panel admin > Müşteri detayı > Son aramalar sekmesinde.

### 4.2 Portal > "Raporlar" sayfası (menüde Takip grubu)
Üstte ortak filtre çubuğu: tarih aralığı (hazır: 30/90/180 gün/özel), kaynak (tümü/planlı/anlık/belirli plan), kişi (opsiyonel).
Sekmeler:
1. **Fiyat geçmişi** — otel + siteler (çoklu) + x ekseni (arama tarihi | konaklama tarihi) + metrik (toplam | gecelik | liste fiyatı | indirim %).
   Çizgi grafik + gözlem tablosu (tarih, site, konaklama, gece, fiyat, liste, indirim, müsait, oda) + CSV.
2. **Site karşılaştırma** — bir otel; dönemdeki *son* gözlemde site bazında fiyat (çubuk, en ucuz vurgulu) + dönem boyunca
   "en ucuz site" sıklığı (yatay çubuk, %) + site başına ortalama fiyat ve ortalama indirim tablosu.
3. **Otel karşılaştırma** — birden fazla otel, tek site (veya "sitelerin en ucuzu"); otel başına seri. OTEL türünde kendi
   otel kalın çizgi, rakiplerle fark tablosu.
4. **Oda fiyatları** — otel + site; oda/pansiyon başına seri (rooms[] gözlemlerinden) + son gözlemdeki oda listesi.
5. **Müsaitlik ve site performansı** — site başına müsaitlik oranı (%), ortalama yanıt süresi (ms), hata sayısı, gözlem
   sayısı; günlük arama/planlı çalışma kullanım çubukları.
6. **Özet** — dönem KPI'ları: gözlem sayısı, otel/site sayısı, ortalama indirim, en ucuz site, en çok düşen/yükselen otel.

### 4.3 Admin > "Raporlar"
Müşteri seçici + 4.2'deki sekmeler (admin uçları `clientId` ile) + **Sistem** sekmesi: tüm müşterilerde gün bazında
arama/site çağrısı (müşteriye göre yığılmış çubuk), site performansı (tüm gözlemler), en çok sorgulanan oteller/siteler.

## 5. Grafik ve UI/UX kuralları
- Tek grafik kütüphanesi: `ui-kit/src/Chart.jsx` (bağımlılıksız SVG; çizgi, çubuk, yatay çubuk; tooltip, lejant, boş durum,
  yükleniyor iskeleti). Açık/koyu temada tema renkleriyle; site başına sabit renk (`chartColor(name)`), aynı site her grafikte aynı renk.
- Eksenler: tarih kısa (gg Ay), fiyat `₺` binlik ayraçlı; y ekseni 0'dan başlamaz (fiyat farkları görünsün), ama tooltip'te mutlak değer.
- Her seri için gözlem noktası; müsait olmayan gözlem içi boş nokta; hata/eksik gözlem boşluk (çizgi kesilir).
- Seri sayısı > 8 olursa lejantta "diğer" katlanır; mobilde grafik yatay kaydırılmaz, yükseklik 220px, filtreler alt alta.
- Varsayılanlar her zaman anlamlı bir grafik üretmeli (ilk otel, tüm siteler, 90 gün); veri yoksa "Bu aralıkta gözlem yok;
  planlı arama kurun" boş durumu + Planlı Aramalar'a kısayol.
- Tıklanabilirlik: noktadan aramaya, çubuktan site/otel detayına.
- Erişilebilirlik: renk + şekil (müsait değil = içi boş), tooltip metni, lejant tıklanınca seri gizle/göster.

## 6. API (müşteri portalı; admin aynısı `/api/admin/reports/*?clientId=`)
- `GET /api/portal/reports/filters` → oteller, siteler (etiket), planlı aramalar, veri aralığı.
- `GET /api/portal/reports/price-history?hotelId&providers&from&to&source&scheduleId&axis=searched|checkin&metric=total|nightly|list|discount`
- `GET /api/portal/reports/compare?hotelId&from&to&source` → son gözlem + en ucuz sıklığı + ortalamalar.
- `GET /api/portal/reports/hotels?hotelIds&provider=min|<site>&from&to&source` → otel başına seri.
- `GET /api/portal/reports/rooms?hotelId&provider&from&to&source` → oda/pansiyon serileri.
- `GET /api/portal/reports/sites?from&to&source` → site performansı + müsaitlik.
- `GET /api/portal/reports/usage?from&to` → günlük kullanım.
- `GET /api/portal/reports/summary?from&to&source` → KPI'lar.
- Admin ek: `GET /api/admin/reports/system?from&to` → müşteri bazlı kullanım, site performansı, en çok sorgulananlar.

## 7. Kapsam dışı / sonraki adımlar
Rapor e-postası, PDF, fiyat uyarıları (eşik), kampanya tespiti, değişiklik aktivitesi grafikleri.
