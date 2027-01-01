# 📓 Quietpages (Daybook)

> A tactile pastel digital journal and notebook sanctuary featuring rich-text & pen-canvas spreads, voice transcription, AI summarization, public notebook sharing/loans, and Supabase cloud sync.

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres_%26_Auth-3FCF8E?style=flat-square&logo=supabase&logoColor=white)
![Gemini](https://img.shields.io/badge/AI-Gemini_API-4285F4?style=flat-square&logo=google&logoColor=white)

---

## Preview

<p align="center">
  <img src="public/assets/aistudio/Daybook_Pastel_Journal_App_Showcase_d92934dd.png" alt="Quietpages Daybook pastel journal showcase" width="100%" />
</p>

---

## Features

- **Tactile Notebook Spreads** — Spiral-bound welcome cover, rich-text journaling canvas (`PageCanvasSurface.tsx`, `NotebookSpreadView.tsx`), customizable pen colors, paper tints, fonts, shapes, and a study sanctuary view (`StudySanctuary2D.tsx`).
- **Pen Box Tray & Sound Effects** — Interactive drawing/writing tools (`PenBoxTray.tsx`) with subtle paper & pen sound effects (`soundEffects.ts`).
- **Voice Journaling & AI Summaries** — Record voice notes (`VoiceRecorder.tsx`) and transcribe or summarize entries server-side via Gemini (`/api/journal/transcribe`, `/api/journal/summarize`).
- **Cloud Sync & Auth** — Supports Google/Supabase Auth with Row-Level Security (`supabase/schema.sql`) plus optional SMTP 6-digit email verification with `scrypt` password hashing, `timingSafeEqual`, and HMAC-signed `HttpOnly` session cookies.
- **Public Feed & Notebook Loans** — Publish selected notebooks to the social feed or lend read-only links with revocation controls (`/api/loans`, `/api/social/*`).
- **Hardened Media Proxy** — Server-side `/api/media/proxy` with rate limiting, private-IP SSRF blocking on every redirect hop, MIME allowlisting, and 8 MB payload caps.

## Project Structure

```text
.
├── api/
│   └── index.ts                # Vercel serverless API entry
├── server/
│   ├── apiApp.ts               # Express API (auth, cloud sync, loans, social, Gemini, media proxy)
│   ├── securityUtils.ts        # scrypt hashing, HMAC cookies, SSRF guard, rate limiters
│   ├── securityUtils.test.ts
│   └── supabaseAdmin.ts        # Server-only Supabase admin client
├── src/
│   ├── components/             # WelcomeCoverScreen, NotebookSpreadView, PageCanvasSurface, PenBoxTray, VoiceRecorder, StudySanctuary2D, NotebookModals
│   ├── services/               # Supabase client integration
│   ├── types/                  # Journal domain types
│   └── utils/                  # HTML sanitizer, journal logic (+ tests), sound effects
├── supabase/
│   └── schema.sql              # Postgres schema & Row-Level Security policies
├── server.ts                   # Local Express + Vite dev server
├── VERCEL_SUPABASE_SETUP.md    # Deployment setup guide
└── security_spec.md            # Security invariants specification
```

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your Supabase, Gemini, and optional SMTP settings:
   ```env
   VITE_SUPABASE_URL=
   VITE_SUPABASE_ANON_KEY=
   SUPABASE_URL=
   SUPABASE_ANON_KEY=
   SUPABASE_SERVICE_ROLE_KEY=
   GEMINI_API_KEY=
   SESSION_SECRET=
   ```
   See [`VERCEL_SUPABASE_SETUP.md`](VERCEL_SUPABASE_SETUP.md) for the full database and deployment walkthrough.

3. **Run the development server:**
   ```bash
   npm run dev
   ```

4. **Build for production:**
   ```bash
   npm run build
   ```

## Author

**Md. Emrul Hossain** — [@6emrulhossain9](https://github.com/6emrulhossain9)
