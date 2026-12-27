# Vercel + Supabase Deployment Guide

All UI, UX, styling, and features remain identical. Backend storage, auth, and API routing are configured for **Supabase** and **Vercel**.

## 1. Set up Supabase
1. Create a new project in [Supabase](https://supabase.com/dashboard).
2. Open **SQL Editor** and run the full contents of `supabase/schema.sql`. This creates all tables (`profiles`, `notebooks`, `notebook_pages`, `public_writers`, `public_notebooks`, `notebook_loans`, `email_accounts`), the atomic `toggle_public_notebook_like` RPC function, and Row Level Security (RLS) policies.
3. In **Authentication -> Providers**, enable **Email** and (optionally) **Google**.
4. In **Authentication -> URL Configuration**, add your Vercel production domain (and preview URLs if desired) to **Site URL** and **Redirect URLs**.
5. From **Project Settings -> API**, copy:
   - Project URL (`VITE_SUPABASE_URL` and `SUPABASE_URL`)
   - Anon / Publishable key (`VITE_SUPABASE_ANON_KEY` and `SUPABASE_ANON_KEY`)
   - Service Role secret key (`SUPABASE_SERVICE_ROLE_KEY`, **server-only**)

## 2. Deploy to Vercel
1. Push this repository to GitHub (or GitLab / Bitbucket) and import it in [Vercel](https://vercel.com/new).
2. Vercel auto-detects `vercel.json` (`vite` build to `dist/`, all `/api/*` requests routed to `api/index.ts`).
3. In **Project Settings -> Environment Variables**, add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `GEMINI_API_KEY` (for voice dictation polishing and notebook summaries)
   - `SESSION_SECRET` (optional, recommended 32+ char random string if using custom SMTP 6-digit codes)
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (optional custom SMTP)
4. Trigger a deploy.

## Notes
- Real-time voice streaming uses WebSockets (`/ws/voice-transcribe`) on local Node dev (`npm run dev`), and automatically falls back to `POST /api/journal/transcribe` on Vercel serverless.
- Voice typing and notebook summaries both use `GEMINI_API_KEY` on the server (set it in **Vercel -> Project Settings -> Environment Variables**).
- Before Supabase environment variables are configured, the app runs gracefully in guest/local mode using `localStorage`.

## Troubleshooting Email Verification & Google OAuth
- **No confirmation email received from Supabase**: Check **Supabase Dashboard -> Logs -> Auth Logs** for SMTP errors, confirm your **Sender email** matches your SMTP domain/account, check spam/junk folders, verify **Authentication -> Providers -> Email -> Confirm email** is enabled, and confirm your Vercel domain is listed under **Authentication -> URL Configuration -> Redirect URLs**.
- **6-digit code vs confirmation link**: Supabase's default **Confirm signup** email template sends a confirmation link (`{{ .ConfirmationURL }}`). To also show a 6-digit code in emails, include `{{ .Token }}` in that template.
- **Google OAuth**: Ensure your Google callback URI matches `https://<your-project-ref>.supabase.co/auth/v1/callback`, and your Vercel domain (e.g., `https://your-app.vercel.app`) is added to Supabase **Site URL** and **Redirect URLs**.

