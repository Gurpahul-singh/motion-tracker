# FPGA Motion Tracker

Real-time 3D orientation visualizer for an FPGA + MPU-6050 IMU system.

```
FPGA (Verilog I²C Master)
    └─► MPU-6050 (accelerometer + gyroscope)
            └─► UART (115200 baud, CSV packets)
                    └─► server.py (Flask + SocketIO + PySerial)
                                └─► Browser (Three.js cube)
```

---

## Quick Start

### 1. Install dependencies

```bash
cd motion-tracker
pip install -r requirements.txt
```

### 2. Configure the serial port

Edit the top of `server.py`:

```python
SERIAL_PORT = "/dev/ttyUSB0"   # Linux
# SERIAL_PORT = "COM3"         # Windows
BAUD_RATE   = 115200
```

### 3. Run the server

```bash
python server.py
```

Open **http://localhost:5000** in your browser.

---

## UART Packet Format

One ASCII line per sample, terminated with `\n`:

```
ax,ay,az,gx,gy,gz\n
```

| Field | Sensor    | Scale (default range) | Unit  |
|-------|-----------|-----------------------|-------|
| ax    | Accel X   | 16384 LSB/g  (±2g)    | raw   |
| ay    | Accel Y   | 16384 LSB/g  (±2g)    | raw   |
| az    | Accel Z   | 16384 LSB/g  (±2g)    | raw   |
| gx    | Gyro X    | 131 LSB/°/s (±250°/s) | raw   |
| gy    | Gyro Y    | 131 LSB/°/s (±250°/s) | raw   |
| gz    | Gyro Z    | 131 LSB/°/s (±250°/s) | raw   |

All values are signed 16-bit integers (−32768 … 32767).

**Example:**
```
1024,-512,16384,12,-4,88\n
```

---

## Orientation Math

### Accelerometer angles

```
roll  = atan2(Ay, Az)
pitch = atan2(-Ax, sqrt(Ay² + Az²))
```

### Complementary filter (α = 0.98)

```
angle = 0.98 × (prev_angle + gyro_rate × dt) + 0.02 × accel_angle
```

Gyro is trusted for short-term accuracy; accelerometer corrects long-term drift.

### Yaw

Yaw is derived purely from gyroscope integration (no magnetometer):

```
yaw += gz_rad_per_s × dt
```

---

## Project Structure

```
motion-tracker/
├── server.py            # Flask + Flask-SocketIO + PySerial backend
├── requirements.txt     # Python dependencies
├── templates/
│   └── index.html       # Single-page visualizer shell
├── static/
│   ├── math.js          # Orientation math & complementary filter
│   └── main.js          # Three.js scene, animation loop, WS handler
└── README.md
```

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `SerialException: could not open port` | Check `SERIAL_PORT` in server.py; run `python -m serial.tools.list_ports` |
| Cube doesn't move | Confirm UART baud rate matches FPGA; check packet format with a serial monitor |
| Yaw drifts continuously | Expected without a magnetometer — gyro integration accumulates error |
| `ImportError: eventlet` | Run `pip install eventlet` or remove it from requirements if using gevent |

---

## Changing IMU Ranges

If your FPGA configures the MPU-6050 with different full-scale ranges, update the scale factors in `static/math.js`:

```js
const ACCEL_SCALE = 16384.0;  // ±2g  → change to 8192 (±4g), 4096 (±8g), 2048 (±16g)
const GYRO_SCALE  = 131.0;    // ±250°/s → 65.5 (±500), 32.8 (±1000), 16.4 (±2000)
```