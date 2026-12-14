/*
 * app.js — pengendali utama dashboard monitoring BPM & SpO2.
 *
 * Menghubungkan modul:
 *   Koneksi (connection.js) -> app.js -> Grafik (charts.js)
 *                                     -> Sesi (session.js)
 *                                     -> Alarm TTS (alarm.js)
 *                                     -> Tampilan (ui.js)
 *
 * Seluruh waktu pengukuran (0-10 dtk, 10-30 dtk, detik ke-31) dan hasil akhir
 * berasal sepenuhnya dari ESP32 (monitor.ino).
 */
(function () {
  var urlWs = CONFIG.ambilUrlWs();

  var keadaan = {
    koneksi: 'menghubungkan',
    percobaanUlang: 0,
    galatKoneksi: null,
    pernahTerhubung: false,
    terhubungSejak: null,
    esp32: null,                    // paket status & nilai terbaru dari monitor.ino
    vitals: null,                   // { bpm, spo2, finger, waktu }
    ppgTerakhir: null,              // waktu (ms) sinyal IR terakhir diterima
    dihentikan: true,               // default Standby sebelum tombol Play ditekan
    bisu: true,                     // default Alarm OFF (hening) sampai pengguna menyalakannya
    paramTren: 'bpm',
    idSesiUkur: 0,                  // penanda unik tiap kali Play ditekan agar TTS tidak berulang
    peringatanPosisiTerkirim: false // penanda agar notif/suara posisi jari hanya muncul 1x
  };

  /* ---------------- Susun objek keadaan untuk Tampilan ---------------- */
  function hitungTampilan() {
    var sekarang = Date.now();
    var k = {
      koneksi: keadaan.koneksi,
      percobaanUlang: keadaan.percobaanUlang,
      galatKoneksi: keadaan.galatKoneksi,
      pernahTerhubung: keadaan.pernahTerhubung,
      esp32: keadaan.esp32,
      vitals: keadaan.vitals,
      dihentikan: keadaan.dihentikan,
      sinyalPpg: keadaan.ppgTerakhir !== null &&
        (sekarang - keadaan.ppgTerakhir) < CONFIG.ppg.sinyalHilangMs,
      lajuSampel: Grafik.lajuSampel(),
      bisu: keadaan.bisu,
      alarm: !keadaan.bisu,
      layarPenuh: !!document.fullscreenElement,
      subjek: Sesi.subjek()
    };
    return k;
  }

  function gambar() {
    Tampilan.render(hitungTampilan());
  }

  function gambarSesi() {
    var param = keadaan.paramTren;
    var jendelaMs = CONFIG.tren.jendelaMenit * 60000;
    var dataTren = Sesi.tren(param, jendelaMs, CONFIG.tren.lebarBatangDetik * 1000, Date.now());

    Grafik.perbaruiTren(
      dataTren,
      CONFIG.tren.skalaY[param],
      param === 'bpm' ? 'bpm' : '%',
      function (nilai) { return Tampilan.klasifikasi(param, Math.round(nilai)); }
    );

    var rata = Sesi.rataRataTerakhir(jendelaMs)[param];
    Tampilan.renderSesi({
      stat: Sesi.statistik(),
      tren: {
        param: param,
        rata: rata,
        adaData: dataTren.some(function (d) { return d.nilai !== null; })
      }
    });
  }

  /* ---------------- Aksi seluruh tombol dashboard ---------------- */
  var aksi = {
    mulai: function () {
      if (Koneksi.kirimPerintah('PLAY')) {
        keadaan.idSesiUkur++;
        keadaan.dihentikan = false;
        keadaan.peringatanPosisiTerkirim = false;
        Alarm.resetRiwayat();
        Tampilan.toast('Perintah PLAY dikirim ke ESP32');
      } else {
        Tampilan.toast('Belum terhubung ke server Flask');
      }
      gambar();
    },

    stop: function () {
      if (Koneksi.kirimPerintah('STOP')) {
        keadaan.dihentikan = true;
        keadaan.peringatanPosisiTerkirim = false;
        Alarm.hentikan();
        Tampilan.toast('Pengukuran dihentikan (Standby)');
      } else {
        Tampilan.toast('Belum terhubung ke server Flask');
      }
      gambar();
    },

    reset: function () {
      Sesi.reset();
      Alarm.resetRiwayat();
      keadaan.vitals = null;
      keadaan.ppgTerakhir = null;
      keadaan.peringatanPosisiTerkirim = false;
      Koneksi.kirimPerintah('RESET');
      gambarSesi();
      gambar();
      Tampilan.toast('Statistik sesi, grafik tren, dan data sementara dibersihkan');
    },

    tombolAlarm: function () {
      keadaan.bisu = !keadaan.bisu;
      if (!keadaan.bisu) {
        Alarm.aturAktif(true);
        if (Alarm.didukung()) {
          Alarm.ucapkan('Suara pembacaan hasil aktif');
          Tampilan.toast('Suara hasil ON (TTS aktif)');
        } else {
          Tampilan.toast('Browser tidak mendukung fitur suara TTS');
        }
      } else {
        Alarm.aturAktif(false);
        Tampilan.toast('Suara hasil OFF (hening)');
      }
      gambar();
    },

    layarPenuh: function () {
      if (document.fullscreenElement) {
        if (document.exitFullscreen) {
          document.exitFullscreen();
        }
      } else if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function () {
          Tampilan.toast('Browser menolak mode layar penuh');
        });
      } else {
        Tampilan.toast('Browser ini tidak mendukung layar penuh');
      }
    },

    paramTren: function (param) {
      keadaan.paramTren = param === 'spo2' ? 'spo2' : 'bpm';
      gambarSesi();
    },

    export: function () {
      var berkas = Sesi.unduhCsv();
      Tampilan.toast(
        berkas
          ? 'File CSV berhasil diunduh: ' + berkas
          : 'Belum ada data pengukuran untuk diekspor'
      );
    },

    subjek: function (nama, umur) {
      Sesi.aturSubjek(nama, umur);
      gambar();
    }
  };

  /* ---------------- Penerimaan event dari server Flask & ESP32 ---------------- */
  Koneksi.on('status', function (s) {
    keadaan.koneksi = s.status;
    keadaan.percobaanUlang = s.percobaanUlang;
    keadaan.galatKoneksi = s.galat;
    if (s.status === 'terhubung') {
      keadaan.pernahTerhubung = true;
      keadaan.terhubungSejak = Date.now();
    }
    gambar();
  });

  Koneksi.on('warning', function (pesan) {
    Tampilan.toast(pesan);
  });

  Koneksi.on('esp32', function (paket) {
    keadaan.esp32 = paket;
    keadaan.dihentikan = (paket.state === 'STANDBY');
    keadaan.vitals = {
      bpm: paket.bpm,
      spo2: paket.spo2,
      finger: paket.finger,
      waktu: paket.waktu
    };

    Grafik.aturJari(paket.finger);

    // Peringatan detik ke-15 jika posisi jari kurang pas
    if (paket.state === 'FINGER_POSITION') {
      if (!keadaan.peringatanPosisiTerkirim) {
        keadaan.peringatanPosisiTerkirim = true;
        Tampilan.toast('Posisi jari kurang pas, silakan sesuaikan posisi jari');
        if (!keadaan.bisu) {
          Alarm.ucapkan('Posisi jari kurang pas, silakan sesuaikan posisi jari Anda');
        }
      }
    } else {
      keadaan.peringatanPosisiTerkirim = false;
    }

    // Catat ke sesi hanya saat pengukuran aktif (MEASURING) atau tepat selesai (FINAL)
    if (paket.state === 'MEASURING' && (paket.bpm > 0 || paket.spo2 > 0)) {
      Sesi.catat(paket);
      gambarSesi();
    } else if (paket.state === 'FINAL') {
      Sesi.catat(paket);
      gambarSesi();

      // Bacakan hasil akhir satu kali jika tombol suara hasil (Alarm) ON
      if (!keadaan.bisu) {
        var subjek = Sesi.subjek();
        Alarm.bacakanHasil({
          idSesi: keadaan.idSesiUkur,
          nama: subjek.nama,
          bpm: paket.bpm,
          spo2: paket.spo2,
          bpmStatus: paket.bpmStatus,
          spo2Status: paket.spo2Status
        });
      }
    }

    gambar();
  });

  Koneksi.on('ppg', function (sampel) {
    keadaan.ppgTerakhir = Date.now();
    Grafik.tambahSampel(sampel);
  });

  document.addEventListener('fullscreenchange', gambar);

  /* ---------------- Inisialisasi Awal ---------------- */
  Alarm.aturAktif(false); // Pastikan awal mulai dalam kondisi hening (OFF)
  Grafik.init(document.getElementById('ppg-canvas'));
  Grafik.initTren(document.getElementById('tren-canvas'));
  Tampilan.init(urlWs, aksi);
  gambar();
  gambarSesi();

  setInterval(gambar, 250);
  setInterval(gambarSesi, 1000);

  Koneksi.mulai(urlWs);
})();