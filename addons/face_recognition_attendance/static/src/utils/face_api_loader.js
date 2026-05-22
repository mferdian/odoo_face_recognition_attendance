/** @odoo-module **/

let _faceApiLoadPromise = null;

function getWeightsUrl() {
    return "/face_recognition_attendance/static/lib/face-api/weights";
}

async function loadFaceApiLibrary() {
    if (window.faceapi) return;

    const url = "/face_recognition_attendance/static/lib/face-api/face-api.min.js";
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Gagal mengunduh face-api.js: HTTP ${response.status}`);
    }

    const code = await response.text();
    const wrapped = `
        (function(module, exports, define) {
            ${code}
        })(undefined, undefined, undefined);
    `;
    new Function(wrapped).call(window);

    if (!window.faceapi) {
        throw new Error("faceapi tidak terdefinisi setelah eksekusi.");
    }
    console.log("[FaceAPI] Library berhasil dimuat via fetch+Function.");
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