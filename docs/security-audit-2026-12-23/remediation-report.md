# Remediation Report

## Summary
- Audit completed as static code/config review (no destructive tests, no DB mutation).
- No code fixes applied in this pass to avoid business-logic/runtime regressions without staging tests.

## Prioritized Remediation

### P0 (Immediate)
1. **Unify CSRF enforcement (V-001, V-004)**
   - Apply `verifyCsrfDoubleSubmit()` to all cookie-authenticated mutating endpoints.
   - Remove "missing CSRF cookie => allow if same-origin" fallback for browser sessions.
   - Add shared guard wrapper for mutating handlers.

2. **Durable auth abuse controls (V-003)**
   - Move rate-limit/failed-login counters to shared store (Redis/Postgres/Supabase).
   - Add persistent temporary lockout and alerting.

### P1 (High)
3. **CSP hardening (V-002)**
   - Remove `unsafe-inline` from scripts; use nonces/hashes.
   - Minimize inline styles.

4. **DB filter input hardening (V-005)**
   - Centralize safe filter builders.
   - Strict ID schema validation (int/UUID/slug/filename) before query.

### P2 (Medium)
5. **Restrict health diagnostics (V-006)**
   - Public liveness only; protect deep/schema behind auth/internal token.

6. **Avatar access policy (V-007)**
   - Restrict to self/admin/authorized relationship.

7. **Password policy/reset (V-008/V-009)**
   - Central strong password policy for all flows.
   - Secure forgot/reset flow with expiring single-use token, no enumeration, rate limit, session revocation.

## Suggested Guard Pattern
```ts
export async function requireMutatingApiGuards(request: Request) {
  if (!isSameOriginRequest(request)) return { ok: false, status: 403, error: "Origin tidak diizinkan." };
  if (!verifyCsrfDoubleSubmit(request)) return { ok: false, status: 403, error: "CSRF tidak valid." };
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) return { ok: false, status: 401, error: "Sesi autentikasi diperlukan." };
  return { ok: true as const, actor };
}
```

## Regression/Retest After Fix
- Re-test all mutating endpoints for CSRF.
- Role/IDOR matrix tests.
- Login brute-force/rate-limit tests (multi-instance).
- File upload/download authorization tests.
- XSS rendering and CSP verification.

## Open Items
- Runtime pentest not executed.
- Dependency/SCA scan not executed.
- Live DB RLS/grants/backup posture not verified.
