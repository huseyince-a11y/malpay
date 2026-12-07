/* SVG göstergeler, risk haritası ve Chart.js grafikleri. */
(function (root) {
  'use strict';
  const H = root.Hesap;

  const tl = n => (Math.round(n) || 0).toLocaleString('tr-TR') + ' ₺';
  const kisa = n => {
    const m = Math.abs(n);
    const yaz = (v, ek) => v.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ek;
    return m >= 1e6 ? yaz(n / 1e6, ' Mn') : m >= 1e3 ? yaz(n / 1e3, ' Bin') : yaz(n, '');
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const gunYaz = d => d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  // Gösterge panosu her iki temada da koyu zeminli olduğu için renkleri sabittir.
  const RENK = { kotu: '#ea5455', risk: '#f2884b', dikkat: '#eab82e', iyi: '#24b57c' };

  const n2 = x => x.toFixed(2);
  const nokta = (cx, cy, r, derece) => {
    const a = derece * Math.PI / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  // a0'dan a1'e saat yönünde yay; başlangıç noktasına gitme komutu dahil değildir.
  const yay = (cx, cy, r, a0, a1) => {
    const [x, y] = nokta(cx, cy, r, a1);
    return `A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${n2(x)} ${n2(y)}`;
  };

  // Yarım daire gösterge: solda 0, sağda max. deger null ise ibre çizilmez.
  function gosterge({ deger, max, dilimler, isaretler = [], birim = '', etiket = '' }) {
    const cx = 150, cy = 140, r = 108;
    const derece = v => 180 + Math.min(Math.max(v / max, 0), 1) * 180;
    let bas = 0;
    const yaylar = dilimler.map(d => {
      const a0 = derece(bas) + 0.6, a1 = derece(d.son) - 0.6;
      bas = d.son;
      const [x, y] = nokta(cx, cy, r, a0);
      return `<path d="M${n2(x)} ${n2(y)}${yay(cx, cy, r, a0, a1)}" stroke="${d.renk}" stroke-width="18" fill="none"/>`;
    }).join('');
    const yazilar = isaretler.map(v => {
      const [x, y] = nokta(cx, cy, r + 23, derece(v));
      return `<text x="${n2(x)}" y="${n2(y + 4)}" font-size="11" text-anchor="middle">${v}${birim}</text>`;
    }).join('');
    const ibre = deger === null ? '' : `<g transform="rotate(${n2(derece(deger) - 180)} ${cx} ${cy})">
        <path d="M${cx - r + 20} ${cy}L${cx} ${cy - 6}V${cy + 6}Z" fill="#f4f7fc"/></g>
      <circle cx="${cx}" cy="${cy}" r="10" fill="#f4f7fc"/>`;
    return `<svg viewBox="0 0 300 158" role="img" aria-label="${esc(etiket)}">${yaylar}${yazilar}${ibre}</svg>`;
  }

  /* Risk haritası: açı gecikme (12 yönünden saat yönüne), merkeze uzaklık ve boyut tutardır.
     0-120 gün 300 dereceye yayılır; daha eskiler 300-345 derecede toplanır ki "Vadesinde" ile çakışmasın. */
  const gecikmeAcisi = g => -90 + (g <= 120 ? g * 2.5 : 300 + Math.min(Math.log2(g / 120) / 2, 1) * 45);

  function riskDurumu(f) {
    if (f.gecikme === 0 || f.netDurum > f.beklenenKar / 2) return 'iyi';
    return f.netDurum > 0 ? 'dikkat' : 'kotu';
  }

  function riskHaritasi(alicilar) {
    const C = 260, R = 205;
    const faturalar = alicilar.flatMap(r => r.open.map(f => ({ ...f, firma: r.name }))).sort((x, y) => y.rem - x.rem);
    const max = faturalar[0].rem;

    const dilim = [[0, 30], [30, 60], [60, 90], [90, 120], [120, 480]].map(([a, b], i) => {
      const a0 = gecikmeAcisi(a), a1 = gecikmeAcisi(b), [x, y] = nokta(C, C, R, a0);
      return `<path d="M${C} ${C}L${n2(x)} ${n2(y)}${yay(C, C, R, a0, a1)}Z" fill="var(--yazi-2)" fill-opacity="${(0.05 + i * 0.045).toFixed(3)}" stroke="var(--kart)" stroke-width="2"/>`;
    }).join('');

    const yazi = [[0, 'Vadesinde'], [30, '30 gün'], [60, '60 gün'], [90, '90 gün'], [120, '120 gün'], [480, '480 gün+']].map(([g, t]) => {
      const a = gecikmeAcisi(g), [x, y] = nokta(C, C, R + 14, a), c = Math.cos(a * Math.PI / 180);
      return `<text x="${n2(x)}" y="${n2(y + 4)}" text-anchor="${c > 0.1 || g === 0 ? 'start' : 'end'}">${t}</text>`;
    }).join('');

    const noktalar = faturalar.map(f => {
      const oran = Math.sqrt(f.rem / max);
      const [x, y] = nokta(C, C, 30 + oran * (R - 50), gecikmeAcisi(f.gecikme));
      const ipucu = `<b>${esc(f.firma)}</b><br>${gunYaz(f.d)} tarihli ${f.isOpening ? 'devir' : 'fatura'}<br>Açık: ${tl(f.rem)}<br>` +
        (f.gecikme ? `${f.gecikme} gün gecikti` : 'Vadesi geçmedi') +
        `<br>Beklenen kâr: ${tl(f.beklenenKar)}<br>Gecikme maliyeti: ${tl(f.finansalMaliyet)}`;
      return `<circle class="nokta" cx="${n2(x)}" cy="${n2(y)}" r="${n2(5 + oran * 9)}" fill="var(--${riskDurumu(f)}-isaret)" data-ipucu="${esc(ipucu)}"/>`;
    }).join('');

    return `<svg viewBox="-40 20 600 480" role="img" aria-label="Açık alacak risk haritası, ${faturalar.length} fatura">${dilim}${yazi}${noktalar}</svg>`;
  }

  /* ---------- Chart.js ---------- */
  const acik = {};

  function grafik(id, tur, etiketler, seriler, { yatay = false, yukseklik = 300, ipucuEk } = {}) {
    const tuval = document.getElementById(id);
    acik[id]?.destroy();
    tuval.parentElement.style.height = yukseklik + 'px';
    const css = getComputedStyle(document.documentElement);
    const v = ad => css.getPropertyValue(ad).trim();
    const yazi = { family: 'Inter, system-ui, sans-serif', size: 12 };
    const degerEkseni = {
      beginAtZero: true, border: { display: false }, grid: { color: v('--izgara') },
      ticks: { color: v('--yazi-2'), font: yazi, maxTicksLimit: 6, callback: kisa }
    };
    const adEkseni = {
      border: { color: v('--cizgi') }, grid: { display: false },
      ticks: { color: v('--yazi-2'), font: yazi, autoSkip: !yatay, maxRotation: 0 }
    };
    acik[id] = new root.Chart(tuval, {
      type: tur,
      plugins: [lejantBoslugu],
      data: {
        labels: etiketler,
        datasets: seriler.map((s, i) => {
          const renk = v('--seri-' + (s.renk || i + 1));
          const ortak = { label: s.ad, data: s.veri };
          return tur === 'line'
            ? { ...ortak, borderColor: renk, backgroundColor: renk + '1a', fill: true, borderWidth: 2, pointRadius: 4, pointBackgroundColor: renk, pointBorderColor: v('--kart'), pointBorderWidth: 2 }
            : { ...ortak, backgroundColor: renk, borderColor: v('--kart'), borderWidth: yatay ? { top: 1, bottom: 1 } : { left: 1, right: 1 }, borderRadius: 4, maxBarThickness: 24 };
        })
      },
      options: {
        responsive: true, maintainAspectRatio: false, indexAxis: yatay ? 'y' : 'x', animation: false,
        interaction: { mode: 'index', intersect: false, axis: yatay ? 'y' : 'x' },
        scales: yatay ? { x: degerEkseni, y: adEkseni } : { x: adEkseni, y: degerEkseni },
        plugins: {
          legend: { align: 'start', labels: { color: v('--yazi-2'), font: yazi, boxWidth: 10, boxHeight: 10, generateLabels: lejant } },
          tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${tl(c.raw)}`, ...(ipucuEk && { footer: ipucuEk }) } }
        }
      }
    });
  }

  // Chart.js lejantla çizim alanı arasına boşluk bırakmaz.
  const lejantBoslugu = {
    id: 'lejantBoslugu',
    beforeInit(g) {
      const sigdir = g.legend.fit;
      g.legend.fit = function () { sigdir.call(this); this.height += 12; };
    }
  };

  // Çizgi grafikte dolgu saydam olduğundan lejant kutusu çizgi rengiyle boyanır.
  function lejant(g) {
    return root.Chart.defaults.plugins.legend.labels.generateLabels(g).map((l, i) => {
      const d = g.data.datasets[i], renk = g.config.type === 'line' ? d.borderColor : d.backgroundColor;
      return { ...l, fillStyle: renk, strokeStyle: renk, lineWidth: 0 };
    });
  }

  function grafikleriCiz(R, ayAdi) {
    const ayTopla = alan => R.aylar.map(m => H.topla(R.alacak, r => r[alan][m] || 0));
    grafik('c-trend', 'line', R.aylar.map(ayAdi), [
      { ad: 'Fatura', veri: ayTopla('inv_m') }, { ad: 'Tahsilat', veri: ayTopla('pay_m') }
    ], { ipucuEk: o => (o.length === 2 ? 'Fark: ' + tl(o[0].raw - o[1].raw) : '') });
    grafik('c-yas', 'bar', H.YAS_DILIMLERI.map(y => y.ad), [
      { ad: 'Alacak', veri: R.yas.alacak }, { ad: 'Borç', veri: R.yas.borc, renk: 3 }
    ]);
    const firmalar = (id, l, adlar) => grafik(id, 'bar', l.map(r => r.name), [
      { ad: adlar[0], veri: l.map(r => r.faturaToplam) }, { ad: adlar[1], veri: l.map(r => r.odemeToplam) }, { ad: 'Açık', veri: l.map(r => r.total) }
    ], { yatay: true, yukseklik: Math.max(220, 80 + l.length * 54) });
    firmalar('c-alici', R.alacak, ['Fatura', 'Tahsilat']);
    firmalar('c-satici', R.borc, ['Alım', 'Ödeme']);
  }

  root.Cizim = { RENK, tl, esc, gunYaz, gosterge, riskHaritasi, grafikleriCiz };
})(self);
