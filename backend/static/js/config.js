/*
 * config.js — pengaturan dashboard yang diselaraskan dengan monitor.ino.
 *
 * File ini dimuat paling awal (lihat urutan <script> di templates/index.html).
 */
var CONFIG = {
  /* ---------------- Koneksi WebSocket ke Server Flask ---------------- */

  // Jalur WebSocket relatif ke server Flask yang menyajikan halaman ini
  wsPath: '/ws/dashboard',

  // Jeda sebelum mencoba menyambung ulang setelah koneksi putus (ms)
  intervalReconnectMs: 2000,

  // Batas waktu handshake WebSocket (ms)
  batasWaktuHandshakeMs: 4000,

  /* ---------------- Data basi ---------------- */

  // Jika lebih lama dari ini tidak ada kabar dari server Flask, tampilkan peringatan
  dataBasiMs: 5000,

  /* ---------------- Grafik PPG ---------------- */

  invertPpg: false,

  ppg: {
    sampleRate: 1,            // pembaruan status dari ESP32 tiap 1 detik
    jendelaDetik: 8,          // lebar grafik dalam detik
    jendelaBaseline: 8,       // panjang rata-rata bergerak untuk menghapus offset DC
    jendelaHalus: 2,          // penghalus gelombang
    ambangMentahMin: 50000,   // sama persis dengan IR_THRESHOLD = 50000 di monitor.ino
    lonjakanRelatif: 0.15,    // reset filter saat jari baru dipasang/dilepas
    delayRenderMs: 350,       // jeda gambar agar grafik bergulir mulus
    sinyalHilangMs: 2500      // tanpa sinyal lebih dari 2,5 detik = dianggap berhenti
  },

  /* ---------------- Batas klasifikasi (WAJIB SAMA dengan monitor.ino) ---------------- */
  // BPM (monitor.ino):
  //   < 60        -> Rendah (waspada / kuning)
  //   60 .. 100   -> Normal (normal / hijau)
  //   > 100       -> Tinggi (bahaya / merah)
  //
  // SpO2 (monitor.ino):
  //   >= 95       -> Normal (normal / hijau)
  //   90 .. 94    -> Agak rendah (waspada / kuning)
  //   < 90        -> Rendah (bahaya / merah)
  batas: {
    bpm:  { normalMin: 60, normalMax: 100,  waspadaMin: 0,  waspadaMax: 59 },
    spo2: { normalMin: 95, normalMax: null, waspadaMin: 90, waspadaMax: 94 }
  },

  // Rentang yang digambar pada bar indikator di bawah angka
  skalaBar: {
    bpm:  { min: 30, max: 160 },
    spo2: { min: 80, max: 100 }
  },

  /* ---------------- Grafik Tren ---------------- */

  tren: {
    jendelaMenit: 5,          // lebar grafik tren (menit)
    lebarBatangDetik: 5,      // lebar batang grafik tren
    skalaY: {
      bpm:  { min: 40, max: 140 },
      spo2: { min: 85, max: 100 }
    }
  },

  /* ---------------- Export CSV ---------------- */

  csv: {
    pemisah: ','              // ganti ke ';' jika Excel menampilkan semua data dalam satu kolom
  }
};

/**
 * Bangun alamat WebSocket otomatis mengikuti alamat server Flask yang sedang dibuka
 * (contoh: ws://127.0.0.1:5000/ws/dashboard atau ws://192.168.18.78:5000/ws/dashboard).
 */
CONFIG.ambilUrlWs = function () {
  var nilai = null;
  try {
    nilai = new URLSearchParams(window.location.search).get('ws');
  } catch (e) {
    nilai = null;
  }
  if (nilai) {
    nilai = nilai.trim();
    if (!/^wss?:\/\//i.test(nilai)) {
      nilai = 'ws://' + nilai;
    }
    return nilai;
  }
  var skema = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
  var host = window.location.host || '127.0.0.1:5000';
  return skema + host + CONFIG.wsPath;
};