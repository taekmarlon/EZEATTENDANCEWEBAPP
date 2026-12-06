import { describe, it, expect } from 'vitest';
import {
  QR_PAYLOAD_PREFIX,
  buildStudentQrPayload,
  formatStudentQrShortCode,
  generateStudentQrDataUrl,
  parseStudentQrPayload,
  resolveQrScanCandidate,
  QrCandidateEntry,
} from './qrAttendance';
import { Student } from '../types';

function makeStudent(id: string, name: string): Student {
  return {
    id,
    name,
    rollNo: '',
    gradeLevel: 'Grade 7',
    gender: 'Female',
    contactNo: '',
    teacherName: 'Coach Marlon',
    attendance: {},
    evaluations: [],
  };
}

describe('qrAttendance permanent student QR encoding, parsing, and matching', () => {
  it('encodes and parses permanent student QR payloads and rejects invalid or external QR strings', () => {
    const id = '9f1c2b3a-4d5e-6f7a-8b9c-0d1e2f3a4b5c';
    const payload = buildStudentQrPayload(id);
    expect(payload).toBe(`${QR_PAYLOAD_PREFIX}${id}`);
    expect(formatStudentQrShortCode(id)).toBe('EZC-9F1C2B3A');

    expect(parseStudentQrPayload(payload)).toEqual({ valid: true, studentId: id });
    expect(parseStudentQrPayload(`  ezc1:${id}  `)).toEqual({ valid: true, studentId: id });

    expect(parseStudentQrPayload('https://example.com')).toEqual({ valid: false, studentId: null });
    expect(parseStudentQrPayload('EZC1:')).toEqual({ valid: false, studentId: null });
    expect(parseStudentQrPayload('EZC1:a b c')).toEqual({ valid: false, studentId: null });
  });

  it('resolves matched students in scope, detects wrong-scope students in the same school, and rejects unknown IDs', () => {
    const pianoEntry: QrCandidateEntry = {
      specId: 'sp-piano',
      specName: 'Piano',
      student: makeStudent('st-piano-001', 'Ana Reyes'),
    };
    const guitarEntry: QrCandidateEntry = {
      specId: 'sp-guitar',
      specName: 'Guitar',
      student: makeStudent('st-guitar-002', 'Ben Cruz'),
    };

    const matched = resolveQrScanCandidate(
      buildStudentQrPayload('st-piano-001'),
      [pianoEntry],
      [pianoEntry, guitarEntry]
    );
    expect(matched).toEqual({ status: 'matched', entry: pianoEntry });

    const wrongScope = resolveQrScanCandidate(
      buildStudentQrPayload('st-guitar-002'),
      [pianoEntry],
      [pianoEntry, guitarEntry]
    );
    expect(wrongScope).toEqual({ status: 'wrong_scope', entry: guitarEntry });

    const wholeSchoolMatched = resolveQrScanCandidate(
      buildStudentQrPayload('st-guitar-002'),
      [pianoEntry, guitarEntry],
      [pianoEntry, guitarEntry]
    );
    expect(wholeSchoolMatched).toEqual({ status: 'matched', entry: guitarEntry });

    const notFound = resolveQrScanCandidate(
      buildStudentQrPayload('st-unknown-999'),
      [pianoEntry],
      [pianoEntry, guitarEntry]
    );
    expect(notFound).toEqual({ status: 'not_found', studentId: 'st-unknown-999' });

    expect(resolveQrScanCandidate('https://random-qr.org', [pianoEntry])).toEqual({
      status: 'invalid_qr',
    });
  });

  it('generates a crisp PNG data URL for a student permanent QR code', async () => {
    const dataUrl = await generateStudentQrDataUrl('st-demo-12345', 200);
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(dataUrl.length).toBeGreaterThan(200);
  });
});
