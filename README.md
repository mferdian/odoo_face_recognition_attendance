# Face Recognition Attendance for Odoo

An Odoo 18 module that integrates face-api.js to provide face recognition-based attendance tracking (check-in and check-out) directly in the browser, eliminating the need for complex backend dependencies.

## Key Features

- **Client-Side Face API**: Leverages face-api.js to perform face detection, landmark identification, and descriptor calculation directly in the user's browser.
- **Face Enrollment**: Provides a custom widget on the employee form view to capture and register employee face descriptors into a JSON string field.
- **Attendance Kiosk Mode**: A dedicated, full-screen client action that automatically scans faces, matches them against registered employee descriptors, and registers check-in/check-out events.
- **Audio & Visual Feedback**: Employs canvas-based bounding boxes on detected faces and uses the Web Audio API to play sound alerts for successful match and error events.
- **Access Security**: Restricts enrollment and kiosk settings access to authorized Human Resources Managers.

## Technical Architecture

- **Odoo version**: 18.0
- **Database**: PostgreSQL 17
- **Frontend library**: face-api.js (TinyFaceDetector, FaceLandmark68Net, FaceRecognitionNet)
- **Deployment**: Docker & Docker Compose

## Repository Structure

- `addons/face_recognition_attendance/`
  - `controllers/`: Handles API routes for fetching face descriptors and executing check-in/check-out requests.
  - `models/`: Inherits `hr.employee` (adds face descriptor fields) and `hr.attendance` (adds recognition method tracking).
  - `security/`: Access control list configuration.
  - `static/`: Contains JS, XML templates, and static assets including face-api.js library and pre-trained model weights.
  - `views/`: XML definitions for Odoo views, menus, and client actions.
- `docker-compose.yml`: Multi-container docker application configuration.

## Getting Started

### Prerequisites

- Docker
- Docker Compose

### Running the Project

1. Start the Docker containers:
   ```bash
   docker compose up -d
   ```

2. Access the Odoo instance:
   - URL: `http://localhost:8069`
   - Default Database: `odoo_db`

3. The system runs in development mode with active auto-update for the face recognition addon. Log in to Odoo, install or update the `Face Recognition Attendance` module via the Apps menu.

## Usage Guide

### 1. Registering Employee Faces
1. Navigate to **Employees** and open an employee record.
2. Go to the **Face Registration** tab (accessible only by HR Managers).
3. Click **Start Camera** to open the video feed.
4. Position the employee's face clearly in front of the camera, then click **Capture & Save**.
5. Save the employee form.

### 2. Face Attendance Kiosk
1. Go to the **Attendances** app.
2. Select **Face Attendance Kiosk** from the menu (accessible only by HR Managers).
3. Click **Activate Camera** to start scanning.
4. When a recognized employee stands in front of the camera, the system will play a chime and perform the check-in or check-out automatically.
5. A cooldown period of 5 seconds is applied to avoid consecutive double registrations.

## License

This project is licensed under the LGPL-3 License.
