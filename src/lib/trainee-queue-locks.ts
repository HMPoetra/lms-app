import type {
  AssessmentSubmissionRecord,
  ModuleMaterial,
  UserTrainingEnrollment,
} from "@/lib/lms-types";
import {
  isUnifiedQueueItemCompleted,
  type UnifiedModuleQueueItem,
} from "@/lib/lms-engine";

export interface QueueItemLockInfo {
  locked: boolean;
  reason?: string;
  missingRequirements: string[];
}

export function computeTraineeQueueLockMap(params: {
  unifiedQueue: UnifiedModuleQueueItem[];
  enrollment: UserTrainingEnrollment | null;
  activeModule: {
    lockTaskUntilMaterialsCompleted?: boolean;
    requireSequentialMaterials?: boolean;
  } | null;
  moduleMaterials: ModuleMaterial[];
  completedIds: number[];
  submissions: AssessmentSubmissionRecord[];
  getMaterialLockState: (
    enrollmentId: number,
    materialId: number
  ) => { locked: boolean; reason?: string; missingRequirements?: string[] } | null | undefined;
}): Map<string, QueueItemLockInfo> {
  const {
    unifiedQueue,
    enrollment,
    activeModule,
    moduleMaterials,
    completedIds,
    submissions,
    getMaterialLockState,
  } = params;

  const seqEnabled = activeModule?.requireSequentialMaterials !== false;

  const nonQuizMaterials = moduleMaterials.filter(
    (m) => m.contentType !== "Quiz" && m.contentType !== "Exam" && !m.isExam
  );
  const allCoreMaterialsDone =
    nonQuizMaterials.length === 0 ||
    nonQuizMaterials.every((m) => completedIds.includes(m.id));
  const quizLockedByModuleRule = Boolean(
    activeModule?.lockTaskUntilMaterialsCompleted && !allCoreMaterialsDone
  );

  const map = new Map<string, QueueItemLockInfo>();
  let firstUnfinishedPrior: UnifiedModuleQueueItem | null = null;

  for (const item of unifiedQueue) {
    let locked = false;
    let reason: string | undefined;
    let missingRequirements: string[] = [];

    if (enrollment) {
      if (item.material) {
        const evalLock = getMaterialLockState(enrollment.id, item.material.id);
        if (evalLock && evalLock.locked) {
          locked = true;
          reason = evalLock.reason;
          missingRequirements = [...(evalLock.missingRequirements || [])];
        }
      } else if (item.kind === "quiz" && quizLockedByModuleRule) {
        locked = true;
        reason =
          "Selesaikan seluruh materi teori & praktik modul sebelum mengerjakan evaluasi ini.";
        missingRequirements = [
          `Tuntaskan ${
            nonQuizMaterials.filter((m) => !completedIds.includes(m.id)).length
          } materi teori/praktik modul`,
        ];
      }

      const itemDone = isUnifiedQueueItemCompleted({
        item,
        completedMaterialIds: completedIds,
        submissions,
        enrollment,
      });

      if (
        !itemDone &&
        seqEnabled &&
        firstUnfinishedPrior &&
        item.material?.prerequisiteMode !== "none" &&
        !item.material?.quizIsManuallyUnlocked
      ) {
        const seqMsg = `Selesaikan pelajaran #${firstUnfinishedPrior.queueOrder} (${firstUnfinishedPrior.title}) terlebih dahulu`;
        if (!missingRequirements.includes(seqMsg)) {
          missingRequirements.push(seqMsg);
        }
        if (!locked) {
          locked = true;
          reason = seqMsg;
        }
      }

      const isMandatoryItem = item.material ? item.material.isMandatory !== false : true;
      if (!itemDone && isMandatoryItem && !firstUnfinishedPrior) {
        firstUnfinishedPrior = item;
      }
    }

    map.set(item.key, { locked, reason, missingRequirements });
  }

  return map;
}

export function buildTraineePortalHref(params: {
  section: "dashboard" | "learn" | "grades";
  enrollmentId?: number | null;
  previewTraineeId?: string;
  filter?: string;
}): string {
  const base =
    params.section === "learn"
      ? "/trainee-portal/learn"
      : params.section === "grades"
        ? "/trainee-portal/grades"
        : "/trainee-portal";
  const qs = new URLSearchParams();
  if (params.enrollmentId) qs.set("enrollment", String(params.enrollmentId));
  if (params.previewTraineeId) qs.set("preview", params.previewTraineeId);
  if (params.filter && params.filter !== "all") qs.set("filter", params.filter);
  const query = qs.toString();
  return query ? `${base}?${query}` : base;
}

export function buildTraineeLessonHref(params: {
  enrollmentId: number;
  itemKey: string;
  previewTraineeId?: string;
}): string {
  const base = `/trainee-portal/learn/${params.enrollmentId}/${encodeURIComponent(
    params.itemKey
  )}`;
  if (params.previewTraineeId) {
    return `${base}?preview=${encodeURIComponent(params.previewTraineeId)}`;
  }
  return base;
}
