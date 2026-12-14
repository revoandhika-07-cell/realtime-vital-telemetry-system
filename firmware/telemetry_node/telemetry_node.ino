#include <Wire.h>
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7735.h>
#include "MAX30105.h"
#include "heartRate.h"
#include "spo2_algorithm.h"

// [INTEGRASI] Library Wi-Fi, WebSocket, dan Memori Permanen ESP32
#include <WiFi.h>
#include <WebSocketsClient.h>
#include <Preferences.h>

// =====================================================
// [INTEGRASI] PENGATURAN BAWAAN WI-FI & SERVER FLASK
// (Dapat diubah kapan saja lewat Serial Monitor tanpa upload ulang)
// =====================================================
const char* DEFAULT_WIFI_SSID     = "NAMAWIFI";
const char* DEFAULT_WIFI_PASSWORD = "PASSWORDWIFI";
const char* DEFAULT_SERVER_HOST   = "192.1.1.0 (ALAMAT IP LAPTOP)";
const uint16_t SERVER_PORT        = 5000;
const char* SERVER_PATH           = "/ws/esp32";

Preferences prefs;
String wifiSsid;
String wifiPassword;
String serverHost;
String serialCmdBuffer = "";

// =====================================================
//  PIN LCD ST7735  (SCK = 18 dan MOSI/SDA = 23 otomatis
//  dipakai oleh SPI hardware ESP32)
// =====================================================
#define TFT_CS   5
#define TFT_DC   27
#define TFT_RST  4

// =====================================================
//  PENGATURAN LCD
// =====================================================
#define JENIS_TAB   INITR_BLACKTAB
#define LCD_ROTASI  1
const int LCD_W = 160;
const int LCD_H = 128;

// =====================================================
//  TEKS LCD
//  Maksimal sekitar 26 karakter per baris (ukuran huruf 1)
// =====================================================
#define TXT_JUDUL            "Alat Pengukur BPM & SpO2"
#define TXT_LABEL_BPM        "BPM"
#define TXT_LABEL_SPO2       "SpO2 (%)"

#define TXT_STANDBY          "Siap (Tekan Play)"
#define TXT_TEMPEL           "Tempelkan jari..."
#define TXT_JARI_TERDETEKSI  "Jari terdeteksi"
#define TXT_KUMPUL           "Tetap Diam..."
#define TXT_POSISI_JARI      "Posisi jari kurang pas"
#define TXT_UKUR             "Mengukur"
#define TXT_FINAL            "HASIL AKHIR"
#define TXT_ULANG            "Data kurang, ulangi"
#define TXT_JARI_LEPAS       "Jari dilepas, reset"
#define TXT_SENSOR_ERR       "Sensor tidak terdeteksi!"

#define TXT_FOOTER_STANDBY   "Menunggu Play..."
#define TXT_FOOTER_UKUR      "Jangan bergerak"
#define TXT_FOOTER_RESET     "Reset dalam"

// Kategori BPM
#define TXT_BPM_RENDAH       "Rendah"
#define TXT_BPM_NORMAL       "Normal"
#define TXT_BPM_TINGGI       "Tinggi"

// Kategori SpO2
#define TXT_SPO2_NORMAL      "Normal"
#define TXT_SPO2_AGAK_RENDAH "Agak rendah"
#define TXT_SPO2_RENDAH      "Rendah"

// Warna
#define WARNA_BG        ST77XX_BLACK
#define WARNA_HEADER    ST77XX_BLUE
#define WARNA_TEKS      ST77XX_WHITE
#define WARNA_LABEL     ST77XX_CYAN
#define WARNA_GARIS     0x7BEF
#define WARNA_BAIK      ST77XX_GREEN
#define WARNA_WASPADA   ST77XX_YELLOW
#define WARNA_BURUK     ST77XX_RED

// =====================================================
//  PENGATURAN WAKTU (ms) - TIDAK DIUBAH
// =====================================================
const unsigned long TAMPIL_MULAI_MS   = 10000; // nilai berjalan tampil setelah 10 detik
const unsigned long SAMPLING_AKHIR_MS = 30000; // pencatatan sampel berhenti di detik 30
const unsigned long FINAL_MS          = 31000; // nilai final keluar di detik 31
const unsigned long TAMPIL_HASIL_MS   = 10000; // hasil final tampil 10 detik

// =====================================================
//  PENGATURAN SENSOR - TIDAK DIUBAH
// =====================================================
const long IR_THRESHOLD    = 50000;
const int  MIN_SAMPEL_BPM  = 10;
const int  MIN_SAMPEL_SPO2 = 5;

Adafruit_ST7735 tft = Adafruit_ST7735(TFT_CS, TFT_DC, TFT_RST);
MAX30105 particleSensor;
WebSocketsClient webSocket;

// ====== BPM: rata-rata berjalan ======
const byte RATE_SIZE = 8;
byte rates[RATE_SIZE];
byte rateSpot  = 0;
byte rateCount = 0;
int  beatAvg   = 0;
float totalBPM = 0;
int   totalCountBPM = 0;
long  lastBeat = 0;

// ====== SpO2: buffer algoritma Maxim (100 sampel @ 25 sps) ======
const int BUF_SIZE = 100;
uint32_t irBuffer[BUF_SIZE];
uint32_t redBuffer[BUF_SIZE];
int bufCount = 0;
int newSamples = 0;
uint32_t sumRed = 0, sumIR = 0;
byte dsCount = 0;

int32_t spo2Val;
int8_t  validSPO2;
int32_t hrDummy;
int8_t  validHRDummy;

int   spo2Now = 0;
float totalSPO2 = 0;
int   totalCountSPO2 = 0;

// ====== Status ======
bool jariAda  = false;
bool terkunci = false;
int  bpmFinal = 0;
int  spo2Final = 0;
long lastIR = 0;
unsigned long jariMulai  = 0;
unsigned long hasilMulai = 0;
unsigned long lastPrint  = 0;

// [INTEGRASI] Status kendali dashboard & koneksi
bool modeAktif   = false;
bool wsConnected = false;
unsigned long lastStandbySend = 0;

// =====================================================
//  KATEGORI & WARNA - TIDAK DIUBAH
// =====================================================
const char* kategoriBPM(int bpm) {
  if (bpm < 60)   return TXT_BPM_RENDAH;
  if (bpm <= 100) return TXT_BPM_NORMAL;
  return TXT_BPM_TINGGI;
}
uint16_t warnaBPM(int bpm) {
  if (bpm < 60)   return WARNA_WASPADA;
  if (bpm <= 100) return WARNA_BAIK;
  return WARNA_BURUK;
}
const char* kategoriSPO2(int s) {
  if (s >= 95) return TXT_SPO2_NORMAL;
  if (s >= 90) return TXT_SPO2_AGAK_RENDAH;
  return TXT_SPO2_RENDAH;
}
uint16_t warnaSPO2(int s) {
  if (s >= 95) return WARNA_BAIK;
  if (s >= 90) return WARNA_WASPADA;
  return WARNA_BURUK;
}

// =====================================================
//  FUNGSI LCD - TIDAK DIUBAH
// =====================================================
void gambarLayout() {
  tft.fillScreen(WARNA_BG);

  // Header
  tft.fillRect(0, 0, LCD_W, 16, WARNA_HEADER);
  tft.setTextSize(1);
  tft.setTextColor(WARNA_TEKS);
  tft.setCursor(4, 4);
  tft.print(TXT_JUDUL);

  // Label & garis pemisah
  tft.setTextColor(WARNA_LABEL);
  tft.setCursor(4, 38);
  tft.print(TXT_LABEL_BPM);
  tft.setCursor(86, 38);
  tft.print(TXT_LABEL_SPO2);
  tft.drawFastVLine(80, 34, 62, WARNA_GARIS);
}

void tampilStatus(const char* teks, uint16_t warna) {
  tft.fillRect(0, 20, LCD_W, 12, WARNA_BG);
  tft.setTextSize(1);
  tft.setTextColor(warna);
  tft.setCursor(4, 22);
  tft.print(teks);
}

void tampilFooter(const char* teks, uint16_t warna) {
  tft.fillRect(0, 108, LCD_W, 20, WARNA_BG);
  tft.setTextSize(1);
  tft.setTextColor(warna);
  tft.setCursor(4, 114);
  tft.print(teks);
}

void tampilNilai(int bpm, int spo2) {
  tft.fillRect(0, 50, 79, 50, WARNA_BG);
  tft.fillRect(82, 50, 78, 50, WARNA_BG);

  // ---- BPM ----
  tft.setTextSize(3);
  tft.setCursor(4, 54);
  if (bpm > 0) {
    tft.setTextColor(warnaBPM(bpm));
    tft.print(bpm);
    tft.setTextSize(1);
    tft.setCursor(4, 84);
    tft.print(kategoriBPM(bpm));
  } else {
    tft.setTextColor(WARNA_GARIS);
    tft.print("--");
  }

  // ---- SpO2 ----
  tft.setTextSize(3);
  tft.setCursor(86, 54);
  if (spo2 > 0) {
    tft.setTextColor(warnaSPO2(spo2));
    tft.print(spo2);
    tft.setTextSize(1);
    tft.setCursor(86, 84);
    tft.print(kategoriSPO2(spo2));
  } else {
    tft.setTextColor(WARNA_GARIS);
    tft.print("--");
  }
}

void tampilIdle() {
  gambarLayout();
  tampilStatus(TXT_TEMPEL, WARNA_TEKS);
  tampilNilai(0, 0);
  tampilFooter("", WARNA_TEKS);
}

void tampilStandby() {
  gambarLayout();
  tampilStatus(TXT_STANDBY, WARNA_LABEL);
  tampilNilai(0, 0);
  tampilFooter(TXT_FOOTER_STANDBY, WARNA_TEKS);
}

// =====================================================
//  RESET - TIDAK DIUBAH
// =====================================================
void resetPengukuran() {
  rateSpot = 0; rateCount = 0; beatAvg = 0;
  totalBPM = 0; totalCountBPM = 0; lastBeat = 0;

  bufCount = 0; newSamples = 0;
  sumRed = 0; sumIR = 0; dsCount = 0;
  spo2Now = 0; totalSPO2 = 0; totalCountSPO2 = 0;

  terkunci = false;
  bpmFinal = 0; spo2Final = 0;
  lastPrint = 0;
  particleSensor.clearFIFO();
}

// =====================================================
// [INTEGRASI] KIRIM STATUS & DATA KE DASHBOARD VIA FLASK
// =====================================================
void kirimStatusDashboard(const char* state, unsigned long elapsedSec, int bpm, int spo2, long irVal) {
  if (!wsConnected) return;

  const char* bpmCat  = (bpm > 0)  ? kategoriBPM(bpm)   : "--";
  const char* spo2Cat = (spo2 > 0) ? kategoriSPO2(spo2) : "--";

  char json[256];
  snprintf(json, sizeof(json),
           "{\"state\":\"%s\",\"elapsed\":%lu,\"bpm\":%d,\"spo2\":%d,"
           "\"bpm_status\":\"%s\",\"spo2_status\":\"%s\",\"ir\":%ld}",
           state, elapsedSec, bpm, spo2, bpmCat, spo2Cat, irVal);
  webSocket.sendTXT(json);
}

// =====================================================
// [INTEGRASI] TERIMA PERINTAH PLAY / STOP / RESET
// =====================================================
void onWebSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      if (wsConnected) {
        Serial.println("[WS] Terputus dari server Flask.");
      }
      wsConnected = false;
      break;

    case WStype_CONNECTED:
      wsConnected = true;
      Serial.println("[WS] Terhubung ke server Flask!");
      if (modeAktif) {
        kirimStatusDashboard(jariAda ? "COLLECTING" : "NO_FINGER", 0, 0, 0, lastIR);
      } else {
        kirimStatusDashboard("STANDBY", 0, 0, 0, 0);
      }
      break;

    case WStype_TEXT: {
      char msg[128];
      size_t copyLen = (length < sizeof(msg) - 1) ? length : (sizeof(msg) - 1);
      memcpy(msg, payload, copyLen);
      msg[copyLen] = '\0';

      if (strstr(msg, "PLAY") != NULL) {
        modeAktif = true;
        jariAda = false;
        lastIR = 0;
        resetPengukuran();
        tampilIdle();
        Serial.println("[CMD] PLAY diterima. Letakkan jari telunjuk di sensor...");
        kirimStatusDashboard("NO_FINGER", 0, 0, 0, 0);
      } else if (strstr(msg, "STOP") != NULL) {
        modeAktif = false;
        jariAda = false;
        lastIR = 0;
        resetPengukuran();
        tampilStandby();
        Serial.println("[CMD] STOP diterima. Sistem Standby.");
        kirimStatusDashboard("STANDBY", 0, 0, 0, 0);
      } else if (strstr(msg, "RESET") != NULL) {
        jariAda = false;
        lastIR = 0;
        resetPengukuran();
        if (modeAktif) {
          tampilIdle();
          Serial.println("[CMD] RESET diterima. Siap ukur ulang.");
          kirimStatusDashboard("NO_FINGER", 0, 0, 0, 0);
        } else {
          tampilStandby();
          Serial.println("[CMD] RESET diterima (Standby).");
          kirimStatusDashboard("STANDBY", 0, 0, 0, 0);
        }
      }
      break;
    }

    default:
      break;
  }
}

// =====================================================
// [INTEGRASI] MUAT, SIMPAN, & SAMBUNG ULANG WI-FI VIA SERIAL
// =====================================================
void muatKonfigurasiJaringan() {
  prefs.begin("netcfg", true);
  wifiSsid     = prefs.getString("ssid", DEFAULT_WIFI_SSID);
  wifiPassword = prefs.getString("pass", DEFAULT_WIFI_PASSWORD);
  serverHost   = prefs.getString("host", DEFAULT_SERVER_HOST);
  prefs.end();
}

void simpanKonfigurasiJaringan() {
  prefs.begin("netcfg", false);
  prefs.putString("ssid", wifiSsid);
  prefs.putString("pass", wifiPassword);
  prefs.putString("host", serverHost);
  prefs.end();
}

void cetakInfoJaringan() {
  Serial.println("=============================================");
  Serial.println("[NET] KONFIGURASI JARINGAN TERSIMPAN:");
  Serial.print("  WiFi SSID   : "); Serial.println(wifiSsid);
  Serial.print("  Server Host : "); Serial.print(serverHost);
  Serial.print(":"); Serial.println(SERVER_PORT);
  Serial.print("  Status WiFi : ");
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Terhubung (IP ESP32: ");
    Serial.print(WiFi.localIP());
    Serial.println(")");
  } else {
    Serial.println("Belum terhubung");
  }
  Serial.print("  Status WS   : ");
  Serial.println(wsConnected ? "Terhubung ke Flask" : "Belum terhubung");
  Serial.println("---------------------------------------------");
  Serial.println("Perintah Serial Monitor (115200 baud):");
  Serial.println("  SET:NamaWiFi|Password|IP_Laptop");
  Serial.println("  WIFI:NamaWiFi|Password");
  Serial.println("  IP:IP_Laptop");
  Serial.println("  INFO");
  Serial.println("  RESETWIFI");
  Serial.println("=============================================");
}

void sambungUlangJaringan() {
  webSocket.disconnect();
  wsConnected = false;

  tampilStatus("Menghubungkan WiFi...", WARNA_TEKS);
  WiFi.disconnect(true);
  delay(100);
  WiFi.mode(WIFI_STA);
  WiFi.begin(wifiSsid.c_str(), wifiPassword.c_str());

  Serial.print("[NET] Menghubungkan ke WiFi: ");
  Serial.println(wifiSsid);

  int percobaan = 0;
  while (WiFi.status() != WL_CONNECTED && percobaan < 20) {
    delay(500);
    Serial.print(".");
    percobaan++;
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[NET] WiFi terhubung! IP ESP32: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("[NET] WiFi belum terhubung, akan mencoba ulang otomatis...");
  }

  Serial.print("[NET] Menghubungkan WebSocket ke: ");
  Serial.print(serverHost);
  Serial.print(":");
  Serial.println(SERVER_PORT);

  webSocket.begin(serverHost.c_str(), SERVER_PORT, SERVER_PATH);
  webSocket.onEvent(onWebSocketEvent);
  webSocket.setReconnectInterval(3000);

  if (modeAktif) {
    tampilIdle();
  } else {
    tampilStandby();
  }
}

void prosesPerintahSerial(String cmd) {
  cmd.trim();
  if (cmd.length() == 0) return;

  String upper = cmd;
  upper.toUpperCase();

  if (upper == "INFO") {
    cetakInfoJaringan();
    return;
  }

  if (upper == "RESETWIFI") {
    prefs.begin("netcfg", false);
    prefs.clear();
    prefs.end();
    wifiSsid     = DEFAULT_WIFI_SSID;
    wifiPassword = DEFAULT_WIFI_PASSWORD;
    serverHost   = DEFAULT_SERVER_HOST;
    Serial.println("[NET] Konfigurasi dikembalikan ke pengaturan bawaan.");
    sambungUlangJaringan();
    return;
  }

  if (upper.startsWith("SET:")) {
    String arg = cmd.substring(4);
    int p1 = arg.indexOf('|');
    int p2 = arg.indexOf('|', p1 + 1);
    if (p1 > 0 && p2 > p1) {
      String newSsid = arg.substring(0, p1);
      String newPass = arg.substring(p1 + 1, p2);
      String newHost = arg.substring(p2 + 1);
      newSsid.trim();
      newHost.trim();
      if (newSsid.length() > 0 && newHost.length() > 0) {
        wifiSsid     = newSsid;
        wifiPassword = newPass;
        serverHost   = newHost;
        simpanKonfigurasiJaringan();
        Serial.println("[NET] WiFi & IP Server berhasil disimpan ke memori ESP32!");
        sambungUlangJaringan();
        return;
      }
    }
    Serial.println("[ERR] Format salah. Contoh: SET:HotspotKelas|12345678|192.168.43.105");
    return;
  }

  if (upper.startsWith("WIFI:")) {
    String arg = cmd.substring(5);
    int p1 = arg.indexOf('|');
    if (p1 > 0) {
      String newSsid = arg.substring(0, p1);
      String newPass = arg.substring(p1 + 1);
      newSsid.trim();
      if (newSsid.length() > 0) {
        wifiSsid     = newSsid;
        wifiPassword = newPass;
        simpanKonfigurasiJaringan();
        Serial.println("[NET] WiFi berhasil disimpan ke memori ESP32!");
        sambungUlangJaringan();
        return;
      }
    }
    Serial.println("[ERR] Format salah. Contoh: WIFI:HotspotKelas|12345678");
    return;
  }

  if (upper.startsWith("IP:")) {
    String newHost = cmd.substring(3);
    newHost.trim();
    if (newHost.length() > 0) {
      serverHost = newHost;
      simpanKonfigurasiJaringan();
      Serial.println("[NET] IP Server Flask berhasil disimpan ke memori ESP32!");
      sambungUlangJaringan();
      return;
    }
    Serial.println("[ERR] Format salah. Contoh: IP:192.168.43.105");
    return;
  }

  Serial.println("[ERR] Perintah tidak dikenal. Ketik INFO untuk melihat daftar perintah.");
}

void cekPerintahSerial() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (serialCmdBuffer.length() > 0) {
        prosesPerintahSerial(serialCmdBuffer);
        serialCmdBuffer = "";
      }
    } else {
      if (serialCmdBuffer.length() < 160) {
        serialCmdBuffer += c;
      }
    }
  }
}

// =====================================================
//  SETUP
// =====================================================
void setup() {
  Serial.begin(115200);

  // LCD
  tft.initR(JENIS_TAB);
  tft.setRotation(LCD_ROTASI);
  gambarLayout();

  // Sensor
  Wire.begin(21, 22);
  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("MAX30102 tidak terdeteksi. Cek wiring!");
    tampilStatus(TXT_SENSOR_ERR, WARNA_BURUK);
    while (1);
  }

  particleSensor.setup(0x3C, 1, 2, 100, 411, 4096);

  // Muat Wi-Fi & IP tersimpan dari memori internal ESP32 lalu sambungkan
  muatKonfigurasiJaringan();
  modeAktif = false;
  sambungUlangJaringan();
  cetakInfoJaringan();

  Serial.println("Sistem Standby. Tekan Play di dashboard untuk mulai...");
}

// =====================================================
//  PROSES SETIAP SAMPEL (100 Hz) - TIDAK DIUBAH
// =====================================================
void prosesSampel(uint32_t red, uint32_t ir, unsigned long elapsed) {
  // ---- BPM ----
  if (elapsed <= SAMPLING_AKHIR_MS && checkForBeat(ir)) {
    long now = millis();
    if (lastBeat > 0) {
      long delta = now - lastBeat;
      if (delta > 0 && delta < 3000) {
        float bpm = 60000.0 / delta;
        if (bpm > 40 && bpm < 180) {
          if (rateCount < 3 || abs((int)bpm - beatAvg) < 25) {
            rates[rateSpot++] = (byte)bpm;
            rateSpot %= RATE_SIZE;
            if (rateCount < RATE_SIZE) rateCount++;

            int sum = 0;
            for (byte i = 0; i < rateCount; i++) sum += rates[i];
            beatAvg = sum / rateCount;

            totalBPM += bpm;
            totalCountBPM++;
          }
        }
      }
    }
    lastBeat = now;
  }

  // ---- SpO2 (downsample 4:1 -> 25 sps) ----
  sumRed += red;
  sumIR  += ir;
  dsCount++;
  if (dsCount < 4) return;

  uint32_t r = sumRed / 4;
  uint32_t i = sumIR / 4;
  sumRed = 0; sumIR = 0; dsCount = 0;

  if (bufCount < BUF_SIZE) {
    redBuffer[bufCount] = r;
    irBuffer[bufCount]  = i;
    bufCount++;
  } else {
    for (int k = 1; k < BUF_SIZE; k++) {
      redBuffer[k - 1] = redBuffer[k];
      irBuffer[k - 1]  = irBuffer[k];
    }
    redBuffer[BUF_SIZE - 1] = r;
    irBuffer[BUF_SIZE - 1]  = i;
  }
  newSamples++;

  if (bufCount == BUF_SIZE && newSamples >= 25 && elapsed <= SAMPLING_AKHIR_MS) {
    newSamples = 0;
    maxim_heart_rate_and_oxygen_saturation(irBuffer, BUF_SIZE, redBuffer,
                                           &spo2Val, &validSPO2,
                                           &hrDummy, &validHRDummy);
    if (validSPO2 && spo2Val >= 80 && spo2Val <= 100) {
      spo2Now = (int)spo2Val;
      totalSPO2 += spo2Val;
      totalCountSPO2++;
    }
  }
}

// =====================================================
//  LOOP
// =====================================================
void loop() {
  // [INTEGRASI] Cek perintah pergantian Wi-Fi / IP dari Serial Monitor
  cekPerintahSerial();

  if (WiFi.status() == WL_CONNECTED) {
    webSocket.loop();
  }

  if (!modeAktif) {
    particleSensor.check();
    while (particleSensor.available()) {
      particleSensor.getFIFORed();
      particleSensor.getFIFOIR();
      particleSensor.nextSample();
    }

    if (millis() - lastStandbySend >= 2000) {
      lastStandbySend = millis();
      kirimStatusDashboard("STANDBY", 0, 0, 0, 0);
    }
    return;
  }

  // ===== FASE HASIL: tampil 10 detik, lalu kembali Standby =====
  if (terkunci) {
    unsigned long dt = millis() - hasilMulai;

    if (millis() - lastPrint >= 1000) {
      lastPrint = millis();

      tampilStatus(TXT_FINAL, WARNA_BAIK);
      tampilNilai(bpmFinal, spo2Final);

      int sisa = (dt < TAMPIL_HASIL_MS) ? (TAMPIL_HASIL_MS - dt + 999) / 1000 : 0;
      char buf[32];
      snprintf(buf, sizeof(buf), "%s %d", TXT_FOOTER_RESET, sisa);
      tampilFooter(buf, WARNA_TEKS);

      Serial.print("BPM Final = ");  Serial.print(bpmFinal);
      Serial.print(" | SpO2 Final = "); Serial.print(spo2Final);
      Serial.println("%");

      kirimStatusDashboard("FINAL_HOLD", sisa, bpmFinal, spo2Final, lastIR);
    }

    if (dt >= TAMPIL_HASIL_MS) {
      resetPengukuran();
      jariAda = false;
      lastIR = 0;
      modeAktif = false;
      tampilStandby();
      Serial.println("--- Mereset ke Standby ---");
      kirimStatusDashboard("STANDBY", 0, 0, 0, 0);
    }
    return;
  }

  // ===== Baca FIFO sensor =====
  particleSensor.check();
  while (particleSensor.available()) {
    uint32_t red = particleSensor.getFIFORed();
    uint32_t ir  = particleSensor.getFIFOIR();
    particleSensor.nextSample();
    lastIR = ir;

    if (ir < IR_THRESHOLD) continue;

    if (!jariAda) {
      jariAda = true;
      resetPengukuran();
      jariMulai = millis();
      tampilStatus(TXT_JARI_TERDETEKSI, WARNA_BAIK);
      tampilNilai(0, 0);
      tampilFooter(TXT_FOOTER_UKUR, WARNA_TEKS);
      Serial.println("Jari terdeteksi. Jangan bergerak...");
      kirimStatusDashboard("COLLECTING", 0, 0, 0, ir);
      break;
    }

    prosesSampel(red, ir, millis() - jariMulai);
  }

  // ===== Jari dilepas sebelum selesai -> reset =====
  if (lastIR < IR_THRESHOLD) {
    if (jariAda) {
      jariAda = false;
      resetPengukuran();
      tampilIdle();
      tampilStatus(TXT_JARI_LEPAS, WARNA_WASPADA);
      Serial.println("Jari dilepas. Data direset.");
      kirimStatusDashboard("FINGER_REMOVED", 0, 0, 0, lastIR);
    }
    return;
  }

  if (!jariAda) return;

  unsigned long elapsed = millis() - jariMulai;

  // ===== Detik 31: hitung rata-rata keseluruhan =====
  if (elapsed >= FINAL_MS) {
    if (totalCountBPM >= MIN_SAMPEL_BPM && totalCountSPO2 >= MIN_SAMPEL_SPO2) {
      bpmFinal  = (int)(totalBPM / totalCountBPM + 0.5);
      spo2Final = (int)(totalSPO2 / totalCountSPO2 + 0.5);
      terkunci = true;
      hasilMulai = millis();
      lastPrint = 0;
      Serial.println("=== PENGUKURAN SELESAI ===");
      Serial.print("Hasil BPM: ");  Serial.print(totalCountBPM);
      Serial.print(" | Hasil SpO2: "); Serial.println(totalCountSPO2);

      kirimStatusDashboard("FINAL", elapsed / 1000, bpmFinal, spo2Final, lastIR);
    } else {
      Serial.println("Perlu pengukuran ulang.");
      tampilStatus(TXT_ULANG, WARNA_WASPADA);
      tampilNilai(0, 0);
      resetPengukuran();
      jariMulai = millis();
      kirimStatusDashboard("INSUFFICIENT_DATA", 0, 0, 0, lastIR);
    }
    return;
  }

  // ===== Tampilan 1x per detik (selama pengukuran) =====
  if (millis() - lastPrint >= 1000) {
    lastPrint = millis();

    char buf[40];
    if (elapsed < TAMPIL_MULAI_MS || rateCount < 4 || spo2Now == 0) {
      if (elapsed >= 15000) {
        tampilStatus(TXT_POSISI_JARI, WARNA_WASPADA);
        tampilNilai(0, 0);
        Serial.print("[");  Serial.print(elapsed / 1000);
        Serial.println("] Posisi jari kurang pas!");
        kirimStatusDashboard("FINGER_POSITION", elapsed / 1000, 0, 0, lastIR);
      } else {
        snprintf(buf, sizeof(buf), "%s... %lu", TXT_KUMPUL, elapsed / 1000);
        tampilStatus(buf, WARNA_TEKS);
        tampilNilai(0, 0);
        kirimStatusDashboard("COLLECTING", elapsed / 1000, 0, 0, lastIR);
      }
    } else {
      snprintf(buf, sizeof(buf), "%s... %lu", TXT_UKUR, elapsed / 1000);
      tampilStatus(buf, WARNA_TEKS);
      tampilNilai(beatAvg, spo2Now);

      Serial.print("[");  Serial.print(elapsed / 1000);
      Serial.print("  BPM = ");  Serial.print(beatAvg);
      Serial.print(" | SpO2 = ");    Serial.print(spo2Now);
      Serial.println("%");

      kirimStatusDashboard("MEASURING", elapsed / 1000, beatAvg, spo2Now, lastIR);
    }
  }
}