# pyrefly: ignore [missing-import]
from odoo import models, fields, api
import json

class HrAttendance(models.Model):
    _inherit = 'hr.attendance'

    recognition_method = fields.Selection(
        [('face', 'Face Recognition'), ('manual', 'Manual')],
        string='Recognition Method',
        default='manual',
    )