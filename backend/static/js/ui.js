/*
 * ui.js — pengaturan tampilan (DOM) dashboard Monitor.
 *
 *   - Panel angka besar BPM & SpO2 + status klasifikasi sesuai monitor.ino
 *   - Kartu status sistem (koneksi Flask, koneksi ESP32, siklus pengukuran)
 *   - Kontrol tombol: Play, Stop, Reset, Export CSV, Suara Hasil (TTS), Layar Penuh
 *   - Statistik sesi, grafik tren, dan identitas subjek (Nama & Usia)
 */
var Tampilan = (function () {
  var el = {};
  var aksi = {};

  var SATUAN = { bpm: 'bpm', spo2: '%' };

  function $(id) {
    return document.getElementById(id);
  }

  function setTeks(elemen, teks) {
    if (elemen && elemen.textContent !== teks) {
      elemen.textContent = teks;
    }
  }

  function setData(elemen, nama, nilai) {
    if (elemen && elemen.getAttribute('data-' + nama) !== nilai) {
      elemen.setAttribute('data-' + nama, nilai);
    }
  }

  function setTampil(elemen, tampil) {
    if (elemen && elemen.hidden === tampil) {
      elemen.hidden = !tampil;
    }
  }

  function detik(ms) {
    return Math.max(0, Math.floor(ms / 1000));
  }

  function dua(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function jam(ms) {
    var d = new Date(ms);
    return dua(d.getHours()) + ':' + dua(d.getMinutes()) + ':' + dua(d.getSeconds());
  }

  function durasi(ms) {
    var s = detik(ms);
    var j = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    return (j ? j + ':' + dua(m) : dua(m)) + ':' + dua(s % 60);
  }

  function angka(n, desimal) {
    return Number(n).toLocaleString('id-ID', {
      minimumFractionDigits: desimal,
      maximumFractionDigits: desimal
    });
  }

  /* ------------------------------------------------------------------
   * Klasifikasi status WAJIB SAMA dengan monitor.ino
   * ------------------------------------------------------------------ */
  function klasifikasi(param, nilai) {
    if (param === 'bpm') {
      if (nilai < 60) { return 'waspada'; }   // Rendah (Kuning)
      if (nilai <= 100) { return 'normal'; }  // Normal (Hijau)
      return 'bahaya';                        // Tinggi (Merah)
    }
    if (param === 'spo2') {
      if (nilai >= 95) { return 'normal'; }   // Normal (Hijau)
      if (nilai >= 90) { return 'waspada'; }  // Agak rendah (Kuning)
      return 'bahaya';                        // Rendah (Merah)
    }
    return 'netral';
  }

  function labelKategori(param, nilai) {
    if (param === 'bpm') {
      if (nilai < 60) { return 'Rendah'; }
      if (nilai <= 100) { return 'Normal'; }
      return 'Tinggi';
    }
    if (param === 'spo2') {
      if (nilai >= 95) { return 'Normal'; }
      if (nilai >= 90) { return 'Agak rendah'; }
      return 'Rendah';
    }
    return '--';
  }

  function teksRentangNormal(param) {
    var b = CONFIG.batas[param];
    var satuan = param === 'spo2' ? '%' : ' bpm';
    if (b.normalMin != null && b.normalMax != null) {
      return 'Normal ' + b.normalMin + '–' + b.normalMax + satuan;
    }
    if (b.normalMin != null) {
      return 'Normal ≥ ' + b.normalMin + satuan;
    }
    return 'Normal ≤ ' + b.normalMax + satuan;
  }

  /* Bar rentang: segmen dibentuk dari CONFIG.batas */
  function bangunBar(param) {
    var jalur = $('bar-' + param + '-jalur');
    if (!jalur) { return; }

    var skala = CONFIG.skalaBar[param];
    var b = CONFIG.batas[param];
    var titik = [skala.min];
    [b.waspadaMin, b.normalMin, b.normalMax, b.waspadaMax].forEach(function (v) {
      if (v != null && v > skala.min && v < skala.max) {
        titik.push(v);
      }
    });
    titik.push(skala.max);
    titik.sort(function (a, c) { return a - c; });

    jalur.innerHTML = '';
    for (var i = 0; i < titik.length - 1; i++) {
      var lebar = titik[i + 1] - titik[i];
      if (lebar <= 0) { continue; }
      var seg = document.createElement('span');
      seg.className = 'bar__seg';
      seg.setAttribute('data-status', klasifikasi(param, (titik[i] + titik[i + 1]) / 2));
      seg.setAttribute('data-min', titik[i]);
      seg.setAttribute('data-maks', titik[i + 1]);
      seg.style.flexGrow = String(lebar);
      jalur.appendChild(seg);
    }
  }

  function posisiBar(param, nilai) {
    var skala = CONFIG.skalaBar[param];
    var p = (nilai - skala.min) / (skala.max - skala.min);
    return Math.min(Math.max(p, 0), 1) * 100;
  }

  /* ------------------------------------------------------------------
   * Notifikasi singkat (Toast)
   * ------------------------------------------------------------------ */
  var timerToast = null;
  function toast(teks) {
    if (!el.toast) { return; }
    setTeks(el.toast, teks);
    el.toast.hidden = false;
    el.toast.classList.remove('is-muncul');
    void el.toast.offsetWidth;
    el.toast.classList.add('is-muncul');
    clearTimeout(timerToast);
    timerToast = setTimeout(function () { el.toast.hidden = true; }, 2800);
  }

  /* ------------------------------------------------------------------
   * Inisialisasi & event tombol
   * ------------------------------------------------------------------ */
  function init(urlWs, aksiApp) {
    aksi = aksiApp || {};
    [
      'koneksi', 'koneksi-label', 'sumber-data', 'sensor', 'sensor-judul', 'sensor-info',
      'hero-eyebrow', 'tombol-mulai', 'tombol-stop', 'tombol-reset', 'tombol-reset-teks',
      'tombol-alarm', 'tombol-alarm-label', 'tombol-layar',
      'ppg-overlay', 'ppg-overlay-judul', 'ppg-overlay-info', 'ppg-live', 'ppg-live-teks', 'ppg-laju',
      'stat-durasi', 'stat-jumlah', 'tren-nilai', 'tren-satuan', 'tren-kosong',
      'input-nama', 'input-umur', 'sesi-mulai', 'sesi-jumlah', 'sesi-valid',
      'toast'
    ].forEach(function (id) {
      el[id.replace(/-([a-z0-9])/g, function (_, c) { return c.toUpperCase(); })] = $(id);
    });

    ['bpm', 'spo2'].forEach(function (param) {
      el[param] = {
        kartu: $('kartu-' + param),
        angka: $('nilai-' + param),
        status: $('status-' + param),
        rentang: $('rentang-' + param),
        penanda: $('bar-' + param + '-penanda'),
        statRata: $('stat-' + param + '-rata'),
        statMin: $('stat-' + param + '-min'),
        statMaks: $('stat-' + param + '-maks')
      };
      setTeks(el[param].rentang, teksRentangNormal(param));
      bangunBar(param);
    });

    setTeks(el.sumberData, urlWs);

    var jendela = String(CONFIG.ppg.jendelaDetik);
    setTeks($('ppg-jendela'), jendela);
    document.querySelectorAll('.ppg__sumbu-jendela').forEach(function (n) { setTeks(n, jendela); });
    setTeks($('tren-menit'), String(CONFIG.tren.jendelaMenit));
    document.querySelectorAll('.tren-menit-teks').forEach(function (n) { setTeks(n, String(CONFIG.tren.jendelaMenit)); });

    pasangEvent();
    pasangScrollHeader();
  }

  function panggil(nama) {
    var args = Array.prototype.slice.call(arguments, 1);
    if (typeof aksi[nama] === 'function') {
      return aksi[nama].apply(null, args);
    }
    return undefined;
  }

  function pasangEvent() {
    if (el.tombolMulai) {
      el.tombolMulai.addEventListener('click', function () { panggil('mulai'); });
    }
    if (el.tombolStop) {
      el.tombolStop.addEventListener('click', function () { panggil('stop'); });
    }
    if (el.tombolReset) {
      el.tombolReset.addEventListener('click', function () { panggil('reset'); });
    }
    if (el.tombolAlarm) {
      el.tombolAlarm.addEventListener('click', function () { panggil('tombolAlarm'); });
    }
    if (el.tombolLayar) {
      el.tombolLayar.addEventListener('click', function () { panggil('layarPenuh'); });
    }

    var tombolExport = $('tombol-export');
    if (tombolExport) {
      tombolExport.addEventListener('click', function () { panggil('export'); });
    }

    document.querySelectorAll('.segmen__item').forEach(function (tombol) {
      tombol.addEventListener('click', function () {
        document.querySelectorAll('.segmen__item').forEach(function (t) {
          t.classList.toggle('is-aktif', t === tombol);
        });
        panggil('paramTren', tombol.getAttribute('data-param'));
      });
    });

    function subjekBerubah() {
      panggil('subjek', el.inputNama ? el.inputNama.value : '', el.inputUmur ? el.inputUmur.value : '');
    }
    if (el.inputNama) { el.inputNama.addEventListener('input', subjekBerubah); }
    if (el.inputUmur) { el.inputUmur.addEventListener('input', subjekBerubah); }
  }

  function pasangScrollHeader() {
    document.body.setAttribute('data-tampilan', 'monitor');
    var dijadwalkan = false;
    window.addEventListener('scroll', function () {
      if (dijadwalkan) { return; }
      dijadwalkan = true;
      requestAnimationFrame(function () {
        dijadwalkan = false;
        var topbar = $('topbar');
        if (topbar) {
          topbar.classList.toggle('is-menggulir', window.scrollY > 4);
        }
      });
    }, { passive: true });
  }

  /* ------------------------------------------------------------------
   * Render status koneksi & siklus pengukuran dari ESP32
   * ------------------------------------------------------------------ */
  function renderKoneksi(k) {
    var mode, label;
    if (k.koneksi === 'terhubung') {
      mode = 'terhubung';
      label = 'Terhubung';
    } else if (k.koneksi === 'menghubungkan' && k.percobaanUlang === 0) {
      mode = 'menghubungkan';
      label = 'Menghubungkan';
    } else {
      mode = 'terputus';
      label = 'Terputus';
    }
    setData(el.koneksi, 'status', mode);
    setTeks(el.koneksiLabel, label);
  }

  function renderSensor(k) {
    var mode = 'menghubungkan';
    var judul = 'Menghubungkan…';
    var info = 'Menunggu koneksi ke server Flask';

    if (k.koneksi !== 'terhubung') {
      mode = k.pernahTerhubung || k.percobaanUlang > 0 ? 'terputus' : 'menghubungkan';
      judul = mode === 'terputus' ? 'Koneksi ke Flask terputus' : 'Menghubungkan…';
      info = mode === 'terputus'
        ? 'Menyambung ulang · percobaan ke-' + Math.max(k.percobaanUlang, 1)
        : 'Menunggu koneksi ke server Flask';
    } else if (k.esp32 && !k.esp32.esp32Connected) {
      mode = 'terputus';
      judul = 'ESP32 belum terhubung';
      info = 'Pastikan ESP32 menyala dan terhubung ke Wi-Fi';
    } else if (k.esp32) {
      var st = k.esp32.state;
      var dtk = k.esp32.elapsed || 0;
      if (st === 'STANDBY') {
        mode = 'dihentikan';
        judul = 'Siap (Tekan Play)';
        info = 'Isi Nama & Usia lalu tekan Play untuk mulai';
      } else if (st === 'NO_FINGER') {
        mode = 'tanpa-jari';
        judul = 'Tempelkan jari...';
        info = 'Letakkan jari telunjuk di atas sensor MAX30102';
      } else if (st === 'COLLECTING') {
        mode = 'ok';
        judul = 'Tetap Diam... (' + dtk + ' dtk)';
        info = 'Mengumpulkan sampel awal (0–10 detik)';
      } else if (st === 'FINGER_POSITION') {
        mode = 'basi';
        judul = 'Posisi jari kurang pas (' + dtk + ' dtk)';
        info = 'Sesuaikan posisi jari telunjuk di atas sensor MAX30102';
      } else if (st === 'MEASURING') {
        mode = 'ok';
        judul = 'Mengukur... (' + dtk + ' / 30 dtk)';
        info = 'Jangan bergerak hingga detik ke-31';
      } else if (st === 'FINAL' || st === 'FINAL_HOLD') {
        mode = 'ok';
        judul = 'HASIL AKHIR';
        info = st === 'FINAL_HOLD'
          ? 'Hasil dikunci · reset otomatis dalam ' + dtk + ' dtk'
          : 'Pengukuran selesai pada detik ke-31';
      } else if (st === 'FINGER_REMOVED') {
        mode = 'tanpa-jari';
        judul = 'Jari dilepas, reset';
        info = 'Tempelkan kembali jari untuk memulai ulang';
      } else if (st === 'INSUFFICIENT_DATA') {
        mode = 'basi';
        judul = 'Data kurang, ulangi';
        info = 'Sampel belum cukup, otomatis mengulang pengukuran';
      }
    } else if (k.dihentikan) {
      mode = 'dihentikan';
      judul = 'Sistem Standby';
      info = 'Tekan Play untuk memulai pengukuran';
    } else {
      mode = 'menunggu';
      judul = 'Menunggu status ESP32…';
      info = 'Terhubung ke server Flask';
    }

    setData(el.sensor, 'mode', mode);
    setTeks(el.sensorJudul, judul);
    setTeks(el.sensorInfo, info);
  }

  function renderVital(param, k) {
    var e = el[param];
    if (!e || !e.kartu) { return; }

    var teks = '--';
    var status = 'netral';
    var label = 'Standby';
    var nilai = null;
    var st = k.esp32 ? k.esp32.state : 'STANDBY';

    if (k.koneksi !== 'terhubung' || (k.esp32 && !k.esp32.esp32Connected)) {
      label = 'Terputus';
    } else if (st === 'STANDBY') {
      label = 'Standby';
    } else if (st === 'NO_FINGER' || st === 'FINGER_REMOVED') {
      label = 'Tempelkan jari';
    } else if (st === 'COLLECTING' || st === 'INSUFFICIENT_DATA') {
      label = 'Tetap Diam…';
    } else if (st === 'FINGER_POSITION') {
      status = 'waspada';
      label = 'Posisi jari kurang pas';
    } else if (k.vitals && k.vitals[param] > 0) {
      nilai = Math.round(k.vitals[param]);
      teks = String(nilai);
      status = klasifikasi(param, nilai);
      var statusDariEsp = param === 'bpm'
        ? (k.esp32 && k.esp32.bpmStatus)
        : (k.esp32 && k.esp32.spo2Status);
      label = (statusDariEsp && statusDariEsp !== '--')
        ? statusDariEsp
        : labelKategori(param, nilai);
    } else {
      label = 'Mengukur…';
    }

    setData(e.kartu, 'status', status);
    e.kartu.classList.toggle('is-basi', false);
    e.kartu.classList.toggle('is-kosong', nilai === null);
    setTeks(e.angka, teks);
    setTeks(e.status, label);
    e.kartu.setAttribute('aria-label', (param === 'bpm' ? 'Detak jantung ' : 'SpO2 ') +
      teks + ' ' + SATUAN[param] + ', ' + label);

    if (e.penanda) {
      if (nilai === null) {
        e.penanda.hidden = true;
      } else {
        e.penanda.hidden = false;
        e.penanda.style.left = posisiBar(param, nilai) + '%';
      }
    }

    var segmen = e.kartu.querySelectorAll('.bar__seg');
    for (var i = 0; i < segmen.length; i++) {
      var s = segmen[i];
      var aktif = nilai !== null &&
        nilai >= Number(s.getAttribute('data-min')) &&
        nilai <= Number(s.getAttribute('data-maks'));
      s.classList.toggle('is-aktif', aktif);
    }

    if (param === 'bpm') {
      var berdenyut = nilai !== null;
      e.kartu.classList.toggle('is-berdenyut', berdenyut);
      if (berdenyut) {
        e.kartu.style.setProperty('--durasi-denyut', (60 / Math.max(nilai, 20)).toFixed(3) + 's');
      }
    }
  }

  function renderPpg(k) {
    var mode = null;
    var judul = '';
    var info = '';
    var st = k.esp32 ? k.esp32.state : 'STANDBY';

    if (k.koneksi !== 'terhubung' || (k.esp32 && !k.esp32.esp32Connected)) {
      mode = 'terputus';
      judul = 'Menunggu koneksi ESP32…';
      info = 'Pastikan ESP32 dan server Flask terhubung';
    } else if (st === 'STANDBY') {
      mode = 'dihentikan';
      judul = 'Sistem Standby';
      info = 'Isi identitas lalu tekan Play untuk memulai pengukuran';
    } else if (st === 'NO_FINGER' || st === 'FINGER_REMOVED') {
      mode = 'tanpa-jari';
      judul = 'Tempelkan jari pada sensor';
      info = 'Letakkan ujung jari telunjuk dengan tenang di atas MAX30102';
    } else if (!k.sinyalPpg && st !== 'FINAL' && st !== 'FINAL_HOLD') {
      mode = 'tanpa-sinyal';
      judul = 'Menunggu sinyal IR…';
      info = 'Membaca aliran data dari sensor MAX30102';
    }

    setTampil(el.ppgOverlay, mode !== null);
    if (mode !== null) {
      setData(el.ppgOverlay, 'mode', mode);
      setTeks(el.ppgOverlayJudul, judul);
      setTeks(el.ppgOverlayInfo, info);
    }

    var live = (st === 'COLLECTING' || st === 'FINGER_POSITION' || st === 'MEASURING') && k.sinyalPpg;
    setData(el.ppgLive, 'aktif', live ? 'ya' : 'tidak');
    setTeks(el.ppgLiveTeks, live ? 'LIVE' : st);
    setTeks(el.ppgLaju, k.esp32 && k.esp32.ir > 0 ? 'IR ' + k.esp32.ir : '—');
  }

  function renderKontrol(k) {
    var terhubung = k.koneksi === 'terhubung';
    if (el.tombolMulai) {
      el.tombolMulai.disabled = !terhubung;
      el.tombolMulai.title = terhubung ? 'Mulai pengukuran pada ESP32' : 'Belum terhubung ke server Flask';
    }
    if (el.tombolStop) {
      el.tombolStop.disabled = !terhubung;
      el.tombolStop.title = terhubung ? 'Hentikan pengukuran dan kembali Standby' : 'Belum terhubung ke server Flask';
    }

    // Status tombol suara pembacaan hasil (TTS): nyala / bisu (hening)
    var statusAlarm = k.bisu ? 'bisu' : 'nyala';
    setData(el.tombolAlarm, 'status', statusAlarm);
    setData(el.tombolAlarm, 'berbunyi', k.alarm ? 'ya' : 'tidak');
    var judulAlarm = k.bisu
      ? 'Suara hasil OFF (hening) · klik untuk menyalakan'
      : 'Suara hasil ON (TTS aktif) · klik untuk mematikan';
    if (el.tombolAlarm) {
      el.tombolAlarm.title = judulAlarm;
      setTeks(el.tombolAlarmLabel, judulAlarm);
    }

    if (el.tombolLayar) {
      setData(el.tombolLayar, 'penuh', k.layarPenuh ? 'ya' : 'tidak');
      el.tombolLayar.title = k.layarPenuh ? 'Keluar dari layar penuh' : 'Layar penuh';
    }

    var subjek = k.subjek;
    var eyebrow = 'Workshop Elektronika Medis · Sensor MAX30102';
    if (subjek && subjek.nama) {
      eyebrow = 'Subjek: ' + subjek.nama + (subjek.umur ? ' (' + subjek.umur + ' th)' : '') +
        ' · Workshop Elektronika Medis';
    }
    setTeks(el.heroEyebrow, eyebrow);
  }

  function render(k) {
    renderKoneksi(k);
    renderSensor(k);
    renderVital('bpm', k);
    renderVital('spo2', k);
    renderPpg(k);
    renderKontrol(k);
  }

  /* ------------------------------------------------------------------
   * Render bagian statistik & tren sesi
   * ------------------------------------------------------------------ */
  function renderSesi(s) {
    var st = s.stat;
    setTeks(el.statDurasi, 'Durasi ' + durasi(st.durasiMs));
    ['bpm', 'spo2'].forEach(function (p) {
      var d = st[p];
      setTeks(el[p].statRata, d.rata === null ? '--' : angka(d.rata, 0));
      setTeks(el[p].statMin, d.min === null ? '--' : String(d.min));
      setTeks(el[p].statMaks, d.maks === null ? '--' : String(d.maks));
    });
    setTeks(el.statJumlah, st.jumlahData
      ? 'Dihitung dari ' + st.bpm.n + ' data BPM dan ' + st.spo2.n + ' data SpO₂ (dari ' + st.jumlahData + ' data diterima).'
      : 'Belum ada data tersimpan.');

    setTeks(el.sesiMulai, st.mulai === null ? '—' : jam(st.mulai));
    setTeks(el.sesiJumlah, String(st.jumlahData));
    setTeks(el.sesiValid, String(Math.max(st.bpm.n, st.spo2.n)));

    var t = s.tren;
    setTeks(el.trenNilai, t.rata === null ? '--' : angka(t.rata, 0));
    setTeks(el.trenSatuan, (t.param === 'bpm' ? 'bpm' : '%') + ' rata-rata');
    setTampil(el.trenKosong, !t.adaData);
  }

  return {
    init: init,
    render: render,
    renderSesi: renderSesi,
    toast: toast,
    klasifikasi: klasifikasi
  };
})();