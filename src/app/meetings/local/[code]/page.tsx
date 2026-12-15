"use client";

import React, { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

export default function LocalMeetingCodeRedirectPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = decodeURIComponent(String(params?.code || "")).trim().toUpperCase();

  useEffect(() => {
    if (code) {
      router.replace(`/meetings/local?code=${encodeURIComponent(code)}`);
    } else {
      router.replace("/meetings/local");
    }
  }, [code, router]);

  return (
    <div className="py-16 flex flex-col items-center justify-center gap-3">
      <div className="w-10 h-10 rounded-full border-4 border-blue-600 border-t-transparent animate-spin" />
      <p className="text-sm text-slate-500">Membuka ruang Kelas Online Local...</p>
    </div>
  );
}
