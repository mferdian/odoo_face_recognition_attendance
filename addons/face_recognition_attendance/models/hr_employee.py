# pyrefly: ignore [missing-import]
from odoo import models, fields

class HrEmployee(models.Model):
    _inherit = 'hr.employee'

    face_descriptor = fields.Text(
        string='Face Descriptor',
        help='Array Float128 hasil ekstraksi face-api.js, disimpan sebagai JSON string.'
    )
    face_enrolled = fields.Boolean(
        string='Wajah Terdaftar',
        compute='_compute_face_enrolled',
        store=False,
    )

    def _compute_face_enrolled(self):
        for rec in self:
            rec.face_enrolled = bool(rec.face_descriptor)