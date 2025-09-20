# Focusmate — AI Proctoring Interview Recorder (Next.js + TensorFlow.js)

An in-browser interview recorder with real-time AI proctoring. It records webcam + mic, detects suspicious activity entirely on-device (no face, looking away, phones/books/extra devices), streams a live Event Log, computes an integrity score, and shows a Proctoring Report you can export to CSV or save server-side.

## Quick Start
- Requirements: Node.js 18+ and npm
- Install: `npm install`
- Start dev server: `npm run dev`
- Open: http://localhost:3000

## Features
- Recording
  - Start / Pause / Resume / Stop (WebM auto-download on stop)
- On-device AI (TensorFlow.js)
  - Face presence + simple “looking away” heuristic (BlazeFace landmarks)
  - Object detection (COCO‑SSD): phones, books/notes, extra devices (laptops/peripherals), TV/remote, etc.
  - Debounced alerts with per-class cooldowns to avoid spam
  - Canvas overlays drawn on top of live video
- Event Log
  - Latest-first feed with icons, timestamps, session clock, and optional confidence scores
- Proctoring Report (live)
  - Candidate name, interview duration, suspicious event counts
  - Final Integrity Score (0–100)
- Export & Persistence
  - Download Report → CSV (client-side)
  - Save to Backend → JSON persisted to `.data/reports.json`

## How It Works
- The app initializes TensorFlow.js (tries WebGL backend if available)
- A detection loop periodically (≈600ms) estimates:
  - Face landmarks via BlazeFace; a simple yaw/landmark spread heuristic flags “looking away” when sustained (≈5s)
  - Objects via COCO‑SSD; detections map to event types (phones, books, extra devices) with cooldowns (≈10s)
- Events are appended to state and summarized into counts; a memoized function computes the integrity score
- The UI renders live overlays, the Event Log, and a Proctoring Report side panel

### Integrity Score (heuristic)
Start from 100 and deduct per event type, then clamp to 0–100, e.g.:
- no_face: −10 each
- looking_away: −8 each
- multiple_faces: −15 each
- phone_detected: −12 each
- book_detected: −5 each
- extra_device_detected: −6 each

You can tune these values in `app/page.js` where the score is calculated for CSV export and backend save.

## Usage
1) (Optional) Enter candidate name
2) Click “Start Interview”
3) Watch overlays and the Event Log; Pause/Resume as needed
4) Click “Stop” — the recorded video is downloaded automatically
5) Use “Download Report” (CSV) or “Save to Backend” (JSON)

## Exporting & Saving Reports
- CSV Download
  - Filename: `<candidate>-proctoring-report-YYYY-MM-DDTHH-mm-ss.csv`
  - Includes: Candidate, Duration, Integrity Score, and an itemized event table (Type, Description, Clock Time, Session Time, Confidence)
- Backend Save (JSON)
  - Endpoint: `POST /api/reports`
  - Persists to: `.data/reports.json`
  - Fields: `candidateName`, `durationSeconds`, `integrityScore`, `events[]`, `meta`

## Configuration & Tuning
Adjustable in `app/page.js`:
- Looking-away threshold window (≈5s)
- No-face window (≈10s)
- Object detection cadence (≈600ms)
- Per-class cooldowns (≈10s)
- Integrity score weights per event type

## Project Structure (overview)
```
app/
  api/
    reports/           # Next.js route for saving reports (JSON persistence)
  globals.css
  layout.js
  page.js              # Main UI, detection loop, overlays, event log, report logic
.data/
  reports.json         # Persisted reports (created at runtime)
public/
  *.svg
```

## Scripts
- `npm run dev` — start dev server
- `npm run build` — production build
- `npm run start` — run production server
- `npm run lint` — lint the project

## Tech Stack
- Next.js, React, Tailwind CSS
- TensorFlow.js, @tensorflow-models/blazeface, @tensorflow-models/coco-ssd
- lucide-react for icons

## Privacy & Data
- Video recording is client-side only and downloaded locally when you stop
- Backend persistence stores events/metadata (no video) in `.data/reports.json`
- Camera/microphone permissions are required

## Troubleshooting
- Camera/Mic blocked — allow browser/OS permissions
- Video not appearing — ensure camera not used by other apps; refresh
- Performance issues — close GPU-heavy tabs; try a Chromium-based browser
- Port in use — stop the other app or change the port (`--port`)

## Roadmap Ideas
- Gaze/pose improvements and more robust multi-face handling
- Optional per-event screenshots or short clips
- Authenticated report dashboard and filtering

## License
For internal/educational use. Add a license before distributing.
