-- ============================================================================
-- EZ Center Portal: Migration 009
--   Permanent Student QR Code Attendance Support
--   1. Allow 'qr_scan' in public.attendance_logs.verification_method
-- ============================================================================

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT c.conname INTO constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND t.relname = 'attendance_logs'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%verification_method%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.attendance_logs DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

ALTER TABLE public.attendance_logs
  ADD CONSTRAINT attendance_logs_verification_method_check
  CHECK (verification_method IN ('manual', 'face_kiosk', 'qr_scan'));
