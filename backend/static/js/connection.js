/*
 * connection.js — koneksi WebSocket antara Dashboard Browser dan Server Flask.
 *
 * Tugas modul ini:
 *   1. Membuka koneksi WebSocket ke server Flask (/ws/dashboard).
 *   2. Menyambung ulang otomatis tiap CONFIG.intervalReconnectMs bila terputus.
 *   3. Membaca paket data JSON dari ESP32 (via Flask) dan memancarkan event:
 *        "status"  -> { status, percobaanUlang, url, galat }
 *        "esp32"   -> { state, elapsed, bpm, spo2, bpmStatus, spo2Status, ir, esp32Connected, waktu }
 *        "vitals"  -> { bpm, spo2, finger, waktu }
 *        "ppg"     -> [nilaiIR]
 *        "warning" -> pesan peringatan dari server Flask
 *   4. Mengirimkan perintah kendali ("PLAY", "STOP", "RESET") ke server Flask -> ESP32.
 */
var Koneksi = (function () {
  var url = null;
  var ws = null;
  var timerUlang = null;
  var timerHandshake = null;
  var percobaanUlang = 0;
  var status = 'menghubungkan';
  var galat = null;
  var galatDilaporkan = false;

  var pendengar = {
    status: [],
    esp32: [],
    vitals: [],
    ppg: [],
    warning: []
  };

  /** Daftarkan fungsi pendengar event. */
  function on(jenis, fn) {
    if (!pendengar[jenis]) {
      throw new Error('Event tidak dikenal: ' + jenis);
    }
    pendengar[jenis].push(fn);
  }

  function pancarkan(jenis, data) {
    var daftar = pendengar[jenis];
    for (var i = 0; i < daftar.length; i++) {
      try {
        daftar[i](data);
      } catch (e) {
        console.error('[Koneksi] Galat saat memproses event "' + jenis + '":', e);
      }
    }
  }

  function ubahStatus(baru) {
    status = baru;
    pancarkan('status', {
      status: baru,
      percobaanUlang: percobaanUlang,
      url: url,
      galat: galat
    });
  }

  function hentikanTimer() {
    clearTimeout(timerUlang);
    clearTimeout(timerHandshake);
    timerUlang = null;
    timerHandshake = null;
  }

  function jadwalkanUlang() {
    clearTimeout(timerUlang);
    timerUlang = setTimeout(sambung, CONFIG.intervalReconnectMs);
  }

  function sambung() {
    hentikanTimer();
    galat = null;
    ubahStatus('menghubungkan');

    var socket;
    try {
      socket = new WebSocket(url);
    } catch (e) {
      galat = e && e.name === 'SecurityError' ? 'diblokir' : 'alamat';
      if (!galatDilaporkan) {
        galatDilaporkan = true;
        console.error('[Koneksi] Gagal membuka WebSocket ke ' + url, e);
      }
      percobaanUlang++;
      ubahStatus('terputus');
      jadwalkanUlang();
      return;
    }
    ws = socket;

    timerHandshake = setTimeout(function () {
      if (socket === ws && socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    }, CONFIG.batasWaktuHandshakeMs);

    socket.onopen = function () {
      if (socket !== ws) { return; }
      clearTimeout(timerHandshake);
      percobaanUlang = 0;
      ubahStatus('terhubung');
    };

    socket.onmessage = function (event) {
      if (socket !== ws) { return; }
      tanganiPesan(event.data);
    };

    socket.onerror = function () {
      // Ditangani oleh onclose
    };

    socket.onclose = function () {
      if (socket !== ws) { return; }
      clearTimeout(timerHandshake);
      ws = null;
      percobaanUlang++;
      ubahStatus('terputus');
      jadwalkanUlang();
    };
  }

  function keAngka(nilai) {
    var n = Number(nilai);
    return isFinite(n) ? n : 0;
  }

  function keBoolean(nilai) {
    return nilai === true || nilai === 1 || nilai === '1' || nilai === 'true';
  }

  function tanganiPesan(teks) {
    var pesan;
    try {
      pesan = JSON.parse(teks);
    } catch (e) {
      console.warn('[Koneksi] Pesan bukan JSON, diabaikan:', teks);
      return;
    }
    if (!pesan || typeof pesan !== 'object') {
      return;
    }

    // Pesan peringatan dari server Flask (misal ESP32 belum terhubung)
    if (pesan.type === 'warning') {
      pancarkan('warning', String(pesan.message || 'Peringatan dari server Flask'));
      return;
    }

    // Paket status & data pengukuran dari monitor.ino (via Flask)
    if (pesan.state !== undefined) {
      var state = String(pesan.state || 'STANDBY');
      var irVal = keAngka(pesan.ir);
      var bpmVal = keAngka(pesan.bpm);
      var spo2Val = keAngka(pesan.spo2);
      var jariTerdeteksi = (
        state === 'COLLECTING' ||
        state === 'FINGER_POSITION' ||
        state === 'MEASURING' ||
        state === 'FINAL' ||
        state === 'FINAL_HOLD'
      ) && irVal >= CONFIG.ppg.ambangMentahMin;

      var paketEsp32 = {
        state: state,
        elapsed: keAngka(pesan.elapsed),
        bpm: bpmVal,
        spo2: spo2Val,
        bpmStatus: String(pesan.bpm_status || '--'),
        spo2Status: String(pesan.spo2_status || '--'),
        ir: irVal,
        esp32Connected: keBoolean(pesan.esp32_connected),
        finger: jariTerdeteksi,
        waktu: Date.now()
      };

      pancarkan('esp32', paketEsp32);

      // Kompatibilitas event vitals
      pancarkan('vitals', {
        bpm: bpmVal,
        spo2: spo2Val,
        finger: jariTerdeteksi,
        waktu: paketEsp32.waktu
      });

      // Teruskan sinyal IR ke grafik gelombang PPG jika ada pembacaan aktif
      if (irVal > 0) {
        pancarkan('ppg', [irVal]);
      }
    }
  }

  /** Mulai koneksi WebSocket ke server Flask. */
  function mulai(alamat) {
    url = alamat;
    percobaanUlang = 0;
    sambung();
  }

  /** Kirim objek perintah ke server Flask (contoh: { action: 'PLAY' }). */
  function kirim(objek) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    ws.send(JSON.stringify(objek));
    return true;
  }

  /** Kirim perintah aksi sederhana ('PLAY', 'STOP', atau 'RESET'). */
  function kirimPerintah(aksi) {
    return kirim({ action: String(aksi || '').toUpperCase() });
  }

  return {
    on: on,
    mulai: mulai,
    kirim: kirim,
    kirimPerintah: kirimPerintah,
    status: function () { return status; },
    url: function () { return url; }
  };
})();