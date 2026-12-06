import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockFunctionsInvoke = vi.fn();
const mockEphemeralSignUp = vi.fn();
const mockProfileUpdate = vi.fn();
const mockAssignmentsSelect = vi.fn();
const mockAssignmentsDelete = vi.fn();
const mockAssignmentsDeleteIn = vi.fn();
const mockAssignmentsInsert = vi.fn();
const mockAuditInsert = vi.fn();
const mockSchoolsInsert = vi.fn();
const mockSpecsSelect = vi.fn();
const mockSpecsInsert = vi.fn();
const mockSpecsUpdate = vi.fn();
const mockStudentsUpdate = vi.fn();
const mockAttendanceUpsert = vi.fn();

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  requireSupabase: () => ({
    functions: {
      invoke: (...args: unknown[]) => mockFunctionsInvoke(...args),
    },
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          update: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: () => mockProfileUpdate(),
              }),
            }),
          }),
        };
      }
      if (table === 'schools') {
        return {
          insert: (...args: unknown[]) => mockSchoolsInsert(...args),
        };
      }
      if (table === 'specializations') {
        return {
          select: () => ({
            eq: () => mockSpecsSelect(),
          }),
          insert: (...args: unknown[]) => mockSpecsInsert(...args),
          update: (...args: unknown[]) => ({
            eq: () => mockSpecsUpdate(...args),
          }),
        };
      }
      if (table === 'students') {
        return {
          update: (...args: unknown[]) => ({
            eq: () => mockStudentsUpdate(...args),
          }),
        };
      }
      if (table === 'attendance_logs') {
        return {
          upsert: (...args: unknown[]) => mockAttendanceUpsert(...args),
        };
      }
      if (table === 'teacher_school_assignments') {
        return {
          select: () => ({
            eq: () => mockAssignmentsSelect(),
          }),
          delete: () => ({
            eq: () => ({
              in: (...args: unknown[]) => mockAssignmentsDeleteIn(...args),
              then: (resolve: (v: unknown) => void) => Promise.resolve(mockAssignmentsDelete()).then(resolve),
            }),
          }),
          insert: (...args: unknown[]) => mockAssignmentsInsert(...args),
        };
      }
      if (table === 'audit_logs') {
        return {
          insert: (...args: unknown[]) => mockAuditInsert(...args),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  }),
  createEphemeralAuthClient: () => ({
    auth: {
      signUp: (...args: unknown[]) => mockEphemeralSignUp(...args),
    },
  }),
}));

import {
  assembleWorkspaceSchools,
  dbAdminDeleteUser,
  dbAdminResetUserPassword,
  dbAssignSpecializationTeachers,
  dbCreateManagedUser,
  dbImportSchools,
  dbSetAttendance,
  dbUpdateStudentFaceDescriptors,
} from './supabaseDb';

describe('supabaseDb workspace assembler', () => {
  it('assembles relational Supabase rows into normalized School -> Specialization -> Student trees', () => {
    const assembled = assembleWorkspaceSchools({
      schools: [{ id: 'sch-1', name: 'Lincoln High', logo_url: 'https://cdn/logo.jpg' }],
      specializations: [
        {
          id: 'sp-1',
          school_id: 'sch-1',
          name: 'STEM',
          teacher_name: 'Ms. Cruz',
          teacher_photo_url: null,
        },
      ],
      criteria: [
        { id: 'c-1', school_id: 'sch-1', specialization_id: 'sp-1', name: 'Logic', sort_order: 0 },
      ],
      students: [
        {
          id: 'st-1',
          school_id: 'sch-1',
          specialization_id: 'sp-1',
          name: 'Maria Santos',
          roll_no: '001',
          grade_level: 'Grade 10',
          gender: 'Female',
          contact_no: '0917',
          teacher_name: 'Ms. Cruz',
          photo_url: 'https://cdn/stu.jpg',
          teacher_photo_url: null,
          custom_fields: { section: 'Einstein' },
        },
      ],
      attendance: [
        { student_id: 'st-1', attendance_date: '2026-11-22', status: 'Present' },
      ],
      evaluations: [
        { id: 'ev-1', student_id: 'st-1', eval_date: '2026-11-22' },
      ],
      scores: [
        { evaluation_id: 'ev-1', criterion_id: 'c-1', score: 5 },
      ],
    });

    expect(assembled).toHaveLength(1);
    expect(assembled[0].logo).toBe('https://cdn/logo.jpg');
    expect(assembled[0].specializations[0].rubricCriteria[0].name).toBe('Logic');
    const st = assembled[0].specializations[0].students[0];
    expect(st.attendance['2026-11-22']).toBe('Present');
    expect(st.evaluations[0].scores['c-1']).toBe(5);
    expect(st.customFields?.section).toBe('Einstein');
  });
});

describe('dbCreateManagedUser admin provisioning', () => {
  const adminActor = {
    id: 'admin-1',
    email: 'taekmarlon@gmail.com',
    fullName: 'Marlon Manalili',
    role: 'admin' as const,
    isActive: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockProfileUpdate.mockResolvedValue({ data: { id: 'teacher-new' }, error: null });
    mockAssignmentsDelete.mockResolvedValue({ error: null });
    mockAssignmentsInsert.mockResolvedValue({ error: null });
    mockAuditInsert.mockResolvedValue({ error: null });
  });

  it('falls back to non-persistent auth.signUp + admin RLS update when admin-users Edge Function is not deployed', async () => {
    mockFunctionsInvoke.mockResolvedValue({
      data: null,
      error: {
        name: 'FunctionsFetchError',
        message: 'Failed to send a request to the Edge Function',
      },
    });
    mockEphemeralSignUp.mockResolvedValue({
      data: {
        user: { id: 'teacher-new', email: 'rachellemanalili@gmail.com', identities: [{ id: 'id-1' }] },
        session: { access_token: 'tok' },
      },
      error: null,
    });

    const result = await dbCreateManagedUser(
      {
        email: 'rachellemanalili@gmail.com',
        password: 'password123',
        fullName: 'Rachelle Manalili',
        role: 'teacher',
        assignments: [{ schoolId: 'sch-1', specializationId: 'sp-1' }],
      },
      adminActor
    );

    expect(mockEphemeralSignUp).toHaveBeenCalledWith({
      email: 'rachellemanalili@gmail.com',
      password: 'password123',
      options: { data: { full_name: 'Rachelle Manalili' } },
    });
    expect(mockAssignmentsInsert).toHaveBeenCalledWith([
      {
        teacher_id: 'teacher-new',
        school_id: 'sch-1',
        specialization_id: 'sp-1',
        assigned_by: 'admin-1',
      },
    ]);
    expect(result).toEqual({ userId: 'teacher-new', needsEmailConfirmation: false });
  });

  it('does not invoke signUp fallback when a deployed Edge Function returns a real validation error', async () => {
    mockFunctionsInvoke.mockResolvedValue({
      data: null,
      error: {
        name: 'FunctionsHttpError',
        message: 'Edge Function returned a non-2xx status code',
        context: {
          status: 400,
          json: async () => ({ error: 'Email already registered' }),
        },
      },
    });

    await expect(
      dbCreateManagedUser({
        email: 'dup@school.edu',
        password: 'password123',
        fullName: 'Duplicate User',
        role: 'teacher',
        assignments: [],
      })
    ).rejects.toThrow(/Email already registered/i);
    expect(mockEphemeralSignUp).not.toHaveBeenCalled();
  });

  it('rejects empty identities array in fallback signUp so existing users are never overwritten', async () => {
    mockFunctionsInvoke.mockResolvedValue({
      data: null,
      error: {
        name: 'FunctionsFetchError',
        message: 'Failed to send a request to the Edge Function',
      },
    });
    mockEphemeralSignUp.mockResolvedValue({
      data: {
        user: { id: 'existing-1', email: 'existing@school.edu', identities: [] },
        session: null,
      },
      error: null,
    });

    await expect(
      dbCreateManagedUser({
        email: 'existing@school.edu',
        password: 'password123',
        fullName: 'Existing User',
        role: 'teacher',
        assignments: [],
      })
    ).rejects.toThrow(/already exists/i);
    expect(mockProfileUpdate).not.toHaveBeenCalled();
  });

  it('enforces max 2 co-teachers per specialization and diffs assignments cleanly', async () => {
    await expect(
      dbAssignSpecializationTeachers(adminActor, 'sch-1', 'sp-1', ['t-1', 't-2', 't-3'])
    ).rejects.toThrow(/at most 2 co-teachers/i);

    mockAssignmentsSelect.mockResolvedValue({
      data: [{ teacher_id: 't-old' }, { teacher_id: 't-1' }],
      error: null,
    });
    mockAssignmentsDeleteIn.mockResolvedValue({ error: null });

    await dbAssignSpecializationTeachers(adminActor, 'sch-1', 'sp-1', ['t-1', 't-2']);

    expect(mockAssignmentsDeleteIn).toHaveBeenCalledWith('teacher_id', ['t-old']);
    expect(mockAssignmentsInsert).toHaveBeenCalledWith([
      {
        teacher_id: 't-2',
        school_id: 'sch-1',
        specialization_id: 'sp-1',
        assigned_by: 'admin-1',
      },
    ]);
  });

  it('invokes admin-users Edge Function for Admin password reset and prevents self-delete', async () => {
    mockFunctionsInvoke.mockResolvedValue({ data: { ok: true }, error: null });

    await dbAdminResetUserPassword('t-1', 'NewSecure123');
    expect(mockFunctionsInvoke).toHaveBeenCalledWith('admin-users', {
      body: { action: 'reset_password', userId: 't-1', password: 'NewSecure123' },
    });

    await expect(dbAdminDeleteUser(adminActor, 'admin-1')).rejects.toThrow(
      /cannot delete your own/i
    );
  });

  it('reuses trigger-seeded specializations during dbImportSchools without inserting duplicates', async () => {
    mockSchoolsInsert.mockResolvedValue({ error: null });
    mockSpecsSelect.mockResolvedValue({
      data: [{ id: 'seeded-guitar-uuid', name: 'GUITAR' }],
      error: null,
    });
    mockSpecsInsert.mockResolvedValue({ error: null });
    mockSpecsUpdate.mockResolvedValue({ error: null });

    await dbImportSchools(adminActor, [
      {
        id: 'sch-import-1',
        name: 'East Campus',
        specializations: [
          {
            id: 'legacy-guitar-id',
            name: 'Guitar',
            teacherName: 'Mr. Reyes',
            rubricCriteria: [],
            students: [],
          },
          {
            id: 'custom-coding-id',
            name: 'Coding',
            teacherName: '',
            rubricCriteria: [],
            students: [],
          },
        ],
      },
    ]);

    expect(mockSpecsUpdate).toHaveBeenCalledTimes(1);
    expect(mockSpecsInsert).toHaveBeenCalledTimes(1);
    expect(mockSpecsInsert).toHaveBeenCalledWith({
      id: 'custom-coding-id',
      school_id: 'sch-import-1',
      name: 'Coding',
      teacher_name: '',
    });
  });

  it('assembles face_descriptors and attendance verification_method/match_confidence metadata', () => {
    const sampleVec = new Array(1024).fill(0.15);
    const assembled = assembleWorkspaceSchools({
      schools: [{ id: 'sch-1', name: 'Lincoln High', logo_url: null }],
      specializations: [
        {
          id: 'sp-1',
          school_id: 'sch-1',
          name: 'Piano',
          teacher_name: 'Ms. Cruz',
          teacher_photo_url: null,
        },
      ],
      criteria: [],
      students: [
        {
          id: 'st-1',
          school_id: 'sch-1',
          specialization_id: 'sp-1',
          name: 'Maria Santos',
          roll_no: '',
          grade_level: 'Grade 10',
          gender: 'Female',
          contact_no: '',
          teacher_name: 'Ms. Cruz',
          photo_url: null,
          teacher_photo_url: null,
          face_descriptors: [sampleVec],
          face_enrolled_at: '2026-11-25T10:00:00.000Z',
          custom_fields: {},
        },
      ],
      attendance: [
        {
          student_id: 'st-1',
          attendance_date: '2026-11-25',
          status: 'Present',
          verification_method: 'face_kiosk',
          match_confidence: 0.91,
        },
      ],
      evaluations: [],
      scores: [],
    });

    const st = assembled[0].specializations[0].students[0];
    expect(st.faceDescriptors).toEqual([sampleVec]);
    expect(st.faceEnrolledAt).toBe('2026-11-25T10:00:00.000Z');
    expect(st.attendance['2026-11-25']).toBe('Present');
    expect(st.attendanceMeta?.['2026-11-25']).toEqual({
      method: 'face_kiosk',
      confidence: 0.91,
    });
  });

  it('persists face_kiosk attendance metadata, falls back cleanly on pre-008 schemas, and enrolls face descriptors', async () => {
    mockAttendanceUpsert.mockResolvedValue({ error: null });
    mockStudentsUpdate.mockResolvedValue({ error: null });

    await dbSetAttendance(adminActor, 'sch-1', 'st-1', '2026-11-25', 'Present', {
      method: 'face_kiosk',
      confidence: 0.91234,
    });

    expect(mockAttendanceUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        student_id: 'st-1',
        school_id: 'sch-1',
        attendance_date: '2026-11-25',
        status: 'Present',
        verification_method: 'face_kiosk',
        match_confidence: 0.9123,
      }),
      { onConflict: 'student_id,attendance_date' }
    );

    mockAttendanceUpsert
      .mockResolvedValueOnce({
        error: { message: 'column "verification_method" of relation "attendance_logs" does not exist' },
      })
      .mockResolvedValueOnce({ error: null });

    await dbSetAttendance(adminActor, 'sch-1', 'st-1', '2026-11-25', 'Present', {
      method: 'face_kiosk',
      confidence: 0.88,
    });

    expect(mockAttendanceUpsert).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ verification_method: 'face_kiosk' }),
      { onConflict: 'student_id,attendance_date' }
    );

    const descriptors = [new Array(1024).fill(0.25)];
    await dbUpdateStudentFaceDescriptors(adminActor, 'sch-1', 'st-1', descriptors);

    expect(mockStudentsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        face_descriptors: descriptors,
        face_enrolled_at: expect.any(String),
      })
    );
    expect(mockAuditInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ENROLL_STUDENT_FACE',
        entity_id: 'st-1',
        metadata: { sampleCount: 1 },
      })
    );
  });

  it('persists qr_scan attendance metadata and falls back cleanly if migration 009 check constraint is not applied yet', async () => {
    mockAttendanceUpsert.mockResolvedValue({ error: null });

    await dbSetAttendance(adminActor, 'sch-1', 'st-1', '2026-12-06', 'Present', {
      method: 'qr_scan',
    });

    expect(mockAttendanceUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        student_id: 'st-1',
        attendance_date: '2026-12-06',
        status: 'Present',
        verification_method: 'qr_scan',
        match_confidence: null,
      }),
      { onConflict: 'student_id,attendance_date' }
    );
    expect(mockAuditInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'QR_CHECKIN',
        entity_id: 'st-1',
      })
    );

    mockAttendanceUpsert
      .mockResolvedValueOnce({
        error: {
          message:
            'new row for relation "attendance_logs" violates check constraint "attendance_logs_verification_method_check"',
        },
      })
      .mockResolvedValueOnce({ error: null });

    await dbSetAttendance(adminActor, 'sch-1', 'st-1', '2026-12-06', 'Present', {
      method: 'qr_scan',
    });

    expect(mockAttendanceUpsert).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ verification_method: 'qr_scan' }),
      { onConflict: 'student_id,attendance_date' }
    );
  });
});
