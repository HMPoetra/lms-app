import React from "react";
import { PageLoadingView } from "@/components/PageLoadingView";

export default function QuizDetailLoading() {
  return (
    <PageLoadingView
      variant="quiz"
      title="Memuat Workspace Detail Quiz..."
      subtitle="Menyiapkan form evaluasi, editor bobot soal, dan rekap hasil peserta..."
    />
  );
}

