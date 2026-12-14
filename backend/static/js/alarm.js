/*
 * alarm.js — pembaca hasil akhir dengan Text-to-Speech (TTS) bawaan browser.
 *
 * Aturan kerja:
 *   - Alarm OFF (aktif = false) -> hening total.
 *   - Alarm ON  (aktif = true)  -> membacakan Nama, BPM, SpO2, dan Status
 *     satu kali tepat saat hasil akhir (FINAL) diterima dari ESP32.
 *   - Tidak membacakan hasil sementara dan tidak mengulang hasil yang sama.
 */
var Alarm = (function () {
  var aktif = false;
  var kunciTerakhirDibaca = '';

  function didukung() {
    return typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined';
  }

  function cariSuaraIndonesia() {
    if (!didukung()) { return null; }
    var daftar = window.speechSynthesis.getVoices() || [];
    for (var i = 0; i < daftar.length; i++) {
      var lang = String(daftar[i].lang || '').toLowerCase();
      if (lang.indexOf('id') === 0) {
        return daftar[i];
      }
    }
    return null;
  }

  /** Hentikan suara TTS yang sedang berjalan. */
  function hentikan() {
    if (!didukung()) { return; }
    try {
      window.speechSynthesis.cancel();
    } catch (e) {
      // Abaikan jika browser membatasi cancel
    }
  }

  /** Ucapkan teks singkat (misal konfirmasi saat tombol alarm dinyalakan). */
  function ucapkan(teks) {
    if (!didukung() || !teks) { return; }
    hentikan();
    var ucapan = new SpeechSynthesisUtterance(String(teks));
    ucapan.lang = 'id-ID';
    ucapan.rate = 0.98;
    ucapan.pitch = 1.0;
    var suaraId = cariSuaraIndonesia();
    if (suaraId) {
      ucapan.voice = suaraId;
    }
    window.speechSynthesis.speak(ucapan);
  }

  /** Nyalakan atau matikan mode suara hasil akhir. */
  function aturAktif(nyala) {
    aktif = !!nyala;
    if (!aktif) {
      hentikan();
    }
    return aktif;
  }

  /** Reset penanda hasil terakhir (dipanggil saat Reset / Play sesi baru). */
  function resetRiwayat() {
    kunciTerakhirDibaca = '';
    hentikan();
  }

  /**
   * Bacakan hasil akhir pengukuran satu kali.
   * data: { idSesi, nama, bpm, spo2, bpmStatus, spo2Status }
   */
  function bacakanHasil(data) {
    if (!aktif || !didukung() || !data) { return false; }

    var kunci = String(data.idSesi || '') + '|' +
      String(data.nama || '') + '|' +
      String(data.bpm) + '|' +
      String(data.spo2);

    // Cegah pengulangan hasil yang sama
    if (kunci === kunciTerakhirDibaca) {
      return false;
    }
    kunciTerakhirDibaca = kunci;

    var namaBersih = String(data.nama || '').trim();
    var pembuka = namaBersih
      ? 'Hasil pengukuran untuk ' + namaBersih + '. '
      : 'Hasil pengukuran selesai. ';

    var kalimat = pembuka +
      'Detak jantung ' + data.bpm + ' B P M, status ' + (data.bpmStatus || 'Normal') + '. ' +
      'Saturasi oksigen ' + data.spo2 + ' persen, status ' + (data.spo2Status || 'Normal') + '.';

    ucapkan(kalimat);
    return true;
  }

  // Muat daftar suara browser lebih awal bila tersedia
  if (didukung() && window.speechSynthesis.onvoiceschanged !== undefined) {
    window.speechSynthesis.onvoiceschanged = cariSuaraIndonesia;
  }

  return {
    didukung: didukung,
    aturAktif: aturAktif,
    isAktif: function () { return aktif; },
    hentikan: hentikan,
    ucapkan: ucapkan,
    bacakanHasil: bacakanHasil,
    resetRiwayat: resetRiwayat
  };
})();