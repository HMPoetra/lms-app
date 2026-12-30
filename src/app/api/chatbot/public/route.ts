import { NextResponse } from "next/server";
import {
  askLocalLmsChatbot,
  getActiveAssessmentLockReason,
} from "@/lib/local-rag-engine";
import {
  generateViraLlmReply,
  getFreeLlmStatus,
  type FreeLlmChatTurn,
} from "@/lib/free-llm-client";
import { sanitizePlainText } from "@/lib/lms-validation";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  getClientIpFromHeaders,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

interface PublicCtaLink {
  label: string;
  href: string;
}

const PUBLIC_SENSITIVE_OR_INTERNAL_RE =
  /\b(nik|ktp|password|kata\s*sandi|token|kunci\s*jawaban|bocoran|soal\s*quiz|daftar\s*peserta|gaji|email\s*peserta|sop\s*internal|pustaka\s*kerja|draft\s*program)\b/i;

function buildDeterministicPublicViraReply(question: string): {
  answer: string;
  ctaLinks: PublicCtaLink[];
  grounded: boolean;
} | null {
  const q = question.toLowerCase();

  if (
    PUBLIC_SENSITIVE_OR_INTERNAL_RE.test(q)
  ) {
    return {
      answer: [
        "Untuk menjaga keamanan data perusahaan, informasi internal (seperti SOP Pustaka Kerja, data peserta, NIK, materi modul privat, dan konten evaluasi) hanya tersedia setelah Anda **masuk ke akun LMS** sesuai peran masing-masing.",
        "",
        "Silakan masuk terlebih dahulu melalui halaman Login, atau gunakan menu **Cek Sertifikat** untuk verifikasi publik.",
      ].join("\n"),
      ctaLinks: [
        { label: "Masuk Portal LMS", href: "/login" },
        { label: "Cek Keaslian Sertifikat", href: "#cek-sertifikat" },
      ],
      grounded: true,
    };
  }

  if (
    /^(?:halo|hai|hello|hi|selamat\s+(?:pagi|siang|sore|malam)|permisi|vira\??)[!.\s]*$/i.test(
      question.trim()
    ) ||
    /(?:siapa\s+(?:kamu|anda|vira)|kamu\s+siapa|bisa\s+bantu\s+apa|panduan|bantuan|help|fitur\s+lms)/i.test(
      q
    )
  ) {
    return {
      answer: [
        "Halo! Saya **Vira**, **Virtual Assistant Megaversity** untuk **MEGAVISION Training Center**.",
        "",
        "Pada halaman publik ini saya dapat membantu Anda untuk:",
        "1. Panduan **Login & Aktivasi Akun** peserta/trainer/admin (`Masuk Portal`).",
        "2. Cara **Cek Keaslian Sertifikat** peserta maupun sertifikat pemateri (`QR Code / Nomor Seri`).",
        "3. Cara bergabung **Kuis Interaktif via Kode / QR** (`/quiz/play`).",
        "4. Informasi alamat, Google Maps, WhatsApp, dan email resmi **Training Center Bandung**.",
        "",
        "Setelah Anda masuk ke portal, Vira juga terhubung sebagai asisten pembelajaran & tugas harian sesuai peran akun Anda.",
      ].join("\n"),
      ctaLinks: [
        { label: "Masuk Portal LMS", href: "/login" },
        { label: "Cek Sertifikat", href: "#cek-sertifikat" },
        { label: "Kerjakan Kuis (Kode / QR)", href: "/quiz/play" },
      ],
      grounded: true,
    };
  }

  if (
    /(?:lokasi|alamat|kantor|maps|peta|bandung|batununggal|kontak|wa|whatsapp|telepon|hubungi|email\s*tc|training\s*center)/i.test(
      q
    )
  ) {
    return {
      answer: [
        "**Lokasi & Kontak Resmi MEGAVISION Training Center:**",
        "- Alamat: **Jl. Batununggal Indah Raya No.396, Batununggal, Kec. Bandung Kidul, Kota Bandung, Jawa Barat 40266**",
        "- WhatsApp Admin TC: **0851-8995-0775**",
        "- Email Resmi: **training@megavision.net.id**",
        "- Google Maps: https://maps.app.goo.gl/FV9zmKSF3agYanzm8",
      ].join("\n"),
      ctaLinks: [
        { label: "Lihat Peta & Lokasi", href: "#cakupan-tc" },
        { label: "Chat WhatsApp Admin", href: "https://wa.me/6285189950775" },
      ],
      grounded: true,
    };
  }

  if (
    /(?:sertifikat|cert|qr\s*code|verifikasi|keaslian|pemateri|ser-tcd|revoked|valid)/i.test(
      q
    )
  ) {
    return {
      answer: [
        "**Cara Cek Keaslian Sertifikat Resmi MEGAVISION:**",
        "1. Gulir ke bagian **Cek Keaslian Sertifikat** di halaman utama ini, atau buka halaman **Verifikasi Sertifikat Pemateri**.",
        "2. Masukkan nomor seri sertifikat peserta (contoh: `CERT/LMS/...`) atau nomor sertifikat pemateri (format `NOMOR/SER-TCD/BULAN ROMAWI/TAHUN`, contoh: `064/SER-TCD/XII/2026`) / kode QR (`TC-...`).",
        "3. Sistem menampilkan status **Valid** atau **Dibatalkan (Revoked)** secara real-time dari basis data Training Center.",
      ].join("\n"),
      ctaLinks: [
        { label: "Cek Sertifikat di Sini", href: "#cek-sertifikat" },
        { label: "Verifikasi Sertifikat Pemateri", href: "/certifications/verify" },
      ],
      grounded: true,
    };
  }

  if (
    /(?:login|masuk|akun|daftar|registrasi|lupa\s*password|kata\s*sandi|profil|complete\s*profile|onboarding)/i.test(
      q
    )
  ) {
    return {
      answer: [
        "**Panduan Masuk & Aktivasi Akun LMS:**",
        "1. Akun peserta, trainer, dan admin dibuat oleh **Admin / Kepala Admin** Training Center.",
        "2. Klik **Buka Portal** atau masuk melalui `/login` menggunakan email/username dan kata sandi awal Anda.",
        "3. Pada login pertama, lengkapi data profil karyawan terlebih dahulu agar seluruh modul dan sertifikasi sesuai penempatan Anda terbuka otomatis.",
        "4. Bila lupa kata sandi atau akun belum aktif, silakan hubungi Admin via WhatsApp **0851-8995-0775**.",
      ].join("\n"),
      ctaLinks: [
        { label: "Masuk Portal LMS", href: "/login" },
        { label: "Hubungi Admin TC", href: "#cakupan-tc" },
      ],
      grounded: true,
    };
  }

  if (
    /(?:kuis|quiz|kode\s*kuis|training|pelatihan|belajar|cara\s*(?:pakai|menggunakan))/i.test(
      q
    )
  ) {
    return {
      answer: [
        "**Alur Pelatihan & Kuis di MEGAVISION LMS:**",
        "1. **Masuk Akun:** Semua peserta wajib login terlebih dahulu melalui `/login`.",
        "2. **Ikuti Materi:** Akses materi terstruktur dan sesi praktik secara berurutan.",
        "3. **Kuis via Kode / QR:** Jika Trainer membagikan kode sesi atau QR Code kuis, buka menu **Kuis (Kode / QR)** (`/quiz/play`) lalu login untuk mengerjakan.",
        "4. **Terbit Sertifikat:** Setelah dinyatakan lulus, sertifikat resmi dapat diunduh dan diverifikasi.",
      ].join("\n"),
      ctaLinks: [
        { label: "Kerjakan Kuis (Kode / QR)", href: "/quiz/play" },
        { label: "Masuk Portal LMS", href: "/login" },
      ],
      grounded: true,
    };
  }

  return null;
}

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  const llmStatus = getFreeLlmStatus();

  if (!actor) {
    return NextResponse.json(
      {
        ok: true,
        mode: "public",
        llmStatus,
        assessmentLocked: false,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const lockReason = await getActiveAssessmentLockReason(actor).catch(() => null);
  return NextResponse.json(
    {
      ok: true,
      mode: "authenticated",
      user: {
        fullName: actor.fullName,
        role: actor.role,
      },
      assessmentLocked: Boolean(lockReason),
      assessmentLockMessage: lockReason || undefined,
      llmStatus,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const clientIp = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`chatbot-public:${clientIp}`, 35, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "Terlalu banyak permintaan ke Vira. Silakan tunggu sebentar.",
      },
      { status: 429 }
    );
  }

  if (!verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Validasi origin / CSRF tidak valid." },
      { status: 403 }
    );
  }

  const bodyResult = await readJsonBodyBounded(request, 32 * 1024);
  if (!bodyResult.ok) {
    return NextResponse.json(
      { ok: false, error: bodyResult.error },
      { status: bodyResult.status }
    );
  }

  const question = sanitizePlainText(bodyResult.data.question, 1000);
  if (!question || question.length < 2) {
    return NextResponse.json(
      { ok: false, error: "Pertanyaan minimal 2 karakter wajib diisi." },
      { status: 400 }
    );
  }

  const sessionId =
    typeof bodyResult.data.sessionId === "string"
      ? bodyResult.data.sessionId.trim()
      : undefined;

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (actor) {
    try {
      const result = await askLocalLmsChatbot({
        actor,
        question,
        sessionId,
      });
      return NextResponse.json(
        {
          ok: true,
          mode: "authenticated",
          sessionId: result.session.id,
          answer: result.assistantMessage.content,
          ctaLinks: result.assistantMessage.ctaLinks,
          grounded: result.assistantMessage.grounded,
          llmUsed: result.llmUsed ?? null,
          llmStatus: result.llmStatus,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal memproses pertanyaan di Vira.";
      if (msg.startsWith("VIRA_ASSESSMENT_LOCKED:")) {
        return NextResponse.json(
          {
            ok: false,
            assessmentLocked: true,
            error: msg.replace("VIRA_ASSESSMENT_LOCKED:", ""),
          },
          { status: 423 }
        );
      }
      return NextResponse.json({ ok: false, error: msg }, { status: 400 });
    }
  }

  // Unauthenticated Guest Mode (Main Dashboard Landing Page)
  const deterministic = buildDeterministicPublicViraReply(question);
  if (deterministic) {
    return NextResponse.json(
      {
        ok: true,
        mode: "public",
        answer: deterministic.answer,
        ctaLinks: deterministic.ctaLinks,
        grounded: deterministic.grounded,
        llmUsed: null,
        llmStatus: getFreeLlmStatus(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawHistory = Array.isArray(bodyResult.data.history)
    ? bodyResult.data.history
    : [];
  const history: FreeLlmChatTurn[] = rawHistory
    .slice(-6)
    .map((item) => {
      const rec =
        item && typeof item === "object"
          ? (item as Record<string, unknown>)
          : {};
      const role: FreeLlmChatTurn["role"] =
        rec.role === "assistant" ? "assistant" : "user";
      const content = sanitizePlainText(rec.content, 500);
      return { role, content };
    })
    .filter((item) => Boolean(item.content));

  const llmReply = await generateViraLlmReply({
    systemPrompt: [
      "Anda adalah Vira, Virtual Assistant Megaversity untuk halaman utama publik MEGAVISION Training Center LMS.",
      "Jawablah dalam bahasa Indonesia yang ramah, ringkas, profesional, dan akurat.",
      "Informasi resmi publik yang Anda ketahui:",
      "- Portal login LMS: /login",
      "- Kuis via Kode/QR (wajib login terlebih dahulu): /quiz/play",
      "- Verifikasi publik sertifikat peserta & pemateri: bagian #cek-sertifikat pada halaman utama atau /certifications/verify",
      "- Alamat resmi Training Center: Jl. Batununggal Indah Raya No.396, Batununggal, Kec. Bandung Kidul, Kota Bandung, Jawa Barat 40266",
      "- WhatsApp Admin: 0851-8995-0775 | Email: training@megavision.net.id",
      "ATURAN KETAT: Anda tidak memiliki akses ke data pengguna privat, NIK, SOP internal, materi pelatihan tertutup, maupun kunci jawaban. Jika pengguna menanyakan data internal tersebut, minta mereka login terlebih dahulu di /login.",
    ].join("\n"),
    userPrompt: question,
    history,
    allowAnonymousFallback: false,
  }).catch(() => null);

  if (llmReply?.text) {
    return NextResponse.json(
      {
        ok: true,
        mode: "public",
        answer: llmReply.text,
        ctaLinks: [
          { label: "Masuk Portal LMS", href: "/login" },
          { label: "Cek Keaslian Sertifikat", href: "#cek-sertifikat" },
        ],
        grounded: true,
        llmUsed: {
          provider: llmReply.provider,
          providerLabel: llmReply.providerLabel,
          model: llmReply.model,
        },
        llmStatus: getFreeLlmStatus(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      mode: "public",
      answer: [
        "Saya **Vira (Virtual Assistant Megaversity)**. Untuk pertanyaan seputar portal publik, Anda bisa menanyakan:",
        "- **Cara login & aktivasi akun** (`/login`)",
        "- **Cara cek keaslian sertifikat peserta & pemateri** (`#cek-sertifikat` / `/certifications/verify`)",
        "- **Cara mengerjakan kuis dengan kode / QR** (`/quiz/play`)",
        "- **Alamat, peta Google Maps & WhatsApp Training Center Bandung**",
        "",
        "Untuk konsultasi materi modul, jadwal, atau dokumen kerja spesifik Anda, silakan **Masuk Portal** terlebih dahulu.",
      ].join("\n"),
      ctaLinks: [
        { label: "Masuk Portal LMS", href: "/login" },
        { label: "Cek Sertifikat", href: "#cek-sertifikat" },
        { label: "Lokasi & Kontak TC", href: "#cakupan-tc" },
      ],
      grounded: true,
      llmUsed: null,
      llmStatus: getFreeLlmStatus(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
