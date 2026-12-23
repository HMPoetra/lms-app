import crypto from "node:crypto";
import path from "node:path";
import type { LMSStoreSnapshot, UserAccount, UserRole } from "./lms-types";
import { resolveModuleApprovalStatus, resolveProgramApprovalStatus, resolveQuizPackageApprovalStatus } from "./lms-approval";
import { readFullSnapshotFromDb } from "./server-db";
import { listAllLibraryItemsForGovernance } from "./server-library-service";
import { readUploadedMaterialFileFromDb } from "./server-material-files-db";
import { extractOfficeDocumentPreview } from "./office-preview";
import { formatDateTimeNow } from "./lms-engine";
import { writeKbIndexToStore, type KbChunkRecord, type KbDocumentRecord } from "./server-enhancement-store";
import { tokenizeNormalizedText } from "./kb-query-normalizer";

const KB_SYSTEM_USER: UserAccount = {
  id: "USR-KB-INDEXER",
  fullName: "System Knowledge Indexer",
  email: "kb-indexer@lms.id",
  phoneNumber: "-",
  role: "kepala_admin",
  gender: "Male",
  companyId: 1,
  placementId: 1,
  jobPositionId: 1,
  jobLevelId: 1,
  isActive: true,
  createdAt: "2026-01-01",
};

const ALL_ROLES: UserRole[] = ["kepala_admin", "admin", "trainer", "trainee"];
const STAFF_ROLES: UserRole[] = ["kepala_admin", "admin", "trainer"];
const ADMIN_ROLES: UserRole[] = ["kepala_admin", "admin"];

export const KB_EMBEDDING_DIM = 128;

export function tokenizeText(text: string): string[] {
  return tokenizeNormalizedText(text);
}

export function buildLocalEmbeddingVector(tokens: string[]): number[] {
  const vec = new Float64Array(KB_EMBEDDING_DIM);
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    addTokenHash(vec, tok, 1.0);
    if (i + 1 < tokens.length) {
      addTokenHash(vec, `${tok}_${tokens[i + 1]}`, 0.7);
    }
  }
  let normSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm <= 0) return Array.from(vec);
  const out: number[] = new Array(KB_EMBEDDING_DIM);
  for (let i = 0; i < vec.length; i += 1) {
    out[i] = Number((vec[i] / norm).toFixed(5));
  }
  return out;
}

function addTokenHash(vec: Float64Array, token: string, weight: number): void {
  let h1 = 2166136261;
  let h2 = 33554467;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 = Math.imul(h2 ^ ch, 2654435761);
  }
  const idx = (h1 >>> 0) % KB_EMBEDDING_DIM;
  const sign = (h2 & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

function hashContent(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}

function extractSafeFilenameFromContentUrl(url: string | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/api\/materials\/file\/([^/?#]+)/i);
  if (!m?.[1]) return null;
  try {
    return decodeURIComponent(m[1]).trim();
  } catch {
    return m[1].trim();
  }
}

async function extractTextFromUploadedFileUrl(contentUrl: string | undefined): Promise<string> {
  const safeFilename = extractSafeFilenameFromContentUrl(contentUrl);
  if (!safeFilename) return "";

  const ext = path.extname(safeFilename).toLowerCase();
  if (![".pdf", ".docx", ".pptx", ".doc", ".txt", ".md"].includes(ext)) {
    return "";
  }

  let buf: Buffer;
  try {
    const stored = await readUploadedMaterialFileFromDb(safeFilename);
    if (!stored || stored.buffer.length <= 0 || stored.buffer.length > 20 * 1024 * 1024) {
      return "";
    }
    buf = stored.buffer;
  } catch {
    return "";
  }

  if (ext === ".txt" || ext === ".md") {
    return buf.toString("utf8").replace(/\u0000/g, "").slice(0, 80_000);
  }

  if (ext === ".docx" || ext === ".pptx" || ext === ".doc") {
    try {
      const preview = extractOfficeDocumentPreview(buf, ext);
      if (preview.paragraphs?.length) {
        return preview.paragraphs.join("\n").slice(0, 80_000);
      }
      if (preview.slides?.length) {
        return preview.slides
          .map((s) => `Slide ${s.slideNumber} - ${s.title}\n${s.lines.join("\n")}`)
          .join("\n\n")
          .slice(0, 80_000);
      }
    } catch {
      return "";
    }
    return "";
  }

  if (ext === ".pdf") {
    let parser: { getText: () => Promise<{ text?: string }>; destroy?: () => Promise<void> } | null = null;
    try {
      const pdfMod = await import("pdf-parse");
      const PdfParseCtor = pdfMod.PDFParse;
      if (!PdfParseCtor) return "";
      parser = new PdfParseCtor({ data: new Uint8Array(buf) });
      const res = await parser.getText();
      return String(res?.text || "").replace(/\s+\n/g, "\n").slice(0, 80_000);
    } catch {
      return "";
    } finally {
      try {
        await parser?.destroy?.();
      } catch {
        // ignore cleanup error
      }
    }
  }

  return "";
}

function buildBuiltinSystemGuides(): KbDocumentRecord[] {
  const now = formatDateTimeNow();
  const guides: Array<Omit<KbDocumentRecord, "contentHash" | "updatedAt">> = [
    {
      id: "guide-overview-login",
      sourceType: "system_guide",
      sourceId: "overview-login",
      title: "Panduan Masuk & Hak Akses Peran di LMS MEGAVISION",
      routeUrl: "/profile",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: ALL_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "LMS MEGAVISION Training Center adalah sistem manajemen pembelajaran internal perusahaan.",
        "Setiap pengguna wajib masuk menggunakan akun resmi di halaman /login.",
        "Terdapat 4 peran (role) di LMS:",
        "1. Kepala Admin (Head Admin): Berwenang penuh atas approval modul, program Megavision Future Leader, assessment, pustaka kerja, sertifikat pemateri, serta pusat data.",
        "2. Admin Operasional: Mengelola jadwal pelatihan, peserta (users-data), master department, master job level, master system operasi, serta menerbitkan sertifikat.",
        "3. Trainer / Instruktur: Menyusun modul, sub-materi silabus, kuis/TTS/games, melakukan evaluasi/penilaian peserta, dan mengajar di Kelas Online / Kelas Online Local.",
        "4. Trainee / Peserta: Mengakses modul belajar yang sudah berstatus Approved di Portal Trainee, mengerjakan quiz/TTS/games, mengikuti kelas online, melihat transkrip nilai dan e-sertifikat.",
        "Untuk mengubah kata sandi atau melihat profil akun, buka menu Profil Saya.",
      ].join("\n"),
    },
    {
      id: "guide-trainee-portal",
      sourceType: "system_guide",
      sourceId: "trainee-portal",
      title: "Panduan Belajar di Portal Trainee (Materi, Kuis, Transkrip & E-Sertifikat)",
      routeUrl: "/trainee-portal",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: ALL_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "Langkah belajar untuk Trainee di LMS:",
        "1. Buka menu Beranda / Portal Trainee (/trainee-portal).",
        "2. Pilih modul pelatihan berstatus Approved atau program Megavision Future Leader yang ditugaskan kepada Anda.",
        "3. Buka tab Materi & Kuis (/trainee-portal/learn) untuk membaca materi PDF/Slide/Teks, menonton video tutorial, mendengarkan Audio/VN, atau mengikuti sesi Kelas Online.",
        "4. Setelah materi prasyarat ditandai selesai, kerjakan Quiz, Tugas/Tes Tertulis (TTS), Games Pembelajaran, atau Ujian Akhir sesuai jadwal yang ditentukan.",
        "5. Buka tab Nilai & Sertifikat (/trainee-portal/grades) untuk memeriksa transkrip nilai, progres kelulusan KKM, dan mengunduh atau mencetak E-Sertifikat resmi yang dilengkapi QR Code verifikasi.",
      ].join("\n"),
    },
    {
      id: "guide-kelas-online",
      sourceType: "system_guide",
      sourceId: "kelas-online",
      title: "Panduan Penggunaan Kelas Online & Kelas Online Local (Video Conference & Absensi)",
      routeUrl: "/kelas-online-local",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: ALL_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "LMS menyediakan dua fasilitas pertemuan daring: Kelas Online (/meetings) dan Kelas Online Local (/kelas-online-local).",
        "Langkah mengikuti Kelas Online Local:",
        "1. Buka menu Kelas Online Local atau Kelas Online pada sidebar.",
        "2. Masukkan kode ruangan (Join Code) yang dibagikan pemateri/host atau klik tombol Gabung pada ruangan undangan.",
        "3. Atur kamera, mikrofon, dan background virtual sebelum atau saat berada di ruang kelas.",
        "4. Di dalam sesi, peserta dapat mengirim pesan melalui Chat Box, memberikan reaksi (reaction), mengaktifkan Share Screen (jika diizinkan), serta menggunakan fitur Angkat Tangan (Raise Hand).",
        "5. Host dan Moderator memiliki kontrol untuk membisukan mikrofon peserta, menurunkan tangan peserta (Lower Hand), mengeluarkan peserta, serta merekam sesi kelas online (video dengan audio atau audio saja) khusus oleh Host/Moderator.",
        "6. Kehadiran, jam masuk, jam keluar, dan durasi menetap dicatat secara otomatis ke Data Absensi Otomatis (/kelas-online-local/attendance).",
      ].join("\n"),
    },
    {
      id: "guide-library",
      sourceType: "system_guide",
      sourceId: "library",
      title: "Panduan Pustaka Kerja & SOP Internal Perusahaan",
      routeUrl: "/library",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: STAFF_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "Pustaka Kerja (/library) menyimpan video tutorial, dokumen PDF, modul kerja, dan panduan SOP operasional perusahaan.",
        "Langkah menggunakan Pustaka Kerja:",
        "1. Buka menu Pustaka Kerja di sidebar.",
        "2. Saring berdasarkan kategori (Video, Dokumen PDF, Modul Kerja, Tutorial) atau Department terkait.",
        "3. Klik kartu topik untuk membuka daftar bahan ajar yang telah disetujui Head Admin.",
        "4. Untuk Admin atau Trainer yang ingin menambah atau memperbarui dokumen Pustaka Kerja, buka tombol Info atau Kelola Bahan lalu ajukan persetujuan Head Admin agar dapat diakses Trainee.",
      ].join("\n"),
    },
    {
      id: "guide-evaluasi-peserta",
      sourceType: "system_guide",
      sourceId: "evaluasi-peserta",
      title: "Tutorial & Prosedur Evaluasi Peserta Pelatihan",
      routeUrl: "/assessments",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: STAFF_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "Panduan langkah demi langkah melakukan Evaluasi Peserta bagi Admin dan Trainer:",
        "1. Buka menu Manajemen Assessment (/assessments) lalu pilih tab Evaluasi Peserta (atau buka tab Penilaian di menu Quiz).",
        "2. Saring atau pilih Program Pelatihan, Modul, Department, dan Job Level peserta.",
        "3. Pilih peserta yang ingin dievaluasi.",
        "4. Isi atau periksa komponen penilaian: nilai teori (Quiz/Ujian), nilai praktik / TTS / Studi Kasus berdasarkan rubrik penilaian, kehadiran kelas, dan catatan Trainer.",
        "5. Simpan hasil evaluasi agar sistem otomatis menghitung nilai akhir terbobot, status kelulusan KKM, dan memperbarui transkrip peserta.",
      ].join("\n"),
    },
    {
      id: "guide-assessment-distribution",
      sourceType: "system_guide",
      sourceId: "assessment-distribution",
      title: "Panduan Manajemen Quiz, TTS, Games & Distribusi Dinamis",
      routeUrl: "/assessments",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: STAFF_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "Fitur Manajemen Assessment (/assessments) mengelola Quiz, TTS (Tugas/Tes Tertulis serta Teka-Teki Silang), Games & Learning Activities, serta distribusi peserta dinamis:",
        "1. Buka menu Manajemen Assessment.",
        "2. Pilih jenis aktivitas: Quiz, TTS (Tugas/Tes Tertulis lengkap dengan lampiran, batas waktu, dan rubrik penilaian), atau Games (Urutan SOP, Matching Games, Drag & Drop, Quiz Challenge, Memory Games, Scenario-Based Learning, Case Study, Problem Solving).",
        "3. Atur tingkat kesulitan (Basic/Intermediate/Advanced), durasi, KKM, batas percobaan, serta jadwal mulai dan berakhir.",
        "4. Pada konfigurasi Target Distribusi Dinamis, pilih kombinasi kriteria Job Level, Department, Jabatan, Perusahaan, Program Pelatihan, Batch/Jadwal, atau Individu peserta.",
        "5. Gunakan Preview Jumlah Peserta untuk memverifikasi daftar penerima, ajukan Approval Head Admin jika belum Approved, lalu klik Publikasikan & Simpan Snapshot Distribusi.",
      ].join("\n"),
    },
    {
      id: "guide-head-admin-approval",
      sourceType: "system_guide",
      sourceId: "head-admin-approval",
      title: "Prosedur Sistem Persetujuan (Head Admin Approval Workflow)",
      routeUrl: "/approval",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: STAFF_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "Alur resmi persetujuan konten pelatihan sebelum dapat diakses oleh Trainee:",
        "1. Admin atau Trainer membuat Modul, Program Megavision Future Leader, Assessment, atau Pustaka Kerja dengan status awal Draft.",
        "2. Setelah silabus dan materi siap, klik tombol Ajukan Approval agar status berubah menjadi Pending Approval dan mengirim notifikasi ke Head Admin (Kepala Admin).",
        "3. Head Admin membuka menu Approval Center (/approval), memulai peninjauan (Under Review), dan memeriksa detail isi serta target audiens.",
        "4. Head Admin memilih keputusan: Approved (akses dibuka untuk Trainee), Revision Required (dikembalikan dengan catatan perbaikan wajib), atau Rejected (ditolak dengan alasan wajib).",
        "5. Jika Trainer/Admin melakukan perubahan signifikan pada konten yang sudah Approved, sistem otomatis mengembalikan status ke Pending Approval untuk proses review ulang oleh Head Admin.",
      ].join("\n"),
    },
    {
      id: "guide-trainer-certification",
      sourceType: "system_guide",
      sourceId: "trainer-certification",
      title: "Panduan Sertifikasi Pemateri & Trainer (Generate PDF & Verifikasi QR)",
      routeUrl: "/certifications",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: STAFF_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "Sistem Sertifikasi Pemateri (/certifications) menerbitkan sertifikat digital resmi untuk Trainer/Instruktur:",
        "1. Buka menu Sertifikat Pemateri di sidebar.",
        "2. Periksa tab Audit Kelayakan untuk memastikan persyaratan terpenuhi: akun Trainer aktif, memiliki minimal 1 modul/program berstatus Approved, memiliki bukti pelaksanaan sesi/jadwal/history pelatihan, dan minimal 1 jam penyampaian materi.",
        "3. Admin atau Kepala Admin dapat klik Generate Otomatis atau menerbitkan sertifikat per Trainer yang memenuhi syarat.",
        "4. Sertifikat memuat Nomor Unik, Nama Lengkap, Jabatan, Program, Judul Materi, Tanggal Pelaksanaan, Durasi, Nama Penerbit, Tanggal Terbit, QR Code verifikasi, serta Status Valid/Revoked.",
        "5. Sertifikat dapat dipratinjau, dicetak, atau diunduh dalam format PDF. Kepala Admin dapat membatalkan (Revoke) sertifikat jika diperlukan; sertifikat berstatus Revoked akan ditolak sebagai Tidak Valid saat dipindai.",
      ].join("\n"),
    },
    {
      id: "guide-admin-operations",
      sourceType: "system_guide",
      sourceId: "admin-operations",
      title: "Panduan Kelola Peserta, Jadwal Pelatihan & Pengaturan Master LMS",
      routeUrl: "/schedule",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: ADMIN_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "Pengelolaan operasional Admin di LMS:",
        "1. Jadwal Pelatihan (/schedule): Membuat batch jadwal pelatihan untuk modul berstatus Approved, menambahkan peserta, serta mencatat absensi sesi.",
        "2. Peserta (/users-data): Memantau data 15 kolom peserta, status enrollment, progres materi, dan kelulusan.",
        "3. Pengaturan (/settings): Mengelola Master Perusahaan, Master System Operasi (Cabang/Penempatan), Master Department, Master Jabatan, Master Job Level, Master Program Pelatihan, serta manajemen akun pengguna.",
        "4. Pusat Data (/repository): Melihat rekap analitik, laporan resmi terverifikasi, log audit sistem, dan manajemen arsip pengguna.",
      ].join("\n"),
    },
    {
      id: "guide-profile-avatar",
      sourceType: "system_guide",
      sourceId: "profile-avatar",
      title: "Panduan Unggah Photo Profile & Kelola Akun Saya",
      routeUrl: "/profile",
      moduleId: null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: ALL_ROLES,
      approvalStatus: "Approved",
      contentText: [
        "Cara mengganti atau mengunggah foto profil (Photo Profile) di Profil Saya (/profile):",
        "1. Buka menu Profil Saya (/profile) di sidebar.",
        "2. Pada kartu Foto Profil, klik tombol Pilih Gambar / Ganti Foto Profil untuk mengunggah file gambar (JPG, PNG, WEBP, atau GIF, maksimal 5 MB).",
        "3. Foto profil yang diunggah disimpan permanen di database sistem LMS dalam bentuk gambar sehingga tidak kedaluwarsa (expired) dan otomatis tampil di sidebar maupun profil akun Anda.",
        "4. Untuk menghapus foto kembali ke inisial nama, klik tombol Hapus Foto.",
        "5. Di halaman Profil Saya Anda juga dapat mengubah kata sandi akun bila diperlukan.",
      ].join("\n"),
    },
  ];

  return guides.map((g) => ({
    ...g,
    contentHash: hashContent(g.title + g.contentText),
    updatedAt: now,
  }));
}

export function chunkKbDocuments(documents: KbDocumentRecord[]): KbChunkRecord[] {
  const chunks: KbChunkRecord[] = [];
  const TARGET_CHUNK_CHARS = 580;

  for (const doc of documents) {
    const cleanBody = doc.contentText.replace(/\r\n/g, "\n").trim();
    if (!cleanBody) continue;
    const paragraphs = cleanBody
      .split(/\n{2,}|\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    const blocks: string[] = [];
    let buf = "";
    for (const para of paragraphs) {
      if (!buf) {
        buf = para;
      } else if (buf.length + 1 + para.length <= TARGET_CHUNK_CHARS) {
        buf += `\n${para}`;
      } else {
        blocks.push(buf);
        buf = para.slice(0, 1100);
      }
    }
    if (buf) blocks.push(buf);

    if (blocks.length === 0) blocks.push(doc.title);

    blocks.forEach((block, idx) => {
      const fullChunkText = `${doc.title}\n${block}`;
      const tokens = Array.from(new Set(tokenizeText(fullChunkText)));
      const embedding = buildLocalEmbeddingVector(tokenizeText(fullChunkText));
      chunks.push({
        id: `${doc.id}#c${idx}`,
        documentId: doc.id,
        chunkIndex: idx,
        heading: doc.title,
        chunkText: block,
        tokens,
        embedding,
        sourceType: doc.sourceType,
        moduleId: doc.moduleId ?? null,
        department: doc.department ?? null,
        jobLevelId: doc.jobLevelId ?? null,
        restrictedToDivision: doc.restrictedToDivision,
        allowedRoles: doc.allowedRoles,
        approvalStatus: doc.approvalStatus,
        routeUrl: doc.routeUrl,
      });
    });
  }
  return chunks;
}

export async function extractAllKnowledgeDocuments(): Promise<KbDocumentRecord[]> {
  const docs: KbDocumentRecord[] = [...buildBuiltinSystemGuides()];
  const [snap, libItems] = await Promise.all([
    readFullSnapshotFromDb({ forceFresh: true }),
    listAllLibraryItemsForGovernance(KB_SYSTEM_USER).catch(() => []),
  ]);

  const trainingNameMap = new Map(
    snap.trainingNames.map((t) => [t.id, t.trainingTitle])
  );

  // 1. Index strictly Approved modules and their materials (never quiz answer keys!)
  const approvedModules = snap.modules.filter(
    (m) => resolveModuleApprovalStatus(m) === "Approved"
  );
  const approvedModuleIds = new Set(approvedModules.map((m) => m.id));

  for (const mod of approvedModules) {
    const mats = snap.materials
      .filter((mat) => mat.moduleId === mod.id)
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);

    const moduleTextParts = [
      `Modul Pelatihan: [${mod.moduleCode}] ${mod.moduleTitle}`,
      `Program: ${trainingNameMap.get(mod.trainingNameId) || "Pelatihan Terstruktur"}`,
      `Kategori: ${mod.category} | Level: ${mod.level} | KKM Kelulusan: ${mod.passingGrade}%`,
      mod.syllabusSummary ? `Ringkasan Silabus: ${mod.syllabusSummary}` : "",
      mod.learningObjectives ? `Tujuan Pembelajaran: ${mod.learningObjectives}` : "",
      mats.length > 0
        ? `Daftar Materi (${mats.length}): ${mats.map((x, idx) => `${idx + 1}. ${x.materialTitle} (${x.contentType})`).join("; ")}`
        : "",
    ].filter(Boolean);

    const modContent = moduleTextParts.join("\n");
    docs.push({
      id: `module-${mod.id}`,
      sourceType: "module",
      sourceId: String(mod.id),
      title: `Modul [${mod.moduleCode}] ${mod.moduleTitle}`,
      contentText: modContent,
      routeUrl: `/trainee-portal/learn`,
      moduleId: mod.id,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: ALL_ROLES,
      approvalStatus: "Approved",
      contentHash: hashContent(modContent),
      updatedAt: mod.verifiedAt || mod.createdAt || formatDateTimeNow(),
    });

    for (const mat of mats) {
      if (mat.contentType === "Quiz" || mat.contentType === "Exam" || mat.isExam) {
        continue;
      }
      const fileText = await extractTextFromUploadedFileUrl(mat.contentUrl);
      const parts = [
        `Materi Pelatihan Modul [${mod.moduleCode}] ${mod.moduleTitle}: ${mat.materialTitle}`,
        `Tipe Konten: ${mat.contentType}`,
        mat.description ? `Deskripsi: ${mat.description}` : "",
        mat.contentBody ? `Isi Materi:\n${mat.contentBody}` : "",
        fileText ? `Ekstrak Dokumen Lampiran:\n${fileText}` : "",
      ].filter(Boolean);

      if (parts.length <= 1 && !mat.description && !mat.contentBody && !fileText) continue;

      const matContent = parts.join("\n");
      docs.push({
        id: `material-${mat.id}`,
        sourceType: "material",
        sourceId: String(mat.id),
        title: `${mat.materialTitle} (${mod.moduleCode})`,
        contentText: matContent,
        routeUrl: `/trainee-portal/learn`,
        moduleId: mod.id,
        department: null,
        jobLevelId: null,
        restrictedToDivision: false,
        allowedRoles: ALL_ROLES,
        approvalStatus: "Approved",
        contentHash: hashContent(matContent),
        updatedAt: mod.verifiedAt || mod.createdAt || formatDateTimeNow(),
      });
    }
  }

  // 2. Approved quiz metadata ONLY (explicitly NO answer keys, NO expected keywords)
  for (const pkg of snap.quizPackages) {
    if (resolveQuizPackageApprovalStatus(pkg) !== "Approved") continue;
    const isLinkedToApproved =
      pkg.moduleId <= 0 ||
      approvedModuleIds.has(pkg.moduleId) ||
      (pkg.linkedModuleIds || []).some((id) => approvedModuleIds.has(id));
    if (!isLinkedToApproved) continue;

    const text = [
      `Evaluasi / Aktivitas Pembelajaran: ${pkg.title} (Kategori: ${pkg.category}${pkg.activityType ? ` - ${pkg.activityType}` : ""})`,
      `KKM Minimum: ${pkg.passingGrade}%${pkg.difficulty ? ` | Tingkat: ${pkg.difficulty}` : ""}${pkg.estimatedMinutes ? ` | Estimasi Durasi: ${pkg.estimatedMinutes} menit` : ""}`,
      pkg.description ? `Deskripsi: ${pkg.description}` : "",
      pkg.instructions ? `Instruksi Pengerjaan: ${pkg.instructions}` : "",
      pkg.dueAt ? `Batas Waktu Pengumpulan: ${pkg.dueAt}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    docs.push({
      id: `quizmeta-${pkg.id}`,
      sourceType: "module",
      sourceId: pkg.id,
      title: `Informasi Assessment: ${pkg.title}`,
      contentText: text,
      routeUrl: `/trainee-portal/learn`,
      moduleId: pkg.moduleId > 0 ? pkg.moduleId : null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: ALL_ROLES,
      approvalStatus: "Approved",
      contentHash: hashContent(text),
      updatedAt: pkg.createdAt || formatDateTimeNow(),
    });
  }

  // 3. Approved Megavision Future Leader programs
  for (const prog of snap.tieredPrograms || []) {
    if (resolveProgramApprovalStatus(prog) !== "Approved" || prog.status !== "Active") {
      continue;
    }
    const publishedSessions = (prog.sessions || []).filter((s) => s.status === "Published");
    const text = [
      `Program Megavision Future Leader: [${prog.programCode}] ${prog.title}`,
      prog.targetLevel ? `Target Level Jabatan: ${prog.targetLevel}` : "",
      prog.description ? `Deskripsi Program: ${prog.description}` : "",
      publishedSessions.length > 0
        ? `Sesi Kurikulum Terbit (${publishedSessions.length}):\n${publishedSessions
            .map((s) => `- Sesi ${s.sessionNumber}: ${s.title}${s.description ? ` (${s.description})` : ""}`)
            .join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    docs.push({
      id: `program-${prog.id}`,
      sourceType: "program",
      sourceId: String(prog.id),
      title: `Program [${prog.programCode}] ${prog.title}`,
      contentText: text,
      routeUrl: `/trainee-portal`,
      moduleId: prog.linkedModuleId || null,
      department: null,
      jobLevelId: null,
      restrictedToDivision: false,
      allowedRoles: ALL_ROLES,
      approvalStatus: "Approved",
      contentHash: hashContent(text),
      updatedAt: prog.updatedAt || formatDateTimeNow(),
    });
  }

  // 4. Approved Pustaka Kerja & SOP Documents
  for (const item of libItems) {
    if ((item.approvalStatus || "Approved") !== "Approved") continue;
    const resources = Array.isArray(item.resources) ? item.resources : [];
    const resourceTexts: string[] = [];

    for (const r of resources.slice(0, 100)) {
      const fileText = await extractTextFromUploadedFileUrl(r.contentUrl);
      const rPart = [
        `Bahan Ajar (${r.category}): ${r.title}`,
        r.contentBody || "",
        fileText || "",
      ]
        .filter(Boolean)
        .join("\n");
      if (rPart) resourceTexts.push(rPart);
    }

    const parentFileText =
      item.contentUrl && !resources.some((r) => r.contentUrl === item.contentUrl)
        ? await extractTextFromUploadedFileUrl(item.contentUrl)
        : "";
    const parentBody =
      item.contentBody && !resources.some((r) => r.contentBody === item.contentBody)
        ? item.contentBody
        : "";

    const bodyText = [
      `Dokumen Pustaka Kerja (${item.category}): ${item.title}`,
      `Department: ${item.division}`,
      item.description ? `Ringkasan: ${item.description}` : "",
      parentBody,
      parentFileText,
      ...resourceTexts,
    ]
      .filter(Boolean)
      .join("\n\n");

    docs.push({
      id: `library-${item.id}`,
      sourceType: item.category === "tutorial" || item.category === "modul_kerja" ? "sop" : "library",
      sourceId: String(item.id),
      title: `Pustaka: ${item.title}`,
      contentText: bodyText.slice(0, 120_000),
      routeUrl: `/library/${item.id}`,
      moduleId: null,
      department: item.restrictedToDivision ? item.division : null,
      jobLevelId: item.targetJobLevelId ?? null,
      restrictedToDivision: Boolean(item.restrictedToDivision),
      allowedRoles: ALL_ROLES,
      approvalStatus: "Approved",
      contentHash: hashContent(bodyText),
      updatedAt: item.updatedAt || formatDateTimeNow(),
    });
  }

  return docs;
}

export async function rebuildLocalKbIndex(): Promise<{
  documentCount: number;
  chunkCount: number;
  rebuiltAt: string;
}> {
  const documents = await extractAllKnowledgeDocuments();
  const chunks = chunkKbDocuments(documents);
  await writeKbIndexToStore(documents, chunks);
  return {
    documentCount: documents.length,
    chunkCount: chunks.length,
    rebuiltAt: formatDateTimeNow(),
  };
}
