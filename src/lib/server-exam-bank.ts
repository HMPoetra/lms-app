import type { ExamBankQuestion } from "./lms-engine";

/**
 * Server-authoritative default exam answer bank.
 * Kept strictly in server-only modules so correctIndex never leaks to browser bundles.
 */
export const DEFAULT_EXAM_QUESTION_BANK: ExamBankQuestion[] = [
  {
    id: 9001,
    question:
      "Berapa batas maksimal redaman optik (RX Optical Power) standar instalasi FTTH rumah pelanggan agar layanan tetap optimal?",
    options: [
      "-8 dBm hingga -12 dBm",
      "-15 dBm hingga -25 dBm (toleransi maksimal -27 dBm)",
      "-30 dBm hingga -35 dBm",
      "+5 dBm hingga +10 dBm",
    ],
    correctIndex: 1,
    weight: 20,
  },
  {
    id: 9002,
    question:
      "Alat Pelindung Diri (APD) wajib yang HARUS digunakan teknisi sebelum menaiki tangga/tiang distribusi udara adalah...",
    options: [
      "Sarung tangan kain tipis & sandal lapangan",
      "Full Body Harness + Lanyard, Helm Safety, dan Sepatu Safety Anti-Slip",
      "Kacamata hitam & jaket parasut",
      "Hanya rompi reflektif tanpa sabuk pengaman",
    ],
    correctIndex: 1,
    weight: 20,
  },
  {
    id: 9003,
    question:
      "Jika terjadi gangguan LOS (Loss of Signal) merah pada ONT pelanggan, langkah diagnosa fisik pertama di lapangan yang tepat adalah...",
    options: [
      "Langsung mengganti unit ONT tanpa mengecek redaman",
      "Mengukur redaman patchcord/pigtail di sisi pelanggan dan ODP menggunakan Optical Power Meter (OPM)",
      "Mereset konfigurasi server OLT pusat secara sepihak",
      "Memutus kabel dropcore tetangga untuk mengetes jalur",
    ],
    correctIndex: 1,
    weight: 20,
  },
  {
    id: 9004,
    question:
      "Apa tujuan utama penggunaan Visual Fault Locator (VFL / Senter Laser Optik) saat terminasi dan splicing?",
    options: [
      "Mengukur bandwidth upload pelanggan",
      "Mendeteksi titik putus, macrobending tajam, atau kebocoran cahaya pada core fiber secara visual",
      "Mengupas jaket luar kabel dropcore secara otomatis",
      "Mengunci konektor SC/APC ke port ODP",
    ],
    correctIndex: 1,
    weight: 20,
  },
  {
    id: 9005,
    question:
      "Dalam SOP penutupan tiket gangguan & verifikasi NOC, bukti apa yang wajib dilampirkan teknisi?",
    options: [
      "Hanya pesan singkat tanpa angka hasil ukur",
      "Foto hasil ukur OPM sebelum & sesudah perbaikan, foto kerapian terminasi ODP/ONT, serta konfirmasi pelanggan",
      "Tangkapan layar saldo kuota ponsel teknisi",
      "Nomor seri baterai multimeter",
    ],
    correctIndex: 1,
    weight: 20,
  },
];
