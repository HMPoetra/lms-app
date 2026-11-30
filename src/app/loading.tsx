import React from "react";
import { PageLoadingView } from "@/components/PageLoadingView";

export default function GlobalLoading() {
  return (
    <PageLoadingView
      variant="workspace"
      title="Memuat Halaman..."
      subtitle="Menyiapkan data, komponen antarmuka, dan modul pelatihan MEGAVISION TC 2026..."
    />
  );
}

