/* Hesap sonucunu HTML'e çevirir. Durum tutmaz, olay dinlemez. */
(function (root) {
  'use strict';
  const H = root.Hesap;
  const { tl, esc, gunYaz, gosterge, RENK } = root.Cizim;

  const AYLAR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const ayAdi = m => AYLAR[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
  const ondalik = (n, h = 1) => n.toLocaleString('tr-TR', { minimumFractionDigits: h, maximumFractionDigits: h });
  const yuzde = (n, h = 0) => '%' + ondalik(n, h);
  const YOK = '<span class="yok">–</span>';
  const tutar = n => (Math.abs(n) < 0.5 ? YOK : tl(n));
  const varsa = (v, yaz) => (v === null ? '–' : yaz(v));

  const bos = (baslik, metin, dugme = true) =>
    `<div class="bos"><b>${baslik}</b><br>${metin}${dugme ? '<br><br><button class="dugme ana" data-git="veri">Dosya yükle</button>' : ''}</div>`;

  function rozet(r) {
    if (r.avans) return '<span class="rozet">Avans bakiyeli</span>';
    if (r.gec > 0) return '<span class="rozet kotu">Gecikmiş</span>';
    if (r.yak > 0) return '<span class="rozet dikkat">Vadesi yakın</span>';
    if (r.total > 0) return '<span class="rozet">Vadesinde</span>';
    return '<span class="rozet iyi">Kapalı</span>';
  }

  /* ---------- Uyarılar ---------- */
  function uyarilar(R) {
    const u = [];
    const yas = R.sonHareket ? H.gunFarki(R.tarih, R.sonHareket) : 0;
    if (yas > 30) u.push(`<div class="not-kutu dikkat"><span>Yüklü verideki son hareket ${gunYaz(R.sonHareket)} tarihli, hesap tarihinden ${yas} gün önce. Sonraki ödemeler dosyada olmadığı için gecikmeler olduğundan büyük görünebilir.</span>
      <button class="dugme kucuk" data-is="son-harekete-don">Son hareket tarihine göre hesapla</button></div>`);
    if (R.uyumsuz.length) u.push(`<div class="not-kutu kotu"><span>Muavin bakiyesi tutmayan firma: ${esc(R.uyumsuz.map(r => r.name).join(', '))}. Bu firmaların rakamlarını kullanmadan önce kontrol edin.</span>
      <button class="dugme kucuk" data-git="veri">Ayrıntı</button></div>`);
    if (R.ileriTarihli) u.push(`<div class="not-kutu"><span>Hesap tarihinden sonraki ${R.ileriTarihli} hareket hesaba katılmadı.</span></div>`);
    return u.join('');
  }

  /* ---------- Özet ---------- */
  function yapilacaklar(R) {
    const { alacak: A, borc: B } = R.toplam;
    const adlar = (l, alan) => {
      const s = l.filter(r => r[alan] > 0).sort((x, y) => y[alan] - x[alan]);
      return s.slice(0, 3).map(r => `${esc(r.name)} ${tl(r[alan])}`).join(', ') + (s.length > 3 ? ` ve ${s.length - 3} firma daha` : '');
    };
    const i = [];
    if (A.gec > 0) i.push(['kotu', `${tl(A.gec)} gecikmiş alacağı tahsil edin`, adlar(R.alacak, 'gec')]);
    if (B.gec > 0) i.push(['kotu', `${tl(B.gec)} gecikmiş borcu ödeyin ya da yeni vade isteyin`, adlar(R.borc, 'gec')]);
    if (A.yak > 0) i.push(['dikkat', `7 gün içinde ${tl(A.yak)} tahsilat bekleniyor`, adlar(R.alacak, 'yak')]);
    if (B.yak > 0) i.push(['dikkat', `7 gün içinde ${tl(B.yak)} ödeme var`, adlar(R.borc, 'yak')]);
    if (!i.length) return '<p class="alt">Gecikmiş ya da bu hafta vadesi gelen kayıt yok.</p>';
    return `<ul class="isler">${i.map(([c, b, s]) => `<li class="${c}"><i></i><div><b>${b}</b><span>${s}</span></div></li>`).join('')}</ul>`;
  }

  function projeksiyon(R) {
    const max = Math.max(1, ...R.projeksiyon.flatMap(p => [p.giris, p.cikis]));
    const cubuk = (v, renk) => `<div class="cubuk">${v > 0 ? `<i style="width:${n1(v / max * 100)}%;background:var(${renk})"></i>` : ''}</div><span class="sayi">${tutar(v)}</span>`;
    return '<div class="aciklama"><span style="--r:var(--seri-1)">Beklenen tahsilat</span><span style="--r:var(--seri-3)">Yapılacak ödeme</span></div>' +
      R.projeksiyon.map(p => `<div class="proj"><span class="ad">${p.ad}</span>${cubuk(p.giris, '--seri-1')}${cubuk(p.cikis, '--seri-3')}</div>`).join('');
  }
  const n1 = x => x.toFixed(1);

  function karsilama(R) {
    const dilimler = [{ son: 50, renk: RENK.kotu }, { son: 90, renk: RENK.dikkat }, { son: 100, renk: RENK.iyi }];
    const kart = (ad, oran, alt, satirlar) => {
      const deger = oran === null ? null : Math.min(oran * 100, 100);
      return `<div><h3 title="${esc(ad)}">${esc(ad)}</h3>
        <div class="gosterge">${gosterge({ deger, max: 100, dilimler, isaretler: [0, 50, 100], etiket: `${ad}: ${varsa(deger, yuzde)} ${alt}` })}
        <div class="deger">${varsa(deger, v => yuzde(v))}</div><div class="ad">${alt}</div></div>
        <dl>${satirlar.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`;
    };
    const { alacak: A, borc: B } = R.toplam;
    const kartlar = [];
    if (R.alacak.length && B.total > 0) kartlar.push(kart('Tüm borçlar', A.total / B.total, 'alacakla karşılanıyor',
      [['Açık alacak', tl(A.total)], ['Açık borç', tl(B.total)]]));
    for (const r of R.borc) kartlar.push(r.avans
      ? kart(r.name, null, 'borç yok, avans var', [['Verilen avans', tl(r.avans)], ['Açık borç', tl(0)]])
      : kart(r.name, r.odemeOrani, 'ödendi', [['Dönemde ödenen', tl(r.odemeToplam)], ['Açık borç', tl(r.total)]]));
    return kartlar.length ? `<article class="pano"><div class="pano-bas"><h2>Borç karşılama</h2><p class="alt">Açık alacak borçların ne kadarına yetiyor, hangi satıcıya ne kadar ödendi</p></div><div class="gostergeler">${kartlar.join('')}</div></article>` : '';
  }

  function firmaTablosu(R) {
    const satir = r => `<tr><td title="${esc(r.fullName)}">${esc(r.name)}</td><td>${r.tip === 'alacak' ? 'Alıcı' : 'Satıcı'}</td>
      <td>${tutar(r.total)}</td><td>${tutar(r.gec)}</td><td>${tutar(r.yak)}</td>
      <td>${r.maxGecikme ? r.maxGecikme + ' gün' : YOK}</td><td>${tutar(r.avans)}</td><td>${rozet(r)}</td></tr>`;
    return `<article class="kart"><h2>Firmalar</h2><div class="kaydir"><table class="genis"><thead><tr><th>Firma</th><th>Taraf</th><th>Açık</th><th>Gecikmiş</th><th>7 gün içinde</th><th>En uzun gecikme</th><th>Avans</th><th>Durum</th></tr></thead>
      <tbody>${[...R.alacak, ...R.borc].map(satir).join('')}</tbody></table></div></article>`;
  }

  function ozet(R) {
    if (!R.alacak.length && !R.borc.length)
      return bos('Henüz veri yok', 'Muhasebe programınızdan aldığınız 120 ve 320 hesap dökümlerini yükleyin, panel kendiliğinden dolsun.');
    const { alacak: A, borc: B } = R.toplam, net = A.total - B.total;
    const kutu = (ad, deger, not) => `<div class="kutucuk"><div class="ad">${ad}</div><div class="deger">${deger}</div><div class="not">${not}</div></div>`;
    const oran = t => (t.total > 0 ? `${yuzde(t.gec / t.total * 100)} gecikmiş` : 'açık kayıt yok');
    const avans = [A.avans && `alınan ${tl(A.avans)}`, B.avans && `verilen ${tl(B.avans)}`].filter(Boolean).join(', ');
    return `<div class="kutucuklar">
        ${kutu('Açık alacak', tl(A.total), oran(A))}
        ${kutu('Açık borç', tl(B.total), oran(B))}
        ${kutu('Net durum', tl(net), net >= 0 ? 'alacaklar borçlardan fazla' : 'borçlar alacaklardan fazla')}
        ${kutu('Avanslar', tl(A.avans + B.avans), avans ? avans + ' (net duruma dahil değil)' : 'avans bakiyesi yok')}
      </div>
      <div class="ikili"><article class="kart"><h2>Yapılacaklar</h2>${yapilacaklar(R)}</article>
      <article class="kart"><h2>Önümüzdeki 30 gün</h2><p class="alt">Vadesi gelecek açık kayıtlar. Gecikmişler dahil değil.</p>${projeksiyon(R)}</article></div>
      ${karsilama(R)}${firmaTablosu(R)}`;
  }

  /* ---------- Makul Açı ---------- */
  const BOLGE = {
    guvenli: ['Güvenli', RENK.iyi, 'Kâr marjı, verdiğiniz vadeyi karşılıyor.'],
    izleme: ['İzleme', RENK.dikkat, 'Vade uzuyor ya da marj düşüyor, yakından izleyin.'],
    risk: ['Risk', RENK.risk, 'Vade ve kâr dengesi bozuluyor, nakit akışı baskı altında.'],
    kritik: ['Kritik', RENK.kotu, 'Kâr marjı bu vadeyi karşılamıyor.']
  };

  function aciPanosu(R) {
    const a = R.aci, m = R.metrik, e = R.ayar.makulEsikler;
    const [ad, renk, mesaj] = BOLGE[a.bolge];
    const cei = m.var ? m.cei : null, odenmemis = m.var ? m.odenmemisGun : null, sure = m.var ? m.tahsilSuresi : null;
    return `<article class="pano"><div class="pano-bas"><h2>Makul Açı</h2><p class="alt">Kâr ile vade arasındaki denge</p></div>
      <div class="pano-ana">
        <div class="gosterge">${gosterge({ deger: a.kar, max: 25, isaretler: [0, 5, 10, 25], etiket: 'Kâr marjı ' + yuzde(a.kar, 1),
          dilimler: [{ son: 5, renk: RENK.kotu }, { son: 10, renk: RENK.dikkat }, { son: 25, renk: RENK.iyi }] })}
          <div class="deger">${yuzde(a.kar, 1)}</div><div class="ad">Ortalama kâr marjı<br>hedef en az ${yuzde(H.HEDEF.kar)}</div></div>
        <div class="gosterge buyuk">${gosterge({ deger: a.deger, max: 90, birim: '°', isaretler: [0, e.kritik, e.risk, e.izleme, 90], etiket: `Makul Açı ${Math.round(a.deger)} derece, ${ad}`,
          dilimler: [{ son: e.kritik, renk: RENK.kotu }, { son: e.risk, renk: RENK.risk }, { son: e.izleme, renk: RENK.dikkat }, { son: 90, renk: RENK.iyi }] })}
          <div class="deger">${Math.round(a.deger)}°</div><div class="pano-durum" style="--r:${renk}">${ad}: ${mesaj}</div></div>
        <div class="gosterge">${gosterge({ deger: cei, max: 100, isaretler: [0, 50, H.HEDEF.cei], etiket: 'Tahsilat etkinliği ' + varsa(cei, yuzde),
          dilimler: [{ son: 50, renk: RENK.kotu }, { son: H.HEDEF.cei, renk: RENK.dikkat }, { son: 100, renk: RENK.iyi }] })}
          <div class="deger">${varsa(cei, v => yuzde(v))}</div><div class="ad">Tahsilat etkinliği (CEI)<br>hedef en az ${yuzde(H.HEDEF.cei)}</div></div>
      </div>
      <div class="pano-alt">
        <div><span>Ortalama vade</span><b>${Math.round(a.vade)} gün</b></div>
        <div><span>Ödenmemiş gün${m.var ? ` (${ayAdi(m.aylar[m.aylar.length - 1])})` : ''}</span><b>${varsa(odenmemis, v => ondalik(v) + ' gün')}</b></div>
        <div><span>Ortalama tahsil süresi</span><b>${varsa(sure, v => Math.round(v) + ' gün')}</b></div>
        <div><span>Gecikme olmasaydı açı</span><b>${Math.round(a.referans)}°</b></div>
      </div>
      <p class="formul">Makul Açı = arctan(kâr marjı × 10 ÷ vade). Son ${m.var ? m.aylar.length : 3} ayın toplam ödenmemiş günü${m.var && m.donemOdenmemisGun !== null ? ` (${ondalik(m.donemOdenmemisGun)} gün)` : ''} vadeden uzunsa vade yerine o kullanılır.</p></article>`;
  }

  function metrikler(R) {
    const m = R.metrik;
    const kart = (ad, deger, durum, soru, oneri, formul) => `<article class="kart metrik"><h2>${ad}</h2><div class="deger">${deger}</div>
      ${durum ? `<span class="rozet ${durum}">${{ iyi: 'İyi', dikkat: 'Dikkat', kotu: 'Kötü' }[durum]}</span>` : ''}
      <p>${soru}</p>${oneri ? `<p class="oneri">${oneri}</p>` : ''}<details><summary>Nasıl hesaplandı?</summary><p>${formul}</p></details></article>`;
    const cokIyi = (v, iyi, orta) => (v === null ? '' : v >= iyi ? 'iyi' : v >= orta ? 'dikkat' : 'kotu');
    const azIyi = (v, iyi, orta) => (v === null ? '' : v <= iyi ? 'iyi' : v <= orta ? 'dikkat' : 'kotu');
    const donem = `Dönem: ${m.aylar.map(ayAdi).join(', ')}.`;
    const dCei = cokIyi(m.cei, H.HEDEF.cei, 50), dDevir = cokIyi(m.devirHizi, 6, 3), dErozyon = azIyi(m.erozyon, 25, 60);
    const son = m.odenmemisAylar[m.odenmemisAylar.length - 1], onceki = m.odenmemisAylar[m.odenmemisAylar.length - 2];
    const fark = onceki ? son.odenmemis / son.gun - onceki.odenmemis / onceki.gun : 0;
    const yon = Math.abs(fark) < 0.01 ? 'Önceki aya yakın' : fark > 0 ? 'Önceki aya göre kötüleşti' : 'Önceki aya göre iyileşti';
    return `<div class="metrikler">
      ${kart('Tahsilat etkinliği (CEI)', varsa(m.cei, v => yuzde(v, 1)), dCei, 'Tahsil edilebilecek alacağın ne kadarı tahsil edildi?',
        m.ceiManuel && !m.ceiGecerli ? 'Ayarlara girdiğiniz CEI tutarları dosyalarla tutarsız, bu yüzden sonuç gösterilmiyor.'
          : { iyi: 'Mevcut takip yöntemini sürdürün.', dikkat: 'Vadesi geçen müşterilere düzenli hatırlatma yapın.', kotu: 'Yeni vadeli satıştan önce eski alacakları tahsil edin.' }[dCei],
        `(Dönem başı ${tl(m.BA)} + satış ${tl(m.AKS)} − dönem sonu ${tl(m.TASE)}) ÷ (dönem başı + satış − dönem sonu vadesi gelmemiş ${tl(m.CASE)}). ${donem} ${m.ceiManuel ? 'Dönem başı ve vadesi gelmemiş tutar ayarlardan alındı.' : 'Dönem başı tutar dosyalardan tahmin edildi.'}`)}
      ${kart('Ödenmemiş gün', ondalik(son.odenmemis) + ' gün', '', `${ayAdi(son.ay)} ayının ${son.gun} gününden kaçı tahsil edilemedi? Önceki aydan kalan alacak dahil.`,
        onceki ? `${yon}: ${ayAdi(onceki.ay)} ${ondalik(onceki.odenmemis)} gündü.` : '',
        'Ayın günü − tahsilat ÷ (önceki aydan kalan + satış) × ayın günü.<br>' + m.odenmemisAylar.map(a =>
          `<br><b>${ayAdi(a.ay)}: ${ondalik(a.odenmemis)} gün</b><br>Önceki aydan ${a.devreden < 0 ? 'fazla tahsilat' : 'kalan'} ${tl(Math.abs(a.devreden))}, satış ${tl(a.satis)}, tahsilat ${tl(a.tahsilat)}`).join(''))}
      ${kart('Alacak devir hızı', varsa(m.devirHizi, v => ondalik(v) + ' kez'), dDevir, 'Alacağa bağlanan para yılda kaç kez geri dönüyor?',
        { iyi: 'Sermayeniz hızlı dönüyor.', dikkat: 'Vadeleri kısaltmak nakit kazandırır.', kotu: 'Sermayeniz uzun süre alacakta kalıyor.' }[dDevir],
        `Yıllığa çevrilmiş satış ÷ dönem başı ve sonu alacağın ortalaması. ${donem}`)}
      ${kart('Kâr erozyonu', varsa(m.erozyon, v => yuzde(v, 1)), dErozyon, 'Gecikme maliyeti, açık alacaklardan beklenen kârın ne kadarını götürüyor?',
        { iyi: 'Gecikmeler kârı tehdit etmiyor.', dikkat: 'En eski alacaklardan başlayarak tahsilatı hızlandırın.', kotu: m.erozyon > 100 ? 'Gecikme maliyeti beklenen kârın tamamını aştı.' : 'Gecikme maliyeti kârın büyük kısmını götürüyor.' }[dErozyon],
        `Gecikme maliyeti ${tl(m.maliyet)} ÷ beklenen kâr ${tl(m.kar)}. Maliyet modeli: ${R.ayar.costModel === 'annual' ? 'yıllık ' + yuzde(R.ayar.annualRate, 1) : 'HFM tablosu'}.`)}
    </div>${m.haric.length ? `<p class="alt">Avans bakiyeli müşteriler bu hesaplara dahil değil: ${esc(m.haric.join(', '))}.</p>` : ''}`;
  }

  function aci(R) {
    if (!R.alacak.length) return bos('Alıcı verisi yok', 'Makul Açı, 120 hesap dökümlerinden hesaplanır.');
    if (!R.aci) return bos('Açık alacak yok', 'Hesap tarihinde açık alacak bulunmadığı için Makul Açı hesaplanmadı.', false);
    return aciPanosu(R) + (R.metrik.var ? metrikler(R) : '') + `<article class="kart"><h2>Risk haritası</h2><p class="alt">Her nokta bir açık fatura. Ayrıntı için üzerine gelin.</p>
      <div class="harita">${root.Cizim.riskHaritasi(R.alacak)}<div><ul><li><b>Saat yönünde ilerledikçe</b> gecikme artar.</li><li><b>Merkezden uzaklaştıkça</b> ve nokta büyüdükçe tutar artar.</li><li><b>Renk</b>, gecikme maliyeti düşülünce kârdan ne kaldığını gösterir.</li></ul>
      <div class="aciklama"><span style="--r:var(--iyi-isaret)">Kârın yarısından fazlası duruyor</span><span style="--r:var(--dikkat-isaret)">Kârın yarısından fazlası eridi</span><span style="--r:var(--kotu-isaret)">Kâr kalmadı</span></div></div></div></article>`;
  }

  /* ---------- Aylık tablo ---------- */
  function tablo(R) {
    if (!R.aylar.length) return bos('Henüz veri yok', 'Aylık tablo, yüklenen hareketlerden oluşur.');
    const satir = (cls, ad, l) => `<tr class="${cls}"><td>${ad}</td>${[...l, H.topla(l, v => v)].map(v => `<td>${tutar(v)}</td>`).join('')}</tr>`;
    const bolum = (l, baslik, fat, ode) => {
      if (!l.length) return '';
      const ay = (r, alan) => R.aylar.map(m => r[alan][m] || 0);
      const toplam = alan => R.aylar.map(m => H.topla(l, r => r[alan][m] || 0));
      const F = toplam('inv_m'), O = toplam('pay_m');
      return `<article class="kart"><h2>${baslik}</h2><p class="alt">Her firmada üst satır ${fat}, alt satır ${ode}. Devir bakiyeleri aylara dahil değil.</p><div class="kaydir"><table class="genis">
        <thead><tr><th>Firma</th>${R.aylar.map(m => `<th>${ayAdi(m)}</th>`).join('')}<th>Toplam</th></tr></thead><tbody>
        ${l.map(r => satir('ilk', esc(r.name), ay(r, 'inv_m')) + satir('ikinci', ode, ay(r, 'pay_m'))).join('')}
        ${satir('toplam', 'Toplam ' + fat, F)}${satir('soluk', 'Toplam ' + ode, O)}${satir('soluk', 'Fark', F.map((v, i) => v - O[i]))}</tbody></table></div></article>`;
    };
    return bolum(R.alacak, 'Alıcılar', 'fatura', 'tahsilat') + bolum(R.borc, 'Satıcılar', 'alım', 'ödeme');
  }

  /* ---------- Firma kartları ---------- */
  function firmaKarti(r) {
    const alici = r.tip === 'alacak';
    const dilim = [['gec', '--kotu-isaret', 'Gecikmiş'], ['yak', '--dikkat-isaret', '7 gün içinde'], ['nor', '--iyi-isaret', 'Daha sonra']].filter(([a]) => r[a] > 0);
    const kazanc = alici && r.finansalMaliyet > 0.5 ? `<div class="kazanc"><dl><dt>Beklenen kâr (${yuzde(r.kar, r.kar % 1 ? 1 : 0)})</dt><dd>${tl(r.beklenenKar)}</dd>
      <dt>Gecikme maliyeti</dt><dd>${tl(r.finansalMaliyet)}</dd><dt class="son">${r.netDurum >= 0 ? 'Kalan kâr' : 'Zarar'}</dt><dd class="son">${tl(Math.abs(r.netDurum))}</dd></dl></div>` : '';
    const vade = f => f.gf < 0 ? `${f.gecikme} gün geçti` : f.gf === 0 ? 'bugün' : `${f.gf} gün var`;
    const alt = r.avans ? (alici ? 'Müşteriden alınan avans' : 'Satıcıya verilen avans') : `Açık ${alici ? 'alacak' : 'borç'}, vade ${r.vade} gün`;
    return `<article class="kart firma"><header><div><h2>${esc(r.name)}</h2>${r.fullName !== r.name ? `<p>${esc(r.fullName)}</p>` : ''}</div>${rozet(r)}</header>
      <div class="tutar">${tl(r.avans || r.total)}</div><p class="alt">${alt}</p>
      ${dilim.length ? `<div class="yas-cubuk">${dilim.map(([a, c]) => `<i style="width:${n1(r[a] / r.total * 100)}%;background:var(${c})"></i>`).join('')}</div>
        <dl>${dilim.map(([a, , ad]) => `<dt>${ad}</dt><dd>${tl(r[a])}</dd>`).join('')}</dl>` : ''}${kazanc}
      ${r.open.length ? `<details><summary>${r.open.length} açık ${alici ? 'fatura' : 'alım'}</summary><div class="kaydir"><table><thead><tr><th>Tarih</th><th>Vade</th><th>Kalan</th></tr></thead><tbody>
        ${r.open.map(f => `<tr><td>${gunYaz(f.d)}<small title="${esc(f.desc)}">${esc(f.desc)}</small></td><td>${vade(f)}</td><td>${tl(f.rem)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}</article>`;
  }

  function liste(l, arama) {
    if (!l.length) return bos('Henüz veri yok', 'Firmalar, dosya yüklenince burada listelenir.');
    const kucuk = s => String(s).toLocaleLowerCase('tr-TR');
    const q = kucuk(arama.trim());
    const bulunan = l.filter(r => kucuk(r.name + ' ' + r.fullName).includes(q));
    return bulunan.length ? bulunan.map(firmaKarti).join('') : bos('Eşleşen firma yok', 'Aramayı değiştirip yeniden deneyin.', false);
  }

  /* ---------- Veri ve ayarlar ---------- */
  function mutabakat(R) {
    const l = [...R.alacak, ...R.borc];
    if (!l.length) return '';
    // Muavindeki gibi yönlü yazılır: B borç bakiyesi, A alacak bakiyesi.
    const yonlu = n => (Math.abs(n) < 0.5 ? YOK : `${tl(Math.abs(n))} ${n > 0 ? 'B' : 'A'}`);
    const durum = ({ uyumlu, fark }) => uyumlu === null ? '<span class="rozet">Karşılaştırılamadı</span>'
      : uyumlu ? '<span class="rozet iyi">Tutuyor</span>' : `<span class="rozet kotu">${tl(Math.abs(fark))} fark</span>`;
    return `<h2>Muavin mutabakatı</h2><p class="alt">Dosyadaki son bakiye ile hareketlerden hesaplanan bakiye karşılaştırılır. B borç, A alacak bakiyesidir.</p>
      <div class="kaydir"><table class="genis"><thead><tr><th>Firma</th><th>Hesaplanan bakiye</th><th>Dosyadaki bakiye</th><th>Sonuç</th></tr></thead><tbody>
      ${l.map(r => `<tr><td>${esc(r.name)}</td><td>${yonlu(r.mutabakat.hareketNeti)}</td><td>${r.mutabakat.reported === null ? YOK : yonlu(r.mutabakat.reported)}</td><td>${durum(r.mutabakat)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function yuklemeRaporu(y) {
    const kutu = (cls, l) => (l.length ? `<div class="not-kutu ${cls}"><span>${l.map(esc).join('<br>')}</span></div>` : '');
    return kutu('iyi', y.tamam) + kutu('', y.bilgi) + kutu('dikkat', y.dikkat) + kutu('kotu', y.hata);
  }

  function elleListe(raw) {
    const l = ['alacak', 'borc'].flatMap(tip => Object.values(raw[tip]).flatMap(f => f.txs.map((t, i) => ({ tip, f, t, i })).filter(x => x.t.manual)));
    if (!l.length) return '';
    return `<br><div class="kaydir"><table class="genis"><thead><tr><th>Elle eklenenler</th><th>İşlem</th><th>Tarih</th><th>Tutar</th><th></th></tr></thead><tbody>${l.map(({ tip, f, t, i }) => {
      const fatura = tip === 'alacak' ? t.b > 0 : t.a > 0;
      return `<tr><td>${esc(f.name)}</td><td>${fatura ? 'Fatura' : tip === 'alacak' ? 'Tahsilat' : 'Ödeme'}</td><td>${gunYaz(t.d)}</td><td>${tl(t.b || t.a)}</td>
        <td><button type="button" class="dugme kucuk" data-is="elle-sil" data-tip="${tip}" data-id="${esc(f.id)}" data-sira="${i}">Sil</button></td></tr>`;
    }).join('')}</tbody></table></div>`;
  }

  function kurallar(raw, rules) {
    const bolum = (tip, ad) => {
      const l = Object.values(raw[tip]).sort((x, y) => x.name.localeCompare(y.name, 'tr'));
      if (!l.length) return '';
      return `<div class="kural-baslik">${ad}</div><div class="kural bas"><span>Firma</span><span>Vade (gün)</span><span>${tip === 'alacak' ? 'Kâr marjı (%)' : ''}</span><span></span></div>` + l.map(f => {
        const k = H.kuraliDuzelt(rules[f.id]);
        const alan = (a, adim, max, et) => `<input type="number" min="0" max="${max}" step="${adim}" value="${k[a]}" data-kural="${a}" data-id="${esc(f.id)}" aria-label="${esc(f.name)} ${et}">`;
        return `<div class="kural"><span title="${esc(f.fullName)}">${esc(f.name)}</span>${alan('vade', 1, 365, 'vade')}${tip === 'alacak' ? alan('kar', 0.5, 100, 'kâr marjı') : '<span></span>'}
          <button class="dugme kucuk" data-is="firma-sil" data-tip="${tip}" data-id="${esc(f.id)}">Kaldır</button></div>`;
      }).join('');
    };
    return bolum('alacak', 'Alıcılar') + bolum('borc', 'Satıcılar') || '<p class="alt">Firmalar, dosya yüklenince burada listelenir.</p>';
  }

  root.Ekran = { ayAdi, uyarilar, ozet, aci, tablo, liste, mutabakat, yuklemeRaporu, elleListe, kurallar };
})(self);
