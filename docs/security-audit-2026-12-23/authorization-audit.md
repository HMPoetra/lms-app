# Authorization / Access Control Audit (RBAC & IDOR)

## Scope
- `src/middleware.ts`
- `src/lib/lms-rbac.ts`
- `src/lib/server-lms-service.ts`
- `src/lib/server-actions-*.ts`
- Resource endpoints: materials, profile avatar, library, module history, meetings, notifications, quiz, certificates

## RBAC Model
Roles: `kepala_admin`, `admin`, `trainer`, `trainee`.

Evidence:
- `ROLE_PERMISSIONS`, `ROLE_ROUTE_PERMISSIONS`, `ROLE_DEFAULT_ROUTES` in `src/lib/lms-rbac.ts`.
- Middleware enforces auth for protected pages/APIs, role-to-route allowlist, onboarding lock, and `/api/lms/repository` permission (`view_repository`).
- Server-side action handlers and services resolve actor from DB-backed session and check permissions/ownership.

## Checklist
| Check | Result | Evidence | Notes |
|---|---|---|---|
| Access by role/permission | Pass (partial) | Middleware + server action permission checks; protected API prefixes. | Every action case needs full runtime matrix test. |
| Cannot self-escalate role | Pass (observed) | Session user loaded from DB by ID; no self-role endpoint observed. | Confirm UPDATE_USER protections. |
| Direct URL admin access blocked | Pass | `isRouteAllowedForRole` redirects to role default route. | Pages protected; APIs also need per-endpoint checks. |
| API validates permissions backend-side | Pass (most observed) | Auth resolved server-side; endpoints/services/actions check role/ownership. | Some rely on service-layer checks. |
| Hidden frontend menus also backend-protected | Pass (design) | Backend/middleware/service checks present. | Verify UI/API parity with tests. |
| Role changes audited | Partial | Audit logging exists (`appendAuditInSnapshot`/`appendSingleAuditEntryInDb`); specific role-change trail not fully traced. | Verify UPDATE_USER audit entries. |
| No privilege escalation | No obvious code issue | DB user reloaded; inactive/suspended/pending-profile blocked in key flows. | Needs targeted tests. |

## IDOR Review

### Material file download (`/api/materials/file/[filename]`) — Pass
- Auth required, safe filename validation.
- `canActorAccessUploadedFile()` enforces object-level access.
- For trainees: checks uploader ownership, module approval, enrollment, material lock/prerequisites, or library access.

### Profile avatar (`/api/profile/avatar/[userId]`) — Low privacy IDOR (V-007)
- Auth required but no ownership/relationship check; any authenticated user can fetch another user's avatar by valid ID.

### Notifications (`/api/notifications`) — Pass
- Uses `actor.id`; list/mark-read scoped to actor.

### Library/module history/meetings — Pass (observed)
- Auth required; actor passed to service-layer handlers that perform permission/ownership checks.

### Certificate verify — Public by design
- Public endpoint with serial validation and rate limiting; intended for verification.

## Safe IDOR Test Cases (Staging)
1. Trainee A requests file linked to trainee B only -> expect 403.
2. Trainee requests locked/unapproved module material -> expect 403.
3. Trainee A requests avatar of B -> currently likely 200 (confirm policy).
4. Trainee calls admin-only action via `/api/lms/actions` -> expect 400/403.
5. Tamper `userId`/`enrollmentId` in payload -> server should deny/ignore unauthorized target.
6. Pending-profile user accesses protected API/file -> expect 401/403.

## Recommendations
- Add centralized deny-by-default authorization wrapper for ID-based APIs.
- Add object-level authorization tests for every resource ID.
- Restrict avatar visibility (self/admin/policy).
- Audit role/permission/sensitive profile changes.
