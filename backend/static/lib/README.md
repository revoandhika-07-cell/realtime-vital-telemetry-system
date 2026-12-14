# Library lokal

Semua file di folder ini disimpan lokal supaya dashboard tetap jalan tanpa internet (saat laptop terhubung ke WiFi ESP32).

| Folder | Library | Versi | Lisensi | Dipakai untuk | Sumber unduhan |
|---|---|---|---|---|---|
| `smoothie/` | Smoothie Charts | 1.36.1 | MIT (`smoothie/LICENSE.txt`) | Grafik gelombang PPG yang bergulir | Paket npm `smoothie` |
| `chartjs/` | Chart.js | 4.6.2 | MIT (`chartjs/LICENSE.md`) | Grafik tren BPM & SpO₂ | Paket npm `chart.js` (`dist/chart.umd.min.js`) |
| `fonts/manrope/` | Manrope (variable, subset latin & latin-ext) | 5.3.0 | SIL OFL 1.1 (`fonts/manrope/OFL.txt`) | Font antarmuka | Paket npm `@fontsource-variable/manrope` |

Catatan:
- Ikon berupa SVG inline di `index.html`, jadi tidak perlu file ikon.
