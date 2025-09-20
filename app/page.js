'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import { Camera, Square, Play, Pause, AlertTriangle, User, Clock, FileText, Download } from 'lucide-react';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import * as blazeface from '@tensorflow-models/blazeface';

export default function InterviewPage() {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [candidateName, setCandidateName] = useState('');
  const [sessionTime, setSessionTime] = useState(0);
  const [events, setEvents] = useState([]);
  const [isDetectionActive, setIsDetectionActive] = useState(false);
  
  // Refs and model state
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const intervalRef = useRef(null);
  const rafRef = useRef(null);
  const faceModelRef = useRef(null);
  const objectModelRef = useRef(null);
  const [modelsReady, setModelsReady] = useState(false);

  // Focus/absence tracking
  const noFaceStartRef = useRef(null);
  const noFaceActiveRef = useRef(false);
  const lookingAwayStartRef = useRef(null);
  const lookingAwayActiveRef = useRef(false);
  const lastMultipleFacesTsRef = useRef(0);

  // Object detection throttling
  const lastObjectDetectTsRef = useRef(0);
  const lastPhoneTsRef = useRef(0);
  const lastBookTsRef = useRef(0);
  const lastDeviceTsRef = useRef(0);

  // Start session timer
  useEffect(() => {
    if (isRecording && !isPaused) {
      intervalRef.current = setInterval(() => {
        setSessionTime(prev => prev + 1);
      }, 1000);
    } else {
      clearInterval(intervalRef.current);
    }
    return () => clearInterval(intervalRef.current);
  }, [isRecording, isPaused]);

  // Load models on mount
  useEffect(() => {
    let cancelled = false;
    const loadModels = async () => {
      try {
        await tf.ready();
        // Try to use WebGL for better performance
        try { await tf.setBackend('webgl'); } catch {}
        const [faceModel, objModel] = await Promise.all([
          blazeface.load(),
          cocoSsd.load({ base: 'lite_mobilenet_v2' })
        ]);
        if (!cancelled) {
          faceModelRef.current = faceModel;
          objectModelRef.current = objModel;
          setModelsReady(true);
        }
      } catch (e) {
        console.error('Failed to load AI models', e);
      }
    };
    loadModels();
    return () => { cancelled = true; };
  }, []);

  // Format time display
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Initialize camera
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { width: 640, height: 480 }, 
        audio: true 
      });
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        streamRef.current = stream;
        await videoRef.current.play();
      }
    } catch (error) {
      console.error('Error accessing camera:', error);
      addEvent('camera_error', 'Failed to access camera');
    }
  };

  // Start recording
  const startRecording = async () => {
    if (!streamRef.current) {
      await startCamera();
    }

    try {
      const recorder = new MediaRecorder(streamRef.current, { 
        mimeType: 'video/webm' 
      });
      
      const chunks = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        // Download locally for now (can be uploaded to backend)
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const name = candidateName?.trim() || 'candidate';
        a.href = url;
        a.download = `${name}-interview-${ts}.webm`;
        a.click();
        URL.revokeObjectURL(url);
        console.log('Recording saved:', blob);
      };

      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
      setIsDetectionActive(true);
      addEvent('session_started', 'Interview session began');
    } catch (error) {
      console.error('Error starting recording:', error);
      addEvent('recording_error', 'Failed to start recording');
    }
  };

  // Stop recording
  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
    setIsDetectionActive(false);
    // stop detection loop
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    addEvent('session_ended', 'Interview session ended');
  };

  // Pause/Resume recording
  const togglePause = () => {
    if (recorderRef.current) {
      if (isPaused) {
        recorderRef.current.resume();
        addEvent('session_resumed', 'Recording resumed');
      } else {
        recorderRef.current.pause();
        addEvent('session_paused', 'Recording paused');
      }
      setIsPaused(!isPaused);
    }
  };

  // Add event to log
  const addEvent = (type, description, confidence = null) => {
    const newEvent = {
      id: Date.now(),
      type,
      description,
      timestamp: new Date().toLocaleTimeString(),
      confidence,
      sessionTime: formatTime(sessionTime)
    };
    setEvents(prev => [newEvent, ...prev].slice(0, 200)); // Keep last 200 events
  };

  // CSV report generation
  const generateReport = () => {
    try {
      const duration = formatTime(sessionTime);
      let csv = '';
      csv += `Candidate Name,${JSON.stringify(candidateName || '')}\n`;
      csv += `Interview Duration,${duration}\n`;
      // Basic integrity score (heuristic)
      const counts = events.reduce((acc, e) => {
        acc[e.type] = (acc[e.type] || 0) + 1;
        return acc;
      }, {});
      let score = 100;
      const deduct = (type, val) => { score = Math.max(0, score - (counts[type] || 0) * val); };
      deduct('no_face', 10);
      deduct('looking_away', 8);
      deduct('multiple_faces', 15);
      deduct('phone_detected', 12);
      deduct('book_detected', 5);
      deduct('extra_device_detected', 6);
      csv += `Final Integrity Score,${score}\n`;
      csv += `\nEvents (latest first)\n`;
      csv += 'Type,Description,Clock Time,Session Time,Confidence\n';
      events.forEach(e => {
        const conf = e.confidence != null ? Math.round(e.confidence * 100) + '%' : '';
        csv += `${e.type},${JSON.stringify(e.description)},${e.timestamp},${e.sessionTime},${conf}\n`;
      });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const name = candidateName?.trim() || 'candidate';
      a.href = url;
      a.download = `${name}-proctoring-report-${ts}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      addEvent('report_generated', 'Proctoring report generated');
    } catch (e) {
      console.error('Failed to generate report', e);
    }
  };

  // Optional backend save (JSON persistence via Next.js route)
  const saveReport = async () => {
    try {
      const counts = events.reduce((acc, e) => {
        acc[e.type] = (acc[e.type] || 0) + 1;
        return acc;
      }, {});
      let score = 100;
      const deduct = (type, val) => { score = Math.max(0, score - (counts[type] || 0) * val); };
      deduct('no_face', 10);
      deduct('looking_away', 8);
      deduct('multiple_faces', 15);
      deduct('phone_detected', 12);
      deduct('book_detected', 5);
      deduct('extra_device_detected', 6);
  
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateName: candidateName?.trim() || '',
          durationSeconds: sessionTime,
          integrityScore: score,
          events,
          meta: { userAgent: navigator.userAgent }
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save report');
      addEvent('report_saved', `Report saved with id ${data.report?.id || ''}`);
    } catch (e) {
      console.error('Failed to save report', e);
      addEvent('report_error', 'Failed to save report to backend');
    }
  };

  // Computed report summary (live on page)
  const counts = useMemo(() => {
    return events.reduce((acc, e) => {
      acc[e.type] = (acc[e.type] || 0) + 1;
      return acc;
    }, {});
  }, [events]);

  const integrityScore = useMemo(() => {
    let score = 100;
    const deduct = (type, val) => { score = Math.max(0, score - (counts[type] || 0) * val); };
    deduct('no_face', 10);
    deduct('looking_away', 8);
    deduct('multiple_faces', 15);
    deduct('phone_detected', 12);
    deduct('book_detected', 5);
    deduct('extra_device_detected', 6);
    return score;
  }, [counts]);

  // Get event icon
  const getEventIcon = (type) => {
    switch (type) {
      case 'no_face': return '👤';
      case 'multiple_faces': return '👥';
      case 'looking_away': return '👀';
      case 'phone_detected': return '📱';
      case 'book_detected': return '📚';
      case 'extra_device_detected': return '💻';
      case 'session_started': return '▶️';
      case 'session_ended': return '⏹️';
      case 'session_paused': return '⏸️';
      case 'session_resumed': return '▶️';
      default: return '⚠️';
    }
  };

  // Get event color
  const getEventColor = (type) => {
    switch (type) {
      case 'session_started':
      case 'session_resumed': return 'text-green-600';
      case 'session_ended':
      case 'session_paused': return 'text-blue-600';
      case 'no_face':
      case 'multiple_faces':
      case 'looking_away':
      case 'phone_detected':
      case 'book_detected':
      case 'extra_device_detected': return 'text-red-600';
      default: return 'text-yellow-600';
    }
  };

  // Utility: draw overlays
  const drawOverlays = (faces, objects) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const ctx = canvas.getContext('2d');
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw === 0 || vh === 0) return;
    if (canvas.width !== vw) canvas.width = vw;
    if (canvas.height !== vh) canvas.height = vh;

    ctx.clearRect(0, 0, vw, vh);

    // Faces
    if (faces?.length) {
      faces.forEach(f => {
        const [x, y, w, h] = f.topLeft && f.bottomRight ? [f.topLeft[0], f.topLeft[1], f.bottomRight[0] - f.topLeft[0], f.bottomRight[1] - f.topLeft[1]] : [0,0,0,0];
        ctx.strokeStyle = 'rgba(0, 200, 0, 0.9)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = 'rgba(0, 200, 0, 0.9)';
        ctx.font = '14px sans-serif';
        ctx.fillText('Face', x, Math.max(y - 4, 12));
        if (f.landmarks) {
          ctx.fillStyle = 'rgba(0, 200, 0, 0.9)';
          f.landmarks.forEach(([lx, ly]) => {
            ctx.beginPath();
            ctx.arc(lx, ly, 2, 0, Math.PI * 2);
            ctx.fill();
          });
        }
      });
    }

    // Objects
    if (objects?.length) {
      objects.forEach(o => {
        const [x, y, w, h] = o.bbox;
        ctx.strokeStyle = 'rgba(255, 165, 0, 0.9)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = 'rgba(255, 165, 0, 0.9)';
        ctx.font = '14px sans-serif';
        const label = `${o.class} ${Math.round(o.score * 100)}%`;
        ctx.fillText(label, x, Math.max(y - 4, 12));
      });
    }
  };

  // Heuristic: determine if looking away using BlazeFace landmarks
  const isLookingAway = (face) => {
    if (!face?.landmarks || face.landmarks.length < 3) return false;
    // landmarks: left eye, right eye, nose, mouth, left ear, right ear (order per blazeface docs)
    const [rightEye, leftEye, nose] = face.landmarks; // note model order returns right, left
    const dxEyes = leftEye[0] - rightEye[0];
    const noseOffset = (nose[0] - (rightEye[0] + leftEye[0]) / 2) / Math.max(Math.abs(dxEyes), 1e-3);
    // If nose is significantly off-center relative to eyes, assume yawed (looking away)
    return Math.abs(noseOffset) > 0.35; // threshold tuned empirically
  };

  // Detection loop
  useEffect(() => {
    const loop = async () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !faceModelRef.current || !objectModelRef.current) {
        rafRef.current = requestAnimationFrame(loop);
        return;
      }

      // Face detection
      let faces = [];
      try {
        faces = await faceModelRef.current.estimateFaces(video, false);
      } catch {}

      // Presence & multiple faces logic
      const now = Date.now();
      if (!faces || faces.length === 0) {
        if (noFaceStartRef.current == null) noFaceStartRef.current = now;
        if (!noFaceActiveRef.current && now - noFaceStartRef.current > 10000) {
          addEvent('no_face', 'No face detected for over 10 seconds');
          noFaceActiveRef.current = true; // mark active until face returns
        }
        // looking away tracking reset if no face
        lookingAwayStartRef.current = null;
        lookingAwayActiveRef.current = false;
      } else {
        // reset absence trackers
        noFaceStartRef.current = null;
        if (noFaceActiveRef.current) {
          // face returned
          noFaceActiveRef.current = false;
        }
        if (faces.length > 1) {
          if (now - lastMultipleFacesTsRef.current > 10000) {
            addEvent('multiple_faces', `Multiple faces detected (${faces.length})`);
            lastMultipleFacesTsRef.current = now;
          }
        }
        // Focus check on primary face (highest probability)
        const mainFace = faces[0];
        const away = isLookingAway(mainFace);
        if (away) {
          if (lookingAwayStartRef.current == null) lookingAwayStartRef.current = now;
          if (!lookingAwayActiveRef.current && now - lookingAwayStartRef.current > 5000) {
            addEvent('looking_away', 'User looking away for over 5 seconds');
            lookingAwayActiveRef.current = true; // remain until looking forward again
          }
        } else {
          lookingAwayStartRef.current = null;
          lookingAwayActiveRef.current = false;
        }
      }

      // Object detection (throttled)
      let objects = [];
      if (now - lastObjectDetectTsRef.current > 600) {
        lastObjectDetectTsRef.current = now;
        try {
          objects = await objectModelRef.current.detect(video);
        } catch {}
        const interest = objects.filter(o => (
          o.class === 'cell phone' ||
          o.class === 'book' ||
          o.class === 'laptop' ||
          o.class === 'keyboard' ||
          o.class === 'mouse' ||
          o.class === 'tv' ||
          o.class === 'remote'
        ));
        interest.forEach(o => {
          if (o.class === 'cell phone' && now - lastPhoneTsRef.current > 10000) {
            addEvent('phone_detected', 'Phone detected', o.score);
            lastPhoneTsRef.current = now;
          } else if (o.class === 'book' && now - lastBookTsRef.current > 10000) {
            addEvent('book_detected', 'Book/notes detected', o.score);
            lastBookTsRef.current = now;
          } else if (['laptop','keyboard','mouse','tv','remote'].includes(o.class) && now - lastDeviceTsRef.current > 10000) {
            addEvent('extra_device_detected', `Extra device detected (${o.class})`, o.score);
            lastDeviceTsRef.current = now;
          }
        });
      }

      // Draw overlays
      try { drawOverlays(faces, objects); } catch {}

      rafRef.current = requestAnimationFrame(loop);
    };

    if (isDetectionActive && modelsReady) {
      rafRef.current = requestAnimationFrame(loop);
    }

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx && ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
  }, [isDetectionActive, modelsReady]);

  return (
    <div className="min-h-screen bg-gray-50 p-4">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-2">
                <User className="w-5 h-5 text-black" />
                <input
                  type="text"
                  placeholder="Enter candidate name"
                  value={candidateName}
                  onChange={(e) => setCandidateName(e.target.value)}
                  className="border border-gray-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 text-black placeholder-black"
                />
              </div>
              <div className="flex items-center space-x-2">
                <Clock className="w-5 h-5 text-black" />
                <span className="font-mono text-lg text-black font-semibold">
                  {formatTime(sessionTime)}
                </span>
              </div>
            </div>
            <div className="flex items-center space-x-3">
              {!isRecording ? (
                <button
                  onClick={startRecording}
                  className="flex items-center space-x-2 bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700"
                >
                  <Camera className="w-4 h-4" />
                  <span>Start Interview</span>
                </button>
              ) : (
                <div className="flex items-center space-x-2">
                  <button
                    onClick={togglePause}
                    className="flex items-center space-x-2 bg-yellow-600 text-white px-4 py-2 rounded-lg hover:bg-yellow-700"
                  >
                    {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    <span>{isPaused ? 'Resume' : 'Pause'}</span>
                  </button>
                  <button
                    onClick={stopRecording}
                    className="flex items-center space-x-2 bg-gray-600 text-white px-4 py-2 rounded-lg hover:bg-gray-700"
                  >
                    <Square className="w-4 h-4" />
                    <span>Stop</span>
                  </button>
                </div>
              )}
              <button
                onClick={generateReport}
                className="flex items-center space-x-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
              >
                <Download className="w-4 h-4" />
                <span>Download Report</span>
              </button>
                <button
                  onClick={saveReport}
                  className="flex items-center space-x-2 bg-emerald-600 text-white px-4 py-2 rounded-lg hover:bg-emerald-700"
                >
                  <FileText className="w-4 h-4" />
                  <span>Save to Backend</span>
                </button>
              </div>
            </div>
          </div>
          
          {/* Main Content */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Video Section */}
          <div className="lg:col-span-2">
            <div className="bg-white rounded-lg shadow-sm p-6">
              <div className="relative">
                <video
                  ref={videoRef}
                  className="w-full h-96 bg-black rounded-lg object-cover"
                  muted
                  playsInline
                />
                <canvas
                  ref={canvasRef}
                  className="absolute top-0 left-0 w-full h-96 pointer-events-none"
                />
                {isRecording && (
                  <div className="absolute top-4 left-4 flex items-center space-x-2 bg-red-600 text-white px-3 py-1 rounded-full">
                    <div className="w-2 h-2 bg-white rounded-full animate-pulse"></div>
                    <span className="text-sm font-medium">
                      {isPaused ? 'PAUSED' : 'RECORDING'}
                    </span>
                  </div>
                )}
                {isDetectionActive && (
                  <div className="absolute top-4 right-4 flex items-center space-x-2 bg-green-600 text-white px-3 py-1 rounded-full">
                    <div className="w-2 h-2 bg-white rounded-full animate-pulse"></div>
                    <span className="text-sm font-medium">AI MONITORING</span>
                  </div>
                )}
              </div>
              <div className="mt-4 text-center text-black">
                <p className="text-sm">
                  {!streamRef.current 
                    ? 'Click "Start Interview" to begin camera access and recording'
                    : isRecording 
                    ? 'Interview in progress - AI monitoring active'
                    : 'Camera ready - Click "Start Interview" to begin recording'
                  }
                </p>
              </div>
            </div>
          </div>

          {/* Event Log Section */}
          <div className="lg:col-span-1">
            <div className="bg-white rounded-lg shadow-sm p-6">
              <div className="flex items-center space-x-2 mb-4">
                <AlertTriangle className="w-5 h-5 text-orange-600" />
                <h3 className="text-lg font-semibold text-black">Event Log</h3>
                <span className="bg-gray-100 text-black px-2 py-1 rounded-full text-xs">
                  {events.length}
                </span>
              </div>
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {events.length === 0 ? (
                  <p className="text-black text-sm text-center py-8">
                    No events recorded yet
                  </p>
                ) : (
                  events.map((event) => (
                    <div key={event.id} className="border-l-4 border-gray-200 pl-3 py-2">
                      <div className="flex items-start space-x-2">
                        <span className="text-lg">{getEventIcon(event.type)}</span>
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-medium ${getEventColor(event.type)}`}>
                            {event.description}
                          </p>
                          <div className="flex items-center space-x-2 text-xs text-black mt-1">
                            <span>{event.timestamp}</span>
                            <span>•</span>
                            <span>{event.sessionTime}</span>
                            {event.confidence && (
                              <>
                                <span>•</span>
                                <span>{Math.round(event.confidence * 100)}%</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Proctoring Report (on-page summary) */}
          <div className="lg:col-span-1">
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h3 className="text-lg font-semibold mb-2 text-black">Proctoring Report</h3>
              <p className="text-xs text-black mb-4">Real-time detection of focus & suspicious events (e.g., “User looking away”, “Phone detected”).</p>
              <div className="grid grid-cols-1 gap-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-black">Candidate Name</span>
                  <span className="font-medium text-black">{candidateName?.trim() || 'candidate'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-black">Interview Duration</span>
                  <span className="font-medium text-black">{formatTime(sessionTime)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-black">Number of times focus lost</span>
                  <span className="font-medium text-black">{counts['looking_away'] || 0}</span>
                </div>
                <div className="border-t my-2"></div>
                <div className="space-y-1">
                  <p className="text-black font-medium">Suspicious events</p>
                  <ul className="text-black list-disc list-inside">
                    <li>Multiple faces: <span className="font-medium">{counts['multiple_faces'] || 0}</span></li>
                    <li>Absence (no face): <span className="font-medium">{counts['no_face'] || 0}</span></li>
                    <li>Phone detected: <span className="font-medium">{counts['phone_detected'] || 0}</span></li>
                    <li>Notes/book detected: <span className="font-medium">{counts['book_detected'] || 0}</span></li>
                    <li>Extra devices: <span className="font-medium">{counts['extra_device_detected'] || 0}</span></li>
                  </ul>
                </div>
                <div className="border-t my-2"></div>
                <div className="flex items-center justify-between">
                  <span className="text-black">Final Integrity Score</span>
                  <span className="font-semibold text-black">{integrityScore}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
