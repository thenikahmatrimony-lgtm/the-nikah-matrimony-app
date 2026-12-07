# THE NIKAH MATRIMONY — Fresh Admin App

A separate first-stage Android admin app built from a clean Capacitor project. It does not modify or copy the previous app's source folder.

Backend: the new Supabase project only (project ref vczbezhgshbsprotflzg), table public.tnm_chrome_profiles.

Initial scope: shared admin login, persistent session until explicit logout, add/edit/delete biodata, manual sync, and live refresh on database changes. Photos, payment packages, schedules, reminders, and advanced formatter workflows are not included in this first verification build.

No existing biodata is imported. Never add a Supabase service-role key to this client; only the publishable key is used.
