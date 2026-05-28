/** @odoo-module **/
import { registry } from "@web/core/registry";
import { standardFieldProps } from "@web/views/fields/standard_field_props";
import { Component, useState, useRef, onWillUnmount } from "@odoo/owl";
import { loadFaceApiModels, getDetectorOptions } from "../../utils/face_api_loader";

export class FaceRecorder extends Component {
    static template = "face_recognition_attendance.FaceRecorder";
    static props = { ...standardFieldProps };

    setup() {
        this.videoRef = useRef("video_feed");
        this.canvasRef = useRef("canvas_overlay");
        this._stream = null;

        this.state = useState({
            is_recording: false,
            is_processing: false,
            face_enrolled: Boolean(this.props.record.data[this.props.name]),
            status_msg: "",
            status_class: "text-muted",
        });
        onWillUnmount(() => this._stopStream());
    }

    async startCamera() {
        this.state.is_recording = true;
        this.state.status_msg = "Loading AI models...";
        this.state.status_class = "text-muted";

        try {
            await loadFaceApiModels();

            this._stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 320, height: 240, facingMode: "user" },
            });
            await new Promise(r => setTimeout(r, 100));

            if (this.videoRef.el) {
                this.videoRef.el.srcObject = this._stream;
                await new Promise(resolve => {
                    this.videoRef.el.onloadedmetadata = resolve;
                });
            }
            this.state.status_msg = "Camera active. Position your face, then click 'Capture & Save'.";
        } catch (err) {
            console.error("[FaceRecorder] Error:", err);
            this.state.status_msg = `Error: ${err.message}`;
            this.state.status_class = "text-danger";
            this.state.is_recording = false;
        }
    }

    async captureFace() {
        if (!this.videoRef.el || this.state.is_processing) return;

        this.state.is_processing = true;
        this.state.status_msg = "Detecting face...";
        this.state.status_class = "text-muted";

        try {
            const video = this.videoRef.el;

            // Detect face + landmarks + descriptor in a single pass
            const detection = await faceapi
                .detectSingleFace(video, getDetectorOptions())
                .withFaceLandmarks()
                .withFaceDescriptor();

            if (!detection) {
                this.state.status_msg = "Face not detected. Try again with good lighting.";
                this.state.status_class = "text-warning";
                this.state.is_processing = false;
                return;
            }
            const descriptorArray = Array.from(detection.descriptor);
            const descriptorJson = JSON.stringify(descriptorArray);
            await this.props.record.update({
                [this.props.name]: descriptorJson,
            });

            this.state.face_enrolled = true;
            this.state.status_msg = "Face registered successfully! Don't forget to save the form.";
            this.state.status_class = "text-success";

            this._stopStream();
            this.state.is_recording = false;

        } catch (err) {
            console.error("[FaceRecorder] Capture error:", err);
            this.state.status_msg = `An error occurred: ${err.message}`;
            this.state.status_class = "text-danger";
        } finally {
            this.state.is_processing = false;
        }
    }

    stopCamera() {
        this._stopStream();
        this.state.is_recording = false;
        this.state.status_msg = "";
    }

    _stopStream() {
        if (this._stream) {
            this._stream.getTracks().forEach(track => track.stop());
            this._stream = null;
        }
    }
}

registry.category("fields").add("face_recorder", {
    component: FaceRecorder,
});
