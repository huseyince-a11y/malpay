/*
 * Hesap motoru. Ekrana (DOM) dokunmaz; aynı dosya tarayıcıda ve testlerde çalışır.
 *
 * Taraf ("tip"):  'alacak' = alıcılar, 120 hesabı   |   'borc' = satıcılar, 320 hesabı
 * Hareket:        { d: Date, b: borç, a: alacak, desc, isOpening?, inferred?, manual? }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Hesap = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GUN_MS = 86400000;
  const KURUS = 0.01;
  // Kuruş yuvarlamaları yüzünden bir liraya kadar fark uyumsuzluk sayılmaz.
  const MUTABAKAT_TOLERANSI = 1;

  const VARSAYILAN_KURAL = { vade: 30, kar: 10 };
  const HEDEF = { vade: 60, kar: 10, cei: 90 };

  /* ---------- Para, tarih, metin ---------- */

  function parseMoney(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    let s = String(value ?? '').trim();
    if (!s) return 0;

    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    if (/-$/.test(s)) { negative = true; s = s.slice(0, -1); }
    s = s.replace(/[^\d,.\-+]/g, '');
    if (s.startsWith('-')) { negative = true; s = s.slice(1); }
    s = s.replace(/[-+]/g, '');
    if (!/\d/.test(s)) return 0;

    const comma = s.lastIndexOf(',');
    const dot = s.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) {
      const ondalik = comma > dot ? ',' : '.';
      const binlik = ondalik === ',' ? '.' : ',';
      s = s.split(binlik).join('').replace(ondalik, '.');
    } else if (comma >= 0 || dot >= 0) {
      // Tek tür ayraç varsa: sonda 1-2 hane ondalık, 3 hane binlik demektir (1.234 = bin iki yüz otuz dört).
      const parts = s.split(comma >= 0 ? ',' : '.');
      const last = parts.pop();
      s = last.length <= 2 ? parts.join('') + '.' + last : parts.join('') + last;
    }
    const n = Number(s);
    if (!Number.isFinite(n)) return 0;
    return negative ? -n : n;
  }

  function parseDate(v) {
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : gunBasi(v);
    if (typeof v === 'number') {
      if (!Number.isFinite(v) || v <= 0) return null;
      // Excel seri numarası saat dilimi taşımaz; UTC olarak açıp yerel güne çevirmek gün kaymasını önler.
      const u = new Date(Math.floor(v - 25569) * GUN_MS);
      return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
    }
    const p = String(v ?? '').trim().split(/[\sT]/)[0].split(/[.,/-]/);
    if (p.length !== 3 || !p.every(x => /^\d+$/.test(x))) return null;
    let [g, a, y] = p.map(Number);
    if (p[0].length === 4) [g, y] = [y, g];
    if (y < 100) y += 2000;
    const d = new Date(y, a - 1, g);
    return d.getFullYear() === y && d.getMonth() === a - 1 && d.getDate() === g ? d : null;
  }

  function tarihKontrol(v, bugun = new Date()) {
    const d = parseDate(v);
    if (!d) return { gecerli: false, neden: 'tarih okunamadı (' + String(v) + ')' };
    const ust = bugun.getFullYear() + 2;
    if (d.getFullYear() < 2000) return { gecerli: false, neden: 'tarih 2000 yılından önce' };
    if (d.getFullYear() > ust) return { gecerli: false, neden: 'tarih ' + ust + ' yılından sonra' };
    return { gecerli: true, d };
  }

  const gunBasi = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const gunEkle = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const gunFarki = (d, ref) => Math.round((gunBasi(d) - gunBasi(ref)) / GUN_MS);
  const ayAnahtari = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const topla = (arr, f) => arr.reduce((s, x) => s + f(x), 0);

  function sadelestir(v) {
    return String(v ?? '').trim().toLocaleUpperCase('tr-TR')
      .replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G')
      .replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C');
  }

  // Kelime sınırı şart: "NAKLİYE", "BAKLİYAT" ya da "BAKİYE ÖDEMESİ" devir kaydı değildir.
  const devirMi = desc =>
    /\b(ACILIS|DEVIR|DEVREDEN|DONEM BASI|NAKLI YEKUN)\b/.test(sadelestir(desc));

  /* ---------- Gecikme maliyeti ---------- */

  // Healthcare Financial Management tablosu: gecikme günü -> alacağın yüzdesi.
  const HFM = [[0, 0], [30, 1.82], [60, 10.29], [90, 19.74], [120, 30.71]];

  function hfmYuzde(gun) {
    if (gun <= 0) return 0;
    for (let i = 1; i < HFM.length; i++) {
      const [g0, p0] = HFM[i - 1], [g1, p1] = HFM[i];
      if (gun <= g1) return p0 + (p1 - p0) * (gun - g0) / (g1 - g0);
    }
    // Tablo 120 günde biter; sonrası varsayımdır.
    return 30.71 + (gun - 120) * 0.10;
  }

  function maliyetYuzde(gun, ayar) {
    if (gun <= 0) return 0;
    return ayar.costModel === 'annual' ? ayar.annualRate / 365 * gun : hfmYuzde(gun);
  }

  /* ---------- Ayarlar ---------- */

  function ayarlariDuzelt(s) {
    s = s || {};
    const e = s.makulEsikler || {};
    const esikGecerli = e.kritik > 0 && e.kritik < e.risk && e.risk < e.izleme && e.izleme <= 90;
    const sayi = v => (Number.isFinite(v) && v >= 0 ? v : null);
    return {
      ceiBaslangic: sayi(s.ceiBaslangic),
      ceiDonemSonuCari: sayi(s.ceiDonemSonuCari),
      makulEsikler: esikGecerli
        ? { kritik: e.kritik, risk: e.risk, izleme: e.izleme }
        : { kritik: 30, risk: 45, izleme: 60 },
      costModel: s.costModel === 'annual' ? 'annual' : 'hfm',
      annualRate: sayi(s.annualRate) ?? 0,
      includeOpeningRows: s.includeOpeningRows !== false,
      asOf: /^\d{4}-\d{2}-\d{2}$/.test(s.asOf || '') ? s.asOf : null
    };
  }

  function kuraliDuzelt(k) {
    return {
      vade: Number.isFinite(k?.vade) && k.vade >= 0 ? Math.round(k.vade) : VARSAYILAN_KURAL.vade,
      kar: Number.isFinite(k?.kar) && k.kar >= 0 ? k.kar : VARSAYILAN_KURAL.kar
    };
  }

  /* ---------- Firma hesabı ---------- */

  const faturaTutari = (t, tip) => (tip === 'borc' ? t.a : t.b);
  const odemeTutari = (t, tip) => (tip === 'borc' ? t.b : t.a);

  // Ödemeler en eski faturadan başlayarak kapatılır. Kalan açık faturaları döndürür.
  function fifo(txs, tip) {
    const faturalar = txs
      .filter(t => faturaTutari(t, tip) > KURUS)
      .map(t => ({ d: t.d, tutar: faturaTutari(t, tip), rem: faturaTutari(t, tip), desc: t.desc, isOpening: !!t.isOpening }))
      .sort((x, y) => x.d - y.d);
    let odeme = topla(txs, t => Math.max(odemeTutari(t, tip), 0));
    for (const f of faturalar) {
      const kapanan = Math.min(f.rem, odeme);
      f.rem -= kapanan;
      odeme -= kapanan;
      if (odeme <= 0) break;
    }
    return faturalar.filter(f => f.rem > KURUS);
  }

  function firmaHesapla(firma, tip, kural, ayar, tarih) {
    const { vade, kar } = kuraliDuzelt(kural);
    const yon = tip === 'borc' ? -1 : 1;
    const net = txs => yon * topla(txs, t => t.b - t.a);

    const ileriTarihli = firma.txs.filter(t => t.d > tarih);
    const txs = firma.txs.filter(t => t.d <= tarih && (ayar.includeOpeningRows || !t.isOpening));

    const bakiye = net(txs);
    const open = fifo(txs, tip);
    for (const f of open) {
      f.vd = gunEkle(f.d, vade);
      f.gf = gunFarki(f.vd, tarih);
      f.gecikme = Math.max(-f.gf, 0);
      f.maliyetPct = tip === 'alacak' ? maliyetYuzde(f.gecikme, ayar) : 0;
      f.finansalMaliyet = f.rem * f.maliyetPct / 100;
      f.beklenenKar = tip === 'alacak' ? f.rem * kar / 100 : 0;
      f.netDurum = f.beklenenKar - f.finansalMaliyet;
    }

    // Devir, o ayın satışı ya da tahsilatı değildir; aylık toplamlara girerse oranları bozar.
    const inv_m = {}, pay_m = {};
    for (const t of txs) {
      if (t.isOpening) continue;
      const m = ayAnahtari(t.d);
      const f = faturaTutari(t, tip), o = odemeTutari(t, tip);
      if (f > 0) inv_m[m] = (inv_m[m] || 0) + f;
      if (o > 0) pay_m[m] = (pay_m[m] || 0) + o;
    }

    // Muavindeki son bakiye, dosyadan gelen hareketlerin tamamıyla karşılaştırılır (elle eklenenler hariç).
    const hareketNeti = net(firma.txs.filter(t => !t.manual));
    const reported = Number.isFinite(firma.reported) ? yon * firma.reported : null;
    const fark = reported === null ? null : reported - hareketNeti;

    const secTopla = kosul => topla(open.filter(kosul), f => f.rem);
    const tarihler = firma.txs.map(t => +t.d);
    const faturaToplam = topla(Object.values(inv_m), v => v);
    const odemeToplam = topla(Object.values(pay_m), v => v);
    const devir = net(txs.filter(t => t.isOpening));
    const tahsilEdilebilir = faturaToplam + Math.max(devir, 0);

    return {
      id: firma.id, name: firma.name, fullName: firma.fullName, tip, vade, kar, open,
      total: topla(open, f => f.rem),
      gec: secTopla(f => f.gf < 0),
      yak: secTopla(f => f.gf >= 0 && f.gf <= 7),
      nor: secTopla(f => f.gf > 7),
      maxGecikme: Math.max(0, ...open.map(f => f.gecikme)),
      bakiye,
      avans: bakiye < -MUTABAKAT_TOLERANSI ? -bakiye : 0,
      devir, devirHesaplandi: txs.some(t => t.inferred),
      inv_m, pay_m, faturaToplam, odemeToplam,
      odemeOrani: tahsilEdilebilir > 0 ? odemeToplam / tahsilEdilebilir : null,
      finansalMaliyet: topla(open, f => f.finansalMaliyet),
      beklenenKar: topla(open, f => f.beklenenKar),
      netDurum: topla(open, f => f.netDurum),
      ileriTarihli: ileriTarihli.length,
      sonHareket: tarihler.length ? new Date(Math.max(...tarihler)) : null,
      mutabakat: {
        reported, hareketNeti, fark,
        uyumlu: fark === null ? null : Math.abs(fark) <= MUTABAKAT_TOLERANSI
      }
    };
  }

  /* ---------- Genel metrikler ---------- */

  const ceiHesapla = (BA, AKS, TASE, CASE) => {
    const payda = BA + AKS - CASE;
    return payda > 0 ? (BA + AKS - TASE) / payda * 100 : null;
  };
  const ceiTutarli = (BA, AKS, TASE, CASE) =>
    BA >= 0 && CASE >= 0 && CASE <= TASE && TASE <= BA + AKS && BA + AKS - CASE > 0;

  // Makaledeki yöntem: önceki aydan sarkan tutar ayın satışına eklenir, tahsilat bu toplama oranlanır.
  function odenmemisGunler(aylar, devreden) {
    return aylar.map(m => {
      const taban = devreden + m.satis;
      const oran = taban > 0 ? Math.min(Math.max(m.tahsilat / taban, 0), 1) : 1;
      const sonuc = { ...m, devreden, odenmemis: m.gun - oran * m.gun, kalan: taban - m.tahsilat };
      devreden = sonuc.kalan;
      return sonuc;
    });
  }

  function metrikler(alicilar, ayar) {
    // Avans bakiyeli (bize borcu olmayan) müşteriler alacak performansına dahil edilmez.
    const ar = alicilar.filter(r => !r.avans);
    const haric = alicilar.filter(r => r.avans).map(r => r.name);
    const aylar = [...new Set(ar.flatMap(r => [...Object.keys(r.inv_m), ...Object.keys(r.pay_m)]))].sort().slice(-3);
    if (!aylar.length) return { var: false, haric };

    const ayGun = m => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
    const gun = topla(aylar, ayGun);
    const fatura = topla(aylar, m => topla(ar, r => r.inv_m[m] || 0));
    const tahsilat = topla(aylar, m => topla(ar, r => r.pay_m[m] || 0));

    const TASE = topla(ar, r => r.total);
    const gunler = odenmemisGunler(aylar.map(m => ({
      ay: m, gun: ayGun(m), satis: topla(ar, r => r.inv_m[m] || 0), tahsilat: topla(ar, r => r.pay_m[m] || 0)
    })), TASE - fatura + tahsilat);
    const manuel = ayar.ceiBaslangic !== null && ayar.ceiDonemSonuCari !== null;
    const BA = manuel ? ayar.ceiBaslangic : Math.max(TASE - fatura + tahsilat, 0);
    const CASE = manuel ? ayar.ceiDonemSonuCari : topla(ar, r => r.yak + r.nor);
    const ceiHam = ceiHesapla(BA, fatura, TASE, CASE);
    const ceiGecerli = ceiHam !== null && (!manuel || ceiTutarli(BA, fatura, TASE, CASE));

    const ortAlacak = (BA + TASE) / 2;
    const devirHizi = ortAlacak > 0 ? fatura * 12 / aylar.length / ortAlacak : null;
    const maliyet = topla(ar, r => r.finansalMaliyet);
    const kar = topla(ar, r => r.beklenenKar);

    return {
      var: true, haric, aylar, gun, fatura, tahsilat,
      odenmemisAylar: gunler,
      odenmemisGun: gunler[gunler.length - 1].odenmemis,
      // Aylık değer 31 günü geçemez; Makul Açı uzun gecikmeyi görebilsin diye dönemin tamamını kullanır.
      donemOdenmemisGun: fatura > 0 ? Math.max(gun - tahsilat / fatura * gun, 0) : null,
      BA, AKS: fatura, TASE, CASE,
      cei: ceiGecerli ? Math.min(Math.max(ceiHam, 0), 100) : null,
      ceiManuel: manuel, ceiGecerli,
      devirHizi, tahsilSuresi: devirHizi > 0 ? 365 / devirHizi : null,
      maliyet, kar, erozyon: kar > 0 ? maliyet / kar * 100 : null
    };
  }

  // Makul Açı = arctan(kâr marjı x 10 / etkin vade). Kârlı ve kısa vadeli satışta açı büyür.
  const aci = (kar, vade) => Math.atan2(kar * 10, vade) * 180 / Math.PI;

  function makulAci(alicilar, m, ayar) {
    const ar = alicilar.filter(r => !r.avans && r.total > 0);
    const agirlik = topla(ar, r => r.total);
    if (!agirlik) return null;
    const vade = topla(ar, r => r.vade * r.total) / agirlik;
    const kar = topla(ar, r => r.kar * r.total) / agirlik;
    const deger = aci(kar, Math.max(vade, m.donemOdenmemisGun || 0));
    const e = ayar.makulEsikler;
    const bolge = deger >= e.izleme ? 'guvenli' : deger >= e.risk ? 'izleme' : deger >= e.kritik ? 'risk' : 'kritik';
    return { deger, referans: aci(kar, vade), vade, kar, bolge };
  }

  const YAS_DILIMLERI = [
    { ad: 'Vadesi gelmedi', min: -Infinity, max: 0 },
    { ad: '1–30 gün', min: 1, max: 30 },
    { ad: '31–60 gün', min: 31, max: 60 },
    { ad: '61–90 gün', min: 61, max: 90 },
    { ad: '90+ gün', min: 91, max: Infinity }
  ];
  const yaslandir = firmalar => YAS_DILIMLERI.map(y =>
    topla(firmalar, r => topla(r.open.filter(f => f.gecikme >= y.min && f.gecikme <= y.max), f => f.rem)));

  const PROJEKSIYON = [
    { ad: '0–7 gün', min: 0, max: 7 }, { ad: '8–14 gün', min: 8, max: 14 },
    { ad: '15–21 gün', min: 15, max: 21 }, { ad: '22–30 gün', min: 22, max: 30 }
  ];
  const projeksiyon = (alicilar, saticilar) => PROJEKSIYON.map(p => {
    const al = firmalar => topla(firmalar, r => topla(r.open.filter(f => f.gf >= p.min && f.gf <= p.max), f => f.rem));
    return { ad: p.ad, giris: al(alicilar), cikis: al(saticilar) };
  });

  function hesapla(raw, rules, ayarHam, bugun = new Date()) {
    const ayar = ayarlariDuzelt(ayarHam);
    const tarih = ayar.asOf ? parseDate(ayar.asOf) : gunBasi(bugun);
    const taraf = tip => Object.values(raw[tip])
      .map(f => firmaHesapla(f, tip, rules[f.id], ayar, tarih))
      .sort((x, y) => y.gec - x.gec || y.total - x.total || x.name.localeCompare(y.name, 'tr'));

    const alacak = taraf('alacak'), borc = taraf('borc');
    const hepsi = [...alacak, ...borc];
    const m = metrikler(alacak, ayar);
    const ozet = l => ({
      total: topla(l, r => r.total), gec: topla(l, r => r.gec), yak: topla(l, r => r.yak), avans: topla(l, r => r.avans)
    });
    const sonlar = hepsi.filter(r => r.sonHareket).map(r => +r.sonHareket);
    return {
      tarih, ayar, alacak, borc,
      toplam: { alacak: ozet(alacak), borc: ozet(borc) },
      aylar: [...new Set(hepsi.flatMap(r => [...Object.keys(r.inv_m), ...Object.keys(r.pay_m)]))].sort(),
      metrik: m,
      aci: makulAci(alacak, m, ayar),
      yas: { alacak: yaslandir(alacak), borc: yaslandir(borc) },
      projeksiyon: projeksiyon(alacak, borc),
      uyumsuz: hepsi.filter(r => r.mutabakat.uyumlu === false),
      ileriTarihli: topla(hepsi, r => r.ileriTarihli),
      sonHareket: sonlar.length ? new Date(Math.max(...sonlar)) : null
    };
  }

  return {
    VARSAYILAN_KURAL, HEDEF, YAS_DILIMLERI,
    parseMoney, parseDate, tarihKontrol, gunFarki, ayAnahtari, sadelestir, devirMi, topla,
    hfmYuzde, maliyetYuzde, ayarlariDuzelt, kuraliDuzelt,
    fifo, firmaHesapla, ceiHesapla, ceiTutarli, odenmemisGunler, metrikler, makulAci, hesapla
  };
});
