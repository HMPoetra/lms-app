import React from "react";
import { PageLoadingView } from "@/components/PageLoadingView";

export default function ModuleDetailLoading() {
  return (
    <PageLoadingView
      variant="module"
      title="Memuat Detail Modul & Sub-Materi..."
      subtitle="Menyiapkan daftar urutan materi dinamis, paket kuis, dan aturan prasyarat modul..."
    />
  );
}

