# Authentication Audit

## Scope
- `src/app/api/auth/verify/route.ts` (login)
- `src/app/api/auth/logout/route.ts`
- `src/app/api/auth/me/route.ts`
- `src/app/api/auth/google/*`
- `src/middleware.ts`
- `src/lib/server-security.ts`
- `src/lib/server-lms-service.ts`
- `src/lib/server-user-security-db.ts`

## Checklist

### 1) Password Security
| Check | Result | Evidence | Notes |
|---|---|---|---|
| Passwords not stored plaintext | Pass (code) | `hashPasswordArgon2id`/`hashPasswordScrypt` in `server-security.ts`; create/update flows hash passwords. | Live DB not inspected. |
| Secure hashing | Pass | Argon2id PHC (`$argon2id$`) when supported; scrypt fallback with random salt; async verify supports both. | Good baseline. |
| Password not returned in API/logs | Pass (observed) | `stripUserSecrets` used; no password logging observed. | Add secret scanning in CI. |
| Password reset | Gap | No self-service forgot/reset endpoint found by code search. Admin reset/session revocation exists. | Implement secure token-based reset if needed. |
| Password change | Pass (partial) | Password-change paths revoke sessions (`revokeAllUserSessionsInDb` on password change/reset). | Confirm old-password requirement end-to-end. |
| Password validation | Partial | Min length `<6` rejected in some update paths; no central strong policy/breached-password check evidenced. | Enforce central policy. |
| Password not recoverable | Pass | One-way hash (argon2id/scrypt). | — |
| Same hashing for registration/user creation | Pass (observed) | Add/import/update use hash functions/password hash maps. | — |

### 2) Session Security
| Check | Result | Evidence | Notes |
|---|---|---|---|
| Session management | Pass | Signed HMAC token in HttpOnly `lms_session` cookie; DB session validation (`validateUserSessionInDb`). | — |
| 24-hour max | Pass | `MAX_SESSION_TTL_SECONDS = 24*60*60` enforced in sign/verify/middleware/profile reissue. | — |
| Logout invalidates session | Pass | Logout revokes token + DB session and clears cookies. | Logout lacks CSRF token check (low). |
| Invalidation after password change | Pass | Revoke-all-sessions on password change/admin reset/deactivation. | Good. |
| Cookie flags | Pass | `httpOnly:true`, `sameSite:"lax"`, `secure` on HTTPS, `path:"/"`. | Consider `__Host-` prefix in HTTPS-only deployment. |
| Session fixation | Pass | New session/JTI issued on login and profile completion re-issue. | — |
| Revoked session cannot be reused | Pass (API) / Partial (middleware page gate) | API/session resolver checks token revocation + DB session + active user. Middleware checks signature/expiry/role only (no DB revocation lookup). | Revoked token may pass page middleware until expiry but API data/actions should be blocked. |

### 3) Brute Force Protection
| Check | Result | Evidence | Notes |
|---|---|---|---|
| Login rate limiting | Pass (basic) | Per-email fail, per-IP fail, burst IP limits in `api/auth/verify`; 429 + Retry-After. | In-memory only. |
| Repeated attempts limited | Pass (basic) | Fail counters increment on 401/403. | Not durable across instances. |
| Temporary delay/lockout | Partial | Windowed throttling only; no persistent account lockout. | Add progressive lockout/captcha. |
| No user/password oracle | Pass | Generic "Email/username atau kata sandi salah" style errors. | Keep consistent. |

## Findings
- V-001/V-004 related: CSRF not consistently enforced (logout and many mutating endpoints).
- V-003: in-memory rate limiting.
- V-008/V-009: password policy/reset gaps.
- Session revocation not checked at middleware edge (low; APIs still enforce).

## Recommendations
- Add durable auth throttling and lockout (account+IP+global).
- Enforce strong server-side password policy for all set/change/import/reset flows.
- Implement secure forgot/reset password (single-use expiring token, no enumeration, rate limit, revoke sessions).
- Add CSRF verification to logout and all mutating cookie-authenticated endpoints.
- Optionally add revocation-aware edge check (short denylist cache) for middleware.
