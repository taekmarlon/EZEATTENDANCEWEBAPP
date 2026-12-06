import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { format } from 'date-fns';
import QrAttendanceModal from './QrAttendanceModal';
import { ToastProvider } from '../context/ToastContext';
import { DEFAULT_SYSTEM_SETTINGS } from '../services/permissions';
import { buildStudentQrPayload } from '../services/qrAttendance';
import { School, Specialization } from '../types';

const mockUpdateAttendance = vi.fn();
const mockDecodeQrFromVideoFrame = vi.fn();
const mockPlayTone = vi.fn();
const mockEnsureCameraPermission = vi.fn();

vi.mock('../store', () => ({
  useStore: () => ({
    updateAttendance: mockUpdateAttendance,
    systemSettings: DEFAULT_SYSTEM_SETTINGS,
  }),
}));

vi.mock('../utils/cameraPermission', () => ({
  ensureCameraPermission: () => mockEnsureCameraPermission(),
}));

vi.mock('../services/faceRecognition', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/faceRecognition')>();
  return {
    ...actual,
    playCheckinSuccessTone: () => mockPlayTone(),
  };
});

vi.mock('../services/qrAttendance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/qrAttendance')>();
  return {
    ...actual,
    decodeQrFromVideoFrame: (...args: unknown[]) => mockDecodeQrFromVideoFrame(...args),
  };
});

describe('QrAttendanceModal', () => {
  const stopTrack = vi.fn();
  const mockGetUserMedia = vi.fn();

  const pianoStudent = {
    id: 'st-piano-101',
    name: 'Maria Santos',
    rollNo: '001',
    gradeLevel: 'Grade 8',
    gender: 'Female',
    contactNo: '',
    teacherName: 'Ms. Reyes',
    attendance: {},
    evaluations: [],
  };

  const guitarStudent = {
    id: 'st-guitar-202',
    name: 'Carlos Reyes',
    rollNo: '002',
    gradeLevel: 'Grade 9',
    gender: 'Male',
    contactNo: '',
    teacherName: 'Mr. Cruz',
    attendance: {},
    evaluations: [],
  };

  const pianoSpec: Specialization = {
    id: 'sp-piano',
    name: 'Piano',
    students: [pianoStudent],
    rubricCriteria: [],
  };

  const guitarSpec: Specialization = {
    id: 'sp-guitar',
    name: 'Guitar',
    students: [guitarStudent],
    rubricCriteria: [],
  };

  const school: School = {
    id: 'sch-1',
    name: 'EZ Conservatory',
    specializations: [pianoSpec, guitarSpec],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockEnsureCameraPermission.mockResolvedValue({ granted: true });
    mockGetUserMedia.mockResolvedValue({
      getTracks: () => [{ stop: stopTrack }],
    });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: mockGetUserMedia },
    });

    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      configurable: true,
      get: () => 4,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens rear camera by default and automatically logs Present with qr_scan metadata on valid student QR', async () => {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    mockDecodeQrFromVideoFrame
      .mockResolvedValueOnce(buildStudentQrPayload(pianoStudent.id))
      .mockResolvedValue(null);

    render(
      <ToastProvider>
        <QrAttendanceModal isOpen school={school} spec={pianoSpec} onClose={vi.fn()} />
      </ToastProvider>
    );

    await waitFor(
      () => {
        expect(mockUpdateAttendance).toHaveBeenCalledWith(
          'sch-1',
          'sp-piano',
          'st-piano-101',
          todayStr,
          'Present',
          { method: 'qr_scan' }
        );
      },
      { timeout: 2500 }
    );

    expect(mockGetUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        video: expect.objectContaining({
          facingMode: { ideal: 'environment' },
        }),
      })
    );
    expect(mockPlayTone).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Maria Santos').length).toBeGreaterThanOrEqual(1);
  });

  it('alerts when scanning a student from another specialization and allows switching to Whole School Kiosk', async () => {
    mockDecodeQrFromVideoFrame
      .mockResolvedValueOnce(buildStudentQrPayload(guitarStudent.id))
      .mockResolvedValue(null);

    render(
      <ToastProvider>
        <QrAttendanceModal isOpen school={school} spec={pianoSpec} onClose={vi.fn()} />
      </ToastProvider>
    );

    await waitFor(
      () => {
        expect(screen.getByText(/Carlos Reyes belongs to Guitar/i)).toBeInTheDocument();
      },
      { timeout: 2500 }
    );
    expect(mockUpdateAttendance).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Switch to Whole School/i }));
    expect(screen.getByText(/2 students ready/i)).toBeInTheDocument();
  });

  it('rejects unrecognized non-EZ QR codes without updating attendance', async () => {
    mockDecodeQrFromVideoFrame
      .mockResolvedValueOnce('https://unrelated-website.example')
      .mockResolvedValue(null);

    render(
      <ToastProvider>
        <QrAttendanceModal isOpen school={school} spec={pianoSpec} onClose={vi.fn()} />
      </ToastProvider>
    );

    await waitFor(
      () => {
        expect(screen.getByText(/Unrecognized QR code/i)).toBeInTheDocument();
      },
      { timeout: 2500 }
    );
    expect(mockUpdateAttendance).not.toHaveBeenCalled();
  });
});
