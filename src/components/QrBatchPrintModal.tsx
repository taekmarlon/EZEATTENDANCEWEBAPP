import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, QrCode, Printer, Download, Loader2 } from 'lucide-react';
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

interface QrBatchPrintModalProps {
  isOpen: boolean;
  school: School;
  spec: Specialization;
  onClose: () => void;
}

interface BatchCardItem {
  specName: string;
  student: Student;
}

export default function QrBatchPrintModal({
  isOpen,
  school,
  spec,
  onClose,
}: QrBatchPrintModalProps) {
  const { systemSettings } = useStore();
  const { showToast } = useToast();

  const [scope, setScope] = useState<'class' | 'school'>('class');
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const primaryColor = systemSettings.primaryColor || '#6d28d9';
  const portalName = systemSettings.portalName || 'EZ Center Portal';

  const cards = useMemo<BatchCardItem[]>(() => {
    if (scope === 'class') {
      return spec.students.map((student) => ({ specName: spec.name, student }));
    }
    const all: BatchCardItem[] = [];
    for (const sp of school.specializations) {
      for (const student of sp.students) {
        all.push({ specName: sp.name, student });
      }
    }
    return all;
  }, [scope, school.specializations, spec]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsLoading(true);
    void Promise.all(
      cards.map(async ({ student }) => {
        const url = await generateStudentQrDataUrl(student.id, 260);
        return [student.id, url] as const;
      })
    )
      .then((entries) => {
        if (cancelled) return;
        const next: Record<string, string> = {};
        for (const [id, url] of entries) {
          next[id] = url;
        }
        setQrMap(next);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, cards]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    document.body.classList.add('qr-print-mode');
    return () => {
      document.body.classList.remove('qr-print-mode');
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handlePrintAll = () => {
    const printed = triggerPrintReport();
    if (!printed) {
      showToast(
        'Direct printing is best on Desktop/Web browser. Tap the Download icon on any card to save or share on Android.',
        'info'
      );
    }
  };

  const handleDownloadSingle = async (item: BatchCardItem) => {
    if (exportingId) return;
    setExportingId(item.student.id);
    try {
      const cardUrl = await renderStudentQrCardDataUrl({
        student: item.student,
        schoolName: school.name,
        schoolLogo: school.logo,
        specName: item.specName,
        portalName,
        primaryColor,
      });
      await downloadDataUrlFile(`${item.student.name}_${item.specName}_QR_ID.png`, cardUrl);
      showToast(`Exported QR ID card for ${item.student.name}.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to export student QR card.',
        'error'
      );
    } finally {
      setExportingId(null);
    }
  };

  const renderGrid = (forPrint: boolean) => (
    <div
      className={
        forPrint
          ? 'grid grid-cols-2 gap-4'
          : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'
      }
    >
      {cards.map((item) => {
        const { student, specName } = item;
        const qrSrc = qrMap[student.id];
        return (
          <div
            key={student.id}
            className={`bg-white rounded-xl border-2 border-dashed border-slate-300 overflow-hidden flex flex-col print-break-avoid ${
              forPrint ? 'shadow-none' : 'shadow-xs'
            }`}
          >
            <div
              className="px-3.5 py-2.5 text-white flex items-center justify-between gap-2"
              style={{ backgroundColor: primaryColor }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {school.logo && (
                  <img
                    src={school.logo}
                    alt={school.name}
                    className="w-7 h-7 rounded-lg bg-white object-cover p-0.5 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-[9px] uppercase tracking-wider text-white/80 truncate">
                    {portalName}
                  </div>
                  <div className="text-xs font-extrabold truncate">{school.name}</div>
                </div>
              </div>
              {!forPrint && (
                <button
                  type="button"
                  title={`Download PNG card for ${student.name}`}
                  disabled={exportingId === student.id}
                  onClick={() => void handleDownloadSingle(item)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors shrink-0 disabled:opacity-50"
                >
                  {exportingId === student.id ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Download size={13} />
                  )}
                </button>
              )}
            </div>

            <div className="p-3.5 flex flex-col items-center text-center gap-2.5 flex-1">
              <div className="flex items-center gap-2.5 w-full text-left">
                <PortraitAvatar src={student.photo} name={student.name} size="sm" tone="violet" />
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 truncate">
                    {student.name}
                  </div>
                  <div className="text-[10px] font-bold text-violet-700 truncate">{specName}</div>
                  {(student.gradeLevel || student.rollNo) && (
                    <div className="text-[10px] text-slate-500 truncate">
                      {[student.gradeLevel, student.rollNo ? `ID: ${student.rollNo}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-2 bg-white border border-slate-200 rounded-xl">
                {qrSrc ? (
                  <img
                    src={qrSrc}
                    alt={`QR code for ${student.name}`}
                    className="w-36 h-36 object-contain"
                  />
                ) : (
                  <div className="w-36 h-36 flex items-center justify-center text-slate-300">
                    <Loader2 size={20} className="animate-spin" />
                  </div>
                )}
              </div>

              <div className="font-mono text-[10px] font-bold tracking-wider text-slate-700">
                {formatStudentQrShortCode(student.id)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      <div
        className="no-print fixed inset-0 z-[65] flex items-center justify-center p-2 sm:p-5 bg-slate-950/70 backdrop-blur-xs"
        onClick={onClose}
      >
        <div
          className="bg-white w-full max-w-5xl rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col h-[92dvh] sm:max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-5 py-3.5 bg-gradient-to-r from-violet-700 via-violet-600 to-indigo-600 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                <QrCode size={18} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold truncate">
                  Printable Student QR ID Cards
                </h2>
                <p className="text-[11px] text-violet-100 truncate">
                  {school.name} · {scope === 'class' ? spec.name : 'All Specializations'} ·{' '}
                  {cards.length} permanent card{cards.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="inline-flex rounded-lg bg-white/15 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setScope('class')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    scope === 'class' ? 'bg-white text-violet-700' : 'text-white/90 hover:text-white'
                  }`}
                >
                  This Class ({spec.students.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScope('school')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    scope === 'school'
                      ? 'bg-white text-violet-700'
                      : 'text-white/90 hover:text-white'
                  }`}
                >
                  Whole School
                </button>
              </div>

              <button
                type="button"
                disabled={cards.length === 0 || isLoading}
                onClick={handlePrintAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors disabled:opacity-50"
              >
                <Printer size={14} />
                <span>Print Sheet</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close batch QR print modal"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-rose-500/80 text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 overflow-y-auto flex-1 bg-slate-100/70">
            {cards.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-500">
                No students enrolled in this scope yet. Add students first to generate QR cards.
              </div>
            ) : (
              renderGrid(false)
            )}
          </div>
        </div>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <div className="qr-print-portal">
            <div className="mb-4 pb-2 border-b border-slate-300 flex items-center justify-between text-xs text-slate-600">
              <strong>
                {school.name} — {scope === 'class' ? spec.name : 'All Specializations'} QR ID Cards
              </strong>
              <span>{cards.length} students · Permanent QR Attendance IDs</span>
            </div>
            {renderGrid(true)}
          </div>,
          document.body
        )}
    </>
  );
}
