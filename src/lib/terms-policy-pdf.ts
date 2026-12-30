import fs from "node:fs";
import path from "node:path";
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "pdf-lib";

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 48;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;
const TOP_Y = A4_HEIGHT - 48;
const BOTTOM_Y = 56;

const COLOR_PRIMARY = rgb(0.118, 0.247, 0.62); // #1E3F9E
const COLOR_TEXT = rgb(0.094, 0.129, 0.18); // #18212E
const COLOR_MUTED = rgb(0.392, 0.455, 0.545); // #64748B
const COLOR_BORDER = rgb(0.84, 0.87, 0.91);
const COLOR_BG_SOFT = rgb(0.955, 0.968, 0.985);
const COLOR_ACCENT_GREEN = rgb(0.059, 0.463, 0.431); // #0F766E

function toSafeText(input: string): string {
  return input
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapByWidth(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const clean = toSafeText(text);
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

let cachedBytes: Uint8Array | null = null;

interface ContentBlock {
  subheading: string;
  paragraphs?: string[];
  bullets?: string[];
}

const TERMS_SECTIONS: ContentBlock[] = [
  {
    subheading: "a. Akun & Aktivasi Awal",
    paragraphs: [
      "Setiap pengguna memperoleh akun resmi dari Administrator. Pada saat masuk pertama kali, Anda wajib melengkapi profil diri, memverifikasi alamat email, dan mengganti kata sandi awal dengan kata sandi pribadi yang baru sebelum dapat membuka materi maupun modul pelatihan.",
    ],
  },
  {
    subheading: "b. Kerahasiaan Akun",
    paragraphs: [
      "Anda bertanggung jawab menjaga kerahasiaan kata sandi dan tidak meminjamkan akun kepada orang lain. Demi keamanan, akun akan otomatis keluar apabila tidak ada aktivitas di dalam LMS selama 24 jam berturut-turut.",
    ],
  },
  {
    subheading: "c. Etika Belajar & Evaluasi",
    paragraphs: [
      "Peserta wajib mengikuti alur materi, kuis, tugas tertulis, dan ujian secara jujur. Materi pelatihan internal hanya diperuntukkan bagi kebutuhan belajar di lingkungan perusahaan dan tidak boleh disebarluaskan tanpa izin resmi.",
    ],
  },
  {
    subheading: "d. Ketepatan Data",
    paragraphs: [
      "Pastikan data yang Anda masukkan - termasuk Nomor Induk Karyawan (5 digit angka), nama lengkap, alamat email, dan nomor WhatsApp - benar serta milik Anda sendiri agar pencatatan nilai, riwayat pelatihan, dan penerbitan sertifikat berjalan dengan akurat.",
    ],
  },
];

const PRIVACY_SECTIONS: ContentBlock[] = [
  {
    subheading: "a. Data yang Kami Simpan",
    bullets: [
      "Identitas akun: nama lengkap, username, dan foto profil.",
      "Nomor Induk Karyawan (NIK) sebanyak 5 digit angka.",
      "Kontak resmi: alamat email aktif dan nomor WhatsApp.",
      "Data kepegawaian: jenis kelamin, perusahaan, lokasi penempatan (System Operasi), jabatan, departemen, dan level jabatan.",
      "Catatan pembelajaran: progres materi, kehadiran pelatihan, nilai evaluasi, serta data sertifikat.",
    ],
  },
  {
    subheading: "b. Tujuan Penggunaan Data",
    paragraphs: [
      "Data tersebut digunakan semata-mata untuk mendukung pelaksanaan pelatihan karyawan, memverifikasi identitas peserta dan pemateri, mengirimkan informasi atau notifikasi terkait pembelajaran, menyusun laporan kompetensi internal, dan menerbitkan sertifikat resmi.",
    ],
  },
  {
    subheading: "c. Perlindungan & Pembatasan Akses",
    paragraphs: [
      "Kami melindungi data pribadi Anda dengan penyimpanan yang aman dan membatasi siapa saja yang dapat melihatnya berdasarkan peran tugas masing-masing. Nomor Induk Karyawan (NIK) disamarkan pada tampilan umum dan tidak dibagikan kepada pihak yang tidak berkepentingan. Kami tidak menjual atau membagikan data pribadi Anda untuk kepentingan komersial pihak luar.",
    ],
  },
  {
    subheading: "d. Masa Penyimpanan",
    paragraphs: [
      "Data pribadi dan riwayat pelatihan disimpan selama Anda masih terdaftar aktif atau selama diperlukan untuk keperluan administrasi, audit pelatihan, serta kewajiban perusahaan. Setelah masa tersebut berakhir, data dapat dihapus atau dibuat tidak dapat dikenali lagi sesuai kebijakan internal.",
    ],
  },
  {
    subheading: "e. Hak Anda",
    paragraphs: [
      "Sesuai ketentuan perlindungan data pribadi yang berlaku di Indonesia (UU No. 27 Tahun 2022), Anda berhak mengetahui data yang tersimpan, memperbarui informasi yang kurang tepat melalui halaman Profil atau Administrator, serta mengajukan pertanyaan maupun permintaan terkait pengelolaan data Anda.",
    ],
  },
  {
    subheading: "f. Perubahan Kebijakan",
    paragraphs: [
      "Syarat & Ketentuan serta Kebijakan Privasi ini dapat diperbarui sewaktu-waktu apabila terdapat perubahan layanan atau ketentuan perusahaan. Versi terbaru akan selalu tersedia melalui dokumen ini.",
    ],
  },
];

export async function generateTermsPolicyPdfBytes(): Promise<Uint8Array> {
  if (cachedBytes) return cachedBytes;

  const pdf = await PDFDocument.create();
  pdf.setTitle("Syarat & Ketentuan serta Kebijakan Privasi - MEGAVISION LMS");
  pdf.setAuthor("MEGAVISION Training Center");
  pdf.setSubject("Syarat & Ketentuan dan Kebijakan Privasi Pengguna LMS");

  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pages: PDFPage[] = [];
  let page = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
  pages.push(page);
  let y = TOP_Y;

  const ensureSpace = (needed: number) => {
    if (y - needed < BOTTOM_Y) {
      page = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
      pages.push(page);
      y = TOP_Y;
    }
  };

  // Top accent bar
  page.drawRectangle({
    x: 0,
    y: A4_HEIGHT - 8,
    width: A4_WIDTH,
    height: 8,
    color: COLOR_PRIMARY,
  });

  // Optional MEGAVISION logo
  let textStartX = MARGIN_X;
  try {
    const logoPath = path.join(process.cwd(), "public", "logo.png");
    if (fs.existsSync(logoPath)) {
      const logoBytes = fs.readFileSync(logoPath);
      const logoImg = await pdf.embedPng(logoBytes);
      const scale = Math.min(44 / logoImg.width, 44 / logoImg.height);
      const w = logoImg.width * scale;
      const h = logoImg.height * scale;
      page.drawImage(logoImg, {
        x: MARGIN_X,
        y: y - h + 4,
        width: w,
        height: h,
      });
      textStartX = MARGIN_X + w + 12;
    }
  } catch {
    // Non-fatal: continue cleanly without logo
  }

  page.drawText("MEGAVISION TRAINING CENTER", {
    x: textStartX,
    y: y - 10,
    size: 10,
    font: fontBold,
    color: COLOR_PRIMARY,
  });
  page.drawText("Terakhir diperbarui: 30 Desember 2026", {
    x: textStartX,
    y: y - 24,
    size: 8.5,
    font: fontRegular,
    color: COLOR_MUTED,
  });

  y -= 54;

  // Document Title
  const titleLines = wrapByWidth(
    "Syarat & Ketentuan serta Kebijakan Privasi",
    fontBold,
    18,
    CONTENT_WIDTH
  );
  for (const line of titleLines) {
    page.drawText(line, {
      x: MARGIN_X,
      y,
      size: 18,
      font: fontBold,
      color: COLOR_TEXT,
    });
    y -= 23;
  }

  y -= 2;
  const introLines = wrapByWidth(
    "Dokumen ini menjelaskan aturan penggunaan platform pembelajaran dan cara MEGAVISION Training Center LMS menjaga serta mengelola data pribadi Anda dengan bahasa yang jelas dan mudah dipahami.",
    fontRegular,
    9.8,
    CONTENT_WIDTH
  );
  for (const line of introLines) {
    page.drawText(line, {
      x: MARGIN_X,
      y,
      size: 9.8,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    y -= 14;
  }

  y -= 10;
  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: A4_WIDTH - MARGIN_X, y },
    thickness: 1,
    color: COLOR_BORDER,
  });
  y -= 22;

  const drawSectionHeading = (title: string, accentColor = COLOR_PRIMARY) => {
    ensureSpace(44);
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 16,
      width: 4,
      height: 20,
      color: accentColor,
    });
    page.drawText(toSafeText(title), {
      x: MARGIN_X + 12,
      y: y - 11,
      size: 13,
      font: fontBold,
      color: COLOR_TEXT,
    });
    y -= 30;
  };

  const drawBlocks = (blocks: ContentBlock[]) => {
    for (const block of blocks) {
      const subLines = wrapByWidth(block.subheading, fontBold, 10.5, CONTENT_WIDTH);
      ensureSpace(subLines.length * 14 + 26);
      for (const sLine of subLines) {
        page.drawText(sLine, {
          x: MARGIN_X,
          y,
          size: 10.5,
          font: fontBold,
          color: COLOR_TEXT,
        });
        y -= 14;
      }

      if (block.paragraphs) {
        for (const para of block.paragraphs) {
          const pLines = wrapByWidth(para, fontRegular, 9.6, CONTENT_WIDTH);
          ensureSpace(pLines.length * 13.8 + 6);
          for (const pLine of pLines) {
            page.drawText(pLine, {
              x: MARGIN_X,
              y,
              size: 9.6,
              font: fontRegular,
              color: rgb(0.2, 0.255, 0.333),
            });
            y -= 13.8;
          }
          y -= 4;
        }
      }

      if (block.bullets) {
        for (const bullet of block.bullets) {
          const bLines = wrapByWidth(bullet, fontRegular, 9.6, CONTENT_WIDTH - 14);
          ensureSpace(bLines.length * 13.8 + 3);
          page.drawText("-", {
            x: MARGIN_X + 3,
            y,
            size: 9.6,
            font: fontBold,
            color: COLOR_PRIMARY,
          });
          for (const bLine of bLines) {
            page.drawText(bLine, {
              x: MARGIN_X + 14,
              y,
              size: 9.6,
              font: fontRegular,
              color: rgb(0.2, 0.255, 0.333),
            });
            y -= 13.8;
          }
          y -= 2;
        }
        y -= 3;
      }

      y -= 6;
    }
  };

  drawSectionHeading("1. Syarat & Ketentuan Penggunaan", COLOR_PRIMARY);
  drawBlocks(TERMS_SECTIONS);

  y -= 6;
  drawSectionHeading("2. Kebijakan Privasi & Pengelolaan Data", COLOR_ACCENT_GREEN);
  drawBlocks(PRIVACY_SECTIONS);

  // Contact box
  ensureSpace(105);
  y -= 4;
  const boxTop = y;
  const boxHeight = 86;
  page.drawRectangle({
    x: MARGIN_X,
    y: boxTop - boxHeight,
    width: CONTENT_WIDTH,
    height: boxHeight,
    color: COLOR_BG_SOFT,
    borderColor: COLOR_BORDER,
    borderWidth: 1,
  });

  let cy = boxTop - 18;
  page.drawText("Hubungi Tim Training Center", {
    x: MARGIN_X + 14,
    y: cy,
    size: 10.5,
    font: fontBold,
    color: COLOR_TEXT,
  });
  cy -= 15;
  const addrLines = wrapByWidth(
    "Alamat: Jl. Batununggal Indah Raya No.396, Batununggal, Kec. Bandung Kidul, Kota Bandung, Jawa Barat 40266",
    fontRegular,
    8.8,
    CONTENT_WIDTH - 28
  );
  for (const l of addrLines) {
    page.drawText(l, {
      x: MARGIN_X + 14,
      y: cy,
      size: 8.8,
      font: fontRegular,
      color: rgb(0.25, 0.3, 0.38),
    });
    cy -= 12.5;
  }
  page.drawText("WhatsApp: 0851-8995-0775", {
    x: MARGIN_X + 14,
    y: cy,
    size: 8.8,
    font: fontRegular,
    color: rgb(0.25, 0.3, 0.38),
  });
  cy -= 12.5;
  page.drawText("Email: training@megavision.net.id", {
    x: MARGIN_X + 14,
    y: cy,
    size: 8.8,
    font: fontRegular,
    color: COLOR_PRIMARY,
  });

  // Footer with page numbers
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: 40 },
      end: { x: A4_WIDTH - MARGIN_X, y: 40 },
      thickness: 0.6,
      color: COLOR_BORDER,
    });
    p.drawText("MEGAVISION Training Center LMS - Dokumen Syarat, Ketentuan & Privasi", {
      x: MARGIN_X,
      y: 26,
      size: 7.8,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    const label = `Halaman ${idx + 1} dari ${totalPages}`;
    const labelWidth = fontRegular.widthOfTextAtSize(label, 7.8);
    p.drawText(label, {
      x: A4_WIDTH - MARGIN_X - labelWidth,
      y: 26,
      size: 7.8,
      font: fontRegular,
      color: COLOR_MUTED,
    });
  });

  cachedBytes = await pdf.save();
  return cachedBytes;
}
