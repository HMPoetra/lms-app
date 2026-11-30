import React from "react";
import { PageLoadingView } from "@/components/PageLoadingView";

export default function CreateQuizLoading() {
  return (
    <PageLoadingView
      variant="quiz"
      title="Memuat Halaman Pembuatan Quiz..."
      subtitle="Menyiapkan pilihan kategori evaluasi, daftar modul terkait, dan form builder awal..."
    />
  );
}

