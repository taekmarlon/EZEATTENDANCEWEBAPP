import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import StudentQrCardModal from './StudentQrCardModal';
import { ToastProvider } from '../context/ToastContext';
import { DEFAULT_SYSTEM_SETTINGS } from '../services/permissions';
import { School, Specialization, Student } from '../types';

const mockDownloadDataUrlFile = vi.fn();
const mockTriggerPrintReport = vi.fn();

vi.mock('../store', () => ({
  useStore: () => ({
    systemSettings: DEFAULT_SYSTEM_SETTINGS,
  }),
}));

vi.mock('../utils/export', () => ({
  downloadDataUrlFile: (...args: unknown[]) => mockDownloadDataUrlFile(...args),
  triggerPrintReport: () => mockTriggerPrintReport(),
}));

vi.mock('../services/qrAttendance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/qrAttendance')>();
  return {
    ...actual,
    generateStudentQrDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,QUFB'),
    renderStudentQrCardDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,QkJC'),
  };
});

describe('StudentQrCardModal', () => {
  const student: Student = {
    id: '9f1c2b3a-4d5e-6f7a-8b9c-0d1e2f3a4b5c',
    name: 'Maria Santos',
    rollNo: 'EZ-001',
    gradeLevel: 'Grade 8',
    gender: 'Female',
    contactNo: '',
    teacherName: 'Ms. Reyes',
    attendance: {},
    evaluations: [],
  };

  const spec: Specialization = {
    id: 'sp-piano',
    name: 'Piano',
    students: [student],
    rubricCriteria: [],
  };

  const school: School = {
    id: 'sch-1',
    name: 'EZ Conservatory',
    specializations: [spec],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockTriggerPrintReport.mockReturnValue(true);
    mockDownloadDataUrlFile.mockResolvedValue(undefined);
  });

  it('displays the student permanent QR card and supports downloading PNG and printing', async () => {
    render(
      <ToastProvider>
        <StudentQrCardModal
          isOpen
          school={school}
          spec={spec}
          student={student}
          onClose={vi.fn()}
        />
      </ToastProvider>
    );

    expect(screen.getByText(/Permanent Student QR Card/i)).toBeInTheDocument();
    expect(screen.getAllByText('Maria Santos').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('EZC-9F1C2B3A').length).toBeGreaterThanOrEqual(1);

    await waitFor(() => {
      expect(screen.getAllByAltText(/Permanent QR code for Maria Santos/i).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /Download \/ Share PNG/i }));
    await waitFor(() => {
      expect(mockDownloadDataUrlFile).toHaveBeenCalledWith(
        'Maria Santos_Piano_QR_ID.png',
        'data:image/png;base64,QkJC'
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Print QR Card/i }));
    expect(mockTriggerPrintReport).toHaveBeenCalledTimes(1);
  });
});
