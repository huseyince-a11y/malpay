// Çalıştırmak için: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../js/hesap.js');
const E = require('../js/excel.js');

const BUGUN = new Date(2026, 4, 5);
const g = (y, a, d) => new Date(y, a - 1, d);
const yakin = (x, y, tol = 0.005) => assert.ok(Math.abs(x - y) <= tol, `${x} ≈ ${y} bekleniyordu`);

const BASLIK = ['TARİH', 'FİŞ NO', 'EVRAK TARİHİ', 'EVRAK NO', 'AÇIKLAMA', 'BORÇ', 'ALACAK', 'BAKİYE', 'B/A'];
const satir = (t, b, a, bak, yon, desc = 'FATURA') => [t, '1', t, 'X', desc, b, a, bak, yon];
const muavin = (kod, ...s) => [
  [null, null, null, null, 'M U A V İ N   D E F T E R'],
  ['Firma : ÖRNEK A.Ş.', null, null, null, null, null, 'Tarih', '05.05.2026'],
  ['Alt Hesap Kodu :', kod, 'DENEME LTD. ŞTİ.'],
  BASLIK, ...s
];
const calistir = (txs, tip, ayar = {}, kural) => {
  const raw = { alacak: {}, borc: {} };
  raw[tip].x = { id: 'x', name: 'X', txs, reported: null };
  return H.hesapla(raw, { x: kural }, ayar, BUGUN);
};

test('para biçimleri', () => {
  for (const [girdi, beklenen] of [
    ['1.234,56', 1234.56], ['1234,56', 1234.56], ['1,234.56', 1234.56], ['1.234', 1234], ['1,234', 1234],
    ['1.234.567,89', 1234567.89], ['1,234,567.89', 1234567.89], ['₺ 1.234,56', 1234.56],
    ['(1.234,56)', -1234.56], ['1.234,56-', -1234.56], ['-5', -5], ['', 0], [null, 0], ['------------', 0], [12.5, 12.5]
  ]) assert.equal(H.parseMoney(girdi), beklenen, String(girdi));
});

test('tarih biçimleri gün kaydırmaz', () => {
  for (const v of ['31.03.2026', '31/03/2026', '2026-03-31', '31.03.26', '31.03.2026 14:30', 46112, 46112.9])
    assert.deepEqual(H.parseDate(v), g(2026, 3, 31), String(v));
  for (const v of ['31.02.2026', 'abc', '', null]) assert.equal(H.parseDate(v), null);
  assert.equal(H.tarihKontrol('01.02.20626', BUGUN).gecerli, false);
});

test('devir açıklaması yalnızca gerçek devirleri yakalar', () => {
  for (const d of ['AÇILIŞ FİŞİ', 'Önceki dönemden devir', 'DÖNEM BAŞI BAKİYESİ', 'Nakli yekün']) assert.ok(H.devirMi(d), d);
  for (const d of ['NAKLİYE BEDELİ', 'BAKLİYAT ALIŞ', 'BAKİYE ÖDEMESİ', 'BELEDİYE BAKANLIĞI']) assert.ok(!H.devirMi(d), d);
});

test('gecikme maliyeti makaledeki tabloyla ve 50.000 ₺ örneğiyle aynı', () => {
  yakin(H.hfmYuzde(30), 1.82); yakin(H.hfmYuzde(60), 10.29); yakin(H.hfmYuzde(90), 19.74); yakin(H.hfmYuzde(120), 30.71);
  const toplam = [[30, 20000], [60, 15000], [90, 10000], [120, 5000]]
    .reduce((s, [gun, tutar]) => s + tutar * H.hfmYuzde(gun) / 100, 0);
  yakin(toplam, 5417);
  yakin(10000 * H.maliyetYuzde(30, { costModel: 'annual', annualRate: 36 }) / 100, 10000 * 0.36 / 365 * 30);
});

test('CEI makaledeki örnekle aynı (%79,63)', () => {
  yakin(H.ceiHesapla(6200, 10890, 6340, 3590), 79.63);
  assert.equal(H.ceiTutarli(6200, 10890, 6340, 3590), true);
  assert.equal(H.ceiTutarli(100, 100, 80, 90), false);
});

test('ödenmemiş gün makaledeki Ocak ve Şubat örnekleriyle aynı', () => {
  const m = calistir([
    { d: g(2026, 1, 5), b: 3000000, a: 0 }, { d: g(2026, 1, 25), b: 0, a: 2750000 },
    { d: g(2026, 2, 5), b: 900000, a: 0 }, { d: g(2026, 2, 25), b: 0, a: 800000 }
  ], 'alacak').metrik;
  yakin(m.odenmemisAylar[0].odenmemis, 2.59, 0.01);
  yakin(m.odenmemisAylar[1].devreden, 250000);
  yakin(m.odenmemisGun, 8.53, 0.01);
  yakin(m.odenmemisAylar[1].kalan, 350000);
});

test('ödenmemiş gün: devir taşınır, satışsız ayda da hesaplanır, fazla tahsilat eksiye düşürmez', () => {
  const m = calistir([
    { d: g(2026, 1, 1), b: 1000, a: 0, isOpening: true }, { d: g(2026, 1, 20), b: 0, a: 500 }
  ], 'alacak').metrik;
  yakin(m.odenmemisGun, 15.5);
  const [x, y] = H.odenmemisGunler([{ gun: 31, satis: 100, tahsilat: 150 }, { gun: 28, satis: 100, tahsilat: 0 }], 0);
  assert.deepEqual([x.odenmemis, x.kalan, y.odenmemis, y.kalan], [0, -50, 28, 50]);
});

test('Makul Açı uzun gecikmeye tepki verir', () => {
  const r = calistir([1, 2, 3].map(a => ({ d: g(2026, a, 1), b: 1000, a: 0 })), 'alacak');
  yakin(r.aci.deger, Math.atan2(100, 90) * 180 / Math.PI);
  assert.ok(r.aci.deger < r.aci.referans);
});

test('FIFO en eski faturadan kapatır; iki taraf da doğru yönde çalışır', () => {
  const txs = [
    { d: g(2026, 2, 1), b: 500, a: 0 }, { d: g(2026, 1, 1), b: 1000, a: 0 }, { d: g(2026, 3, 1), b: 0, a: 1200 }
  ];
  const acik = H.fifo(txs, 'alacak');
  assert.equal(acik.length, 1);
  assert.equal(acik[0].rem, 300);
  assert.deepEqual(acik[0].d, g(2026, 2, 1));
  const ters = txs.map(t => ({ d: t.d, b: t.a, a: t.b }));
  assert.equal(H.fifo(ters, 'borc')[0].rem, 300);
});

test('vade, gecikme ve 7 gün sınırları', () => {
  const r = calistir([
    { d: g(2026, 4, 4), b: 1, a: 0 },   // vade 04.05: 1 gün gecikti
    { d: g(2026, 4, 5), b: 10, a: 0 },  // vade bugün
    { d: g(2026, 4, 12), b: 100, a: 0 },// 7 gün kaldı
    { d: g(2026, 4, 13), b: 1000, a: 0 }// 8 gün kaldı
  ], 'alacak', {}, { vade: 30, kar: 10 }).alacak[0];
  assert.deepEqual([r.gec, r.yak, r.nor, r.maxGecikme], [1, 110, 1000, 1]);
});

test('30 günlük projeksiyon 28-30. günleri düşürmez', () => {
  const q = [0, 7, 8, 28, 30, 31].map(n => {
    const x = calistir([{ d: g(2026, 4, 1), b: 0, a: 1 }], 'borc', {}, { vade: 34 + n });
    return x.projeksiyon.findIndex(p => p.cikis === 1);
  });
  assert.deepEqual(q, [0, 0, 1, 3, 3, -1]);
});

test('sıfır kâr marjı ve sıfır vade varsayılana dönmez', () => {
  const r = calistir([{ d: g(2026, 5, 1), b: 100, a: 0 }], 'alacak', {}, { vade: 0, kar: 0 });
  assert.deepEqual([r.alacak[0].vade, r.alacak[0].kar, r.aci.deger], [0, 0, 0]);
});

test('hesap tarihi sonrası hareketler hesaba girmez', () => {
  const txs = [{ d: g(2026, 1, 1), b: 100, a: 0 }, { d: g(2026, 3, 1), b: 0, a: 100 }];
  const r = calistir(txs, 'alacak', { asOf: '2026-02-15' });
  assert.equal(r.alacak[0].total, 100);
  assert.equal(r.ileriTarihli, 1);
  assert.equal(calistir(txs, 'alacak').alacak[0].total, 0);
});

test('devir bakiyeye girer ama o ayın satışı sayılmaz', () => {
  const txs = [{ d: g(2026, 1, 1), b: 1000, a: 0, isOpening: true }, { d: g(2026, 1, 9), b: 50, a: 0 }];
  const r = calistir(txs, 'alacak').alacak[0];
  assert.deepEqual([r.total, r.faturaToplam, r.devir], [1050, 50, 1000]);
  assert.equal(calistir(txs, 'alacak', { includeOpeningRows: false }).alacak[0].total, 50);
});

test('avans bakiyeli müşteri açık alacak göstermez ve metriklere girmez', () => {
  const r = calistir([{ d: g(2026, 1, 1), b: 100, a: 0 }, { d: g(2026, 1, 2), b: 0, a: 250 }], 'alacak');
  assert.deepEqual([r.alacak[0].total, r.alacak[0].avans, r.metrik.var], [0, 150, false]);
  assert.equal(r.aci, null);
});

test('muavin: yazılmamış devir ilk satırın bakiyesinden bulunur ve mutabakat tutar', () => {
  const x = E.sayfaOku(muavin('320.10.A1',
    satir('12.02.2026', 0, 900, 50, 'A'),
    satir('13.02.2026', 100, 0, 50, 'B'),
    satir('14.02.2026', 0, 1000, 950, 'A'),
    [null, null, null, null, '------', '------', '------', '------', '------'],
    [null, null, null, null, 'Alt Hesap Toplamı:', 950, 1900, '950,00', 'A']
  ), BUGUN);
  assert.equal(x.tip, 'borc');
  assert.equal(x.firma.fullName, 'DENEME LTD. ŞTİ.');
  assert.equal(x.okunan, 3);
  assert.deepEqual([x.firma.txs[0].inferred, x.firma.txs[0].b], [true, 850]);
  const raw = { alacak: {}, borc: { x: { id: 'x', name: 'X', ...x.firma } } };
  const r = H.hesapla(raw, {}, {}, BUGUN).borc[0];
  yakin(r.total, 950);
  assert.equal(r.mutabakat.uyumlu, true);
});

test('muavin: bakiye zinciri kopuksa devir uydurulmaz, uyumsuzluk bildirilir', () => {
  const x = E.sayfaOku(muavin('120.01.A1',
    satir('01.01.2026', 100, 0, 100, 'B'), satir('02.01.2026', 100, 0, 900, 'B')), BUGUN);
  assert.ok(!x.firma.txs.some(t => t.inferred));
  const r = H.hesapla({ alacak: { x: { id: 'x', name: 'X', ...x.firma } }, borc: {} }, {}, {}, BUGUN);
  assert.equal(r.uyumsuz.length, 1);
  yakin(r.uyumsuz[0].mutabakat.fark, 700);
});

test('yevmiye düzeni, hatalı tarih ve tarihsiz toplam satırı', () => {
  const x = E.sayfaOku([
    ['Yevmiye Tarih', 'Yevmiye No', 'Hesap Kod', 'Hesap Ad', 'Borç', 'Alacak'],
    [46032, 1, 320, 'Örnek', 0, 7500], ['01.02.20626', 2, 320, 'Örnek', 750, 0], [null, null, null, null, 750, 7500]
  ], BUGUN);
  assert.equal(x.tip, 'borc');
  assert.equal(x.firma.txs.length, 1);
  assert.deepEqual(x.supheli.map(s => [s.satir, s.tutar]), [[3, 750]]);
});

test('eksi tutar ters kayıt olarak karşı tarafa geçer', () => {
  const x = E.sayfaOku([['TARİH', 'BORÇ', 'ALACAK'], ['01.01.2026', -100, 0]], BUGUN);
  assert.deepEqual([x.firma.txs[0].b, x.firma.txs[0].a], [0, 100]);
});

test('başlıksız sayfa anlaşılır hata verir', () => {
  assert.match(E.sayfaOku([['a', 'b']], BUGUN).hata, /bulunamadı/);
  assert.match(E.sayfaOku([], BUGUN).hata, /bulunamadı/);
});
