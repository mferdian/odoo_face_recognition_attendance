import json
# pyrefly: ignore [missing-import]
from odoo import http, fields
# pyrefly: ignore [missing-import]
from odoo.http import request
# pyrefly: ignore [missing-import]
from odoo.exceptions import AccessError

class FaceAttendanceController(http.Controller):

    @http.route(
        '/face_attendance/get_all_descriptors',
        type='json',
        auth='user',
        methods=['POST'],
    )
    def get_all_descriptors(self):
        if not request.env.user.has_group('hr.group_hr_manager'):
            raise AccessError("Access Denied: Only HR Managers can perform face recognition actions.")
        employees = request.env['hr.employee'].sudo().search_read(
            domain=[('face_descriptor', '!=', False), ('active', '=', True)],
            fields=['id', 'name', 'face_descriptor'],
        )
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
        if not request.env.user.has_group('hr.group_hr_manager'):
            raise AccessError("Access Denied: Only HR Managers can perform face recognition actions.")
        Attendance = request.env['hr.attendance'].sudo()
        employee = request.env['hr.employee'].sudo().browse(employee_id)

        if not employee.exists():
            return {'error': 'Employee not found'}
        open_attendance = Attendance.search([
            ('employee_id', '=', employee_id),
            ('check_out', '=', False),
        ], limit=1)

        now = fields.Datetime.now()

        if open_attendance:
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