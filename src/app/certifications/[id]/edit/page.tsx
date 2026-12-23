"use client";

import React from "react";
import { useParams } from "next/navigation";
import { TrainerCertificateFormWorkspace } from "@/components/certifications/TrainerCertificateFormWorkspace";

export default function EditTrainerCertificatePage() {
  const params = useParams<{ id: string }>();
  const certId = typeof params?.id === "string" ? decodeURIComponent(params.id) : "";

  return <TrainerCertificateFormWorkspace mode="edit" certId={certId} />;
}
