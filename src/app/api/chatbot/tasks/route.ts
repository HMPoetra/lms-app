import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { sanitizePlainText } from "@/lib/lms-validation";
import { getActiveAssessmentLockReason } from "@/lib/local-rag-engine";
import {
  createUserPersonalTaskInStore,
  deleteUserPersonalTaskInStore,
  listUserPersonalTasksFromStore,
  updateUserPersonalTaskStatusInStore,
} from "@/lib/server-enhancement-store";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!hasPermission(actor.role, "use_ai_chatbot")) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  try {
    const lockReason = await getActiveAssessmentLockReason(actor);
    if (lockReason) {
      return NextResponse.json(
        { ok: false, assessmentLocked: true, error: lockReason },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    const tasks = await listUserPersonalTasksFromStore(actor.id, 100);
    return NextResponse.json(
      { ok: true, tasks },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[CHATBOT_TASKS_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat daftar agenda pribadi." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!hasPermission(actor.role, "use_ai_chatbot")) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const rl = rateLimiter.check(`chatbot-task:${actor.id}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak perubahan agenda dalam 1 menit." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const body = parsed.data as Record<string, unknown>;
  const title = sanitizePlainText(typeof body.title === "string" ? body.title : "", 220);
  if (title.length < 2) {
    return NextResponse.json(
      { ok: false, error: "Judul tugas/pengingat wajib diisi minimal 2 karakter." },
      { status: 400 }
    );
  }

  const dueDate = sanitizePlainText(typeof body.dueDate === "string" ? body.dueDate : "", 30) || undefined;
  const dueTime = sanitizePlainText(typeof body.dueTime === "string" ? body.dueTime : "", 16) || undefined;
  const priorityRaw = typeof body.priority === "string" ? body.priority : "normal";
  const priority: "low" | "normal" | "high" =
    priorityRaw === "high" || priorityRaw === "low" ? priorityRaw : "normal";

  try {
    const lockReason = await getActiveAssessmentLockReason(actor);
    if (lockReason) {
      return NextResponse.json(
        { ok: false, assessmentLocked: true, error: lockReason },
        { status: 403 }
      );
    }
    const created = await createUserPersonalTaskInStore({
      userId: actor.id,
      title,
      dueDate,
      dueTime,
      priority,
    });
    const tasks = await listUserPersonalTasksFromStore(actor.id, 100);
    return NextResponse.json(
      { ok: true, task: created, tasks },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[CHATBOT_TASKS_POST_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menyimpan tugas pribadi." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!hasPermission(actor.role, "use_ai_chatbot")) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const parsed = await readJsonBodyBounded(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data as Record<string, unknown>;
  const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
  const status = body.status === "done" ? "done" : "pending";
  if (!taskId) {
    return NextResponse.json({ ok: false, error: "taskId wajib diisi." }, { status: 400 });
  }

  try {
    const lockReason = await getActiveAssessmentLockReason(actor);
    if (lockReason) {
      return NextResponse.json(
        { ok: false, assessmentLocked: true, error: lockReason },
        { status: 403 }
      );
    }
    const updated = await updateUserPersonalTaskStatusInStore({
      userId: actor.id,
      taskId,
      status,
    });
    if (!updated) {
      return NextResponse.json({ ok: false, error: "Agenda tidak ditemukan." }, { status: 404 });
    }
    const tasks = await listUserPersonalTasksFromStore(actor.id, 100);
    return NextResponse.json(
      { ok: true, task: updated, tasks },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[CHATBOT_TASKS_PATCH_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memperbarui status tugas pribadi." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!hasPermission(actor.role, "use_ai_chatbot")) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const taskId = (searchParams.get("id") || "").trim();
  if (!taskId) {
    return NextResponse.json({ ok: false, error: "Parameter id wajib diisi." }, { status: 400 });
  }

  try {
    const deleted = await deleteUserPersonalTaskInStore({
      userId: actor.id,
      taskId,
    });
    if (!deleted) {
      return NextResponse.json({ ok: false, error: "Agenda tidak ditemukan." }, { status: 404 });
    }
    const tasks = await listUserPersonalTasksFromStore(actor.id, 100);
    return NextResponse.json(
      { ok: true, tasks },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[CHATBOT_TASKS_DELETE_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menghapus tugas pribadi." },
      { status: 500 }
    );
  }
}
