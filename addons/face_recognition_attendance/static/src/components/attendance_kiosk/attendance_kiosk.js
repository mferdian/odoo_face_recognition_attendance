/** @odoo-module **/
import { registry } from "@web/core/registry";
import { Component, useState, useRef, onWillUnmount } from "@odoo/owl";
import { rpc } from "@web/core/network/rpc";
import { loadFaceApiModels, getDetectorOptions } from "../../utils/face_api_loader";

// ─── Konstanta konfigurasi ──────────────────────────────────────────────────
// FACE_MATCH_THRESHOLD: jarak maksimum antara dua descriptor yang masih dianggap
// "cocok". Library face-api.js menggunakan Euclidean distance (berbeda dengan
// cosine similarity di server). Nilai 0.5 cukup ketat — kurangi jika terlalu
// banyak false positive.
const FACE_MATCH_THRESHOLD = 0.5;

// DETECTION_INTERVAL_MS: selang waktu antar setiap siklus deteksi wajah.
// Terlalu kecil → CPU tinggi. Terlalu besar → respons lambat.
const DETECTION_INTERVAL_MS = 1500;

// MATCH_COOLDOWN_MS: waktu tunggu setelah satu absensi berhasil sebelum
// sistem bisa mencatat absensi berikutnya. Mencegah double record.
const MATCH_COOLDOWN_MS = 5000;

// TOAST_DISPLAY_MS: berapa lama notifikasi hasil ditampilkan sebelum hilang.
const TOAST_DISPLAY_MS = 4000;


export class AttendanceKiosk extends Component {
    static template = "face_recognition_attendance.AttendanceKiosk";
    static props = ["*"];

    setup() {
        // ── Refs ke elemen DOM ──────────────────────────────────────────────
        this.videoRef = useRef("video_feed");
        this.canvasRef = useRef("canvas_overlay");

        // ── State internal (tidak reaktif, hanya untuk tracking) ────────────
        this._stream = null;
        this._detectionLoop = null;
        this._faceMatcher = null;
        this._lastMatchTime = 0;
        this._toastTimer = null;
        this._clockInterval = null;

        // ── State reaktif OWL (perubahan di sini otomatis update template) ──
        this.state = useState({
            is_active: false,
            status_msg: "Klik 'Aktifkan Kamera' untuk memulai.",
            match_result: "",
            result_detail: "",
            // result_type menentukan kelas CSS: "checkin" | "checkout" | "error"
            result_type: "checkin",
            // result_icon: nama kelas Font Awesome untuk ikon toast
            result_icon: "fa-check-circle",
            current_time: this._getFormattedTime(),
        });

        // Update jam setiap detik
        this._clockInterval = setInterval(() => {
            this.state.current_time = this._getFormattedTime();
        }, 1000);

        // Bersihkan semua resource saat komponen dilepas dari DOM
        onWillUnmount(() => {
            this._stopAll();
            clearInterval(this._clockInterval);
            if (this._toastTimer) clearTimeout(this._toastTimer);
        });
    }

    // ── Helpers ─────────────────────────────────────────────────────────────

    /**
     * Format waktu saat ini ke string bahasa Indonesia.
     * @returns {string} Contoh: "Selasa, 27 Mei 2025, 09.41.22"
     */
    _getFormattedTime() {
        return new Date().toLocaleString("id-ID", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        });
    }

    /**
     * Tampilkan notifikasi toast dan sembunyikan otomatis setelah TOAST_DISPLAY_MS.
     *
     * @param {"checkin"|"checkout"|"error"} type - Jenis notifikasi
     * @param {string} label - Teks utama (nama karyawan + aksi)
     * @param {string} detail - Teks sekunder (waktu atau pesan error)
     */
    _showToast(type, label, detail) {
        if (this._toastTimer) clearTimeout(this._toastTimer);

        const iconMap = {
            checkin:  "fa-check-circle",
            checkout: "fa-sign-out",
            error:    "fa-times-circle",
        };

        this.state.match_result = label;
        this.state.result_detail = detail;
        this.state.result_type = type;
        this.state.result_icon = iconMap[type];

        // Sembunyikan toast setelah beberapa detik, kembali ke idle hint
        this._toastTimer = setTimeout(() => {
            this.state.match_result = "";
            this.state.status_msg = "Mendeteksi wajah...";
        }, TOAST_DISPLAY_MS);
    }

    /**
     * Umpan balik audio sederhana menggunakan Web Audio API.
     * Tidak mengandalkan file audio eksternal.
     *
     * @param {"success"|"info"|"error"} type
     */
    _playBeep(type) {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);

            const config = {
                success: { type: "sine",     freq: 880, duration: 0.15 },
                info:    { type: "sine",     freq: 660, duration: 0.18 },
                error:   { type: "sawtooth", freq: 150, duration: 0.12 },
            }[type] || { type: "sine", freq: 440, duration: 0.1 };

            osc.type = config.type;
            osc.frequency.setValueAtTime(config.freq, ctx.currentTime);
            gain.gain.setValueAtTime(0.07, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + config.duration);
            osc.start();
            osc.stop(ctx.currentTime + config.duration);
        } catch (e) {
            console.warn("[Kiosk] Web Audio API tidak tersedia:", e);
        }
    }

    // ── Lifecycle kiosk ──────────────────────────────────────────────────────

    /**
     * Inisialisasi kiosk: load model AI, ambil data karyawan, buka kamera,
     * lalu mulai loop deteksi wajah.
     */
    async startKiosk() {
        this.state.status_msg = "Memuat model AI...";

        try {
            // 1. Load model face-api.js (dari static/models/)
            await loadFaceApiModels();
            this.state.status_msg = "Mengambil data wajah karyawan...";

            // 2. Ambil semua descriptor karyawan dari server dalam satu request
            const employees = await rpc("/face_attendance/get_all_descriptors", {});

            if (!employees || employees.length === 0) {
                this.state.status_msg = "Belum ada data wajah. Daftarkan melalui menu Employee.";
                return;
            }

            // 3. Bangun FaceMatcher dari data descriptor
            //    Label format "id::nama" agar bisa di-parse setelah match
            const labeled = employees.map((emp) =>
                new faceapi.LabeledFaceDescriptors(
                    `${emp.id}::${emp.name}`,
                    [new Float32Array(emp.descriptor)]
                )
            );
            this._faceMatcher = new faceapi.FaceMatcher(labeled, FACE_MATCH_THRESHOLD);
            this.state.status_msg = `${employees.length} karyawan dimuat. Membuka kamera...`;

            // 4. Minta izin dan buka kamera
            this._stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 480, height: 360, facingMode: "user" },
            });

            // Tunggu sebentar agar DOM siap setelah state berubah
            await new Promise((r) => setTimeout(r, 100));

            if (this.videoRef.el) {
                this.videoRef.el.srcObject = this._stream;
                await new Promise((resolve) => {
                    this.videoRef.el.onloadedmetadata = resolve;
                });
            }

            this.state.is_active = true;
            this.state.status_msg = "Mendeteksi wajah...";

            // 5. Mulai loop deteksi periodik
            this._startDetectionLoop();

        } catch (err) {
            console.error("[Kiosk] startKiosk error:", err);
            // Pesan error yang ramah untuk kesalahan umum
            if (err.name === "NotAllowedError") {
                this.state.status_msg = "Izin kamera ditolak. Izinkan akses kamera di browser.";
            } else if (err.name === "NotFoundError") {
                this.state.status_msg = "Kamera tidak ditemukan pada perangkat ini.";
            } else {
                this.state.status_msg = `Error: ${err.message}`;
            }
        }
    }

    /**
     * Jalankan loop deteksi wajah setiap DETECTION_INTERVAL_MS.
     * Menggunakan setInterval agar tidak memblokir thread utama.
     */
    _startDetectionLoop() {
        this._detectionLoop = setInterval(async () => {
            if (!this.videoRef.el || !this._faceMatcher) return;

            try {
                const video = this.videoRef.el;

                // Deteksi semua wajah + landmark + descriptor di frame saat ini
                const detections = await faceapi
                    .detectAllFaces(video, getDetectorOptions())
                    .withFaceLandmarks()
                    .withFaceDescriptors();

                // Gambar bounding box di canvas sebagai visual feedback
                this._drawDetections(detections, video);

                if (detections.length === 0) {
                    this.state.status_msg = "Mendeteksi wajah...";
                    return;
                }

                // Cocokkan wajah pertama (paling dominan) dengan database
                const bestMatch = this._faceMatcher.findBestMatch(detections[0].descriptor);

                if (bestMatch.label === "unknown") {
                    this.state.status_msg = "Wajah tidak dikenali.";
                    this.state.match_result = "";
                    return;
                }

                // Terapkan cooldown agar tidak mencatat absensi ganda
                const now = Date.now();
                if (now - this._lastMatchTime < MATCH_COOLDOWN_MS) return;
                this._lastMatchTime = now;

                // Parse employee ID dari label "id::nama"
                const [idStr] = bestMatch.label.split("::");
                const employeeId = parseInt(idStr, 10);

                this.state.status_msg = "Wajah cocok! Memproses absensi...";

                // Kirim ke server untuk mencatat hr.attendance
                const result = await rpc("/face_attendance/check_in_out", { employee_id: employeeId });

                if (result.error) {
                    this._showToast("error", "Gagal memproses", result.error);
                    this._playBeep("error");
                } else {
                    // Format pesan notifikasi: "Budi Santoso — Berhasil Check-In"
                    const actionLabel = result.action === "check_in" ? "Berhasil Check-In" : "Berhasil Check-Out";
                    const toastType = result.action === "check_in" ? "checkin" : "checkout";
                    this._showToast(toastType, `${result.employee_name} — ${actionLabel}`, `Waktu: ${result.time}`);
                    this._playBeep(result.action === "check_in" ? "success" : "info");
                }

            } catch (err) {
                console.error("[Kiosk] Detection loop error:", err);
            }
        }, DETECTION_INTERVAL_MS);
    }

    /**
     * Gambar bounding box di atas video untuk setiap wajah yang terdeteksi.
     *
     * @param {faceapi.WithFaceDescriptor[]} detections
     * @param {HTMLVideoElement} video
     */
    _drawDetections(detections, video) {
        const canvas = this.canvasRef.el;
        if (!canvas) return;

        const size = { width: video.videoWidth, height: video.videoHeight };
        faceapi.matchDimensions(canvas, size);

        const resized = faceapi.resizeResults(detections, size);
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        resized.forEach(({ detection }) => {
            const { x, y, width, height } = detection.box;
            ctx.strokeStyle = "#6366f1"; // indigo — sesuai warna aksen kiosk
            ctx.lineWidth = 2;
            ctx.strokeRect(x, y, width, height);
        });
    }

    /** Hentikan kamera dan loop deteksi. */
    stopKiosk() {
        this._stopAll();
        this.state.is_active = false;
        this.state.status_msg = "Kiosk dihentikan.";
        this.state.match_result = "";
    }

    /** Bersihkan semua resource (stream dan interval). */
    _stopAll() {
        if (this._detectionLoop) {
            clearInterval(this._detectionLoop);
            this._detectionLoop = null;
        }
        if (this._stream) {
            this._stream.getTracks().forEach((track) => track.stop());
            this._stream = null;
        }
    }
}

// Daftarkan sebagai client action agar bisa dibuka via menu Odoo
registry
    .category("actions")
    .add("face_recognition_attendance.attendance_kiosk", AttendanceKiosk);