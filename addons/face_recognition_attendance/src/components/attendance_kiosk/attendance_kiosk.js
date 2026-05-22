/** @odoo-module **/
import { registry } from "@web/core/registry";
import { Component, useState, useRef, onWillUnmount } from "@odoo/owl";
import {rpc} from "@web/core/network/rpc";
import { loadFaceApiModels, getDetectorOptions } from "../../utils/face_api_loader";

// Threshold kemiripan wajah: 0.0 = identik, 0.6 = batas aman, >0.6 = berbeda
const FACE_MATCH_THRESHOLD = 0.5;
// Interval antar pengecekan (ms) agar tidak overload
const DETECTION_INTERVAL_MS = 1500;
// Cooldown setelah match sukses agar tidak double-record (ms)
const MATCH_COOLDOWN_MS = 5000;

export class AttendanceKiosk extends Component {
    static template = "face_recognition_attendance.AttendanceKiosk";
    static props = {};

    setup() {
        this.videoRef = useRef("video_feed");
        this.canvasRef = useRef("canvas_overlay");

        this._stream = null;
        this._detectionLoop = null;
        this._faceMatcher = null;
        this._lastMatchTime = 0;
        this._clockInterval = null;

        this.state = useState({
            is_active: false,
            status_msg: "Klik 'Mulai Kiosk' untuk mengaktifkan kamera.",
            match_result: "",
            result_detail: "",
            result_class: "alert-info",
            current_time: this._getFormattedTime(),
        });

        // Update jam setiap detik
        this._clockInterval = setInterval(() => {
            this.state.current_time = this._getFormattedTime();
        }, 1000);

        onWillUnmount(() => {
            this._stopAll();
            clearInterval(this._clockInterval);
        });
    }

    _getFormattedTime() {
        return new Date().toLocaleString('id-ID', {
            weekday: 'long', year: 'numeric', month: 'long',
            day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
        });
    }

    async startKiosk() {
        this.state.status_msg = "Memuat model AI...";

        try {
            // 1. Load model face-api.js
            await loadFaceApiModels();
            this.state.status_msg = "Mengambil data wajah karyawan...";

            // 2. Ambil semua descriptor karyawan dari server (1 request saja)
            const employees = await rpc("/face_attendance/get_all_descriptors", {});

            if (!employees || employees.length === 0) {
                this.state.status_msg = "Tidak ada data wajah karyawan. Daftarkan dulu via menu Employee.";
                return;
            }

            // 3. Bangun FaceMatcher dari data descriptor
            // LabeledFaceDescriptors: label = nama karyawan, deskriptor = Float32Array
            const labeledDescriptors = employees.map(emp => {
                const descriptor = new Float32Array(emp.descriptor);
                return new faceapi.LabeledFaceDescriptors(
                    `${emp.id}::${emp.name}`,  // format "id::nama" untuk parsing
                    [descriptor]
                );
            });

            this._faceMatcher = new faceapi.FaceMatcher(labeledDescriptors, FACE_MATCH_THRESHOLD);
            this.state.status_msg = `${employees.length} karyawan dimuat. Aktifkan kamera...`;

            // 4. Buka kamera
            this._stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 480, height: 360, facingMode: "user" },
            });

            await new Promise(r => setTimeout(r, 100));
            if (this.videoRef.el) {
                this.videoRef.el.srcObject = this._stream;
                await new Promise(resolve => {
                    this.videoRef.el.onloadedmetadata = resolve;
                });
            }

            this.state.is_active = true;
            this.state.status_msg = "Mendeteksi wajah... Silakan posisikan wajah di depan kamera.";

            // 5. Mulai loop deteksi
            this._startDetectionLoop();

        } catch (err) {
            console.error("[Kiosk] Error:", err);
            this.state.status_msg = `Error: ${err.message}`;
        }
    }

    _startDetectionLoop() {
        this._detectionLoop = setInterval(async () => {
            if (!this.videoRef.el || !this._faceMatcher) return;

            try {
                const video = this.videoRef.el;

                // Deteksi semua wajah di frame (bukan single, agar bisa deteksi siapa saja)
                const detections = await faceapi
                    .detectAllFaces(video, getDetectorOptions())
                    .withFaceLandmarks()
                    .withFaceDescriptors();

                // Gambar kotak di canvas (opsional, untuk visual feedback)
                this._drawDetections(detections, video);

                if (detections.length === 0) {
                    this.state.status_msg = "Mendeteksi wajah...";
                    return;
                }

                // Cocokkan wajah pertama yang terdeteksi
                const bestMatch = this._faceMatcher.findBestMatch(detections[0].descriptor);

                if (bestMatch.label === "unknown") {
                    this.state.status_msg = "Wajah tidak dikenali.";
                    this.state.match_result = "";
                    return;
                }

                // Cek cooldown agar tidak check-in berkali-kali
                const now = Date.now();
                if (now - this._lastMatchTime < MATCH_COOLDOWN_MS) return;
                this._lastMatchTime = now;

                // Parse employee id dari label "id::nama"
                const [employeeIdStr] = bestMatch.label.split("::");
                const employeeId = parseInt(employeeIdStr, 10);

                // Panggil server untuk buat record attendance
                this.state.status_msg = "Wajah cocok! Memproses presensi...";
                const result = await rpc("/face_attendance/check_in_out", {
                    employee_id: employeeId,
                });

                if (result.error) {
                    this.state.match_result = "Error!";
                    this.state.result_detail = result.error;
                    this.state.result_class = "alert-danger";
                } else {
                    const action = result.action === 'check_in' ? '✓ CHECK-IN' : '✓ CHECK-OUT';
                    this.state.match_result = `${action}: ${result.employee_name}`;
                    this.state.result_detail = `Waktu: ${result.time}`;
                    this.state.result_class = result.action === 'check_in'
                        ? "alert-success"
                        : "alert-info";

                    // Reset display setelah 4 detik
                    setTimeout(() => {
                        this.state.match_result = "";
                        this.state.status_msg = "Mendeteksi wajah...";
                    }, 4000);
                }

            } catch (err) {
                console.error("[Kiosk] Detection loop error:", err);
            }
        }, DETECTION_INTERVAL_MS);
    }

    _drawDetections(detections, video) {
        const canvas = this.canvasRef.el;
        if (!canvas) return;

        const displaySize = { width: video.videoWidth, height: video.videoHeight };
        faceapi.matchDimensions(canvas, displaySize);

        const resized = faceapi.resizeResults(detections, displaySize);
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        resized.forEach(det => {
            const box = det.detection.box;
            ctx.strokeStyle = "#00ff88";
            ctx.lineWidth = 2;
            ctx.strokeRect(box.x, box.y, box.width, box.height);
        });
    }

    stopKiosk() {
        this._stopAll();
        this.state.is_active = false;
        this.state.status_msg = "Kiosk dihentikan.";
        this.state.match_result = "";
    }

    _stopAll() {
        if (this._detectionLoop) {
            clearInterval(this._detectionLoop);
            this._detectionLoop = null;
        }
        if (this._stream) {
            this._stream.getTracks().forEach(track => track.stop());
            this._stream = null;
        }
    }
}

// Daftarkan sebagai Action Client (halaman penuh)
registry.category("actions").add("face_recognition_attendance.attendance_kiosk", AttendanceKiosk);