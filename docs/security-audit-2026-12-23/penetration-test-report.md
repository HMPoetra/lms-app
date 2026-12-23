# Penetration Test Report (Safe / Code-Guided)

## Scope & Constraints
- Target: LMS source code in `E:\lms-app`.
- Performed: static code review and attack-surface mapping.
- Not performed: destructive testing, exploit payload execution against DB, brute-force stress testing, DoS, social engineering, or production testing.
- No live authenticated runtime session or DB credentials were available.

## Attack Surface
- Auth: `/api/auth/verify`, `/api/auth/logout`, `/api/auth/me`, Google OAuth routes.
- Core: `/api/lms/state`, `/api/lms/actions`.
- Files: `/api/materials/upload`, `/api/materials/file/[filename]`, `/api/profile/avatar*`.
- Collaboration: meetings/messages/participants/token/end/leave.
- Learning: quiz public/live, assessments, library, module history, notifications, chatbot.
- Public: `/api/health`, certificate verification.

## Safe Test Cases (Design-Validated)

| ID | Test | Expected | Code-based Result |
|---|---|---|---|
| PT-001 | Protected API without session | 401 | Pass (middleware) |
| PT-002 | Admin page as trainee | Redirect to default route | Pass (middleware RBAC) |
| PT-003 | Wrong login credentials | Generic 401, no enumeration | Pass |
| PT-004 | Repeated failed logins | 429 + Retry-After | Pass (single-instance/in-memory) |
| PT-005 | Expired token (>24h) | 401/session expired | Pass |
| PT-006 | Reuse logged-out token | 401 | Pass (revocation checks) |
| PT-007 | POST `/api/lms/actions` without CSRF | 403 | Pass |
| PT-008 | Mutating endpoint without CSRF (other routes) | Should be 403 | Gap (many same-origin only) |
| PT-009 | Trainee downloads unauthorized/locked material file | 403 | Pass (`canActorAccessUploadedFile`) |
| PT-010 | Auth user fetches another user's avatar | Should be policy-restricted | Potential privacy gap |
| PT-011 | Upload invalid signature/type | 400 | Pass |
| PT-012 | Upload oversize | 413 | Pass |
| PT-013 | ID/filter metacharacters | 400 or safe no-match | Needs runtime verification |
| PT-014 | XSS payload in text fields | Render escaped | Likely pass (no HTML sinks) |
| PT-015 | Privilege escalation via action payload | 400/403 | Pass by server-side checks (needs matrix test) |

## Assessment
- Confirmed by code evidence: CSRF inconsistency, CSP unsafe-inline, in-memory rate-limit limitation.
- Not confirmed: SQL injection, stored XSS, auth bypass, RCE.

## Recommended Runtime Pentest (Staging)
1. Role-based auth matrix for all CRUD endpoints.
2. IDOR matrix for all ID-based resources.
3. Browser-context CSRF tests for all mutating endpoints.
4. Upload abuse tests (polyglots, path traversal names, metadata).
5. Schema-aware API fuzzing (non-destructive).
6. Dependency/container/runtime scanning.

## Overall Rating
**Moderate risk (code-based).** Solid baseline controls exist, but CSRF consistency and hardening gaps should be remediated before high-assurance production claims.
