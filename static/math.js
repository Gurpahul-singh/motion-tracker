/**
 * math.js — IMU Orientation Math
 * ================================
 * Converts raw MPU6050 accelerometer + gyroscope readings into
 * roll / pitch / yaw Euler angles using a complementary filter.
 *
 * Units
 * -----
 *   Accelerometer raw → scaled by MPU6050 ±2g default: LSB/g = 16384
 *   Gyroscope raw     → scaled by MPU6050 ±250°/s default: LSB/(°/s) = 131
 *
 * Complementary Filter
 * --------------------
 *   angle = α × (prev_angle + gyro_rate × dt) + (1 − α) × accel_angle
 *   α = 0.98  →  trusts gyro 98%, accelerometer 2%
 *   This blends gyro precision (short-term) with accel stability (long-term).
 */

"use strict";

// ─── Sensor Scale Factors ────────────────────────────────────────────────────
// original values 
// const ACCEL_SCALE = 16384.0;   // LSB per g  (±2g range)
// const GYRO_SCALE  = 131.0;     // LSB per °/s (±250°/s range)


// testing values
const ACCEL_SCALE = 1000.0;//LSB per g  (±2g range)
const GYRO_SCALE  = 100.0;     // LSB per °/s (±250°/s range)

// ─── Complementary Filter Coefficient ────────────────────────────────────────

const ALPHA = 0.98;            // Weight given to gyroscope integration

// ─── Persistent State ────────────────────────────────────────────────────────
// Yaw cannot be recovered from accelerometer alone, so we keep a running
// integration value across frames.

let _prevYaw       = 0.0;      // Integrated yaw angle (radians)
let _lastTimestamp = null;     // Timestamp of the last update (ms)

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * computeOrientation
 * ------------------
 * Given a raw IMU packet and the current timestamp, returns the filtered
 * roll, pitch, and yaw angles in radians suitable for Three.js rotation.
 *
 * @param {Object} data  - { ax, ay, az, gx, gy, gz } raw 16-bit signed integers
 * @param {number} now   - performance.now() timestamp in milliseconds
 * @returns {{ roll: number, pitch: number, yaw: number }}
 */
function computeOrientation(data, now) {
    // ── 1. Scale raw values to physical units ─────────────────────────────
    const ax = data.ax / ACCEL_SCALE;   // g
    const ay = data.ay / ACCEL_SCALE;   // g
    const az = data.az / ACCEL_SCALE;   // g

    const gx = data.gx / GYRO_SCALE;   // °/s
    const gy = data.gy / GYRO_SCALE;   // °/s
    const gz = data.gz / GYRO_SCALE;   // °/s

    // ── 2. Compute dt (seconds) ────────────────────────────────────────────
    let dt = 0.01;                       // Fallback: 10 ms (100 Hz)
    if (_lastTimestamp !== null) {
        dt = (now - _lastTimestamp) / 1000.0;
        // Clamp dt to reasonable range to avoid runaway on tab blur / lag
        dt = Math.max(0.001, Math.min(dt, 0.5));
    }
    _lastTimestamp = now;

    // ── 3. Accelerometer-derived angles (radians) ─────────────────────────
    //   Roll  = rotation around X-axis
    //   Pitch = rotation around Y-axis
    const accRoll  = Math.atan2(ay, az);
    const accPitch = Math.atan2(-ax, Math.sqrt(ay * ay + az * az));

    // ── 4. Gyroscope integration ───────────────────────────────────────────
    //   Convert °/s → rad/s then integrate over dt
    const DEG2RAD = Math.PI / 180.0;
    const gyroRollDelta  = gx * DEG2RAD * dt;
    const gyroPitchDelta = gy * DEG2RAD * dt;
    const gyroYawDelta   = gz * DEG2RAD * dt;

    // // ── 5. Complementary filter ────────────────────────────────────────────
    // //   roll & pitch: blend gyro integration with accel reference
    // //   yaw: pure gyro integration (no magnetometer available)
    // const roll  = ALPHA * (accRoll  + gyroRollDelta)  + (1 - ALPHA) * accRoll;
    // const pitch = ALPHA * (accPitch + gyroPitchDelta) + (1 - ALPHA) * accPitch;
    // const yaw   = _prevYaw + gyroYawDelta;

    // ── 5. Complementary filter ────────────────────────────────────────────
    let _prevRoll  = 0.0;
    let _prevPitch = 0.0;
    const roll =
        ALPHA * (_prevRoll + gyroRollDelta) +
        (1 - ALPHA) * accRoll;

    const pitch =
        ALPHA * (_prevPitch + gyroPitchDelta) +
        (1 - ALPHA) * accPitch;

    const yaw = _prevYaw + gyroYawDelta;

    // Persist state
    _prevRoll  = roll;
    _prevPitch = pitch;
    _prevYaw   = yaw;

    // ── 6. Persist yaw for next frame ─────────────────────────────────────
    _prevYaw = yaw;

    return { roll, pitch, yaw };
}

/**
 * resetOrientation
 * ----------------
 * Resets the yaw integrator and timestamp. Call when re-connecting to UART
 * to avoid a discontinuity jump in yaw from stale state.
 */
// function resetOrientation() {
//     _prevYaw       = 0.0;
//     _lastTimestamp = null;
// }


function resetOrientation() {
    _prevRoll      = 0.0;
    _prevPitch     = 0.0;
    _prevYaw       = 0.0;
    _lastTimestamp = null;
}