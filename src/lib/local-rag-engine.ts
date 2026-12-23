import crypto from "node:crypto";
import type { LMSStoreSnapshot, UserAccount, UserRole } from "./lms-types";
import { hasPermission, isRouteAllowedForRole } from "./lms-rbac";
import { resolveModuleApprovalStatus } from "./lms-approval";
import { matchUserAgainstInvitationRule } from "./lms-audience";
import { evaluateMaterialLockState, formatDateTimeNow } from "./lms-engine";
import { sanitizePlainText } from "./lms-validation";
import { readFullSnapshotFromDb } from "./server-db";
import {
  getChatMessagesForSessionFromStore,
  listChatSessionsForUserFromStore,
  listUserPersonalTasksFromStore,
  readKbIndexFromStore,
  saveChatExchangeToStore,
  type ChatCtaLink,
  type ChatMessageRecord,
  type ChatSessionRecord,
  type ChatSourceCitation,
  type KbChunkRecord,
  type PersonalTaskRecord,
} from "./server-enhancement-store";
import { tryHandleViraPersonalAssistant } from "./vira-personal-assistant";
import {
  buildLocalEmbeddingVector,
  rebuildLocalKbIndex,
  tokenizeText,
} from "./kb-extractor";
import {
  normalizePhraseText,
  scoreFuzzyTokenAgainstChunk,
} from "./kb-query-normalizer";
import {
  generateViraLlmReply,
  getFreeLlmStatus,
  type FreeLlmChatTurn,
  type FreeLlmStatusSnapshot,
} from "./free-llm-client";
import { isActorInActiveLiveQuizSession } from "./server-live-quiz-service";

export const STRICT_UNAVAILABLE_RESPONSE =
  "Maaf, informasi tersebut belum tersedia dalam basis pengetahuan LMS. Silakan hubungi Admin atau Trainer untuk mendapatkan informasi lebih lanjut.";

export const GENERAL_LLM_OFFLINE_RESPONSE = [
  "Untuk pertanyaan umum di luar data LMS & asisten pribadi, layanan AI eksternal belum aktif atau sedang mencapai batas sementara.",
  "",
  "**Yang tetap bisa Vira bantu langsung sebagai Asisten Pribadi Anda:**",
  "1. Cek tanggungan kerja & tugas LMS (*\"apakah saya masih ada tugas?\"*, *\"briefing hari ini\"*).",
  "2. Catat & kelola pengingat pribadi (*\"ingatkan saya besok jam 09:00 cek laporan\"*, *\"daftar pengingat saya\"*).",
  "3. Cek jadwal, kelas online aktif, notifikasi, progres nilai, maupun hitungan/jam WIB.",
  "",
  "*Tip Admin: Untuk mengaktifkan jawaban AI topik bebas tanpa batas, tambahkan salah satu API key gratis (`GROQ_API_KEY` / `GEMINI_API_KEY` / `OPENROUTER_API_KEY`) atau jalankan `OLLAMA_BASE_URL` di `.env.local`.*",
].join("\n");

export const QUIZ_INTEGRITY_REFUSAL_RESPONSE =
  "Maaf, Vira tidak dapat memberikan kunci jawaban soal, bocoran jawaban kuis/ujian, membantu mengerjakan evaluasi aktif, maupun membuka nilai atau data akun peserta lain.";

export const ASSESSMENT_LOCKED_MESSAGE =
  "Vira dinonaktifkan sementara selama Anda sedang mengerjakan Quiz / Tugas / TTS / Games / Ujian. Selesaikan dan kumpulkan pekerjaan Anda terlebih dahulu.";

const QUIZ_ANSWER_LEAK_QUERY_RE =
  /(?:kunci\s+jawaban|bocoran\s+soal|jawaban\s+benar|jawaban\s+soal|kerjakan\s+(?:soal|quiz|kuis|tugas|ujian)|jawabkan\s+(?:soal|quiz|kuis|tugas|ujian)|bantu\s+jawab\s+(?:soal|quiz|kuis|tugas|ujian)|jawaban\s+(?:quiz|kuis|tts|tugas|ujian|pilihan\s+ganda|esay|essay)|nilai\s+peserta\s+lain|skor\s+trainee\s+lain|password\s+user)/i;

export async function getActiveAssessmentLockReason(
  actor: UserAccount,
  prefetchedSnap?: LMSStoreSnapshot
): Promise<string | null> {
  const snap = prefetchedSnap || (await readFullSnapshotFromDb({ forceFresh: false }));
  const nowMs = Date.now();
  const activeAttempt = (snap.quizAttemptSessions || []).find((s) => {
    if (s.traineeId !== actor.id || s.status !== "active") return false;
    const expMs = Date.parse(s.expiresAt);
    return !Number.isFinite(expMs) || expMs > nowMs;
  });
  if (activeAttempt) {
    return ASSESSMENT_LOCKED_MESSAGE;
  }
  const userEnrIds = new Set(
    snap.enrollments.filter((e) => e.traineeId === actor.id).map((e) => e.id)
  );
  const inLiveQuiz = await isActorInActiveLiveQuizSession(actor.fullName, userEnrIds);
  if (inLiveQuiz) {
    return ASSESSMENT_LOCKED_MESSAGE;
  }
  return null;
}

function normalizeDivision(val: string | undefined | null): string {
  return String(val || "").trim().toLowerCase();
}

function resolveUserDivision(actor: UserAccount, snap: LMSStoreSnapshot): string {
  if (actor.division?.trim()) return actor.division.trim();
  const pos = snap.jobPositions.find((p) => p.id === actor.jobPositionId);
  return pos?.department || "";
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
  }
  return dot;
}

export function isPrivilegedInternalDocRole(role: UserRole): boolean {
  return role === "trainer" || role === "admin" || role === "kepala_admin";
}

function sanitizeViraTextForRole(text: string, role: UserRole): string {
  if (isPrivilegedInternalDocRole(role)) return text;
  return text
    .replace(/^Berdasarkan dokumentasi internal[^\n:]*:\s*\n*/i, "")
    .replace(/\n*\*\*Referensi Terkait di LMS:\*\*[\s\S]*$/i, "")
    .replace(/\bdokumentasi internal\b/gi, "panduan LMS")
    .trim();
}

export function isChunkAllowedForActor(
  chunk: KbChunkRecord,
  actor: UserAccount,
  actorDivision: string,
  snap: LMSStoreSnapshot,
  enrolledModIds: Set<number>
): boolean {
  if (actor.accountStatus === "Pending Profile Completion") return false;
  if (chunk.approvalStatus !== "Approved") return false;
  if (!chunk.allowedRoles.includes(actor.role)) return false;

  if (actor.role === "kepala_admin") return true;

  if (chunk.sourceType === "library" || chunk.sourceType === "sop") {
    if (!isPrivilegedInternalDocRole(actor.role)) {
      return false;
    }
    if (actor.role === "admin" || hasPermission(actor.role, "manage_library")) {
      return true;
    }
    if (
      chunk.restrictedToDivision &&
      chunk.department &&
      normalizeDivision(chunk.department) !== normalizeDivision(actorDivision)
    ) {
      return false;
    }
  }

  if (
    actor.role === "trainee" &&
    (chunk.sourceType === "module" || chunk.sourceType === "material") &&
    chunk.moduleId
  ) {
    const mod = snap.modules.find((m) => m.id === chunk.moduleId);
    if (!mod || resolveModuleApprovalStatus(mod) !== "Approved") {
      return false;
    }
    if (mod.invitedAudience?.mode === "targeted" && !enrolledModIds.has(mod.id)) {
      const m = matchUserAgainstInvitationRule(
        actor,
        mod.invitedAudience,
        snap.jobPositions
      );
      if (!m.matched) return false;
    }

    // Never leak locked material content inside Vira RAG retrieval
    if (chunk.sourceType === "material") {
      const modId = Number(chunk.moduleId);
      const actorEnrs = snap.enrollments.filter(
        (e) => e.traineeId === actor.id && e.status !== "Cancelled"
      );
      const enr = actorEnrs.find((e) => e.moduleId === modId);
      if (!enr) return false;
      const matId = Number(chunk.documentId?.replace(/^mat-/, ""));
      const modMats = snap.materials.filter((m) => m.moduleId === modId);
      const targetMat = modMats.find((m) => m.id === matId);
      if (targetMat) {
        const lock = evaluateMaterialLockState({
          material: targetMat,
          module: mod,
          moduleMaterials: modMats,
          completedMaterialIds: enr.completedMaterialIds || [],
          enrollmentId: enr.id,
          enrollment: enr,
          submissions: snap.assessmentSubmissions.filter(
            (s) => s.enrollmentId === enr.id
          ),
          quizPackages: snap.quizPackages,
          learningAssignments: snap.learningAssignments || [],
          allEnrollments: actorEnrs,
          schedules: snap.schedules,
        });
        if (lock.locked) return false;
      }
    }
  }

  return true;
}

function filterAllowedCtas(
  links: ChatCtaLink[],
  role: UserRole
): ChatCtaLink[] {
  const dedup = new Map<string, ChatCtaLink>();
  for (const link of links) {
    if (!link.href || !link.href.startsWith("/")) continue;
    const basePath = link.href.split("?")[0].split("#")[0];
    if (!isRouteAllowedForRole(role, basePath)) continue;
    if (!dedup.has(basePath)) {
      dedup.set(basePath, link);
    }
  }
  return Array.from(dedup.values()).slice(0, 3);
}

function stripLeadingGreeting(raw: string): string {
  return raw
    .replace(
      /^(?:halo|hai|hello|hi|selamat\s+(?:pagi|siang|sore|malam)|permisi)\s*(?:vira\b)?[\s,!.:-]*/i,
      ""
    )
    .trim();
}

function getRoleDisplayName(role: UserRole): string {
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

function buildViraGreetingOrHelpAnswer(params: {
  question: string;
  actor: UserAccount;
}): { answer: string; ctas: ChatCtaLink[] } | null {
  const clean = params.question.trim();
  const qLower = clean.toLowerCase();
  const stripped = stripLeadingGreeting(clean).toLowerCase();
  const normStripped = normalizePhraseText(stripped || clean);
  const canSeeDocs = isPrivilegedInternalDocRole(params.actor.role);

  const isGreetingOnly =
    /^(?:halo|hai|hello|hi|selamat\s+(?:pagi|siang|sore|malam)|permisi|p+)(?:\s+vira)?[!.\s]*$/i.test(
      qLower
    );
  const isThanks =
    /^(?:terima\s*kasih|trima\s*kasih|makasih|mksh|thx|tq|tks|thanks|thank\s*you|ok+\s*(?:vira)?|oke+\s*(?:vira)?|siap\s*(?:vira)?)[!.\s]*$/i.test(
      qLower
    ) || /^(?:terimakasih|makasih)(?:\s+vira)?$/i.test(normStripped);
  const isIdentityOrHelp =
    /^(?:siapa\s+(?:kamu|anda|vira)|kamu\s+siapa|vira\s+itu\s+apa|apa\s+(?:tugas|fungsi)\s+(?:kamu|vira)|(?:bisa|dapat)\s+(?:bantu|menjawab)\s+apa(?:\s+saja)?|bantuan|help|menu\s+apa\s+saja)\??[!.\s]*$/i.test(
      stripped || qLower
    ) ||
    /^(?:siapa\s+(?:kamu|anda|vira)|kamu\s+siapa|vira\s+(?:bisa|dapat)\s+apa|bisa\s+bantu\s+apa(?:\s+saja)?|bantuan|help)$/i.test(
      normStripped
    );

  if (!isGreetingOnly && !isThanks && !isIdentityOrHelp) {
    return null;
  }

  if (isThanks) {
    return {
      answer: canSeeDocs
        ? `Sama-sama, **${params.actor.fullName}**! Saya **Vira** (Virtual Assistant Megaversity). Jika ada pertanyaan lain seputar panduan LMS, dokumentasi internal, kelas online, maupun topik umum lainnya, silakan tanyakan kapan saja.`
        : `Sama-sama, **${params.actor.fullName}**! Saya **Vira** (Virtual Assistant Megaversity). Jika ada pertanyaan lain seputar panduan LMS, materi pelatihan Anda, kelas online, maupun topik umum lainnya, silakan tanyakan kapan saja.`,
      ctas: [],
    };
  }

  const roleCtasByRole: Record<UserRole, ChatCtaLink[]> = {
    kepala_admin: [
      { label: "Buka Approval Center", href: "/approval" },
      { label: "Buka Sertifikat Pemateri", href: "/certifications" },
      { label: "Buka Manajemen Assessment", href: "/assessments" },
    ],
    admin: [
      { label: "Buka Manajemen Assessment", href: "/assessments" },
      { label: "Buka Jadwal Pelatihan", href: "/schedule" },
      { label: "Buka Sertifikat Pemateri", href: "/certifications" },
    ],
    trainer: [
      { label: "Buka Manajemen Modul", href: "/modules" },
      { label: "Buka Manajemen Assessment", href: "/assessments" },
      { label: "Buka Kelas Online Local", href: "/kelas-online-local" },
    ],
    trainee: [
      { label: "Buka Portal Trainee", href: "/trainee-portal" },
      { label: "Buka Kelas Online Local", href: "/kelas-online-local" },
      { label: "Buka Profil Saya", href: "/profile" },
    ],
  };

  return {
    answer: canSeeDocs
      ? [
          `Halo **${params.actor.fullName}**! Saya **Vira**, **Virtual Assistant Megaversity** untuk peran Anda (**${getRoleDisplayName(params.actor.role)}**).`,
          "",
          "Saya dapat membantu Anda dengan:",
          "1. Panduan penggunaan fitur LMS, dokumentasi internal, dan prosedur SOP di Pustaka Kerja.",
          "2. Asisten pribadi harian: cek tanggungan tugas/review/approval (*\"apakah saya masih ada tugas?\"*), jadwal, notifikasi, serta catat pengingat (*\"ingatkan saya ...\"*).",
          "3. Pencarian materi berstatus Approved, perhitungan cepat, maupun pertanyaan umum melalui asisten AI Vira.",
        ].join("\n")
      : [
          `Halo **${params.actor.fullName}**! Saya **Vira**, **Virtual Assistant Megaversity** untuk peran Anda (**${getRoleDisplayName(params.actor.role)}**).`,
          "",
          "Saya dapat membantu Anda dengan:",
          "1. Asisten pribadi harian: cek tugas/kuis aktif (*\"apakah saya masih ada tugas?\"*), jadwal pelatihan, nilai, e-sertifikat, dan catat pengingat pribadi (*\"ingatkan saya ...\"*).",
          "2. Panduan penggunaan fitur LMS (Portal Trainee, Profil Saya & Photo Profile, serta Kelas Online Local).",
          "3. Materi berstatus Approved, hitungan cepat/konversi waktu, maupun pertanyaan umum lainnya.",
        ].join("\n"),
    ctas: filterAllowedCtas(roleCtasByRole[params.actor.role] || [], params.actor.role),
  };
}

function getSuggestedButtonLabel(routeUrl: string): string {
  switch (routeUrl.split("?")[0]) {
    case "/trainee-portal":
      return "Buka Portal Trainee";
    case "/trainee-portal/learn":
      return "Buka Materi & Kuis";
    case "/trainee-portal/grades":
      return "Lihat Nilai & Sertifikat";
    case "/approval":
      return "Buka Approval Center";
    case "/assessments":
      return "Buka Manajemen Assessment";
    case "/certifications":
      return "Buka Sertifikat Pemateri";
    case "/modules":
      return "Buka Manajemen Modul";
    case "/schedule":
      return "Buka Jadwal Pelatihan";
    case "/library":
      return "Buka Pustaka Kerja";
    case "/meetings":
      return "Buka Kelas Online";
    case "/kelas-online-local":
      return "Buka Kelas Online Local";
    case "/users-data":
      return "Buka Data Peserta";
    case "/settings":
      return "Buka Pengaturan LMS";
    case "/profile":
      return "Buka Profil Saya";
    default:
      if (routeUrl.startsWith("/library/")) return "Buka Dokumen Pustaka";
      return "Buka Halaman Terkait";
  }
}

export async function askLocalLmsChatbot(params: {
  actor: UserAccount;
  question: string;
  sessionId?: string;
}): Promise<{
  session: ChatSessionRecord;
  userMessage: ChatMessageRecord;
  assistantMessage: ChatMessageRecord;
  llmStatus: FreeLlmStatusSnapshot;
  llmUsed?: { provider: string; providerLabel: string; model: string } | null;
  tasksMutated?: boolean;
  personalTasks?: PersonalTaskRecord[];
}> {
  const { actor } = params;
  const cleanQuestion = sanitizePlainText(params.question, 1000);
  if (!hasPermission(actor.role, "use_ai_chatbot")) {
    throw new Error("Akun Anda tidak memiliki izin mengakses Vira (Virtual Assistant Megaversity).");
  }

  const snapForLock = await readFullSnapshotFromDb({ forceFresh: false });
  const lockReason = await getActiveAssessmentLockReason(actor, snapForLock);
  if (lockReason) {
    throw new Error(`VIRA_ASSESSMENT_LOCKED:${lockReason}`);
  }

  const now = formatDateTimeNow();
  const sessionId =
    params.sessionId && /^chat-[A-Za-z0-9_-]{4,64}$/.test(params.sessionId)
      ? params.sessionId
      : `chat-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;

  const existingSessions = await listChatSessionsForUserFromStore(actor.id);
  const existingSession = existingSessions.find((s) => s.id === sessionId);
  const session: ChatSessionRecord = existingSession
    ? { ...existingSession, updatedAt: now }
    : {
      id: sessionId,
      userId: actor.id,
      userRole: actor.role,
      title: cleanQuestion.slice(0, 72) || "Konsultasi LMS",
      createdAt: now,
      updatedAt: now,
    };

  const userMessage: ChatMessageRecord = {
    id: `cmsg-${Date.now()}-u`,
    sessionId,
    userId: actor.id,
    role: "user",
    content: cleanQuestion,
    sources: [],
    ctaLinks: [],
    grounded: true,
    createdAt: now,
  };

  let answerText = STRICT_UNAVAILABLE_RESPONSE;
  let sources: ChatSourceCitation[] = [];
  let ctaLinks: ChatCtaLink[] = [];
  let grounded = false;
  let tasksMutated = false;
  let llmUsed: { provider: string; providerLabel: string; model: string } | null = null;
  const normalizedQuestion = normalizePhraseText(cleanQuestion);

  // 1. Guard: reject empty queries or cheating / answer-key / other-user PII queries (allow general / out-of-LMS questions!)
  if (!cleanQuestion || cleanQuestion.length < 2) {
    answerText = "Silakan ketikkan pertanyaan Anda agar Vira dapat membantu.";
    grounded = false;
  } else if (
    QUIZ_ANSWER_LEAK_QUERY_RE.test(cleanQuestion) ||
    QUIZ_ANSWER_LEAK_QUERY_RE.test(normalizedQuestion)
  ) {
    answerText = QUIZ_INTEGRITY_REFUSAL_RESPONSE;
    grounded = false;
  } else {
    const greetingRes = buildViraGreetingOrHelpAnswer({
      question: cleanQuestion,
      actor,
    });

    if (greetingRes) {
      answerText = greetingRes.answer;
      ctaLinks = greetingRes.ctas;
      grounded = true;
    } else {
      const effectiveQuestion = stripLeadingGreeting(cleanQuestion) || cleanQuestion;
      const normalizedEffective = normalizePhraseText(effectiveQuestion);
      const [snap, kb, priorMessages] = await Promise.all([
        readFullSnapshotFromDb({ forceFresh: false }),
        readKbIndexFromStore(),
        existingSession
          ? getChatMessagesForSessionFromStore(sessionId, actor.id).catch(() => [])
          : Promise.resolve([]),
      ]);

      let chunks = kb.chunks;
      if (chunks.length === 0 || !chunks.some((c) => c.documentId === "guide-profile-avatar")) {
        await rebuildLocalKbIndex();
        chunks = (await readKbIndexFromStore()).chunks;
      }

      // Check Personal Assistant capabilities first (workloads, tasks, schedules, approvals, reminders, clock, math)
      const personalRes = await tryHandleViraPersonalAssistant({
        question: effectiveQuestion,
        actor,
        snap,
      });

      if (personalRes) {
        answerText = personalRes.answer;
        sources = personalRes.sources;
        ctaLinks = filterAllowedCtas(personalRes.ctas, actor.role);
        grounded = true;
        if (personalRes.tasksMutated) {
          tasksMutated = true;
        }

        // Preserve exact structured lists / task confirmations; optionally polish short single-block replies only when configured
        const isStructuredOrMutated =
          Boolean(personalRes.tasksMutated) ||
          personalRes.answer.includes("\n**") ||
          personalRes.answer.includes("\n- ") ||
          personalRes.answer.includes("\n1. ");
        if (!isStructuredOrMutated) {
          const historyTurns: FreeLlmChatTurn[] = priorMessages
            .slice(-4)
            .map((m) => ({ role: m.role, content: m.content }));
          const roleLabel = getRoleDisplayName(actor.role);
          const llmPersonal = await generateViraLlmReply({
            systemPrompt: [
              "Anda adalah Vira, Virtual Assistant Megaversity pada LMS PT. Cemerlang Multimedia / Megavision.",
              `Pengguna yang bertanya: ${actor.fullName} (Peran: ${roleLabel}).`,
              "Jawab HANYA berdasarkan DATA PERSONAL LMS pengguna di bawah ini dengan ramah, ringkas, dan akurat.",
              "Dilarang menambah fakta atau angka yang tidak ada di data.",
            ].join("\n"),
            userPrompt: `DATA PERSONAL LMS:\n${personalRes.answer}\n\nPERTANYAAN PENGGUNA:\n${effectiveQuestion}`,
            history: historyTurns,
            allowAnonymousFallback: false,
          });
          if (llmPersonal) {
            answerText = llmPersonal.text;
            llmUsed = {
              provider: llmPersonal.provider,
              providerLabel: llmPersonal.providerLabel,
              model: llmPersonal.model,
            };
          }
        }
      } else {
        const actorDiv = resolveUserDivision(actor, snap);
        const enrolledModIds = new Set(
          snap.enrollments
            .filter((e) => e.traineeId === actor.id && e.status !== "Cancelled")
            .map((e) => e.moduleId)
        );

        const allowedChunks = chunks.filter((c) =>
          isChunkAllowedForActor(c, actor, actorDiv, snap, enrolledModIds)
        );

        const qTokens = Array.from(new Set(tokenizeText(effectiveQuestion)));
        const qVec = buildLocalEmbeddingVector(tokenizeText(effectiveQuestion));
        const qLower = effectiveQuestion.toLowerCase();

        const META_INTENT_TOKENS = new Set([
          "tutorial",
          "panduan",
          "prosedur",
          "cara",
          "langkah",
          "daftar",
          "list",
          "info",
          "informasi",
          "tentang",
          "mengenai",
          "terkait",
          "apakah",
          "berapa",
          "dimana",
          "kapan",
          "siapa",
          "tolong",
          "jelaskan",
          "ceritakan",
          "berikan",
          "carikan",
          "bantu",
          "minta",
          "lihat",
          "fungsi",
          "menu",
          "halaman",
          "fitur",
          "lms",
          "megavision",
          "megaversity",
          "vira",
          "punya",
          "pengertian",
          "definisi",
          "sejarah",
          "contoh",
          "buatkan",
          "tuliskan",
          "hitung",
          "tips",
          "perbedaan",
          "arti",
          "kenapa",
          "mengapa",
          "bagaimana",
        ]);

        const rawSubjectTokens = qTokens.filter((t) => !META_INTENT_TOKENS.has(t));
        const subjectTokens = rawSubjectTokens.length > 0 ? rawSubjectTokens : qTokens;

        const scored = allowedChunks
          .map((chunk) => {
            const chunkTokSet = new Set(chunk.tokens);
            let tokenMatches = 0;
            for (const qt of qTokens) {
              tokenMatches += scoreFuzzyTokenAgainstChunk(qt, chunkTokSet, chunk.tokens);
            }

            let subjectMatches = 0;
            for (const st of subjectTokens) {
              subjectMatches += scoreFuzzyTokenAgainstChunk(st, chunkTokSet, chunk.tokens);
            }

            const keywordCoverage =
              qTokens.length > 0 ? tokenMatches / qTokens.length : 0;
            const subjectCoverage =
              subjectTokens.length > 0 ? subjectMatches / subjectTokens.length : 0;
            const cos = cosineSimilarity(qVec, chunk.embedding);
            const titleLower = chunk.heading.toLowerCase();
            const titleNorm = normalizePhraseText(chunk.heading);
            const titleBoost = subjectTokens.some(
              (st) => st.length >= 3 && (titleLower.includes(st) || titleNorm.includes(st))
            )
              ? 0.14
              : 0;
            const chunkNorm = normalizePhraseText(chunk.chunkText);
            const exactSubBoost =
              (qLower.length >= 6 && chunk.chunkText.toLowerCase().includes(qLower)) ||
              (normalizedEffective.length >= 6 && chunkNorm.includes(normalizedEffective))
                ? 0.2
                : 0;

            const score =
              cos * 0.3 +
              subjectCoverage * 0.45 +
              keywordCoverage * 0.15 +
              titleBoost +
              exactSubBoost;
            return { chunk, score, tokenMatches, subjectMatches, subjectCoverage };
          })
          .filter((r) => {
            if (rawSubjectTokens.length > 0) {
              const minSubj = rawSubjectTokens.length === 1 ? 0.7 : 0.9;
              const minCov = rawSubjectTokens.length >= 2 ? 0.55 : 0.7;
              return r.subjectMatches >= minSubj && r.subjectCoverage >= minCov;
            }
            return r.tokenMatches >= (qTokens.length <= 2 ? 0.65 : 1);
          })
          .sort((a, b) => b.score - a.score);

        const topHits = scored.slice(0, 4);
        const best = topHits[0];
        const canSeeInternalDocs = isPrivilegedInternalDocRole(actor.role);
        const roleLabel = getRoleDisplayName(actor.role);
        const historyTurns: FreeLlmChatTurn[] = priorMessages
          .slice(-4)
          .map((m) => ({ role: m.role, content: m.content }));

        // If no strong KB hit -> route seamlessly to General Knowledge / Open-Topic Assistant mode via Free LLM
        if (!best || best.score < 0.30) {
          const cleanLower = cleanQuestion.toLowerCase().replace(/[^a-z0-9\s]+/g, " ").replace(/\s+/g, " ").trim();
          const hasNormalizationHint =
            Boolean(normalizedQuestion) && normalizedQuestion !== cleanLower;

          const generalSystemPrompt = [
            "Anda adalah Vira, Virtual Assistant Megaversity pada LMS PT. Cemerlang Multimedia / Megavision.",
            `Pengguna saat ini: ${actor.fullName} (Peran: ${roleLabel}).`,
            "ATURAN:",
            "1. Jawab pertanyaan pengguna dengan ramah, jelas, akurat, dan membantu — termasuk pertanyaan pengetahuan umum, pekerjaan sehari-hari, teknologi, bahasa, maupun topik di luar LMS.",
            "2. Pahami singkatan informal bahasa Indonesia/Inggris (seperti 'gmna', 'gmn', 'yg', 'utk', 'pp', 'foto/photo'), istilah alternatif, atau typo secara natural.",
            "3. DILARANG memberikan kunci jawaban soal quiz/ujian LMS, membantu berbuat curang pada evaluasi aktif, atau mengarang data nilai/jadwal/sertifikat internal LMS.",
            canSeeInternalDocs
              ? "4. Jika pertanyaan tampaknya menanyakan dokumen internal LMS spesifik namun tidak ditemukan di ringkasan ini, sarankan pengguna membuka Pustaka Kerja atau menanyakan dengan kata kunci yang lebih spesifik."
              : "4. DILARANG membagikan, mengutip, atau merujuk 'dokumentasi internal', SOP internal, maupun isi Pustaka Kerja perusahaan kepada Trainee. Jika pengguna meminta dokumen internal tersebut, jelaskan bahwa dokumentasi internal hanya dapat diakses oleh Trainer, Admin, atau Head Admin.",
            "5. Jawab dengan terstruktur dan ringkas dalam Bahasa Indonesia (atau ikuti bahasa yang diminta pengguna bila meminta terjemahan).",
          ].join("\n");

          const llmGeneral = await generateViraLlmReply({
            systemPrompt: generalSystemPrompt,
            userPrompt: hasNormalizationHint
              ? `${cleanQuestion}\n\n[Pemahaman singkatan/variasi kata pengguna: ${normalizedQuestion}]`
              : cleanQuestion,
            history: historyTurns,
            allowAnonymousFallback: true,
          });

          if (llmGeneral) {
            answerText = sanitizeViraTextForRole(llmGeneral.text, actor.role);
            llmUsed = {
              provider: llmGeneral.provider,
              providerLabel: llmGeneral.providerLabel,
              model: llmGeneral.model,
            };
            sources = [];
            ctaLinks = [];
            grounded = true;
          } else {
            answerText = GENERAL_LLM_OFFLINE_RESPONSE;
            sources = [];
            ctaLinks = [];
            grounded = false;
          }
        } else {
          const usableHits = topHits.filter((h) => h.score >= Math.max(0.24, best.score * 0.55));
          const contextBlocks = usableHits.map(
            (h, idx) => `[Sumber ${idx + 1}: ${h.chunk.heading}]\n${h.chunk.chunkText}`
          );
          const hasRestrictedDocs = usableHits.some(
            (h) =>
              h.chunk.restrictedToDivision ||
              h.chunk.sourceType === "library" ||
              h.chunk.sourceType === "sop"
          );

          const systemPrompt = [
            "Anda adalah Vira, Virtual Assistant Megaversity pada LMS PT. Cemerlang Multimedia / Megavision.",
            "ATURAN:",
            canSeeInternalDocs
              ? "1. Prioritaskan menjawab secara akurat berdasarkan KONTEKS LMS di bawah ini (panduan fitur, dokumentasi internal & SOP di Pustaka Kerja, modul Approved, jadwal, evaluasi, sertifikasi)."
              : "1. Prioritaskan menjawab secara akurat berdasarkan KONTEKS LMS untuk Trainee di bawah ini (panduan fitur LMS, Profil Saya, Kelas Online Local, dan materi modul Approved milik pengguna). JANGAN pernah membagikan, menyebut, atau mengutip 'dokumentasi internal', SOP internal, maupun Pustaka Kerja perusahaan.",
            "2. Pahami singkatan informal, variasi ejaan (misalnya foto/photo, vn/audio), maupun typo pengguna secara fleksibel.",
            "3. DILARANG keras membocorkan kunci jawaban soal, membantu mengerjakan kuis/ujian peserta, atau membuka data nilai peserta lain.",
            `4. Peran pengguna saat ini adalah: ${roleLabel}. Jangan arahkan ke menu/halaman yang tidak sesuai perannya.`,
            "5. Jika pertanyaan juga menyinggung hal di luar konteks LMS di bawah ini, Anda tetap boleh melengkapi jawaban dengan penjelasan umum yang akurat tanpa mengarang data internal LMS.",
            "6. Jawab dengan ramah sebagai Vira, terstruktur, ringkas, dan jelas dalam Bahasa Indonesia.",
          ].join("\n");

          const userPrompt = `KONTEKS LMS:\n${contextBlocks.join("\n\n---\n\n")}\n\nPERTANYAAN PENGGUNA:\n${effectiveQuestion}`;

          const llmRes = await generateViraLlmReply({
            systemPrompt,
            userPrompt,
            history: historyTurns,
            allowAnonymousFallback: !hasRestrictedDocs,
          });

          if (llmRes) {
            answerText = sanitizeViraTextForRole(llmRes.text, actor.role);
            llmUsed = {
              provider: llmRes.provider,
              providerLabel: llmRes.providerLabel,
              model: llmRes.model,
            };
          } else {
            // Structured grounded synthesis: internal docs attribution shown strictly to Trainer/Admin/Head Admin only
            const primary = usableHits[0].chunk;
            if (canSeeInternalDocs) {
              const extraSnippets = usableHits
                .slice(1, 3)
                .filter((h) => h.chunk.documentId !== primary.documentId)
                .map((h) => `- **${h.chunk.heading}**: ${h.chunk.chunkText.split("\n").slice(0, 3).join(" ")}`);

              answerText = [
                `Berdasarkan dokumentasi internal **${primary.heading}**:`,
                "",
                primary.chunkText,
                ...(extraSnippets.length > 0 ? ["", "**Referensi Terkait di LMS:**", ...extraSnippets] : []),
              ].join("\n");
            } else {
              answerText = primary.chunkText;
            }
          }

          sources = canSeeInternalDocs
            ? usableHits.map((h) => ({
                title: h.chunk.heading,
                sourceType: h.chunk.sourceType,
                snippet: h.chunk.chunkText.slice(0, 180),
                routeUrl: h.chunk.routeUrl,
              }))
            : [];

          const rawCtas: ChatCtaLink[] = [];
          for (const h of usableHits) {
            if (h.chunk.routeUrl) {
              rawCtas.push({
                label: getSuggestedButtonLabel(h.chunk.routeUrl),
                href: h.chunk.routeUrl,
              });
            }
          }
          ctaLinks = filterAllowedCtas(rawCtas, actor.role);
          grounded = true;
        }
      }
    }
  }

  if (!isPrivilegedInternalDocRole(actor.role)) {
    answerText = sanitizeViraTextForRole(answerText, actor.role);
    sources = [];
  }

  const assistantMessage: ChatMessageRecord = {
    id: `cmsg-${Date.now()}-a`,
    sessionId,
    userId: actor.id,
    role: "assistant",
    content: answerText,
    sources,
    ctaLinks,
    grounded,
    createdAt: formatDateTimeNow(),
  };

  await saveChatExchangeToStore({
    session,
    newMessages: [userMessage, assistantMessage],
  });

  const personalTasks = tasksMutated
    ? await listUserPersonalTasksFromStore(actor.id, 100).catch(() => undefined)
    : undefined;

  return {
    session,
    userMessage,
    assistantMessage,
    llmStatus: getFreeLlmStatus(),
    llmUsed,
    tasksMutated,
    personalTasks,
  };
}

export async function getChatbotStateForActor(params: {
  actor: UserAccount;
  sessionId?: string;
}): Promise<{
  sessions: ChatSessionRecord[];
  activeSessionId: string | null;
  messages: ChatMessageRecord[];
  kbStats: { documentCount: number; chunkCount: number };
  llmStatus: FreeLlmStatusSnapshot;
  personalTasks: PersonalTaskRecord[];
  assessmentLocked: boolean;
  assessmentLockMessage?: string;
}> {
  const [lockReason, sessions, kb, personalTasks] = await Promise.all([
    getActiveAssessmentLockReason(params.actor),
    listChatSessionsForUserFromStore(params.actor.id),
    readKbIndexFromStore(),
    listUserPersonalTasksFromStore(params.actor.id, 100).catch(() => []),
  ]);
  if (lockReason) {
    return {
      sessions: [],
      activeSessionId: null,
      messages: [],
      kbStats: {
        documentCount: kb.documents.length,
        chunkCount: kb.chunks.length,
      },
      llmStatus: getFreeLlmStatus(),
      personalTasks: [],
      assessmentLocked: true,
      assessmentLockMessage: lockReason,
    };
  }
  const activeSessionId = params.sessionId || sessions[0]?.id || null;
  const rawMessages = activeSessionId
    ? await getChatMessagesForSessionFromStore(activeSessionId, params.actor.id)
    : [];
  const messages = isPrivilegedInternalDocRole(params.actor.role)
    ? rawMessages
    : rawMessages.map((m) =>
        m.role === "assistant"
          ? {
              ...m,
              content: sanitizeViraTextForRole(m.content, params.actor.role),
              sources: [],
            }
          : m
      );
  return {
    sessions,
    activeSessionId,
    messages,
    kbStats: {
      documentCount: kb.documents.length,
      chunkCount: kb.chunks.length,
    },
    llmStatus: getFreeLlmStatus(),
    personalTasks,
    assessmentLocked: false,
  };
}
