/**
 * main.js — 3D Visualizer
 * ========================
 * Sets up a Three.js scene with a textured cube and drives its rotation
 * from live IMU data received over a Socket.IO WebSocket connection.
 *
 * KEY FIX: All Three.js initialisation runs inside window.addEventListener("load")
 * so the canvas has a real layout size before the renderer is created.
 * Previously the renderer was built at parse-time when clientWidth/Height = 0.
 *
 * Dependencies (loaded before this script in index.html):
 *   - Three.js r152 (CDN)
 *   - Socket.IO 4.x client (CDN)
 *   - math.js  →  computeOrientation(), resetOrientation()
 */

"use strict";

// ─── Socket.IO Connection ────────────────────────────────────────────────────

const socket      = io();
const statusDot   = document.getElementById("status-dot");
const statusText  = document.getElementById("status-text");
const dataDisplay = document.getElementById("data-display");

function setStatus(connected, mode) {
    statusDot.className    = connected ? "dot connected" : "dot disconnected";
    const modeTag          = mode === "simulator" ? " · SIMULATOR" : "";
    statusText.textContent = connected
        ? `UART Connected${modeTag}`
        : "UART Disconnected — retrying…";
}

socket.on("connect",    () => console.log("[WS] Socket connected."));
socket.on("disconnect", () => { console.log("[WS] Socket disconnected."); setStatus(false); });
socket.on("status", ({ connected, mode }) => {
    setStatus(connected, mode);
    if (mode === "simulator" && connected) window._showSimMode();
    if (!connected) resetOrientation();
});

// ─── Three.js — init AFTER full page layout ───────────────────────────────────
// Deferring to "load" guarantees the canvas has non-zero CSS dimensions.

window.addEventListener("load", () => {

    const canvas = document.getElementById("canvas");

    // ── Renderer ──────────────────────────────────────────────────────────────
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type    = THREE.PCFSoftShadowMap;

    function getSize() {
        return {
            w: canvas.clientWidth  || canvas.parentElement.clientWidth  || 800,
            h: canvas.clientHeight || canvas.parentElement.clientHeight || 500,
        };
    }

    function syncRenderer() {
        const { w, h } = getSize();
        renderer.setSize(w, h, false);   // false = don't override CSS
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }

    // ── Scene ─────────────────────────────────────────────────────────────────
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d0d1a);
    scene.fog        = new THREE.Fog(0x0d0d1a, 12, 30);

    // ── Camera ────────────────────────────────────────────────────────────────
    const { w: iW, h: iH } = getSize();
    const camera = new THREE.PerspectiveCamera(50, iW / iH, 0.1, 100);
    camera.position.set(0, 1.4, 4.2);
    camera.lookAt(0, 0, 0);

    // ── Lighting ──────────────────────────────────────────────────────────────
    scene.add(new THREE.AmbientLight(0xffffff, 0.5));

    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(5, 8, 5);
    key.castShadow            = true;
    key.shadow.mapSize.width  = 1024;
    key.shadow.mapSize.height = 1024;
    scene.add(key);

    const fill = new THREE.DirectionalLight(0x7799ff, 0.4);
    fill.position.set(-5, -2, -5);
    scene.add(fill);

    // ── Cube faces ────────────────────────────────────────────────────────────
    function makeFaceMaterial(label, hexColor) {
        const sz  = 256;
        const cvs = document.createElement("canvas");
        cvs.width = cvs.height = sz;
        const ctx = cvs.getContext("2d");

        ctx.fillStyle = hexColor;
        ctx.fillRect(0, 0, sz, sz);

        ctx.strokeStyle = "rgba(255,255,255,0.2)";
        ctx.lineWidth   = 8;
        ctx.strokeRect(12, 12, sz - 24, sz - 24);

        ctx.fillStyle    = "rgba(255,255,255,0.92)";
        ctx.font         = "bold 88px system-ui, sans-serif";
        ctx.textAlign    = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, sz / 2, sz / 2);

        return new THREE.MeshStandardMaterial({
            map: new THREE.CanvasTexture(cvs),
            roughness: 0.35,
            metalness: 0.15,
        });
    }

    const cube = new THREE.Mesh(
        new THREE.BoxGeometry(1.7, 1.7, 1.7),
        [
            makeFaceMaterial("+X", "#c0392b"),
            makeFaceMaterial("-X", "#922b21"),
            makeFaceMaterial("+Y", "#1e8449"),
            makeFaceMaterial("-Y", "#196f3d"),
            makeFaceMaterial("+Z", "#1a5276"),
            makeFaceMaterial("-Z", "#154360"),
        ]
    );
    cube.castShadow    = true;
    cube.receiveShadow = true;
    scene.add(cube);

    // ── Grid ──────────────────────────────────────────────────────────────────
    const grid = new THREE.GridHelper(14, 24, 0x2c3e6a, 0x1a2545);
    grid.position.y = -1.6;
    scene.add(grid);

    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(20, 20),
        new THREE.ShadowMaterial({ opacity: 0.25 })
    );
    floor.rotation.x    = -Math.PI / 2;
    floor.position.y    = -1.61;
    floor.receiveShadow = true;
    scene.add(floor);

    // ─── Rotation State ───────────────────────────────────────────────────────
    let targetRoll = 0, targetPitch = 0, targetYaw = 0;
    const LERP = 0.10;

    // ─── IMU Data Handler ─────────────────────────────────────────────────────
    socket.on("imu_data", (data) => {
        const { roll, pitch, yaw } = computeOrientation(data, performance.now());
        targetRoll  = roll;
        targetPitch = pitch;
        targetYaw   = yaw;

        const fmt = (n) => n.toFixed(3).padStart(8);
        const deg = (r) => (r * 180 / Math.PI).toFixed(1).padStart(7) + "°";

        dataDisplay.innerHTML =
            `<span class="label">Accel (g) </span>` +
            ` ax:${fmt(data.ax/16384)}  ay:${fmt(data.ay/16384)}  az:${fmt(data.az/16384)}<br>` +
            `<span class="label">Gyro (°/s)</span>` +
            ` gx:${fmt(data.gx/131)}  gy:${fmt(data.gy/131)}  gz:${fmt(data.gz/131)}<br>` +
            `<span class="label">Euler (°) </span>` +
            ` roll:${deg(roll)}  pitch:${deg(pitch)}  yaw:${deg(yaw)}`;
    });

    // ─── Lerp with wrap ───────────────────────────────────────────────────────
    function lerpAngle(cur, tgt, t) {
        let d = tgt - cur;
        while (d >  Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        return cur + d * t;
    }

    // ─── Animation Loop ───────────────────────────────────────────────────────
    function animate() {
        requestAnimationFrame(animate);
        cube.rotation.x = lerpAngle(cube.rotation.x, targetPitch, LERP);
        cube.rotation.y = lerpAngle(cube.rotation.y, targetYaw,   LERP);
        cube.rotation.z = lerpAngle(cube.rotation.z, targetRoll,  LERP);
        renderer.render(scene, camera);
    }

    // Initial size sync then start loop
    syncRenderer();
    animate();

    window.addEventListener("resize", syncRenderer);

    console.log("[Three.js] Scene ready —", iW, "×", iH);
});