/*
 * charts.js — grafik gelombang PPG live (Smoothie Charts) & grafik tren (Chart.js).
 */
var Grafik = (function () {
  var cfg = CONFIG.ppg;
  var jendelaMs = cfg.jendelaDetik * 1000;

  var chart = null;
  var seri = null;
  var canvas = null;

  var WARNA_PPG = '#0884c7';
  var adaJari = true;
  var dtNominal = 1000 / cfg.sampleRate;
  var dt = dtNominal;
  var tsBerikut = null;
  var tsTerakhir = 0;
  var riwayatPaket = [];

  /* ------------------------------------------------------------------
   * Filter PPG: penghapus offset DC + penghalus
   * ------------------------------------------------------------------ */
  var filter = (function () {
    var bufBase = [], jumlahBase = 0;
    var bufHalus = [], jumlahHalus = 0;

    function reset() {
      bufBase = []; jumlahBase = 0;
      bufHalus = []; jumlahHalus = 0;
    }

    function proses(x) {
      if (x < cfg.ambangMentahMin) {
        reset();
        return 0;
      }
      if (bufBase.length) {
        var baseLama = jumlahBase / bufBase.length;
        if (Math.abs(x - baseLama) > cfg.lonjakanRelatif * baseLama) {
          reset();
        }
      }

      bufBase.push(x);
      jumlahBase += x;
      if (bufBase.length > cfg.jendelaBaseline) {
        jumlahBase -= bufBase.shift();
      }
      var ac = x - jumlahBase / bufBase.length;

      bufHalus.push(ac);
      jumlahHalus += ac;
      if (bufHalus.length > cfg.jendelaHalus) {
        jumlahHalus -= bufHalus.shift();
      }
      var y = jumlahHalus / bufHalus.length;
      return CONFIG.invertPpg ? -y : y;
    }

    return { proses: proses, reset: reset };
  })();

  /* ------------------------------------------------------------------
   * Laju sampel nyata (sampel/detik)
   * ------------------------------------------------------------------ */
  function catatPaket(sekarang, n) {
    riwayatPaket.push({ t: sekarang, n: n });
    while (riwayatPaket.length && sekarang - riwayatPaket[0].t > 3000) {
      riwayatPaket.shift();
    }
  }

  function hitungLaju() {
    if (riwayatPaket.length < 5) { return null; }
    var awal = riwayatPaket[0].t;
    var akhir = riwayatPaket[riwayatPaket.length - 1].t;
    if (akhir - awal < 1000) { return null; }
    var jumlah = 0;
    for (var i = 1; i < riwayatPaket.length; i++) {
      jumlah += riwayatPaket[i].n;
    }
    return jumlah * 1000 / (akhir - awal);
  }

  /* ------------------------------------------------------------------
   * Skala sumbu Y
   * ------------------------------------------------------------------ */
  function rentangY(r) {
    if (!isFinite(r.min) || !isFinite(r.max)) { return r; }
    var tengah = (r.max + r.min) / 2;
    var rentang = Math.max(r.max - r.min, 40);
    var ruang = rentang * 0.18;
    return { min: tengah - rentang / 2 - ruang, max: tengah + rentang / 2 + ruang };
  }

  function perbaruiWarnaGaris() {
    var lebar = canvas.offsetWidth || 1;
    var ctx = canvas.getContext('2d');
    var gradasi = ctx.createLinearGradient(0, 0, lebar, 0);
    gradasi.addColorStop(0, 'rgba(8, 132, 199, 0.12)');
    gradasi.addColorStop(0.5, 'rgba(8, 132, 199, 0.75)');
    gradasi.addColorStop(1, WARNA_PPG);
    chart.seriesSet[0].options.strokeStyle = gradasi;
  }

  function sesuaikanUkuran() {
    var lebar = canvas.offsetWidth;
    if (!lebar) { return; }
    chart.options.millisPerPixel = jendelaMs / lebar;
    perbaruiWarnaGaris();
  }

  /* ------------------------------------------------------------------
   * API publik PPG
   * ------------------------------------------------------------------ */
  function init(elemenCanvas) {
    canvas = elemenCanvas;
    chart = new SmoothieChart({
      responsive: true,
      millisPerPixel: 10,
      interpolation: 'linear',
      scaleSmoothing: 0.18,
      limitFPS: 60,
      grid: {
        fillStyle: 'rgba(0, 0, 0, 0)',
        strokeStyle: 'rgba(0, 0, 0, 0.06)',
        lineWidth: 1,
        sharpLines: true,
        millisPerLine: 1000,
        verticalSections: 4,
        borderVisible: false
      },
      labels: { disabled: true },
      yRangeFunction: rentangY
    });

    seri = new TimeSeries({ resetBounds: true, resetBoundsInterval: 1500 });
    chart.addTimeSeries(seri, { strokeStyle: WARNA_PPG, lineWidth: 2.4 });
    chart.streamTo(canvas, cfg.delayRenderMs);

    sesuaikanUkuran();
    if (window.ResizeObserver) {
      new ResizeObserver(sesuaikanUkuran).observe(canvas);
    } else {
      window.addEventListener('resize', sesuaikanUkuran);
    }
  }

  function tambahSampel(sampel) {
    var n = sampel.length;
    if (!seri || !n) { return; }
    var sekarang = Date.now();
    catatPaket(sekarang, n);

    var laju = hitungLaju();
    if (laju) {
      dt += (1000 / laju - dt) * 0.05;
      dt = Math.min(Math.max(dt, dtNominal / 4), dtNominal * 4);
    }

    var galat = tsBerikut === null ? Infinity : sekarang - (tsBerikut + (n - 1) * dt);
    if (Math.abs(galat) > 1000) {
      tsBerikut = Math.max(sekarang - (n - 1) * dt, tsTerakhir + dt);
    } else {
      tsBerikut = Math.max(tsBerikut + galat * 0.1, tsTerakhir + dt * 0.5);
    }

    for (var i = 0; i < n; i++) {
      var nilai;
      if (adaJari) {
        nilai = filter.proses(sampel[i]);
      } else {
        filter.reset();
        nilai = 0;
      }
      seri.append(tsBerikut, nilai);
      tsTerakhir = tsBerikut;
      tsBerikut += dt;
    }
  }

  function aturJari(ada) {
    if (ada && !adaJari) {
      filter.reset();
    }
    adaJari = !!ada;
  }

  function lajuSampel() {
    if (!riwayatPaket.length) { return null; }
    if (Date.now() - riwayatPaket[riwayatPaket.length - 1].t > cfg.sinyalHilangMs) {
      return null;
    }
    return hitungLaju();
  }

  /** Bersihkan seluruh titik gelombang PPG dan filter saat tombol Reset ditekan. */
  function resetPpg() {
    filter.reset();
    riwayatPaket = [];
    tsBerikut = null;
    tsTerakhir = 0;
    dt = dtNominal;
    if (seri) {
      if (typeof seri.clear === 'function') {
        seri.clear();
      } else if (Array.isArray(seri.data)) {
        seri.data.length = 0;
      }
    }
  }

  /* ------------------------------------------------------------------
   * Grafik tren (Chart.js)
   * ------------------------------------------------------------------ */
  var tren = { chart: null, waktu: [], satuan: '', status: [] };

  var WARNA_STATUS = {
    normal:  { penuh: '#1f9d55', pudar: 'rgba(31, 157, 85, 0.35)' },
    waspada: { penuh: '#e08a0b', pudar: 'rgba(224, 138, 11, 0.38)' },
    bahaya:  { penuh: '#e5484d', pudar: 'rgba(229, 72, 77, 0.38)' }
  };
  var LABEL_STATUS = { normal: 'Normal', waspada: 'Waspada', bahaya: 'Bahaya' };

  function dua(n) { return (n < 10 ? '0' : '') + n; }

  function jamMenit(ms, detik) {
    var d = new Date(ms);
    return dua(d.getHours()) + ':' + dua(d.getMinutes()) + (detik ? ':' + dua(d.getSeconds()) : '');
  }

  function initTren(elemenCanvas) {
    Chart.defaults.font.family = "'Manrope', system-ui, -apple-system, 'Segoe UI', sans-serif";
    Chart.defaults.font.size = 12;
    Chart.defaults.color = '#8b8f97';

    tren.chart = new Chart(elemenCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: [],
        datasets: [{
          data: [],
          backgroundColor: [],
          borderRadius: 3,
          borderSkipped: false,
          maxBarThickness: 5,
          categoryPercentage: 0.9,
          barPercentage: 0.5
        }]
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 6, right: 4 } },
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: {
              autoSkip: false,
              maxRotation: 0,
              callback: function (nilai, indeks) {
                var t = tren.waktu[indeks];
                return t !== undefined && new Date(t).getSeconds() === 0 ? jamMenit(t, false) : '';
              }
            }
          },
          y: {
            grid: { color: '#efefef', drawTicks: false },
            border: { display: false },
            ticks: { padding: 10, maxTicksLimit: 8 }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#151515',
            padding: { x: 14, y: 10 },
            cornerRadius: 14,
            displayColors: false,
            caretSize: 7,
            titleFont: { weight: '500', size: 12 },
            bodyFont: { weight: '600', size: 16 },
            titleColor: 'rgba(255, 255, 255, 0.7)',
            callbacks: {
              title: function (item) {
                var t = tren.waktu[item[0].dataIndex];
                return t === undefined ? '' : jamMenit(t, true);
              },
              label: function (item) {
                if (item.raw === null) { return ''; }
                var st = tren.status[item.dataIndex];
                return Math.round(item.raw) + ' ' + tren.satuan + (st ? ' · ' + LABEL_STATUS[st] : '');
              }
            }
          }
        }
      }
    });
  }

  function perbaruiTren(data, skala, satuan, statusDari) {
    if (!tren.chart) { return; }
    tren.waktu = data.map(function (d) { return d.t; });
    tren.satuan = satuan;

    var nilai = data.map(function (d) { return d.nilai; });
    var indeksTerakhir = -1;
    var min = skala.min, maks = skala.max;
    nilai.forEach(function (v, i) {
      if (v === null) { return; }
      indeksTerakhir = i;
      min = Math.min(min, Math.floor(v - 5));
      maks = Math.max(maks, Math.ceil(v + 5));
    });

    var ds = tren.chart.data.datasets[0];
    tren.chart.data.labels = tren.waktu.map(function (t) { return jamMenit(t, true); });
    ds.data = nilai;
    tren.status = nilai.map(function (v) {
      return v === null ? null : statusDari(v);
    });
    ds.backgroundColor = nilai.map(function (v, i) {
      var warna = WARNA_STATUS[tren.status[i]] || WARNA_STATUS.normal;
      return i === indeksTerakhir ? warna.penuh : warna.pudar;
    });

    var langkah = satuan === '%' ? 5 : 20;
    min = Math.floor(min / langkah) * langkah;
    maks = Math.ceil(maks / langkah) * langkah;
    if (satuan === '%') { maks = Math.min(maks, 100); }
    tren.chart.options.scales.y.min = min;
    tren.chart.options.scales.y.max = maks;
    tren.chart.options.scales.y.ticks.stepSize = langkah;
    tren.chart.update('none');
  }

  function jedaPpg() {
    if (chart) { chart.stop(); }
  }

  function lanjutPpg() {
    if (chart) {
      chart.start();
      sesuaikanUkuran();
    }
  }

  return {
    init: init,
    jedaPpg: jedaPpg,
    lanjutPpg: lanjutPpg,
    resetPpg: resetPpg,
    tambahSampel: tambahSampel,
    aturJari: aturJari,
    lajuSampel: lajuSampel,
    initTren: initTren,
    perbaruiTren: perbaruiTren
  };
})();