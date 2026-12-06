import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Student } from '../types';

export const QR_PAYLOAD_PREFIX = 'EZC1:';

export interface QrCandidateEntry {
  specId: string;
  specName: string;
  student: Student;
}

export type QrMatchResolution =
  | { status: 'matched'; entry: QrCandidateEntry }
  | { status: 'wrong_scope'; entry: QrCandidateEntry }
  | { status: 'not_found'; studentId: string }
  | { status: 'invalid_qr' };

/**
 * Builds the permanent, immutable QR payload tied to a student's UUID.
 * Editing a student's name, grade, photo, or contact details never invalidates printed cards.
 */
export function buildStudentQrPayload(studentId: string): string {
  const clean = studentId.trim();
  if (!clean) {
    throw new Error('Student ID is required to generate a permanent QR code.');
  }
  return `${QR_PAYLOAD_PREFIX}${clean}`;
}

/**
 * Compact human-readable code printed beneath the QR image for manual lookup/verification.
 */
export function formatStudentQrShortCode(studentId: string): string {
  const compact = studentId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const tail = compact.slice(0, 8) || 'STUDENT';
  return `EZC-${tail}`;
}

/**
 * Strictly validates an EZ Center Portal QR payload (`EZC1:<student-id>`).
 */
export function parseStudentQrPayload(raw: string): { valid: boolean; studentId: string | null } {
  if (typeof raw !== 'string') return { valid: false, studentId: null };
  const trimmed = raw.trim();
  if (!trimmed.toUpperCase().startsWith(QR_PAYLOAD_PREFIX)) {
    return { valid: false, studentId: null };
  }
  const studentId = trimmed.slice(QR_PAYLOAD_PREFIX.length).trim();
  if (studentId.length < 3 || studentId.length > 128 || /\s/.test(studentId)) {
    return { valid: false, studentId: null };
  }
  return { valid: true, studentId };
}

/**
 * Resolves a scanned QR string against the active scope (current class or whole school).
 */
export function resolveQrScanCandidate(
  rawText: string,
  activeScopeEntries: QrCandidateEntry[],
  allSchoolEntries: QrCandidateEntry[] = activeScopeEntries
): QrMatchResolution {
  const parsed = parseStudentQrPayload(rawText);
  if (!parsed.valid || !parsed.studentId) {
    return { status: 'invalid_qr' };
  }

  const targetId = parsed.studentId;
  const inScope = activeScopeEntries.find((e) => e.student.id === targetId);
  if (inScope) {
    return { status: 'matched', entry: inScope };
  }

  const inSchool = allSchoolEntries.find((e) => e.student.id === targetId);
  if (inSchool) {
    return { status: 'wrong_scope', entry: inSchool };
  }

  return { status: 'not_found', studentId: targetId };
}

/**
 * Generates a crisp high-contrast PNG Data URL for a student's permanent QR code.
 */
export async function generateStudentQrDataUrl(studentId: string, width = 320): Promise<string> {
  const payload = buildStudentQrPayload(studentId);
  return QRCode.toDataURL(payload, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export interface StudentQrCardRenderOptions {
  student: Student;
  schoolName: string;
  schoolLogo?: string;
  specName: string;
  portalName?: string;
  primaryColor?: string;
}

/**
 * Renders a crisp 600x840 printable PNG Student QR ID Card suitable for PNG download,
 * Android native Share/Print, or laminating.
 */
export async function renderStudentQrCardDataUrl(
  opts: StudentQrCardRenderOptions
): Promise<string> {
  const { student, schoolName, schoolLogo, specName, portalName = 'EZ Center Portal', primaryColor = '#6d28d9' } = opts;
  const W = 600;
  const H = 840;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create canvas context to render QR ID card.');
  }

  // White card base with rounded border
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  drawRoundedRect(ctx, 16, 16, W - 32, H - 32, 28);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();
  ctx.clip();

  // Header band
  ctx.fillStyle = primaryColor;
  ctx.fillRect(16, 16, W - 32, 146);

  // Subtle decorative highlight
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(W - 60, 40, 95, 0, Math.PI * 2);
  ctx.fill();

  const [qrDataUrl, schoolLogoImg, studentPhotoImg] = await Promise.all([
    generateStudentQrDataUrl(student.id, 340),
    schoolLogo ? loadCanvasImage(schoolLogo) : Promise.resolve(null),
    student.photo ? loadCanvasImage(student.photo) : Promise.resolve(null),
  ]);
  const qrImg = await loadCanvasImage(qrDataUrl);

  // School logo & name in header
  let headerTextX = 48;
  if (schoolLogoImg) {
    ctx.save();
    drawRoundedRect(ctx, 44, 46, 72, 72, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.clip();
    ctx.drawImage(schoolLogoImg, 44, 46, 72, 72);
    ctx.restore();
    headerTextX = 132;
  }

  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, portalName.toUpperCase(), W - headerTextX - 44), headerTextX, 72);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, schoolName, W - headerTextX - 44), headerTextX, 106);

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = '600 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('PERMANENT ATTENDANCE QR ID', headerTextX, 134);

  // Student photo + identity section
  const avatarX = 48;
  const avatarY = 192;
  const avatarSize = 104;
  ctx.save();
  drawRoundedRect(ctx, avatarX, avatarY, avatarSize, avatarSize, 22);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();
  ctx.clip();
  if (studentPhotoImg) {
    ctx.drawImage(studentPhotoImg, avatarX, avatarY, avatarSize, avatarSize);
  } else {
    const initials = student.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
    ctx.fillStyle = '#475569';
    ctx.font = '800 36px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials || 'ST', avatarX + avatarSize / 2, avatarY + avatarSize / 2 + 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  const infoX = 172;
  const maxInfoW = W - infoX - 44;
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, student.name, maxInfoW), infoX, 228);

  // Specialization pill
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  const specLabel = truncateText(ctx, specName, maxInfoW - 24);
  const pillW = Math.min(maxInfoW, ctx.measureText(specLabel).width + 26);
  drawRoundedRect(ctx, infoX, 244, pillW, 32, 16);
  ctx.fillStyle = '#ede9fe';
  ctx.fill();
  ctx.fillStyle = '#5b21b6';
  ctx.fillText(specLabel, infoX + 13, 266);

  // Secondary metadata line (Grade & Roll No)
  const metaParts = [student.gradeLevel, student.rollNo ? `ID: ${student.rollNo}` : ''].filter(Boolean);
  if (metaParts.length > 0) {
    ctx.fillStyle = '#475569';
    ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, metaParts.join('  ·  '), maxInfoW), infoX, 300);
  }

  // Divider
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(48, 326);
  ctx.lineTo(W - 48, 326);
  ctx.stroke();

  // QR Container Box
  const qrBoxSize = 376;
  const qrBoxX = (W - qrBoxSize) / 2;
  const qrBoxY = 352;
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  if (qrImg) {
    ctx.drawImage(qrImg, qrBoxX + 18, qrBoxY + 18, qrBoxSize - 36, qrBoxSize - 36);
  }

  // Footer permanent code + scan instructions
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 22px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(formatStudentQrShortCode(student.id), W / 2, 768);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Scan at EZ Center Portal kiosk to record attendance', W / 2, 798);

  ctx.restore();
  return canvas.toDataURL('image/png');
}

export function decodeQrFromCanvasImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number
): string | null {
  if (!data || width <= 0 || height <= 0) return null;
  const result = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  return result?.data ? result.data : null;
}

interface NativeBarcodeDetectorLike {
  detect: (source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap) => Promise<Array<{ rawValue?: string }>>;
}

let nativeDetectorInstance: NativeBarcodeDetectorLike | null | undefined;

function getNativeQrDetector(): NativeBarcodeDetectorLike | null {
  if (nativeDetectorInstance !== undefined) return nativeDetectorInstance;
  if (typeof window === 'undefined') {
    nativeDetectorInstance = null;
    return null;
  }
  const Ctor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => NativeBarcodeDetectorLike })
    .BarcodeDetector;
  if (!Ctor) {
    nativeDetectorInstance = null;
    return null;
  }
  try {
    nativeDetectorInstance = new Ctor({ formats: ['qr_code'] });
  } catch {
    nativeDetectorInstance = null;
  }
  return nativeDetectorInstance;
}

/**
 * Decodes one QR code from a live `<video>` frame.
 * Prefers hardware-accelerated `BarcodeDetector` when supported and seamlessly falls back to `jsQR`.
 */
export async function decodeQrFromVideoFrame(
  videoEl: HTMLVideoElement,
  scratchCanvas: HTMLCanvasElement
): Promise<string | null> {
  if (videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
    return null;
  }

  const nativeDetector = getNativeQrDetector();
  if (nativeDetector) {
    try {
      const codes = await nativeDetector.detect(videoEl);
      const raw = codes.find((c) => typeof c.rawValue === 'string' && c.rawValue.trim().length > 0)?.rawValue;
      if (raw) return raw;
    } catch {
      // Fall through cleanly to jsQR canvas decode
    }
  }

  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  const maxDim = 720;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const dw = Math.max(1, Math.round(vw * scale));
  const dh = Math.max(1, Math.round(vh * scale));

  if (scratchCanvas.width !== dw) scratchCanvas.width = dw;
  if (scratchCanvas.height !== dh) scratchCanvas.height = dh;

  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(videoEl, 0, 0, dw, dh);
  const imageData = ctx.getImageData(0, 0, dw, dh);
  return decodeQrFromCanvasImageData(imageData.data, dw, dh);
}

/**
 * Decodes a QR code from an uploaded/selected image file (desktop/camera-less fallback).
 */
export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadCanvasImage(objectUrl);
    if (!img) return null;
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    return decodeQrFromCanvasImageData(imageData.data, w, h);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
