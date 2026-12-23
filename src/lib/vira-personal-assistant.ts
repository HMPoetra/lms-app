import type {
  LMSStoreSnapshot,
  PersistentNotification,
  UserAccount,
  UserRole,
} from "./lms-types";
import type { VirtualRoomDTO } from "./meeting-types";
import { resolveModuleApprovalStatus, resolveQuizPackageApprovalStatus } from "./lms-approval";
import { matchUserAgainstInvitationRule } from "./lms-audience";
import { normalizePhraseText } from "./kb-query-normalizer";
import {
  createUserPersonalTaskInStore,
  deleteUserPersonalTaskInStore,
  listTrainerCertificationsFromStore,
  listUserNotificationsFromStore,
  listUserPersonalTasksFromStore,
  updateUserPersonalTaskStatusInStore,
  type ChatCtaLink,
  type ChatSourceCitation,
  type PersonalTaskRecord,
} from "./server-enhancement-store";
import { listVisibleRoomsForUser } from "./server-meetings-service";

export interface PersonalAssistantReply {
  answer: string;
  ctas: ChatCtaLink[];
  sources: ChatSourceCitation[];
  tasksMutated?: boolean;
}

export interface PersonalAssistantContextData {
  actor: UserAccount;
  snap: LMSStoreSnapshot;
  personalTasks?: PersonalTaskRecord[];
  notifications?: PersistentNotification[];
  visibleRooms?: VirtualRoomDTO[];
}

function getJakartaDateParts(date = new Date()): {
  isoDate: string;
  tomorrowIsoDate: string;
  timeStr: string;
  displayFull: string;
  tomorrowDisplay: string;
} {
  const fmtDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const fmtTime = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const fmtFull = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const tomorrow = new Date(date.getTime() + 86_400_000);
  return {
    isoDate: fmtDate.format(date),
    tomorrowIsoDate: fmtDate.format(tomorrow),
    timeStr: fmtTime.format(date).replace(".", ":"),
    displayFull: fmtFull.format(date),
    tomorrowDisplay: fmtFull.format(tomorrow),
  };
}

function parseDueFromCommandText(rawBody: string): {
  title: string;
  dueDate?: string;
  dueTime?: string;
  priority: "low" | "normal" | "high";
} {
  let working = rawBody.trim();
  let dueDate: string | undefined;
  let dueTime: string | undefined;
  let priority: "low" | "normal" | "high" = "normal";
  const nowParts = getJakartaDateParts();

  if (/\b(?:penting|urgent|prioritas|segera)\b/i.test(working)) {
    priority = "high";
    working = working.replace(/\b(?:prioritas\s+tinggi|penting|urgent|prioritas|segera)\b/gi, " ");
  }

  const isoMatch = working.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    dueDate = isoMatch[1];
    working = working.replace(isoMatch[0], " ");
  } else if (/\bbesok\b/i.test(working)) {
    dueDate = nowParts.tomorrowIsoDate;
    working = working.replace(/\bbesok\b/gi, " ");
  } else if (/\bhari\s+ini\b/i.test(working)) {
    dueDate = nowParts.isoDate;
    working = working.replace(/\bhari\s+ini\b/gi, " ");
  }

  const timeMatch = working.match(/\b(?:jam|pukul)\s+(\d{1,2})(?:[:.](\d{2}))?\b/i);
  if (timeMatch) {
    const hh = String(Math.min(23, Math.max(0, Number(timeMatch[1])))).padStart(2, "0");
    const mm = String(Math.min(59, Math.max(0, Number(timeMatch[2] || "0")))).padStart(2, "0");
    dueTime = `${hh}:${mm}`;
    working = working.replace(timeMatch[0], " ");
  }

  const cleanedTitle = working
    .replace(/^(?:untuk|buat|agar|tentang)\s+/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[:\-\s]+|[:\-\s]+$/g, "")
    .trim();

  return {
    title: cleanedTitle || rawBody.trim().slice(0, 120),
    dueDate,
    dueTime,
    priority,
  };
}

/**
 * Safe recursive-descent arithmetic evaluator (no eval / Function).
 */
export function evaluateSafeArithmetic(exprRaw: string): number | null {
  const cleaned = exprRaw
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/x/gi, "*")
    .replace(/\s+/g, "");
  if (!/^[0-9+\-*/().]+$/.test(cleaned) || cleaned.length > 80) {
    return null;
  }
  let pos = 0;

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < cleaned.length && (cleaned[pos] === "+" || cleaned[pos] === "-")) {
      const op = cleaned[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (pos < cleaned.length && (cleaned[pos] === "*" || cleaned[pos] === "/")) {
      const op = cleaned[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === "/") {
        if (Math.abs(right) < 1e-12) return null;
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parseFactor(): number | null {
    if (pos < cleaned.length && (cleaned[pos] === "+" || cleaned[pos] === "-")) {
      const sign = cleaned[pos++] === "-" ? -1 : 1;
      const val = parseFactor();
      return val === null ? null : sign * val;
    }
    if (pos < cleaned.length && cleaned[pos] === "(") {
      pos++;
      const val = parseExpression();
      if (val === null || cleaned[pos] !== ")") return null;
      pos++;
      return val;
    }
    const start = pos;
    let dots = 0;
    while (pos < cleaned.length && (/[0-9]/.test(cleaned[pos]) || cleaned[pos] === ".")) {
      if (cleaned[pos] === ".") dots++;
      if (dots > 1) return null;
      pos++;
    }
    if (pos === start) return null;
    const num = Number(cleaned.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  }

  const out = parseExpression();
  if (out === null || pos !== cleaned.length || !Number.isFinite(out)) {
    return null;
  }
  return out;
}

function tryHandleLocalUtilities(question: string): PersonalAssistantReply | null {
  const q = question.trim();
  const qLower = q.toLowerCase();

  // 1. Jakarta Clock / Calendar
  if (
    /\b(?:jam\s+berapa|pukul\s+berapa|waktu\s+sekarang|hari\s+ini\s+(?:tanggal|hari)\s+berapa|tanggal\s+(?:hari\s+ini|sekarang)|besok\s+tanggal\s+berapa)\b/i.test(
      qLower
    )
  ) {
    const dt = getJakartaDateParts();
    return {
      answer: [
        `Informasi waktu saat ini (**WIB / Asia Jakarta**):`,
        `- **Hari & Tanggal Hari Ini:** ${dt.displayFull} (\`${dt.isoDate}\`)`,
        `- **Waktu Saat Ini:** pukul **${dt.timeStr} WIB**`,
        `- **Tanggal Besok:** ${dt.tomorrowDisplay} (\`${dt.tomorrowIsoDate}\`)`,
      ].join("\n"),
      ctas: [],
      sources: [],
    };
  }

  // 2. Duration conversion: "150 menit berapa jam"
  const minMatch = qLower.match(/(\d+(?:[.,]\d+)?)\s*menit\s*(?:itu\s*)?(?:berapa\s+jam|ke\s+jam)/i);
  if (minMatch) {
    const mins = Number(minMatch[1].replace(",", "."));
    if (Number.isFinite(mins) && mins >= 0) {
      const wholeH = Math.floor(mins / 60);
      const remM = Math.round(mins % 60);
      const decH = (mins / 60).toFixed(2).replace(/\.?0+$/, "");
      return {
        answer: `**${mins} menit** setara dengan **${wholeH} jam ${remM} menit** (atau **${decH} jam**).`,
        ctas: [],
        sources: [],
      };
    }
  }

  // 3. Percentage: "berapa 20% dari 150?" or "18 dari 25 berapa persen?"
  const pctOfMatch = qLower.match(/(\d+(?:[.,]\d+)?)\s*%\s*(?:dari|of)\s*(\d+(?:[.,]\d+)?)/i);
  if (pctOfMatch) {
    const pct = Number(pctOfMatch[1].replace(",", "."));
    const total = Number(pctOfMatch[2].replace(",", "."));
    if (Number.isFinite(pct) && Number.isFinite(total)) {
      const val = (pct / 100) * total;
      return {
        answer: `**${pct}%** dari **${total}** adalah **${Number.isInteger(val) ? val : val.toFixed(2)}**.`,
        ctas: [],
        sources: [],
      };
    }
  }

  const ratioPctMatch = qLower.match(/(\d+(?:[.,]\d+)?)\s*(?:dari|\/)\s*(\d+(?:[.,]\d+)?)\s*(?:berapa\s+persen|%)/i);
  if (ratioPctMatch) {
    const part = Number(ratioPctMatch[1].replace(",", "."));
    const total = Number(ratioPctMatch[2].replace(",", "."));
    if (Number.isFinite(part) && Number.isFinite(total) && total !== 0) {
      const pctVal = ((part / total) * 100).toFixed(2).replace(/\.?0+$/, "");
      return {
        answer: `**${part}** dari **${total}** adalah **${pctVal}%**.`,
        ctas: [],
        sources: [],
      };
    }
  }

  // 4. Average: "rata-rata 80, 90, 75"
  const avgMatch = qLower.match(/^(?:hitung\s+)?rata[-\s]*rata(?:\s+nilai)?\s+([0-9.,\s]+)\??$/i);
  if (avgMatch) {
    const nums = avgMatch[1]
      .split(/[\s,;]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (nums.length >= 2) {
      const sum = nums.reduce((a, b) => a + b, 0);
      const avg = sum / nums.length;
      return {
        answer: `Rata-rata dari **${nums.join(", ")}** (${nums.length} angka) adalah **${avg.toFixed(2).replace(/\.?0+$/, "")}** (Total: ${sum}, Terendah: ${Math.min(...nums)}, Tertinggi: ${Math.max(...nums)}).`,
        ctas: [],
        sources: [],
      };
    }
  }

  // 5. Pure arithmetic or "hitung <expr>"
  const calcMatch =
    qLower.match(/^(?:tolong\s+)?(?:hitung|berapa\s+(?:hasil(?:\s+dari)?|nilai))\s+([0-9+\-*/×÷().\s]+)\??$/i) ||
    (/^[0-9+\-*/×÷().\s]+$/.test(q) && /[+\-*/×÷]/.test(q) ? [q, q] : null);
  if (calcMatch && calcMatch[1]) {
    const val = evaluateSafeArithmetic(calcMatch[1]);
    if (val !== null) {
      const formatted = Number.isInteger(val) ? String(val) : val.toFixed(4).replace(/\.?0+$/, "");
      return {
        answer: `Hasil perhitungan \`${calcMatch[1].trim()}\` adalah **${formatted}**.`,
        ctas: [],
        sources: [],
      };
    }
  }

  return null;
}

function getRoleIndonesianTitle(role: UserRole): string {
  switch (role) {
    case "kepala_admin":
      return "Kepala Admin";
    case "admin":
      return "Admin Operasional";
    case "trainer":
      return "Trainer / Instruktur";
    default:
      return "Trainee / Peserta";
  }
}

async function tryHandlePersonalTaskCrud(params: {
  question: string;
  actor: UserAccount;
  existingTasks?: PersonalTaskRecord[];
}): Promise<PersonalAssistantReply | null> {
  const clean = params.question.trim();

  // A. Create reminder / personal task
  const addMatch =
    clean.match(
      /^(?:tolong\s+)?(?:ingatkan|remind)\s+(?:saya|aku|gw|gue)(?:\s+untuk|\s+buat|\s+agar|\s*[:=-])?\s+(.+)$/i
    ) ||
    clean.match(
      /^(?:tolong\s+)?(?:tambah|tambahkan|buat|buatkan|catat|simpan|add)\s+(?:tugas\s+pribadi|pengingat|reminder|catatan(?:\s+pribadi)?|agenda(?:\s+pribadi)?|to\s*-?\s*do(?:\s+list)?)(?:\s*[:=-]|\s+untuk)?\s+(.+)$/i
    ) ||
    clean.match(/^(?:catatan|pengingat|reminder|todo|to-do)\s*:\s*(.+)$/i);

  if (addMatch && addMatch[1] && addMatch[1].trim().length >= 2) {
    const parsed = parseDueFromCommandText(addMatch[1]);
    const saved = await createUserPersonalTaskInStore({
      userId: params.actor.id,
      title: parsed.title,
      dueDate: parsed.dueDate,
      dueTime: parsed.dueTime,
      priority: parsed.priority,
    });
    const scheduleParts = [
      saved.dueDate ? `Tanggal: ${saved.dueDate}` : null,
      saved.dueTime ? `Pukul: ${saved.dueTime} WIB` : null,
      saved.priority === "high" ? "Prioritas: Tinggi" : null,
    ].filter(Boolean);

    return {
      answer: [
        `Siap, **${params.actor.fullName}**! Sudah saya catat ke daftar tugas/pengingat pribadi Anda:`,
        `- **${saved.title}**${scheduleParts.length > 0 ? ` (${scheduleParts.join(" · ")})` : ""}`,
        "",
        `Anda dapat melihat atau menandai tugas ini selesai kapan saja lewat Vira (ketik *"lihat tugas saya"* atau *"tandai ${saved.title} selesai"*).`,
      ].join("\n"),
      ctas: [{ label: "Kelola Agenda Pribadi di Vira", href: "/assistant" }],
      sources: [],
      tasksMutated: true,
    };
  }

  // B. Mark personal task done
  const doneMatch =
    clean.match(
      /^(?:tolong\s+)?(?:tandai|selesaikan|centang|ceklist|checklist)\s+(?:tugas(?:\s+pribadi)?|pengingat|reminder|catatan(?:\s+pribadi)?|agenda|to\s*-?\s*do)\s+(.+?)(?:\s+(?:sudah\s+)?selesai)?$/i
    ) ||
    clean.match(/^(?:selesai|done)\s*[:\-]?\s+(?:tugas|pengingat|catatan)?\s*(.+)$/i);

  if (doneMatch && doneMatch[1]) {
    const targetRaw = doneMatch[1].replace(/\s+selesai$/i, "").trim();
    const tasks =
      params.existingTasks || (await listUserPersonalTasksFromStore(params.actor.id, 100));
    const pending = tasks.filter((t) => t.status === "pending");
    let matched: PersonalTaskRecord | undefined;

    const numMatch = targetRaw.match(/^#?(\d+)$/);
    if (numMatch) {
      const idx = Number(numMatch[1]) - 1;
      if (idx >= 0 && idx < pending.length) matched = pending[idx];
    } else {
      const tLower = targetRaw.toLowerCase();
      matched = pending.find((t) => t.title.toLowerCase().includes(tLower));
    }

    if (!matched) {
      return {
        answer:
          pending.length === 0
            ? "Saat ini Anda tidak memiliki pengingat/tugas pribadi yang belum selesai."
            : `Saya belum menemukan pengingat pribadi aktif yang cocok dengan **"${targetRaw}"**. Saat ini ada ${pending.length} pengingat aktif:\n${pending
                .slice(0, 5)
                .map((t, i) => `${i + 1}. ${t.title}`)
                .join("\n")}`,
        ctas: [{ label: "Buka Asisten Vira", href: "/assistant" }],
        sources: [],
      };
    }

    await updateUserPersonalTaskStatusInStore({
      userId: params.actor.id,
      taskId: matched.id,
      status: "done",
    });
    return {
      answer: `Berhasil! Tugas pribadi **"${matched.title}"** sudah ditandai **Selesai** ✅. Sisa pengingat aktif Anda: **${Math.max(0, pending.length - 1)}**.`,
      ctas: [],
      sources: [],
      tasksMutated: true,
    };
  }

  // C. Delete personal task
  const delMatch = clean.match(
    /^(?:tolong\s+)?hapus\s+(?:tugas\s+pribadi|pengingat|reminder|catatan(?:\s+pribadi)?|agenda|to\s*-?\s*do)\s+(.+)$/i
  );
  if (delMatch && delMatch[1]) {
    const targetRaw = delMatch[1].trim();
    const tasks =
      params.existingTasks || (await listUserPersonalTasksFromStore(params.actor.id, 100));
    let matched: PersonalTaskRecord | undefined;
    const numMatch = targetRaw.match(/^#?(\d+)$/);
    if (numMatch) {
      const idx = Number(numMatch[1]) - 1;
      if (idx >= 0 && idx < tasks.length) matched = tasks[idx];
    } else {
      const tLower = targetRaw.toLowerCase();
      matched = tasks.find((t) => t.title.toLowerCase().includes(tLower));
    }

    if (!matched) {
      return {
        answer: `Tidak ditemukan catatan/pengingat pribadi yang cocok dengan **"${targetRaw}"**.`,
        ctas: [],
        sources: [],
      };
    }

    await deleteUserPersonalTaskInStore({
      userId: params.actor.id,
      taskId: matched.id,
    });
    return {
      answer: `Catatan/pengingat pribadi **"${matched.title}"** telah dihapus dari daftar Anda.`,
      ctas: [],
      sources: [],
      tasksMutated: true,
    };
  }

  return null;
}

function buildTraineeWorkloadSummary(params: {
  actor: UserAccount;
  snap: LMSStoreSnapshot;
  personalTasks: PersonalTaskRecord[];
  notifications: PersistentNotification[];
  visibleRooms: VirtualRoomDTO[];
}) {
  const { actor, snap, personalTasks, notifications, visibleRooms } = params;
  const myEnrs = snap.enrollments.filter(
    (e) => e.traineeId === actor.id && e.status !== "Cancelled"
  );
  const myEnrIds = new Set(myEnrs.map((e) => e.id));
  const myModIds = new Set(myEnrs.map((e) => e.moduleId));
  const modMap = new Map(snap.modules.map((m) => [m.id, m]));

  const targetedPkgIds = new Set(
    (snap.assessmentDistributions || [])
      .filter((d) => d.status === "published" && d.matchedUserIds.includes(actor.id))
      .map((d) => d.quizPackageId)
  );

  const actorNameLower = actor.fullName.trim().toLowerCase();
  const accessiblePkgs = snap.quizPackages.filter((pkg) => {
    if (resolveQuizPackageApprovalStatus(pkg) !== "Approved") return false;
    const mod = modMap.get(pkg.moduleId);
    if (mod && resolveModuleApprovalStatus(mod) !== "Approved") return false;
    const inEnrolled =
      myModIds.has(pkg.moduleId) ||
      (pkg.linkedModuleIds || []).some((mid) => myModIds.has(mid));
    const inDistribution = targetedPkgIds.has(pkg.id);
    const matchesRule =
      pkg.invitedAudience &&
      pkg.invitedAudience.mode === "targeted" &&
      matchUserAgainstInvitationRule(actor, pkg.invitedAudience, snap.jobPositions).matched;
    return inEnrolled || inDistribution || Boolean(matchesRule);
  });

  const pendingAssessments: Array<{
    title: string;
    category: string;
    reason: string;
    dueAt?: string;
  }> = [];
  const waitingReviewAssessments: string[] = [];
  let completedAssessmentCount = 0;

  for (const pkg of accessiblePkgs) {
    const subs = snap.assessmentSubmissions.filter(
      (s) =>
        (s.quizPackageId === pkg.id || (!s.quizPackageId && s.moduleId === pkg.moduleId && s.category === pkg.category)) &&
        ((s.enrollmentId && myEnrIds.has(s.enrollmentId)) ||
          s.participantName.trim().toLowerCase() === actorNameLower)
    );
    const activeSess = (snap.quizAttemptSessions || []).find(
      (s) =>
        s.traineeId === actor.id &&
        s.quizPackageId === pkg.id &&
        s.status === "active" &&
        (!s.expiresAt || Date.parse(s.expiresAt) > Date.now())
    );

    if (activeSess) {
      pendingAssessments.push({
        title: pkg.title,
        category: pkg.category,
        reason: "Sesi sedang aktif (belum dikumpulkan)",
        dueAt: pkg.dueAt || pkg.endAt,
      });
      continue;
    }

    if (subs.length === 0) {
      pendingAssessments.push({
        title: pkg.title,
        category: pkg.category,
        reason: `Belum dikerjakan (KKM ${pkg.passingGrade}%)`,
        dueAt: pkg.dueAt || pkg.endAt,
      });
      continue;
    }

    const bestScore = Math.max(...subs.map((s) => Number(s.score || 0)));
    const hasPendingReview = subs.some((s) => s.reviewStatus === "pending_review");
    if (hasPendingReview) {
      waitingReviewAssessments.push(`${pkg.title} (${pkg.category}) — Menunggu penilaian Trainer`);
    } else if (
      bestScore < pkg.passingGrade &&
      (!pkg.attemptLimit || subs.length < pkg.attemptLimit)
    ) {
      pendingAssessments.push({
        title: pkg.title,
        category: pkg.category,
        reason: `Nilai terbaik ${bestScore}% di bawah KKM ${pkg.passingGrade}% (bisa dicoba lagi)`,
        dueAt: pkg.dueAt || pkg.endAt,
      });
    } else {
      completedAssessmentCount += 1;
    }
  }

  const incompleteModules: string[] = [];
  for (const enr of myEnrs) {
    if (enr.status === "Completed" || enr.isPassed) continue;
    const mod = modMap.get(enr.moduleId);
    const modMaterials = snap.materials.filter((m) => m.moduleId === enr.moduleId);
    const doneIds = new Set(enr.completedMaterialIds || []);
    const remainingMats = modMaterials.filter((m) => !doneIds.has(m.id)).length;
    incompleteModules.push(
      `**${mod?.moduleTitle || `Modul #${enr.moduleId}`}** (${enr.status}${
        modMaterials.length > 0 ? `, sisa ${remainingMats}/${modMaterials.length} materi belum selesai` : ""
      })`
    );
  }

  const activeSchedules = snap.schedules.filter(
    (s) =>
      s.scheduleStatus !== "Cancelled" &&
      s.scheduleStatus !== "Completed" &&
      ((s.participantEnrollmentIds || []).some((id) => myEnrIds.has(id)) || myModIds.has(s.moduleId))
  );
  const activeRooms = visibleRooms.filter((r) => r.roomStatus !== "ended");
  const pendingPersonal = personalTasks.filter((t) => t.status === "pending");
  const unreadNotifs = notifications.filter((n) => !n.isRead);

  const hasPendingWork =
    pendingAssessments.length > 0 ||
    incompleteModules.length > 0 ||
    pendingPersonal.length > 0;

  const lines: string[] = [
    hasPendingWork
      ? `Ya, **${actor.fullName}**, berikut rincian tugas & agenda yang masih perlu Anda selesaikan saat ini:`
      : `Kabar baik, **${actor.fullName}**! Saat ini Anda **tidak memiliki tugas/kuis aktif maupun pengingat pribadi yang tertunda**.`,
    "",
  ];

  if (pendingAssessments.length > 0) {
    lines.push(`**1. Tugas, Quiz, TTS & Evaluasi Belum Selesai (${pendingAssessments.length}):**`);
    pendingAssessments.slice(0, 6).forEach((item, idx) => {
      lines.push(
        `${idx + 1}. **${item.title}** (${item.category}) — ${item.reason}${
          item.dueAt ? ` | Batas: ${item.dueAt}` : ""
        }`
      );
    });
    lines.push("");
  } else {
    lines.push(
      `**1. Tugas, Quiz & Evaluasi LMS:** Tidak ada yang tertunda (${completedAssessmentCount} selesai${
        waitingReviewAssessments.length > 0 ? `, ${waitingReviewAssessments.length} menunggu nilai Trainer` : ""
      }).`
    );
    if (waitingReviewAssessments.length > 0) {
      waitingReviewAssessments.slice(0, 4).forEach((w) => lines.push(`   • ${w}`));
    }
    lines.push("");
  }

  if (incompleteModules.length > 0) {
    lines.push(`**2. Modul & Materi Pelatihan Berjalan (${incompleteModules.length}):**`);
    incompleteModules.slice(0, 5).forEach((m, i) => lines.push(`${i + 1}. ${m}`));
    lines.push("");
  }

  if (activeSchedules.length > 0 || activeRooms.length > 0) {
    lines.push("**3. Jadwal Pelatihan & Kelas Online Mendatang:**");
    activeSchedules.slice(0, 4).forEach((s) => {
      lines.push(
        `- Batch **${s.batchCode}** (${modMap.get(s.moduleId)?.moduleTitle || "Modul"}) — ${s.startDate}, ${s.startTime}–${s.endTime}`
      );
    });
    activeRooms.slice(0, 4).forEach((r) => {
      lines.push(
        `- ${r.roomEngine === "local" ? "Kelas Online Local" : "Kelas Online"} **${r.roomName}** (Kode: \`${r.roomCode}\`, Status: ${r.roomStatus})`
      );
    });
    lines.push("");
  }

  if (pendingPersonal.length > 0) {
    lines.push(`**4. Catatan & Pengingat Pribadi Anda (${pendingPersonal.length}):**`);
    pendingPersonal.slice(0, 5).forEach((t, i) => {
      lines.push(
        `${i + 1}. **${t.title}**${t.dueDate || t.dueTime ? ` (${[t.dueDate, t.dueTime].filter(Boolean).join(" ")})` : ""}`
      );
    });
    lines.push("");
  }

  if (unreadNotifs.length > 0) {
    lines.push(`*Info tambahan: Anda memiliki **${unreadNotifs.length}** notifikasi sistem belum dibaca.*`);
  }

  return {
    answer: lines.join("\n").trim(),
    ctas: [
      { label: "Buka Materi & Kuis Saya", href: "/trainee-portal/learn" },
      ...(activeRooms.length > 0
        ? [{ label: "Buka Kelas Online Local", href: "/kelas-online-local" }]
        : []),
      { label: "Buka Portal Trainee", href: "/trainee-portal" },
    ],
    sources: [
      {
        title: "Ringkasan Tugas & Agenda Pribadi Trainee",
        sourceType: "personal_scope",
        snippet: `${pendingAssessments.length} assessment tertunda, ${incompleteModules.length} modul berjalan, ${pendingPersonal.length} pengingat pribadi.`,
        routeUrl: "/trainee-portal/learn",
      },
    ],
  };
}

function buildStaffWorkloadSummary(params: {
  actor: UserAccount;
  snap: LMSStoreSnapshot;
  personalTasks: PersonalTaskRecord[];
  notifications: PersistentNotification[];
  visibleRooms: VirtualRoomDTO[];
}) {
  const { actor, snap, personalTasks, notifications, visibleRooms } = params;
  const modMap = new Map(snap.modules.map((m) => [m.id, m]));
  const isTrainer = actor.role === "trainer";
  const isHeadAdmin = actor.role === "kepala_admin";

  const myTrainerScheduleModIds = new Set(
    snap.schedules.filter((s) => s.trainerId === actor.id).map((s) => s.moduleId)
  );
  const myOwnedModIds = new Set(
    snap.modules
      .filter(
        (m) =>
          m.ownerTrainerId === actor.id ||
          m.createdBy === actor.id ||
          myTrainerScheduleModIds.has(m.id)
      )
      .map((m) => m.id)
  );

  const pendingReviews = snap.assessmentSubmissions.filter((s) => {
    if (s.reviewStatus !== "pending_review") return false;
    if (!isTrainer) return true;
    const pkg = snap.quizPackages.find((p) => p.id === s.quizPackageId);
    return myOwnedModIds.has(s.moduleId) || pkg?.createdBy === actor.id;
  });

  const actionModules = snap.modules.filter((m) => {
    const st = resolveModuleApprovalStatus(m);
    if (isHeadAdmin) return st === "Pending Approval" || st === "Under Review";
    if (isTrainer) {
      return (m.ownerTrainerId === actor.id || m.createdBy === actor.id) &&
        (st === "Draft" || st === "Revision Required");
    }
    return st === "Draft" || st === "Revision Required";
  });

  const actionPrograms = (snap.tieredPrograms || []).filter((p) => {
    const st = resolveModuleApprovalStatus({ verificationStatus: p.approvalStatus || "Draft" });
    return isHeadAdmin
      ? st === "Pending Approval" || st === "Under Review"
      : st === "Draft" || st === "Revision Required";
  });

  const actionQuizzes = snap.quizPackages.filter((q) => {
    const st = resolveQuizPackageApprovalStatus(q);
    if (isHeadAdmin) return st === "Pending Approval" || st === "Under Review";
    if (isTrainer) return q.createdBy === actor.id && (st === "Draft" || st === "Revision Required");
    return st === "Draft" || st === "Revision Required";
  });

  const upcomingSchedules = snap.schedules.filter((s) => {
    if (s.scheduleStatus === "Cancelled" || s.scheduleStatus === "Completed") return false;
    return isTrainer ? s.trainerId === actor.id : true;
  });

  const activeRooms = visibleRooms.filter((r) => {
    if (r.roomStatus === "ended") return false;
    return isTrainer ? r.hostUserId === actor.id || r.createdBy === actor.id : true;
  });

  const pendingPersonal = personalTasks.filter((t) => t.status === "pending");
  const unreadNotifs = notifications.filter((n) => !n.isRead);

  const totalPendingCount =
    pendingReviews.length +
    actionModules.length +
    actionPrograms.length +
    actionQuizzes.length +
    pendingPersonal.length;

  const lines: string[] = [
    totalPendingCount > 0 || upcomingSchedules.length > 0 || activeRooms.length > 0
      ? `Halo **${actor.fullName}** (${getRoleIndonesianTitle(actor.role)}), berikut daftar tugas & tindak lanjut Anda saat ini:`
      : `Semua antrean LMS & tugas pribadi Anda sebagai **${getRoleIndonesianTitle(actor.role)}** saat ini sudah bersih ✅.`,
    "",
  ];

  if (isHeadAdmin) {
    lines.push(
      `**1. Antrean Head Admin Approval (${actionModules.length + actionPrograms.length + actionQuizzes.length}):**`
    );
    lines.push(
      `- Modul: **${actionModules.length}** | Program Future Leader: **${actionPrograms.length}** | Paket Assessment: **${actionQuizzes.length}**`
    );
    lines.push("");
  } else {
    lines.push(
      `**1. Modul & Assessment Perlu Tindak Lanjut (${actionModules.length + actionQuizzes.length} Draft/Revisi):**`
    );
    if (actionModules.length + actionQuizzes.length === 0) {
      lines.push("- Tidak ada modul atau paket quiz berstatus Draft/Revisi milik Anda.");
    } else {
      actionModules.slice(0, 3).forEach((m) =>
        lines.push(`- Modul **${m.moduleTitle}** (${resolveModuleApprovalStatus(m)})`)
      );
      actionQuizzes.slice(0, 3).forEach((q) =>
        lines.push(`- Assessment **${q.title}** (${resolveQuizPackageApprovalStatus(q)})`)
      );
    }
    lines.push("");
  }

  lines.push(`**2. Penilaian Peserta Menunggu Review (${pendingReviews.length}):**`);
  if (pendingReviews.length === 0) {
    lines.push("- Tidak ada jawaban Tugas/Essay/TTS yang menunggu penilaian.");
  } else {
    pendingReviews.slice(0, 5).forEach((r, i) => {
      lines.push(
        `${i + 1}. **${r.participantName}** — ${modMap.get(r.moduleId)?.moduleTitle || "Modul"} (${r.category})`
      );
    });
  }
  lines.push("");

  if (upcomingSchedules.length > 0 || activeRooms.length > 0) {
    lines.push("**3. Jadwal Mengajar & Kelas Online Aktif/Terjadwal:**");
    upcomingSchedules.slice(0, 4).forEach((s) =>
      lines.push(
        `- Batch **${s.batchCode}** (${modMap.get(s.moduleId)?.moduleTitle || "Modul"}) — ${s.startDate}, ${s.startTime}–${s.endTime}`
      )
    );
    activeRooms.slice(0, 4).forEach((r) =>
      lines.push(
        `- ${r.roomEngine === "local" ? "Kelas Online Local" : "Kelas Online"} **${r.roomName}** (Kode: \`${r.roomCode}\`, Status: ${r.roomStatus})`
      )
    );
    lines.push("");
  }

  if (pendingPersonal.length > 0) {
    lines.push(`**4. Catatan & Pengingat Pribadi Anda (${pendingPersonal.length}):**`);
    pendingPersonal.slice(0, 5).forEach((t, i) => {
      lines.push(
        `${i + 1}. **${t.title}**${t.dueDate || t.dueTime ? ` (${[t.dueDate, t.dueTime].filter(Boolean).join(" ")})` : ""}`
      );
    });
    lines.push("");
  }

  if (unreadNotifs.length > 0) {
    lines.push(`*Anda memiliki **${unreadNotifs.length}** notifikasi belum dibaca.*`);
  }

  const ctas: ChatCtaLink[] = [];
  if (isHeadAdmin) ctas.push({ label: "Buka Approval Center", href: "/approval" });
  if (pendingReviews.length > 0 || !isHeadAdmin) {
    ctas.push({ label: "Buka Manajemen Assessment", href: "/assessments" });
  }
  ctas.push({ label: "Buka Manajemen Modul", href: "/modules" });
  if (activeRooms.length > 0) {
    ctas.push({ label: "Buka Kelas Online Local", href: "/kelas-online-local" });
  }

  return {
    answer: lines.join("\n").trim(),
    ctas: ctas.slice(0, 3),
    sources: [
      {
        title: `Ringkasan Tugas Pribadi ${getRoleIndonesianTitle(actor.role)}`,
        sourceType: "personal_scope",
        snippet: `${pendingReviews.length} review menunggu, ${actionModules.length + actionQuizzes.length} item draft/revisi/approval, ${pendingPersonal.length} pengingat pribadi.`,
        routeUrl: isHeadAdmin ? "/approval" : "/assessments",
      },
    ],
  };
}

export async function tryHandleViraPersonalAssistant(
  ctx: PersonalAssistantContextData & { question: string }
): Promise<PersonalAssistantReply | null> {
  const clean = ctx.question.trim();
  const qNorm = normalizePhraseText(clean);
  const qCombined = `${clean.toLowerCase()} ${qNorm}`.trim();

  // 1. Safe Local Utilities (clock, calendar, arithmetic, percentages, durations)
  const utilReply = tryHandleLocalUtilities(clean);
  if (utilReply) return utilReply;

  // 2. Personal To-Do & Reminder Commands ("ingatkan saya...", "tandai selesai", "hapus pengingat")
  const crudReply = await tryHandlePersonalTaskCrud({
    question: clean,
    actor: ctx.actor,
    existingTasks: ctx.personalTasks,
  });
  if (crudReply) return crudReply;

  const isTutorialQuestion =
    /\b(?:cara|tutorial|panduan|langkah|bagaimana\s+cara)\b/i.test(qCombined) &&
    !/\b(?:tugas\s+saya|apakah\s+saya|cek\s+tugas|nilai\s+saya|jadwal\s+saya|briefing|ringkasan|status\s+saya|notifikasi\s+saya)\b/i.test(
      qCombined
    );
  if (isTutorialQuestion) {
    return null;
  }

  const [personalTasks, notifications, visibleRooms] = await Promise.all([
    ctx.personalTasks
      ? Promise.resolve(ctx.personalTasks)
      : listUserPersonalTasksFromStore(ctx.actor.id, 100).catch(() => []),
    ctx.notifications
      ? Promise.resolve(ctx.notifications)
      : listUserNotificationsFromStore(ctx.actor.id, 30).catch(() => []),
    ctx.visibleRooms
      ? Promise.resolve(ctx.visibleRooms)
      : listVisibleRoomsForUser(ctx.actor).catch(() => []),
  ]);

  // 3. Explicit List of Personal Tasks / Reminders / Notes
  if (
    /^(?:lihat|tampilkan|cek|daftar|list|apa\s+saja)?\s*(?:pengingat|reminder|catatan(?:\s+pribadi)?|to\s*-?\s*do(?:\s+list)?|agenda\s+pribadi)(?:\s+saya|\s+aku|\s+hari\s+ini)?\??$/i.test(
      qCombined
    )
  ) {
    const pending = personalTasks.filter((t) => t.status === "pending");
    const done = personalTasks.filter((t) => t.status === "done");
    if (personalTasks.length === 0) {
      return {
        answer:
          'Anda belum memiliki catatan atau pengingat pribadi. Ketik misalnya: **"Ingatkan saya besok jam 09:00 cek laporan training"** untuk membuatnya.',
        ctas: [],
        sources: [],
      };
    }
    const lines: string[] = [`Daftar catatan & pengingat pribadi Anda (**${ctx.actor.fullName}**):`, ""];
    if (pending.length > 0) {
      lines.push(`**Aktif / Belum Selesai (${pending.length}):**`);
      pending.forEach((t, i) => {
        lines.push(
          `${i + 1}. **${t.title}**${t.dueDate || t.dueTime ? ` — ${[t.dueDate, t.dueTime].filter(Boolean).join(" ")}` : ""}${t.priority === "high" ? " [Prioritas]" : ""}`
        );
      });
    } else {
      lines.push("**Aktif:** Tidak ada pengingat yang tertunda.");
    }
    if (done.length > 0) {
      lines.push("", `**Selesai (${done.length}):** ${done.slice(0, 3).map((d) => d.title).join(", ")}${done.length > 3 ? ", ..." : ""}`);
    }
    return { answer: lines.join("\n"), ctas: [], sources: [] };
  }

  // 4. Profile / Account / Identity query ("siapa saya", "info akun saya", "jabatan/department saya")
  if (
    /\b(?:siapa\s+(?:saya|aku)|profil\s+(?:saya|aku)|akun\s+(?:saya|aku)|(?:role|peran|jabatan|level|department|divisi)\s+(?:saya|aku))\b/i.test(
      qCombined
    )
  ) {
    const company = ctx.snap.companies.find((c) => c.id === ctx.actor.companyId)?.companyName || "-";
    const placement = ctx.snap.placements.find((p) => p.id === ctx.actor.placementId)?.placementName || "-";
    const jobPos = ctx.snap.jobPositions.find((j) => j.id === ctx.actor.jobPositionId);
    const jobLvl = ctx.snap.jobLevels.find((l) => l.id === ctx.actor.jobLevelId);
    return {
      answer: [
        `Berikut ringkasan profil akun Anda di LMS Megaversity:`,
        `- **Nama:** ${ctx.actor.fullName}`,
        `- **Email:** ${ctx.actor.email}`,
        `- **Peran / Role:** ${getRoleIndonesianTitle(ctx.actor.role)}`,
        `- **Perusahaan:** ${company}`,
        `- **System Operasi:** ${placement}`,
        `- **Department / Jabatan:** ${ctx.actor.division || jobPos?.department || "-"} / ${jobPos?.positionName || "-"}`,
        `- **Job Level:** ${jobLvl ? `${jobLvl.levelName} (Level ${jobLvl.levelRank})` : "-"}`,
      ].join("\n"),
      ctas: [{ label: "Buka Profil Saya", href: "/profile" }],
      sources: [],
    };
  }

  // 5. Notifications check
  if (/(?:notifikasi|notif|pemberitahuan|inbox\s+saya)/i.test(qCombined)) {
    const unread = notifications.filter((n) => !n.isRead);
    if (notifications.length === 0) {
      return {
        answer: "Anda belum memiliki notifikasi apa pun di LMS saat ini.",
        ctas: [],
        sources: [],
      };
    }
    const list = (unread.length > 0 ? unread : notifications).slice(0, 6);
    return {
      answer: [
        unread.length > 0
          ? `Anda memiliki **${unread.length}** notifikasi belum dibaca:`
          : `Semua notifikasi Anda sudah dibaca. Berikut **${list.length}** notifikasi terakhir:`,
        "",
        ...list.map(
          (n, idx) => `${idx + 1}. **[${n.category}] ${n.title}** — ${n.message} *(${n.createdAt})*`
        ),
      ].join("\n"),
      ctas: [],
      sources: [],
    };
  }

  // 6. Active Kelas Online / Virtual Meetings for User
  if (
    /\b(?:kelas\s+online|meeting|rapat|room)\b/i.test(qCombined) &&
    /\b(?:saya|aku|hari\s+ini|aktif|terbaru|daftar|apakah\s+ada)\b/i.test(qCombined)
  ) {
    const active = visibleRooms.filter((r) => r.roomStatus !== "ended");
    if (active.length === 0) {
      return {
        answer: "Saat ini belum ada sesi **Kelas Online** atau **Kelas Online Local** yang aktif atau dijadwalkan untuk akun Anda.",
        ctas: [
          { label: "Buka Kelas Online Local", href: "/kelas-online-local" },
          { label: "Buka Kelas Online", href: "/meetings" },
        ],
        sources: [],
      };
    }
    return {
      answer: [
        `Terdapat **${active.length}** ruang Kelas Online yang tersedia/terjadwal untuk Anda:`,
        "",
        ...active.slice(0, 6).map(
          (r, i) =>
            `${i + 1}. **${r.roomName}** (${r.roomEngine === "local" ? "Kelas Online Local" : "Kelas Online"}) — Kode: \`${r.roomCode}\` | Status: **${r.roomStatus}**${r.scheduledFor ? ` | Jadwal: ${r.scheduledFor}` : ""}`
        ),
      ].join("\n"),
      ctas: [
        { label: "Buka Kelas Online Local", href: "/kelas-online-local" },
        { label: "Buka Kelas Online", href: "/meetings" },
      ],
      sources: [],
    };
  }

  // 7. Trainee Schedule / Grades / Certificates specific queries
  if (ctx.actor.role === "trainee") {
    const myEnrs = ctx.snap.enrollments.filter(
      (e) => e.traineeId === ctx.actor.id && e.status !== "Cancelled"
    );
    const modMap = new Map(ctx.snap.modules.map((m) => [m.id, m]));

    if (
      /(?:jadwal|schedule|sesi\s+saya)/i.test(qCombined) &&
      !/(?:tugas|quiz|pekerjaan|ringkasan|briefing|agenda)/i.test(qCombined)
    ) {
      const myEnrIds = new Set(myEnrs.map((e) => e.id));
      const myModIds = new Set(myEnrs.map((e) => e.moduleId));
      const relevantSchedules = ctx.snap.schedules
        .filter(
          (s) =>
            s.scheduleStatus !== "Cancelled" &&
            ((s.participantEnrollmentIds || []).some((id) => myEnrIds.has(id)) ||
              myModIds.has(s.moduleId))
        )
        .slice(0, 6);

      if (relevantSchedules.length === 0) {
        return {
          answer:
            "Saat ini belum ada jadwal batch pelatihan aktif yang terhubung ke akun Anda. Silakan pantau menu Beranda Trainee atau tanyakan kepada Admin/Trainer.",
          ctas: [{ label: "Buka Portal Trainee", href: "/trainee-portal" }],
          sources: [
            {
              title: "Jadwal Pelatihan Pribadi Anda",
              sourceType: "personal_scope",
              snippet: "0 jadwal batch aktif ditemukan untuk akun Anda.",
              routeUrl: "/trainee-portal",
            },
          ],
        };
      }
      const lines = relevantSchedules.map(
        (s, idx) =>
          `${idx + 1}. **${s.batchCode}** (${modMap.get(s.moduleId)?.moduleTitle || "Modul"}) — Tanggal ${s.startDate}, pukul ${s.startTime}–${s.endTime} (${s.method})`
      );
      return {
        answer: `Berikut jadwal pelatihan aktif yang terdaftar untuk akun Anda (**${ctx.actor.fullName}**):\n\n${lines.join("\n")}`,
        ctas: [
          { label: "Buka Materi & Kuis Saya", href: "/trainee-portal/learn" },
          { label: "Kelas Online Local", href: "/kelas-online-local" },
        ],
        sources: [
          {
            title: "Data Jadwal Pelatihan Pribadi",
            sourceType: "personal_scope",
            snippet: `${relevantSchedules.length} jadwal terdaftar pada akun Anda.`,
            routeUrl: "/trainee-portal",
          },
        ],
      };
    }

    if (
      /(?:progres|nilai|sertifikat|modul\s+saya|transkrip|lulus)/i.test(qCombined) &&
      !/(?:tugas|quiz|pekerjaan|briefing|ringkasan|agenda)/i.test(qCombined)
    ) {
      if (myEnrs.length === 0) {
        return {
          answer:
            "Anda belum terdaftar pada modul pelatihan berstatus Approved saat ini. Silakan buka Portal Trainee untuk melihat modul yang tersedia atau menunggu penugasan.",
          ctas: [{ label: "Buka Portal Trainee", href: "/trainee-portal" }],
          sources: [
            {
              title: "Status Pendaftaran Modul Anda",
              sourceType: "personal_scope",
              snippet: "Belum ada enrollment modul aktif.",
              routeUrl: "/trainee-portal",
            },
          ],
        };
      }
      const lines = myEnrs.slice(0, 6).map((e, idx) => {
        const mod = modMap.get(e.moduleId);
        const certTxt =
          e.certificateStatus === "valid" && e.certificateNumber
            ? ` | Sertifikat: ${e.certificateNumber}`
            : e.certificateStatus === "revoked"
              ? " | Sertifikat: Dicabut"
              : "";
        return `${idx + 1}. **${mod?.moduleCode || ""} ${mod?.moduleTitle || "Modul"}** — Status: ${e.status} | Nilai Akhir: ${Number(e.finalGrade || 0).toFixed(1)} (${e.isPassed ? "Lulus" : "Proses"})${certTxt}`;
      });
      return {
        answer: `Ringkasan progres & nilai pembelajaran Anda (**${ctx.actor.fullName}**):\n\n${lines.join("\n")}`,
        ctas: [
          { label: "Lanjut Belajar", href: "/trainee-portal/learn" },
          { label: "Lihat Nilai & E-Sertifikat", href: "/trainee-portal/grades" },
        ],
        sources: [
          {
            title: "Transkrip & Enrollment Pribadi",
            sourceType: "personal_scope",
            snippet: `${myEnrs.length} modul terdaftar untuk akun Anda.`,
            routeUrl: "/trainee-portal/grades",
          },
        ],
      };
    }
  }

  // 8. Comprehensive Workload / Tasks / Daily Briefing across ALL 4 roles
  const wantsWorkloadOrBriefing =
    /\b(?:tugas|quiz|tts|games|ujian|pekerjaan|kerjaan|tanggungan|deadline|briefing|ringkasan\s+(?:hari\s+ini|saya|minggu)|agenda|to\s*-?\s*do|schedule|jadwal|evaluasi|nilai\s+peserta|approval|persetujuan|antrean|pending)\b/i.test(
      qCombined
    ) &&
    (/\b(?:saya|aku|anda|hari\s+ini|sekarang|masih\s+ada|belum\s+selesai|belum\s+dikerjakan|pending|antrean|ringkasan|briefing)\b/i.test(
      qCombined
    ) ||
      /^(?:cek\s+)?(?:tugas|agenda|briefing|jadwal|approval)\??$/i.test(clean.trim()));

  if (wantsWorkloadOrBriefing) {
    if (ctx.actor.role === "trainee") {
      return buildTraineeWorkloadSummary({
        actor: ctx.actor,
        snap: ctx.snap,
        personalTasks,
        notifications,
        visibleRooms,
      });
    }
    if (ctx.actor.role === "trainer" && /sertifikat/i.test(qCombined)) {
      const certs = await listTrainerCertificationsFromStore().catch(() => []);
      const myCerts = certs.filter((c) => c.trainerId === ctx.actor.id);
      if (myCerts.length > 0 && !/tugas|briefing|ringkasan/i.test(qCombined)) {
        return {
          answer: [
            `Anda memiliki **${myCerts.length}** Sertifikat Pemateri:`,
            "",
            ...myCerts.slice(0, 5).map(
              (c, i) =>
                `${i + 1}. **${c.certificateNumber}** — ${c.programTitle} (${c.materialTitle}, ${c.trainingDate}) [${c.status === "valid" ? "Valid" : "Dicabut"}]`
            ),
          ].join("\n"),
          ctas: [{ label: "Buka Sertifikat Pemateri", href: "/certifications" }],
          sources: [],
        };
      }
    }
    return buildStaffWorkloadSummary({
      actor: ctx.actor,
      snap: ctx.snap,
      personalTasks,
      notifications,
      visibleRooms,
    });
  }

  return null;
}
