import {
  ApprovalStatus,
  AssessmentSubmissionRecord,
  AuditLogItem,
  BatchAttendanceEntry,
  CaseStudyTask,
  CrosswordClueItem,
  EssayPrompt,
  GradingWeightsMap,
  LMSStoreSnapshot,
  MasterCompany,
  MasterJobLevel,
  MasterJobPosition,
  MasterPlacement,
  MasterTrainingName,
  ModuleItem,
  ModuleMaterial,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  QuizCategory,
  SopGameChallenge,
  TieredSchoolProgram,
  TrainingReport,
  TrainingSchedule,
  UserAccount,
  UserTrainingEnrollment,
} from "./lms-types";
import {
  DEFAULT_ZERO_WEIGHTS,
  computeWeightedGrade,
  evaluateCompletionAndCertificate,
} from "./lms-engine";

export const INITIAL_COMPANIES: MasterCompany[] = [
  { id: 1, companyCode: "CMP-LNK", companyName: "PT Link Net Tbk (First Media)", isActive: true },
  { id: 2, companyCode: "CMP-XL", companyName: "PT XL Axiata Tbk", isActive: true },
  { id: 3, companyCode: "CMP-FMI", companyName: "PT Fiber Media Indonesia", isActive: true },
  { id: 4, companyCode: "CMP-TKM", companyName: "PT Telkom Akses Nasional", isActive: true },
  { id: 5, companyCode: "CMP-MNC", companyName: "PT MNC Kabel Mediacom", isActive: true },
  { id: 6, companyCode: "CMP-BIZ", companyName: "PT Supra Primatama Nusantara (Biznet)", isActive: true },
  { id: 7, companyCode: "CMP-MRD", companyName: "PT Eka Mas Republik (MyRepublic)", isActive: true },
  { id: 8, companyCode: "CMP-ICN", companyName: "PT Indonesia Comnets Plus (ICON+)", isActive: true },
  { id: 9, companyCode: "CMP-CBN", companyName: "PT Cyberindo Aditama (CBN)", isActive: true },
  { id: 10, companyCode: "CMP-MIT", companyName: "PT Mitra Karya Teknika", isActive: true },
];

export const INITIAL_PLACEMENTS: MasterPlacement[] = [
  { id: 1, placementName: "Jakarta Selatan", region: "Jabodetabek", isActive: true },
  { id: 2, placementName: "Jakarta Barat", region: "Jabodetabek", isActive: true },
  { id: 3, placementName: "Tangerang Lippo Karawaci", region: "Jabodetabek", isActive: true },
  { id: 4, placementName: "Bekasi Cyber Park", region: "Jabodetabek", isActive: true },
  { id: 5, placementName: "Bandung Dago", region: "Jawa Barat", isActive: true },
  { id: 6, placementName: "Surabaya Gubeng", region: "Jawa Timur", isActive: true },
  { id: 7, placementName: "Semarang Simpang Lima", region: "Jawa Tengah", isActive: true },
  { id: 8, placementName: "Medan Polonia", region: "Sumatera Utara", isActive: true },
  { id: 9, placementName: "Denpasar Sunset Road", region: "Bali & Nusra", isActive: true },
  { id: 10, placementName: "Makassar Panakkukang", region: "Sulawesi", isActive: true },
];

export const INITIAL_POSITIONS: MasterJobPosition[] = [
  { id: 1, positionName: "FTTH Field Technician", department: "Field Operations", isActive: true },
  { id: 2, positionName: "Service Activation Specialist", department: "Provisioning & NOC", isActive: true },
  { id: 3, positionName: "OSP Fiber Jointer & Splicer", department: "Outside Plant (OSP)", isActive: true },
  { id: 4, positionName: "Homepassed Surveyor (FS)", department: "Network Planning", isActive: true },
  { id: 5, positionName: "Quality Assurance Auditor", department: "QA & Safety", isActive: true },
  { id: 6, positionName: "CPE & Wi-Fi Mesh Installer", department: "Field Operations", isActive: true },
  { id: 7, positionName: "Network Dispatch Coordinator", department: "Dispatch & Ixitask", isActive: true },
  { id: 8, positionName: "Team Leader Field Operations", department: "Field Operations", isActive: true },
  { id: 9, positionName: "Technical Support Tier-2", department: "Customer Care & NOC", isActive: true },
  { id: 10, positionName: "Training Center Instructor", department: "People Development", isActive: true },
];

export const INITIAL_LEVELS: MasterJobLevel[] = [
  { id: 1, levelName: "Trainee / Probation", levelRank: 1, isActive: true },
  { id: 2, levelName: "Junior Technician (L1)", levelRank: 2, isActive: true },
  { id: 3, levelName: "Technician (L2)", levelRank: 3, isActive: true },
  { id: 4, levelName: "Senior Technician (L3)", levelRank: 4, isActive: true },
  { id: 5, levelName: "Master Splicer / Specialist", levelRank: 5, isActive: true },
  { id: 6, levelName: "Field Coordinator", levelRank: 6, isActive: true },
  { id: 7, levelName: "Team Leader", levelRank: 7, isActive: true },
  { id: 8, levelName: "Supervisor", levelRank: 8, isActive: true },
  { id: 9, levelName: "Assistant Manager", levelRank: 9, isActive: true },
  { id: 10, levelName: "Operations Manager", levelRank: 10, isActive: true },
];

export const INITIAL_TRAINING_NAMES: MasterTrainingName[] = [
  { id: 1, trainingCode: "TRN-FTTH-01", trainingTitle: "Standarisasi Instalasi & Aktivasi FTTH Dropcore", defaultMethod: "Offline", isActive: true },
  { id: 2, trainingCode: "TRN-IXI-02", trainingTitle: "Manajemen Tiket Ixitask, ZSR & Form Aktivasi (FAB)", defaultMethod: "Online", isActive: true },
  { id: 3, trainingCode: "TRN-OSP-03", trainingTitle: "Teknik Splicing Fiber Optik & Pengukuran OTDR/OPM", defaultMethod: "Offline", isActive: true },
  { id: 4, trainingCode: "TRN-K3L-04", trainingTitle: "K3 Bekerja di Ketinggian (Working at Height) & APD", defaultMethod: "Offline", isActive: true },
  { id: 5, trainingCode: "TRN-MIS-05", trainingTitle: "Simulasi Provisioning MIS Dummy Account & ONT Config", defaultMethod: "Online", isActive: true },
  { id: 6, trainingCode: "TRN-HMP-06", trainingTitle: "Survey Homepassed (FS) & Desain ODP Boundary", defaultMethod: "Offline", isActive: true },
  { id: 7, trainingCode: "TRN-WIFI-07", trainingTitle: "Troubleshooting Wi-Fi 6 Dual Band & Mesh Roaming", defaultMethod: "Online", isActive: true },
  { id: 8, trainingCode: "TRN-CX-08", trainingTitle: "Service Excellence & Komunikasi Pelanggan di Lapangan", defaultMethod: "Online", isActive: true },
  { id: 9, trainingCode: "TRN-QA-09", trainingTitle: "Audit Kualitas Instalasi IKR/IKG & Redaman Optik", defaultMethod: "Offline", isActive: true },
  { id: 10, trainingCode: "TRN-PON-10", trainingTitle: "Arsitektur GPON/XGS-PON & Manajemen OLT/ODC", defaultMethod: "Online", isActive: true },
];

export const INITIAL_USERS: UserAccount[] = [
  { id: "u-kepala-1", fullName: "Ir. Hendra Wijaya, M.T.", email: "hendra.wijaya@lms-ops.id", phoneNumber: "08119001001", role: "kepala_admin", gender: "Male", companyId: 1, placementId: 1, jobPositionId: 10, jobLevelId: 10, isActive: true, createdAt: "2026-01-02" },
  { id: "u-admin-1", fullName: "Siti Nurhaliza Putri", email: "siti.admin@lms-ops.id", phoneNumber: "08129002002", role: "admin", gender: "Female", companyId: 1, placementId: 3, jobPositionId: 7, jobLevelId: 7, isActive: true, createdAt: "2026-01-02" },
  { id: "u-trainer-1", fullName: "Budi Santoso, S.T.", email: "budi.trainer@lms-ops.id", phoneNumber: "08139003003", role: "trainer", gender: "Male", companyId: 1, placementId: 1, jobPositionId: 10, jobLevelId: 8, isActive: true, createdAt: "2026-01-03" },
  { id: "u-trainer-2", fullName: "Dian Sastro Wardoyo, M.Kom.", email: "dian.trainer@lms-ops.id", phoneNumber: "08139003004", role: "trainer", gender: "Female", companyId: 2, placementId: 2, jobPositionId: 10, jobLevelId: 8, isActive: true, createdAt: "2026-01-03" },
  { id: "u-trainer-3", fullName: "Agus Pratama, S.Kom.", email: "agus.trainer@lms-ops.id", phoneNumber: "08139003005", role: "trainer", gender: "Male", companyId: 3, placementId: 5, jobPositionId: 10, jobLevelId: 8, isActive: true, createdAt: "2026-01-04" },
  { id: "u-trainer-4", fullName: "Dr. Rendra Kurniawan, M.T.", email: "rendra.trainer@lms-ops.id", phoneNumber: "08139003099", role: "trainer", gender: "Male", companyId: 4, placementId: 6, jobPositionId: 10, jobLevelId: 9, isActive: true, createdAt: "2026-01-04" },
  { id: "u-trainee-1", fullName: "Rizky Ramadhan", email: "rizky.trainee@lms-ops.id", phoneNumber: "08571001001", role: "trainee", gender: "Male", companyId: 1, placementId: 1, jobPositionId: 1, jobLevelId: 2, isActive: true, createdAt: "2026-01-05" },
  { id: "u-trainee-2", fullName: "Ayu Lestari", email: "ayu.trainee@lms-ops.id", phoneNumber: "08571001002", role: "trainee", gender: "Female", companyId: 2, placementId: 2, jobPositionId: 2, jobLevelId: 3, isActive: true, createdAt: "2026-01-06" },
  { id: "u-trainee-3", fullName: "Fajar Nugroho", email: "fajar.trainee@lms-ops.id", phoneNumber: "08571001003", role: "trainee", gender: "Male", companyId: 3, placementId: 3, jobPositionId: 3, jobLevelId: 2, isActive: true, createdAt: "2026-01-07" },
  { id: "u-trainee-4", fullName: "Nadia Vega", email: "nadia.trainee@lms-ops.id", phoneNumber: "08571001004", role: "trainee", gender: "Female", companyId: 4, placementId: 4, jobPositionId: 4, jobLevelId: 3, isActive: true, createdAt: "2026-01-08" },
  { id: "u-trainee-5", fullName: "Dimas Anggara", email: "dimas.trainee@lms-ops.id", phoneNumber: "08571001005", role: "trainee", gender: "Male", companyId: 5, placementId: 5, jobPositionId: 1, jobLevelId: 2, isActive: true, createdAt: "2026-01-09" },
  { id: "u-trainee-6", fullName: "Rina Nose", email: "rina.trainee@lms-ops.id", phoneNumber: "08571001006", role: "trainee", gender: "Female", companyId: 6, placementId: 6, jobPositionId: 5, jobLevelId: 4, isActive: true, createdAt: "2026-01-10" },
  { id: "u-trainee-7", fullName: "Bayu Skak", email: "bayu.trainee@lms-ops.id", phoneNumber: "08571001007", role: "trainee", gender: "Male", companyId: 7, placementId: 7, jobPositionId: 6, jobLevelId: 2, isActive: true, createdAt: "2026-01-11" },
  { id: "u-trainee-8", fullName: "Tiara Andini", email: "tiara.trainee@lms-ops.id", phoneNumber: "08571001008", role: "trainee", gender: "Female", companyId: 8, placementId: 8, jobPositionId: 7, jobLevelId: 3, isActive: true, createdAt: "2026-01-12" },
  { id: "u-trainee-9", fullName: "Reza Rahadian", email: "reza.trainee@lms-ops.id", phoneNumber: "08571001009", role: "trainee", gender: "Male", companyId: 9, placementId: 9, jobPositionId: 8, jobLevelId: 6, isActive: true, createdAt: "2026-01-13" },
  { id: "u-trainee-10", fullName: "Prilly Latuconsina", email: "prilly.trainee@lms-ops.id", phoneNumber: "08571001010", role: "trainee", gender: "Female", companyId: 10, placementId: 10, jobPositionId: 9, jobLevelId: 3, isActive: true, createdAt: "2026-01-14" },
];

export const INITIAL_MODULES: ModuleItem[] = [
  { id: 1, moduleCode: "MOD-FTTH-101", trainingNameId: 1, moduleTitle: "Modul Utama Instalasi Dropcore & Terminasi Fast Connector", syllabusSummary: "SOP penarikan kabel dropcore dari ODP ke Roset pelanggan, teknik stripping, cleaving presisi < 0.5°, dan standar redaman <= -22 dBm.", learningObjectives: "Mampu melakukan penarikan dropcore, cleaving presisi, terminasi SC-UPC, serta verifikasi redaman <= -22 dBm.", category: "Field Operations", level: "Dasar / L1-L2", ownerTrainerId: "u-trainer-1", totalMaterials: 9, standardHours: 16, passingGrade: 75, createdBy: "u-trainer-1", verificationStatus: "Approved", verifiedBy: "u-kepala-1", verifiedAt: "2026-01-05", createdAt: "2026-01-05" },
];

export const INITIAL_MATERIALS: ModuleMaterial[] = [
  { id: 1, moduleId: 1, materialTitle: "Buku Saku Standar Instalasi FTTH Dropcore 2026", contentType: "PDF", contentUrl: "https://lms-ops.id/materials/ftth-handbook-2026.pdf", description: "Panduan teknis penarikan dropcore, radius tekuk minimum 30mm, dan batas redaman ONT.", sequenceOrder: 1, estimatedMinutes: 45, isMandatory: true },
  { id: 2, moduleId: 1, materialTitle: "Video Tutorial Stripping & Cleaving Presisi 90 Derajat", contentType: "Video", contentUrl: "https://lms-ops.id/materials/cleaving-video.mp4", description: "Demonstrasi langkah pengupasan jacket, pembersihan alkohol 99%, dan cleaving sudut < 0.5°.", sequenceOrder: 2, estimatedMinutes: 60, isMandatory: true },
  { id: 3, moduleId: 1, materialTitle: "Slide Standar Redaman Optik OPM & Troubleshooting", contentType: "Slide", contentUrl: "https://lms-ops.id/materials/opm-slide.pptx", description: "Matriks panjang gelombang GPON (1310/1490/1550 nm) dan alur diagnosa redaman tinggi.", sequenceOrder: 3, estimatedMinutes: 45, isMandatory: true },
  { id: 4, moduleId: 1, materialTitle: "Panduan Praktik Lapangan Pemasangan Roset & Patchcord", contentType: "Praktik", contentUrl: "https://lms-ops.id/materials/roset-lab.pdf", description: "Job sheet lab praktik instalasi roset dinding, patchcord SC-UPC, dan uji redaman OPM.", sequenceOrder: 4, estimatedMinutes: 90, isMandatory: true },
  { id: 5, moduleId: 1, materialTitle: "Kuis Evaluasi Mandatori: Dropcore & Redaman FTTH", contentType: "Quiz", contentUrl: "/quiz/qpkg-mod1-pg?moduleId=1", description: "Evaluasi teori batas redaman OPM (-22 dBm), sudut cleaving, dan panjang gelombang GPON.", sequenceOrder: 5, estimatedMinutes: 30, isMandatory: true, quizId: "qpkg-mod1-pg", quizLockType: "none", quizIsManuallyUnlocked: false },
  { id: 6, moduleId: 1, materialTitle: "Esay Analisa Kasus High Loss Dropcore FTTH", contentType: "Quiz", contentUrl: "/quiz/qpkg-mod1-essay?moduleId=1", description: "Uraian analitis lokalisir gangguan redaman tinggi antara port ODP dan roset pelanggan.", sequenceOrder: 6, estimatedMinutes: 25, isMandatory: true, quizId: "qpkg-mod1-essay", quizLockType: "none", quizIsManuallyUnlocked: false },
  { id: 7, moduleId: 1, materialTitle: "Tugas Praktik Terminasi Fast Connector & Uji Redaman OPM", contentType: "Quiz", contentUrl: "/quiz/qpkg-mod1-task?moduleId=1", description: "Pengumpulan eviden praktik terminasi SC-UPC dan pengukuran redaman 1490 nm.", sequenceOrder: 7, estimatedMinutes: 45, isMandatory: true, quizId: "qpkg-mod1-task", quizLockType: "none", quizIsManuallyUnlocked: false },
  { id: 8, moduleId: 1, materialTitle: "TTS 2D Terminologi Instalasi FTTH, OPM & FAB", contentType: "Quiz", contentUrl: "/quiz/qpkg-mod1-tts?moduleId=1", description: "Gamifikasi matriks 9×9 istilah perangkat aktif, pasif, dan alat terminasi dropcore.", sequenceOrder: 8, estimatedMinutes: 20, isMandatory: true, quizId: "qpkg-mod1-tts", quizLockType: "none", quizIsManuallyUnlocked: false },
  { id: 9, moduleId: 1, materialTitle: "Games Urutan SOP Instalasi & Aktivasi FTTH", contentType: "Quiz", contentUrl: "/quiz/qpkg-mod1-games?moduleId=1", description: "Simulasi penyusunan urutan SOP dari cek APD K3 hingga penutupan tiket digital FAB.", sequenceOrder: 9, estimatedMinutes: 20, isMandatory: true, quizId: "qpkg-mod1-games", quizLockType: "none", quizIsManuallyUnlocked: false },
];

export const INITIAL_MODULE_ENABLED_CATEGORIES: Record<number, QuizCategory[]> = {
  1: ["Pilihan Ganda", "Esay", "Tugas", "Teka Teki Silang", "Games"],
};

export const INITIAL_MODULE_WEIGHTS: Record<number, GradingWeightsMap> = {
  1: { "Pilihan Ganda": 25, Esay: 20, Tugas: 25, "Teka Teki Silang": 15, Games: 15 },
};

export const INITIAL_SCHEDULES: Omit<
  TrainingSchedule,
  "participantEnrollmentIds" | "attendanceMap"
>[] = [
    { id: 1, batchCode: "BATCH-2026-01-JKS", trainingNameId: 1, moduleId: 1, trainerId: "u-trainer-1", placementId: 1, method: "Offline", startDate: "2026-01-12", endDate: "2026-01-13", startTime: "08:30", endTime: "17:00", durationValue: 2, durationUnit: "Day", totalHours: 16, roomOrLink: "TC Lab Fiber Jakarta Selatan Lt. 2", maxQuota: 25, scheduleStatus: "Completed" },
    { id: 7, batchCode: "BATCH-2026-07-SMG", trainingNameId: 1, moduleId: 1, trainerId: "u-trainer-1", placementId: 7, method: "Offline", startDate: "2026-07-20", endDate: "2026-07-21", startTime: "08:30", endTime: "17:00", durationValue: 2, durationUnit: "Day", totalHours: 16, roomOrLink: "TC Semarang Simpang Lima", maxQuota: 25, scheduleStatus: "On Progress" },
  ];

export const INITIAL_QUIZ_PACKAGES: ModuleQuizPackage[] = [
  { id: "qpkg-mod1-pg", moduleId: 1, linkedModuleIds: [1], category: "Pilihan Ganda", title: "Kuis Evaluasi Mandatori: Dropcore & Redaman FTTH", description: "Evaluasi teori batas redaman OPM (-22 dBm), sudut cleaving, dan panjang gelombang GPON.", instructions: "Jawab seluruh pertanyaan dengan teliti. Sistem proctoring aktif.", estimatedMinutes: 30, passingGrade: 75, createdBy: "u-trainer-1", createdAt: "2026-01-10" },
  { id: "qpkg-mod1-essay", moduleId: 1, linkedModuleIds: [1], category: "Esay", title: "Esay Analisa Kasus High Loss Dropcore FTTH", description: "Uraian analitis lokalisir gangguan redaman tinggi antara port ODP dan roset pelanggan.", estimatedMinutes: 25, passingGrade: 75, createdBy: "u-trainer-1", createdAt: "2026-01-10" },
  { id: "qpkg-mod1-task", moduleId: 1, linkedModuleIds: [1], category: "Tugas", title: "Tugas Praktik Terminasi Fast Connector & Uji Redaman OPM", description: "Pengumpulan eviden praktik terminasi SC-UPC dan pengukuran redaman 1490 nm.", estimatedMinutes: 45, passingGrade: 75, createdBy: "u-trainer-1", createdAt: "2026-01-10" },
  { id: "qpkg-mod1-tts", moduleId: 1, linkedModuleIds: [1], category: "Teka Teki Silang", title: "TTS 2D Terminologi Instalasi FTTH, OPM & FAB", description: "Gamifikasi matriks 9×9 istilah perangkat aktif, pasif, dan alat terminasi dropcore.", estimatedMinutes: 20, passingGrade: 75, createdBy: "u-trainer-1", createdAt: "2026-01-10" },
  { id: "qpkg-mod1-games", moduleId: 1, linkedModuleIds: [1], category: "Games", title: "Games Urutan SOP Instalasi & Aktivasi FTTH", description: "Simulasi penyusunan urutan SOP dari cek APD K3 hingga penutupan tiket digital FAB.", estimatedMinutes: 20, passingGrade: 75, createdBy: "u-trainer-1", createdAt: "2026-01-10" },
];

export const INITIAL_MC_QUESTIONS: MultipleChoiceQuestion[] = [
  { id: 1, moduleId: 1, quizPackageId: "qpkg-mod1-pg", question: "Berapakah batas maksimal redaman optik (link budget) di sisi ONT pelanggan sesuai standar instalasi FTTH 2026?", options: ["A. -12 dBm", "B. -18 dBm", "C. -22 dBm (Batas toleransi maksimal -25 dBm)", "D. -30 dBm", "E. -35 dBm"], correctIndex: 2 },
  { id: 2, moduleId: 1, quizPackageId: "qpkg-mod1-pg", question: "Berapa sudut kemiringan pemotongan core fiber (cleaving angle) maksimal agar redaman sambungan fast connector optimal?", options: ["A. Kurang dari 0.5 derajat", "B. 2.5 derajat", "C. 5.0 derajat", "D. 10 derajat", "E. 15 derajat"], correctIndex: 0 },
  { id: 3, moduleId: 1, quizPackageId: "qpkg-mod1-pg", question: "Panjang gelombang (wavelength) yang digunakan pada Optical Power Meter (OPM) untuk mengukur sinyal downstream GPON di sisi pelanggan adalah:", options: ["A. 850 nm", "B. 1310 nm", "C. 1490 nm", "D. 1550 nm", "E. 1625 nm"], correctIndex: 2 },
];

export const INITIAL_ESSAY_PROMPTS: EssayPrompt[] = [
  { id: 1, moduleId: 1, quizPackageId: "qpkg-mod1-essay", title: "Analisa Kasus High Loss (Redaman Tinggi) Dropcore FTTH", prompt: "Ketika hasil ukur OPM di ujung patchcord roset pelanggan menunjukkan -29.8 dBm sementara di port splitter ODP adalah -17.5 dBm, jelaskan langkah sistematis lokalisir gangguan (bending, konektor kotor, atau bad cleaving) dan cara perbaikannya!", rubricKeywords: ["OPM", "VFL", "bending", "fast connector", "cleaving", "one-click cleaner", "-22 dBm"] },
];

export const INITIAL_CASE_TASKS: CaseStudyTask[] = [
  { id: 1, moduleId: 1, quizPackageId: "qpkg-mod1-task", title: "Praktik Lapangan Terminasi Fast Connector & Uji Redaman OPM", scenario: "Lakukan penarikan kabel dropcore 1 core dari simulasi ODP ke Roset Optik, pasang Fast Connector SC-UPC, dan ukur redaman menggunakan OPM pada panjang gelombang 1490 nm.", deliverables: ["Foto layar fiber cleaver menunjukkan sudut potongan < 0.5°", "Foto layar OPM menunjukkan hasil redaman <= -22.00 dBm", "Foto kerapihan instalasi S-Clamp, Roset, dan pelabelan dropcore"] },
];

export const INITIAL_CROSSWORD_CLUES: CrosswordClueItem[] = [
  { id: 1, moduleId: 1, quizPackageId: "qpkg-mod1-tts", number: 1, direction: "ACROSS", word: "OPM", clue: "Alat ukur daya/redaman sinyal optik pasif (Singkatan 3 huruf)", row: 0, col: 0 },
  { id: 2, moduleId: 1, quizPackageId: "qpkg-mod1-tts", number: 1, direction: "DOWN", word: "ODP", clue: "Kotak distribusi pasif di tiang dekat rumah pelanggan", row: 0, col: 0 },
  { id: 3, moduleId: 1, quizPackageId: "qpkg-mod1-tts", number: 2, direction: "DOWN", word: "PATCHCORD", clue: "Kabel jumper serat optik kuning penghubung Roset ke modem ONT", row: 0, col: 1 },
  { id: 4, moduleId: 1, quizPackageId: "qpkg-mod1-tts", number: 3, direction: "ACROSS", word: "ONT", clue: "Modem aktif penerima sinyal fiber optik di rumah pelanggan", row: 2, col: 1 },
  { id: 5, moduleId: 1, quizPackageId: "qpkg-mod1-tts", number: 4, direction: "ACROSS", word: "CLEAVER", clue: "Alat pemotong presisi core fiber optik dengan pisau intan", row: 4, col: 1 },
  { id: 6, moduleId: 1, quizPackageId: "qpkg-mod1-tts", number: 5, direction: "ACROSS", word: "FAB", clue: "Form Aktivasi Baru bukti layanan selesai diinstalasi", row: 6, col: 0 },
];

export const INITIAL_SOP_GAMES: SopGameChallenge[] = [
  {
    id: 1,
    moduleId: 1,
    quizPackageId: "qpkg-mod1-games",
    title: "Urutan SOP Standar Instalasi & Aktivasi Pelanggan FTTH",
    description: "Susun tahapan prosedur operasional standar (SOP) teknisi dari persiapan K3 hingga penutupan tiket FAB secara berurutan.",
    orderedSteps: [
      "1. Verifikasi Tiket WO Ixitask, Cek APD K3 (Helm, Harness, Sepatu Safety) & Izin Pelanggan",
      "2. Cek Redaman Port Splitter ODP menggunakan OPM (Pastikan <= -19 dBm)",
      "3. Penarikan Kabel Dropcore dari ODP ke Rumah dengan Pengikatan S-Clamp sesuai Standar",
      "4. Stripping, Cleaving Presisi Core Fiber & Terminasi Fast Connector pada Roset + ONT",
      "5. Aktivasi Provisioning ONT, Uji Speedtest Bersama Pelanggan & Submit Digital FAB di Ixitask",
    ],
  },
];

export const INITIAL_ENROLLMENTS_RAW: Omit<
  UserTrainingEnrollment,
  "finalGrade" | "isPassed"
>[] = [
    // --- Kategori: Field Operations (MOD-FTTH-101) ---
    {
      id: 1,
      traineeId: "u-trainee-1",
      scheduleId: 1,
      fullName: "Rizky Ramadhan",
      phoneNumber: "08571001001",
      jobPositionId: 1,
      jobLevelId: 2,
      placementId: 1,
      gender: "Male",
      companyId: 1, // PT Link Net Tbk (First Media)
      trainingNameId: 1,
      method: "Offline",
      status: "On Progress",
      trainerId: "u-trainer-1",
      durationValue: 2,
      durationUnit: "Day",
      hours: 16,
      moduleId: 1, // MOD-FTTH-101 (Field Operations)
      quizScores: { "Pilihan Ganda": 0, Esay: 0, Tugas: 0, "Teka Teki Silang": 0, Games: 0 },
      completedMaterialIds: [],
      enrolledAt: "2026-01-12",
    },
    {
      id: 7,
      traineeId: "u-trainee-7",
      scheduleId: 7,
      fullName: "Bayu Skak",
      phoneNumber: "08571001007",
      jobPositionId: 6,
      jobLevelId: 2,
      placementId: 7,
      gender: "Male",
      companyId: 7, // PT Eka Mas Republik (MyRepublic)
      trainingNameId: 1,
      method: "Offline",
      status: "On Progress",
      trainerId: "u-trainer-1",
      durationValue: 2,
      durationUnit: "Day",
      hours: 16,
      moduleId: 1, // MOD-FTTH-101 (Field Operations)
      quizScores: { "Pilihan Ganda": 0, Esay: 0, Tugas: 0, "Teka Teki Silang": 0, Games: 0 },
      completedMaterialIds: [],
      enrolledAt: "2026-07-20",
    },
  ];

export const INITIAL_ASSESSMENT_SUBMISSIONS: AssessmentSubmissionRecord[] = [];

export const INITIAL_REPORTS: TrainingReport[] = [];

export const INITIAL_AUDIT_LOGS: AuditLogItem[] = [
  { id: 1, userId: "u-kepala-1", userName: "Ir. Hendra Wijaya, M.T.", userRole: "kepala_admin", actionType: "VERIFY_MODULE", targetTable: "modules", entityId: "1", oldValues: '{"verificationStatus":"Pending Verification"}', newValues: '{"verificationStatus":"Approved","moduleCode":"MOD-FTTH-101"}', createdAt: "2026-01-05 09:15:00" },
  { id: 2, userId: "u-trainer-1", userName: "Budi Santoso, S.T.", userRole: "trainer", actionType: "UPDATE_GRADING_WEIGHTS", targetTable: "module_grading_weights", entityId: "1", oldValues: '{"Pilihan Ganda":20,"Tugas":30}', newValues: '{"Pilihan Ganda":25,"Esay":20,"Tugas":25,"Teka Teki Silang":15,"Games":15}', createdAt: "2026-01-10 14:22:10" },
  { id: 3, userId: "u-admin-1", userName: "Siti Nurhaliza Putri", userRole: "admin", actionType: "ENROLL_TRAINEE", targetTable: "user_training_enrollments", entityId: "1", oldValues: "{}", newValues: '{"fullName":"Rizky Ramadhan","moduleCode":"MOD-FTTH-101","hours":16}', createdAt: "2026-01-12 08:05:44" },
  { id: 4, userId: "u-admin-1", userName: "Siti Nurhaliza Putri", userRole: "admin", actionType: "ADD_MASTER_COMPANY", targetTable: "master_companies", entityId: "10", oldValues: "{}", newValues: '{"companyCode":"CMP-MIT","companyName":"PT Mitra Karya Teknika"}', createdAt: "2026-04-02 09:00:00" },
];

export const INITIAL_TIERED_PROGRAMS: TieredSchoolProgram[] = [
  {
    id: 1,
    programCode: "PSB-FTTH-2026",
    title: "Sekolah Berjenjang Teknisi FTTH Dropcore",
    description:
      "Program pembinaan teknisi lapangan untuk penguasaan instalasi dropcore, terminasi Fast Connector, dan standar redaman optik.",
    targetLevel: "Dasar / L1-L2",
    category: "Field Operations",
    ownerTrainerId: "u-trainer-1",
    status: "Active",
    allowPeriodicSessionAdd: true,
    createdBy: "u-trainer-1",
    createdAt: "2026-01-08",
    updatedAt: "2026-01-12",
    sessions: [
      {
        id: "psb-1-ses-1",
        sessionNumber: 1,
        title: "Sesi 1: Pondasi Instalasi Dropcore & Fast Connector",
        description:
          "Penguasaan penarikan kabel dropcore dari ODP ke Roset, standar redaman <= -22 dBm, dan urutan SOP K3 awal.",
        estimatedHours: 16,
        status: "Published",
        releasedAt: "2026-01-12",
        moduleIds: [1],
        quizPackageIds: [
          "qpkg-mod1-pg",
          "qpkg-mod1-essay",
          "qpkg-mod1-task",
          "qpkg-mod1-tts",
          "qpkg-mod1-games",
        ],
        caseStudies: [
          {
            id: "cs-1-1",
            sourceCaseTaskId: 1,
            title: "Praktik Lapangan Terminasi Fast Connector & Uji Redaman OPM",
            scenario:
              "Lakukan penarikan kabel dropcore 1 core dari simulasi ODP ke Roset Optik, pasang Fast Connector SC-UPC, dan ukur redaman pada panjang gelombang 1490 nm.",
            deliverables: [
              "Foto layar fiber cleaver sudut < 0.5°",
              "Foto layar OPM redaman <= -22.00 dBm",
              "Foto kerapihan instalasi S-Clamp & Roset",
            ],
            isMandatory: true,
            passingScore: 75,
          },
        ],
        provisions: {
          requireModules: true,
          requireQuizOrGames: true,
          requireCaseStudies: true,
          unlockRule: "open",
          minimumScore: 75,
          releasePeriodLabel: "Periode 1 • Minggu 1",
          trainerNotes:
            "Peserta wajib menuntaskan modul MOD-FTTH-101 beserta seluruh antrian materi & evaluasi terpadu.",
        },
      },
    ],
  },
];

export function buildInitialSchedules(): TrainingSchedule[] {
  return INITIAL_SCHEDULES.map((sched) => {
    const matched = INITIAL_ENROLLMENTS_RAW.filter((e) => e.scheduleId === sched.id);
    const participantEnrollmentIds = matched.map((e) => e.id);
    const attendanceMap: Record<number, BatchAttendanceEntry> = {};
    matched.forEach((enr) => {
      const defaultStatus =
        sched.scheduleStatus === "Completed"
          ? "Hadir"
          : sched.scheduleStatus === "On Progress"
            ? "Hadir"
            : "Belum Dicatat";
      attendanceMap[enr.id] = {
        enrollmentId: enr.id,
        status: defaultStatus,
        note:
          defaultStatus === "Hadir"
            ? "Kehadiran batch terverifikasi"
            : "Menunggu presensi sesi",
        updatedAt: sched.startDate,
        updatedBy: sched.trainerId,
      };
    });
    return {
      ...sched,
      participantEnrollmentIds,
      attendanceMap,
      attendanceHistory: [],
    };
  });
}

export function buildInitialEnrollments(
  schedules: TrainingSchedule[] = buildInitialSchedules()
): UserTrainingEnrollment[] {
  return INITIAL_ENROLLMENTS_RAW.map((raw) => {
    const weights =
      INITIAL_MODULE_WEIGHTS[raw.moduleId] || INITIAL_MODULE_WEIGHTS[1];
    const mod = INITIAL_MODULES.find((m) => m.id === raw.moduleId);
    const modMats = INITIAL_MATERIALS.filter((m) => m.moduleId === raw.moduleId);
    const baseEnr: UserTrainingEnrollment = {
      ...raw,
      finalGrade:
        raw.status === "Cancelled"
          ? 0
          : computeWeightedGrade(raw.quizScores, weights),
      isPassed: false,
    };
    const evalRes = evaluateCompletionAndCertificate({
      enrollment: baseEnr,
      module: mod,
      moduleMaterials: modMats,
      quizPackages: INITIAL_QUIZ_PACKAGES,
      weights,
      submissions: INITIAL_ASSESSMENT_SUBMISSIONS,
      schedules,
    });
    return {
      ...baseEnr,
      finalGrade: evalRes.finalGrade,
      isPassed:
        evalRes.isGradePassed &&
        evalRes.areQuizzesPassed &&
        !evalRes.hasPendingReview &&
        evalRes.isExamPassed &&
        evalRes.isEnrollmentActive,
    };
  });
}

export function buildInitialSeedSnapshot(): LMSStoreSnapshot {
  const schedules = buildInitialSchedules();
  const enrollments = buildInitialEnrollments(schedules);
  const personalNotesByUserMaterial: Record<string, Record<number, string>> = {};
  enrollments.forEach((enr) => {
    if (enr.materialNotes && Object.keys(enr.materialNotes).length > 0) {
      personalNotesByUserMaterial[enr.traineeId] = {
        ...(personalNotesByUserMaterial[enr.traineeId] || {}),
        ...enr.materialNotes,
      };
    }
  });

  return {
    schemaVersion: 2,
    users: INITIAL_USERS,
    companies: INITIAL_COMPANIES,
    placements: INITIAL_PLACEMENTS,
    jobPositions: INITIAL_POSITIONS,
    jobLevels: INITIAL_LEVELS,
    trainingNames: INITIAL_TRAINING_NAMES,
    modules: INITIAL_MODULES,
    materials: INITIAL_MATERIALS,
    moduleEnabledCategories: INITIAL_MODULE_ENABLED_CATEGORIES,
    moduleWeights: INITIAL_MODULE_WEIGHTS,
    moduleWeightModes: {},
    schedules,
    quizPackages: INITIAL_QUIZ_PACKAGES,
    mcQuestions: INITIAL_MC_QUESTIONS,
    essayPrompts: INITIAL_ESSAY_PROMPTS,
    caseTasks: INITIAL_CASE_TASKS,
    crosswordClues: INITIAL_CROSSWORD_CLUES,
    sopGames: INITIAL_SOP_GAMES,
    assessmentSubmissions: INITIAL_ASSESSMENT_SUBMISSIONS,
    enrollments,
    reports: INITIAL_REPORTS,
    auditLogs: INITIAL_AUDIT_LOGS,
    tieredPrograms: INITIAL_TIERED_PROGRAMS,
    personalNotesByUserMaterial,
  };
}
