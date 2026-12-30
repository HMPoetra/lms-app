import { NextResponse } from "next/server";
import { generateTermsPolicyPdfBytes } from "@/lib/terms-policy-pdf";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const forceDownload = searchParams.get("download") === "1";
    const pdfBytes = await generateTermsPolicyPdfBytes();
    const disposition = forceDownload ? "attachment" : "inline";

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="Syarat-Ketentuan-dan-Kebijakan-Privasi-MEGAVISION-LMS.pdf"`,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[TERMS_POLICY_PDF_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal membuat dokumen PDF Syarat & Ketentuan." },
      { status: 500 }
    );
  }
}
