/** @odoo-module **/

let _faceApiLoadPromise = null;

function getWeightsUrl() {
    return '/face_recognition_attendance/static/lib/face-api/weights';
}

/**
 * Step 1: Load library face-api.js ke global scope (window.faceapi)
 * dengan cara inject <script> tag dan tunggu sampai benar-benar selesai.
 */
function loadFaceApiLibrary() {
    return new Promise((resolve, reject) => {
        // Kalau sudah ada di window, tidak perlu load ulang
        if (window.faceapi) {
            resolve();
            return;
        }

        const script = document.createElement("script");
        // Sesuaikan path dengan lokasi file di modul kamu
        script.src = "/face_recognition_attendance/static/lib/face-api/face-api.min.js";
        script.async = true;

        // Resolve HANYA setelah script benar-benar selesai dieksekusi
        script.onload = () => {
            if (window.faceapi) {
                console.log("[FaceAPI] Library berhasil dimuat ke global scope.");
                resolve();
            } else {
                // Script selesai tapi faceapi masih tidak ada — file corrupt/salah path
                reject(new Error(
                    "Gagal memuat library face-api.js. " +
                    "faceapi tidak terdefinisi di global scope."
                ));
            }
        };

        script.onerror = () => {
            reject(new Error(
                "Gagal mengunduh face-api.js. " +
                "Periksa path file dan pastikan server berjalan."
            ));
        };

        document.head.appendChild(script);
    });
}

/**
 * Step 2: Load semua model weights yang dibutuhkan.
 * Dipanggil SETELAH library berhasil dimuat.
 */
export async function loadFaceApiModels() {
    // Singleton — hanya load sekali selama session
    if (_faceApiLoadPromise) {
        return _faceApiLoadPromise;
    }

    _faceApiLoadPromise = (async () => {
        // Pastikan library ada dulu sebelum akses faceapi.nets
        await loadFaceApiLibrary();

        const MODEL_URL = getWeightsUrl();
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
            faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
            faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]);

        console.log("[FaceAPI] Semua model berhasil dimuat.");
    })();

    return _faceApiLoadPromise;
}

/**
 * Opsi deteksi: TinyFaceDetector lebih ringan dari SSD MobileNet.
 */
export function getDetectorOptions() {
    // Pastikan faceapi sudah ada sebelum dipanggil
    if (!window.faceapi) {
        throw new Error("faceapi belum dimuat. Panggil loadFaceApiModels() dulu.");
    }
    return new faceapi.TinyFaceDetectorOptions({
        inputSize: 320,
        scoreThreshold: 0.5,
    });
}