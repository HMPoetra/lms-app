# Security Audit Report (Code-Based)

**Project:** E:\lms-app (Next.js LMS)  
**Date:** 2026-12-23  
**Audit type:** Static source-code review + configuration review (no destructive testing, no production data mutation)

## Scope Reviewed
- Frontend/server app structure: `src/app`, `src/middleware.ts`, `src/lib`
- Auth/session: `src/app/api/auth/*`, `src/lib/server-security.ts`, `src/lib/server-lms-service.ts`, `src/lib/server-user-security-db.ts`
- Authorization/RBAC: `src/lib/lms-rbac.ts`, middleware route/API guards, server action handlers
- API routes: `src/app/api/**/route.ts` (sampled across auth, LMS actions, uploads, files, meetings, library, notifications, quiz, certificates)
- DB/data access: `src/lib/supabase-admin.ts`, `src/lib/server-db.ts`, `src/lib/server-material-files-db.ts`, `src/lib/server-enhancement-store.ts`
- File upload/download: `src/app/api/materials/upload/route.ts`, `src/app/api/materials/file/[filename]/route.ts`, profile avatar routes
- Security config: `next.config.mjs`, `.env.example`

## Method & Limits
- Evidence gathered by reading source code and tracing auth/authorization/data-access flows.
- No live penetration test executed against a running environment with real credentials.
- No SQL payload execution, no fuzzing, no DoS/bruteforce stress test, no data mutation.
- Database was not connected during this audit (no runtime secrets used). Runtime DB state/RLS/grants/backups were not verified live.

## Executive Summary
The codebase shows solid baseline controls: Argon2id password hashing (scrypt fallback), signed HttpOnly session cookies, session revocation checks, RBAC checks in middleware and server-side handlers, bounded JSON parsing, upload size/MIME/magic-byte validation, and Supabase REST parameterized access patterns (no raw SQL string concatenation observed in reviewed modules).

Main risks identified:
1. **CSRF protection is inconsistent** on cookie-authenticated mutating API endpoints (many check same-origin only; only selected endpoints verify double-submit CSRF token).
2. **CSP is weakened** by `'unsafe-inline'` for scripts/styles.
3. **Rate limiting is in-memory only** (per process/instance), limiting brute-force/API abuse protection in multi-instance/serverless deployments.
4. **Potential PostgREST filter injection / unsafe filter interpolation** where untrusted values are interpolated into filter strings without central strict validation.
5. **Minor hardening/info-disclosure gaps** (public health diagnostics, avatar access model, no confirmed strong password policy/reset flow).

No confirmed Critical RCE/SQLi/auth bypass was found in reviewed code. Findings require staging runtime validation.

## Risk Summary
| Severity | Count | Notes |
|---|---:|---|
| Critical | 0 | No confirmed critical exploit in code review |
| High | 1 | CSRF coverage gap on state-changing endpoints |
| Medium | 4 | CSP weakness, in-memory rate limits, CSRF fallback behavior, filter interpolation risk |
| Low | 4 | Info disclosure/hardening/operational gaps |
| Informational | 4 | Best-practice recommendations |

## Key Positive Controls (Evidence)
- **Password hashing:** `hashPasswordArgon2id` / `verifyPasswordScryptAsync` (`src/lib/server-security.ts`); login uses constant-time verification path (`server-lms-service.ts`).
- **Session security:** signed HMAC token (`signSessionToken`/`verifySessionToken`), 24h max TTL (`MAX_SESSION_TTL_SECONDS`), HttpOnly `lms_session` cookie, `sameSite: "lax"`, `secure` on HTTPS.
- **Session invalidation:** logout revokes token/session; password/admin reset flows revoke sessions (`server-lms-service.ts`, `server-user-security-db.ts`).
- **RBAC:** middleware route/API checks (`src/middleware.ts`, `src/lib/lms-rbac.ts`); server actions check permissions; DB-backed session user.
- **Input validation:** bounded JSON body (`readJsonBodyBounded`), prototype-pollution key stripping, login/certificate validation helpers.
- **File upload safety:** extension allowlist, MIME checks, magic-byte validation, size limits, random stored filename, DB-backed storage.
- **File access control:** material file download requires authenticated user and `canActorAccessUploadedFile` authorization.
- **Security headers:** CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, HSTS, `Permissions-Policy` (`next.config.mjs`).
- **DB access pattern:** Supabase REST client with JSON bodies/query params; no raw SQL string concatenation observed in reviewed server modules.

## Priority Remediation (Order)
1. Enforce CSRF token verification for all cookie-authenticated mutating endpoints (POST/PUT/PATCH/DELETE).
2. Tighten CSP (remove `'unsafe-inline'`; use nonces/hashes).
3. Move rate limiting / lockout counters to shared durable store (Redis/Supabase/Postgres).
4. Harden filter construction: strict allowlist/encoding for IDs and filter values before PostgREST filter interpolation.
5. Reduce health endpoint public detail and review avatar visibility model.

## Deliverables
- `vulnerability-list.md`
- `authentication-audit.md`
- `authorization-audit.md`
- `database-security.md`
- `api-security.md`
- `xss-sql-injection-audit.md`
- `penetration-test-report.md`
- `remediation-report.md`
- `regression-test-report.md`
