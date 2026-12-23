"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileBadge2,
  Save,
  ShieldAlert,
} from "lucide-react";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import type { TrainerCertificationRecord } from "@/lib/lms-types";
import type {
  TrainerCertificationCatalogDTO,
  TrainerCertificationEligibilityDTO,
} from "@/lib/server-trainer-cert-service";
import {
  CERT_DEFAULT_ORGANIZATION,
  CERT_DEFAULT_ORGANIZER,
  CERT_DEFAULT_ROLE_STATEMENT,
  CERT_DEFAULT_SIGNER_NAME,
  CERT_DEFAULT_SIGNER_TITLE,
  CERT_DEFAULT_SUBTITLE,
  computeNextTrainerCertSerial,
  formatCertDateId,
  normalizeTrainerCertSignerName,
} from "@/lib/certificate-format";
import { TrainerCertificateCardPreview } from "@/components/certifications/TrainerCertificateCardPreview";
import { PageLoadingView } from "@/components/PageLoadingView";
import { renderTrainerCertificateToPngDataUrl } from "@/lib/trainer-cert-png";

interface TrainerCertificateFormWorkspaceProps {
  mode: "create" | "edit";
  certId?: string;
  initialTrainerId?: string;
}

export const TrainerCertificateFormWorkspace: React.FC<
  TrainerCertificateFormWorkspaceProps
> = ({ mode, certId, initialTrainerId }) => {
  const router = useRouter();
  const { currentUser, can, refreshStateFromServer } = useLMS();
  const { notify } = useFeedback();

  const isEditMode = mode === "edit" && Boolean(certId);
  const canIssue = can("issue_trainer_certificate");

  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [certificates, setCertificates] = useState<TrainerCertificationRecord[]>([]);
  const [eligibility, setEligibility] = useState<TrainerCertificationEligibilityDTO[]>([]);
  const [catalog, setCatalog] = useState<TrainerCertificationCatalogDTO>({
    speakers: [],
    programs: [],
  });
  const [editingCert, setEditingCert] = useState<TrainerCertificationRecord | null>(null);

  // Form states (empty by default on create with faded guidance placeholders)
  const [speakerMode, setSpeakerMode] = useState<"lms" | "custom">(
    initialTrainerId ? "lms" : "custom"
  );
  const [selectedTrainerId, setSelectedTrainerId] = useState<string>(initialTrainerId || "");
  const [formTrainerName, setFormTrainerName] = useState("");
  const [formPositionTitle, setFormPositionTitle] = useState("");
  const [programMode, setProgramMode] = useState<"link" | "custom">("custom");
  const [selectedProgramKey, setSelectedProgramKey] = useState("");
  const [formModuleId, setFormModuleId] = useState<number | "">("");
  const [formProgramId, setFormProgramId] = useState<number | "">("");
  const [formProgramTitle, setFormProgramTitle] = useState("");
  const [formProgramUrl, setFormProgramUrl] = useState("");
  const [formMaterialTitle, setFormMaterialTitle] = useState("");
  const [formTrainingDate, setFormTrainingDate] = useState("");
  const [formIssuedAt, setFormIssuedAt] = useState("");
  const [formCertNumber, setFormCertNumber] = useState("");
  const [formCertSubtitle, setFormCertSubtitle] = useState("");
  const [formOrgName, setFormOrgName] = useState("");
  const [formOrganizerText, setFormOrganizerText] = useState("");
  const [formRoleStatement, setFormRoleStatement] = useState("");
  const [formSignerName, setFormSignerName] = useState("");
  const [formSignerTitle, setFormSignerTitle] = useState("");

  const applyProgramCatalogSelection = useCallback(
    (key: string, programsList = catalog.programs) => {
      setSelectedProgramKey(key);
      const item = programsList.find((p) => p.key === key);
      if (!item) return;
      setFormModuleId(item.moduleId || "");
      setFormProgramId(item.programId || "");
      setFormProgramTitle(item.title);
      if (item.materialTitle) setFormMaterialTitle(item.materialTitle);
    },
    [catalog.programs]
  );

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/trainer-certificates", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        certificates?: TrainerCertificationRecord[];
        eligibility?: TrainerCertificationEligibilityDTO[];
        catalog?: TrainerCertificationCatalogDTO;
      };
      if (!res.ok || !json.ok) {
        setLoadError(json.error || "Gagal memuat data sertifikasi pemateri.");
        return;
      }

      const certList = json.certificates || [];
      const eligList = json.eligibility || [];
      const cat = json.catalog || { speakers: [], programs: [] };

      setCertificates(certList);
      setEligibility(eligList);
      setCatalog(cat);

      if (isEditMode && certId) {
        const target = certList.find((c) => c.id === certId);
        if (!target) {
          setLoadError("Data sertifikat pemateri tidak ditemukan.");
          return;
        }
        if (target.status === "revoked") {
          setLoadError("Sertifikat yang telah dibatalkan (revoked) tidak dapat diubah.");
          return;
        }
        setEditingCert(target);
        setSpeakerMode(target.isCustomSpeaker ? "custom" : "lms");
        setSelectedTrainerId(target.trainerId);
        setFormTrainerName(target.trainerName);
        setFormPositionTitle(target.positionTitle || "");
        const matchedKey = target.programId
          ? `fl:${target.programId}`
          : target.moduleId
            ? `mod:${target.moduleId}`
            : "";
        setProgramMode(matchedKey ? "link" : "custom");
        setSelectedProgramKey(matchedKey);
        setFormModuleId(target.moduleId || "");
        setFormProgramId(target.programId || "");
        setFormProgramTitle(target.programTitle);
        setFormProgramUrl(target.programUrl || "");
        setFormMaterialTitle(target.materialTitle);
        setFormTrainingDate(target.trainingDate.slice(0, 10));
        setFormIssuedAt(target.issuedAt.slice(0, 10));
        setFormCertNumber(target.certificateNumber);
        setFormCertSubtitle(target.certificateSubtitle || "");
        setFormOrgName(target.organizationName || "");
        setFormOrganizerText(target.organizerText || "");
        setFormRoleStatement(target.roleStatement || "");
        const normSigner = normalizeTrainerCertSignerName(target.signerName);
        setFormSignerName(normSigner === CERT_DEFAULT_SIGNER_NAME ? "" : normSigner);
        setFormSignerTitle(
          target.signerTitle && target.signerTitle !== CERT_DEFAULT_SIGNER_TITLE
            ? target.signerTitle
            : ""
        );
      } else if (initialTrainerId) {
        const matchedElig = eligList.find((x) => x.trainerId === initialTrainerId);
        if (matchedElig) {
          setSpeakerMode("lms");
          setSelectedTrainerId(matchedElig.trainerId);
          setFormTrainerName(matchedElig.trainerName);
          setFormPositionTitle(matchedElig.positionTitle || "");
          const firstMod = matchedElig.suggestedModules[0];
          const firstProg = matchedElig.suggestedPrograms[0];
          const preferredKey = firstProg
            ? `fl:${firstProg.id}`
            : firstMod
              ? `mod:${firstMod.id}`
              : "";
          if (preferredKey) {
            setProgramMode("link");
            setSelectedProgramKey(preferredKey);
            setFormModuleId(firstMod?.id || "");
            setFormProgramId(firstProg?.id || "");
            setFormProgramTitle(firstProg?.title || "");
            setFormMaterialTitle(firstMod?.title || "");
          }
          if (matchedElig.latestTrainingDate) {
            setFormTrainingDate(matchedElig.latestTrainingDate);
          }
        }
      }
    } catch {
      setLoadError("Gagal terhubung ke server saat memuat formulir sertifikat.");
    } finally {
      setLoading(false);
    }
  }, [certId, initialTrainerId, isEditMode]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const nextAutoCertNumber = useMemo(
    () => computeNextTrainerCertSerial(certificates),
    [certificates]
  );

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Build real-time preview certificate matching final PNG/PDF output
  const livePreviewCert: TrainerCertificationRecord = useMemo(() => {
    const effectiveNumber =
      formCertNumber.trim() ||
      (isEditMode && editingCert ? editingCert.certificateNumber : nextAutoCertNumber);
    const effectiveTrainingDate = formTrainingDate || todayIso;
    const effectiveIssuedAt = formIssuedAt || todayIso;

    return {
      id: editingCert?.id || "PREVIEW-DRAFT",
      certificateNumber: effectiveNumber,
      verificationCode: editingCert?.verificationCode || "TC-PREVIEW01",
      trainerId: selectedTrainerId || currentUser?.id || "PREVIEW-SPEAKER",
      trainerName: formTrainerName.trim() || "Nama Lengkap Pemateri",
      positionTitle: formPositionTitle.trim(),
      isCustomSpeaker: speakerMode === "custom",
      programId: formProgramId ? Number(formProgramId) : undefined,
      moduleId: formModuleId ? Number(formModuleId) : undefined,
      programTitle: formProgramTitle.trim() || "(NAMA PROGRAM / MODUL)",
      programUrl: formProgramUrl.trim() || undefined,
      materialTitle: formMaterialTitle.trim() || "JUDUL MATERI",
      trainingDate: effectiveTrainingDate,
      durationHours: 0,
      issuerId: currentUser?.id || "U-ISSUER",
      issuerName: currentUser?.fullName || CERT_DEFAULT_SIGNER_NAME,
      issuedAt: effectiveIssuedAt,
      certificateSubtitle: formCertSubtitle.trim() || CERT_DEFAULT_SUBTITLE,
      organizationName: formOrgName.trim() || CERT_DEFAULT_ORGANIZATION,
      organizerText: formOrganizerText.trim() || CERT_DEFAULT_ORGANIZER,
      roleStatement: formRoleStatement.trim() || CERT_DEFAULT_ROLE_STATEMENT,
      signerName: normalizeTrainerCertSignerName(formSignerName.trim()),
      signerTitle: formSignerTitle.trim() || CERT_DEFAULT_SIGNER_TITLE,
      status: editingCert?.status || "valid",
      createdAt: editingCert?.createdAt || todayIso,
    };
  }, [
    currentUser?.fullName,
    currentUser?.id,
    editingCert,
    formCertNumber,
    formCertSubtitle,
    formIssuedAt,
    formMaterialTitle,
    formModuleId,
    formOrgName,
    formOrganizerText,
    formPositionTitle,
    formProgramId,
    formProgramTitle,
    formProgramUrl,
    formRoleStatement,
    formSignerName,
    formSignerTitle,
    formTrainerName,
    formTrainingDate,
    isEditMode,
    nextAutoCertNumber,
    selectedTrainerId,
    speakerMode,
    todayIso,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canIssue) return;

    setMutating(true);
    try {
      const payload = isEditMode
        ? {
            operation: "update",
            certId: certId,
            trainerName: formTrainerName.trim(),
            positionTitle: formPositionTitle.trim(),
            moduleId: formModuleId || null,
            programId: formProgramId || null,
            programTitle: formProgramTitle.trim(),
            programUrl: formProgramUrl.trim(),
            materialTitle: formMaterialTitle.trim(),
            trainingDate: formTrainingDate || undefined,
            issuedAt: formIssuedAt || undefined,
            certificateNumber: formCertNumber.trim() || undefined,
            certificateSubtitle: formCertSubtitle.trim() || undefined,
            organizationName: formOrgName.trim() || undefined,
            organizerText: formOrganizerText.trim() || undefined,
            roleStatement: formRoleStatement.trim() || undefined,
            signerName: formSignerName.trim() || undefined,
            signerTitle: formSignerTitle.trim() || undefined,
          }
        : {
            operation: "issue",
            speakerMode,
            trainerId: speakerMode === "lms" ? selectedTrainerId : undefined,
            trainerName: formTrainerName.trim() || undefined,
            positionTitle: formPositionTitle.trim() || undefined,
            moduleId: formModuleId || undefined,
            programId: formProgramId || undefined,
            programTitle: formProgramTitle.trim() || undefined,
            programUrl: formProgramUrl.trim() || undefined,
            materialTitle: formMaterialTitle.trim() || undefined,
            trainingDate: formTrainingDate || undefined,
            issuedAt: formIssuedAt || undefined,
            certificateNumber: formCertNumber.trim() || undefined,
            certificateSubtitle: formCertSubtitle.trim() || undefined,
            organizationName: formOrgName.trim() || undefined,
            organizerText: formOrganizerText.trim() || undefined,
            roleStatement: formRoleStatement.trim() || undefined,
            signerName: formSignerName.trim() || undefined,
            signerTitle: formSignerTitle.trim() || undefined,
          };

      const res = await fetch("/api/trainer-certificates", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        certificate?: TrainerCertificationRecord;
      };
      if (!res.ok || !json.ok || !json.certificate) {
        notify({
          type: "error",
          title: isEditMode ? "Pembaruan Gagal" : "Penerbitan Gagal",
          message: json.error || "Periksa kelengkapan kolom wajib atau coba kembali.",
        });
        return;
      }

      // Best-effort persist rendered 16:9 PNG snapshot in DB
      try {
        const rendered = await renderTrainerCertificateToPngDataUrl(json.certificate);
        await fetch("/api/trainer-certificates", {
          method: "POST",
          credentials: "same-origin",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            operation: "save_image",
            certId: json.certificate.id,
            imageDataUrl: rendered.dataUrl,
            width: rendered.width,
            height: rendered.height,
          }),
        });
      } catch {
        // Non-blocking fallback
      }

      notify({
        type: "success",
        title: isEditMode ? "Sertifikat Diperbarui" : "Sertifikat Pemateri Terbit",
        message: `Nomor ${json.certificate.certificateNumber} untuk ${json.certificate.trainerName} tersimpan.`,
      });
      await refreshStateFromServer({ silent: true });
      router.push("/certifications");
    } finally {
      setMutating(false);
    }
  };

  if (loading) {
    return (
      <PageLoadingView
        variant="workspace"
        title={isEditMode ? "Memuat Data Sertifikat..." : "Menyiapkan Formulir Sertifikat..."}
        subtitle="Mengambil katalog program, daftar pemateri, dan pratinjau 16:9..."
      />
    );
  }

  if (!canIssue) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 max-w-xl mx-auto text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Akses Terbatas</h1>
        <p className="text-xs text-slate-600">
          Hanya Administrator, Trainer, atau Kepala Admin yang memiliki izin menerbitkan dan mengubah sertifikat pemateri.
        </p>
        <Link
          href="/certifications"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Sertifikat Pemateri
        </Link>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 max-w-xl mx-auto text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Tidak Dapat Membuka Formulir</h1>
        <p className="text-xs text-slate-600">{loadError}</p>
        <Link
          href="/certifications"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Daftar Sertifikat
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      {/* Breadcrumb & Page Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <nav className="flex items-center gap-1.5 text-xs text-slate-500">
            <Link href="/certifications" className="hover:text-blue-700 font-medium">
              Sertifikat Pemateri
            </Link>
            <span>/</span>
            <span className="text-slate-900 font-semibold">
              {isEditMode ? "Edit Sertifikat" : "Buat Sertifikat"}
            </span>
          </nav>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <FileBadge2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                {isEditMode
                  ? "Edit Detail Sertifikat Pemateri"
                  : "Terbitkan Sertifikat Pemateri (Custom / Terhubung LMS)"}
              </h1>
              <p className="text-xs text-slate-500">
                Lengkapi data di sisi kiri dan tinjau hasil tampilan sertifikat 16:9 secara langsung di sebelah kanan.
              </p>
            </div>
          </div>
        </div>

        <Link
          href="/certifications"
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold shrink-0 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Daftar Sertifikat
        </Link>
      </div>

      {/* Main Split Grid: Form (Left) + Real-time Preview (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Dedicated Certificate Form */}
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col"
        >
          <div className="p-5 sm:p-6 space-y-5 text-xs">
            {/* 1. Identitas Pemateri */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 text-sm">
                  1. Identitas Pemateri
                </span>
                {!isEditMode && (
                  <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSpeakerMode("lms");
                        const firstElig =
                          eligibility.find((x) => x.eligible) || eligibility[0];
                        if (firstElig) {
                          setSelectedTrainerId(firstElig.trainerId);
                          setFormTrainerName(firstElig.trainerName);
                          setFormPositionTitle(firstElig.positionTitle || "");
                        }
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                        speakerMode === "lms"
                          ? "bg-blue-600 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Akun LMS Eligible
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSpeakerMode("custom");
                        setSelectedTrainerId("");
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                        speakerMode === "custom"
                          ? "bg-blue-600 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Custom Manual Pemateri
                    </button>
                  </div>
                )}
              </div>

              {!isEditMode && speakerMode === "lms" && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Pilih Pemateri Terdaftar di LMS
                  </label>
                  <select
                    value={selectedTrainerId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedTrainerId(id);
                      const elig = eligibility.find((x) => x.trainerId === id);
                      if (elig) {
                        setFormTrainerName(elig.trainerName);
                        setFormPositionTitle(elig.positionTitle || "");
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">-- Pilih Pemateri LMS --</option>
                    {eligibility.map((el) => (
                      <option key={el.trainerId} value={el.trainerId} disabled={!el.eligible}>
                        {el.trainerName} ({el.positionTitle}) —{" "}
                        {el.eligible ? "Eligible" : "Belum Eligible"}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Pemateri pada Sertifikat *
                  </label>
                  <input
                    type="text"
                    required
                    value={formTrainerName}
                    onChange={(e) => setFormTrainerName(e.target.value)}
                    placeholder="Masukkan nama lengkap pemateri pada sertifikat"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white placeholder:text-slate-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jabatan / Posisi Pemateri (Opsional)
                  </label>
                  <input
                    type="text"
                    value={formPositionTitle}
                    onChange={(e) => setFormPositionTitle(e.target.value)}
                    placeholder="Masukkan jabatan atau posisi pemateri jika ada"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white placeholder:text-slate-400"
                  />
                </div>
              </div>
            </div>

            {/* 2. Program & Materi */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 text-sm">
                  2. Program &amp; Materi Disampaikan
                </span>
                <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5">
                  <button
                    type="button"
                    onClick={() => setProgramMode("link")}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                      programMode === "link"
                        ? "bg-blue-600 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Link Program / Modul LMS
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProgramMode("custom");
                      setSelectedProgramKey("");
                      setFormModuleId("");
                      setFormProgramId("");
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                      programMode === "custom"
                        ? "bg-blue-600 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Input Manual
                  </button>
                </div>
              </div>

              {programMode === "link" && catalog.programs.length > 0 && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Pilih Program / Future Leader / Modul LMS
                  </label>
                  <select
                    value={selectedProgramKey}
                    onChange={(e) => applyProgramCatalogSelection(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">-- Pilih Program atau Modul LMS --</option>
                    {catalog.programs.map((p) => (
                      <option key={p.key} value={p.key}>
                        [
                        {p.sourceType === "future_leader"
                          ? "Future Leader"
                          : p.sourceType === "module"
                            ? "Modul"
                            : "Program"}
                        ] {p.code} — {p.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Program / Acara *
                  </label>
                  <input
                    type="text"
                    required
                    value={formProgramTitle}
                    onChange={(e) => setFormProgramTitle(e.target.value)}
                    placeholder="Masukkan nama program atau acara pelatihan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white placeholder:text-slate-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Judul / Topik Pematerian *
                  </label>
                  <input
                    type="text"
                    required
                    value={formMaterialTitle}
                    onChange={(e) => setFormMaterialTitle(e.target.value)}
                    placeholder="Masukkan judul materi yang disampaikan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white placeholder:text-slate-400"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Tautan / Link Program (Opsional — boleh dikosongkan)
                </label>
                <input
                  type="text"
                  value={formProgramUrl}
                  onChange={(e) => setFormProgramUrl(e.target.value)}
                  placeholder="Masukkan tautan program LMS atau URL eksternal (opsional)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-[11px] placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* 3. Custom Dates (No Duration Field) */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <p className="font-bold text-slate-800 text-sm">
                3. Tanggal Pematerian &amp; Penerbitan
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tanggal Pematerian *
                  </label>
                  <input
                    type="date"
                    required
                    value={formTrainingDate}
                    onChange={(e) => setFormTrainingDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tanggal Terbit Sertifikat
                  </label>
                  <input
                    type="date"
                    value={formIssuedAt}
                    onChange={(e) => setFormIssuedAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Kosongkan jika menggunakan tanggal terbit hari ini
                  </p>
                </div>
              </div>
            </div>

            {/* 4. Detail Nomor & Penandatangan */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div>
                <p className="font-bold text-slate-800 text-sm">
                  4. Detail Nomor &amp; Penandatangan Sertifikat
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Biarkan kosong apabila ingin menggunakan format standar perusahaan (nomor seri otomatis mulai seri 064 &amp; penandatangan DEMAZ HADI).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block font-semibold text-slate-700">
                      Nomor Sertifikat
                    </label>
                    {!isEditMode && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Auto: {nextAutoCertNumber.split("/")[0]}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={formCertNumber}
                    onChange={(e) => setFormCertNumber(e.target.value)}
                    placeholder="Kosongkan agar nomor seri dibuat otomatis"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-[11px] bg-white placeholder:text-slate-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Subjudul Kanan Atas
                  </label>
                  <input
                    type="text"
                    value={formCertSubtitle}
                    onChange={(e) => setFormCertSubtitle(e.target.value)}
                    placeholder="Masukkan subjudul sertifikat kanan atas"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 placeholder:text-slate-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Kalimat Peran
                  </label>
                  <input
                    type="text"
                    value={formRoleStatement}
                    onChange={(e) => setFormRoleStatement(e.target.value)}
                    placeholder="Masukkan kalimat peran sebelum nama program"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 placeholder:text-slate-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Organisasi (Header Kiri)
                  </label>
                  <input
                    type="text"
                    value={formOrgName}
                    onChange={(e) => setFormOrgName(e.target.value)}
                    placeholder="Masukkan nama perusahaan / organisasi"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 placeholder:text-slate-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Penyelenggara (Organized by)
                  </label>
                  <input
                    type="text"
                    value={formOrganizerText}
                    onChange={(e) => setFormOrganizerText(e.target.value)}
                    placeholder="Masukkan departemen atau unit penyelenggara"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 placeholder:text-slate-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Penandatangan
                  </label>
                  <input
                    type="text"
                    value={formSignerName}
                    onChange={(e) => setFormSignerName(e.target.value)}
                    placeholder="Masukkan nama pejabat penandatangan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 placeholder:text-slate-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jabatan Penandatangan
                  </label>
                  <input
                    type="text"
                    value={formSignerTitle}
                    onChange={(e) => setFormSignerTitle(e.target.value)}
                    placeholder="Masukkan jabatan penandatangan sertifikat"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 placeholder:text-slate-400"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="px-5 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
            <Link
              href="/certifications"
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              Batal
            </Link>
            <button
              type="submit"
              disabled={mutating}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {mutating
                ? "Menyimpan..."
                : isEditMode
                  ? "Simpan Perubahan Sertifikat"
                  : "Terbitkan Sertifikat"}
            </button>
          </div>
        </form>

        {/* RIGHT COLUMN: Live Certificate Content Preview */}
        <div className="xl:col-span-6 xl:sticky xl:top-6 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Live Preview Isi Sertifikat (16:9)
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3 h-3" />
                Sinkron Langsung
              </span>
            </div>

            <div className="p-4 sm:p-5 bg-slate-100/80">
              <TrainerCertificateCardPreview cert={livePreviewCert} compact />
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-white grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block text-[11px]">Nomor Seri Aktif</span>
                <strong className="font-mono text-slate-900">
                  {livePreviewCert.certificateNumber}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Pejabat Penandatangan</span>
                <strong className="text-slate-900">{livePreviewCert.signerName}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">Tanggal Terbit</span>
                <strong className="text-slate-900">
                  {formatCertDateId(livePreviewCert.issuedAt)}
                </strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
