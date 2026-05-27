import json
# pyrefly: ignore [missing-import]
from odoo import http, fields
# pyrefly: ignore [missing-import]
from odoo.http import request

class FaceAttendanceController(http.Controller):

    @http.route(
        '/face_attendance/get_all_descriptors',
        type='json',
        auth='user',
        methods=['POST'],
    )
    def get_all_descriptors(self):
        """
        Mengembalikan daftar semua karyawan aktif beserta face_descriptor-nya.
        Dipanggil sekali saat Kiosk Mode dibuka, lalu matching dilakukan di client-side.
        """
        employees = request.env['hr.employee'].sudo().search_read(
            domain=[('face_descriptor', '!=', False), ('active', '=', True)],
            fields=['id', 'name', 'face_descriptor'],
        )
        # Konversi face_descriptor dari string JSON ke array float
        result = []
        for emp in employees:
            try:
                descriptor = json.loads(emp['face_descriptor'])
                result.append({
                    'id': emp['id'],
                    'name': emp['name'],
                    'descriptor': descriptor,
                })
            except (json.JSONDecodeError, TypeError):
                continue
        return result

    @http.route(
        '/face_attendance/check_in_out',
        type='json',
        auth='user',
        methods=['POST'],
    )
    def check_in_out(self, employee_id):
        """
        Dipanggil setelah face match sukses di client-side.
        Membuat atau menyelesaikan record hr.attendance.
        Menggunakan sudo() agar tidak terblokir oleh access rules.
        """
        Attendance = request.env['hr.attendance'].sudo()
        employee = request.env['hr.employee'].sudo().browse(employee_id)

        if not employee.exists():
            return {'error': 'Karyawan tidak ditemukan'}

        # Cek apakah ada sesi check-in yang belum ditutup
        open_attendance = Attendance.search([
            ('employee_id', '=', employee_id),
            ('check_out', '=', False),
        ], limit=1)

        now = fields.Datetime.now()

        if open_attendance:
            # Sudah check-in → lakukan check-out
            open_attendance.write({
                'check_out': now,
                'recognition_method': 'face',
            })
            return {
                'action': 'check_out',
                'employee_name': employee.name,
                'time': str(now),
            }
        else:
            # Belum check-in → lakukan check-in
            new_attendance = Attendance.create({
                'employee_id': employee_id,
                'check_in': now,
                'recognition_method': 'face',
            })
            return {
                'action': 'check_in',
                'employee_name': employee.name,
                'time': str(now),
            }