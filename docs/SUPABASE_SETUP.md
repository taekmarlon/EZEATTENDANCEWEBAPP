# EZ Center Portal — Supabase Setup Guide

## 1. Create a Supabase Project
1. Sign in at [supabase.com](https://supabase.com) and create a new project.
2. Copy your **Project URL** (`VITE_SUPABASE_URL`) and **Anon / Public Key** (`VITE_SUPABASE_ANON_KEY`) from **Project Settings → API**.
3. Create `.env.local` in the repository root:
   ```env
   VITE_SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
   VITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"
   ```

## 2. Apply Database Schema, RLS Policies & Storage Bucket
Run the nine migration files in order inside the **Supabase SQL Editor** (or via `supabase db push`):
1. `supabase/migrations/001_schema.sql`
2. `supabase/migrations/002_rls_policies.sql`
3. `supabase/migrations/003_seed_defaults.sql`
4. `supabase/migrations/004_profile_recovery.sql`
5. `supabase/migrations/005_upgrade_rbac_and_coteaching.sql`
6. `supabase/migrations/006_auto_seed_default_specializations.sql`
7. `supabase/migrations/007_profile_self_update_and_optional_roll.sql`
8. `supabase/migrations/008_face_recognition_attendance.sql`
9. `supabase/migrations/009_qr_attendance.sql`

> **Granular RBAC & Co-Teaching:** `005_upgrade_rbac_and_coteaching.sql` adds granular `director_permissions` enforcement in RLS, allows Directors (when enabled) to assign Teachers to specializations, and enforces a maximum of **2 co-teachers per specialization**.
> **Default Specializations Seed & Trigger:** `006_auto_seed_default_specializations.sql` backfills the 17 standard specializations across all existing schools and installs a trigger to auto-create them for every future school.
> **Self Profile & Optional Roll ID:** `007_profile_self_update_and_optional_roll.sql` sets `students.roll_no` default to `''` and adds `public.update_my_profile` so logged-in Teachers can save their own name and profile photo securely.
> **Face Recognition Attendance:** `008_face_recognition_attendance.sql` adds `students.face_descriptors` / `face_enrolled_at`, `attendance_logs.verification_method` / `match_confidence`, and `system_settings.face_recognition_settings`.
> **QR Code Attendance:** `009_qr_attendance.sql` extends `attendance_logs.verification_method` to record `'qr_scan'` alongside `'manual'` and `'face_kiosk'`.

### Auth Email & Immediate Login Configuration
- Public self-registration is disabled on the Login Portal; accounts are created by the **Admin** inside the **Admin Console** (or in Supabase Auth Dashboard).
- In **Authentication → Providers → Email**, keep **Confirm email** turned **OFF** so users can log in immediately on first sign-in without clicking an email confirmation link. Deploying `admin-users` also sets `email_confirm: true` automatically on user creation and password reset.
- If a user already exists in **Authentication → Users** and sees *"Could not load user profile: permission denied for table profiles"* or missing profile errors, run `supabase/migrations/004_profile_recovery.sql` in the **Supabase SQL Editor** to apply table/sequence/function `GRANT`s and backfill `public.profiles`.

## 3. Deploy the Admin User & Password Management Edge Function
To enable Admin **Password Reset** (`reset_password`), **Delete User** (`delete_user`), and instant `email_confirm: true` provisioning directly from the **Admin Console**:
```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy admin-users
```
*(Or paste `supabase/functions/admin-users/index.ts` into **Supabase Dashboard → Edge Functions → Deploy a new function → Via Editor** named `admin-users`.)*

## 4. Build Web / Android APK / Apple PWA
```bash
npm run build
npm run cap:sync
```
Then compile `releases/EZ-Center-Portal.apk` via `android/gradlew.bat assembleDebug`.
