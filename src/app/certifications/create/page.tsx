"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { TrainerCertificateFormWorkspace } from "@/components/certifications/TrainerCertificateFormWorkspace";
import { PageLoadingView } from "@/components/PageLoadingView";

function CreateTrainerCertificateInner() {
  const searchParams = useSearchParams();
  const initialTrainerId = searchParams.get("trainerId") || undefined;

  return (
    <TrainerCertificateFormWorkspace
      mode="create"
      initialTrainerId={initialTrainerId}
    />
  );
}

export default function CreateTrainerCertificatePage() {
  return (
    <Suspense
      fallback={
        <PageLoadingView
          variant="workspace"
          title="Menyiapkan Halaman Penerbitan Sertifikat..."
        />
      }
    >
      <CreateTrainerCertificateInner />
    </Suspense>
  );
}
