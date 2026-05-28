/** @odoo-module **/

let _faceApiLoadPromise = null;

function getWeightsUrl() {
    return "/face_recognition_attendance/static/lib/face-api/weights";
}

function loadFaceApiLibrary() {
    return new Promise((resolve, reject) => {
        if (window.faceapi) {
            resolve();
            return;
        }

        const script = document.createElement("script");
        script.src = "/face_recognition_attendance/static/lib/face-api/face-api.min.js";
        script.async = true;

        script.onload = () => {
            if (window.faceapi) {
                console.log("[FaceAPI] Library successfully loaded into global scope.");
                resolve();
            } else {
                reject(new Error("Failed to load face-api.js library. faceapi is undefined."));
            }
        };

        script.onerror = () => {
            reject(new Error("Failed to download face-api.js. Check the file path."));
        };

        document.head.appendChild(script);
    });
}

export async function loadFaceApiModels() {
    if (_faceApiLoadPromise) {
        return _faceApiLoadPromise;
    }

    _faceApiLoadPromise = (async () => {
        await loadFaceApiLibrary();

        const MODEL_URL = getWeightsUrl();
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
            faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
            faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]);
        console.log("[FaceAPI] All AI models loaded successfully.");
    })();

    return _faceApiLoadPromise;
}

export function getDetectorOptions() {
    if (!window.faceapi) {
        throw new Error("faceapi not loaded yet. Call loadFaceApiModels() first.");
    }
    return new faceapi.TinyFaceDetectorOptions({
        inputSize: 320,
        scoreThreshold: 0.5,
    });
}