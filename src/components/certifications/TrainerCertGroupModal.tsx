"use client";

import React, { useEffect, useState } from "react";
import { FolderPlus, QrCode, Save, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { ActionLoading } from "@/components/loading";
import type { TrainerCertificateGroupRecord } from "@/lib/lms-types";
import {
  CERT_DEFAULT_CATEGORY,
  CERT_DEFAULT_ORGANIZATION,
  CERT_DEFAULT_ORGANIZER,
  CERT_DEFAULT_ROLE_STATEMENT,
  CERT_DEFAULT_SIGNER_NAME,
  CERT_DEFAULT_SIGNER_TITLE,
  CERT_DEFAULT_SUBTITLE,
  mergeTrainerCertCategories,
  normalizeTrainerCertCategory,
} from "@/lib/certificate-format";

export interface TrainerCertGroupFormPayload {
  title: string;
  category: string;
  description: string;
  defaultProgramTitle: string;
  defaultSubtitle: string;
  defaultOrganizationName: string;
  defaultOrganizerText: string;
  defaultRoleStatement: string;
  defaultSignerName: string;
  defaultSignerTitle: string;
  defaultShowQr: boolean;
}

interface TrainerCertGroupModalProps {
  open: boolean;
  mode: "create" | "edit";
  group?: TrainerCertificateGroupRecord | null;
  categories?: string[];
  saving?: boolean;
  onClose: () => void;
  onSubmit: (payload: TrainerCertGroupFormPayload) => Promise<void>;
}

export const TrainerCertGroupModal: React.FC<TrainerCertGroupModalProps> = ({
  open,
  mode,
  group,
  categories = [],
  saving = false,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(CERT_DEFAULT_CATEGORY);
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [description, setDescription] = useState("");
  const [defaultProgramTitle, setDefaultProgramTitle] = useState("");
  const [defaultSubtitle, setDefaultSubtitle] = useState(CERT_DEFAULT_SUBTITLE);
  const [defaultOrganizationName, setDefaultOrganizationName] = useState(
    CERT_DEFAULT_ORGANIZATION
  );
  const [defaultOrganizerText, setDefaultOrganizerText] = useState(
    CERT_DEFAULT_ORGANIZER
  );
  const [defaultRoleStatement, setDefaultRoleStatement] = useState(
    CERT_DEFAULT_ROLE_STATEMENT
  );
  const [defaultSignerName, setDefaultSignerName] = useState(
    CERT_DEFAULT_SIGNER_NAME
  );
  const [defaultSignerTitle, setDefaultSignerTitle] = useState(
    CERT_DEFAULT_SIGNER_TITLE
  );
  const [defaultShowQr, setDefaultShowQr] = useState(true);
  const [showAdvancedDefaults, setShowAdvancedDefaults] = useState(false);

  const categoryOptions = mergeTrainerCertCategories([
    ...categories,
    group?.category,
  ]);

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && group) {
      setTitle(group.title || "");
      const normCat = normalizeTrainerCertCategory(group.category);
      setCategory(normCat);
      setIsCustomCategory(false);
      setDescription(group.description || "");
      setDefaultProgramTitle(group.defaultProgramTitle || "");
      setDefaultSubtitle(group.defaultSubtitle || CERT_DEFAULT_SUBTITLE);
      setDefaultOrganizationName(
        group.defaultOrganizationName || CERT_DEFAULT_ORGANIZATION
      );
      setDefaultOrganizerText(group.defaultOrganizerText || CERT_DEFAULT_ORGANIZER);
      setDefaultRoleStatement(
        group.defaultRoleStatement || CERT_DEFAULT_ROLE_STATEMENT
      );
      setDefaultSignerName(group.defaultSignerName || CERT_DEFAULT_SIGNER_NAME);
      setDefaultSignerTitle(
        group.defaultSignerTitle || CERT_DEFAULT_SIGNER_TITLE
      );
      setDefaultShowQr(group.defaultShowQr !== false);
      setShowAdvancedDefaults(false);
    } else {
      setTitle("");
      setCategory(CERT_DEFAULT_CATEGORY);
      setIsCustomCategory(false);
      setDescription("");
      setDefaultProgramTitle("");
      setDefaultSubtitle(CERT_DEFAULT_SUBTITLE);
      setDefaultOrganizationName(CERT_DEFAULT_ORGANIZATION);
      setDefaultOrganizerText(CERT_DEFAULT_ORGANIZER);
      setDefaultRoleStatement(CERT_DEFAULT_ROLE_STATEMENT);
      setDefaultSignerName(CERT_DEFAULT_SIGNER_NAME);
      setDefaultSignerTitle(CERT_DEFAULT_SIGNER_TITLE);
      setDefaultShowQr(true);
      setShowAdvancedDefaults(false);
    }
  }, [open, mode, group]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    await onSubmit({
      title: title.trim(),
      category: normalizeTrainerCertCategory(category),
      description: description.trim(),
      defaultProgramTitle: defaultProgramTitle.trim(),
      defaultSubtitle: defaultSubtitle.trim() || CERT_DEFAULT_SUBTITLE,
      defaultOrganizationName:
        defaultOrganizationName.trim() || CERT_DEFAULT_ORGANIZATION,
      defaultOrganizerText:
        defaultOrganizerText.trim() || CERT_DEFAULT_ORGANIZER,
      defaultRoleStatement:
        defaultRoleStatement.trim() || CERT_DEFAULT_ROLE_STATEMENT,
      defaultSignerName: defaultSignerName.trim() || CERT_DEFAULT_SIGNER_NAME,
      defaultSignerTitle:
        defaultSignerTitle.trim() || CERT_DEFAULT_SIGNER_TITLE,
      defaultShowQr,
    });
  };

  return (
    <ModalPortal onClick={() => !saving && onClose()} role="dialog" aria-modal="true" zIndex={130}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
              <FolderPlus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {mode === "create"
                  ? "Buat Judul Sertifikat Pemateri"
                  : "Edit Judul Sertifikat Pemateri"}
              </h2>
              <p className="text-[11px] text-slate-500">
                Kelompokkan sertifikat pemateri di dalam satu judul agar rapi dan mudah dikelola.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-1.5 rounded-xl hover:bg-slate-200/70 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Judul Sertifikat *
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Keynote Speaker Teknisi Calon SPV 2026"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Kategori
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={
                  isCustomCategory
                    ? "__custom__"
                    : categoryOptions.find(
                          (opt) =>
                            opt.toLowerCase() === category.trim().toLowerCase()
                        ) || "__custom__"
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "__custom__") {
                    setIsCustomCategory(true);
                    if (
                      categoryOptions.some(
                        (opt) => opt.toLowerCase() === category.trim().toLowerCase()
                      )
                    ) {
                      setCategory("");
                    }
                  } else {
                    setIsCustomCategory(false);
                    setCategory(val);
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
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
                  (opt) => opt.toLowerCase() === category.trim().toLowerCase()
                )) && (
                <input
                  type="text"
                  maxLength={120}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Ketik nama kategori baru"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Deskripsi (Opsional)
            </label>
            <textarea
              rows={2}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Catatan singkat mengenai program atau batch sertifikat ini..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white resize-none"
            />
          </div>

          <div className="pt-1 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowAdvancedDefaults((v) => !v)}
              className="text-[11px] font-semibold text-blue-600 hover:text-blue-700"
            >
              {showAdvancedDefaults
                ? "− Sembunyikan Pengaturan Default Template Sertifikat"
                : "+ Atur Default Template & Penandatangan (Opsional)"}
            </button>
          </div>

          {showAdvancedDefaults && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Program Default (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={defaultProgramTitle}
                  onChange={(e) => setDefaultProgramTitle(e.target.value)}
                  placeholder="Otomatis terisi saat menerbitkan sertifikat di judul ini"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Subjudul Kanan Atas
                  </label>
                  <input
                    type="text"
                    value={defaultSubtitle}
                    onChange={(e) => setDefaultSubtitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Kalimat Peran
                  </label>
                  <input
                    type="text"
                    value={defaultRoleStatement}
                    onChange={(e) => setDefaultRoleStatement(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Organisasi (Header)
                  </label>
                  <input
                    type="text"
                    value={defaultOrganizationName}
                    onChange={(e) => setDefaultOrganizationName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Penyelenggara
                  </label>
                  <input
                    type="text"
                    value={defaultOrganizerText}
                    onChange={(e) => setDefaultOrganizerText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Penandatangan
                  </label>
                  <input
                    type="text"
                    value={defaultSignerName}
                    onChange={(e) => setDefaultSignerName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jabatan Penandatangan
                  </label>
                  <input
                    type="text"
                    value={defaultSignerTitle}
                    onChange={(e) => setDefaultSignerTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <QrCode className="w-3.5 h-3.5 text-blue-600" />
                  Default QR Code Verifikasi
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={defaultShowQr}
                  onClick={() => setDefaultShowQr((v) => !v)}
                  className={`px-3 py-1 rounded-full border text-[11px] font-bold transition ${
                    defaultShowQr
                      ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                      : "bg-slate-100 border-slate-300 text-slate-600"
                  }`}
                >
                  {defaultShowQr ? "QR ON" : "QR OFF"}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !title.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            {saving ? (
              <ActionLoading inline label="Menyimpan..." />
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>
                  {mode === "create" ? "Simpan Judul Sertifikat" : "Simpan Perubahan"}
                </span>
              </>
            )}
          </button>
        </div>
      </form>
    </ModalPortal>
  );
};
