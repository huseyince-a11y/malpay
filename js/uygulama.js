/* Durum, saklama, dosya yükleme ve kullanıcı olayları. */
(function () {
  'use strict';
  const H = self.Hesap, E = self.Ekran;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];

  const ANAHTAR = 'finansal-panel';
  const ESKI_ANAHTARLAR = ['fkp7', 'finansal-pano-v7'];
  const TARAF_ADI = { alacak: 'alıcı', borc: 'satıcı' };
  const SEKMELER = $$('[data-sekme]').map(b => b.dataset.sekme);

  const bosDurum = () => ({ raw: { alacak: {}, borc: {} }, rules: {}, settings: H.ayarlariDuzelt() });
  let S = bosDurum();
  let R = null;
  let sekme = 'ozet';
  const arama = { alacak: '', borc: '' };

  const isoGun = d => H.ayAnahtari(d) + '-' + String(d.getDate()).padStart(2, '0');
  const firmaId = (tip, ad) => tip + ':' + H.sadelestir(ad).replace(/\s+/g, ' ');

  let bildirimZamani;
  function bildir(metin) {
    const b = $('#bildirim');
    b.textContent = metin;
    b.classList.add('acik');
    clearTimeout(bildirimZamani);
    bildirimZamani = setTimeout(() => b.classList.remove('acik'), 4000);
  }

  /* ---------- Saklama ---------- */
  function kaydet() {
    const paket = tip => Object.values(S.raw[tip]).map(f => ({ ...f, txs: f.txs.map(t => ({ ...t, d: isoGun(t.d) })) }));
    try {
      localStorage.setItem(ANAHTAR, JSON.stringify({ surum: 1, alacak: paket('alacak'), borc: paket('borc'), rules: S.rules, settings: S.settings, eski: S.eski }));
    } catch (e) {
      console.error(e);
      bildir('Veriler tarayıcıya kaydedilemedi. Sayfayı kapatırsanız yeniden yüklemeniz gerekir.');
    }
  }

  function yukle() {
    const oku = k => JSON.parse(localStorage.getItem(k) || 'null');
    const j = oku(ANAHTAR);
    if (j) {
      const d = bosDurum();
      for (const tip of ['alacak', 'borc']) for (const f of j[tip] || [])
        d.raw[tip][f.id] = { ...f, txs: f.txs.map(t => ({ ...t, d: H.parseDate(t.d) })).filter(t => t.d) };
      d.rules = j.rules || {};
      d.settings = H.ayarlariDuzelt(j.settings);
      d.eski = j.eski;
      return d;
    }
    for (const k of ESKI_ANAHTARLAR) {
      const eski = oku(k), d = eski && eskidenCevir(eski);
      if (d && d.eski) return d;
    }
    return bosDurum();
  }

  // Önceki sürümlerin kaydı muavin bakiyesini güvenilir taşımaz; hareketler alınır, dosyaların yeniden yüklenmesi önerilir.
  function eskidenCevir(j) {
    const d = bosDurum(), kaynak = j.raw || j;
    for (const tip of ['alacak', 'borc']) for (const [k, f] of Object.entries(kaynak[tip] || {})) {
      let name = f.name;
      for (let n = 2; d.raw[tip][firmaId(tip, name)]; n++) name = `${f.name} (${n})`;
      const id = firmaId(tip, name);
      const txs = (f.txs || []).filter(t => !t.suspicious && !t.excluded).map(t => {
        const ham = t.d && t.d.__date ? t.d.__date : t.d;
        return { d: H.parseDate(new Date(ham)), b: H.parseMoney(t.b), a: H.parseMoney(t.a), desc: t.desc || '', ...(H.devirMi(t.desc) && { isOpening: true }) };
      }).filter(t => t.d && (t.b || t.a));
      if (!txs.length) continue;
      d.raw[tip][id] = { id, name, fullName: f.fullName || name, txs, reported: null };
      if (j.rules && j.rules[k]) d.rules[id] = H.kuraliDuzelt(j.rules[k]);
      d.eski = true;
    }
    d.settings = H.ayarlariDuzelt(j.settings);
    return d;
  }

  /* ---------- Dosya yükleme ---------- */
  async function dosyalariYukle(dosyalar, secilenTip) {
    const rapor = { tamam: [], bilgi: [], dikkat: [], hata: [] };
    if (typeof XLSX === 'undefined') {
      rapor.hata.push('Excel okuma kitaplığı indirilemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.');
      $('#yukleme-raporu').innerHTML = E.yuklemeRaporu(rapor);
      return;
    }
    $('#durum-' + secilenTip).textContent = 'Okunuyor…';
    const sayac = { yeni: 0, guncel: [], hareket: 0 };
    const buYukleme = new Set();

    for (const dosya of dosyalar) {
      if (!/\.(xlsx|xls)$/i.test(dosya.name)) { rapor.hata.push(`${dosya.name}: Excel dosyası değil, atlandı.`); continue; }
      let sayfalar;
      try {
        sayfalar = self.Excel.kitapOku(await dosya.arrayBuffer(), dosya.name, XLSX);
      } catch (e) {
        console.error(dosya.name, e);
        rapor.hata.push(`${dosya.name}: okunamadı. Dosya bozuk ya da parolalı olabilir.`);
        continue;
      }
      const okunan = sayfalar.some(x => x.firma);
      for (const x of sayfalar) {
        if (!x.firma) {
          (okunan ? rapor.bilgi : rapor.hata).push(`${dosya.name}, "${x.ad}" sayfası atlandı: ${x.hata}.`);
          continue;
        }
        const tip = x.tip || secilenTip;
        let { name } = x.firma;
        for (let n = 2; buYukleme.has(firmaId(tip, name)); n++) name = `${x.firma.name} (${n})`;
        const id = firmaId(tip, name);
        buYukleme.add(id);

        if (tip !== secilenTip) rapor.bilgi.push(`${name}: hesap kodu ${tip === 'alacak' ? 120 : 320} olduğu için ${TARAF_ADI[tip]} olarak eklendi.`);
        const eski = S.raw[tip][id];
        const elle = eski ? eski.txs.filter(t => t.manual) : [];
        if (elle.length) rapor.dikkat.push(`${name}: elle eklenen ${elle.length} kayıt korundu. Yeni dosyada da varsa aşağıdan silin, yoksa iki kez sayılır.`);
        const devir = x.firma.txs.find(t => t.inferred);
        if (devir) rapor.bilgi.push(`${name}: ${self.Cizim.tl(devir.b || devir.a)} önceki dönem devri (${devir.b ? 'borç' : 'alacak'}) bakiye sütunundan bulunup eklendi.`);
        for (const s of x.supheli) rapor.dikkat.push(`${name}, satır ${s.satir}: ${s.neden}. ${self.Cizim.tl(s.tutar)} tutarındaki hareket hesaba katılmadı.`);

        S.raw[tip][id] = { id, ...x.firma, name, txs: [...x.firma.txs, ...elle] };
        S.rules[id] = H.kuraliDuzelt(S.rules[id]);
        eski ? sayac.guncel.push(name) : sayac.yeni++;
        sayac.hareket += x.okunan;
      }
    }
    if (sayac.yeni + sayac.guncel.length) rapor.tamam.push([
      sayac.yeni && `${sayac.yeni} firma eklendi`, sayac.guncel.length && `${sayac.guncel.length} firma güncellendi (${sayac.guncel.join(', ')})`, `${sayac.hareket} hareket okundu`
    ].filter(Boolean).join(', ') + '.');
    delete S.eski;
    $('#yukleme-raporu').innerHTML = E.yuklemeRaporu(rapor);
    yenile();
  }

  /* ---------- Excel raporu ---------- */
  function excelIndir() {
    if (!R.alacak.length && !R.borc.length) return bildir('Önce veri yükleyin.');
    if (typeof XLSX === 'undefined') return bildir('Excel kitaplığı indirilemedi. İnternet bağlantınızı kontrol edin.');
    const wb = XLSX.utils.book_new();
    const seri = d => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000) + 25569;
    const para = v => ({ t: 'n', v: Math.round(v * 100) / 100, z: '#,##0.00' });
    const tarih = d => (d ? { t: 'n', v: seri(d), z: 'dd/mm/yyyy' } : null);
    const ekle = (ad, satirlar, genislik) => {
      const ws = XLSX.utils.aoa_to_sheet(satirlar);
      ws['!cols'] = genislik.map(wch => ({ wch }));
      XLSX.utils.book_append_sheet(wb, ws, ad);
    };
    const hepsi = [...R.alacak, ...R.borc], taraf = r => (r.tip === 'alacak' ? 'Alıcı' : 'Satıcı');
    const m = R.metrik, { alacak: A, borc: B } = R.toplam;
    ekle('Özet', [
      ['Hesap tarihi', tarih(R.tarih)], ['Son hareket', tarih(R.sonHareket)], [],
      ['', 'Açık', 'Gecikmiş', '7 gün içinde', 'Avans'],
      ['Alacak', para(A.total), para(A.gec), para(A.yak), para(A.avans)],
      ['Borç', para(B.total), para(B.gec), para(B.yak), para(B.avans)],
      ['Net', para(A.total - B.total)], [],
      ...(R.aci ? [['Makul Açı (°)', para(R.aci.deger)]] : []),
      ...(m.var ? [['CEI (%)', m.cei === null ? '' : para(m.cei)], [`Ödenmemiş gün (${E.ayAdi(m.aylar[m.aylar.length - 1])})`, para(m.odenmemisGun)],
        ['Alacak devir hızı', m.devirHizi === null ? '' : para(m.devirHizi)], ['Kâr erozyonu (%)', m.erozyon === null ? '' : para(m.erozyon)]] : [])
    ], [22, 18, 18, 18, 18]);
    ekle('Firmalar', [
      ['Firma', 'Ünvan', 'Taraf', 'Vade (gün)', 'Açık', 'Gecikmiş', '7 gün içinde', 'Avans', 'En uzun gecikme (gün)', 'Kâr marjı (%)', 'Beklenen kâr', 'Gecikme maliyeti', 'Kalan kâr'],
      ...hepsi.map(r => [r.name, r.fullName, taraf(r), r.vade, para(r.total), para(r.gec), para(r.yak), para(r.avans), r.maxGecikme,
        ...(r.tip === 'alacak' ? [r.kar, para(r.beklenenKar), para(r.finansalMaliyet), para(r.netDurum)] : [])])
    ], [24, 40, 9, 11, 16, 16, 16, 16, 20, 13, 16, 16, 16]);
    ekle('Açık faturalar', [
      ['Firma', 'Taraf', 'Fatura tarihi', 'Vade tarihi', 'Gecikme (gün)', 'Fatura tutarı', 'Kalan', 'Gecikme maliyeti', 'Açıklama'],
      ...hepsi.flatMap(r => r.open.map(f => [r.name, taraf(r), tarih(f.d), tarih(f.vd), f.gecikme, para(f.tutar), para(f.rem), para(f.finansalMaliyet), f.desc]))
    ], [24, 9, 13, 13, 14, 16, 16, 16, 50]);
    ekle('Aylık', [
      ['Firma', 'Taraf', 'Kalem', ...R.aylar.map(E.ayAdi), 'Toplam'],
      ...hepsi.flatMap(r => [['inv_m', 'Fatura', r.faturaToplam], ['pay_m', 'Ödeme', r.odemeToplam]].map(([k, ad, t]) =>
        [r.name, taraf(r), ad, ...R.aylar.map(a => para(r[k][a] || 0)), para(t)]))
    ], [24, 9, 9, ...R.aylar.map(() => 16), 16]);
    XLSX.writeFile(wb, `finansal-rapor-${isoGun(R.tarih)}.xlsx`);
  }

  /* ---------- Ekranı tazeleme ---------- */
  function grafikleriTazele() {
    if (sekme !== 'grafik') return;
    const veri = R.aylar.length > 0, hazir = typeof Chart !== 'undefined';
    $('#grafikler').style.display = veri && hazir ? '' : 'none';
    $('#grafik-bos').textContent = !hazir ? 'Grafik kitaplığı indirilemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.' : veri ? '' : 'Grafikler, dosya yüklenince burada görünür.';
    if (veri && hazir) self.Cizim.grafikleriCiz(R, E.ayAdi);
  }

  function firmaAdlariniYaz() {
    const f = $('#elle');
    $('#firma-adlari').replaceChildren(...Object.values(S.raw[f.tip.value]).map(x => new Option(x.name, x.name)));
    f.tur.options[1].textContent = f.tip.value === 'alacak' ? 'Tahsilat' : 'Ödeme';
  }

  function ayarFormunuYaz() {
    const f = $('#ayarlar'), s = S.settings;
    const yaz = v => (v === null ? '' : v.toLocaleString('tr-TR', { maximumFractionDigits: 2 }));
    f.costModel.value = s.costModel;
    f.annualRate.value = yaz(s.annualRate);
    $('#yillik-alan').style.display = s.costModel === 'annual' ? '' : 'none';
    for (const k of ['kritik', 'risk', 'izleme']) f[k].value = s.makulEsikler[k];
    f.ceiBaslangic.value = yaz(s.ceiBaslangic);
    f.ceiDonemSonuCari.value = yaz(s.ceiDonemSonuCari);
    f.includeOpeningRows.value = s.includeOpeningRows ? '1' : '0';
  }

  function hesaplaVeCiz() {
    R = H.hesapla(S.raw, S.rules, S.settings);
    $('#hesap-tarihi').value = isoGun(R.tarih);
    $('.tarih-sec').classList.toggle('secili', !!S.settings.asOf);
    $('#uyarilar').innerHTML = (S.eski ? '<div class="not-kutu dikkat"><span>Önceki sürümdeki verileriniz aktarıldı. Devir bakiyelerinin de hesaba girmesi için Excel dosyalarını bir kez yeniden yükleyin.</span><button class="dugme kucuk" data-git="veri">Dosya yükle</button></div>' : '') + E.uyarilar(R);
    $('#b-ozet').innerHTML = E.ozet(R);
    $('#b-aci').innerHTML = E.aci(R);
    $('#b-tablo').innerHTML = E.tablo(R);
    for (const tip of ['alacak', 'borc']) {
      $('#liste-' + tip).innerHTML = E.liste(R[tip], arama[tip]);
      const n = R[tip].length;
      $('#durum-' + tip).textContent = n ? `${n} firma yüklü` : '';
    }
    const mut = $('#mutabakat');
    mut.innerHTML = E.mutabakat(R);
    mut.style.display = mut.innerHTML ? '' : 'none';
    $('#elle-liste').innerHTML = E.elleListe(S.raw);
    grafikleriTazele();
  }

  function yenile() {
    hesaplaVeCiz();
    $('#kurallar').innerHTML = E.kurallar(S.raw, S.rules);
    firmaAdlariniYaz();
    ayarFormunuYaz();
    kaydet();
  }

  function git(ad) {
    sekme = SEKMELER.includes(ad) ? ad : 'ozet';
    for (const b of $$('[data-sekme]')) {
      const acik = b.dataset.sekme === sekme;
      b.setAttribute('aria-selected', acik);
      b.tabIndex = acik ? 0 : -1;
      $('#b-' + b.dataset.sekme).classList.toggle('acik', acik);
      if (acik) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    history.replaceState(null, '', '#' + sekme);
    scrollTo(0, 0);
    grafikleriTazele();
  }

  /* ---------- Olaylar ---------- */
  const isler = {
    excel: excelIndir,
    yazdir: () => print(),
    tema() {
      const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = t;
      try { localStorage.setItem('fkp7_theme', t); } catch (e) { /* tercih saklanamazsa yalnızca bu oturumda geçerli olur */ }
      grafikleriTazele();
    },
    'son-harekete-don'() { S.settings.asOf = isoGun(R.sonHareket); yenile(); },
    sifirla() {
      if (!confirm('Yüklenen tüm firmalar, elle eklenen kayıtlar ve ayarlar bu tarayıcıdan silinecek. Devam edilsin mi?')) return;
      [ANAHTAR, ...ESKI_ANAHTARLAR].forEach(k => localStorage.removeItem(k));
      S = bosDurum();
      $('#yukleme-raporu').innerHTML = '';
      yenile();
      bildir('Tüm veriler silindi.');
    },
    'firma-sil'({ tip, id }) {
      if (!confirm(`${S.raw[tip][id].name} ve tüm hareketleri panelden kaldırılsın mı?`)) return;
      delete S.raw[tip][id];
      delete S.rules[id];
      yenile();
    },
    'elle-sil'({ tip, id, sira }) {
      const f = S.raw[tip][id];
      f.txs.splice(+sira, 1);
      if (!f.txs.length) { delete S.raw[tip][id]; delete S.rules[id]; }
      yenile();
      bildir('Kayıt silindi.');
    }
  };

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-sekme], [data-git], [data-is]');
    if (!b) return;
    if (b.dataset.is) isler[b.dataset.is](b.dataset);
    else git(b.dataset.sekme || b.dataset.git);
  });

  $('.sekmeler').addEventListener('keydown', e => {
    const yon = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!yon) return;
    e.preventDefault();
    git(SEKMELER[(SEKMELER.indexOf(sekme) + yon + SEKMELER.length) % SEKMELER.length]);
    $(`[data-sekme="${sekme}"]`).focus();
  });

  $('#hesap-tarihi').addEventListener('change', e => {
    const v = e.target.value;
    S.settings.asOf = v && v !== isoGun(new Date()) ? v : null;
    yenile();
  });

  for (const i of $$('[data-dosya]')) i.addEventListener('change', async () => {
    const dosyalar = [...i.files];
    i.value = '';
    if (dosyalar.length) await dosyalariYukle(dosyalar, i.dataset.dosya);
  });
  for (const z of $$('[data-birak]')) {
    const ustunde = v => e => { e.preventDefault(); z.classList.toggle('ustunde', v); };
    z.addEventListener('dragover', ustunde(true));
    z.addEventListener('dragleave', ustunde(false));
    z.addEventListener('drop', e => { ustunde(false)(e); dosyalariYukle([...e.dataTransfer.files], z.dataset.birak); });
  }
  // Alanın dışına bırakılan dosya tarayıcıda açılıp paneli kapatmasın.
  for (const ad of ['dragover', 'drop']) addEventListener(ad, e => e.preventDefault());

  for (const i of $$('[data-ara]')) i.addEventListener('input', () => {
    const tip = i.dataset.ara;
    arama[tip] = i.value;
    $('#liste-' + tip).innerHTML = E.liste(R[tip], i.value);
  });

  $('#kurallar').addEventListener('change', e => {
    const { kural, id } = e.target.dataset;
    if (!kural) return;
    const v = e.target.value.trim() === '' ? NaN : Math.min(Number(e.target.value), Number(e.target.max));
    S.rules[id] = H.kuraliDuzelt({ ...H.kuraliDuzelt(S.rules[id]), [kural]: v });
    e.target.value = S.rules[id][kural];
    hesaplaVeCiz();
    kaydet();
  });

  $('#ayarlar').addEventListener('submit', e => e.preventDefault());
  $('#ayarlar').addEventListener('change', e => {
    const f = e.currentTarget;
    const para = k => (f[k].value.trim() ? Math.max(0, H.parseMoney(f[k].value)) : null);
    const esik = { kritik: +f.kritik.value, risk: +f.risk.value, izleme: +f.izleme.value };
    if (!(esik.kritik > 0 && esik.kritik < esik.risk && esik.risk < esik.izleme && esik.izleme <= 90)) {
      bildir('Eşikler küçükten büyüğe sıralanmalı ve 90 dereceyi geçmemeli.');
      return ayarFormunuYaz();
    }
    S.settings = H.ayarlariDuzelt({
      ...S.settings, makulEsikler: esik, costModel: f.costModel.value, annualRate: para('annualRate'),
      ceiBaslangic: para('ceiBaslangic'), ceiDonemSonuCari: para('ceiDonemSonuCari'), includeOpeningRows: f.includeOpeningRows.value === '1'
    });
    ayarFormunuYaz();
    hesaplaVeCiz();
    kaydet();
  });

  $('#elle').tip.addEventListener('change', firmaAdlariniYaz);
  $('#elle').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.currentTarget, tip = f.tip.value, ad = f.firma.value.trim();
    const tutar = H.parseMoney(f.tutar.value), t = H.tarihKontrol(f.tarih.value);
    if (!ad) return bildir('Firma adını yazın.');
    if (!(tutar > 0)) return bildir('Sıfırdan büyük bir tutar yazın.');
    if (!t.gecerli) return bildir('Kayıt eklenmedi: ' + t.neden + '.');
    const id = firmaId(tip, ad);
    const firma = S.raw[tip][id] ||= { id, name: ad, fullName: ad, txs: [], reported: null };
    S.rules[id] = H.kuraliDuzelt(S.rules[id]);
    const borcaYaz = (f.tur.value === 'fatura') === (tip === 'alacak');
    firma.txs.push({ d: t.d, b: borcaYaz ? tutar : 0, a: borcaYaz ? 0 : tutar, desc: f.desc.value.trim() || 'Elle eklendi', manual: true });
    f.tutar.value = f.desc.value = '';
    yenile();
    bildir(`${firma.name}: ${self.Cizim.tl(tutar)} eklendi.`);
  });

  document.addEventListener('pointermove', e => {
    const h = e.target.closest?.('[data-ipucu]'), k = $('#ipucu');
    k.style.display = h ? 'block' : 'none';
    if (!h) return;
    k.innerHTML = h.dataset.ipucu;
    k.style.left = Math.min(e.clientX + 14, innerWidth - k.offsetWidth - 8) + 'px';
    k.style.top = Math.min(e.clientY + 14, innerHeight - k.offsetHeight - 8) + 'px';
  });

  // Kâğıda her zaman açık temayla basılır; grafikler renklerini çizilirken aldığı için yeniden çizilir.
  let ekranTemasi;
  addEventListener('beforeprint', () => {
    ekranTemasi = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = 'light';
    grafikleriTazele();
  });
  addEventListener('afterprint', () => {
    document.documentElement.dataset.theme = ekranTemasi;
    grafikleriTazele();
  });

  /* ---------- Başlangıç ---------- */
  try {
    S = yukle();
  } catch (e) {
    console.error('Kayıt okunamadı', e);
    bildir('Kayıtlı veriler okunamadı. Dosyaları yeniden yükleyin.');
  }
  $('#elle').tarih.value = isoGun(new Date());
  const bosMu = !Object.keys(S.raw.alacak).length && !Object.keys(S.raw.borc).length;
  hesaplaVeCiz();
  $('#kurallar').innerHTML = E.kurallar(S.raw, S.rules);
  firmaAdlariniYaz();
  ayarFormunuYaz();
  if (!bosMu) kaydet();
  git(location.hash.slice(1) || 'ozet');
})();
