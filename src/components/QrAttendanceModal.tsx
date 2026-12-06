import { useState, useEffect, useRef, useMemo, ChangeEvent } from 'react';
import {
  X,
  QrCode,
  SwitchCamera,
  CheckCircle2,
  Loader2,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  Users,
  AlertTriangle,
  ImageUp,
  ShieldAlert,
} from 'lucide-react';
import { format } from 'date-fns';
import { School, Specialization } from '../types';
import { useStore } from '../store';
import { useToast } from '../context/ToastContext';
import { DEFAULT_FACE_RECOGNITION_SETTINGS } from '../services/permissions';
import { playCheckinSuccessTone } from '../services/faceRecognition';
import {
  QrCandidateEntry,
  decodeQrFromImageFile,
  decodeQrFromVideoFrame,
  resolveQrScanCandidate,
} from '../services/qrAttendance';
import { ensureCameraPermission } from '../utils/cameraPermission';
import { PortraitAvatar } from './Avatar';

interface QrAttendanceModalProps {
  isOpen: boolean;
  school: School;
  spec: Specialization;
  onClose: () => void;
}

interface QrScanLogItem {
  id: string;
  studentName: string;
  specName: string;
  photo?: string;
  timeLabel: string;
  alreadyMarked: boolean;
}

export default function QrAttendanceModal({
  isOpen,
  school,
  spec,
  onClose,
}: QrAttendanceModalProps) {
  const { updateAttendance, systemSettings } = useStore();
  const { showToast } = useToast();

  const settings = systemSettings.faceRecognitionSettings || DEFAULT_FACE_RECOGNITION_SETTINGS;

  const [scanScope, setScanScope] = useState<'class' | 'school'>('class');
  // Default to rear camera for scanning printed student QR cards; 1-tap Flip switches to front kiosk camera
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [kioskMode, setKioskMode] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);

  const [statusKind, setStatusKind] = useState<
    'loading' | 'ready' | 'matched' | 'warning' | 'error'
  >('loading');
  const [statusMessage, setStatusMessage] = useState('Starting camera for QR Attendance...');
  const [recentScans, setRecentScans] = useState<QrScanLogItem[]>([]);
  const [lastMatchedBanner, setLastMatchedBanner] = useState<QrScanLogItem | null>(null);
  const [wrongScopeHint, setWrongScopeHint] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cooldownMapRef = useRef<Map<string, number>>(new Map());
  const invalidThrottleRef = useRef<number>(0);
  const isDecodingRef = useRef<boolean>(false);

  const allSchoolEntries = useMemo<QrCandidateEntry[]>(() => {
    const entries: QrCandidateEntry[] = [];
    for (const sp of school.specializations) {
      for (const st of sp.students) {
        entries.push({ specId: sp.id, specName: sp.name, student: st });
      }
    }
    return entries;
  }, [school.specializations]);

  const activeScopeEntries = useMemo<QrCandidateEntry[]>(() => {
    if (scanScope === 'school') return allSchoolEntries;
    return spec.students.map((st) => ({
      specId: spec.id,
      specName: spec.name,
      student: st,
    }));
  }, [scanScope, allSchoolEntries, spec]);

  const activeEntriesRef = useRef(activeScopeEntries);
  activeEntriesRef.current = activeScopeEntries;
  const allEntriesRef = useRef(allSchoolEntries);
  allEntriesRef.current = allSchoolEntries;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const cooldownSecondsRef = useRef(settings.cooldownSeconds);
  cooldownSecondsRef.current = settings.cooldownSeconds;

  useEffect(() => {
    setSoundEnabled(settings.soundEnabled);
  }, [settings.soundEnabled]);

  const processDecodedQr = (rawText: string) => {
    const resolution = resolveQrScanCandidate(
      rawText,
      activeEntriesRef.current,
      allEntriesRef.current
    );
    const nowMs = Date.now();

    if (resolution.status === 'invalid_qr') {
      if (nowMs - invalidThrottleRef.current > 1800) {
        invalidThrottleRef.current = nowMs;
        setWrongScopeHint(null);
        setStatusKind('warning');
        setStatusMessage('Unrecognized QR code — scan an EZ Center Portal student QR card.');
      }
      return;
    }

    if (resolution.status === 'not_found') {
      if (nowMs - invalidThrottleRef.current > 1800) {
        invalidThrottleRef.current = nowMs;
        setWrongScopeHint(null);
        setStatusKind('warning');
        setStatusMessage('Student QR ID not found in this school.');
      }
      return;
    }

    if (resolution.status === 'wrong_scope') {
      if (nowMs - invalidThrottleRef.current > 1800) {
        invalidThrottleRef.current = nowMs;
        setStatusKind('warning');
        setWrongScopeHint(resolution.entry.specName);
        setStatusMessage(
          `${resolution.entry.student.name} belongs to ${resolution.entry.specName} — switch to Whole School Kiosk to scan all classes.`
        );
      }
      return;
    }

    // Valid match in current scope
    setWrongScopeHint(null);
    const { student: matchedStudent, specId: targetSpecId, specName: targetSpecName } =
      resolution.entry;

    const cooldownMs = Math.max(4, cooldownSecondsRef.current || 10) * 1000;
    const prevTime = cooldownMapRef.current.get(matchedStudent.id) || 0;
    if (nowMs - prevTime < cooldownMs) {
      setStatusKind('matched');
      setStatusMessage(`Verified ${matchedStudent.name} via QR Code`);
      return;
    }

    cooldownMapRef.current.set(matchedStudent.id, nowMs);

    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const alreadyMarked = matchedStudent.attendance?.[todayStr] === 'Present';

    updateAttendance(school.id, targetSpecId, matchedStudent.id, todayStr, 'Present', {
      method: 'qr_scan',
    });

    if (soundEnabledRef.current) {
      playCheckinSuccessTone();
    }

    const logItem: QrScanLogItem = {
      id: `${matchedStudent.id}-${nowMs}`,
      studentName: matchedStudent.name,
      specName: targetSpecName,
      photo: matchedStudent.photo,
      timeLabel: format(new Date(), 'h:mm:ss a'),
      alreadyMarked,
    };

    setLastMatchedBanner(logItem);
    setRecentScans((prev) => [logItem, ...prev].slice(0, 15));
    setStatusKind('matched');
    setStatusMessage(
      alreadyMarked
        ? `${matchedStudent.name} already Present today (QR verified)`
        : `Present logged for ${matchedStudent.name} via QR Code`
    );
    showToast(
      alreadyMarked
        ? `${matchedStudent.name} QR verified (already Present today).`
        : `QR Check-In: ${matchedStudent.name} marked Present.`
    );
  };

  const processDecodedQrRef = useRef(processDecodedQr);
  processDecodedQrRef.current = processDecodedQr;

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    let scanTimer: number | null = null;

    const cleanupMedia = () => {
      if (scanTimer !== null) {
        window.clearInterval(scanTimer);
        scanTimer = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const startCamera = async () => {
      setStatusKind('loading');
      setStatusMessage('Starting camera for QR Attendance...');
      setWrongScopeHint(null);

      try {
        const perm = await ensureCameraPermission();
        if (!perm.granted) {
          throw new Error(perm.message || 'Camera permission denied.');
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available webcam when ideal facingMode constraint isn't supported
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        if (!scratchCanvasRef.current) {
          scratchCanvasRef.current = document.createElement('canvas');
        }

        setStatusKind('ready');
        setStatusMessage(
          activeEntriesRef.current.length === 0
            ? 'No students enrolled in this scope yet.'
            : 'Camera ready — point a student QR ID card inside the frame.'
        );

        scanTimer = window.setInterval(async () => {
          if (cancelled || isDecodingRef.current || !videoRef.current || !scratchCanvasRef.current) {
            return;
          }
          if (videoRef.current.readyState < 2) return;

          isDecodingRef.current = true;
          try {
            const raw = await decodeQrFromVideoFrame(videoRef.current, scratchCanvasRef.current);
            if (!cancelled && raw) {
              processDecodedQrRef.current(raw);
            }
          } catch {
            // Ignore transient frame decode hiccups
          } finally {
            isDecodingRef.current = false;
          }
        }, 160);
      } catch (err) {
        if (!cancelled) {
          setStatusKind('error');
          setStatusMessage(err instanceof Error ? err.message : 'Failed to start QR camera.');
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      cleanupMedia();
    };
  }, [isOpen, facingMode, school.id, spec.id]);

  const handleImageUploadScan = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        setStatusKind('warning');
        setStatusMessage('No QR code detected in the selected image.');
        return;
      }
      processDecodedQr(decoded);
    } catch {
      setStatusKind('error');
      setStatusMessage('Could not read QR image file.');
    }
  };

  if (!isOpen) return null;

  const frameAccent =
    statusKind === 'matched'
      ? 'border-emerald-400 shadow-[0_0_26px_rgba(52,211,153,0.45)]'
      : statusKind === 'warning'
      ? 'border-amber-300 shadow-[0_0_22px_rgba(252,211,77,0.35)]'
      : statusKind === 'error'
      ? 'border-rose-400 shadow-[0_0_22px_rgba(251,113,133,0.4)]'
      : 'border-indigo-300/90';

  return (
    <div
      className={`no-print fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm ${
        kioskMode ? 'p-0' : 'p-1.5 sm:p-4'
      }`}
      onClick={() => !kioskMode && onClose()}
    >
      <div
        className={`bg-white flex flex-col overflow-hidden shadow-2xl ${
          kioskMode
            ? 'w-full h-[100dvh] rounded-none'
            : 'w-full max-w-5xl rounded-2xl border border-slate-200 h-[95dvh] sm:h-auto sm:max-h-[94vh]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-indigo-700 via-violet-700 to-violet-600 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <QrCode size={19} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold truncate">
                  QR Code Attendance Scanner
                </h2>
                <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/20 text-white">
                  AUTO CHECK-IN
                </span>
              </div>
              <p className="text-[11px] text-indigo-100 truncate">
                {school.name} · {scanScope === 'class' ? spec.name : 'All Specializations (Kiosk)'} ·{' '}
                {activeScopeEntries.length} student{activeScopeEntries.length === 1 ? '' : 's'} ready
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleImageUploadScan(e)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Scan QR from image file"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors"
            >
              <ImageUp size={14} />
              <span className="hidden md:inline">Image</span>
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              title={soundEnabled ? 'Mute check-in chime' : 'Enable check-in chime'}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              title="Switch Rear/Front Camera"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors"
            >
              <SwitchCamera size={14} />
              <span className="hidden sm:inline">Flip</span>
            </button>
            <button
              type="button"
              onClick={() => setKioskMode((k) => !k)}
              title={kioskMode ? 'Exit Fullscreen Kiosk' : 'Enter Door Kiosk Mode'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors"
            >
              {kioskMode ? <Unlock size={14} /> : <Lock size={14} />}
              <span className="hidden sm:inline">{kioskMode ? 'Exit Kiosk' : 'Kiosk Lock'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close QR scanner"
              className="p-2 rounded-lg bg-white/10 hover:bg-rose-500/80 text-white transition-colors"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Scope Switcher Bar */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-500">Scan Scope:</span>
            <button
              type="button"
              onClick={() => {
                setScanScope('class');
                setWrongScopeHint(null);
              }}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                scanScope === 'class'
                  ? 'bg-violet-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              This Class ({spec.name})
            </button>
            <button
              type="button"
              onClick={() => {
                setScanScope('school');
                setWrongScopeHint(null);
              }}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                scanScope === 'school'
                  ? 'bg-violet-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              Whole School Kiosk
            </button>
          </div>

          <span className="text-[11px] font-medium text-slate-500">
            Camera: <strong>{facingMode === 'environment' ? 'Rear' : 'Front'}</strong>
          </span>
        </div>

        {/* Main Scanner Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 grid grid-cols-1 lg:grid-cols-3 gap-4 bg-slate-100/60">
          {/* Left: Large QR Camera Viewfinder */}
          <div className="lg:col-span-2 flex flex-col gap-3">
            <div className="relative rounded-2xl overflow-hidden bg-slate-950 min-h-[46dvh] aspect-[3/4] sm:min-h-[420px] sm:aspect-video w-full flex items-center justify-center shadow-lg">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${
                  facingMode === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />

              {/* Square QR target reticle */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className={`w-56 h-56 sm:w-64 sm:h-64 rounded-3xl border-[3px] transition-all duration-200 relative ${frameAccent}`}
                >
                  <span className="absolute -top-1 -left-1 w-7 h-7 border-t-4 border-l-4 border-white rounded-tl-xl" />
                  <span className="absolute -top-1 -right-1 w-7 h-7 border-t-4 border-r-4 border-white rounded-tr-xl" />
                  <span className="absolute -bottom-1 -left-1 w-7 h-7 border-b-4 border-l-4 border-white rounded-bl-xl" />
                  <span className="absolute -bottom-1 -right-1 w-7 h-7 border-b-4 border-r-4 border-white rounded-br-xl" />
                </div>
              </div>

              {statusKind === 'loading' && (
                <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center text-white gap-2.5 p-6 text-center">
                  <Loader2 size={28} className="animate-spin text-indigo-300" />
                  <p className="text-sm font-semibold">{statusMessage}</p>
                </div>
              )}

              {lastMatchedBanner && statusKind === 'matched' && (
                <div className="absolute bottom-3 left-3 right-3 bg-emerald-600/95 text-white px-4 py-2.5 rounded-xl flex items-center justify-between gap-3 shadow-lg backdrop-blur-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 size={20} className="shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">
                        {lastMatchedBanner.studentName}
                      </div>
                      <div className="text-[11px] text-emerald-100 truncate">
                        {lastMatchedBanner.specName} ·{' '}
                        {lastMatchedBanner.alreadyMarked
                          ? 'Already Present Today'
                          : 'Marked Present via QR'}
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-white/20 text-xs font-mono font-bold shrink-0">
                    QR ID
                  </span>
                </div>
              )}
            </div>

            {/* Live Status Bar */}
            <div
              className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex flex-wrap items-center justify-between gap-2 ${
                statusKind === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : statusKind === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : statusKind === 'matched'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {statusKind === 'error' ? (
                  <ShieldAlert size={15} className="shrink-0" />
                ) : statusKind === 'warning' ? (
                  <AlertTriangle size={15} className="shrink-0" />
                ) : statusKind === 'matched' ? (
                  <CheckCircle2 size={15} className="shrink-0" />
                ) : (
                  <QrCode size={15} className="shrink-0 text-indigo-600" />
                )}
                <span>{statusMessage}</span>
              </div>

              {wrongScopeHint && scanScope === 'class' && (
                <button
                  type="button"
                  onClick={() => {
                    setScanScope('school');
                    setWrongScopeHint(null);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white hover:bg-amber-700 text-[11px] font-bold shrink-0"
                >
                  Switch to Whole School
                </button>
              )}
            </div>
          </div>

          {/* Right: Recent QR Check-Ins Today */}
          <div className="bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users size={15} className="text-indigo-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Checked In ({recentScans.length})
                </h3>
              </div>
              <span className="text-[10px] font-mono text-slate-400">
                {format(new Date(), 'MMM d')}
              </span>
            </div>

            {activeScopeEntries.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 space-y-2 my-auto">
                <QrCode size={26} className="mx-auto text-slate-300" />
                <p className="font-semibold text-slate-700">No Students in Scope</p>
                <p>Add students to this roster to immediately generate their permanent QR codes.</p>
              </div>
            ) : recentScans.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 my-auto">
                Hold a student&apos;s printed QR ID card in front of the camera to automatically log
                attendance.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 overflow-y-auto max-h-[360px]">
                {recentScans.map((scan) => (
                  <div
                    key={scan.id}
                    className="px-4 py-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PortraitAvatar
                        src={scan.photo}
                        name={scan.studentName}
                        size="xs"
                        tone="violet"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {scan.studentName}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {scan.specName} · {scan.timeLabel}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-100 text-indigo-800 shrink-0">
                      QR
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-auto p-3 bg-slate-50 border-t border-slate-100 text-[10px] text-slate-500 leading-relaxed">
              <strong>Tip:</strong> Print permanent student QR cards from the roster toolbar using{' '}
              <strong>Print QR Cards</strong> or tap the QR icon next to any student.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
