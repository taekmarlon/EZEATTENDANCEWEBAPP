import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, QrCode, Printer, Download, Loader2, Share2 } from 'lucide-react';
import { School, Specialization, Student } from '../types';
import { useStore } from '../store';
import { useToast } from '../context/ToastContext';
import {
  formatStudentQrShortCode,
  generateStudentQrDataUrl,
  renderStudentQrCardDataUrl,
} from '../services/qrAttendance';
import { downloadDataUrlFile, triggerPrintReport } from '../utils/export';
import { PortraitAvatar } from './Avatar';

interface StudentQrCardModalProps {
  isOpen: boolean;
  school: School;
  spec: Specialization;
  student: Student | null;
  onClose: () => void;
}

export default function StudentQrCardModal({
  isOpen,
  school,
  spec,
  student,
  onClose,
}: StudentQrCardModalProps) {
  const { systemSettings } = useStore();
  const { showToast } = useToast();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isExporting, setIsExporting] = useState(false);

  const primaryColor = systemSettings.primaryColor || '#6d28d9';
  const portalName = systemSettings.portalName || 'EZ Center Portal';

  useEffect(() => {
    if (!isOpen || !student) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    void generateStudentQrDataUrl(student.id, 340)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, student]);

  useEffect(() => {
    if (!isOpen || !student || typeof document === 'undefined') return;
    document.body.classList.add('qr-print-mode');
    return () => {
      document.body.classList.remove('qr-print-mode');
    };
  }, [isOpen, student]);

  if (!isOpen || !student) return null;

  const shortCode = formatStudentQrShortCode(student.id);

  const handleDownloadCard = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const cardUrl = await renderStudentQrCardDataUrl({
        student,
        schoolName: school.name,
        schoolLogo: school.logo,
        specName: spec.name,
        portalName,
        primaryColor,
      });
      const safeName = `${student.name}_${spec.name}_QR_ID.png`;
      await downloadDataUrlFile(safeName, cardUrl);
      showToast(`Saved QR ID card for ${student.name}.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not export QR ID card image.',
        'error'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintCard = async () => {
    const printed = triggerPrintReport();
    if (!printed) {
      // On Android APK WebView where window.print() is unavailable, export/share PNG for printing
      await handleDownloadCard();
    }
  };

  const renderCardBody = (isPrintCopy = false) => (
    <div
      className={`bg-white rounded-2xl border-2 border-slate-200 overflow-hidden ${
        isPrintCopy ? 'w-[340px] mx-auto border-slate-300 shadow-none print-break-avoid' : 'shadow-md'
      }`}
    >
      <div
        className="px-5 py-4 text-white flex items-center gap-3"
        style={{ backgroundColor: primaryColor }}
      >
        {school.logo && (
          <img
            src={school.logo}
            alt={school.name}
            className="w-11 h-11 rounded-xl bg-white object-cover p-0.5 shrink-0"
          />
        )}
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-white/80 truncate">
            {portalName}
          </div>
          <div className="text-sm font-extrabold truncate">{school.name}</div>
          <div className="text-[10px] font-semibold text-white/90 tracking-wide">
            PERMANENT ATTENDANCE QR ID
          </div>
        </div>
      </div>

      <div className="p-5 space-y-4">
        <div className="flex items-center gap-3.5">
          <PortraitAvatar src={student.photo} name={student.name} size="lg" tone="violet" />
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-slate-900 leading-tight truncate">
              {student.name}
            </h3>
            <span className="inline-flex mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-violet-100 text-violet-800">
              {spec.name}
            </span>
            {(student.gradeLevel || student.rollNo) && (
              <div className="text-xs text-slate-500 mt-1 truncate">
                {[student.gradeLevel, student.rollNo ? `ID: ${student.rollNo}` : '']
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4 flex flex-col items-center">
          <div className="p-3 bg-white border-2 border-slate-200 rounded-2xl">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Permanent QR code for ${student.name}`}
                className="w-52 h-52 object-contain"
              />
            ) : (
              <div className="w-52 h-52 flex items-center justify-center text-slate-400">
                <Loader2 size={24} className="animate-spin" />
              </div>
            )}
          </div>
          <div className="mt-3 font-mono text-xs font-bold tracking-wider text-slate-800">
            {shortCode}
          </div>
          <p className="text-[11px] text-slate-500 text-center mt-0.5">
            Scan at EZ Center Portal kiosk to record attendance automatically.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div
        className="no-print fixed inset-0 z-[65] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
        onClick={onClose}
      >
        <div
          className="bg-white w-full max-w-md rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                <QrCode size={16} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 truncate">
                  Permanent Student QR Card
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  Never expires — safe to print &amp; laminate
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close QR card modal"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-5 overflow-y-auto bg-slate-100/70">{renderCardBody(false)}</div>

          <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={!qrDataUrl || isExporting}
              onClick={() => void handleDownloadCard()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold disabled:opacity-50 transition-colors"
            >
              {isExporting ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <>
                  <Download size={14} className="hidden sm:inline" />
                  <Share2 size={14} className="sm:hidden" />
                </>
              )}
              <span>Download / Share PNG</span>
            </button>
            <button
              type="button"
              disabled={!qrDataUrl || isExporting}
              onClick={() => void handlePrintCard()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 text-white hover:bg-violet-700 text-xs font-semibold shadow-xs disabled:opacity-50 transition-colors"
            >
              <Printer size={14} />
              <span>Print QR Card</span>
            </button>
          </div>
        </div>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <div className="qr-print-portal py-6">{renderCardBody(true)}</div>,
          document.body
        )}
    </>
  );
}
