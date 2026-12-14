/*
 * session.js — pengelolaan data sesi pengukuran dari ESP32 (disimpan di memori browser).
 *
 *   - Mencatat data pengukuran BPM & SpO2 yang dikirim oleh ESP32
 *   - Statistik min / maks / rata-rata sesi & jumlah hasil akhir selesai
 *   - Data tren per batang waktu untuk grafik tren
 *   - Identitas subjek (Nama & Usia) untuk laporan dan pembacaan suara TTS
 *   - Export CSV: rekaman pengukuran ESP32 + identitas subjek (tanpa perbandingan oximeter)
 */
var Sesi = (function () {
  var PARAM = ['bpm', 'spo2'];

  var catatan = [];        // [{ t, elapsed, state, bpm, bpmStatus, spo2, spo2Status, finger }]
  var stat = {};           // per parameter: { n, jumlah, min, maks }
  var jumlahFinal = 0;     // jumlah pengukuran yang selesai hingga detik ke-31 (FINAL)
  var subjek = { nama: '', umur: '' };

  function resetStat() {
    PARAM.forEach(function (p) {
      stat[p] = { n: 0, jumlah: 0, min: null, maks: null };
    });
    jumlahFinal = 0;
  }
  resetStat();

  function nilaiValid(rek, param) {
    return rek.finger && rek[param] > 0;
  }

  /** Simpan satu paket pembacaan aktif dari ESP32. */
  function catat(v) {
    var rek = {
      t: v.waktu || Date.now(),
      elapsed: v.elapsed || 0,
      state: v.state || 'MEASURING',
      bpm: v.bpm || 0,
      bpmStatus: v.bpmStatus || '--',
      spo2: v.spo2 || 0,
      spo2Status: v.spo2Status || '--',
      finger: !!v.finger
    };
    catatan.push(rek);

    if (rek.state === 'FINAL') {
      jumlahFinal++;
    }

    PARAM.forEach(function (p) {
      if (!nilaiValid(rek, p)) { return; }
      var s = stat[p];
      s.n++;
      s.jumlah += rek[p];
      s.min = s.min === null ? rek[p] : Math.min(s.min, rek[p]);
      s.maks = s.maks === null ? rek[p] : Math.max(s.maks, rek[p]);
    });
  }

  /** Ringkasan statistik sesi aktif. */
  function statistik() {
    var hasil = {
      jumlahData: catatan.length,
      jumlahFinal: jumlahFinal,
      mulai: catatan.length ? catatan[0].t : null,
      akhir: catatan.length ? catatan[catatan.length - 1].t : null
    };
    hasil.durasiMs = hasil.mulai === null ? 0 : hasil.akhir - hasil.mulai;
    PARAM.forEach(function (p) {
      var s = stat[p];
      hasil[p] = {
        n: s.n,
        min: s.min,
        maks: s.maks,
        rata: s.n ? s.jumlah / s.n : null
      };
    });
    return hasil;
  }

  /** Rata-rata nilai valid dalam `ms` terakhir. */
  function rataRataTerakhir(ms) {
    var batas = Date.now() - ms;
    var jumlah = { bpm: 0, spo2: 0 };
    var n = { bpm: 0, spo2: 0 };
    for (var i = catatan.length - 1; i >= 0 && catatan[i].t >= batas; i--) {
      PARAM.forEach(function (p) {
        if (nilaiValid(catatan[i], p)) {
          jumlah[p] += catatan[i][p];
          n[p]++;
        }
      });
    }
    return {
      bpm: n.bpm ? jumlah.bpm / n.bpm : null,
      spo2: n.spo2 ? jumlah.spo2 / n.spo2 : null
    };
  }

  /** Data grafik tren dalam jendela terakhir. */
  function tren(param, jendelaMs, lebarMs, sekarang) {
    var awal = Math.floor((sekarang - jendelaMs) / lebarMs) * lebarMs;
    var akhir = Math.floor(sekarang / lebarMs) * lebarMs;
    var kantong = {};
    for (var i = catatan.length - 1; i >= 0 && catatan[i].t >= awal; i--) {
      var rek = catatan[i];
      if (!nilaiValid(rek, param)) { continue; }
      var k = Math.floor(rek.t / lebarMs) * lebarMs;
      if (!kantong[k]) { kantong[k] = { jumlah: 0, n: 0 }; }
      kantong[k].jumlah += rek[param];
      kantong[k].n++;
    }
    var hasil = [];
    for (var t = awal; t <= akhir; t += lebarMs) {
      hasil.push({ t: t, nilai: kantong[t] ? kantong[t].jumlah / kantong[t].n : null });
    }
    return hasil;
  }

  /* ---------------- Identitas Subjek ---------------- */
  function aturSubjek(nama, umur) {
    subjek.nama = String(nama || '').trim();
    subjek.umur = String(umur || '').trim();
  }

  function ambilSubjek() {
    return { nama: subjek.nama, umur: subjek.umur };
  }

  /* ---------------- Reset Data Sesi ---------------- */
  function reset() {
    catatan = [];
    resetStat();
  }

  /* ---------------- Export CSV ---------------- */
  function dua(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function formatWaktu(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + dua(d.getMonth() + 1) + '-' + dua(d.getDate()) + ' ' +
      dua(d.getHours()) + ':' + dua(d.getMinutes()) + ':' + dua(d.getSeconds());
  }

  function selCsv(nilai) {
    var teks = String(nilai);
    var pemisah = CONFIG.csv.pemisah;
    if (teks.indexOf(pemisah) >= 0 || /["\r\n]/.test(teks)) {
      teks = '"' + teks.replace(/"/g, '""') + '"';
    }
    return teks;
  }

  function buatCsv() {
    var pemisah = CONFIG.csv.pemisah;
    var baris = [[
      'waktu',
      'detik_esp32',
      'status_siklus',
      'bpm',
      'kategori_bpm',
      'spo2',
      'kategori_spo2',
      'nama',
      'usia'
    ].join(pemisah)];

    catatan.forEach(function (rek) {
      baris.push([
        formatWaktu(rek.t),
        rek.elapsed,
        rek.state,
        rek.bpm,
        rek.bpmStatus,
        rek.spo2,
        rek.spo2Status,
        subjek.nama,
        subjek.umur
      ].map(selCsv).join(pemisah));
    });

    return baris.join('\r\n') + '\r\n';
  }

  function namaBerkas() {
    var d = new Date();
    var nama = subjek.nama.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tanpa-nama';
    return 'hasil-bpm-spo2-' + nama + '-' + d.getFullYear() + dua(d.getMonth() + 1) + dua(d.getDate()) + '-' +
      dua(d.getHours()) + dua(d.getMinutes()) + dua(d.getSeconds()) + '.csv';
  }

  /** Unduh CSV. Mengembalikan nama berkas, atau null jika belum ada data. */
  function unduhCsv() {
    if (!catatan.length) { return null; }
    var blob = new Blob(['\uFEFF' + buatCsv()], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var tautan = document.createElement('a');
    var berkas = namaBerkas();
    tautan.href = url;
    tautan.download = berkas;
    document.body.appendChild(tautan);
    tautan.click();
    document.body.removeChild(tautan);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return berkas;
  }

  return {
    catat: catat,
    statistik: statistik,
    rataRataTerakhir: rataRataTerakhir,
    tren: tren,
    aturSubjek: aturSubjek,
    subjek: ambilSubjek,
    reset: reset,
    buatCsv: buatCsv,
    unduhCsv: unduhCsv
  };
})();