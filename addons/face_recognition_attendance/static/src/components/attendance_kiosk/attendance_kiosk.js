/** @odoo-module **/
import { registry } from "@web/core/registry";
import { Component, useState, useRef, onWillUnmount } from "@odoo/owl";
import { rpc } from "@web/core/network/rpc";
import { loadFaceApiModels, getDetectorOptions } from "../../utils/face_api_loader";

const FACE_MATCH_THRESHOLD = 0.5;
const DETECTION_INTERVAL_MS = 1500;
const MATCH_COOLDOWN_MS = 5000;
const TOAST_DISPLAY_MS = 4000;


export class AttendanceKiosk extends Component {
    static template = "face_recognition_attendance.AttendanceKiosk";
    static props = ["*"];

    setup() {
        this.videoRef = useRef("video_feed");
        this.canvasRef = useRef("canvas_overlay");

        this._stream = null;
        this._detectionLoop = null;
        this._faceMatcher = null;
        this._lastMatchTime = 0;
        this._toastTimer = null;
        this._clockInterval = null;

        this.state = useState({
            is_active: false,
            status_msg: "Click 'Activate Camera' to start.",
            match_result: "",
            result_detail: "",
            result_type: "checkin",
            result_icon: "fa-check-circle",
            current_time: this._getFormattedTime(),
        });
        this._clockInterval = setInterval(() => {
            this.state.current_time = this._getFormattedTime();
        }, 1000);
        onWillUnmount(() => {
            this._stopAll();
            clearInterval(this._clockInterval);
            if (this._toastTimer) clearTimeout(this._toastTimer);
        });
    }

    //Helpers
    _getFormattedTime() {
        return new Date().toLocaleString("en-US", {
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
     * Show a toast notification and auto-hide it after TOAST_DISPLAY_MS.
     *
     * @param {"checkin"|"checkout"|"error"} type - Notification type
     * @param {string} label - Primary text (employee name + action)
     * @param {string} detail - Secondary text (time or error message)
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

        this._toastTimer = setTimeout(() => {
            this.state.match_result = "";
            this.state.status_msg = "Detecting faces...";
        }, TOAST_DISPLAY_MS);
    }

    /**
     * Simple audio feedback using the Web Audio API.
     * Does not rely on external audio files.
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
            console.warn("[Kiosk] Web Audio API not available:", e);
        }
    }

    //Kiosk lifecycle
    async startKiosk() {
        this.state.status_msg = "Loading AI models...";

        try {
            await loadFaceApiModels();
            this.state.status_msg = "Fetching employee face data...";
            const employees = await rpc("/face_attendance/get_all_descriptors", {});

            if (!employees || employees.length === 0) {
                this.state.status_msg = "No face data found. Register faces via the Employee menu.";
                return;
            }
            const labeled = employees.map((emp) =>
                new faceapi.LabeledFaceDescriptors(
                    `${emp.id}::${emp.name}`,
                    [new Float32Array(emp.descriptor)]
                )
            );
            this._faceMatcher = new faceapi.FaceMatcher(labeled, FACE_MATCH_THRESHOLD);
            this.state.status_msg = `${employees.length} employees loaded. Opening camera...`;
            this._stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 480, height: 360, facingMode: "user" },
            });
            await new Promise((r) => setTimeout(r, 100));

            if (this.videoRef.el) {
                this.videoRef.el.srcObject = this._stream;
                await new Promise((resolve) => {
                    this.videoRef.el.onloadedmetadata = resolve;
                });
            }

            this.state.is_active = true;
            this.state.status_msg = "Detecting faces...";
            this._startDetectionLoop();

        } catch (err) {
            console.error("[Kiosk] startKiosk error:", err);
            if (err.name === "NotAllowedError") {
                this.state.status_msg = "Camera permission denied. Allow camera access in your browser.";
            } else if (err.name === "NotFoundError") {
                this.state.status_msg = "No camera found on this device.";
            } else {
                this.state.status_msg = `Error: ${err.message}`;
            }
        }
    }

    /**
     * Run the face detection loop every DETECTION_INTERVAL_MS.
     * Uses setInterval so as not to block the main thread.
     */
    _startDetectionLoop() {
        this._detectionLoop = setInterval(async () => {
            if (!this.videoRef.el || !this._faceMatcher) return;

            try {
                const video = this.videoRef.el;

                // Detect all faces + landmarks + descriptors in the current frame
                const detections = await faceapi
                    .detectAllFaces(video, getDetectorOptions())
                    .withFaceLandmarks()
                    .withFaceDescriptors();

                // Draw bounding boxes on the canvas as visual feedback
                this._drawDetections(detections, video);

                if (detections.length === 0) {
                    this.state.status_msg = "Detecting faces...";
                    return;
                }

                // Match the first (most dominant) face against the database
                const bestMatch = this._faceMatcher.findBestMatch(detections[0].descriptor);

                if (bestMatch.label === "unknown") {
                    this.state.status_msg = "Face not recognized.";
                    this.state.match_result = "";
                    return;
                }

                // Apply cooldown to prevent double attendance records
                const now = Date.now();
                if (now - this._lastMatchTime < MATCH_COOLDOWN_MS) return;
                this._lastMatchTime = now;

                // Parse employee ID from label "id::name"
                const [idStr] = bestMatch.label.split("::");
                const employeeId = parseInt(idStr, 10);

                this.state.status_msg = "Face matched! Processing attendance...";

                // Send to server to record hr.attendance
                const result = await rpc("/face_attendance/check_in_out", { employee_id: employeeId });

                if (result.error) {
                    this._showToast("error", "Processing failed", result.error);
                    this._playBeep("error");
                } else {
                    // Format notification message: "Budi Santoso — Checked In Successfully"
                    const actionLabel = result.action === "check_in" ? "Checked In Successfully" : "Checked Out Successfully";
                    const toastType = result.action === "check_in" ? "checkin" : "checkout";
                    this._showToast(toastType, `${result.employee_name} — ${actionLabel}`, `Time: ${result.time}`);
                    this._playBeep(result.action === "check_in" ? "success" : "info");
                }

            } catch (err) {
                console.error("[Kiosk] Detection loop error:", err);
            }
        }, DETECTION_INTERVAL_MS);
    }

    /**
     * Draw bounding boxes over the video for each detected face.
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
            ctx.strokeStyle = "#6366f1"; // indigo — matches the kiosk accent color
            ctx.lineWidth = 2;
            ctx.strokeRect(x, y, width, height);
        });
    }

    /** Stop the camera and detection loop. */
    stopKiosk() {
        this._stopAll();
        this.state.is_active = false;
        this.state.status_msg = "Kiosk stopped.";
        this.state.match_result = "";
    }

    /** Clean up all resources (stream and intervals). */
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

// Register as a client action so it can be opened via the Odoo menu
registry
    .category("actions")
    .add("face_recognition_attendance.attendance_kiosk", AttendanceKiosk);