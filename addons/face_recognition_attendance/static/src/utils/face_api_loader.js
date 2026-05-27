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
                console.log("[FaceAPI] Library berhasil dimuat ke global scope.");
                resolve();
            } else {
                reject(new Error("Gagal memuat library face-api.js. faceapi tidak terdefinisi."));
            }
        };

        script.onerror = () => {
            reject(new Error("Gagal mengunduh face-api.js. Periksa path file."));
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
        console.log("[FaceAPI] Semua model AI berhasil dimuat.");
    })();

    return _faceApiLoadPromise;
}

export function getDetectorOptions() {
    if (!window.faceapi) {
        throw new Error("faceapi belum dimuat. Panggil loadFaceApiModels() dulu.");
    }
    return new faceapi.TinyFaceDetectorOptions({
        inputSize: 320,
        scoreThreshold: 0.5,
    });
}