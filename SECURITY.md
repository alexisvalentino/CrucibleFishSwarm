# Security Policy

## Scope & Deployment Model

**CrucibleFishSwarm** is designed as a **local-first studio** (both as a localhost web app and as a portable Windows desktop `.exe`) bound to `127.0.0.1` by default (`HOST=127.0.0.1`). It does not include multi-tenant user authentication or public internet rate limiting out of the box. If you ever host it on a shared network or remote server, put it behind your own authentication, TLS termination, and request rate limiting.

## Built-In Security Controls

- **Server-side API key isolation (`APP-01`, `APP-11`):** `GEMINI_API_KEY` is read strictly in `server/config.ts`, never prefixed with `VITE_`, never bundled into `dist/`, redacted from all server/desktop logs and error responses, and stripped from Python sandbox subprocess environments.
- **Sandboxed Python execution (`APP-03`, `APP-09`):** Simulation, audit, chart, and PDF scripts run strictly inside `./runs/<run_id>/` (or `%APPDATA%\CrucibleFishSwarm\runs\<run_id>\` on desktop) without `shell: true`, with path-traversal and symlink-escape rejection (`resolveSafeRunPath`), forbidden-import checks (`socket`, `requests`, `urllib`, `subprocess`, `ctypes`, `GEMINI_API_KEY`, etc.), timeout enforcement, and SHA-256 artifact hashing recorded in `exec_log.json`.
- **SSRF-protected hybrid website inspection (`server/websiteInspector.ts`):** Both static HTML fetches and optional headless Chromium (`playwright-core`) passes enforce `http:`/`https:` schemes, resolve DNS and block private/loopback/link-local/metadata IP ranges on every redirect hop (max 3 redirects) and every intercepted browser subrequest, abort images/media/fonts, cap response size, and treat all scraped page text strictly as untrusted data.
- **Frontend XSS & browser hardening:** Markdown output is sanitized through `DOMPurify` (`FORBID_TAGS`, `FORBID_ATTR`, strict `ALLOWED_URI_REGEXP`), external links validate `https?://` and use `rel="noopener noreferrer"`, Express restricts CORS to local origins, disables `x-powered-by`, and sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: SAMEORIGIN`.
- **Portable Windows Desktop isolation (`desktop/`):**
  - Electron windows run with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
  - The privileged desktop IPC preload (`desktop/preload.cjs`) is attached **only** to the local `setup.html` configuration screen (never to the main studio window), and every `desktop:*` IPC handler verifies the caller frame origin (`assertSetupSender`).
  - `setup.html` enforces a strict Content-Security-Policy and sends key-validation requests via the `x-goog-api-key` header from the main process (never in query URLs).
  - Packaged builds never bundle `.env`; each user stores their own key locally in `%APPDATA%\CrucibleFishSwarm\.env` (plain editable `.env` by default) or optionally encrypted with Windows DPAPI (`safeStorage`).
- **Ephemeral run hygiene (`APP-04`):** Local runs live inside `./runs/` (gitignored) or `%APPDATA%\CrucibleFishSwarm\runs`, and deleting a run purges only that selected session and its directory.
- **Compatible provider settings:** The browser settings API is for the local single-user studio only; do not forward it through a reverse proxy. A web provider key lives in local server memory; desktop stores it encrypted using Windows `safeStorage`. The key is sent in an authentication header only to the chosen endpoint, and redirects are not followed. Use HTTPS for remote providers. Only configure endpoints you trust with your prompts and key.
- **Compatible-provider web research:** Native search sends a short offer description and region to the selected provider endpoint. A separate Brave Search key is sent only to the fixed Brave endpoint, never to the model provider. The experimental managed browser harness visits search results using local Chromium. It is separate from the website inspector and does not inherit all its network safeguards. Retrieved text is treated as untrusted before citation checks.

Desktop shutdown purge requires a loopback connection and a per-backend-launch token from Electron. Do not forward admin routes through a reverse proxy. The Python execution policy is defense in depth, not an OS-level sandbox for hostile code.

## What Data Leaves Your Machine

In Gemini mode, prompts, intake details, optional fetched public page excerpts, and grounded web-search queries are sent to the Google Gemini API. In compatible-provider mode, live prompts and relevant context are sent to the endpoint you selected. Native-search requests go to that endpoint; the managed browser harness sends bounded search/page requests from the local browser process; Brave fallback requests use only bounded offer/region queries. No analytics, telemetry, or third-party tracking scripts are included in CrucibleFishSwarm.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities. Report vulnerabilities privately via GitHub Security Advisories on the repository (`Security` → `Report a vulnerability`) with reproduction steps and impact details.
