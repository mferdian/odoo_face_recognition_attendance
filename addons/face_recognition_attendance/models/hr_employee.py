# pyrefly: ignore [missing-import]
from odoo import models, fields

class HrEmployee(models.Model):
    _inherit = 'hr.employee'

    face_descriptor = fields.Text(
        string='Face Descriptor',
        help='Float128 array extracted by face-api.js, stored as a JSON string.',
        groups='hr.group_hr_manager'
    )
    face_enrolled = fields.Boolean(
        string='Face Enrolled',
        compute='_compute_face_enrolled',
        store=False,
    )

    def _compute_face_enrolled(self):
        for rec in self:
            rec.face_enrolled = bool(rec.face_descriptor)