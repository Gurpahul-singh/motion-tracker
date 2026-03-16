


"""
server.py — Motion Tracker Backend
====================================
Reads signed 16-bit IMU data from FPGA over UART, parses each CSV packet,
and broadcasts it to all connected browser clients via WebSocket (SocketIO).

Packet format (one line per sample):
    ax,ay,az,gx,gy,gz\n
Example:
    1024,-512,16384,12,-4,88\n
"""

import threading
import time
import serial
import serial.tools.list_ports
from flask import Flask, render_template
from flask_socketio import SocketIO
import random

# ─── Configuration ────────────────────────────────────────────────────────────
SERIAL_PORT     = "/dev/ttyUSB0"  # Change to your port (e.g. "COM3" on Windows)
BAUD_RATE       = 115200
RECONNECT_DELAY = 3               # Seconds between reconnection attempts
HOST            = "0.0.0.0"
PORT            = 5000
DEBUG           = False           # Set True for verbose Flask/SocketIO output

# ── Simulator ─────────────────────────────────────────────────────────────────
# Set SIMULATE = True to generate fake IMU data without any hardware.
# The simulator produces smooth sinusoidal motion so you can verify the
# 3D visualizer works end-to-end before connecting your FPGA.
SIMULATE        = True            # ← flip to False when real hardware is ready
SIMULATE_HZ     = 50             # Packets per second in simulator mode
# ──────────────────────────────────────────────────────────────────────────────

app = Flask(__name__)
app.config["SECRET_KEY"] = "motion-tracker-secret"

# async_mode="threading" keeps things simple and compatible with pyserial
# socketio = SocketIO(app, async_mode="threading", cors_allowed_origins="*")
socketio = SocketIO(
    app,
    cors_allowed_origins="*",
    async_mode="threading",
    manage_session=False
)



# ─── Packet Parser ────────────────────────────────────────────────────────────

def parse_packet(raw_line: str) -> dict | None:
    """
    Parse a raw UART line into a dictionary of IMU values.

    Returns a dict with keys ax,ay,az,gx,gy,gz (all int) on success,
    or None if the packet is malformed or any value is out of int16 range.
    """
    try:
        parts = raw_line.strip().split(",")
        if len(parts) != 6:
            return None

        keys   = ("ax", "ay", "az", "gx", "gy", "gz")
        values = [int(p) for p in parts]

        # Validate signed 16-bit range (−32768 … 32767)
        for v in values:
            if not (-32768 <= v <= 32767):
                return None

        return dict(zip(keys, values))

    except (ValueError, AttributeError):
        return None


# ─── Serial Reader Thread ─────────────────────────────────────────────────────

def serial_reader():
    """
    Background thread: opens the serial port, reads lines, parses packets,
    and emits valid data to all SocketIO clients.

    Automatically reconnects on disconnect or error.
    """
    while True:
        ser = None
        try:
            print(f"[Serial] Connecting to {SERIAL_PORT} @ {BAUD_RATE} baud…")
            ser = serial.Serial(
                port=SERIAL_PORT,
                baudrate=BAUD_RATE,
                timeout=2,            # Read timeout (seconds)
                bytesize=serial.EIGHTBITS,
                parity=serial.PARITY_NONE,
                stopbits=serial.STOPBITS_ONE,
            )
            print(f"[Serial] Connected.")
            socketio.emit("status", {"connected": True})

            while True:
                raw = ser.readline()          # Blocking read until \n or timeout
                if not raw:
                    continue                  # Timeout — try again

                line = raw.decode("ascii", errors="replace")
                packet = parse_packet(line)

                if packet:
                    # Broadcast parsed IMU data to every connected browser
                    socketio.emit("imu_data", packet)
                else:
                    print(f"[Serial] Malformed packet ignored: {line.strip()!r}")

        except serial.SerialException as exc:
            print(f"[Serial] Error: {exc}")
            socketio.emit("status", {"connected": False})

        finally:
            if ser and ser.is_open:
                ser.close()
            print(f"[Serial] Reconnecting in {RECONNECT_DELAY}s…")
            time.sleep(RECONNECT_DELAY)


# ─── Flask Routes ─────────────────────────────────────────────────────────────

@app.route("/")
def index():
    """Serve the single-page visualizer."""
    return render_template("index.html")


# ─── SocketIO Events ──────────────────────────────────────────────────────────

@socketio.on("connect")
def on_connect():
    print("[WS] Client connected.")

# @socketio.on("disconnect")
# def on_disconnect():
#     print("[WS] Client disconnected.")


@socketio.on("connect")
def on_connect():
    print("[WS] Client connected.")
    
    if SIMULATE:
        socketio.emit("status", {"connected": True, "mode": "simulator"})
    else:
        socketio.emit("status", {"connected": True})


# ─── Simulator Thread ─────────────────────────────────────────────────────────

def simulator():
    """
    Background thread that emits synthetic IMU data at SIMULATE_HZ.

    Generates smooth sinusoidal motion across all 6 axes so you can verify
    the full pipeline (WebSocket → math.js → Three.js) without any hardware.

    Axis behaviour:
      ax, ay, az  — sinusoidal accelerometer values (gravity rotates around axes)
      gx, gy, gz  — slow sinusoidal gyro rates (°/s scaled to raw LSB)
    """
    import math
    import random

    # Persistent orientation state (radians)
    roll = 0.0
    pitch = 0.0
    yaw = 0.0
    ACCEL_SCALE = 16384   # LSB/g  for ±2g range
    GYRO_SCALE  = 131     # LSB/°/s for ±250°/s range
    interval    = 1.0 / SIMULATE_HZ

    print("[Simulator] Running — fake IMU data active.")
    socketio.emit("status", {"connected": True, "mode": "simulator"})

    t = 0.0
    




    while True:

        dt = interval

        # ─── 1. Simulated angular velocity (deg/s) ──────────────────────────
        gx_deg = 60.0 * math.sin(t * 0.7)
        gy_deg = 45.0 * math.cos(t * 0.5)
        gz_deg = 30.0 * math.sin(t * 0.3)

        # Convert to rad/s
        gx = math.radians(gx_deg)
        gy = math.radians(gy_deg)
        gz = math.radians(gz_deg)

        # ─── 2. Integrate orientation ───────────────────────────────────────
        roll  += gx * dt
        pitch += gy * dt
        yaw   += gz * dt

        # ─── 3. Compute gravity projection in body frame ───────────────────
        # Gravity vector in world frame = (0, 0, 1g)

        g = 1.0

        ax_g = g * (
            -math.sin(pitch)
        )

        ay_g = g * (
            math.sin(roll) * math.cos(pitch)
        )

        az_g = g * (
            math.cos(roll) * math.cos(pitch)
        )

        # ─── 4. Add linear acceleration component ───────────────────────────
        lin_ax = 0.3 * math.sin(t * 3.0)
        lin_ay = 0.2 * math.cos(t * 2.0)
        lin_az = 0.4 * math.sin(t * 4.0)

        ax_total = ax_g + lin_ax
        ay_total = ay_g + lin_ay
        az_total = az_g + lin_az

        # ─── 5. Convert to raw MPU units ────────────────────────────────────
        ax_raw = int(ax_total * ACCEL_SCALE)
        ay_raw = int(ay_total * ACCEL_SCALE)
        az_raw = int(az_total * ACCEL_SCALE)

        gx_raw = int(gx_deg * GYRO_SCALE)
        gy_raw = int(gy_deg * GYRO_SCALE)
        gz_raw = int(gz_deg * GYRO_SCALE)

        # Clamp to int16
        def clamp(v): return max(-32768, min(32767, v))

        packet = {
            "ax": clamp(ax_raw),
            "ay": clamp(ay_raw),
            "az": clamp(az_raw),
            "gx": clamp(gx_raw),
            "gy": clamp(gy_raw),
            "gz": clamp(gz_raw),
        }

        socketio.emit("imu_data", packet)

        t += dt
        time.sleep(dt)


# ─── Entry Point ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    if SIMULATE:
        print("[Server] SIMULATE=True — no UART hardware needed.")
        t = threading.Thread(target=simulator, daemon=True)
    else:
        print(f"[Server] SIMULATE=False — reading from {SERIAL_PORT}.")
        t = threading.Thread(target=serial_reader, daemon=True)

    t.start()
    print(f"[Server] Starting on http://{HOST}:{PORT}")
    socketio.run(app, host=HOST, port=PORT, debug=DEBUG, use_reloader=False)