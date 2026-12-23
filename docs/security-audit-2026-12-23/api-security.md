# API Security Audit

## Scope
Reviewed `src/app/api/**/route.ts` (auth, lms actions/state, materials, profile, meetings, library, notifications, chatbot, quiz, certificates, health).

## Global Controls (Observed)
- **Middleware auth guard:** protects workspace routes and most API groups; returns 401 when missing/invalid session (`src/middleware.ts`).
- **Rate limiting:** middleware per-IP buckets; endpoint-specific limits in handlers.
- **Same-origin checks:** used by many mutating endpoints.
- **CSRF double-submit:** implemented (`server-security.ts`) and used on selected sensitive endpoints.
- **Body size limits:** `readJsonBodyBounded()` for JSON; file upload explicit size caps.
- **No-store:** sensitive endpoints generally return `Cache-Control: no-store`.

## Endpoint Assessment

| Area | Result | Evidence | Risk | Recommendation |
|---|---|---|---|---|
| `POST /api/auth/verify` | Good baseline | Same-origin, Turnstile, bounded JSON, rate limits, generic errors, HttpOnly cookie, CSRF cookie. | Medium residual (in-memory limits) | Durable throttling/lockout + anomaly alerts. |
| `POST /api/auth/logout` | Partial | Same-origin, revokes token/session, clears cookies. | Low | Add CSRF token check. |
| `GET /api/auth/me` | Good | Rate-limited, no-store, expiry info, reissues CSRF cookie if missing. | Low | OK. |
| `POST /api/lms/actions` | Good | Same-origin + CSRF, auth, rate limit, bounded 2MB body, action/payload validation. | Low/Medium | Add per-action schema/permission tests. |
| `GET /api/lms/state` | Good | Auth + rate limit + no-store; supports sealed payload. | Low | Consider enforcing sealed mode for sensitive clients. |
| `POST /api/materials/upload` | Good | Same-origin + CSRF, auth+permission, rate limit, ext/MIME/magic/size validation, random filename, DB storage. | Low | Optional AV scan/quarantine. |
| `GET /api/materials/file/[filename]` | Good | Auth, filename validation, object-level access check. | Low | Add access audit logging. |
| `POST/DELETE /api/profile/avatar` | Good | Same-origin + CSRF (POST), auth, rate limit, image magic/size validation. | Low | Re-encode/strip metadata optional. |
| `GET /api/profile/avatar/[userId]` | Gap | Auth only; no ownership/policy check. | Low privacy/IDOR | Restrict access. |
| `PATCH /api/notifications` | Partial | Same-origin + auth; no CSRF token. | Medium | Add CSRF. |
| Meetings/chatbot/library/module-history/quiz mutating routes | Partial | Auth + same-origin generally present; CSRF inconsistent. | High/Medium (V-001) | Enforce CSRF uniformly. |
| `GET /api/health` | Gap | Public; deep/schema exposes diagnostics. | Low info disclosure | Gate detailed diagnostics. |
| Certificate verify | Acceptable | Public by design, serial validation, rate-limited, cached. | Low | Monitor enumeration. |

## CORS / CSRF / Methods
- **CORS:** no permissive allow-all CORS config observed; same-origin checks used.
- **CSRF:** double-submit exists but inconsistent (V-001/V-004).
- **HTTP methods:** handlers are method-specific (`GET/POST/PATCH/DELETE`).

## Data Exposure / Mass Assignment
- State endpoint returns scoped snapshot for actor (good pattern).
- Actions endpoint delegates to server action handlers; this is powerful and must enforce strict per-action allowlists/permission checks.
- Ensure patch endpoints only accept allowlisted fields.

## Recommendations
1. Shared `requireMutatingApiGuards()` wrapper: auth + same-origin + CSRF + rate limit + body limit.
2. Deny-by-default for sensitive routes.
3. Standardize generic client errors; keep details in server logs.
4. Add schema validation (zod/valibot) per endpoint.
5. Add security tests for CSRF/IDOR/mass assignment.
