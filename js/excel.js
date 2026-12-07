/*
 * Excel okuma. Tanınan düzenler:
 *   - Muavin defter:  TARİH | ... | AÇIKLAMA | BORÇ | ALACAK | BAKİYE | B/A
 *   - Yevmiye dökümü: Yevmiye Tarih | ... | Hesap Kod | Hesap Ad | Borç | Alacak | Açıklama
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./hesap.js'));
  else root.Excel = factory(root.Hesap);
})(typeof self !== 'undefined' ? self : this, function (H) {
  'use strict';

  const dolu = v => v !== null && v !== undefined && String(v).trim() !== '';

  function sutunlariBul(satir) {
    const b = Array.from(satir || [], v => H.sadelestir(v).replace(/[^A-Z0-9]/g, ''));
    const bul = kosul => b.findIndex(kosul);
    return {
      tarih: bul(x => /TARIH(I)?$/.test(x)),
      borc: bul(x => x.includes('BORC') && !x.includes('BAKIYE')),
      alacak: bul(x => x.includes('ALACAK') && !x.includes('BAKIYE')),
      aciklama: bul(x => x.includes('ACIKLAMA') || x.includes('IZAH')),
      bakiye: bul(x => x === 'BAKIYE'),
      yon: bul(x => x === 'BA'),
      kod: bul(x => x === 'HESAPKOD' || x === 'HESAPKODU'),
      ad: bul(x => x === 'HESAPAD' || x === 'HESAPADI')
    };
  }

  // Bakiyeyi "borç eksi alacak" işaretiyle verir; B/A bilgisi yoksa yönü bilinemeyeceği için null.
  function bakiyeOku(satir, s) {
    if (s.bakiye < 0 || s.yon < 0 || !/\d/.test(String(satir[s.bakiye] ?? ''))) return null;
    const yon = H.sadelestir(satir[s.yon])[0];
    const tutar = Math.abs(H.parseMoney(satir[s.bakiye]));
    return yon === 'B' ? tutar : yon === 'A' ? -tutar : tutar === 0 ? 0 : null;
  }

  function hesapKodu(rows, hIdx, s) {
    if (s.kod >= 0) return String(rows.slice(hIdx + 1).find(r => dolu(r[s.kod]))?.[s.kod] ?? '');
    for (const r of rows.slice(0, hIdx)) {
      const kod = r.find(c => /^(120|320)(\.|$)/.test(String(c ?? '').trim()));
      if (kod) return String(kod).trim();
    }
    return '';
  }

  function unvan(rows, hIdx, s) {
    if (s.ad >= 0) return String(rows.slice(hIdx + 1).find(r => dolu(r[s.ad]))?.[s.ad] ?? '').trim();
    const r = rows.slice(0, hIdx).find(r => /^(ALT HESAP|HESAP|FIRMA)\b.*:$/.test(H.sadelestir(r[0])) && dolu(r[2]));
    return r ? String(r[2]).trim() : '';
  }

  // Bir sayfanın satır dizisini firmaya çevirir. Okunamıyorsa { hata } döner.
  function sayfaOku(rows, bugun) {
    const hIdx = rows.findIndex(r => {
      const s = sutunlariBul(r);
      return s.tarih >= 0 && s.borc >= 0 && s.alacak >= 0;
    });
    if (hIdx < 0) return { hata: 'Tarih, Borç ve Alacak başlıkları bulunamadı' };
    const s = sutunlariBul(rows[hIdx]);

    const txs = [], supheli = [];
    let okunan = 0, ilkDevir = null, oncekiBakiye = null, zincirSaglam = true, reported = null;

    rows.slice(hIdx + 1).forEach((r, i) => {
      if (!r || !r.some(dolu)) return;
      const bakiye = bakiyeOku(r, s);
      if (bakiye !== null) reported = bakiye;
      // Tarihsiz satırlar ayraç ya da alt toplamdır; hareket değildir.
      if (!dolu(r[s.tarih])) return;
      okunan++;

      let b = H.parseMoney(r[s.borc]), a = H.parseMoney(r[s.alacak]);
      // Eksi yazılmış tutar ters kayıttır: karşı tarafa artı olarak geçer.
      if (b < 0) { a -= b; b = 0; }
      if (a < 0) { b -= a; a = 0; }

      if (bakiye !== null) {
        if (oncekiBakiye === null) ilkDevir = bakiye - (b - a);
        else if (Math.abs(oncekiBakiye + b - a - bakiye) > 0.05) zincirSaglam = false;
        oncekiBakiye = bakiye;
      }

      const t = H.tarihKontrol(r[s.tarih], bugun);
      if (!t.gecerli) { supheli.push({ satir: hIdx + i + 2, neden: t.neden, tutar: b || a }); return; }
      if (!b && !a) return;
      const desc = s.aciklama >= 0 && dolu(r[s.aciklama]) ? String(r[s.aciklama]).trim() : '';
      txs.push({ d: t.d, b, a, desc, ...(H.devirMi(desc) && { isOpening: true }) });
    });

    if (!txs.length) return { hata: 'Geçerli hareket satırı yok' };

    // Muavin dökümü önceki dönemin devrini hareket olarak yazmaz; devir ilk satırın bakiyesinden çıkar.
    if (zincirSaglam && ilkDevir !== null && Math.abs(ilkDevir) > 0.05) {
      const ilkGun = new Date(Math.min(...txs.map(t => +t.d)));
      const tutar = Math.round(Math.abs(ilkDevir) * 100) / 100;
      txs.unshift({
        d: ilkGun, b: ilkDevir > 0 ? tutar : 0, a: ilkDevir < 0 ? tutar : 0,
        desc: 'Önceki dönemden devir', isOpening: true, inferred: true
      });
    }

    const kod = hesapKodu(rows, hIdx, s);
    return {
      firma: { fullName: unvan(rows, hIdx, s), txs, reported },
      tip: kod.startsWith('120') ? 'alacak' : kod.startsWith('320') ? 'borc' : null,
      okunan, supheli
    };
  }

  // Çok sayfalı kitapta her sayfa ayrı firmadır ve adını sayfadan alır.
  function kitapOku(arrayBuffer, dosyaAdi, XLSX, bugun) {
    const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: false, nodim: true });
    const taban = dosyaAdi.replace(/\.(xlsx|xls)$/i, '');
    const sayfalar = wb.SheetNames.map(ad => ({
      ad, ...sayfaOku(XLSX.utils.sheet_to_json(wb.Sheets[ad], { header: 1, raw: true, defval: null }), bugun)
    }));
    const firmaSayisi = sayfalar.filter(x => x.firma).length;
    for (const x of sayfalar) {
      if (!x.firma) continue;
      x.firma.name = firmaSayisi > 1 ? x.ad.replace(/_/g, ' ').trim() : taban;
      x.firma.fullName = x.firma.fullName || x.firma.name;
    }
    return sayfalar;
  }

  return { sutunlariBul, sayfaOku, kitapOku };
});
