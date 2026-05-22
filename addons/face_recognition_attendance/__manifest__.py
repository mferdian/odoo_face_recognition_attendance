# __manifest__.py
{
    'name': 'Face Recognition Attendance',
    'version': '18.0.1.0.0',
    'category': 'Human Resources/Attendance',
    'summary': 'Presensi otomatis menggunakan deteksi wajah via face-api.js',
    'depends': ['hr', 'hr_attendance'],
    'data': [
        'security/ir.model.access.csv',
        'views/hr_employee_views.xml',
        'views/attendance_kiosk_view.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'face_recognition_attendance/static/src/utils/face_api_loader.js',
            # 2. Komponen OWL
            'face_recognition_attendance/static/src/components/face_recorder/face_recorder.js',
            'face_recognition_attendance/static/src/components/face_recorder/face_recorder.xml',
            'face_recognition_attendance/static/src/components/attendance_kiosk/attendance_kiosk.js',
            'face_recognition_attendance/static/src/components/attendance_kiosk/attendance_kiosk.xml',
        ],
    },
    'license': 'LGPL-3',
    'installable': True,
    'application': False,
}