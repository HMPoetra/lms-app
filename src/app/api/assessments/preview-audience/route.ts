import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { normalizeInvitationRule, resolveInvitedUsersFromRule } from "@/lib/lms-audience";
import { readFullSnapshotFromDb } from "@/lib/server-db";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { isSameOriginRequest, readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!hasPermission(actor.role, "manage_assessment_distribution")) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const parsed = await readJsonBodyBounded(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const rule = normalizeInvitationRule(parsed.data.targetConfig ?? parsed.data.invitedAudience);
  const snap = await readFullSnapshotFromDb({ forceFresh: false });
  const levelMap = new Map(snap.jobLevels.map((l) => [l.id, l.levelName]));
  const posMap = new Map(snap.jobPositions.map((p) => [p.id, p]));

  const matched = resolveInvitedUsersFromRule({
    rule,
    users: snap.users,
    jobPositions: snap.jobPositions,
    context: {
      enrollments: snap.enrollments,
      tieredPrograms: snap.tieredPrograms,
      schedules: snap.schedules,
    },
  });

  return NextResponse.json(
    {
      ok: true,
      matchedCount: matched.length,
      preview: matched.slice(0, 50).map(({ user, reasons }) => ({
        userId: user.id,
        fullName: user.fullName,
        email: user.email,
        department:
          user.division ||
          (user.jobPositionId ? posMap.get(user.jobPositionId)?.department : undefined) ||
          "-",
        jobLevel: (user.jobLevelId ? levelMap.get(user.jobLevelId) : undefined) || "-",
        position:
          (user.jobPositionId ? posMap.get(user.jobPositionId)?.positionName : undefined) || "-",
        reasons,
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
