const PHRASE_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:foto\s*profil|photo\s*profile|foto\s*profile|photo\s*profil|poto\s*profil|foto\s*diri|profpic|fp|pp)\b/gi, "foto profil"],
  [/\b(?:kelas\s*online\s*local|kelas\s*online\s*lokal|kol\s*local)\b/gi, "kelas online local"],
  [/\b(?:virtual\s*meeting|video\s*conference|vicon|gmeet|google\s*meet)\b/gi, "kelas online"],
  [/\b(?:share\s*screen|screenshare|bagikan\s*layar|bagi\s*layar)\b/gi, "share screen"],
  [/\b(?:raise\s*hand|angkat\s*tangan|acungkan\s*tangan)\b/gi, "raise hand"],
  [/\b(?:virtual\s*background|latar\s*belakang|ganti\s*bg|ubah\s*bg)\b/gi, "background"],
  [/\b(?:teka\s*teki\s*silang|crossword)\b/gi, "tts"],
  [/\b(?:voice\s*note|voice\s*notes|pesan\s*suara|vn)\b/gi, "audio"],
  [/\b(?:sistem\s*operasi|system\s*operasi)\b/gi, "system operasi"],
  [/\b(?:future\s*leader|sekolah\s*berjenjang|mfl|psb)\b/gi, "megavision future leader"],
  [/\b(?:pustaka\s*kerja|e-?library)\b/gi, "pustaka kerja"],
  [/\b(?:head\s*admin|kepala\s*admin|ka\s*admin)\b/gi, "kepala admin"],
  [/\b(?:terima\s*kasih|trima\s*kasih|mksh|tq|thx|tks)\b/gi, "terimakasih"],
  [/\b(?:e-?sertifikat|e-?certificate|sertif|certif)\b/gi, "sertifikat"],
];

const TOKEN_ALIAS_MAP: Record<string, string> = {
  // Photo & Profile variants
  photo: "foto",
  poto: "foto",
  phooto: "foto",
  foto: "foto",
  picture: "foto",
  pic: "foto",
  pics: "foto",
  img: "foto",
  image: "foto",
  images: "foto",
  gambar: "foto",
  gmbr: "foto",
  avatar: "foto",
  profil: "profil",
  profile: "profil",
  profl: "profil",
  akun: "akun",
  account: "akun",

  // Auth & security
  login: "login",
  signin: "login",
  log: "login",
  pw: "password",
  pass: "password",
  passw: "password",
  pasword: "password",
  sandi: "password",
  katasandi: "password",

  // Media & files
  vidio: "video",
  vdo: "video",
  vid: "video",
  video: "video",
  audio: "audio",
  vn: "audio",
  suara: "audio",
  rekam: "rekam",
  rekaman: "rekam",
  record: "rekam",
  recording: "rekam",
  rec: "rekam",

  // Learning & curriculum
  modul: "modul",
  module: "modul",
  modl: "modul",
  silabus: "silabus",
  syllabus: "silabus",
  materi: "materi",
  material: "materi",
  pelajaran: "materi",
  bhn: "bahan",
  kuis: "quiz",
  quis: "quiz",
  qwiz: "quiz",
  quiz: "quiz",
  esay: "essay",
  esai: "essay",
  essay: "essay",
  tgs: "tugas",
  assignment: "tugas",
  ujian: "ujian",
  exam: "ujian",
  uas: "ujian",
  eval: "evaluasi",
  evaluasi: "evaluasi",
  assessment: "evaluasi",
  asesmen: "evaluasi",
  penilaian: "evaluasi",

  // Certificates & grades
  sertif: "sertifikat",
  sertifikat: "sertifikat",
  certificate: "sertifikat",
  cert: "sertifikat",
  piagam: "sertifikat",
  nilai: "nilai",
  skor: "nilai",
  score: "nilai",
  grade: "nilai",
  grades: "nilai",
  rapot: "raport",
  rapor: "raport",
  transkrip: "transkrip",
  transcript: "transkrip",
  lulus: "lulus",
  kelulusan: "lulus",
  kkm: "kkm",
  passing: "kkm",

  // Attendance & schedules
  jdwl: "jadwal",
  jadwal: "jadwal",
  skedul: "jadwal",
  schedule: "jadwal",
  absen: "absensi",
  absensi: "absensi",
  presensi: "absensi",
  kehadiran: "absensi",
  attendance: "absensi",
  hadir: "hadir",

  // Users & roles
  peserta: "peserta",
  trainee: "peserta",
  learner: "peserta",
  siswa: "peserta",
  murid: "peserta",
  pemateri: "trainer",
  trainer: "trainer",
  instruktur: "trainer",
  mentor: "trainer",
  pengajar: "trainer",
  divisi: "department",
  div: "department",
  dept: "department",
  departemen: "department",
  cabang: "system",
  lvl: "level",
  jbtn: "jabatan",

  // Meetings & controls
  meet: "online",
  meeting: "online",
  rapat: "online",
  zoom: "online",
  cam: "kamera",
  webcam: "kamera",
  camera: "kamera",
  mic: "mikrofon",
  mik: "mikrofon",
  microphone: "mikrofon",
  bg: "background",
  bground: "background",
  latar: "background",

  // Actions & approvals
  uplod: "upload",
  aplod: "upload",
  unggah: "upload",
  upload: "upload",
  donlod: "download",
  donwload: "download",
  dwonload: "download",
  unduh: "download",
  download: "download",
  acc: "approval",
  approve: "approval",
  aprove: "approval",
  aproval: "approval",
  persetujuan: "approval",
  setuju: "approval",
  revisi: "revisi",
  tolak: "tolak",
  reject: "tolak",
  bikin: "buat",
  buat: "buat",
  create: "buat",
  tmbh: "tambah",
  add: "tambah",
  hps: "hapus",
  del: "hapus",
  delete: "hapus",
  remove: "hapus",
  ubah: "edit",
  ganti: "edit",
  gnti: "edit",
  update: "edit",
  perbarui: "edit",
  liat: "lihat",
  lht: "lihat",
  cek: "lihat",
  exp: "kedaluwarsa",
  expired: "kedaluwarsa",
  kadaluarsa: "kedaluwarsa",
  permanen: "permanen",
  permanent: "permanen",

  // Common Indonesian informal abbreviations & typos
  gmna: "bagaimana",
  gmn: "bagaimana",
  gimana: "bagaimana",
  bgmn: "bagaimana",
  bgaimana: "bagaimana",
  bgn: "bagaimana",
  dgn: "dengan",
  dg: "dengan",
  yg: "yang",
  yng: "yang",
  utk: "untuk",
  untk: "untuk",
  tdk: "tidak",
  gak: "tidak",
  gk: "tidak",
  ga: "tidak",
  ngga: "tidak",
  nggak: "tidak",
  ndak: "tidak",
  blm: "belum",
  sdh: "sudah",
  udh: "sudah",
  bs: "bisa",
  bsa: "bisa",
  dpt: "dapat",
  sy: "saya",
  aq: "saya",
  aku: "saya",
  gw: "saya",
  gue: "saya",
  ku: "saya",
  kpn: "kapan",
  dmn: "dimana",
  brp: "berapa",
  knp: "kenapa",
  krn: "karena",
  dr: "dari",
  pd: "pada",
  dlm: "dalam",
  tsb: "tersebut",
  tlg: "tolong",
  tlng: "tolong",
  mhn: "mohon",
  info: "informasi",
  inf: "informasi",
  cra: "cara",
  kls: "kelas",
  onln: "online",
  bwt: "buat",
  pke: "pakai",
  nli: "nilai",
  sya: "saya",
  jwbn: "jawaban",
  jwb: "jawab",
  skrg: "sekarang",
  org: "orang",
  bsk: "besok",
  pekerjaan: "tugas",
  kerjaan: "tugas",
  pr: "tugas",
  reminder: "pengingat",
  remaind: "pengingat",
  notif: "notifikasi",
  pustaka: "pustaka",
  library: "pustaka",
  perpus: "pustaka",
  perpustakaan: "pustaka",
};

const STOPWORDS_CANONICAL = new Set([
  "yang", "dan", "di", "ke", "dari", "untuk", "pada", "dengan", "adalah", "atau",
  "ini", "itu", "ada", "tidak", "bisa", "dapat", "akan", "dalam", "oleh", "sebagai",
  "jika", "agar", "serta", "juga", "sudah", "belum", "harus", "saya", "anda", "kami",
  "bagaimana", "cara", "apa", "siapa", "kapan", "dimana", "mengapa", "kenapa",
  "the", "and", "or", "in", "on", "for", "to", "of", "is", "are", "how", "what",
]);

function collapseRepeatedChars(word: string): string {
  // Collapse 3+ consecutive identical letters (e.g. "foootooo" -> "foto", "kuizzz" -> "kuis")
  let collapsed = word.replace(/([a-z])\1{2,}/g, "$1");
  // Also try double-vowel/consonant squeeze if alias matches (e.g. "phooto" -> "photo")
  if (!TOKEN_ALIAS_MAP[collapsed]) {
    const doubleCollapsed = collapsed.replace(/([a-z])\1+/g, "$1");
    if (TOKEN_ALIAS_MAP[doubleCollapsed]) {
      return TOKEN_ALIAS_MAP[doubleCollapsed];
    }
  }
  return collapsed;
}

export function normalizeSingleToken(raw: string): string {
  const lower = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F]/g, "");
  if (!lower) return "";
  if (TOKEN_ALIAS_MAP[lower]) return TOKEN_ALIAS_MAP[lower];
  const squeezed = collapseRepeatedChars(lower);
  if (TOKEN_ALIAS_MAP[squeezed]) return TOKEN_ALIAS_MAP[squeezed];
  return squeezed;
}

export function normalizePhraseText(rawText: string): string {
  let out = String(rawText || "").toLowerCase();
  for (const [re, replacement] of PHRASE_REPLACEMENTS) {
    out = out.replace(re, replacement);
  }
  const tokens = out
    .replace(/[^a-z0-9\u00C0-\u024F]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((w) => normalizeSingleToken(w))
    .filter(Boolean);

  // Collapse adjacent duplicate tokens produced when synonyms are stacked (e.g. "foto pp" -> "foto profil")
  const deduped: string[] = [];
  for (const tok of tokens) {
    if (deduped.length === 0 || deduped[deduped.length - 1] !== tok) {
      deduped.push(tok);
    }
  }
  return deduped.join(" ");
}

export function tokenizeNormalizedText(text: string): string[] {
  const norm = normalizePhraseText(text);
  if (!norm) return [];
  return norm
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOPWORDS_CANONICAL.has(tok));
}

/**
 * Bounded Damerau-Levenshtein distance supporting insertions, deletions,
 * substitutions, and adjacent character transpositions (common human typos).
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 2) return 99;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

export function scoreFuzzyTokenAgainstChunk(
  queryToken: string,
  chunkTokSet: Set<string>,
  chunkTokens: string[]
): number {
  if (!queryToken) return 0;
  if (chunkTokSet.has(queryToken)) return 1.0;

  let bestScore = 0;
  const maxAllowedDist = queryToken.length >= 7 ? 2 : queryToken.length >= 4 ? 1 : 0;

  for (const ct of chunkTokens) {
    if (queryToken.length >= 4 && (ct.startsWith(queryToken) || queryToken.startsWith(ct))) {
      bestScore = Math.max(bestScore, 0.78);
    }
    if (maxAllowedDist > 0 && Math.abs(ct.length - queryToken.length) <= maxAllowedDist) {
      const dist = damerauLevenshtein(queryToken, ct);
      if (dist <= maxAllowedDist) {
        const fuzzyScore = dist === 1 ? 0.85 : 0.72;
        bestScore = Math.max(bestScore, fuzzyScore);
      }
    }
    if (bestScore >= 0.85) break;
  }

  return bestScore;
}
