# Real-Time Vital Telemetry System

**End-to-End Physiological Signal Acquisition, Bidirectional WebSocket Telemetry, and Live Clinical Visualization Platform**

![Firmware](https://img.shields.io/badge/Firmware-C%2B%2B%20%7C%20Embedded-00599C?style=flat-square)
![Backend](https://img.shields.io/badge/Backend-Python%20%7C%20Flask-3776AB?style=flat-square)
![Protocol](https://img.shields.io/badge/Transport-Full--Duplex%20WebSocket-009688?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

---

## Executive Overview

**Real-Time Vital Telemetry System** is a full-stack physiological monitoring platform engineered to capture, process, and stream heart rate (**BPM**) and peripheral oxygen saturation (**SpO₂**) metrics from an edge optical sensing node to a live web dashboard with sub-second latency.

Unlike basic unidirectional sensor loggers, this platform implements a **synchronized state machine** across both edge hardware and browser clients—enabling remote session control (`PLAY`, `STOP`, `RESET`), real-time photoplethysmogram (**PPG**) waveform rendering, automated signal quality validation, and field-deployable network provisioning without enclosure disassembly.

---

## Visual Showcase

### Live Web Telemetry & Analytics Dashboard
Real-time vital sign gauges, physiological threshold indicators, live PPG waveform canvas, 5-minute rolling trend analytics, and automated voice readout.

<p align="center">
  <img src="docs/dashboard-live.png" alt="Live Vital Telemetry Dashboard" width="100%" />
</p>

### Edge Telemetry Node Lifecycle
Hardware enclosure featuring an integrated TFT status display and optical pulse oximetry sensor across operational states:

| 1. Network Provisioning & Handshake | 2. Standby & Remote Ready State | 3. Locked Vital Sign Output |
| :---: | :---: | :---: |
| <img src="docs/hardware-prototipe-connect-wifi.png" alt="Hardware WiFi Connection" width="100%" /> | <img src="docs/hardware-prototipe-before-play.png" alt="Hardware Standby Mode" width="100%" /> | <img src="docs/hardware-prototipe-hasil.png" alt="Hardware Final Measurement" width="100%" /> |
| Connects to local WLAN and establishes persistent WebSocket session | Synchronized standby state awaiting remote `PLAY` trigger from web UI | Displays validated final BPM & SpO₂ classification upon 31s cycle completion |

---

## System Architecture

```text
+-----------------------------------+       Full-Duplex WebSocket       +-----------------------------------+
|        EDGE TELEMETRY NODE        | <===============================> |       TELEMETRY BROKER SERVER     |
|                                   |           (/ws/esp32)             |                                   |
|  - Optical PPG Sensor (100 Hz)    |                                   |  - Python Flask Application       |
|  - Real-Time BPM & SpO2 DSP       |   JSON Telemetry & State Sync     |  - Concurrent Socket Router       |
|  - On-Device TFT Status UI (SPI)  |   (COLLECTING / MEASURING /       |  - Zero Serial-Port Contention    |
|  - NVS Flash Config Storage       |    FINGER_POSITION / FINAL)       |                                   |
+-----------------------------------+                                   +-----------------+-----------------+
                                                                                          |
                                                                           Full-Duplex    |
                                                                            WebSocket     |
                                                                         (/ws/dashboard)  |
                                                                                          v
                                                                        +-----------------------------------+
                                                                        |      WEB MONITORING DASHBOARD     |
                                                                        |                                   |
                                                                        |  - Live PPG Waveform Canvas       |
                                                                        |  - Clinical Range Classification  |
                                                                        |  - 5-Min Trend & Session Stats    |
                                                                        |  - CSV Export & TTS Voice Alert   |
                                                                        +-----------------------------------+
