import json
import threading
from flask import Flask, render_template, send_from_directory, jsonify
from flask_sock import Sock

app = Flask(__name__, template_folder="templates", static_folder="static")
sock = Sock(app)

# Daftar koneksi WebSocket aktif (dipisahkan antara ESP32 dan Browser Dashboard)
esp32_clients = set()
dashboard_clients = set()
clients_lock = threading.Lock()

# Menyimpan status terakhir murni dari ESP32 (tanpa perhitungan ulang di server)
latest_esp32_data = {
    "state": "STANDBY",
    "elapsed": 0,
    "bpm": 0,
    "spo2": 0,
    "bpm_status": "--",
    "spo2_status": "--",
    "ir": 0,
    "esp32_connected": False,
}


def broadcast_to_dashboards(payload_dict):
    """Mengirim data JSON dari ESP32 ke semua browser dashboard yang terbuka."""
    message = json.dumps(payload_dict)
    dead_clients = []

    with clients_lock:
        targets = list(dashboard_clients)

    for ws in targets:
        try:
            ws.send(message)
        except Exception:
            dead_clients.append(ws)

    if dead_clients:
        with clients_lock:
            for ws in dead_clients:
                dashboard_clients.discard(ws)


def send_command_to_esp32(command_str):
    """Meneruskan perintah tombol (PLAY / STOP / RESET) ke ESP32."""
    dead_clients = []
    sent_count = 0

    with clients_lock:
        targets = list(esp32_clients)

    for ws in targets:
        try:
            ws.send(command_str)
            sent_count += 1
        except Exception:
            dead_clients.append(ws)

    if dead_clients:
        with clients_lock:
            for ws in dead_clients:
                esp32_clients.discard(ws)

    return sent_count > 0


# =====================================================
# ROUTE HALAMAN WEB & ASET DASHBOARD
# =====================================================
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/css/<path:filename>")
def serve_css(filename):
    return send_from_directory("static/css", filename)


@app.route("/js/<path:filename>")
def serve_js(filename):
    return send_from_directory("static/js", filename)


@app.route("/lib/<path:filename>")
def serve_lib(filename):
    return send_from_directory("static/lib", filename)


@app.route("/api/status")
def api_status():
    with clients_lock:
        connected = len(esp32_clients) > 0
    data = dict(latest_esp32_data)
    data["esp32_connected"] = connected
    return jsonify(data)


# =====================================================
# WEBSOCKET KHUSUS ESP32 (/ws/esp32)
# =====================================================
@sock.route("/ws/esp32")
def ws_esp32(ws):
    global latest_esp32_data

    with clients_lock:
        esp32_clients.add(ws)
        latest_esp32_data["esp32_connected"] = True

    print("[ESP32] Terhubung ke server Flask!")
    broadcast_to_dashboards(latest_esp32_data)

    try:
        while True:
            raw_msg = ws.receive()
            if raw_msg is None:
                break

            try:
                data = json.loads(raw_msg)
                data["esp32_connected"] = True
                latest_esp32_data = data

                state = data.get("state", "")
                if state != "STANDBY":
                    print(
                        f"[ESP32] State={state} | Detik={data.get('elapsed', 0)} | "
                        f"BPM={data.get('bpm', 0)} ({data.get('bpm_status', '--')}) | "
                        f"SpO2={data.get('spo2', 0)}% ({data.get('spo2_status', '--')})"
                    )

                broadcast_to_dashboards(data)
            except json.JSONDecodeError:
                print(f"[ESP32] Pesan non-JSON diterima: {raw_msg}")
    finally:
        with clients_lock:
            esp32_clients.discard(ws)
            still_connected = len(esp32_clients) > 0
            latest_esp32_data["esp32_connected"] = still_connected

        print("[ESP32] Terputus dari server Flask.")
        broadcast_to_dashboards(latest_esp32_data)


# =====================================================
# WEBSOCKET KHUSUS DASHBOARD BROWSER (/ws/dashboard)
# =====================================================
@sock.route("/ws/dashboard")
def ws_dashboard(ws):
    with clients_lock:
        dashboard_clients.add(ws)
        current_snapshot = dict(latest_esp32_data)
        current_snapshot["esp32_connected"] = len(esp32_clients) > 0

    print("[DASHBOARD] Browser terhubung.")
    # Kirim kondisi terakhir ESP32 begitu dashboard dibuka
    try:
        ws.send(json.dumps(current_snapshot))
    except Exception:
        pass

    try:
        while True:
            raw_msg = ws.receive()
            if raw_msg is None:
                break

            cmd = ""
            try:
                parsed = json.loads(raw_msg)
                cmd = str(parsed.get("action") or parsed.get("command") or "").upper()
            except json.JSONDecodeError:
                cmd = raw_msg.strip().upper()

            if cmd in ("PLAY", "STOP", "RESET"):
                print(f"[DASHBOARD -> ESP32] Perintah: {cmd}")
                ok = send_command_to_esp32(cmd)
                if not ok:
                    print("[PERINGATAN] Perintah gagal: ESP32 belum terhubung.")
                    ws.send(
                        json.dumps(
                            {
                                "type": "warning",
                                "message": "ESP32 belum terhubung ke server Flask.",
                                "esp32_connected": False,
                            }
                        )
                    )
    finally:
        with clients_lock:
            dashboard_clients.discard(ws)
        print("[DASHBOARD] Browser terputus.")


if __name__ == "__main__":
    print("====================================================")
    print(" Server Flask Monitoring BPM & SpO2 Berjalan")
    print(" Buka di browser : http://127.0.0.1:5000")
    print(" Jalur ESP32     : ws://<IP-LAPTOP>:5000/ws/esp32")
    print(" Tekan Ctrl+C di terminal untuk menghentikan server")
    print("====================================================")
    app.run(host="0.0.0.0", port=5000, debug=False)