# Hyder AI Studio — Personal Autonomous Computer Agent & Video Platform

A decoupled **Cloud Control Plane + Local Windows 11 Studio & Agent** built in `D:\Antigravity Folder\Hyder--Ai--Agent`.

## Architecture (Phase 1 Foundation)

- **`apps/web`** — Next.js 15 + React 19 + TypeScript + Tailwind CSS v4 dark studio dashboard (hosted on Vercel).
- **`apps/desktop`** — Tauri 2 Windows desktop shell with a Rust worker supervisor (`worker_supervisor.rs`).
- **`services/worker`** — Python 3.12 FastAPI local worker bound strictly to `127.0.0.1:8742` with SQLite WAL persistence on `D:\Antigravity Folder\Hyder--Ai--Agent\data`, one-time pairing codes, expiring HMAC session tokens, strict `Origin` validation, real file/voice ingestion, and append-only audit logs.
- **`packages/shared`** — Shared Zod & TypeScript contracts.
- **`legacy-prototype/`** — Preserved v0 prototype from earlier commits.

## Local Setup on Windows 11 (`D:` Drive)

1. Load portable `D:` toolchain environment in PowerShell:
   ```powershell
   Get-Content "D:\Antigravity Folder\.tools\env.ps1" -Raw | Invoke-Expression
   ```
2. Install JS dependencies:
   ```powershell
   pnpm install
   ```
3. Run FastAPI local worker:
   ```powershell
   cd services\worker
   .venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8742
   ```
4. Run Next.js web dashboard:
   ```powershell
   pnpm dev:web
   ```
5. Run Tauri desktop shell:
   ```powershell
   pnpm --filter @hyder/desktop dev
   ```

See [`.env.example`](.env.example) for server-side environment variables. Never commit `.env` files or API keys.
