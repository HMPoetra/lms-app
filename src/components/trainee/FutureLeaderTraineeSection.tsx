"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Gamepad2,
  GraduationCap,
  Lock,
  Play,
  Plus,
  Users,
  Video,
  Volume2,
  Wrench,
} from "lucide-react";
import type {
  MasterJobLevel,
  MasterJobPosition,
  ModuleItem,
  ModuleQuizPackage,
  TieredSchoolProgram,
  UserAccount,
  UserTrainingEnrollment,
} from "@/lib/lms-types";
import {
  formatInvitationSummary,
  formatOptionalMinutes,
  matchUserAgainstInvitationRule,
} from "@/lib/lms-audience";
import {
  resolveProgramApprovalStatus,
} from "@/lib/lms-approval";
import { evaluateTieredProgramSessionsProgress } from "@/lib/lms-engine";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { detectInternalMeetingCode } from "@/components/meetings/EmbeddedMeetingCard";

const InAppResourceModal = dynamic(
  () => import("@/components/InAppMaterialViewer").then((m) => m.InAppResourceModal),
  { ssr: false }
);

interface FutureLeaderTraineeSectionProps {
  activeTrainee: UserAccount;
  tieredPrograms: TieredSchoolProgram[];
  modules: ModuleItem[];
  quizPackages: ModuleQuizPackage[];
  enrollments: UserTrainingEnrollment[];
  jobPositions: MasterJobPosition[];
  jobLevels: MasterJobLevel[];
  onJoinOrOpenModule: (moduleId: number) => void;
}

export function FutureLeaderTraineeSection({
  activeTrainee,
  tieredPrograms,
  modules,
  quizPackages,
  enrollments,
  jobPositions,
  jobLevels,
  onJoinOrOpenModule,
}: FutureLeaderTraineeSectionProps) {
  const [expandedProgId, setExpandedProgId] = useState<number | null>(null);
  const [previewResource, setPreviewResource] = useState<{
    url: string;
    title?: string;
    contentType?: string;
  } | null>(null);

  const visiblePrograms = useMemo(() => {
    return tieredPrograms
      .filter(
        (prog) =>
          prog.status === "Active" && resolveProgramApprovalStatus(prog) === "Approved"
      )
      .map((prog) => {
        const progMatch = matchUserAgainstInvitationRule(
          activeTrainee,
          prog.invitedAudience,
          jobPositions
        );
        const visibleSessions = (prog.sessions || [])
          .filter((ses) => ses.status === "Published")
          .filter((ses) => {
            if (!ses.invitedAudience || ses.invitedAudience.mode !== "targeted") {
              return progMatch.matched;
            }
            return matchUserAgainstInvitationRule(
              activeTrainee,
              ses.invitedAudience,
              jobPositions
            ).matched;
          })
          .sort((a, b) => a.sessionNumber - b.sessionNumber);

        return {
          program: prog,
          reasons: progMatch.reasons,
          visibleSessions,
          matchedProgramOrSession: progMatch.matched || visibleSessions.length > 0,
        };
      })
      .filter((entry) => entry.matchedProgramOrSession);
  }, [tieredPrograms, activeTrainee, jobPositions]);

  if (visiblePrograms.length === 0) {
    return null;
  }

  return (
    <section className="bg-white rounded-2xl p-4 sm:p-5 border border-indigo-200/80 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              Megavision Future Leader
            </h2>
            <p className="text-xs text-slate-500">
              Program berjenjang sesuai undangan Department, Job Level, atau Perorangan Anda.
            </p>
          </div>
        </div>
        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0 tabular-nums">
          {visiblePrograms.length} Program Aktif
        </span>
      </div>

      <div className="space-y-3">
        {visiblePrograms.map(({ program, reasons, visibleSessions }, idx) => {
          const isOpen = expandedProgId === null ? idx === 0 : expandedProgId === program.id;
          const sessionProgressMap = evaluateTieredProgramSessionsProgress({
            program,
            traineeEnrollments: enrollments.filter(
              (e) => e.traineeId === activeTrainee.id && e.status !== "Cancelled"
            ),
          });
          return (
            <div
              key={program.id}
              className="rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden"
            >
              <button
                type="button"
                onClick={() =>
                  setExpandedProgId((prev) =>
                    prev === program.id ? -1 : program.id
                  )
                }
                className="w-full p-3.5 text-left flex items-start justify-between gap-3 hover:bg-white/70 transition"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200">
                      {program.programCode}
                    </span>
                    {program.targetLevel && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white text-slate-700 border border-slate-200">
                        {program.targetLevel}
                      </span>
                    )}
                    {reasons.length > 0 && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        <span>Diundang ({reasons.join(", ")})</span>
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-slate-900">
                    {program.title}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {visibleSessions.length} sesi tersedia •{" "}
                    {formatInvitationSummary(program.invitedAudience, jobLevels)}
                  </div>
                </div>
                {isOpen ? (
                  <ChevronDown className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                )}
              </button>

              {isOpen && (
                <div className="p-3.5 pt-0 space-y-3 border-t border-slate-200/70 bg-white">
                  {visibleSessions.length === 0 ? (
                    <p className="text-xs text-slate-500 pt-3">
                      Belum ada sesi berstatus Published pada program ini.
                    </p>
                  ) : (
                    visibleSessions.map((ses) => {
                      const sesState = sessionProgressMap[ses.id];
                      const isSessionLocked = Boolean(sesState && !sesState.unlocked);
                      const comps = [...(ses.syllabusComponents || [])].sort(
                        (a, b) => a.sequenceOrder - b.sequenceOrder
                      );
                      const sesMods = modules.filter((m) =>
                        (ses.moduleIds || []).includes(m.id)
                      );
                      const sesPkgs = quizPackages.filter((p) =>
                        (ses.quizPackageIds || []).includes(p.id)
                      );
                      return (
                        <div
                          key={ses.id}
                          className={`mt-3 rounded-xl border p-3 space-y-2.5 ${
                            isSessionLocked
                              ? "border-amber-200/80 bg-slate-100/80 opacity-85"
                              : "border-slate-200 bg-slate-50/50"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                                    isSessionLocked
                                      ? "bg-slate-600 text-white"
                                      : sesState?.completed
                                        ? "bg-emerald-600 text-white"
                                        : "bg-blue-600 text-white"
                                  }`}
                                >
                                  Sesi #{ses.sessionNumber}
                                </span>
                                <span className="text-xs sm:text-sm font-bold text-slate-900">
                                  {ses.title}
                                </span>
                                {isSessionLocked ? (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
                                    <Lock className="w-3 h-3" />
                                    <span>Terkunci</span>
                                  </span>
                                ) : sesState?.completed ? (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                    Completed
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                    In Progress
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                                {ses.provisions?.releasePeriodLabel && (
                                  <span>{ses.provisions.releasePeriodLabel}</span>
                                )}
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {ses.estimatedHours} jam
                                </span>
                                {ses.provisions?.unlockRule === "previous_session_completed" && (
                                  <span className="inline-flex items-center gap-1 text-blue-700">
                                    <Lock className="w-3 h-3" />
                                    Berjenjang
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {isSessionLocked && (
                            <div className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {sesState?.lockReason ||
                                  "Selesaikan sesi sebelumnya terlebih dahulu untuk mengakses sesi ini."}
                              </span>
                            </div>
                          )}

                          {/* Komponen Silabus Langsung di Sesi */}
                          {comps.length > 0 && (
                            <div className="space-y-1.5">
                              {comps.map((comp) => {
                                const codeMatch = comp.contentUrl
                                  ? detectInternalMeetingCode(comp.contentUrl)
                                  : null;
                                const isQuizComp =
                                  (comp.kind === "quiz" ||
                                    comp.kind === "exam" ||
                                    comp.contentType === "Quiz" ||
                                    comp.contentType === "Exam") &&
                                  Boolean(comp.quizId);
                                return (
                                  <div
                                    key={comp.id}
                                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                                  >
                                    <div className="min-w-0 flex items-center gap-2">
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 shrink-0 inline-flex items-center gap-1">
                                        {comp.contentType === "Audio" ? (
                                          <Volume2 className="w-3 h-3 text-teal-600" />
                                        ) : comp.contentType === "Video" ? (
                                          <Video className="w-3 h-3 text-blue-600" />
                                        ) : comp.contentType === "Quiz" ||
                                          comp.contentType === "Exam" ? (
                                          <Gamepad2 className="w-3 h-3 text-purple-600" />
                                        ) : comp.contentType === "Praktik" ? (
                                          <Wrench className="w-3 h-3 text-amber-600" />
                                        ) : (
                                          <FileText className="w-3 h-3 text-slate-600" />
                                        )}
                                        <span>{comp.contentType}</span>
                                      </span>
                                      <div className="min-w-0">
                                        <div className="font-semibold text-slate-800 truncate">
                                          {comp.title}
                                        </div>
                                        {(formatOptionalMinutes(comp.estimatedMinutes, "lower") ||
                                          comp.scheduleDate) && (
                                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                                              {formatOptionalMinutes(comp.estimatedMinutes, "lower") && (
                                                <span>
                                                  {formatOptionalMinutes(comp.estimatedMinutes, "lower")}
                                                </span>
                                              )}
                                              {comp.scheduleDate && (
                                                <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                                                  <CalendarDays className="w-3 h-3" />
                                                  {comp.scheduleDate}
                                                  {comp.scheduleStartTime
                                                    ? ` • ${comp.scheduleStartTime}${comp.scheduleEndTime ? `-${comp.scheduleEndTime}` : ""}`
                                                    : ""}
                                                </span>
                                              )}
                                            </div>
                                          )}
                                      </div>
                                    </div>
                                    <div className="shrink-0">
                                      {isSessionLocked ? (
                                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-semibold">
                                          <Lock className="w-3 h-3" />
                                          <span>Terkunci</span>
                                        </span>
                                      ) : isQuizComp && comp.quizId ? (
                                        <Link
                                          href={`/quiz/${encodeURIComponent(String(comp.quizId))}`}
                                          onClick={() =>
                                            dispatchNavigationStart(
                                              `/quiz/${encodeURIComponent(String(comp.quizId))}`
                                            )
                                          }
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-semibold transition"
                                        >
                                          <Play className="w-3 h-3" />
                                          <span>
                                            {comp.contentType === "Exam" ? "Buka Ujian" : "Buka Quiz"}
                                          </span>
                                        </Link>
                                      ) : codeMatch ? (
                                        <a
                                          href={`/kelas-online-local/${encodeURIComponent(codeMatch)}?tab=meeting`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold transition"
                                        >
                                          <Video className="w-3 h-3" />
                                          <span>Masuk Kelas</span>
                                        </a>
                                      ) : comp.contentUrl && !comp.contentUrl.startsWith("#") ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPreviewResource({
                                              url: comp.contentUrl!,
                                              title: comp.title,
                                              contentType: comp.contentType,
                                            })
                                          }
                                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-semibold transition"
                                        >
                                          <Eye className="w-3 h-3" />
                                          <span>Buka Materi</span>
                                        </button>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Modul Terkait Sesi */}
                          {sesMods.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {sesMods.map((mod) => {
                                const enr = enrollments.find(
                                  (e) =>
                                    e.moduleId === mod.id && e.traineeId === activeTrainee.id
                                );
                                if (isSessionLocked) {
                                  return (
                                    <span
                                      key={mod.id}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-200 text-slate-600 border border-slate-300 text-[11px] font-semibold cursor-not-allowed"
                                    >
                                      <Lock className="w-3.5 h-3.5" />
                                      <span>{mod.moduleCode} (Terkunci)</span>
                                    </span>
                                  );
                                }
                                return (
                                  <button
                                    key={mod.id}
                                    type="button"
                                    onClick={() => onJoinOrOpenModule(mod.id)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-blue-600 text-white text-[11px] font-semibold transition"
                                  >
                                    {enr ? (
                                      <BookOpen className="w-3.5 h-3.5" />
                                    ) : (
                                      <Plus className="w-3.5 h-3.5" />
                                    )}
                                    <span>
                                      {enr ? "Buka Modul:" : "Ikuti Modul:"} {mod.moduleCode}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Quiz Paket Sesi (bila belum ada sebagai komponen langsung) */}
                          {sesPkgs.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {sesPkgs.map((pkg) =>
                                isSessionLocked ? (
                                  <span
                                    key={pkg.id}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-semibold cursor-not-allowed"
                                  >
                                    <Lock className="w-3 h-3" />
                                    <span>{pkg.title}</span>
                                  </span>
                                ) : (
                                  <Link
                                    key={pkg.id}
                                    href={`/quiz/${pkg.id}`}
                                    onClick={() => dispatchNavigationStart(`/quiz/${pkg.id}`)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-[11px] font-semibold transition"
                                  >
                                    <Gamepad2 className="w-3 h-3" />
                                    <span>{pkg.title}</span>
                                  </Link>
                                )
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {previewResource && (
        <InAppResourceModal
          resource={previewResource}
          userId={activeTrainee.id}
          onClose={() => setPreviewResource(null)}
        />
      )}
    </section>
  );
}
