"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileBadge2,
  Image as ImageIcon,
  Layers,
  Plus,
  Printer,
  QrCode,
  Save,
  ShieldAlert,
} from "lucide-react";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import type { TrainerCertificationRecord } from "@/lib/lms-types";
import type { TrainerCertGroupSummaryDTO } from "@/lib/server-trainer-cert-groups-store";
import type {
  TrainerCertificationCatalogDTO,
  TrainerCertificationEligibilityDTO,
} from "@/lib/server-trainer-cert-service";
import {
  CERT_DEFAULT_CATEGORY,
  CERT_DEFAULT_ORGANIZATION,
  CERT_DEFAULT_ORGANIZER,
  CERT_DEFAULT_ROLE_STATEMENT,
  CERT_DEFAULT_SIGNER_NAME,
  CERT_DEFAULT_SIGNER_TITLE,
  CERT_DEFAULT_SUBTITLE,
  CERT_SERIAL_BASE_SEQ,
  computeNextTrainerCertSerial,
  formatCertDateId,
  formatTrainerCertSerial,
  mergeTrainerCertCategories,
  normalizeTrainerCertCategory,
  normalizeTrainerCertSignerName,
} from "@/lib/certificate-format";
import { TrainerCertificateCardPreview } from "@/components/certifications/TrainerCertificateCardPreview";
import { PageLoadingView } from "@/components/PageLoadingView";
import { ActionLoading, dispatchNavigationStart } from "@/components/loading";
import { runManagedTask } from "@/lib/loading-manager";
import {
  buildTrainerCertFilename,
  downloadTrainerCertificatePdf,
  renderTrainerCertificateToPngDataUrl,
  triggerPngDownload,
} from "@/lib/trainer-cert-png";

interface TrainerCertificateFormWorkspaceProps {
  mode: "create" | "edit";
  certId?: string;
  initialTrainerId?: string;
  initialGroupId?: string;
}

export const TrainerCertificateFormWorkspace: React.FC<
  TrainerCertificateFormWorkspaceProps
> = ({ mode, certId, initialTrainerId, initialGroupId }) => {
  const router = useRouter();
  const { currentUser, can, refreshStateFromServer } = useLMS();
  const { notify } = useFeedback();

  const isEditMode = mode === "edit" && Boolean(certId);
  const canIssue = can("issue_trainer_certificate");

  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [certificates, setCertificates] = useState<TrainerCertificationRecord[]>([]);
  const [certGroups, setCertGroups] = useState<TrainerCertGroupSummaryDTO[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>(initialGroupId || "");
  const [serverNextAutoSerial, setServerNextAutoSerial] = useState<string>("");
  const [categoryOptions, setCategoryOptions] = useState<string[]>(() =>
    mergeTrainerCertCategories([])
  );
  const [eligibility, setEligibility] = useState<TrainerCertificationEligibilityDTO[]>([]);
  const [catalog, setCatalog] = useState<TrainerCertificationCatalogDTO>({
    speakers: [],
    programs: [],
  });
  const [editingCert, setEditingCert] = useState<TrainerCertificationRecord | null>(null);
  const [issuedResult, setIssuedResult] = useState<{
    cert: TrainerCertificationRecord;
    pngDataUrl: string;
    pngFilename: string;
    autoDownloaded: boolean;
  } | null>(null);
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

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
  const [formCategory, setFormCategory] = useState<string>(CERT_DEFAULT_CATEGORY);
  const [isCustomCategory, setIsCustomCategory] = useState(false);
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
  const [formShowQrCode, setFormShowQrCode] = useState(true);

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
      const [res, grpRes] = await Promise.all([
        fetch("/api/trainer-certificates", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }),
        fetch("/api/trainer-certificates/groups", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }).catch(() => null),
      ]);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        certificates?: TrainerCertificationRecord[];
        eligibility?: TrainerCertificationEligibilityDTO[];
        catalog?: TrainerCertificationCatalogDTO;
        nextAutoSerial?: string;
        categories?: string[];
      };
      const grpJson = grpRes
        ? ((await grpRes.json().catch(() => ({}))) as {
            ok?: boolean;
            groups?: TrainerCertGroupSummaryDTO[];
          })
        : { ok: false, groups: [] as TrainerCertGroupSummaryDTO[] };
      if (!res.ok || !json.ok) {
        setLoadError(json.error || "Gagal memuat data sertifikasi pemateri.");
        return;
      }

      const certList = json.certificates || [];
      const eligList = json.eligibility || [];
      const cat = json.catalog || { speakers: [], programs: [] };
      const groupsList = grpJson.ok && grpJson.groups ? grpJson.groups : [];

      setCertificates(certList);
      setCertGroups(groupsList);
      setServerNextAutoSerial(json.nextAutoSerial || "");
      setCategoryOptions(
        json.categories && json.categories.length > 0
          ? mergeTrainerCertCategories(json.categories)
          : mergeTrainerCertCategories(certList.map((c) => c.category))
      );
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
        setSelectedGroupId(target.groupId || "");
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
        const targetCat = normalizeTrainerCertCategory(target.category);
        setFormCategory(targetCat);
        setIsCustomCategory(false);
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
        setFormShowQrCode(target.showQrCode !== false);
      } else if (initialGroupId) {
        const matchedGroup = groupsList.find((g) => g.id === initialGroupId);
        if (matchedGroup) {
          setSelectedGroupId(matchedGroup.id);
          setFormCategory(normalizeTrainerCertCategory(matchedGroup.category));
          if (matchedGroup.defaultProgramTitle) {
            setFormProgramTitle(matchedGroup.defaultProgramTitle);
          }
          if (matchedGroup.defaultSubtitle && matchedGroup.defaultSubtitle !== CERT_DEFAULT_SUBTITLE) {
            setFormCertSubtitle(matchedGroup.defaultSubtitle);
          }
          if (matchedGroup.defaultOrganizationName && matchedGroup.defaultOrganizationName !== CERT_DEFAULT_ORGANIZATION) {
            setFormOrgName(matchedGroup.defaultOrganizationName);
          }
          if (matchedGroup.defaultOrganizerText && matchedGroup.defaultOrganizerText !== CERT_DEFAULT_ORGANIZER) {
            setFormOrganizerText(matchedGroup.defaultOrganizerText);
          }
          if (matchedGroup.defaultRoleStatement && matchedGroup.defaultRoleStatement !== CERT_DEFAULT_ROLE_STATEMENT) {
            setFormRoleStatement(matchedGroup.defaultRoleStatement);
          }
          if (matchedGroup.defaultSignerName && normalizeTrainerCertSignerName(matchedGroup.defaultSignerName) !== CERT_DEFAULT_SIGNER_NAME) {
            setFormSignerName(normalizeTrainerCertSignerName(matchedGroup.defaultSignerName));
          }
          if (matchedGroup.defaultSignerTitle && matchedGroup.defaultSignerTitle !== CERT_DEFAULT_SIGNER_TITLE) {
            setFormSignerTitle(matchedGroup.defaultSignerTitle);
          }
          setFormShowQrCode(matchedGroup.defaultShowQr !== false);
        }
      }
      if (!isEditMode && initialTrainerId) {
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
  }, [certId, initialGroupId, initialTrainerId, isEditMode]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const baseNextSeqNum = useMemo(() => {
    const nextStr = serverNextAutoSerial || computeNextTrainerCertSerial(certificates, todayIso);
    const parsed = Number(nextStr.split("/")[0] || CERT_SERIAL_BASE_SEQ + 1);
    return Number.isInteger(parsed) && parsed > CERT_SERIAL_BASE_SEQ
      ? parsed
      : CERT_SERIAL_BASE_SEQ + 1;
  }, [serverNextAutoSerial, certificates, todayIso]);

  const nextAutoCertNumber = useMemo(
    () => formatTrainerCertSerial(baseNextSeqNum, formIssuedAt || todayIso),
    [baseNextSeqNum, formIssuedAt, todayIso]
  );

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
      category: normalizeTrainerCertCategory(formCategory),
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
      showQrCode: formShowQrCode,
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
    formShowQrCode,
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
    if (!canIssue || mutating) return;

    setMutating(true);
    try {
      await runManagedTask(
        {
          kind: "action",
          scope: "trainer-cert-issue",
          title: isEditMode ? "Menyimpan Perubahan Sertifikat" : "Menerbitkan Sertifikat Pemateri",
          statusText: "Mengirim data sertifikat ke server...",
          mode: "determinate",
          progress: 12,
          blocking: true,
          timeoutMs: 45_000,
          completeText: isEditMode
            ? "Perubahan tersimpan"
            : "Sertifikat terbit & otomatis terunduh",
        },
        async (ctl) => {
          const payload = isEditMode
            ? {
                operation: "update",
                certId: certId,
                groupId: selectedGroupId || undefined,
                trainerName: formTrainerName.trim(),
                positionTitle: formPositionTitle.trim(),
                moduleId: formModuleId || null,
                programId: formProgramId || null,
                category: normalizeTrainerCertCategory(formCategory),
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
                showQrCode: formShowQrCode,
              }
            : {
                operation: "issue",
                groupId: selectedGroupId || undefined,
                speakerMode,
                trainerId: speakerMode === "lms" ? selectedTrainerId : undefined,
                trainerName: formTrainerName.trim() || undefined,
                positionTitle: formPositionTitle.trim() || undefined,
                moduleId: formModuleId || undefined,
                programId: formProgramId || undefined,
                category: normalizeTrainerCertCategory(formCategory),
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
                showQrCode: formShowQrCode,
              };

          const res = await fetch("/api/trainer-certificates", {
            method: "POST",
            credentials: "same-origin",
            signal: ctl.signal,
            headers: withCsrfHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify(payload),
          });
          const json = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
            certificate?: TrainerCertificationRecord;
          };
          if (!res.ok || !json.ok || !json.certificate) {
            throw new Error(
              json.error || "Periksa kelengkapan kolom wajib atau coba kembali."
            );
          }

          ctl.advance(50, `Merender gambar sertifikat ${json.certificate.certificateNumber}...`);
          let renderedDataUrl = "";
          const pngFilename = buildTrainerCertFilename(json.certificate, "png");
          let autoDownloaded = false;

          try {
            const rendered = await renderTrainerCertificateToPngDataUrl(json.certificate);
            renderedDataUrl = rendered.dataUrl;

            ctl.advance(72, "Menyimpan arsip gambar sertifikat ke database...");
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
            }).catch(() => undefined);

            if (!isEditMode && renderedDataUrl) {
              ctl.advance(88, `Mengunduh otomatis ${pngFilename}...`);
              triggerPngDownload(renderedDataUrl, pngFilename);
              autoDownloaded = true;
            }
          } catch {
            // Non-blocking fallback
          }

          ctl.advance(95, "Menyinkronkan data LMS...");
          await refreshStateFromServer({ silent: true });

          setIssuedResult({
            cert: json.certificate,
            pngDataUrl: renderedDataUrl,
            pngFilename,
            autoDownloaded,
          });
          setCertificates((prev) => [
            json.certificate!,
            ...prev.filter((c) => c.id !== json.certificate!.id),
          ]);

          notify({
            type: "success",
            title: isEditMode ? "Sertifikat Diperbarui" : "Sertifikat Pemateri Terbit",
            message: autoDownloaded
              ? `Nomor ${json.certificate.certificateNumber} untuk ${json.certificate.trainerName} tersimpan dan otomatis diunduh.`
              : `Nomor ${json.certificate.certificateNumber} untuk ${json.certificate.trainerName} tersimpan.`,
          });
        }
      );
    } catch (err) {
      notify({
        type: "error",
        title: isEditMode ? "Pembaruan Gagal" : "Penerbitan Gagal",
        message:
          err instanceof Error
            ? err.message
            : "Periksa kelengkapan kolom wajib atau coba kembali.",
      });
    } finally {
      setMutating(false);
    }
  };

  const handleDownloadIssuedPng = async () => {
    if (!issuedResult || downloadingPng) return;
    setDownloadingPng(true);
    try {
      await runManagedTask(
        {
          kind: "action",
          scope: "trainer-cert-download-png",
          title: "Mengunduh Gambar Sertifikat (PNG)",
          statusText: "Menyiapkan file PNG 16:9...",
          mode: "determinate",
          progress: 35,
          blocking: false,
          completeText: "PNG berhasil diunduh",
        },
        async (ctl) => {
          let dataUrl = issuedResult.pngDataUrl;
          if (!dataUrl) {
            const rendered = await renderTrainerCertificateToPngDataUrl(issuedResult.cert);
            dataUrl = rendered.dataUrl;
            setIssuedResult((prev) => (prev ? { ...prev, pngDataUrl: dataUrl } : prev));
          }
          ctl.advance(85, `Mengunduh ${issuedResult.pngFilename}...`);
          triggerPngDownload(dataUrl, issuedResult.pngFilename);
        }
      );
      notify({
        type: "success",
        title: "Sertifikat PNG Diunduh",
        message: `${issuedResult.pngFilename} telah diunduh ke perangkat Anda.`,
      });
    } catch {
      notify({
        type: "error",
        title: "Gagal Mengunduh PNG",
        message: "Terjadi kesalahan saat menyiapkan file gambar sertifikat.",
      });
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleDownloadIssuedPdf = async () => {
    if (!issuedResult || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const pdfFilename = buildTrainerCertFilename(issuedResult.cert, "pdf");
      await runManagedTask(
        {
          kind: "action",
          scope: "trainer-cert-download-pdf",
          title: "Mengunduh PDF Sertifikat",
          statusText: `Menyiapkan ${pdfFilename}...`,
          mode: "indeterminate",
          blocking: false,
          completeText: "PDF berhasil diunduh",
        },
        async () => {
          const out = await downloadTrainerCertificatePdf(issuedResult.cert.id, pdfFilename);
          if (!out.ok) {
            throw new Error(out.error || "Gagal mengunduh PDF sertifikat.");
          }
        }
      );
      notify({
        type: "success",
        title: "Sertifikat PDF Diunduh",
        message: `${pdfFilename} telah diunduh ke perangkat Anda.`,
      });
    } catch (err) {
      notify({
        type: "error",
        title: "Gagal Mengunduh PDF",
        message:
          err instanceof Error ? err.message : "Tidak dapat mengunduh PDF sertifikat.",
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleResetForNew = () => {
    setIssuedResult(null);
    setFormTrainerName("");
    setFormPositionTitle("");
    setFormCategory(CERT_DEFAULT_CATEGORY);
    setIsCustomCategory(false);
    setFormProgramTitle("");
    setFormProgramUrl("");
    setFormMaterialTitle("");
    setFormTrainingDate("");
    setFormIssuedAt("");
    setFormCertNumber("");
    setSelectedProgramKey("");
    setFormModuleId("");
    setFormProgramId("");
    void loadWorkspaceData();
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
          <nav className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <Link href="/certifications?tab=pemateri" className="hover:text-blue-700 font-medium">
              Sertifikat &amp; Rapor
            </Link>
            <span>/</span>
            {selectedGroupId && certGroups.find((g) => g.id === selectedGroupId) && (
              <>
                <Link
                  href={`/certifications/groups/${encodeURIComponent(selectedGroupId)}`}
                  className="hover:text-blue-700 font-medium truncate max-w-[200px]"
                >
                  {certGroups.find((g) => g.id === selectedGroupId)?.title}
                </Link>
                <span>/</span>
              </>
            )}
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

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isEditMode && (
            <Link
              href="/certifications/bulk"
              onClick={() => dispatchNavigationStart("/certifications/bulk")}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold transition"
            >
              <Layers className="w-3.5 h-3.5" />
              Mode Bulk
            </Link>
          )}
          <Link
            href={
              selectedGroupId
                ? `/certifications/groups/${encodeURIComponent(selectedGroupId)}`
                : "/certifications?tab=pemateri"
            }
            onClick={() =>
              dispatchNavigationStart(
                selectedGroupId
                  ? `/certifications/groups/${encodeURIComponent(selectedGroupId)}`
                  : "/certifications?tab=pemateri"
              )
            }
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold shrink-0 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {selectedGroupId ? "Kembali ke Judul" : "Kembali ke Daftar Judul"}
          </Link>
        </div>
      </div>

      {/* Post-Issue / Post-Update Success Panel with Download Buttons */}
      {issuedResult && (
        <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 bg-emerald-50/70 border-b border-emerald-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-emerald-950">
                  {isEditMode
                    ? "Sertifikat Berhasil Diperbarui"
                    : issuedResult.autoDownloaded
                      ? "Sertifikat Berhasil Diterbitkan & Otomatis Diunduh"
                      : "Sertifikat Berhasil Diterbitkan"}
                </h2>
                <p className="text-xs text-emerald-800 mt-0.5">
                  Nomor <strong className="font-mono">{issuedResult.cert.certificateNumber}</strong>{" "}
                  untuk <strong>{issuedResult.cert.trainerName}</strong> —{" "}
                  {issuedResult.autoDownloaded
                    ? `File ${issuedResult.pngFilename} telah diunduh otomatis ke perangkat Anda.`
                    : "Gunakan tombol di bawah untuk mengunduh file sertifikat (PNG / PDF)."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleDownloadIssuedPng()}
                disabled={downloadingPng}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition disabled:opacity-60"
              >
                {downloadingPng ? (
                  <ActionLoading inline label="Menyiapkan PNG..." />
                ) : (
                  <>
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Download PNG</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadIssuedPdf()}
                disabled={downloadingPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition disabled:opacity-60"
              >
                {downloadingPdf ? (
                  <ActionLoading inline label="Menyiapkan PDF..." />
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </>
                )}
              </button>
              <Link
                href={`/print/trainer-certificate?id=${encodeURIComponent(issuedResult.cert.id)}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak</span>
              </Link>
              {!isEditMode && (
                <button
                  type="button"
                  onClick={handleResetForNew}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 text-xs font-semibold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Terbitkan Lagi</span>
                </button>
              )}
              <Link
                href={
                  selectedGroupId
                    ? `/certifications/groups/${encodeURIComponent(selectedGroupId)}`
                    : "/certifications?tab=pemateri"
                }
                onClick={() =>
                  dispatchNavigationStart(
                    selectedGroupId
                      ? `/certifications/groups/${encodeURIComponent(selectedGroupId)}`
                      : "/certifications?tab=pemateri"
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{selectedGroupId ? "Isi Judul" : "Daftar Judul"}</span>
              </Link>
            </div>
          </div>

          <div className="p-4 sm:p-6 bg-slate-100/80 max-w-4xl mx-auto">
            <TrainerCertificateCardPreview cert={issuedResult.cert} compact />
          </div>
        </div>
      )}

      {/* Main Split Grid: Form (Left) + Real-time Preview (Right) */}
      {(!issuedResult || isEditMode) && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Dedicated Certificate Form */}
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col"
        >
          <div className="p-5 sm:p-6 space-y-5 text-xs">
            {/* 0. Judul Sertifikat (Kelompok) */}
            {certGroups.length > 0 && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-2">
                <label className="block font-bold text-slate-800 text-sm">
                  Judul Sertifikat (Kelompok Penyimpanan)
                </label>
                <select
                  value={selectedGroupId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedGroupId(nextId);
                    const g = certGroups.find((item) => item.id === nextId);
                    if (g && !isEditMode) {
                      setFormCategory(normalizeTrainerCertCategory(g.category));
                      if (g.defaultProgramTitle && !formProgramTitle.trim()) {
                        setFormProgramTitle(g.defaultProgramTitle);
                      }
                      setFormShowQrCode(g.defaultShowQr !== false);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-blue-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="">Otomatis berdasarkan Kategori Sertifikat</option>
                  {certGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} ({g.category}) — {g.totalCount} sertifikat
                    </option>
                  ))}
                </select>
              </div>
            )}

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
                  Kategori Sertifikat
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={
                      isCustomCategory
                        ? "__custom__"
                        : categoryOptions.find(
                              (opt) => opt.toLowerCase() === formCategory.trim().toLowerCase()
                            ) || "__custom__"
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__custom__") {
                        setIsCustomCategory(true);
                        if (
                          categoryOptions.some(
                            (opt) => opt.toLowerCase() === formCategory.trim().toLowerCase()
                          )
                        ) {
                          setFormCategory("");
                        }
                      } else {
                        setIsCustomCategory(false);
                        setFormCategory(val);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                  >
                    {categoryOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    <option value="__custom__">+ Kategori Kustom...</option>
                  </select>
                  {(isCustomCategory ||
                    !categoryOptions.some(
                      (opt) => opt.toLowerCase() === formCategory.trim().toLowerCase()
                    )) && (
                    <input
                      type="text"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      placeholder="Ketik nama kategori baru"
                      maxLength={100}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs placeholder:text-slate-400"
                    />
                  )}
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
                  Biarkan kosong apabila ingin menggunakan format standar perusahaan (otomatis <code>NOMOR/SER-TCD/BULAN ROMAWI/TAHUN</code> &amp; penandatangan DEMAZ HADI).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block font-semibold text-slate-700">
                      Nomor Sertifikat
                    </label>
                    {!isEditMode && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono">
                        Auto: {nextAutoCertNumber}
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

              {/* QR Code ON/OFF Toggle */}
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <QrCode className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-slate-800">
                      Tampilkan QR Verifikasi pada Sertifikat
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Aktifkan (ON) atau sembunyikan (OFF) kotak QR Code verifikasi pada pratinjau, PNG, cetak, dan PDF sertifikat.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={formShowQrCode}
                  onClick={() => setFormShowQrCode((prev) => !prev)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[11px] font-bold transition ${
                    formShowQrCode
                      ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                      : "bg-slate-100 border-slate-300 text-slate-600"
                  }`}
                >
                  <span
                    className={`w-7 h-4 rounded-full relative transition-colors ${
                      formShowQrCode ? "bg-emerald-600" : "bg-slate-400"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${
                        formShowQrCode ? "left-3.5" : "left-0.5"
                      }`}
                    />
                  </span>
                  <span>{formShowQrCode ? "QR ON" : "QR OFF"}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="px-5 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
            <Link
              href={
                selectedGroupId
                  ? `/certifications/groups/${encodeURIComponent(selectedGroupId)}`
                  : "/certifications?tab=pemateri"
              }
              onClick={() =>
                dispatchNavigationStart(
                  selectedGroupId
                    ? `/certifications/groups/${encodeURIComponent(selectedGroupId)}`
                    : "/certifications?tab=pemateri"
                )
              }
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              Batal
            </Link>
            <button
              type="submit"
              disabled={mutating}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition disabled:opacity-50"
            >
              {mutating ? (
                <ActionLoading
                  inline
                  label={isEditMode ? "Menyimpan..." : "Menerbitkan & Mengunduh..."}
                />
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {isEditMode
                      ? "Simpan Perubahan Sertifikat"
                      : "Terbitkan & Download Sertifikat"}
                  </span>
                </>
              )}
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
      )}
    </div>
  );
};
