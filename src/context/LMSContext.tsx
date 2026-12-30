"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import {
  getEphemeralClientTransportKey,
  openSealedTransportEnvelope,
  type SealedTransportEnvelope,
} from "@/lib/client-payload-cipher";
import { withCsrfHeaders } from "@/lib/client-csrf";
import {
  classifyLoadingError,
  loadingManager,
  readResponseTextWithRealProgress,
} from "@/lib/loading-manager";

export * from "@/lib/lms-types";
export * from "@/lib/lms-engine";
export type { LMSPermission } from "@/lib/lms-rbac";
export {
  hasPermission,
  ROLE_METADATA,
  ROLE_DEFAULT_ROUTES,
  ROLE_ROUTE_PERMISSIONS,
  isRouteAllowedForRole,
} from "@/lib/lms-rbac";

import {
  ApprovalEntityType,
  ApprovalHistoryEntry,
  ApprovalStatus,
  AssessmentDifficulty,
  AssessmentDistributionSnapshot,
  AssessmentSubmissionAnswerItem,
  AssessmentSubmissionRecord,
  AttendanceStatus,
  CaseStudyTask,
  CrosswordClueItem,
  DurationUnitType,
  EnrollmentStatus,
  EssayPrompt,
  GenderType,
  GradingWeightsMap,
  InitialLearningAssignmentConfig,
  LearningActivityConfig,
  LearningActivityType,
  LearningAssignmentRecord,
  LMSStoreSnapshot,
  ManualTranscriptEntry,
  MasterTrainingName,
  MaterialProgressLogItem,
  ModuleArenaWeightConfig,
  ModuleItem,
  ModuleMaterial,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  ParticipantInvitationRule,
  PersistentNotification,
  QuizAttemptSession,
  QuizCategory,
  RubricCriterion,
  SopGameChallenge,
  TieredProgramSession,
  TieredSchoolProgram,
  TieredSessionSyllabusComponent,
  TrainerCertificationRecord,
  TrainingMethod,
  TrainingReport,
  TrainingSchedule,
  UserAccount,
  UserRole,
  UserTrainingEnrollment,
} from "@/lib/lms-types";
import { hasPermission, LMSPermission } from "@/lib/lms-rbac";
import {
  CompletionAndCertificateEvaluation,
  computeCategoryWeightsFromCounts,
  computeModuleCategoryCounts,
  convertDurationToHours,
  DEFAULT_MODULE_WEIGHT_CONFIG,
  DEFAULT_ZERO_WEIGHTS,
  distributeWeightsTo100,
  evaluateCompletionAndCertificate,
  evaluateMaterialLockState,
  formatCertificateSerial,
  formatDateMinuteNow,
  formatDateTimeNow,
  hasEnrollmentVerifiedVirtualAttendance,
  MaterialLockEvaluation,
  normalizeTieredProgramSessions,
  normalizeWeightsForActiveCategories,
  QUIZ_CATEGORIES,
} from "@/lib/lms-engine";
import {
  appendAuditInSnapshot,
  reconcileSingleEnrollmentInSnapshot,
  syncCategoriesAndWeightsInSnapshot,
} from "@/lib/server-reconcile";
import { validateSafeUrl } from "@/lib/lms-validation";
import { clearLMSStoreFromStorage } from "@/lib/lms-storage";

export interface ActionResult<T = unknown> {
  ok: boolean;
  error?: string;
  warnings?: string[];
  data?: T;
}

export interface ActionNotice {
  id: number;
  type: "success" | "info" | "warning" | "error";
  message: string;
}

const GUEST_USER: UserAccount = {
  id: "guest",
  fullName: "Pengguna Tamu",
  email: "",
  phoneNumber: "",
  role: "trainee",
  gender: "Male",
  companyId: 1,
  placementId: 1,
  jobPositionId: 1,
  jobLevelId: 1,
  isActive: false,
  createdAt: "",
};

const EMPTY_SNAPSHOT: LMSStoreSnapshot = {
  schemaVersion: 2,
  users: [],
  companies: [],
  placements: [],
  jobPositions: [],
  jobLevels: [],
  trainingNames: [],
  modules: [],
  materials: [],
  moduleEnabledCategories: {},
  moduleWeights: {},
  moduleWeightModes: {},
  schedules: [],
  quizPackages: [],
  mcQuestions: [],
  essayPrompts: [],
  caseTasks: [],
  crosswordClues: [],
  sopGames: [],
  assessmentSubmissions: [],
  quizAttemptSessions: [],
  enrollments: [],
  reports: [],
  auditLogs: [],
  tieredPrograms: [],
  personalNotesByUserMaterial: {},
  approvalHistories: [],
  assessmentDistributions: [],
  trainerCertifications: [],
  learningAssignments: [],
  materialProgressLogs: [],
};

export type MasterCategoryKey =
  | "companies"
  | "placements"
  | "positions"
  | "levels"
  | "programs";

export interface BulkMasterImportRowInput {
  field1: string;
  field2: string;
  method?: TrainingMethod;
  isActive?: boolean;
}

export interface BulkUserImportRowInput {
  fullName: string;
  email?: string;
  username?: string;
  phoneNumber?: string;
  role?: UserRole | string;
  status?: string | boolean;
  gender?: GenderType | string;
  companyId?: number;
  company?: string;
  placementId?: number;
  placement?: string;
  jobPositionId?: number;
  jobPosition?: string;
  jobLevelId?: number;
  jobLevel?: string;
  isActive?: boolean | string;
  password?: string;
}

export interface SyllabusSchedulePayload {
  enabled?: boolean;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  method?: TrainingMethod;
  roomOrLink?: string;
  placementId?: number;
  maxQuota?: number;
  batchPrefix?: string;
}

export interface LMSContextType {
  isStoreHydrated: boolean;
  sessionCheckError: string | null;
  retrySessionHydration: () => Promise<void>;
  storageError: string | null;
  clearStorageError: () => void;
  actionNotice: ActionNotice | null;
  clearActionNotice: () => void;
  refreshStateFromServer: (options?: { silent?: boolean }) => Promise<void>;

  currentUser: UserAccount;
  isAuthenticated: boolean;
  sessionExpiresAtUnix: number | null;
  sessionRemainingSeconds: number | null;
  can: (permission: LMSPermission) => boolean;
  loginWithRole: (
    role?: UserRole,
    email?: string,
    password?: string,
    rememberMe?: boolean,
    turnstileToken?: string
  ) => Promise<ActionResult>;
  logout: () => Promise<void> | void;
  applyAuthenticatedUserAndSnapshot: (params: {
    user: UserAccount;
    snapshot?: LMSStoreSnapshot;
    expiresAtUnix?: number;
  }) => void;
  updateOwnProfile: (patch: {
    fullName?: string;
    phoneNumber?: string;
    gender?: GenderType;
    companyId?: number;
    placementId?: number;
    jobPositionId?: number;
    jobLevelId?: number;
    division?: string;
    profilePhotoUrl?: string;
    password?: string;
  }) => ActionResult;

  companies: LMSStoreSnapshot["companies"];
  placements: LMSStoreSnapshot["placements"];
  jobPositions: LMSStoreSnapshot["jobPositions"];
  jobLevels: LMSStoreSnapshot["jobLevels"];
  trainingNames: LMSStoreSnapshot["trainingNames"];
  users: LMSStoreSnapshot["users"];
  trainers: LMSStoreSnapshot["users"];
  modules: LMSStoreSnapshot["modules"];
  materials: LMSStoreSnapshot["materials"];
  moduleEnabledCategories: LMSStoreSnapshot["moduleEnabledCategories"];
  moduleWeights: LMSStoreSnapshot["moduleWeights"];
  moduleWeightModes: LMSStoreSnapshot["moduleWeightModes"];
  schedules: LMSStoreSnapshot["schedules"];
  quizPackages: LMSStoreSnapshot["quizPackages"];
  mcQuestions: LMSStoreSnapshot["mcQuestions"];
  essayPrompts: LMSStoreSnapshot["essayPrompts"];
  caseTasks: LMSStoreSnapshot["caseTasks"];
  crosswordClues: LMSStoreSnapshot["crosswordClues"];
  sopGames: LMSStoreSnapshot["sopGames"];
  assessmentSubmissions: LMSStoreSnapshot["assessmentSubmissions"];
  quizAttemptSessions: LMSStoreSnapshot["quizAttemptSessions"];
  enrollments: LMSStoreSnapshot["enrollments"];
  reports: LMSStoreSnapshot["reports"];
  auditLogs: LMSStoreSnapshot["auditLogs"];
  tieredPrograms: TieredSchoolProgram[];
  personalNotesByUserMaterial: Record<string, Record<number, string>>;
  approvalHistories: ApprovalHistoryEntry[];
  assessmentDistributions: AssessmentDistributionSnapshot[];
  trainerCertifications: TrainerCertificationRecord[];
  learningAssignments: LearningAssignmentRecord[];
  materialProgressLogs: MaterialProgressLogItem[];
  serverNotifications: PersistentNotification[];
  unreadServerNotificationCount: number;
  refreshServerNotifications: () => Promise<void>;
  markServerNotificationsRead: (ids: string[] | "all") => Promise<void>;
  submitForApproval: (params: {
    entityType: ApprovalEntityType;
    entityId: string | number;
    notes?: string;
  }) => Promise<ActionResult>;
  startApprovalReview: (params: {
    entityType: ApprovalEntityType;
    entityId: string | number;
    notes?: string;
  }) => Promise<ActionResult>;
  decideApproval: (params: {
    entityType: ApprovalEntityType;
    entityId: string | number;
    toStatus: ApprovalStatus;
    reason?: string;
    notes?: string;
  }) => Promise<ActionResult>;
  restoreToDraft: (params: {
    entityType: ApprovalEntityType;
    entityId: string | number;
  }) => Promise<ActionResult>;

  addMasterCompany: (code: string, name: string) => ActionResult;
  updateMasterCompany: (
    id: number,
    patch: { companyCode?: string; companyName?: string; isActive?: boolean }
  ) => ActionResult;
  toggleMasterCompanyStatus: (id: number) => ActionResult;
  addMasterPlacement: (name: string, region: string) => ActionResult;
  updateMasterPlacement: (
    id: number,
    patch: { placementName?: string; region?: string; isActive?: boolean }
  ) => ActionResult;
  toggleMasterPlacementStatus: (id: number) => ActionResult;
  addMasterJobPosition: (name: string, department: string) => ActionResult;
  updateMasterJobPosition: (
    id: number,
    patch: { positionName?: string; department?: string; isActive?: boolean }
  ) => ActionResult;
  toggleMasterJobPositionStatus: (id: number) => ActionResult;
  addMasterJobLevel: (name: string, rank: number) => ActionResult;
  updateMasterJobLevel: (
    id: number,
    patch: { levelName?: string; levelRank?: number; isActive?: boolean }
  ) => ActionResult;
  toggleMasterJobLevelStatus: (id: number) => ActionResult;
  addMasterTrainingName: (
    code: string,
    title: string,
    method: TrainingMethod
  ) => ActionResult<MasterTrainingName>;
  updateMasterTrainingName: (
    id: number,
    patch: {
      trainingCode?: string;
      trainingTitle?: string;
      defaultMethod?: TrainingMethod;
      isActive?: boolean;
    }
  ) => ActionResult;
  toggleMasterTrainingNameStatus: (id: number) => ActionResult;
  deleteMasterItem: (
    category: MasterCategoryKey,
    id: number,
    reassignToId?: number
  ) => Promise<ActionResult<{ deletedCount: number; reassignedCount?: number }>>;
  bulkDeleteMasterItems: (
    category: MasterCategoryKey,
    ids: number[],
    reassignToId?: number
  ) => Promise<ActionResult<{ deletedCount: number; reassignedCount?: number }>>;
  bulkToggleMasterStatus: (
    category: MasterCategoryKey,
    ids: number[],
    isActive: boolean
  ) => Promise<ActionResult<{ updatedCount: number; totalSelected?: number }>>;
  importMasterBatch: (
    category: MasterCategoryKey,
    rows: BulkMasterImportRowInput[]
  ) => Promise<ActionResult<{ importedCount: number; skippedCount: number }>>;

  addUserAccount: (user: Omit<UserAccount, "id" | "createdAt">) => ActionResult;
  addUserWithAssignment: (params: {
    user: Partial<Omit<UserAccount, "id" | "createdAt">> & { fullName: string };
    initialLearningAssignment?: InitialLearningAssignmentConfig;
  }) => Promise<
    ActionResult<{
      user: UserAccount;
      initialAssignments?: LearningAssignmentRecord[];
      emailInvite?: { sent: boolean; provider: string };
      generatedCredentials?: {
        username?: string;
        email: string;
        temporaryPassword: string;
        isAutoGeneratedPassword: boolean;
      };
    }>
  >;
  assignLearningModules: (params: {
    userId: string;
    assignment: InitialLearningAssignmentConfig;
  }) => Promise<ActionResult<{ assignedCount: number }>>;
  anonymizeUserPdp: (
    userId: string,
    reason?: string
  ) => Promise<ActionResult<{ userId: string; anonymizedAt: string }>>;
  importUsersBatch: (
    rows: BulkUserImportRowInput[]
  ) => Promise<
    ActionResult<{
      importedCount: number;
      skippedCount: number;
      users: UserAccount[];
      generatedCredentials?: Array<{
        userId: string;
        fullName: string;
        username: string;
        email: string;
        temporaryPassword: string;
        role: UserRole;
        isActive: boolean;
      }>;
    }>
  >;
  updateUserAccount: (
    userId: string,
    patch: Partial<Omit<UserAccount, "id" | "createdAt">>
  ) => ActionResult;
  updateUserAccountDirect: (
    userId: string,
    patch: Partial<Omit<UserAccount, "id" | "createdAt">>
  ) => Promise<ActionResult<UserAccount>>;
  toggleUserStatus: (userId: string) => ActionResult;
  toggleUserStatusDirect: (userId: string) => Promise<ActionResult<UserAccount>>;
  bulkUpdateUserStatus: (
    userIds: string[],
    isActive: boolean
  ) => Promise<ActionResult<{ updatedCount: number; skippedCount: number }>>;
  deleteUserAccount: (
    userId: string
  ) => Promise<ActionResult<{ deletedCount: number; removedEnrollments?: number }>>;
  bulkDeleteUsers: (
    userIds: string[]
  ) => Promise<ActionResult<{ deletedCount: number; removedEnrollments?: number }>>;

  addModule: (
    mod: Omit<ModuleItem, "id" | "totalMaterials" | "createdAt">
  ) => ActionResult<ModuleItem>;
  updateModule: (id: number, mod: Partial<ModuleItem>) => ActionResult;
  deleteModule: (id: number) => ActionResult;
  verifyModule: (
    id: number,
    status: ApprovalStatus,
    rejectionReason?: string
  ) => ActionResult;

  addMaterial: (
    mat: Omit<ModuleMaterial, "id">,
    schedule?: SyllabusSchedulePayload
  ) => ActionResult<ModuleMaterial>;
  updateMaterial: (id: number, patch: Partial<ModuleMaterial>) => ActionResult;
  deleteMaterial: (id: number) => ActionResult;
  reorderMaterials: (
    moduleId: number,
    orderedMaterialIds: number[]
  ) => ActionResult;
  insertQuizAsMaterial: (
    moduleId: number,
    quizData: {
      title: string;
      durationMinutes: number;
      sequenceOrder: number;
      quizId?: number | string;
      quizLockType?: "none" | "material" | "virtual_session" | "manual";
      quizIsManuallyUnlocked?: boolean;
      requiredMaterialTitle?: string;
      zoomMeetingTitle?: string;
    },
    schedule?: SyllabusSchedulePayload
  ) => ActionResult;
  toggleMaterialQuizLock: (materialId: number) => ActionResult;
  insertExamAsMaterial: (
    moduleId: number,
    examData: {
      title: string;
      durationMinutes: number;
      passingGrade?: number;
      examId?: string;
      requiresAllPriorCompleted?: boolean;
      examGatingMode?: "all" | "checkpoint" | "none";
      requiredCheckpointOrder?: number;
      requiredCheckpointTitle?: string;
    },
    schedule?: SyllabusSchedulePayload
  ) => ActionResult;
  updateMaterialExamGating: (
    materialId: number,
    gating: {
      requiresAllPriorCompleted?: boolean;
      examGatingMode?: "all" | "checkpoint" | "none";
      requiredCheckpointOrder?: number;
      requiredCheckpointTitle?: string;
    }
  ) => ActionResult;
  toggleModuleTaskLock: (moduleId: number) => ActionResult;

  addTieredProgram: (
    program: Omit<TieredSchoolProgram, "id" | "createdAt" | "updatedAt">
  ) => ActionResult<TieredSchoolProgram>;
  updateTieredProgram: (
    id: number,
    patch: Partial<Omit<TieredSchoolProgram, "id" | "createdAt">>
  ) => ActionResult;
  deleteTieredProgram: (id: number) => ActionResult;
  addTieredProgramSession: (
    programId: number,
    session: Omit<TieredProgramSession, "id" | "sessionNumber">
  ) => ActionResult<TieredProgramSession>;
  updateTieredProgramSession: (
    programId: number,
    sessionId: string,
    patch: Partial<Omit<TieredProgramSession, "id">>
  ) => ActionResult;
  deleteTieredProgramSession: (programId: number, sessionId: string) => ActionResult;
  reorderTieredProgramSessions: (
    programId: number,
    orderedSessionIds: string[]
  ) => ActionResult;
  updateModuleAudience: (params: {
    moduleId: number;
    invitedAudience: ParticipantInvitationRule;
    autoEnrollMatched?: boolean;
    allowAllModeAutoEnroll?: boolean;
  }) => Promise<ActionResult<{ invitedAudience: ParticipantInvitationRule; enrolledCount: number }>>;
  updateTieredProgramAudience: (params: {
    programId: number;
    sessionId?: string;
    invitedAudience: ParticipantInvitationRule;
    autoEnrollMatched?: boolean;
    allowAllModeAutoEnroll?: boolean;
  }) => Promise<ActionResult<{ invitedAudience: ParticipantInvitationRule; enrolledCount: number }>>;
  addTieredSyllabusComponent: (params: {
    programId: number;
    sessionId: string;
    component: Omit<TieredSessionSyllabusComponent, "id">;
    syncToModule?: boolean;
    schedule?: SyllabusSchedulePayload;
  }) => Promise<ActionResult<{ component: TieredSessionSyllabusComponent; schedule?: TrainingSchedule }>>;
  updateTieredSyllabusComponent: (params: {
    programId: number;
    sessionId: string;
    componentId: string;
    patch: Partial<TieredSessionSyllabusComponent>;
  }) => Promise<ActionResult>;
  deleteTieredSyllabusComponent: (params: {
    programId: number;
    sessionId: string;
    componentId: string;
  }) => Promise<ActionResult>;
  reorderTieredSyllabusComponents: (params: {
    programId: number;
    sessionId: string;
    orderedIds: string[];
  }) => Promise<ActionResult>;

  getQuizPackagesForModule: (moduleId: number) => ModuleQuizPackage[];
  createQuizPackage: (payload: {
    title: string;
    category: QuizCategory;
    linkedModuleIds: number[];
    estimatedMinutes?: number;
    passingGrade?: number;
    attemptLimit?: number;
    shareCode?: string;
    instructions?: string;
    description?: string;
    difficulty?: AssessmentDifficulty;
    questionCount?: number;
    startAt?: string;
    endAt?: string;
    approvalStatus?: ApprovalStatus;
    submitForApproval?: boolean;
    activityType?: LearningActivityType;
    attachmentUrl?: string;
    submissionFormat?: ModuleQuizPackage["submissionFormat"];
    dueAt?: string;
    rubricCriteria?: RubricCriterion[];
    invitedAudience?: ParticipantInvitationRule;
    gamesConfig?: LearningActivityConfig;
  }) => ModuleQuizPackage;
  updateQuizPackageModules: (
    quizPackageId: string,
    linkedModuleIds: number[],
    metaPatch?: Partial<
      Pick<
        ModuleQuizPackage,
        | "title"
        | "description"
        | "instructions"
        | "estimatedMinutes"
        | "passingGrade"
        | "attemptLimit"
        | "category"
        | "difficulty"
        | "questionCount"
        | "startAt"
        | "endAt"
        | "activityType"
        | "attachmentUrl"
        | "submissionFormat"
        | "dueAt"
        | "rubricCriteria"
        | "invitedAudience"
        | "gamesConfig"
      >
    >
  ) => ActionResult;
  deleteQuizPackage: (
    quizPackageId: string,
    unlinkFromModuleId?: number
  ) => ActionResult;
  duplicateQuizPackage: (params: {
    sourceQuizPackageId: string;
    title?: string;
    linkedModuleIds?: number[];
    targetTieredSessions?: Array<{ programId: number; sessionId: string }>;
  }) => Promise<ActionResult<ModuleQuizPackage & { totalItems: number }>>;

  getModuleActiveCategories: (moduleId: number) => QuizCategory[];
  enableModuleCategory: (moduleId: number, category: QuizCategory) => void;
  removeModuleCategory: (moduleId: number, category: QuizCategory) => ActionResult;
  updateModuleWeights: (
    moduleId: number,
    weights: GradingWeightsMap
  ) => { ok: boolean; message: string };
  setModuleWeightMode: (
    moduleId: number,
    patch: Partial<ModuleArenaWeightConfig>
  ) => { ok: boolean; message: string };
  getCategoryQuestionCounts: (moduleId: number) => Record<QuizCategory, number>;

  addMcQuestion: (
    q: Omit<MultipleChoiceQuestion, "id">,
    options?: { skipCategorySync?: boolean }
  ) => void;
  updateMcQuestion: (
    questionId: number,
    patch: Partial<Pick<MultipleChoiceQuestion, "question" | "options" | "correctIndex" | "weight">>
  ) => void;
  deleteMcQuestion: (questionId: number) => void;
  updateMcQuestionWeight: (questionId: number, weight: number) => void;
  equalizeMcQuestionWeights: (
    moduleId: number,
    mode?: "equal" | "normalize",
    quizPackageId?: string
  ) => void;
  addEssayPrompt: (
    p: Omit<EssayPrompt, "id">,
    options?: { skipCategorySync?: boolean }
  ) => EssayPrompt;
  updateEssayPrompt: (id: number, patch: Partial<EssayPrompt>) => void;
  deleteEssayPrompt: (id: number) => void;
  addCaseTask: (
    t: Omit<CaseStudyTask, "id">,
    options?: { skipCategorySync?: boolean }
  ) => CaseStudyTask;
  updateCaseTask: (id: number, patch: Partial<CaseStudyTask>) => void;
  deleteCaseTask: (id: number) => void;
  addCrosswordClue: (
    c: Omit<CrosswordClueItem, "id">,
    options?: { skipCategorySync?: boolean }
  ) => void;
  deleteCrosswordClue: (clueId: number) => void;
  updateCrosswordClueWeight: (clueId: number, weight: number) => void;
  equalizeCrosswordClueWeights: (
    moduleId: number,
    mode?: "equal" | "normalize",
    quizPackageId?: string
  ) => void;
  cloneCrosswordCluesToModule: (
    targetModuleId: number,
    sourceModuleId?: number,
    targetQuizPackageId?: string,
    options?: { skipCategorySync?: boolean }
  ) => number;
  createSopGameChallenge: (
    g: Omit<SopGameChallenge, "id">,
    options?: { skipCategorySync?: boolean }
  ) => SopGameChallenge;
  cloneSopGameToModule: (
    targetModuleId: number,
    sourceGameId?: number,
    targetQuizPackageId?: string,
    options?: { skipCategorySync?: boolean }
  ) => SopGameChallenge | null;
  updateSopGameStepWeight: (gameId: number, stepIndex: number, weight: number) => void;
  addSopGameStep: (
    gameId: number,
    stepText: string,
    weight?: number,
    targetModuleId?: number,
    quizPackageId?: string
  ) => void;
  deleteSopGameStep: (gameId: number, stepIndex: number) => void;
  equalizeSopGameWeights: (
    gameId: number,
    mode?: "equal" | "normalize"
  ) => void;

  // Authoritative Assessment Server Actions (Trainee Runner)
  startQuizAttempt: (params: {
    enrollmentId: number;
    moduleId: number;
    quizPackageId?: string;
    examMaterialId?: number;
    isExam: boolean;
    attemptLimit?: number;
  }) => Promise<ActionResult<QuizAttemptSession>>;
  submitQuizAttempt: (params: {
    attemptSessionId?: string;
    enrollmentId: number;
    moduleId: number;
    quizPackageId?: string;
    category: QuizCategory;
    mcAnswers?: Record<number, number>;
    gridAnswers?: Record<string, string>;
    sopOrderedSteps?: string[];
    essayText?: string;
    taskUrl?: string;
    taskNotes?: string;
    customActivityPairs?: Record<string, string>;
    customActivityBuckets?: Record<string, string>;
    customActivitySummary?: string;
    durationSeconds?: number;
    isRemedial?: boolean;
    autoSubmittedOnTimeout?: boolean;
  }) => Promise<
    ActionResult<{
      submission: AssessmentSubmissionRecord;
      passingGrade: number;
      passed: boolean;
      newlyIssuedCert?: { serial: string; traineeName: string };
    }>
  >;
  submitExamAttempt: (params: {
    attemptSessionId?: string;
    enrollmentId: number;
    moduleId: number;
    examMaterialId: number;
    mcAnswers: Record<number, number>;
    durationSeconds?: number;
    attemptLimit?: number;
    autoSubmittedOnTimeout?: boolean;
  }) => Promise<
    ActionResult<{
      submission: AssessmentSubmissionRecord;
      score: number;
      bestExamScore: number;
      passingGrade: number;
      passed: boolean;
      newlyIssuedCert?: { serial: string; traineeName: string };
    }>
  >;

  updateEnrollmentQuizScore: (
    enrollmentId: number,
    category: QuizCategory,
    score: number,
    extra?: {
      essayAnswerText?: string;
      taskSubmissionUrl?: string;
      trainerFeedback?: string;
    }
  ) => void;
  recordAssessmentSubmission: (
    payload: Omit<AssessmentSubmissionRecord, "id" | "submittedAt">
  ) => AssessmentSubmissionRecord;
  updateAssessmentSubmissionScore: (
    submissionId: number,
    newScore: number,
    options?: {
      isRemedial?: boolean;
      scoreBefore?: number;
      trainerNote?: string;
      markAsManualTrainer?: boolean;
    }
  ) => AssessmentSubmissionRecord | null;
  deleteAssessmentSubmission: (submissionId: number) => void;
  deleteAssessmentSubmissionsBulk: (
    submissionIds: number[]
  ) => Promise<ActionResult<{ deletedCount: number }>>;
  updateAllEnrollmentQuizScores: (
    enrollmentId: number,
    scores: Record<QuizCategory, number>,
    feedback?: string
  ) => void;
  updateTranscriptCategoryLabel: (
    moduleId: number,
    category: QuizCategory,
    customTitle: string,
    enrollmentId?: number
  ) => ActionResult;
  upsertManualTranscriptEntry: (
    enrollmentId: number,
    payload: {
      id?: number;
      title: string;
      category: QuizCategory | "Manual Lainnya";
      weight: number;
      score: number;
      note?: string;
    }
  ) => ActionResult<ManualTranscriptEntry>;
  deleteManualTranscriptEntry: (enrollmentId: number, entryId: number) => ActionResult;

  addSchedule: (
    sched: Omit<TrainingSchedule, "id">,
    options?: { allowUnapprovedOverride?: boolean; overrideReason?: string }
  ) => ActionResult<TrainingSchedule>;
  updateSchedule: (
    id: number,
    sched: Partial<TrainingSchedule>,
    options?: { allowUnapprovedOverride?: boolean; overrideReason?: string }
  ) => ActionResult;
  deleteSchedule: (id: number) => ActionResult;
  assignEnrollmentToSchedule: (scheduleId: number, enrollmentId: number) => ActionResult;
  removeEnrollmentFromSchedule: (scheduleId: number, enrollmentId: number) => ActionResult;
  markBatchAttendance: (
    scheduleId: number,
    enrollmentId: number,
    status: AttendanceStatus,
    note?: string,
    sessionDate?: string
  ) => ActionResult;
  markBulkBatchAttendance: (
    scheduleId: number,
    enrollmentIds: number[],
    status: AttendanceStatus,
    note?: string,
    sessionDate?: string
  ) => ActionResult;
  hasVerifiedVirtualAttendance: (enrollmentId: number, moduleId?: number) => boolean;

  selfEnrollInModule: (
    moduleId: number,
    targetTraineeId?: string
  ) => ActionResult<UserTrainingEnrollment>;
  addEnrollment: (
    enr: Omit<UserTrainingEnrollment, "id" | "finalGrade" | "isPassed" | "enrolledAt">
  ) => ActionResult<UserTrainingEnrollment>;
  importEnrollmentsBatch: (
    items: Omit<UserTrainingEnrollment, "id" | "finalGrade" | "isPassed" | "enrolledAt">[]
  ) => ActionResult<{ importedCount: number; skippedCount: number }>;
  updateEnrollment: (
    id: number,
    patch: Partial<UserTrainingEnrollment>
  ) => ActionResult;
  deleteEnrollment: (id: number) => ActionResult;
  bulkUpdateEnrollmentStatus: (
    ids: number[],
    status: EnrollmentStatus
  ) => ActionResult<{ updatedCount: number; skippedCount: number }>;
  revokeCertificate: (enrollmentId: number, reason: string) => ActionResult;
  reissueCertificate: (enrollmentId: number) => ActionResult;
  toggleMaterialComplete: (
    enrollmentId: number,
    materialId: number,
    completed?: boolean
  ) => ActionResult;
  recordMaterialProgress: (params: {
    enrollmentId: number;
    materialId: number;
    watchedSeconds: number;
    progressPercent: number;
    eventType?: "viewed" | "media_heartbeat";
  }) => Promise<ActionResult>;
  saveMaterialNote: (enrollmentId: number, materialId: number, note: string) => void;
  recordProctoringViolation: (enrollmentId: number, type: string) => void;
  clearProctoringViolations: (enrollmentId: number) => void;

  evaluateEnrollmentEligibility: (
    enrollmentId: number
  ) => CompletionAndCertificateEvaluation | null;
  getMaterialLockState: (
    enrollmentId: number,
    materialId: number
  ) => MaterialLockEvaluation | null;
  getParticipantAttemptCount: (criteria: {
    moduleId: number;
    category: QuizCategory;
    quizPackageId?: string;
    enrollmentId?: number;
    participantName?: string;
    isExam?: boolean;
    examMaterialId?: number;
  }) => number;

  addReport: (rep: Omit<TrainingReport, "id" | "createdAt">) => ActionResult<TrainingReport>;
  verifyReport: (
    id: number,
    status: ApprovalStatus,
    revisionNote?: string
  ) => ActionResult;
  deleteReport: (id: number) => ActionResult;
  generateReportsFromUserData: () => number;

  getCompanyName: (id?: number | null) => string;
  getPlacementName: (id?: number | null) => string;
  getPositionName: (id?: number | null) => string;
  getPositionDepartment: (id?: number | null) => string;
  getLevelName: (id?: number | null) => string;
  getUserDivision: (user?: Pick<UserAccount, "division" | "jobPositionId"> | null) => string;
  getTrainingTitle: (id: number) => string;
  getModuleTitle: (id: number) => string;
  getUserName: (id: string) => string;
}

const LMSContext = createContext<LMSContextType | undefined>(undefined);

function nextNumericId(items: { id: number }[]): number {
  return items.length ? Math.max(...items.map((item) => item.id)) + 1 : 1;
}

export const LMSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const [store, setStore] = useState<LMSStoreSnapshot>(EMPTY_SNAPSHOT);
  const [currentUser, setCurrentUser] = useState<UserAccount>(GUEST_USER);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isStoreHydrated, setIsStoreHydrated] = useState(false);
  const [sessionExpiresAtUnix, setSessionExpiresAtUnix] = useState<number | null>(null);
  const [sessionRemainingSeconds, setSessionRemainingSeconds] = useState<number | null>(null);
  const [sessionCheckError, setSessionCheckError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<ActionNotice | null>(null);
  const [serverNotifications, setServerNotifications] = useState<PersistentNotification[]>([]);
  const warnedTwoMinuteRef = useRef<number | null>(null);
  const expiredRedirectingRef = useRef(false);

  const storeRef = useRef<LMSStoreSnapshot>(EMPTY_SNAPSHOT);
  const currentUserRef = useRef<UserAccount>(GUEST_USER);
  const actionQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingMutationsRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  const lastRawStateTextRef = useRef<string>("");
  const lastDecodedStateSigRef = useRef<string>("");
  const noticeCounterRef = useRef(0);

  const notifyAction = useCallback((type: ActionNotice["type"], message: string) => {
    noticeCounterRef.current += 1;
    setActionNotice({ id: noticeCounterRef.current, type, message });
  }, []);

  const clearActionNotice = useCallback(() => setActionNotice(null), []);
  const clearStorageError = useCallback(() => setStorageError(null), []);

  const commitStore = useCallback(
    (updater: (prev: LMSStoreSnapshot) => LMSStoreSnapshot): LMSStoreSnapshot => {
      lastRawStateTextRef.current = "";
      lastDecodedStateSigRef.current = "";
      const next = updater(storeRef.current);
      storeRef.current = next;
      setStore(next);
      return next;
    },
    []
  );

  const decodeLmsStateResponse = useCallback(
    async (
      rawText: string,
      privateKey: CryptoKey | null
    ): Promise<{
      ok: boolean;
      user?: UserAccount;
      snapshot?: LMSStoreSnapshot;
    } | null> => {
      if (!rawText) return null;
      const parsed = JSON.parse(rawText) as {
        ok?: boolean;
        user?: UserAccount;
        snapshot?: LMSStoreSnapshot;
        sealed?: SealedTransportEnvelope;
      };
      if (!parsed?.ok) return null;
      if (parsed.sealed && privateKey) {
        const opened = await openSealedTransportEnvelope<{
          user?: UserAccount;
          snapshot?: LMSStoreSnapshot;
        }>(parsed.sealed, privateKey);
        if (!opened?.user || !opened?.snapshot) return null;
        return {
          ok: true,
          user: opened.user,
          snapshot: opened.snapshot,
        };
      }
      if (parsed.user && parsed.snapshot) {
        return {
          ok: true,
          user: parsed.user,
          snapshot: parsed.snapshot,
        };
      }
      return null;
    },
    []
  );

  const refreshStateFromServer = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (refreshInFlightRef.current) return;
      if (silent && pendingMutationsRef.current > 0) return;

      refreshInFlightRef.current = true;
      try {
        const transportKey = await getEphemeralClientTransportKey();
        const res = await fetch("/api/lms/state", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: transportKey
            ? { "X-LMS-Client-PK": transportKey.publicKeyB64 }
            : undefined,
        });
        if (!res.ok) {
          if (res.status === 401) {
            const wasLoggedIn = currentUserRef.current.id !== "guest";
            lastRawStateTextRef.current = "";
            setSessionCheckError(null);
            setIsAuthenticated(false);
            setSessionExpiresAtUnix(null);
            setSessionRemainingSeconds(null);
            currentUserRef.current = GUEST_USER;
            setCurrentUser(GUEST_USER);
            storeRef.current = EMPTY_SNAPSHOT;
            setStore(EMPTY_SNAPSHOT);
            if (
              wasLoggedIn &&
              !expiredRedirectingRef.current &&
              typeof window !== "undefined" &&
              !window.location.pathname.startsWith("/login")
            ) {
              expiredRedirectingRef.current = true;
              const next = `${window.location.pathname}${window.location.search || ""}`;
              window.location.replace(
                `/login?reason=session_expired&next=${encodeURIComponent(next)}`
              );
            }
            return;
          }
          if (!silent) {
            const errJson = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            setStorageError(
              errJson.error || `Gagal menyinkronkan data LMS (HTTP ${res.status}).`
            );
          }
          return;
        }
        const rawText = await res.text();
        if (silent && pendingMutationsRef.current > 0) return;
        if (silent && rawText === lastRawStateTextRef.current) {
          return;
        }
        const data = await decodeLmsStateResponse(
          rawText,
          transportKey?.privateKey ?? null
        );
        if (data?.ok && data.user && data.snapshot) {
          lastRawStateTextRef.current = rawText;
          const decodedSig = JSON.stringify({ user: data.user, snapshot: data.snapshot });
          if (silent && decodedSig === lastDecodedStateSigRef.current) {
            return;
          }
          lastDecodedStateSigRef.current = decodedSig;
          setSessionCheckError(null);
          setStorageError(null);
          currentUserRef.current = data.user;
          setCurrentUser(data.user);
          setIsAuthenticated(true);
          storeRef.current = data.snapshot;
          setStore(data.snapshot);
        }
      } catch {
        if (!silent) {
          setStorageError("Koneksi ke server database terputus.");
        }
      } finally {
        refreshInFlightRef.current = false;
      }
    },
    [decodeLmsStateResponse]
  );

  const runSessionHydration = useCallback(async (isActive: () => boolean) => {
    const bootTaskId = "app:boot";
    loadingManager.startTask({
      id: bootTaskId,
      kind: "page",
      scope: "app:boot",
      title: "Sedang mempersiapkan pembelajaran Anda...",
      statusText: "Menginisialisasi aplikasi dan keamanan sesi...",
      mode: "determinate",
      progress: 8,
      blocking: false,
    });

    const retryDelaysMs = [0, 700];
    let lastTransientFailure = false;
    let lastErrorStatus: number | undefined;

    const fetchWithTimeout = async (
      url: string,
      timeoutMs: number,
      headers?: Record<string, string>
    ) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    for (let attempt = 0; attempt < retryDelaysMs.length; attempt += 1) {
      if (retryDelaysMs[attempt] > 0) {
        loadingManager.advanceTask(bootTaskId, {
          progress: 14,
          statusText: "Menghubungkan ulang ke server LMS...",
        });
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
      }
      if (!isActive()) return;

      try {
        loadingManager.advanceTask(bootTaskId, {
          progress: 18,
          statusText: "Menyiapkan kunci keamanan & konfigurasi...",
        });
        const transportKey = await getEphemeralClientTransportKey();
        loadingManager.advanceTask(bootTaskId, {
          progress: 28,
          statusText: "Memeriksa autentikasi & mengambil data LMS...",
        });
        const stateRes = await fetchWithTimeout(
          "/api/lms/state",
          14_000,
          transportKey ? { "X-LMS-Client-PK": transportKey.publicKeyB64 } : undefined
        );
        if (!isActive()) return;

        if (stateRes.status === 401) {
          loadingManager.dismissTask(bootTaskId);
          setSessionCheckError(null);
          setIsAuthenticated(false);
          currentUserRef.current = GUEST_USER;
          setCurrentUser(GUEST_USER);
          storeRef.current = EMPTY_SNAPSHOT;
          setStore(EMPTY_SNAPSHOT);
          return;
        }

        if (stateRes.ok) {
          const rawText = await readResponseTextWithRealProgress(
            stateRes,
            (loaded, total) => {
              if (!isActive()) return;
              if (total && total > 0) {
                const ratio = Math.min(1, loaded / total);
                const pct = Math.min(68, Math.round(30 + ratio * 38));
                loadingManager.advanceTask(bootTaskId, {
                  mode: "determinate",
                  progress: pct,
                  statusText: `Mengunduh data pelatihan (${pct}%)...`,
                });
              } else {
                loadingManager.advanceTask(bootTaskId, {
                  mode: "determinate",
                  progress: 48,
                  statusText: "Menerima data pelatihan dari server...",
                });
              }
            }
          ).catch(() => "");
          loadingManager.advanceTask(bootTaskId, {
            progress: 78,
            statusText: "Memproses data & memvalidasi hak akses...",
          });
          const stateJson = await decodeLmsStateResponse(
            rawText,
            transportKey?.privateKey ?? null
          ).catch(() => null);
          if (stateJson?.ok && stateJson.user && stateJson.snapshot) {
            lastRawStateTextRef.current = rawText;
            lastDecodedStateSigRef.current = JSON.stringify({
              user: stateJson.user,
              snapshot: stateJson.snapshot,
            });
            loadingManager.advanceTask(bootTaskId, {
              progress: 92,
              statusText: "Menyiapkan komponen antarmuka workspace...",
            });
            setSessionCheckError(null);
            setStorageError(null);
            currentUserRef.current = stateJson.user;
            setCurrentUser(stateJson.user);
            setIsAuthenticated(true);
            storeRef.current = stateJson.snapshot;
            setStore(stateJson.snapshot);
            loadingManager.completeTask(bootTaskId, "Workspace LMS siap digunakan");
            return;
          }
        } else {
          lastErrorStatus = stateRes.status;
        }

        lastTransientFailure = true;
      } catch {
        lastTransientFailure = true;
      }
    }

    if (!isActive()) return;

    // Fallback check against /api/auth/me so valid sessions are not misclassified as signed out when state loading fails
    if (lastTransientFailure) {
      try {
        loadingManager.advanceTask(bootTaskId, {
          progress: 72,
          statusText: "Memverifikasi status sesi dengan server...",
        });
        const meRes = await fetchWithTimeout("/api/auth/me", 8_000);
        if (!isActive()) return;
        if (meRes.status === 401) {
          loadingManager.dismissTask(bootTaskId);
          setSessionCheckError(null);
          setIsAuthenticated(false);
          return;
        }
        if (meRes.ok) {
          const meJson = (await meRes.json().catch(() => ({}))) as {
            ok?: boolean;
            user?: UserAccount;
            expiresAtUnix?: number;
            remainingSeconds?: number;
          };
          if (meJson.ok && meJson.user) {
            setSessionCheckError(null);
            currentUserRef.current = meJson.user;
            setCurrentUser(meJson.user);
            setIsAuthenticated(true);
            if (typeof meJson.expiresAtUnix === "number") {
              setSessionExpiresAtUnix(meJson.expiresAtUnix);
              setSessionRemainingSeconds(
                meJson.remainingSeconds ?? Math.max(0, meJson.expiresAtUnix - Math.floor(Date.now() / 1000))
              );
            }
            loadingManager.completeTask(bootTaskId, "Sesi diverifikasi");
            setStorageError(
              "Sesi aktif, namun data LMS sementara gagal dimuat dari server. Silakan muat ulang."
            );
            return;
          }
        } else {
          lastErrorStatus = meRes.status;
        }
      } catch {
        // Handled below via sessionCheckError
      }
      if (isActive()) {
        const msg =
          "Koneksi ke server sedang terganggu saat memverifikasi sesi Anda. Data tidak hilang — coba muat ulang.";
        setSessionCheckError(msg);
        loadingManager.failTask(bootTaskId, {
          message: msg,
          kind: classifyLoadingError(new Error(msg), lastErrorStatus).kind,
          allowRetry: true,
        });
      }
    }
  }, [decodeLmsStateResponse]);

  const hydrationSeqRef = useRef(0);
  const retrySessionHydration = useCallback(async () => {
    const seq = ++hydrationSeqRef.current;
    const isActive = () => hydrationSeqRef.current === seq;
    setSessionCheckError(null);
    setIsStoreHydrated(false);
    try {
      await runSessionHydration(isActive);
    } finally {
      if (isActive()) setIsStoreHydrated(true);
    }
  }, [runSessionHydration]);

  // Hydrate strictly from authenticated server session (never localStorage DB)
  useEffect(() => {
    const seq = ++hydrationSeqRef.current;
    const isActive = () => hydrationSeqRef.current === seq;
    clearLMSStoreFromStorage();

    (async () => {
      try {
        await runSessionHydration(isActive);
        if (isActive()) {
          const meQuick = await fetch("/api/auth/me", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
          }).catch(() => null);
          if (meQuick && meQuick.ok) {
            const meData = (await meQuick.json().catch(() => ({}))) as {
              ok?: boolean;
              expiresAtUnix?: number;
              remainingSeconds?: number;
            };
            if (isActive() && meData.ok && typeof meData.expiresAtUnix === "number") {
              setSessionExpiresAtUnix(meData.expiresAtUnix);
              setSessionRemainingSeconds(
                meData.remainingSeconds ??
                Math.max(0, meData.expiresAtUnix - Math.floor(Date.now() / 1000))
              );
            }
          }
        }
      } finally {
        if (isActive()) setIsStoreHydrated(true);
      }
    })();

    return () => {
      hydrationSeqRef.current += 1;
    };
  }, [runSessionHydration]);

  // Enforce 24-hour session timeout countdown in UI matching backend JWT/session expiration
  useEffect(() => {
    if (!isAuthenticated || !sessionExpiresAtUnix) {
      setSessionRemainingSeconds(null);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, sessionExpiresAtUnix - Math.floor(Date.now() / 1000));
      setSessionRemainingSeconds(rem);
      if (rem <= 300 && rem > 0 && warnedTwoMinuteRef.current !== sessionExpiresAtUnix) {
        warnedTwoMinuteRef.current = sessionExpiresAtUnix;
        notifyAction(
          "warning",
          "Sesi Anda akan berakhir dalam kurang dari 5 menit karena tidak ada aktivitas. Harap simpan pekerjaan Anda."
        );
      }
      if (rem === 0 && !expiredRedirectingRef.current) {
        expiredRedirectingRef.current = true;
        currentUserRef.current = GUEST_USER;
        setCurrentUser(GUEST_USER);
        setIsAuthenticated(false);
        setSessionExpiresAtUnix(null);
        storeRef.current = EMPTY_SNAPSHOT;
        setStore(EMPTY_SNAPSHOT);
        if (
          typeof window !== "undefined" &&
          !window.location.pathname.startsWith("/login")
        ) {
          const next = `${window.location.pathname}${window.location.search || ""}`;
          window.location.replace(
            `/login?reason=session_expired&next=${encodeURIComponent(next)}`
          );
        }
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isAuthenticated, sessionExpiresAtUnix, notifyAction]);

  // Sliding 24-hour inactivity timeout: real user activity triggers a silent ping (throttled every 5 min)
  useEffect(() => {
    if (!isAuthenticated || typeof window === "undefined") return;
    let lastActivityAt = Date.now();
    let lastPingSentAt = Date.now();
    let pingInFlight = false;

    const markActive = () => {
      lastActivityAt = Date.now();
    };
    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "scroll",
      "mousemove",
    ];
    for (const ev of events) {
      window.addEventListener(ev, markActive, { passive: true });
    }

    const sendActivityPing = async () => {
      if (pingInFlight) return;
      if (lastActivityAt <= lastPingSentAt) return;
      pingInFlight = true;
      const sentAt = Date.now();
      try {
        const res = await fetch("/api/auth/ping", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "x-lms-silent": "1" },
        });
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            expiresAtUnix?: number;
          };
          if (data.ok && typeof data.expiresAtUnix === "number") {
            setSessionExpiresAtUnix(data.expiresAtUnix);
            lastPingSentAt = sentAt;
          }
        }
      } catch {
        // Ignore transient network errors; next active check retries cleanly
      } finally {
        pingInFlight = false;
      }
    };

    const interval = window.setInterval(() => {
      if (Date.now() - lastPingSentAt >= 5 * 60 * 1000) {
        void sendActivityPing();
      }
    }, 60 * 1000);

    return () => {
      window.clearInterval(interval);
      for (const ev of events) {
        window.removeEventListener(ev, markActive);
      }
    };
  }, [isAuthenticated]);

  // Auto-recover when network comes back or user returns to the tab after a transient session check failure
  useEffect(() => {
    if (!sessionCheckError) return;
    const handleRecover = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void retrySessionHydration();
    };
    window.addEventListener("online", handleRecover);
    document.addEventListener("visibilitychange", handleRecover);
    return () => {
      window.removeEventListener("online", handleRecover);
      document.removeEventListener("visibilitychange", handleRecover);
    };
  }, [sessionCheckError, retrySessionHydration]);

  // Live background sync so Trainer / Admin views (Live Report, Detail Quiz, Evaluasi) update automatically without F5
  useEffect(() => {
    if (!isStoreHydrated || !isAuthenticated || sessionCheckError) return;
    const p = String(pathname || "");
    if (
      p.startsWith("/quiz/play") ||
      p.startsWith("/login")
    ) {
      return;
    }

    const isFastQuizRoute = p.startsWith("/quiz");
    const isLiveDashboardRoute =
      isFastQuizRoute ||
      p.startsWith("/modules") ||
      p.startsWith("/evaluations") ||
      p.startsWith("/reports") ||
      p.startsWith("/dashboard") ||
      p.startsWith("/enrollments");

    const isLite =
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("lms-lite");

    let lastSyncMs = Date.now();
    const triggerSilentSync = (minGapMs = 1500) => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      const now = Date.now();
      if (now - lastSyncMs < minGapMs) return;
      lastSyncMs = now;
      void refreshStateFromServer({ silent: true });
    };

    // Immediate silent check on route switch into quiz/report views
    if (isFastQuizRoute) {
      triggerSilentSync(400);
    }

    const onFocusOrVisible = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        triggerSilentSync(1200);
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    let timer: ReturnType<typeof setInterval> | null = null;
    if (isLiveDashboardRoute) {
      const intervalMs = isFastQuizRoute
        ? isLite
          ? 4000
          : 2500
        : isLite
          ? 9000
          : 6000;
      timer = setInterval(() => {
        triggerSilentSync(1000);
      }, intervalMs);
    }

    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      if (timer) clearInterval(timer);
    };
  }, [
    isStoreHydrated,
    isAuthenticated,
    sessionCheckError,
    pathname,
    refreshStateFromServer,
  ]);

  const executeServerActionDirect = useCallback(
    async <T = unknown>(
      action: string,
      payload: Record<string, unknown> = {}
    ): Promise<ActionResult<T>> => {
      pendingMutationsRef.current += 1;
      lastRawStateTextRef.current = "";

      const nonBlockingActions = new Set([
        "RECORD_MATERIAL_PROGRESS",
        "START_QUIZ_ATTEMPT",
        "SUBMIT_QUIZ_ATTEMPT",
        "RECORD_PROCTORING_VIOLATION",
      ]);
      const actionLabels: Record<string, string> = {
        ADD_USER: "Menambahkan akun pengguna...",
        IMPORT_USERS_BATCH: "Mengimpor akun peserta massal...",
        BULK_UPDATE_USER_STATUS: "Memperbarui status akun peserta...",
        DELETE_USER: "Menghapus akun pengguna...",
        BULK_DELETE_USERS: "Menghapus akun terpilih...",
        ANONYMIZE_USER_PDP: "Memproses anonimisasi data UU PDP...",
        ASSIGN_LEARNING_MODULES: "Menugaskan modul pembelajaran...",
        SUBMIT_FOR_APPROVAL: "Mengajukan persetujuan Head Admin...",
        START_APPROVAL_REVIEW: "Memulai review program...",
        DECIDE_APPROVAL: "Menyimpan keputusan persetujuan...",
        RESTORE_TO_DRAFT: "Mengembalikan status ke Draft...",
        DELETE_SUBMISSIONS_BULK: "Menghapus riwayat pengumpulan...",
        SUBMIT_QUIZ_ATTEMPT: "Mengirimkan jawaban & menghitung nilai...",
        RECORD_MATERIAL_PROGRESS: "Menyimpan progres belajar...",
      };
      const isBlocking = !nonBlockingActions.has(action);
      const taskId = loadingManager.startTask({
        kind: "action",
        scope: `action:${action}`,
        title: actionLabels[action] || "Menyimpan perubahan ke database...",
        statusText: "Mengirim data ke server LMS...",
        mode: "determinate",
        progress: 22,
        blocking: isBlocking,
      });

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => {
        controller.abort(
          new DOMException("Permintaan melebihi batas waktu (30 detik).", "AbortError")
        );
      }, 30_000);

      try {
        const res = await fetch("/api/lms/actions", {
          method: "POST",
          credentials: "same-origin",
          signal: controller.signal,
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ action, payload }),
        });
        loadingManager.advanceTask(taskId, {
          progress: 70,
          statusText: "Memproses respons & memvalidasi izin...",
        });
        if (res.status === 401 && isAuthenticated && !expiredRedirectingRef.current) {
          loadingManager.failTask(taskId, {
            message: "Sesi login telah berakhir. Mengarahkan ke halaman masuk...",
            kind: "unauthorized",
            allowRetry: false,
          });
          expiredRedirectingRef.current = true;
          currentUserRef.current = GUEST_USER;
          setCurrentUser(GUEST_USER);
          setIsAuthenticated(false);
          setSessionExpiresAtUnix(null);
          if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
            const next = `${window.location.pathname}${window.location.search || ""}`;
            window.location.replace(`/login?reason=session_expired&next=${encodeURIComponent(next)}`);
          }
          return { ok: false, error: "Sesi login telah berakhir. Silakan login kembali." };
        }
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          warnings?: string[];
          data?: T;
          user?: UserAccount;
          snapshot?: LMSStoreSnapshot;
          sessionInvalidated?: boolean;
        };
        if (!res.ok || !json.ok) {
          const errMsg = json.error || `Gagal menjalankan aksi ${action} (HTTP ${res.status}).`;
          loadingManager.failTask(taskId, {
            message: errMsg,
            kind: classifyLoadingError(new Error(errMsg), res.status).kind,
            allowRetry: false,
          });
          setTimeout(() => loadingManager.dismissTask(taskId), 2600);
          notifyAction("error", errMsg);
          await refreshStateFromServer();
          return { ok: false, error: errMsg };
        }
        if (json.sessionInvalidated) {
          loadingManager.completeTask(taskId, "Sesi diperbarui");
          expiredRedirectingRef.current = true;
          currentUserRef.current = GUEST_USER;
          setCurrentUser(GUEST_USER);
          setIsAuthenticated(false);
          setSessionExpiresAtUnix(null);
          setSessionRemainingSeconds(null);
          storeRef.current = EMPTY_SNAPSHOT;
          setStore(EMPTY_SNAPSHOT);
          if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
            window.location.replace("/login?reason=password_changed");
          }
          return { ok: true, warnings: json.warnings, data: json.data };
        }
        if (json.user) {
          currentUserRef.current = json.user;
          setCurrentUser(json.user);
          setIsAuthenticated(true);
        }
        if (json.snapshot) {
          lastRawStateTextRef.current = "";
          storeRef.current = json.snapshot;
          setStore(json.snapshot);
        }
        loadingManager.completeTask(taskId, "Perubahan tersimpan");
        return { ok: true, warnings: json.warnings, data: json.data };
      } catch (err) {
        const classified = classifyLoadingError(err);
        loadingManager.failTask(taskId, {
          message: classified.message,
          kind: classified.kind,
          allowRetry: false,
        });
        setTimeout(() => loadingManager.dismissTask(taskId), 3200);
        notifyAction("error", classified.message);
        return { ok: false, error: classified.message };
      } finally {
        clearTimeout(timeoutHandle);
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [isAuthenticated, notifyAction, refreshStateFromServer]
  );

  const enqueueServerAction = useCallback(
    (action: string, payload: Record<string, unknown> = {}) => {
      pendingMutationsRef.current += 1;
      lastRawStateTextRef.current = "";
      actionQueueRef.current = actionQueueRef.current.then(async () => {
        const taskId = loadingManager.startTask({
          kind: "action",
          scope: `action:${action}`,
          title: "Menyimpan Perubahan Data",
          statusText: "Menyinkronkan aksi ke server LMS...",
          mode: "determinate",
          progress: 24,
          blocking: false,
        });
        try {
          const res = await fetch("/api/lms/actions", {
            method: "POST",
            credentials: "same-origin",
            headers: withCsrfHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ action, payload }),
          });
          loadingManager.advanceTask(taskId, {
            progress: 72,
            statusText: "Memproses respons server...",
          });
          if (res.status === 401 && isAuthenticated && !expiredRedirectingRef.current) {
            loadingManager.failTask(taskId, {
              message: "Sesi login telah berakhir.",
              kind: "unauthorized",
              allowRetry: false,
            });
            expiredRedirectingRef.current = true;
            currentUserRef.current = GUEST_USER;
            setCurrentUser(GUEST_USER);
            setIsAuthenticated(false);
            setSessionExpiresAtUnix(null);
            if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
              const next = `${window.location.pathname}${window.location.search || ""}`;
              window.location.replace(`/login?reason=session_expired&next=${encodeURIComponent(next)}`);
            }
            return;
          }
          const json = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
            user?: UserAccount;
            snapshot?: LMSStoreSnapshot;
            sessionInvalidated?: boolean;
          };
          if (!res.ok || !json.ok) {
            const errMsg =
              json.error || `Perubahan ${action} ditolak oleh server dan dikembalikan.`;
            loadingManager.failTask(taskId, {
              message: errMsg,
              kind: classifyLoadingError(new Error(errMsg), res.status).kind,
              allowRetry: false,
            });
            setTimeout(() => loadingManager.dismissTask(taskId), 2600);
            notifyAction("error", errMsg);
            await refreshStateFromServer();
            return;
          }
          if (json.sessionInvalidated) {
            loadingManager.completeTask(taskId, "Sesi diperbarui");
            expiredRedirectingRef.current = true;
            currentUserRef.current = GUEST_USER;
            setCurrentUser(GUEST_USER);
            setIsAuthenticated(false);
            setSessionExpiresAtUnix(null);
            setSessionRemainingSeconds(null);
            storeRef.current = EMPTY_SNAPSHOT;
            setStore(EMPTY_SNAPSHOT);
            if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
              window.location.replace("/login?reason=password_changed");
            }
            return;
          }
          if (json.user) {
            currentUserRef.current = json.user;
            setCurrentUser(json.user);
          }
          if (json.snapshot) {
            lastRawStateTextRef.current = "";
            storeRef.current = json.snapshot;
            setStore(json.snapshot);
          }
          loadingManager.completeTask(taskId, "Perubahan tersimpan");
        } catch (err) {
          const classified = classifyLoadingError(err);
          loadingManager.failTask(taskId, {
            message: classified.message,
            kind: classified.kind,
            allowRetry: false,
          });
          setTimeout(() => loadingManager.dismissTask(taskId), 2600);
          notifyAction("warning", `Sinkronisasi ${action} ke server gagal, memuat ulang state.`);
          await refreshStateFromServer();
        } finally {
          pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
        }
      });
    },
    [isAuthenticated, notifyAction, refreshStateFromServer]
  );

  const can = useCallback(
    (permission: LMSPermission): boolean =>
      hasPermission(currentUser.role, permission),
    [currentUser.role]
  );

  const requirePermission = <T = unknown>(
    perm: LMSPermission,
    message: string
  ): ActionResult<T> | null => {
    if (!hasPermission(currentUserRef.current.role, perm)) {
      notifyAction("error", message);
      return { ok: false, error: message };
    }
    return null;
  };

  const requireAnyPermission = <T = unknown>(
    perms: LMSPermission[],
    message: string
  ): ActionResult<T> | null => {
    if (!perms.some((p) => hasPermission(currentUserRef.current.role, p))) {
      notifyAction("error", message);
      return { ok: false, error: message };
    }
    return null;
  };

  const withAudit = (
    snap: LMSStoreSnapshot,
    actionType: string,
    targetTable: string,
    oldObj: object,
    newObj: object,
    entityId?: string,
    reason?: string
  ): LMSStoreSnapshot => ({
    ...snap,
    auditLogs: appendAuditInSnapshot(
      snap,
      currentUserRef.current,
      actionType,
      targetTable,
      oldObj,
      newObj,
      entityId,
      reason
    ),
  });

  // ==================== AUTH ====================

  const loginWithRole = useCallback(
    async (
      role?: UserRole,
      email?: string,
      password?: string,
      rememberMe?: boolean,
      turnstileToken?: string
    ): Promise<ActionResult> => {
      const verifyCtrl = new AbortController();
      const verifyTimer = setTimeout(() => verifyCtrl.abort(), 15_000);
      try {
        const res = await fetch("/api/auth/verify", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          signal: verifyCtrl.signal,
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            ...(role ? { role } : {}),
            email: email || "",
            password: password || "",
            rememberMe: Boolean(rememberMe),
            ...(turnstileToken ? { turnstileToken } : {}),
          }),
        });
        clearTimeout(verifyTimer);

        const contentType = res.headers.get("content-type") || "";
        const json = contentType.includes("application/json")
          ? ((await res.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
            user?: UserAccount;
            expiresAtUnix?: number;
            expiresInSeconds?: number;
          })
          : {};
        if (!res.ok || !json.ok || !json.user) {
          if (res.status >= 500 || !contentType.includes("application/json")) {
            return {
              ok: false,
              error:
                json.error ||
                `Server error HTTP ${res.status}. Pastikan Environment Variables Supabase sudah dikonfigurasi pada server deploy.`,
            };
          }
          return { ok: false, error: json.error || "Email atau kata sandi salah." };
        }

        // Fast cookie roundtrip confirmation (< 50ms) so rejected cookies never cause an infinite /login redirect loop
        const meCtrl = new AbortController();
        const meTimer = setTimeout(() => meCtrl.abort(), 8_000);
        try {
          const meRes = await fetch("/api/auth/me", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal: meCtrl.signal,
          });
          if (meRes.status === 401) {
            return {
              ok: false,
              error:
                "Sesi login berhasil dibuat tetapi cookie ditolak oleh browser atau proxy domain. Pastikan membuka URL utama secara langsung (bukan iframe) dan periksa pengaturan HTTPS/Cookie browser.",
            };
          }
        } catch {
          // Non-fatal if /api/auth/me timed out; proceed with navigation hydration
        } finally {
          clearTimeout(meTimer);
        }

        clearLMSStoreFromStorage();
        expiredRedirectingRef.current = false;
        hydrationSeqRef.current += 1;
        setSessionCheckError(null);
        currentUserRef.current = json.user;
        setCurrentUser(json.user);
        setIsAuthenticated(true);
        if (typeof json.expiresAtUnix === "number") {
          setSessionExpiresAtUnix(json.expiresAtUnix);
          setSessionRemainingSeconds(
            json.expiresInSeconds ??
            Math.max(0, json.expiresAtUnix - Math.floor(Date.now() / 1000))
          );
        }
        setIsStoreHydrated(true);
        // Kick off state snapshot sync in background without blocking post-login redirect
        void refreshStateFromServer({ silent: true });
        return { ok: true, data: json.user };
      } catch (err) {
        clearTimeout(verifyTimer);
        const isAbort =
          err instanceof Error &&
          (err.name === "AbortError" || err.message.toLowerCase().includes("abort"));
        return {
          ok: false,
          error: isAbort
            ? "Waktu koneksi ke server habis (timeout). Silakan coba tekan Masuk sekali lagi."
            : "Server autentikasi tidak dapat dijangkau.",
        };
      }
    },
    [refreshStateFromServer]
  );

  const logout = useCallback(async () => {
    hydrationSeqRef.current += 1;
    const logoutId = loadingManager.startTask({
      kind: "action",
      scope: "auth:logout",
      title: "Mengakhiri sesi...",
      statusText: "Mencabut token autentikasi di server...",
      mode: "determinate",
      progress: 45,
      blocking: true,
    });
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders(),
      });
      loadingManager.completeTask(logoutId, "Sesi berakhir");
    } catch {
      loadingManager.dismissTask(logoutId);
    }
    loadingManager.clearAllTasks();
    clearLMSStoreFromStorage();
    setSessionCheckError(null);
    setSessionExpiresAtUnix(null);
    setSessionRemainingSeconds(null);
    currentUserRef.current = GUEST_USER;
    setCurrentUser(GUEST_USER);
    setIsAuthenticated(false);
    storeRef.current = EMPTY_SNAPSHOT;
    setStore(EMPTY_SNAPSHOT);
  }, []);

  const applyAuthenticatedUserAndSnapshot = useCallback(
    (params: {
      user: UserAccount;
      snapshot?: LMSStoreSnapshot;
      expiresAtUnix?: number;
    }) => {
      expiredRedirectingRef.current = false;
      currentUserRef.current = params.user;
      setCurrentUser(params.user);
      setIsAuthenticated(true);
      if (params.snapshot) {
        lastRawStateTextRef.current = "";
        storeRef.current = params.snapshot;
        setStore(params.snapshot);
      }
      if (typeof params.expiresAtUnix === "number") {
        setSessionExpiresAtUnix(params.expiresAtUnix);
        setSessionRemainingSeconds(
          Math.max(0, params.expiresAtUnix - Math.floor(Date.now() / 1000))
        );
      }
    },
    []
  );

  const updateOwnProfile = (patch: {
    fullName?: string;
    phoneNumber?: string;
    gender?: GenderType;
    companyId?: number;
    placementId?: number;
    jobPositionId?: number;
    jobLevelId?: number;
    division?: string;
    profilePhotoUrl?: string;
    password?: string;
  }): ActionResult => {
    const actor = currentUserRef.current;
    const nextName = patch.fullName?.trim() || actor.fullName;
    if (nextName.length < 2) return { ok: false, error: "Nama minimal 2 karakter." };
    const nextDivision =
      patch.division !== undefined ? patch.division.trim() || undefined : actor.division;
    const nextPhoto =
      patch.profilePhotoUrl !== undefined
        ? patch.profilePhotoUrl.trim() || undefined
        : actor.profilePhotoUrl;
    const updated: UserAccount = {
      ...actor,
      fullName: nextName,
      phoneNumber: patch.phoneNumber?.trim() ?? actor.phoneNumber,
      gender: patch.gender || actor.gender,
      companyId: patch.companyId ?? actor.companyId,
      placementId: patch.placementId ?? actor.placementId,
      jobPositionId: patch.jobPositionId ?? actor.jobPositionId,
      jobLevelId: patch.jobLevelId ?? actor.jobLevelId,
      division: nextDivision,
      profilePhotoUrl: nextPhoto,
    };
    currentUserRef.current = updated;
    setCurrentUser(updated);
    commitStore((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === actor.id ? updated : u)),
      enrollments: prev.enrollments.map((e) =>
        e.traineeId === actor.id
          ? {
            ...e,
            fullName: nextName,
            phoneNumber: updated.phoneNumber,
            gender: updated.gender,
            companyId: updated.companyId,
            placementId: updated.placementId,
            jobPositionId: updated.jobPositionId,
            jobLevelId: updated.jobLevelId,
          }
          : e
      ),
    }));
    enqueueServerAction("UPDATE_OWN_PROFILE", patch as Record<string, unknown>);
    return { ok: true, data: updated };
  };

  // ==================== MASTER DATA ====================

  const addMasterCompany = (code: string, name: string): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin kelola perusahaan ditolak.");
    if (denied) return denied;
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    if (!cleanCode || !cleanName) return { ok: false, error: "Kode & nama wajib diisi." };
    if (storeRef.current.companies.some((c) => c.companyCode.toUpperCase() === cleanCode)) {
      return { ok: false, error: `Kode perusahaan "${cleanCode}" sudah ada.` };
    }
    commitStore((prev) => {
      const id = nextNumericId(prev.companies);
      return withAudit(
        { ...prev, companies: [...prev.companies, { id, companyCode: cleanCode, companyName: cleanName, isActive: true }] },
        "ADD_MASTER_COMPANY",
        "master_companies",
        {},
        { id, cleanCode, cleanName }
      );
    });
    enqueueServerAction("ADD_COMPANY", { code: cleanCode, name: cleanName });
    return { ok: true };
  };

  const updateMasterCompany = (
    id: number,
    patch: { companyCode?: string; companyName?: string; isActive?: boolean }
  ): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    const existing = storeRef.current.companies.find((c) => c.id === id);
    if (!existing) return { ok: false, error: "Perusahaan tidak ditemukan." };
    const cleanCode =
      patch.companyCode !== undefined ? patch.companyCode.trim().toUpperCase() : existing.companyCode;
    const cleanName =
      patch.companyName !== undefined ? patch.companyName.trim() : existing.companyName;
    if (!cleanCode || !cleanName) return { ok: false, error: "Kode & nama perusahaan wajib diisi." };
    if (storeRef.current.companies.some((c) => c.id !== id && c.companyCode.toUpperCase() === cleanCode)) {
      return { ok: false, error: `Kode perusahaan "${cleanCode}" sudah digunakan.` };
    }
    const sanitizedPatch = { ...patch, companyCode: cleanCode, companyName: cleanName };
    commitStore((prev) => ({
      ...prev,
      companies: prev.companies.map((c) => (c.id === id ? { ...c, ...sanitizedPatch } : c)),
    }));
    enqueueServerAction("UPDATE_COMPANY", { id, patch: sanitizedPatch });
    return { ok: true };
  };

  const toggleMasterCompanyStatus = (id: number): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      companies: prev.companies.map((c) => (c.id === id ? { ...c, isActive: !c.isActive } : c)),
    }));
    enqueueServerAction("TOGGLE_COMPANY_STATUS", { id });
    return { ok: true };
  };

  const addMasterPlacement = (name: string, region: string): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    if (!name.trim() || !region.trim()) return { ok: false, error: "Nama & wilayah wajib diisi." };
    commitStore((prev) => ({
      ...prev,
      placements: [...prev.placements, { id: nextNumericId(prev.placements), placementName: name.trim(), region: region.trim(), isActive: true }],
    }));
    enqueueServerAction("ADD_PLACEMENT", { name, region });
    return { ok: true };
  };

  const updateMasterPlacement = (
    id: number,
    patch: { placementName?: string; region?: string; isActive?: boolean }
  ): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      placements: prev.placements.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
    enqueueServerAction("UPDATE_PLACEMENT", { id, patch });
    return { ok: true };
  };

  const toggleMasterPlacementStatus = (id: number): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      placements: prev.placements.map((p) => (p.id === id ? { ...p, isActive: !p.isActive } : p)),
    }));
    enqueueServerAction("TOGGLE_PLACEMENT_STATUS", { id });
    return { ok: true };
  };

  const addMasterJobPosition = (name: string, department: string): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    if (!name.trim() || !department.trim()) return { ok: false, error: "Nama jabatan & department wajib diisi." };
    commitStore((prev) => ({
      ...prev,
      jobPositions: [...prev.jobPositions, { id: nextNumericId(prev.jobPositions), positionName: name.trim(), department: department.trim(), isActive: true }],
    }));
    enqueueServerAction("ADD_POSITION", { name, department });
    return { ok: true };
  };

  const updateMasterJobPosition = (
    id: number,
    patch: { positionName?: string; department?: string; isActive?: boolean }
  ): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      jobPositions: prev.jobPositions.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
    enqueueServerAction("UPDATE_POSITION", { id, patch });
    return { ok: true };
  };

  const toggleMasterJobPositionStatus = (id: number): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      jobPositions: prev.jobPositions.map((p) => (p.id === id ? { ...p, isActive: !p.isActive } : p)),
    }));
    enqueueServerAction("TOGGLE_POSITION_STATUS", { id });
    return { ok: true };
  };

  const addMasterJobLevel = (name: string, rank: number): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    if (!name.trim() || rank < 1) return { ok: false, error: "Nama level & rank >= 1 wajib valid." };
    commitStore((prev) => ({
      ...prev,
      jobLevels: [...prev.jobLevels, { id: nextNumericId(prev.jobLevels), levelName: name.trim(), levelRank: rank, isActive: true }],
    }));
    enqueueServerAction("ADD_LEVEL", { name, rank });
    return { ok: true };
  };

  const updateMasterJobLevel = (
    id: number,
    patch: { levelName?: string; levelRank?: number; isActive?: boolean }
  ): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      jobLevels: prev.jobLevels.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));
    enqueueServerAction("UPDATE_LEVEL", { id, patch });
    return { ok: true };
  };

  const toggleMasterJobLevelStatus = (id: number): ActionResult => {
    const denied = requirePermission("manage_master_data", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      jobLevels: prev.jobLevels.map((l) => (l.id === id ? { ...l, isActive: !l.isActive } : l)),
    }));
    enqueueServerAction("TOGGLE_LEVEL_STATUS", { id });
    return { ok: true };
  };

  const addMasterTrainingName = (
    code: string,
    title: string,
    method: TrainingMethod
  ): ActionResult<MasterTrainingName> => {
    const denied = requireAnyPermission<MasterTrainingName>(
      ["manage_master_data", "manage_training_programs"],
      "Anda tidak memiliki izin menambah Master Program Pelatihan."
    );
    if (denied) return denied;
    const cleanCode = code.trim().toUpperCase();
    const cleanTitle = title.trim();
    if (!cleanCode || !cleanTitle) return { ok: false, error: "Kode dan judul program wajib diisi." };
    if (storeRef.current.trainingNames.some((t) => t.trainingCode.toUpperCase() === cleanCode)) {
      return { ok: false, error: `Kode program "${cleanCode}" sudah terdaftar.` };
    }
    let created!: MasterTrainingName;
    commitStore((prev) => {
      created = { id: nextNumericId(prev.trainingNames), trainingCode: cleanCode, trainingTitle: cleanTitle, defaultMethod: method, isActive: true };
      return { ...prev, trainingNames: [...prev.trainingNames, created] };
    });
    enqueueServerAction("ADD_TRAINING_NAME", { code: cleanCode, title: cleanTitle, method });
    return { ok: true, data: created };
  };

  const updateMasterTrainingName = (
    id: number,
    patch: {
      trainingCode?: string;
      trainingTitle?: string;
      defaultMethod?: TrainingMethod;
      isActive?: boolean;
    }
  ): ActionResult => {
    const denied = requireAnyPermission(
      ["manage_master_data", "manage_training_programs"],
      "Izin ditolak."
    );
    if (denied) return denied;
    const existing = storeRef.current.trainingNames.find((t) => t.id === id);
    if (!existing) return { ok: false, error: "Program pelatihan tidak ditemukan." };
    const cleanCode =
      patch.trainingCode !== undefined ? patch.trainingCode.trim().toUpperCase() : existing.trainingCode;
    const cleanTitle =
      patch.trainingTitle !== undefined ? patch.trainingTitle.trim() : existing.trainingTitle;
    if (!cleanCode || !cleanTitle) return { ok: false, error: "Kode dan judul program wajib diisi." };
    if (storeRef.current.trainingNames.some((t) => t.id !== id && t.trainingCode.toUpperCase() === cleanCode)) {
      return { ok: false, error: `Kode program "${cleanCode}" sudah digunakan.` };
    }
    const sanitizedPatch = { ...patch, trainingCode: cleanCode, trainingTitle: cleanTitle };
    commitStore((prev) => ({
      ...prev,
      trainingNames: prev.trainingNames.map((t) => (t.id === id ? { ...t, ...sanitizedPatch } : t)),
    }));
    enqueueServerAction("UPDATE_TRAINING_NAME", { id, patch: sanitizedPatch });
    return { ok: true };
  };

  const toggleMasterTrainingNameStatus = (id: number): ActionResult => {
    const denied = requireAnyPermission(
      ["manage_master_data", "manage_training_programs"],
      "Izin ditolak."
    );
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      trainingNames: prev.trainingNames.map((t) => (t.id === id ? { ...t, isActive: !t.isActive } : t)),
    }));
    enqueueServerAction("TOGGLE_TRAINING_NAME_STATUS", { id });
    return { ok: true };
  };

  const deleteMasterItem = useCallback(
    async (
      category: MasterCategoryKey,
      id: number,
      reassignToId?: number
    ): Promise<ActionResult<{ deletedCount: number; reassignedCount?: number }>> => {
      const denied = requirePermission<{ deletedCount: number; reassignedCount?: number }>(
        "delete_master_data",
        "Hanya Kepala Admin yang berwenang menghapus permanen Master Data."
      );
      if (denied) return denied;
      return executeServerActionDirect<{ deletedCount: number; reassignedCount?: number }>(
        "DELETE_MASTER_ITEM",
        { category, id, reassignToId }
      );
    },
    [executeServerActionDirect]
  );

  const bulkDeleteMasterItems = useCallback(
    async (
      category: MasterCategoryKey,
      ids: number[],
      reassignToId?: number
    ): Promise<ActionResult<{ deletedCount: number; reassignedCount?: number }>> => {
      const denied = requirePermission<{ deletedCount: number; reassignedCount?: number }>(
        "delete_master_data",
        "Hanya Kepala Admin yang berwenang menghapus permanen Master Data secara massal."
      );
      if (denied) return denied;
      return executeServerActionDirect<{ deletedCount: number; reassignedCount?: number }>(
        "BULK_DELETE_MASTER_ITEMS",
        { category, ids, reassignToId }
      );
    },
    [executeServerActionDirect]
  );

  const bulkToggleMasterStatus = useCallback(
    async (
      category: MasterCategoryKey,
      ids: number[],
      isActive: boolean
    ): Promise<ActionResult<{ updatedCount: number; totalSelected?: number }>> => {
      const denied =
        category === "programs"
          ? requireAnyPermission<{ updatedCount: number; totalSelected?: number }>(
            ["manage_master_data", "manage_training_programs"],
            "Izin mengubah status Master Data ditolak."
          )
          : requirePermission<{ updatedCount: number; totalSelected?: number }>(
            "manage_master_data",
            "Izin mengubah status Master Data ditolak."
          );
      if (denied) return denied;
      return executeServerActionDirect<{ updatedCount: number; totalSelected?: number }>(
        "BULK_TOGGLE_MASTER_STATUS",
        { category, ids, isActive }
      );
    },
    [executeServerActionDirect]
  );

  const importMasterBatch = useCallback(
    async (
      category: MasterCategoryKey,
      rows: BulkMasterImportRowInput[]
    ): Promise<ActionResult<{ importedCount: number; skippedCount: number }>> => {
      const denied =
        category === "programs"
          ? requireAnyPermission<{ importedCount: number; skippedCount: number }>(
            ["manage_master_data", "manage_training_programs"],
            "Izin mengimpor Master Data ditolak."
          )
          : requirePermission<{ importedCount: number; skippedCount: number }>(
            "manage_master_data",
            "Izin mengimpor Master Data ditolak."
          );
      if (denied) return denied;
      return executeServerActionDirect<{ importedCount: number; skippedCount: number }>(
        "IMPORT_MASTER_BATCH",
        { category, rows }
      );
    },
    [executeServerActionDirect]
  );

  // ==================== USERS ====================

  const addUserAccount = (user: Omit<UserAccount, "id" | "createdAt">): ActionResult => {
    const denied = requirePermission("manage_users", "Izin menambah user ditolak.");
    if (denied) return denied;
    if (user.role === "kepala_admin" && !hasPermission(currentUserRef.current.role, "manage_kepala_admin_users")) {
      return { ok: false, error: "Hanya Kepala Admin dapat membuat akun Kepala Admin." };
    }
    const cleanEmail = user.email.trim().toLowerCase();
    if (storeRef.current.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return { ok: false, error: `Email "${cleanEmail}" sudah terdaftar.` };
    }
    const cleanUser: UserAccount = {
      ...user,
      id: `u-${Date.now()}`,
      email: cleanEmail,
      createdAt: formatDateTimeNow().slice(0, 10),
    };
    delete cleanUser.password;
    commitStore((prev) => ({ ...prev, users: [...prev.users, cleanUser] }));
    enqueueServerAction("ADD_USER", { user });
    return { ok: true, data: cleanUser };
  };

  const addUserWithAssignment = useCallback<LMSContextType["addUserWithAssignment"]>(
    async ({ user, initialLearningAssignment }) => {
      const denied = requirePermission<{
        user: UserAccount;
        initialAssignments?: LearningAssignmentRecord[];
        emailInvite?: { sent: boolean; provider: string };
        generatedCredentials?: {
          username?: string;
          email: string;
          temporaryPassword: string;
          isAutoGeneratedPassword: boolean;
        };
      }>("manage_users", "Izin menambah akun pengguna ditolak.");
      if (denied) return denied;
      return executeServerActionDirect("ADD_USER", {
        user,
        initialLearningAssignment,
      });
    },
    [executeServerActionDirect]
  );

  const assignLearningModules = useCallback<LMSContextType["assignLearningModules"]>(
    async ({ userId, assignment }) => {
      const denied = requireAnyPermission<{ assignedCount: number }>(
        ["manage_enrollments", "manage_users"],
        "Izin menugaskan modul ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect("ASSIGN_LEARNING_MODULES", {
        userId,
        assignment,
      });
    },
    [executeServerActionDirect]
  );

  const anonymizeUserPdp = useCallback<LMSContextType["anonymizeUserPdp"]>(
    async (userId, reason) => {
      const denied = requirePermission<{ userId: string; anonymizedAt: string }>(
        "manage_pdp_privacy",
        "Anda tidak memiliki izin mengelola anonimisasi data UU PDP."
      );
      if (denied) return denied;
      return executeServerActionDirect("ANONYMIZE_USER_PDP", { userId, reason });
    },
    [executeServerActionDirect]
  );

  const updateUserAccount = (
    userId: string,
    patch: Partial<Omit<UserAccount, "id" | "createdAt">>
  ): ActionResult => {
    const denied = requirePermission("manage_users", "Izin mengubah akun ditolak.");
    if (denied) return denied;
    const target = storeRef.current.users.find((u) => u.id === userId);
    if (!target) return { ok: false, error: "Akun tidak ditemukan." };
    if (target.role === "kepala_admin" && !hasPermission(currentUserRef.current.role, "manage_kepala_admin_users")) {
      return { ok: false, error: "Hanya Kepala Admin dapat mengubah akun Kepala Admin." };
    }
    if (patch.role && currentUserRef.current.role === "admin" && patch.role !== target.role) {
      return { ok: false, error: "Admin Operasional tidak berwenang mengubah role pengguna." };
    }
    commitStore((prev) => ({
      ...prev,
      users: prev.users.map((u) => {
        if (u.id !== userId) return u;
        const merged = { ...u, ...patch };
        delete merged.password;
        return merged;
      }),
    }));
    enqueueServerAction("UPDATE_USER", { userId, patch });
    return { ok: true };
  };

  const updateUserAccountDirect = useCallback<LMSContextType["updateUserAccountDirect"]>(
    async (userId, patch) => {
      const denied = requirePermission<UserAccount>(
        "manage_users",
        "Izin mengubah akun ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect<UserAccount>("UPDATE_USER", {
        userId,
        patch,
      });
    },
    [executeServerActionDirect]
  );

  const toggleUserStatus = (userId: string): ActionResult => {
    const denied = requirePermission("manage_users", "Izin ditolak.");
    if (denied) return denied;
    if (userId === currentUserRef.current.id) {
      return { ok: false, error: "Tidak dapat menonaktifkan akun sendiri." };
    }
    const target = storeRef.current.users.find((u) => u.id === userId);
    if (target?.role === "kepala_admin" && !hasPermission(currentUserRef.current.role, "manage_kepala_admin_users")) {
      return { ok: false, error: "Hanya Kepala Admin dapat menonaktifkan Kepala Admin." };
    }
    commitStore((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === userId ? { ...u, isActive: !u.isActive } : u)),
    }));
    enqueueServerAction("TOGGLE_USER_STATUS", { userId });
    return { ok: true };
  };

  const toggleUserStatusDirect = useCallback<LMSContextType["toggleUserStatusDirect"]>(
    async (userId) => {
      const denied = requirePermission<UserAccount>("manage_users", "Izin ditolak.");
      if (denied) return denied;
      return executeServerActionDirect<UserAccount>("TOGGLE_USER_STATUS", {
        userId,
      });
    },
    [executeServerActionDirect]
  );

  const importUsersBatch = useCallback(
    async (
      rows: BulkUserImportRowInput[]
    ): Promise<
      ActionResult<{
        importedCount: number;
        skippedCount: number;
        users: UserAccount[];
        generatedCredentials?: Array<{
          userId: string;
          fullName: string;
          username: string;
          email: string;
          temporaryPassword: string;
          role: UserRole;
          isActive: boolean;
        }>;
      }>
    > => {
      const denied = requirePermission<{
        importedCount: number;
        skippedCount: number;
        users: UserAccount[];
        generatedCredentials?: Array<{
          userId: string;
          fullName: string;
          username: string;
          email: string;
          temporaryPassword: string;
          role: UserRole;
          isActive: boolean;
        }>;
      }>(
        "manage_users",
        "Izin mengimpor akun pengguna ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect(
        "IMPORT_USERS_BATCH",
        { rows }
      );
    },
    [executeServerActionDirect]
  );

  const bulkUpdateUserStatus = useCallback(
    async (
      userIds: string[],
      isActive: boolean
    ): Promise<ActionResult<{ updatedCount: number; skippedCount: number }>> => {
      const denied = requirePermission<{ updatedCount: number; skippedCount: number }>(
        "manage_users",
        "Izin mengubah status akun pengguna ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect<{ updatedCount: number; skippedCount: number }>(
        "BULK_UPDATE_USER_STATUS",
        { userIds, isActive }
      );
    },
    [executeServerActionDirect]
  );

  const deleteUserAccount = useCallback(
    async (
      userId: string
    ): Promise<ActionResult<{ deletedCount: number; removedEnrollments?: number }>> => {
      const denied = requirePermission<{ deletedCount: number; removedEnrollments?: number }>(
        "manage_users",
        "Izin menghapus akun pengguna ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect<{ deletedCount: number; removedEnrollments?: number }>(
        "DELETE_USER",
        { userId }
      );
    },
    [executeServerActionDirect]
  );

  const bulkDeleteUsers = useCallback(
    async (
      userIds: string[]
    ): Promise<ActionResult<{ deletedCount: number; removedEnrollments?: number }>> => {
      const denied = requirePermission<{ deletedCount: number; removedEnrollments?: number }>(
        "manage_users",
        "Izin menghapus akun pengguna secara massal ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect<{ deletedCount: number; removedEnrollments?: number }>(
        "BULK_DELETE_USERS",
        { userIds }
      );
    },
    [executeServerActionDirect]
  );

  // ==================== MODULES & MATERIALS ====================

  const addModule = (
    mod: Omit<ModuleItem, "id" | "totalMaterials" | "createdAt">
  ): ActionResult<ModuleItem> => {
    const denied = requirePermission<ModuleItem>("manage_module", "Izin membuat modul ditolak.");
    if (denied) return denied;
    const cleanCode = mod.moduleCode.trim().toUpperCase();
    const cleanTitle = mod.moduleTitle.trim();
    if (!cleanCode || !cleanTitle) return { ok: false, error: "Kode & judul modul wajib diisi." };
    if (storeRef.current.modules.some((m) => m.moduleCode.toUpperCase() === cleanCode)) {
      return { ok: false, error: `Kode modul "${cleanCode}" sudah terdaftar.` };
    }
    let created!: ModuleItem;
    commitStore((prev) => {
      const id = nextNumericId(prev.modules);
      created = {
        ...mod,
        id,
        moduleCode: cleanCode,
        moduleTitle: cleanTitle,
        version: 1,
        ownerTrainerId: mod.ownerTrainerId || currentUserRef.current.id,
        totalMaterials: 0,
        createdBy: mod.createdBy || currentUserRef.current.id,
        createdAt: formatDateTimeNow().slice(0, 10),
      };
      return {
        ...prev,
        modules: [...prev.modules, created],
        moduleEnabledCategories: { ...prev.moduleEnabledCategories, [id]: [] },
        moduleWeights: { ...prev.moduleWeights, [id]: { ...DEFAULT_ZERO_WEIGHTS } },
        moduleWeightModes: { ...prev.moduleWeightModes, [id]: { ...DEFAULT_MODULE_WEIGHT_CONFIG } },
      };
    });
    enqueueServerAction("ADD_MODULE", {
      module: {
        ...mod,
        moduleCode: cleanCode,
        moduleTitle: cleanTitle,
        ownerTrainerId: created.ownerTrainerId,
        createdBy: created.createdBy,
      },
    });
    return { ok: true, data: created };
  };

  const updateModule = (id: number, mod: Partial<ModuleItem>): ActionResult => {
    const denied = requirePermission("manage_module", "Izin mengedit modul ditolak.");
    if (denied) return denied;
    const existing = storeRef.current.modules.find((m) => m.id === id);
    if (!existing) return { ok: false, error: "Modul tidak ditemukan." };
    commitStore((prev) => ({
      ...prev,
      modules: prev.modules.map((m) => (m.id === id ? { ...m, ...mod } : m)),
    }));
    enqueueServerAction("UPDATE_MODULE", { id, patch: mod });
    return { ok: true };
  };

  const deleteModule = (id: number): ActionResult => {
    const denied = requirePermission("archive_module", "Izin menghapus modul ditolak.");
    if (denied) return denied;
    const linkedEnr = storeRef.current.enrollments.filter((e) => e.moduleId === id).length;
    const linkedSch = storeRef.current.schedules.filter((s) => s.moduleId === id).length;
    if (linkedEnr > 0 || linkedSch > 0) {
      return {
        ok: false,
        error: `Modul memiliki ${linkedEnr} enrollment & ${linkedSch} jadwal. Gunakan status Archived.`,
      };
    }
    commitStore((prev) => ({
      ...prev,
      modules: prev.modules.filter((m) => m.id !== id),
      materials: prev.materials.filter((mat) => mat.moduleId !== id),
    }));
    enqueueServerAction("DELETE_MODULE", { id });
    return { ok: true };
  };

  const verifyModule = (
    id: number,
    status: ApprovalStatus,
    rejectionReason?: string
  ): ActionResult => {
    if (status === "Approved" || status === "Rejected" || status === "Revision Required" || status === "Under Review") {
      const denied = requirePermission(
        "approve_module",
        "Hanya Kepala Admin berwenang memutuskan persetujuan modul."
      );
      if (denied) return denied;
    } else {
      const denied = requirePermission("manage_module", "Izin mengubah status modul ditolak.");
      if (denied) return denied;
    }
    if ((status === "Rejected" || status === "Revision Required") && !rejectionReason?.trim()) {
      return { ok: false, error: "Alasan penolakan atau catatan revisi wajib diisi." };
    }
    commitStore((prev) => ({
      ...prev,
      modules: prev.modules.map((m) =>
        m.id === id
          ? {
            ...m,
            verificationStatus: status,
            verifiedBy:
              status === "Approved" || status === "Rejected" || status === "Revision Required"
                ? currentUserRef.current.id
                : m.verifiedBy,
            verifiedAt:
              status === "Approved" || status === "Rejected" || status === "Revision Required"
                ? formatDateTimeNow().slice(0, 10)
                : m.verifiedAt,
            rejectionReason:
              status === "Rejected" || status === "Revision Required"
                ? rejectionReason?.trim()
                : undefined,
          }
          : m
      ),
    }));
    enqueueServerAction("VERIFY_MODULE", { id, status, rejectionReason });
    return { ok: true };
  };

  const refreshServerNotifications = useCallback(async () => {
    if (!isAuthenticated) {
      setServerNotifications([]);
      return;
    }
    try {
      const res = await fetch("/api/notifications", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        notifications?: PersistentNotification[];
      };
      if (json.ok && Array.isArray(json.notifications)) {
        setServerNotifications(json.notifications);
      }
    } catch {
      // Non-fatal notification sync
    }
  }, [isAuthenticated]);

  const markServerNotificationsRead = useCallback(async (ids: string[] | "all") => {
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(ids === "all" ? { all: true } : { ids }),
      });
      if (!res.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        notifications?: PersistentNotification[];
      };
      if (json.ok && Array.isArray(json.notifications)) {
        setServerNotifications(json.notifications);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    if (!isStoreHydrated || !isAuthenticated) {
      setServerNotifications([]);
      return;
    }
    void refreshServerNotifications();
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void refreshServerNotifications();
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [isStoreHydrated, isAuthenticated, refreshServerNotifications]);

  const callApprovalEndpoint = useCallback(
    async (payload: Record<string, unknown>): Promise<ActionResult> => {
      try {
        const res = await fetch("/api/approval", {
          method: "POST",
          credentials: "same-origin",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          snapshot?: LMSStoreSnapshot;
        };
        if (!res.ok || !json.ok) {
          return { ok: false, error: json.error || `Gagal memproses approval (HTTP ${res.status}).` };
        }
        if (json.snapshot) {
          storeRef.current = json.snapshot;
          setStore(json.snapshot);
        } else {
          await refreshStateFromServer({ silent: true });
        }
        void refreshServerNotifications();
        return { ok: true };
      } catch {
        return { ok: false, error: "Koneksi gagal saat memproses persetujuan." };
      }
    },
    [refreshServerNotifications, refreshStateFromServer]
  );

  const submitForApproval: LMSContextType["submitForApproval"] = useCallback(
    async ({ entityType, entityId, notes }) => {
      if (entityType === "library") {
        return callApprovalEndpoint({ operation: "submit", entityType, entityId, notes });
      }
      const res = await executeServerActionDirect("SUBMIT_FOR_APPROVAL", {
        entityType,
        entityId: String(entityId),
        notes,
      });
      if (res.ok) void refreshServerNotifications();
      return res;
    },
    [callApprovalEndpoint, executeServerActionDirect, refreshServerNotifications]
  );

  const startApprovalReview: LMSContextType["startApprovalReview"] = useCallback(
    async ({ entityType, entityId, notes }) => {
      if (entityType === "library") {
        return callApprovalEndpoint({ operation: "start_review", entityType, entityId, notes });
      }
      const res = await executeServerActionDirect("START_APPROVAL_REVIEW", {
        entityType,
        entityId: String(entityId),
        notes,
      });
      if (res.ok) void refreshServerNotifications();
      return res;
    },
    [callApprovalEndpoint, executeServerActionDirect, refreshServerNotifications]
  );

  const decideApproval: LMSContextType["decideApproval"] = useCallback(
    async ({ entityType, entityId, toStatus, reason, notes }) => {
      if (entityType === "library") {
        return callApprovalEndpoint({
          operation: "decide",
          entityType,
          entityId,
          toStatus,
          reason,
          notes,
        });
      }
      const res = await executeServerActionDirect("DECIDE_APPROVAL", {
        entityType,
        entityId: String(entityId),
        toStatus,
        reason,
        notes,
      });
      if (res.ok) void refreshServerNotifications();
      return res;
    },
    [callApprovalEndpoint, executeServerActionDirect, refreshServerNotifications]
  );

  const restoreToDraft: LMSContextType["restoreToDraft"] = useCallback(
    async ({ entityType, entityId }) => {
      if (entityType === "library") {
        return callApprovalEndpoint({ operation: "restore_draft", entityType, entityId });
      }
      const res = await executeServerActionDirect("RESTORE_TO_DRAFT", {
        entityType,
        entityId: String(entityId),
      });
      if (res.ok) void refreshServerNotifications();
      return res;
    },
    [callApprovalEndpoint, executeServerActionDirect, refreshServerNotifications]
  );

  const addMaterial = (
    mat: Omit<ModuleMaterial, "id">,
    schedule?: SyllabusSchedulePayload
  ): ActionResult<ModuleMaterial> => {
    const denied = requirePermission<ModuleMaterial>("manage_module", "Izin ditolak.");
    if (denied) return denied;
    if (!mat.materialTitle.trim()) return { ok: false, error: "Judul materi wajib diisi." };
    if (mat.contentUrl?.trim()) {
      const urlCheck = validateSafeUrl(mat.contentUrl);
      if (!urlCheck.ok) return { ok: false, error: urlCheck.error };
    }
    let created!: ModuleMaterial;
    commitStore((prev) => {
      created = {
        ...mat,
        id: nextNumericId(prev.materials),
        ...(schedule && schedule.enabled !== false && schedule.startDate && schedule.startTime
          ? {
            scheduleDate: schedule.startDate,
            scheduleStartTime: schedule.startTime,
            scheduleEndTime: schedule.endTime,
          }
          : {}),
      };
      const nextMats = [...prev.materials, created];
      return {
        ...prev,
        materials: nextMats,
        modules: prev.modules.map((m) =>
          m.id === mat.moduleId
            ? { ...m, totalMaterials: nextMats.filter((x) => x.moduleId === m.id).length }
            : m
        ),
      };
    });
    enqueueServerAction("ADD_MATERIAL", { material: mat, ...(schedule ? { schedule } : {}) });
    return { ok: true, data: created };
  };

  const updateMaterial = (id: number, patch: Partial<ModuleMaterial>): ActionResult => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    if (patch.contentUrl?.trim()) {
      const urlCheck = validateSafeUrl(patch.contentUrl);
      if (!urlCheck.ok) return { ok: false, error: urlCheck.error };
    }
    commitStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
    enqueueServerAction("UPDATE_MATERIAL", { id, patch });
    return { ok: true };
  };

  const deleteMaterial = (id: number): ActionResult => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => {
      const target = prev.materials.find((m) => m.id === id);
      const nextMats = prev.materials.filter((m) => m.id !== id);
      return {
        ...prev,
        materials: nextMats,
        modules: target
          ? prev.modules.map((m) =>
            m.id === target.moduleId
              ? { ...m, totalMaterials: nextMats.filter((x) => x.moduleId === m.id).length }
              : m
          )
          : prev.modules,
      };
    });
    enqueueServerAction("DELETE_MATERIAL", { id });
    return { ok: true };
  };

  const reorderMaterials = (
    moduleId: number,
    orderedMaterialIds: number[]
  ): ActionResult => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    const rank = new Map(orderedMaterialIds.map((id, i) => [id, i + 1]));
    commitStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.moduleId === moduleId && rank.has(m.id) ? { ...m, sequenceOrder: rank.get(m.id)! } : m
      ),
    }));
    enqueueServerAction("REORDER_MATERIALS", { moduleId, orderedMaterialIds });
    return { ok: true };
  };

  const insertQuizAsMaterial: LMSContextType["insertQuizAsMaterial"] = (
    moduleId,
    quizData,
    schedule
  ) => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    const qId = quizData.quizId ?? moduleId;
    commitStore((prev) => {
      const newMat: ModuleMaterial = {
        id: nextNumericId(prev.materials),
        moduleId,
        materialTitle: quizData.title,
        contentType: "Quiz",
        contentUrl: `/quiz/${encodeURIComponent(String(qId))}?moduleId=${moduleId}`,
        sequenceOrder: quizData.sequenceOrder,
        estimatedMinutes: quizData.durationMinutes,
        isMandatory: true,
        quizId: qId,
        quizLockType: quizData.quizLockType || "none",
        quizIsManuallyUnlocked: Boolean(quizData.quizIsManuallyUnlocked),
        requiredMaterialTitle: quizData.requiredMaterialTitle,
        zoomMeetingTitle: quizData.zoomMeetingTitle,
        ...(schedule && schedule.enabled !== false && schedule.startDate && schedule.startTime
          ? {
            scheduleDate: schedule.startDate,
            scheduleStartTime: schedule.startTime,
            scheduleEndTime: schedule.endTime,
          }
          : {}),
      };
      return { ...prev, materials: [...prev.materials, newMat] };
    });
    enqueueServerAction("INSERT_QUIZ_AS_MATERIAL", {
      moduleId,
      quizData,
      ...(schedule ? { schedule } : {}),
    });
    return { ok: true };
  };

  const toggleMaterialQuizLock = (materialId: number): ActionResult => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === materialId ? { ...m, quizIsManuallyUnlocked: !m.quizIsManuallyUnlocked } : m
      ),
    }));
    enqueueServerAction("TOGGLE_MATERIAL_QUIZ_LOCK", { materialId });
    return { ok: true };
  };

  const insertExamAsMaterial: LMSContextType["insertExamAsMaterial"] = (
    moduleId,
    examData,
    schedule
  ) => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => {
      const id = nextNumericId(prev.materials);
      const maxSeq = prev.materials
        .filter((m) => m.moduleId === moduleId)
        .reduce((mx, m) => Math.max(mx, m.sequenceOrder), 0);
      const created: ModuleMaterial = {
        id,
        moduleId,
        materialTitle: examData.title,
        contentType: "Exam",
        contentUrl: `/quiz/${encodeURIComponent(examData.examId || `exam-${moduleId}-${id}`)}?moduleId=${moduleId}`,
        sequenceOrder: maxSeq + 1,
        estimatedMinutes: examData.durationMinutes,
        isMandatory: true,
        isExam: true,
        quizId: examData.examId || `exam-${moduleId}-${id}`,
        passingGrade: examData.passingGrade,
        requiresAllPriorCompleted: examData.requiresAllPriorCompleted !== false,
        examGatingMode: examData.examGatingMode || "all",
        requiredCheckpointOrder: examData.requiredCheckpointOrder,
        requiredCheckpointTitle: examData.requiredCheckpointTitle,
        ...(schedule && schedule.enabled !== false && schedule.startDate && schedule.startTime
          ? {
            scheduleDate: schedule.startDate,
            scheduleStartTime: schedule.startTime,
            scheduleEndTime: schedule.endTime,
          }
          : {}),
      };
      return { ...prev, materials: [...prev.materials, created] };
    });
    enqueueServerAction("INSERT_EXAM_AS_MATERIAL", {
      moduleId,
      examData,
      ...(schedule ? { schedule } : {}),
    });
    return { ok: true };
  };

  const updateMaterialExamGating: LMSContextType["updateMaterialExamGating"] = (
    materialId,
    gating
  ) => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) => (m.id === materialId ? { ...m, ...gating } : m)),
    }));
    enqueueServerAction("UPDATE_MATERIAL_EXAM_GATING", { materialId, gating });
    return { ok: true };
  };

  const toggleModuleTaskLock = (moduleId: number): ActionResult => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      modules: prev.modules.map((m) =>
        m.id === moduleId
          ? { ...m, lockTaskUntilMaterialsCompleted: !m.lockTaskUntilMaterialsCompleted }
          : m
      ),
    }));
    enqueueServerAction("TOGGLE_MODULE_TASK_LOCK", { moduleId });
    return { ok: true };
  };

  // ==================== TIERED PROGRAMS ====================

  const addTieredProgram: LMSContextType["addTieredProgram"] = (program) => {
    const denied = requirePermission<TieredSchoolProgram>("manage_module", "Izin ditolak.");
    if (denied) return denied;
    let created!: TieredSchoolProgram;
    const today = formatDateTimeNow().slice(0, 10);
    commitStore((prev) => {
      created = {
        ...program,
        id: nextNumericId(prev.tieredPrograms || []),
        sessions: normalizeTieredProgramSessions(program.sessions || []),
        createdAt: today,
        updatedAt: today,
      };
      return { ...prev, tieredPrograms: [...(prev.tieredPrograms || []), created] };
    });
    enqueueServerAction("ADD_TIERED_PROGRAM", { program });
    return { ok: true, data: created };
  };

  const updateTieredProgram: LMSContextType["updateTieredProgram"] = (id, patch) => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      tieredPrograms: (prev.tieredPrograms || []).map((p) =>
        p.id === id
          ? {
            ...p,
            ...patch,
            sessions: patch.sessions ? normalizeTieredProgramSessions(patch.sessions) : p.sessions,
            updatedAt: formatDateTimeNow().slice(0, 10),
          }
          : p
      ),
    }));
    enqueueServerAction("UPDATE_TIERED_PROGRAM", { id, patch });
    return { ok: true };
  };

  const deleteTieredProgram = (id: number): ActionResult => {
    const denied = requirePermission("archive_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      tieredPrograms: (prev.tieredPrograms || []).filter((p) => p.id !== id),
    }));
    enqueueServerAction("DELETE_TIERED_PROGRAM", { id });
    return { ok: true };
  };

  const addTieredProgramSession: LMSContextType["addTieredProgramSession"] = (
    programId,
    session
  ) => {
    const denied = requirePermission<TieredProgramSession>("manage_module", "Izin ditolak.");
    if (denied) return denied;
    let created!: TieredProgramSession;
    commitStore((prev) => ({
      ...prev,
      tieredPrograms: (prev.tieredPrograms || []).map((p) => {
        if (p.id !== programId) return p;
        created = {
          ...session,
          id: `psb-${programId}-ses-${Date.now()}`,
          sessionNumber: (p.sessions || []).length + 1,
        };
        return {
          ...p,
          sessions: normalizeTieredProgramSessions([...(p.sessions || []), created]),
          updatedAt: formatDateTimeNow().slice(0, 10),
        };
      }),
    }));
    enqueueServerAction("ADD_TIERED_SESSION", { programId, session });
    return { ok: true, data: created };
  };

  const updateTieredProgramSession: LMSContextType["updateTieredProgramSession"] = (
    programId,
    sessionId,
    patch
  ) => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      tieredPrograms: (prev.tieredPrograms || []).map((p) =>
        p.id === programId
          ? {
            ...p,
            sessions: normalizeTieredProgramSessions(
              (p.sessions || []).map((s) => (s.id === sessionId ? { ...s, ...patch } : s))
            ),
            updatedAt: formatDateTimeNow().slice(0, 10),
          }
          : p
      ),
    }));
    enqueueServerAction("UPDATE_TIERED_SESSION", { programId, sessionId, patch });
    return { ok: true };
  };

  const deleteTieredProgramSession = (programId: number, sessionId: string): ActionResult => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      tieredPrograms: (prev.tieredPrograms || []).map((p) =>
        p.id === programId
          ? {
            ...p,
            sessions: normalizeTieredProgramSessions(
              (p.sessions || []).filter((s) => s.id !== sessionId)
            ),
            updatedAt: formatDateTimeNow().slice(0, 10),
          }
          : p
      ),
    }));
    enqueueServerAction("DELETE_TIERED_SESSION", { programId, sessionId });
    return { ok: true };
  };

  const reorderTieredProgramSessions = (
    programId: number,
    orderedSessionIds: string[]
  ): ActionResult => {
    const denied = requirePermission("manage_module", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      tieredPrograms: (prev.tieredPrograms || []).map((p) => {
        if (p.id !== programId) return p;
        const map = new Map(p.sessions.map((s) => [s.id, s]));
        const reordered = orderedSessionIds
          .map((id, i) => {
            const found = map.get(id);
            return found ? { ...found, sessionNumber: i + 1 } : null;
          })
          .filter((x): x is TieredProgramSession => x !== null);
        const rest = p.sessions.filter((s) => !orderedSessionIds.includes(s.id));
        return {
          ...p,
          sessions: normalizeTieredProgramSessions([...reordered, ...rest]),
          updatedAt: formatDateTimeNow().slice(0, 10),
        };
      }),
    }));
    enqueueServerAction("REORDER_TIERED_SESSIONS", { programId, orderedSessionIds });
    return { ok: true };
  };

  const updateModuleAudience: LMSContextType["updateModuleAudience"] = useCallback(
    async (params) => {
      const denied = requirePermission<{ invitedAudience: ParticipantInvitationRule; enrolledCount: number }>(
        "manage_module",
        "Izin mengatur undangan peserta modul ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect<{ invitedAudience: ParticipantInvitationRule; enrolledCount: number }>(
        "UPDATE_MODULE_AUDIENCE",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  const updateTieredProgramAudience: LMSContextType["updateTieredProgramAudience"] = useCallback(
    async (params) => {
      const denied = requirePermission<{ invitedAudience: ParticipantInvitationRule; enrolledCount: number }>(
        "manage_module",
        "Izin mengatur undangan peserta program ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect<{ invitedAudience: ParticipantInvitationRule; enrolledCount: number }>(
        "UPDATE_TIERED_PROGRAM_AUDIENCE",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  const addTieredSyllabusComponent: LMSContextType["addTieredSyllabusComponent"] = useCallback(
    async (params) => {
      const denied = requirePermission<{ component: TieredSessionSyllabusComponent; schedule?: TrainingSchedule }>(
        "manage_module",
        "Izin menambah komponen silabus ditolak."
      );
      if (denied) return denied;
      return executeServerActionDirect<{ component: TieredSessionSyllabusComponent; schedule?: TrainingSchedule }>(
        "ADD_TIERED_SYLLABUS_COMPONENT",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  const updateTieredSyllabusComponent: LMSContextType["updateTieredSyllabusComponent"] = useCallback(
    async (params) => {
      const denied = requirePermission("manage_module", "Izin mengubah komponen silabus ditolak.");
      if (denied) return denied;
      return executeServerActionDirect(
        "UPDATE_TIERED_SYLLABUS_COMPONENT",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  const deleteTieredSyllabusComponent: LMSContextType["deleteTieredSyllabusComponent"] = useCallback(
    async (params) => {
      const denied = requirePermission("manage_module", "Izin menghapus komponen silabus ditolak.");
      if (denied) return denied;
      return executeServerActionDirect(
        "DELETE_TIERED_SYLLABUS_COMPONENT",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  const reorderTieredSyllabusComponents: LMSContextType["reorderTieredSyllabusComponents"] = useCallback(
    async (params) => {
      const denied = requirePermission("manage_module", "Izin mengurutkan komponen silabus ditolak.");
      if (denied) return denied;
      return executeServerActionDirect(
        "REORDER_TIERED_SYLLABUS_COMPONENTS",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  // ==================== QUIZ PACKAGES & QUESTION BANK ====================

  const getQuizPackagesForModule = (moduleId: number) => {
    if (moduleId < 0) return store.quizPackages;
    if (moduleId === 0) {
      return store.quizPackages.filter(
        (p) => (p.linkedModuleIds?.filter((id) => id > 0).length || 0) === 0 && p.moduleId <= 0
      );
    }
    return store.quizPackages.filter(
      (p) => p.moduleId === moduleId || p.linkedModuleIds?.includes(moduleId)
    );
  };

  const createQuizPackage: LMSContextType["createQuizPackage"] = (payload) => {
    const pkgId = `qpkg-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const cleanLinked = Array.from(
      new Set(
        (payload.linkedModuleIds || [])
          .map(Number)
          .filter((x) => Number.isInteger(x) && x > 0)
      )
    );
    const created: ModuleQuizPackage = {
      id: pkgId,
      moduleId: cleanLinked[0] || 0,
      linkedModuleIds: cleanLinked,
      category: payload.category,
      title: payload.title.trim(),
      description: payload.description,
      instructions: payload.instructions,
      estimatedMinutes: payload.estimatedMinutes ?? 25,
      passingGrade: payload.passingGrade ?? 75,
      attemptLimit: payload.attemptLimit ?? 0,
      shareCode: payload.shareCode,
      difficulty: payload.difficulty,
      questionCount: payload.questionCount,
      startAt: payload.startAt,
      endAt: payload.endAt,
      approvalStatus:
        payload.approvalStatus ||
        (payload.submitForApproval
          ? "Pending Approval"
          : currentUserRef.current.role === "kepala_admin"
            ? "Draft"
            : "Draft"),
      activityType: payload.activityType,
      attachmentUrl: payload.attachmentUrl,
      submissionFormat: payload.submissionFormat,
      dueAt: payload.dueAt,
      rubricCriteria: payload.rubricCriteria,
      invitedAudience: payload.invitedAudience,
      gamesConfig: payload.gamesConfig,
      createdBy: currentUserRef.current.id,
      createdAt: formatDateTimeNow().slice(0, 10),
    };
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) {
      notifyAction("error", "Anda tidak memiliki izin membuat paket evaluasi.");
      return created;
    }
    commitStore((prev) => {
      const withPkg = { ...prev, quizPackages: [...prev.quizPackages, created] };
      return cleanLinked.length > 0
        ? syncCategoriesAndWeightsInSnapshot(
          withPkg,
          cleanLinked,
          currentUserRef.current
        )
        : withPkg;
    });
    enqueueServerAction("CREATE_QUIZ_PACKAGE", {
      ...payload,
      linkedModuleIds: cleanLinked,
      id: pkgId,
    });
    return created;
  };

  const updateQuizPackageModules: LMSContextType["updateQuizPackageModules"] = (
    quizPackageId,
    linkedModuleIds,
    metaPatch
  ) => {
    const denied = requirePermission("manage_quiz", "Izin ditolak.");
    if (denied) return denied;
    const cleanLinked = Array.from(
      new Set(
        (linkedModuleIds || [])
          .map(Number)
          .filter((x) => Number.isInteger(x) && x > 0)
      )
    );
    commitStore((prev) => {
      const existing = prev.quizPackages.find((p) => p.id === quizPackageId);
      const nextModuleId =
        cleanLinked.length === 0
          ? 0
          : existing && cleanLinked.includes(existing.moduleId)
            ? existing.moduleId
            : cleanLinked[0];
      const syncChildModuleId = Boolean(existing && existing.moduleId !== nextModuleId);
      const affected = Array.from(
        new Set([...(existing?.linkedModuleIds || []), ...cleanLinked])
      ).filter((id) => id > 0);
      const nextBase = {
        ...prev,
        quizPackages: prev.quizPackages.map((p) =>
          p.id === quizPackageId
            ? {
              ...p,
              ...metaPatch,
              linkedModuleIds: cleanLinked,
              moduleId: nextModuleId,
            }
            : p
        ),
        mcQuestions: syncChildModuleId
          ? prev.mcQuestions.map((q) => (q.quizPackageId === quizPackageId ? { ...q, moduleId: nextModuleId } : q))
          : prev.mcQuestions,
        essayPrompts: syncChildModuleId
          ? prev.essayPrompts.map((e) => (e.quizPackageId === quizPackageId ? { ...e, moduleId: nextModuleId } : e))
          : prev.essayPrompts,
        caseTasks: syncChildModuleId
          ? prev.caseTasks.map((t) => (t.quizPackageId === quizPackageId ? { ...t, moduleId: nextModuleId } : t))
          : prev.caseTasks,
        crosswordClues: syncChildModuleId
          ? prev.crosswordClues.map((c) => (c.quizPackageId === quizPackageId ? { ...c, moduleId: nextModuleId } : c))
          : prev.crosswordClues,
        sopGames: syncChildModuleId
          ? prev.sopGames.map((g) => (g.quizPackageId === quizPackageId ? { ...g, moduleId: nextModuleId } : g))
          : prev.sopGames,
      };
      return affected.length > 0
        ? syncCategoriesAndWeightsInSnapshot(
          nextBase,
          affected,
          currentUserRef.current
        )
        : nextBase;
    });
    enqueueServerAction("UPDATE_QUIZ_PACKAGE_MODULES", {
      quizPackageId,
      linkedModuleIds: cleanLinked,
      metaPatch,
    });
    return { ok: true };
  };

  const deleteQuizPackage = (
    quizPackageId: string,
    unlinkFromModuleId?: number
  ): ActionResult => {
    const denied = requirePermission("manage_quiz", "Izin ditolak.");
    if (denied) return denied;
    const target = storeRef.current.quizPackages.find((p) => p.id === quizPackageId);
    if (!target) return { ok: false, error: "Paket quiz tidak ditemukan." };
    const usedCount = storeRef.current.assessmentSubmissions.filter(
      (s) => s.quizPackageId === quizPackageId
    ).length;
    if (usedCount > 0 && (unlinkFromModuleId === undefined || target.linkedModuleIds.length <= 1)) {
      return {
        ok: false,
        error: `Paket "${target.title}" sudah memiliki ${usedCount} riwayat pengerjaan peserta.`,
      };
    }
    commitStore((prev) => {
      if (unlinkFromModuleId !== undefined && target.linkedModuleIds.length > 1) {
        const remaining = target.linkedModuleIds.filter((x) => x !== unlinkFromModuleId);
        return syncCategoriesAndWeightsInSnapshot(
          {
            ...prev,
            quizPackages: prev.quizPackages.map((p) =>
              p.id === quizPackageId
                ? { ...p, linkedModuleIds: remaining, moduleId: remaining[0] }
                : p
            ),
          },
          [unlinkFromModuleId],
          currentUserRef.current
        );
      }
      return {
        ...prev,
        quizPackages: prev.quizPackages.filter((p) => p.id !== quizPackageId),
        mcQuestions: prev.mcQuestions.filter((q) => q.quizPackageId !== quizPackageId),
        essayPrompts: prev.essayPrompts.filter((e) => e.quizPackageId !== quizPackageId),
        caseTasks: prev.caseTasks.filter((t) => t.quizPackageId !== quizPackageId),
        crosswordClues: prev.crosswordClues.filter((c) => c.quizPackageId !== quizPackageId),
        sopGames: prev.sopGames.filter((g) => g.quizPackageId !== quizPackageId),
      };
    });
    enqueueServerAction("DELETE_QUIZ_PACKAGE", { quizPackageId, unlinkFromModuleId });
    return { ok: true };
  };

  const getModuleActiveCategories = (moduleId: number): QuizCategory[] =>
    store.moduleEnabledCategories[moduleId] || [];

  const getCategoryQuestionCounts = (moduleId: number): Record<QuizCategory, number> =>
    computeModuleCategoryCounts(
      moduleId,
      store.quizPackages,
      store.mcQuestions,
      store.essayPrompts,
      store.caseTasks,
      store.crosswordClues,
      store.sopGames
    );

  const enableModuleCategory = (moduleId: number, category: QuizCategory) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => {
      const cur = prev.moduleEnabledCategories[moduleId] || [];
      if (cur.includes(category)) return prev;
      const nextCats = QUIZ_CATEGORIES.filter((c) => cur.includes(c) || c === category);
      const nextWeights = normalizeWeightsForActiveCategories(
        prev.moduleWeights[moduleId],
        nextCats,
        category
      );
      return {
        ...prev,
        moduleEnabledCategories: { ...prev.moduleEnabledCategories, [moduleId]: nextCats },
        moduleWeights: { ...prev.moduleWeights, [moduleId]: nextWeights },
      };
    });
    enqueueServerAction("ENABLE_MODULE_CATEGORY", { moduleId, category });
  };

  const removeModuleCategory = (moduleId: number, category: QuizCategory): ActionResult => {
    const denied = requirePermission("manage_quiz", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => {
      const nextCats = (prev.moduleEnabledCategories[moduleId] || []).filter(
        (c) => c !== category
      );
      const nextWeights = normalizeWeightsForActiveCategories(prev.moduleWeights[moduleId], nextCats);
      return {
        ...prev,
        moduleEnabledCategories: { ...prev.moduleEnabledCategories, [moduleId]: nextCats },
        moduleWeights: { ...prev.moduleWeights, [moduleId]: nextWeights },
      };
    });
    enqueueServerAction("REMOVE_MODULE_CATEGORY", { moduleId, category });
    return { ok: true };
  };

  const updateModuleWeights = (
    moduleId: number,
    weights: GradingWeightsMap
  ): { ok: boolean; message: string } => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) {
      return { ok: false, message: "Izin mengubah bobot ditolak." };
    }
    const activeCats = storeRef.current.moduleEnabledCategories[moduleId] || [];
    const sum = activeCats.reduce((acc, c) => acc + Math.max(0, Number(weights[c] || 0)), 0);
    if (activeCats.length > 0 && Math.abs(sum - 100) > 1) {
      return { ok: false, message: `Total bobot kategori aktif harus 100% (saat ini ${sum}%).` };
    }
    commitStore((prev) => ({
      ...prev,
      moduleWeights: { ...prev.moduleWeights, [moduleId]: weights },
    }));
    enqueueServerAction("UPDATE_MODULE_WEIGHTS", { moduleId, weights });
    return { ok: true, message: "Bobot penilaian berhasil disimpan." };
  };

  const setModuleWeightMode = (
    moduleId: number,
    patch: Partial<ModuleArenaWeightConfig>
  ): { ok: boolean; message: string } => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) {
      return { ok: false, message: "Izin ditolak." };
    }
    commitStore((prev) => {
      const cfg = { ...(prev.moduleWeightModes[moduleId] || DEFAULT_MODULE_WEIGHT_CONFIG), ...patch };
      const cats = prev.moduleEnabledCategories[moduleId] || [];
      const counts = computeModuleCategoryCounts(
        moduleId,
        prev.quizPackages,
        prev.mcQuestions,
        prev.essayPrompts,
        prev.caseTasks,
        prev.crosswordClues,
        prev.sopGames
      );
      const nextWeights =
        cfg.categoryMode === "auto"
          ? computeCategoryWeightsFromCounts(counts, cats)
          : prev.moduleWeights[moduleId] || { ...DEFAULT_ZERO_WEIGHTS };
      return {
        ...prev,
        moduleWeightModes: { ...prev.moduleWeightModes, [moduleId]: cfg },
        moduleWeights: { ...prev.moduleWeights, [moduleId]: nextWeights },
      };
    });
    enqueueServerAction("SET_MODULE_WEIGHT_MODE", { moduleId, patch });
    return { ok: true, message: "Mode pembobotan diperbarui." };
  };

  const addMcQuestion = (
    q: Omit<MultipleChoiceQuestion, "id">,
    options?: { skipCategorySync?: boolean }
  ) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      mcQuestions: [...prev.mcQuestions, { ...q, id: nextNumericId(prev.mcQuestions) }],
    }));
    enqueueServerAction("ADD_MC_QUESTION", { question: q, ...options });
  };

  const updateMcQuestion = (
    questionId: number,
    patch: Partial<Pick<MultipleChoiceQuestion, "question" | "options" | "correctIndex" | "weight">>
  ) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      mcQuestions: prev.mcQuestions.map((q) => {
        if (q.id !== questionId) return q;
        const nextOptions = patch.options !== undefined ? patch.options : q.options;
        const rawCorrect = patch.correctIndex !== undefined ? patch.correctIndex : q.correctIndex;
        const nextCorrect = Math.min(Math.max(0, rawCorrect), Math.max(0, nextOptions.length - 1));
        return {
          ...q,
          ...patch,
          options: nextOptions,
          correctIndex: nextCorrect,
        };
      }),
    }));
    enqueueServerAction("UPDATE_MC_QUESTION", { questionId, patch });
  };

  const deleteMcQuestion = (questionId: number) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      mcQuestions: prev.mcQuestions.filter((q) => q.id !== questionId),
    }));
    enqueueServerAction("DELETE_MC_QUESTION", { questionId });
  };

  const updateMcQuestionWeight = (questionId: number, weight: number) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      mcQuestions: prev.mcQuestions.map((q) => (q.id === questionId ? { ...q, weight } : q)),
    }));
    enqueueServerAction("UPDATE_MC_WEIGHT", { questionId, weight });
  };

  const equalizeMcQuestionWeights = (
    moduleId: number,
    mode: "equal" | "normalize" = "equal",
    quizPackageId?: string
  ) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => {
      const targets = prev.mcQuestions.filter((q) =>
        quizPackageId ? q.quizPackageId === quizPackageId : q.moduleId === moduleId
      );
      if (targets.length === 0) return prev;
      const raw =
        mode === "normalize" ? targets.map((t) => Math.max(0, Number(t.weight ?? 1))) : targets.map(() => 1);
      const dist = distributeWeightsTo100(raw);
      const map = new Map(targets.map((t, i) => [t.id, dist[i]]));
      return {
        ...prev,
        mcQuestions: prev.mcQuestions.map((q) => (map.has(q.id) ? { ...q, weight: map.get(q.id)! } : q)),
      };
    });
    enqueueServerAction("EQUALIZE_MC_WEIGHTS", { moduleId, mode, quizPackageId });
  };

  const addEssayPrompt = (
    p: Omit<EssayPrompt, "id">,
    options?: { skipCategorySync?: boolean }
  ): EssayPrompt => {
    let created!: EssayPrompt;
    commitStore((prev) => {
      created = { ...p, id: nextNumericId(prev.essayPrompts) };
      return { ...prev, essayPrompts: [...prev.essayPrompts, created] };
    });
    enqueueServerAction("ADD_ESSAY_PROMPT", { prompt: p, ...options });
    return created;
  };

  const updateEssayPrompt = (id: number, patch: Partial<EssayPrompt>) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      essayPrompts: prev.essayPrompts.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
    enqueueServerAction("UPDATE_ESSAY_PROMPT", { id, patch });
  };

  const deleteEssayPrompt = (id: number) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      essayPrompts: prev.essayPrompts.filter((e) => e.id !== id),
    }));
    enqueueServerAction("DELETE_ESSAY_PROMPT", { id });
  };

  const addCaseTask = (
    t: Omit<CaseStudyTask, "id">,
    options?: { skipCategorySync?: boolean }
  ): CaseStudyTask => {
    let created!: CaseStudyTask;
    commitStore((prev) => {
      created = { ...t, id: nextNumericId(prev.caseTasks) };
      return { ...prev, caseTasks: [...prev.caseTasks, created] };
    });
    enqueueServerAction("ADD_CASE_TASK", { task: t, ...options });
    return created;
  };

  const updateCaseTask = (id: number, patch: Partial<CaseStudyTask>) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      caseTasks: prev.caseTasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
    enqueueServerAction("UPDATE_CASE_TASK", { id, patch });
  };

  const deleteCaseTask = (id: number) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      caseTasks: prev.caseTasks.filter((t) => t.id !== id),
    }));
    enqueueServerAction("DELETE_CASE_TASK", { id });
  };

  const addCrosswordClue = (
    c: Omit<CrosswordClueItem, "id">,
    options?: { skipCategorySync?: boolean }
  ) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      crosswordClues: [
        ...prev.crosswordClues,
        { ...c, id: nextNumericId(prev.crosswordClues), word: c.word.trim().toUpperCase() },
      ],
    }));
    enqueueServerAction("ADD_CROSSWORD_CLUE", { clue: c, ...options });
  };

  const deleteCrosswordClue = (clueId: number) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      crosswordClues: prev.crosswordClues.filter((c) => c.id !== clueId),
    }));
    enqueueServerAction("DELETE_CROSSWORD_CLUE", { clueId });
  };

  const updateCrosswordClueWeight = (clueId: number, weight: number) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    commitStore((prev) => ({
      ...prev,
      crosswordClues: prev.crosswordClues.map((c) => (c.id === clueId ? { ...c, weight } : c)),
    }));
    enqueueServerAction("UPDATE_CROSSWORD_WEIGHT", { clueId, weight });
  };

  const equalizeCrosswordClueWeights = (
    moduleId: number,
    mode: "equal" | "normalize" = "equal",
    quizPackageId?: string
  ) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    enqueueServerAction("EQUALIZE_CROSSWORD_WEIGHTS", { moduleId, mode, quizPackageId });
  };

  const cloneCrosswordCluesToModule = (
    targetModuleId: number,
    sourceModuleId?: number,
    targetQuizPackageId?: string,
    options?: { skipCategorySync?: boolean }
  ): number => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return 0;
    let count = 0;
    commitStore((prev) => {
      const src = prev.crosswordClues.filter((c) =>
        sourceModuleId !== undefined ? c.moduleId === sourceModuleId : true
      );
      const base = nextNumericId(prev.crosswordClues);
      const cloned = src.slice(0, 12).map((c, idx) => ({
        ...c,
        id: base + idx,
        moduleId: targetModuleId,
        quizPackageId: targetQuizPackageId,
      }));
      count = cloned.length;
      return { ...prev, crosswordClues: [...prev.crosswordClues, ...cloned] };
    });
    enqueueServerAction("CLONE_CROSSWORD_CLUES", {
      targetModuleId,
      sourceModuleId,
      targetQuizPackageId,
      ...options,
    });
    return count;
  };

  const createSopGameChallenge = (
    g: Omit<SopGameChallenge, "id">,
    options?: { skipCategorySync?: boolean }
  ): SopGameChallenge => {
    let created!: SopGameChallenge;
    commitStore((prev) => {
      created = { ...g, id: nextNumericId(prev.sopGames) };
      return { ...prev, sopGames: [...prev.sopGames, created] };
    });
    enqueueServerAction("CREATE_SOP_GAME", { game: g, ...options });
    return created;
  };

  const cloneSopGameToModule = (
    targetModuleId: number,
    sourceGameId?: number,
    targetQuizPackageId?: string,
    options?: { skipCategorySync?: boolean }
  ): SopGameChallenge | null => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return null;
    let cloned: SopGameChallenge | null = null;
    commitStore((prev) => {
      const src =
        sourceGameId !== undefined
          ? prev.sopGames.find((g) => g.id === sourceGameId)
          : prev.sopGames[0];
      if (!src) return prev;
      cloned = {
        ...src,
        id: nextNumericId(prev.sopGames),
        moduleId: targetModuleId,
        quizPackageId: targetQuizPackageId,
      };
      return { ...prev, sopGames: [...prev.sopGames, cloned] };
    });
    enqueueServerAction("CLONE_SOP_GAME", {
      targetModuleId,
      sourceGameId,
      targetQuizPackageId,
      ...options,
    });
    return cloned;
  };

  const updateSopGameStepWeight = (gameId: number, stepIndex: number, weight: number) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    enqueueServerAction("UPDATE_SOP_STEP_WEIGHT", { gameId, stepIndex, weight });
  };

  const addSopGameStep = (
    gameId: number,
    stepText: string,
    weight = 10,
    targetModuleId?: number,
    quizPackageId?: string
  ) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    enqueueServerAction("ADD_SOP_STEP", {
      gameId,
      stepText,
      weight,
      targetModuleId,
      quizPackageId,
    });
  };

  const deleteSopGameStep = (gameId: number, stepIndex: number) => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    enqueueServerAction("DELETE_SOP_STEP", { gameId, stepIndex });
  };

  const equalizeSopGameWeights = (gameId: number, mode: "equal" | "normalize" = "equal") => {
    if (!hasPermission(currentUserRef.current.role, "manage_quiz")) return;
    enqueueServerAction("EQUALIZE_SOP_WEIGHTS", { gameId, mode });
  };

  // ==================== AUTHORITATIVE ASSESSMENT ENGINE ====================

  const startQuizAttempt: LMSContextType["startQuizAttempt"] = useCallback(
    async (params) => {
      return executeServerActionDirect<QuizAttemptSession>(
        "START_QUIZ_ATTEMPT",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  const submitQuizAttempt: LMSContextType["submitQuizAttempt"] = useCallback(
    async (params) => {
      return executeServerActionDirect(
        "SUBMIT_QUIZ_ATTEMPT",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  const submitExamAttempt: LMSContextType["submitExamAttempt"] = useCallback(
    async (params) => {
      return executeServerActionDirect(
        "SUBMIT_EXAM_ATTEMPT",
        params as unknown as Record<string, unknown>
      );
    },
    [executeServerActionDirect]
  );

  const getParticipantAttemptCount: LMSContextType["getParticipantAttemptCount"] = (
    criteria
  ) =>
    store.assessmentSubmissions.filter((sub) => {
      if (criteria.isExam) {
        if (!sub.isExam || sub.moduleId !== criteria.moduleId) return false;
        if (criteria.examMaterialId && sub.examMaterialId !== criteria.examMaterialId) return false;
      } else {
        if (sub.isExam || sub.moduleId !== criteria.moduleId || sub.category !== criteria.category) {
          return false;
        }
        if (criteria.quizPackageId && sub.quizPackageId !== criteria.quizPackageId) return false;
      }
      if (criteria.enrollmentId !== undefined) {
        return sub.enrollmentId === criteria.enrollmentId;
      }
      return (
        Boolean(criteria.participantName) &&
        sub.participantName.trim().toLowerCase() === criteria.participantName!.trim().toLowerCase()
      );
    }).length;

  const updateEnrollmentQuizScore: LMSContextType["updateEnrollmentQuizScore"] = (
    enrollmentId,
    category,
    score,
    extra
  ) => {
    const denied = requireAnyPermission(
      ["grade_manual", "simulate_transcript"],
      "Izin memperbarui nilai evaluasi ditolak."
    );
    if (denied) return;
    commitStore((prev) => {
      const target = prev.enrollments.find((e) => e.id === enrollmentId);
      if (!target) return prev;
      const patched: UserTrainingEnrollment = {
        ...target,
        quizScores: { ...target.quizScores, [category]: Math.min(100, Math.max(0, Math.round(score))) },
        essayAnswerText: extra?.essayAnswerText ?? target.essayAnswerText,
        taskSubmissionUrl: extra?.taskSubmissionUrl ?? target.taskSubmissionUrl,
        trainerFeedback: extra?.trainerFeedback ?? target.trainerFeedback,
      };
      const rec = reconcileSingleEnrollmentInSnapshot({
        enrollment: patched,
        snap: prev,
        actor: currentUserRef.current,
        allocateCertSeq: () => patched.id,
      });
      return {
        ...prev,
        enrollments: prev.enrollments.map((e) => (e.id === enrollmentId ? rec.enrollment : e)),
      };
    });
    enqueueServerAction("UPDATE_ENROLLMENT_QUIZ_SCORE", {
      enrollmentId,
      category,
      score,
      ...extra,
    });
  };

  const recordAssessmentSubmission: LMSContextType["recordAssessmentSubmission"] = (
    payload
  ) => {
    let created!: AssessmentSubmissionRecord;
    commitStore((prev) => {
      created = {
        ...payload,
        id: nextNumericId(prev.assessmentSubmissions),
        submittedAt: formatDateTimeNow(),
      };
      return {
        ...prev,
        assessmentSubmissions: [created, ...prev.assessmentSubmissions],
      };
    });
    enqueueServerAction("RECORD_SUBMISSION", { submission: payload });
    return created;
  };

  const updateAssessmentSubmissionScore: LMSContextType["updateAssessmentSubmissionScore"] = (
    submissionId,
    newScore,
    options
  ) => {
    const denied = requirePermission("grade_manual", "Hanya Trainer/Admin berwenang menilai.");
    if (denied) return null;
    let updated: AssessmentSubmissionRecord | null = null;
    commitStore((prev) => {
      const nextSubs = prev.assessmentSubmissions.map((s) => {
        if (s.id !== submissionId) return s;
        updated = {
          ...s,
          scoreBefore: s.score,
          score: newScore,
          scoreAfter: newScore,
          reviewStatus: "graded",
          gradedBy: currentUserRef.current.id,
          gradedByName: currentUserRef.current.fullName,
          gradedAt: formatDateTimeNow(),
          trainerNote: options?.trainerNote ?? s.trainerNote,
        };
        return updated;
      });
      return { ...prev, assessmentSubmissions: nextSubs };
    });
    enqueueServerAction("UPDATE_SUBMISSION_SCORE", {
      submissionId,
      newScore,
      trainerNote: options?.trainerNote,
    });
    return updated;
  };

  const deleteAssessmentSubmission = (submissionId: number) => {
    const denied = requireAnyPermission(["grade_manual", "manage_quiz"], "Izin ditolak.");
    if (denied) return;
    commitStore((prev) => ({
      ...prev,
      assessmentSubmissions: prev.assessmentSubmissions.filter((s) => s.id !== submissionId),
    }));
    enqueueServerAction("DELETE_SUBMISSION", { submissionId });
  };

  const duplicateQuizPackage: LMSContextType["duplicateQuizPackage"] = async (params) => {
    const denied = requirePermission<ModuleQuizPackage & { totalItems: number }>(
      "manage_quiz",
      "Anda tidak memiliki izin menduplikat kuis."
    );
    if (denied) return denied;
    return executeServerActionDirect<ModuleQuizPackage & { totalItems: number }>(
      "DUPLICATE_QUIZ_PACKAGE",
      {
        sourceQuizPackageId: params.sourceQuizPackageId,
        title: params.title,
        linkedModuleIds: params.linkedModuleIds || [],
        targetTieredSessions: params.targetTieredSessions || [],
      }
    );
  };

  const deleteAssessmentSubmissionsBulk = async (
    submissionIds: number[]
  ): Promise<ActionResult<{ deletedCount: number }>> => {
    const denied = requireAnyPermission<{ deletedCount: number }>(
      ["grade_manual", "manage_quiz"],
      "Izin ditolak."
    );
    if (denied) return denied;
    const ids = Array.from(new Set(submissionIds.filter((id) => Number.isInteger(id) && id > 0)));
    if (ids.length === 0) return { ok: false, error: "Tidak ada data yang dipilih." };
    return executeServerActionDirect<{ deletedCount: number }>("DELETE_SUBMISSIONS_BULK", {
      submissionIds: ids,
    });
  };

  const updateAllEnrollmentQuizScores = (
    enrollmentId: number,
    scores: Record<QuizCategory, number>,
    feedback?: string
  ) => {
    const denied = requireAnyPermission(
      ["simulate_transcript", "grade_manual"],
      "Izin mengubah seluruh nilai transkrip ditolak."
    );
    if (denied) return;
    commitStore((prev) => {
      const target = prev.enrollments.find((e) => e.id === enrollmentId);
      if (!target) return prev;
      const patched: UserTrainingEnrollment = {
        ...target,
        quizScores: scores,
        trainerFeedback: feedback ?? target.trainerFeedback,
      };
      const rec = reconcileSingleEnrollmentInSnapshot({
        enrollment: patched,
        snap: prev,
        actor: currentUserRef.current,
        allocateCertSeq: () => patched.id,
      });
      return {
        ...prev,
        enrollments: prev.enrollments.map((e) => (e.id === enrollmentId ? rec.enrollment : e)),
      };
    });
    enqueueServerAction("UPDATE_ALL_ENROLLMENT_SCORES", {
      enrollmentId,
      scores,
      feedback,
    });
  };

  const updateTranscriptCategoryLabel = (
    moduleId: number,
    category: QuizCategory,
    customTitle: string,
    enrollmentId?: number
  ): ActionResult => {
    const denied = requireAnyPermission(
      ["grade_manual", "simulate_transcript", "manage_quiz"],
      "Izin ditolak."
    );
    if (denied) return denied;
    enqueueServerAction("UPDATE_TRANSCRIPT_CATEGORY_LABEL", {
      moduleId,
      category,
      customLabel: customTitle,
      enrollmentId,
    });
    return { ok: true };
  };

  const upsertManualTranscriptEntry: LMSContextType["upsertManualTranscriptEntry"] = (
    enrollmentId,
    payload
  ) => {
    const denied = requireAnyPermission<ManualTranscriptEntry>(
      ["grade_manual", "simulate_transcript"],
      "Izin ditolak."
    );
    if (denied) return denied;
    let built!: ManualTranscriptEntry;
    commitStore((prev) => {
      const target = prev.enrollments.find((e) => e.id === enrollmentId);
      if (!target) return prev;
      const list = target.manualTranscriptEntries || [];
      const id = payload.id || nextNumericId(list);
      built = {
        ...payload,
        id,
        addedBy: currentUserRef.current.id,
        addedByName: currentUserRef.current.fullName,
        addedAt: formatDateTimeNow(),
      };
      const nextList = list.some((x) => x.id === id)
        ? list.map((x) => (x.id === id ? built : x))
        : [...list, built];
      return {
        ...prev,
        enrollments: prev.enrollments.map((e) =>
          e.id === enrollmentId ? { ...e, manualTranscriptEntries: nextList } : e
        ),
      };
    });
    enqueueServerAction("UPSERT_MANUAL_TRANSCRIPT_ENTRY", { enrollmentId, entry: payload });
    return { ok: true, data: built };
  };

  const deleteManualTranscriptEntry = (enrollmentId: number, entryId: number): ActionResult => {
    const denied = requireAnyPermission(["grade_manual", "simulate_transcript"], "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      enrollments: prev.enrollments.map((e) =>
        e.id === enrollmentId
          ? {
            ...e,
            manualTranscriptEntries: (e.manualTranscriptEntries || []).filter(
              (x) => x.id !== entryId
            ),
          }
          : e
      ),
    }));
    enqueueServerAction("DELETE_MANUAL_TRANSCRIPT_ENTRY", { enrollmentId, entryId });
    return { ok: true };
  };

  // ==================== SCHEDULES & ATTENDANCE ====================

  const addSchedule: LMSContextType["addSchedule"] = (sched, options) => {
    const denied = requirePermission<TrainingSchedule>("manage_schedule", "Izin ditolak.");
    if (denied) return denied;
    let created!: TrainingSchedule;
    commitStore((prev) => {
      created = {
        ...sched,
        id: nextNumericId(prev.schedules),
        totalHours:
          sched.totalHours > 0
            ? sched.totalHours
            : convertDurationToHours(sched.durationValue, sched.durationUnit),
      };
      return { ...prev, schedules: [...prev.schedules, created] };
    });
    enqueueServerAction("ADD_SCHEDULE", {
      schedule: {
        ...sched,
        overrideUnapprovedReason: options?.allowUnapprovedOverride
          ? options.overrideReason
          : sched.overrideUnapprovedReason,
      },
    });
    return { ok: true, data: created };
  };

  const updateSchedule: LMSContextType["updateSchedule"] = (id, sched, options) => {
    const denied = requirePermission("manage_schedule", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      schedules: prev.schedules.map((s) => (s.id === id ? { ...s, ...sched } : s)),
    }));
    enqueueServerAction("UPDATE_SCHEDULE", {
      scheduleId: id,
      patch: {
        ...sched,
        overrideUnapprovedReason: options?.allowUnapprovedOverride
          ? options.overrideReason
          : sched.overrideUnapprovedReason,
      },
    });
    return { ok: true };
  };

  const deleteSchedule = (id: number): ActionResult => {
    const denied = requirePermission("manage_schedule", "Izin ditolak.");
    if (denied) return denied;
    const target = storeRef.current.schedules.find((s) => s.id === id);
    if (!target) return { ok: false, error: "Jadwal tidak ditemukan." };
    const hasParticipants = (target.participantEnrollmentIds || []).length > 0;
    if (
      hasParticipants &&
      currentUserRef.current.role !== "kepala_admin" &&
      currentUserRef.current.role !== "admin"
    ) {
      return {
        ok: false,
        error: "Batch masih memiliki peserta aktif. Ubah status menjadi Cancelled.",
      };
    }
    commitStore((prev) => ({
      ...prev,
      schedules: prev.schedules.filter((s) => s.id !== id),
      enrollments: prev.enrollments.map((e) =>
        e.scheduleId === id ? { ...e, scheduleId: undefined } : e
      ),
    }));
    enqueueServerAction("DELETE_SCHEDULE", {
      scheduleId: id,
      force: currentUserRef.current.role === "kepala_admin" || currentUserRef.current.role === "admin",
    });
    return { ok: true };
  };

  const assignEnrollmentToSchedule = (
    scheduleId: number,
    enrollmentId: number
  ): ActionResult => {
    const denied = requireAnyPermission(
      ["manage_schedule", "manage_enrollments"],
      "Izin ditolak."
    );
    if (denied) return denied;
    enqueueServerAction("ASSIGN_ENROLLMENT_TO_SCHEDULE", { scheduleId, enrollmentId });
    return { ok: true };
  };

  const removeEnrollmentFromSchedule = (
    scheduleId: number,
    enrollmentId: number
  ): ActionResult => {
    const denied = requireAnyPermission(
      ["manage_schedule", "manage_enrollments"],
      "Izin ditolak."
    );
    if (denied) return denied;
    enqueueServerAction("REMOVE_ENROLLMENT_FROM_SCHEDULE", { scheduleId, enrollmentId });
    return { ok: true };
  };

  const markBulkBatchAttendance = (
    scheduleId: number,
    enrollmentIds: number[],
    status: AttendanceStatus,
    note?: string,
    sessionDate?: string
  ): ActionResult => {
    const denied = requirePermission("mark_attendance", "Izin mencatat presensi ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      schedules: prev.schedules.map((s) => {
        if (s.id !== scheduleId) return s;
        const map = { ...(s.attendanceMap || {}) };
        for (const eid of enrollmentIds) {
          map[eid] = {
            enrollmentId: eid,
            status,
            note,
            updatedAt: formatDateTimeNow(),
            updatedBy: currentUserRef.current.fullName,
          };
        }
        return { ...s, attendanceMap: map };
      }),
    }));
    enqueueServerAction("MARK_BULK_BATCH_ATTENDANCE", {
      scheduleId,
      enrollmentIds,
      status,
      note,
      sessionDate,
    });
    return { ok: true };
  };

  const markBatchAttendance = (
    scheduleId: number,
    enrollmentId: number,
    status: AttendanceStatus,
    note?: string,
    sessionDate?: string
  ): ActionResult =>
    markBulkBatchAttendance(scheduleId, [enrollmentId], status, note, sessionDate);

  const hasVerifiedVirtualAttendance = (enrollmentId: number, moduleId?: number) =>
    hasEnrollmentVerifiedVirtualAttendance(store.schedules, enrollmentId, moduleId);

  // ==================== ENROLLMENTS, CERTIFICATES & LEARNING PROGRESS ====================

  const addEnrollment: LMSContextType["addEnrollment"] = (enr) => {
    const denied = requirePermission<UserTrainingEnrollment>("manage_enrollments", "Izin ditolak.");
    if (denied) return denied;
    let created!: UserTrainingEnrollment;
    commitStore((prev) => {
      created = {
        ...enr,
        id: nextNumericId(prev.enrollments),
        finalGrade: 0,
        quizScores: enr.quizScores || { ...DEFAULT_ZERO_WEIGHTS },
        isPassed: false,
        enrolledAt: formatDateTimeNow().slice(0, 10),
      };
      return { ...prev, enrollments: [...prev.enrollments, created] };
    });
    enqueueServerAction("ADD_ENROLLMENT", { enrollment: enr });
    return { ok: true, data: created };
  };

  const selfEnrollInModule: LMSContextType["selfEnrollInModule"] = (moduleId) => {
    const denied = requireAnyPermission<UserTrainingEnrollment>(
      ["access_trainee_portal", "preview_trainee_portal"],
      "Izin pendaftaran modul ditolak."
    );
    if (denied) return denied;
    const mod = storeRef.current.modules.find((m) => m.id === moduleId);
    if (!mod || mod.verificationStatus !== "Approved") {
      return { ok: false, error: "Modul belum berstatus Approved." };
    }
    const existing = storeRef.current.enrollments.find(
      (e) =>
        e.traineeId === currentUserRef.current.id &&
        e.moduleId === moduleId &&
        e.status !== "Cancelled"
    );
    if (existing) return { ok: true, data: existing };

    let created!: UserTrainingEnrollment;
    commitStore((prev) => {
      created = {
        id: nextNumericId(prev.enrollments),
        traineeId: currentUserRef.current.id,
        fullName: currentUserRef.current.fullName,
        phoneNumber: currentUserRef.current.phoneNumber || "-",
        jobPositionId: currentUserRef.current.jobPositionId,
        jobLevelId: currentUserRef.current.jobLevelId,
        placementId: currentUserRef.current.placementId,
        gender: currentUserRef.current.gender || "Male",
        companyId: currentUserRef.current.companyId,
        trainingNameId: mod.trainingNameId,
        method: "Online",
        status: "On Progress",
        trainerId: mod.ownerTrainerId || mod.createdBy,
        durationValue: mod.standardHours,
        durationUnit: "Hour",
        hours: mod.standardHours,
        moduleId: mod.id,
        finalGrade: 0,
        quizScores: { ...DEFAULT_ZERO_WEIGHTS },
        completedMaterialIds: [],
        materialNotes: {},
        proctoringViolations: [],
        isPassed: false,
        enrolledAt: formatDateTimeNow().slice(0, 10),
      };
      return { ...prev, enrollments: [...prev.enrollments, created] };
    });
    enqueueServerAction("SELF_ENROLL_MODULE", { moduleId });
    return { ok: true, data: created };
  };

  const importEnrollmentsBatch: LMSContextType["importEnrollmentsBatch"] = (items) => {
    const denied = requirePermission<{ importedCount: number; skippedCount: number }>(
      "manage_enrollments",
      "Izin impor peserta ditolak."
    );
    if (denied) return denied;
    enqueueServerAction("IMPORT_ENROLLMENTS_BATCH", { rows: items });
    return { ok: true, data: { importedCount: items.length, skippedCount: 0 } };
  };

  const updateEnrollment = (id: number, patch: Partial<UserTrainingEnrollment>): ActionResult => {
    const denied = requirePermission("manage_enrollments", "Izin ditolak.");
    if (denied) return denied;
    commitStore((prev) => ({
      ...prev,
      enrollments: prev.enrollments.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
    enqueueServerAction("UPDATE_ENROLLMENT", { id, patch });
    return { ok: true };
  };

  const deleteEnrollment = (id: number): ActionResult => {
    const denied = requirePermission("manage_enrollments", "Izin ditolak.");
    if (denied) return denied;
    const target = storeRef.current.enrollments.find((e) => e.id === id);
    if (target?.certificateStatus === "valid" && currentUserRef.current.role !== "kepala_admin") {
      return { ok: false, error: "Peserta bersertifikat valid hanya dapat dihapus Kepala Admin." };
    }
    commitStore((prev) => ({
      ...prev,
      enrollments: prev.enrollments.filter((e) => e.id !== id),
    }));
    enqueueServerAction("DELETE_ENROLLMENT", { id });
    return { ok: true };
  };

  const bulkUpdateEnrollmentStatus: LMSContextType["bulkUpdateEnrollmentStatus"] = (
    ids,
    status
  ) => {
    const denied = requirePermission<{ updatedCount: number; skippedCount: number }>(
      "manage_enrollments",
      "Izin ditolak."
    );
    if (denied) return denied;
    enqueueServerAction("BULK_UPDATE_ENROLLMENT_STATUS", { ids, status });
    return { ok: true, data: { updatedCount: ids.length, skippedCount: 0 } };
  };

  const revokeCertificate = (enrollmentId: number, reason: string): ActionResult => {
    const denied = requirePermission("manage_certificates", "Izin mencabut sertifikat ditolak.");
    if (denied) return denied;
    if (reason.trim().length < 5) {
      return { ok: false, error: "Alasan pencabutan minimal 5 karakter." };
    }
    commitStore((prev) => ({
      ...prev,
      enrollments: prev.enrollments.map((e) =>
        e.id === enrollmentId
          ? {
            ...e,
            certificateStatus: "revoked",
            certificateRevokedAt: formatDateTimeNow().slice(0, 10),
            certificateRevokedReason: reason.trim(),
          }
          : e
      ),
    }));
    enqueueServerAction("REVOKE_CERTIFICATE", { enrollmentId, reason });
    return { ok: true };
  };

  const reissueCertificate = (enrollmentId: number): ActionResult => {
    const denied = requirePermission("manage_certificates", "Izin menerbitkan ulang ditolak.");
    if (denied) return denied;
    const elig = evaluateEnrollmentEligibility(enrollmentId);
    if (elig && !elig.isEligibleForCompletion) {
      return {
        ok: false,
        error: "Peserta belum memenuhi seluruh syarat kelulusan modul.",
      };
    }
    enqueueServerAction("REISSUE_CERTIFICATE", { enrollmentId });
    return { ok: true };
  };

  const recordMaterialProgress = useCallback<LMSContextType["recordMaterialProgress"]>(
    async (params) => {
      return executeServerActionDirect("RECORD_MATERIAL_PROGRESS", params);
    },
    [executeServerActionDirect]
  );

  const toggleMaterialComplete = (enrollmentId: number, materialId: number): ActionResult => {
    const enr = storeRef.current.enrollments.find((e) => e.id === enrollmentId);
    const mat = storeRef.current.materials.find((m) => m.id === materialId);
    if (!enr || !mat) {
      return { ok: false, error: "Enrollment atau materi tidak ditemukan." };
    }
    const isAlreadyDone = (enr.completedMaterialIds || []).includes(materialId);
    if (!isAlreadyDone && currentUserRef.current.role === "trainee") {
      const lock = getMaterialLockState(enrollmentId, materialId);
      if (lock?.locked) {
        return { ok: false, error: lock.reason || "Materi ini masih terkunci." };
      }
    }
    if (isAlreadyDone && currentUserRef.current.role === "trainee") {
      const modMats = storeRef.current.materials.filter((m) => m.moduleId === enr.moduleId);
      const laterDone = modMats.some(
        (m) =>
          m.sequenceOrder > mat.sequenceOrder &&
          (enr.completedMaterialIds || []).includes(m.id)
      );
      if (laterDone) {
        return {
          ok: false,
          error:
            "Materi tidak dapat dibatalkan selesai karena materi selanjutnya sudah selesai.",
        };
      }
    }
    commitStore((prev) => ({
      ...prev,
      enrollments: prev.enrollments.map((e) => {
        if (e.id !== enrollmentId) return e;
        const set = new Set(e.completedMaterialIds || []);
        if (set.has(materialId)) set.delete(materialId);
        else set.add(materialId);
        return { ...e, completedMaterialIds: Array.from(set) };
      }),
    }));
    enqueueServerAction("TOGGLE_MATERIAL_COMPLETE", { enrollmentId, materialId });
    return { ok: true };
  };

  const saveMaterialNote = (enrollmentId: number, materialId: number, note: string) => {
    const target = storeRef.current.enrollments.find((e) => e.id === enrollmentId);
    if (!target) return;
    commitStore((prev) => {
      const uid = target.traineeId;
      const curNotes = { ...(prev.personalNotesByUserMaterial?.[uid] || {}) };
      if (note.trim()) curNotes[materialId] = note;
      else delete curNotes[materialId];
      return {
        ...prev,
        personalNotesByUserMaterial: {
          ...(prev.personalNotesByUserMaterial || {}),
          [uid]: curNotes,
        },
        enrollments: prev.enrollments.map((e) =>
          e.id === enrollmentId
            ? { ...e, materialNotes: { ...(e.materialNotes || {}), [materialId]: note } }
            : e
        ),
      };
    });
    enqueueServerAction("SAVE_MATERIAL_NOTE", { enrollmentId, materialId, note });
  };

  const recordProctoringViolation = (enrollmentId: number, type: string) => {
    enqueueServerAction("RECORD_PROCTORING_VIOLATION", { enrollmentId, type });
  };

  const clearProctoringViolations = (enrollmentId: number) => {
    if (
      !hasPermission(currentUserRef.current.role, "manage_enrollments") &&
      !hasPermission(currentUserRef.current.role, "grade_manual")
    ) {
      return;
    }
    enqueueServerAction("CLEAR_PROCTORING_VIOLATIONS", { enrollmentId });
  };

  const evaluateEnrollmentEligibility = (
    enrollmentId: number
  ): CompletionAndCertificateEvaluation | null => {
    const enr = store.enrollments.find((e) => e.id === enrollmentId);
    if (!enr) return null;
    const mod = store.modules.find((m) => m.id === enr.moduleId);
    const modMats = store.materials
      .filter((m) => m.moduleId === enr.moduleId)
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    return evaluateCompletionAndCertificate({
      enrollment: enr,
      module: mod,
      moduleMaterials: modMats,
      quizPackages: store.quizPackages,
      weights: store.moduleWeights[enr.moduleId] || DEFAULT_ZERO_WEIGHTS,
      submissions: store.assessmentSubmissions,
      schedules: store.schedules,
    });
  };

  const getMaterialLockState = (
    enrollmentId: number,
    materialId: number
  ): MaterialLockEvaluation | null => {
    const enr = store.enrollments.find((e) => e.id === enrollmentId);
    const mat = store.materials.find((m) => m.id === materialId);
    if (!enr || !mat) return null;
    const mod = store.modules.find((m) => m.id === mat.moduleId);
    const modMats = store.materials
      .filter((m) => m.moduleId === mat.moduleId)
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    return evaluateMaterialLockState({
      material: mat,
      module: mod,
      moduleMaterials: modMats,
      completedMaterialIds: enr.completedMaterialIds || [],
      enrollmentId: enr.id,
      enrollment: enr,
      submissions: store.assessmentSubmissions.filter((s) => s.enrollmentId === enr.id),
      quizPackages: store.quizPackages,
      learningAssignments: store.learningAssignments || [],
      allEnrollments: store.enrollments.filter((e) => e.traineeId === enr.traineeId),
      schedules: store.schedules,
    });
  };

  // ==================== REPORTS ====================

  const addReport: LMSContextType["addReport"] = (rep) => {
    const denied = requirePermission<TrainingReport>("manage_reports", "Izin ditolak.");
    if (denied) return denied;
    let created!: TrainingReport;
    commitStore((prev) => {
      created = {
        ...rep,
        id: nextNumericId(prev.reports),
        createdAt: formatDateTimeNow().slice(0, 10),
      };
      return { ...prev, reports: [created, ...prev.reports] };
    });
    enqueueServerAction("ADD_REPORT", { report: rep });
    return { ok: true, data: created };
  };

  const verifyReport = (
    id: number,
    status: ApprovalStatus,
    revisionNote?: string
  ): ActionResult => {
    const denied = requirePermission("approve_report", "Hanya Kepala Admin berwenang memverifikasi laporan.");
    if (denied) return denied;
    if (status === "Rejected" && (!revisionNote || revisionNote.trim().length < 5)) {
      return { ok: false, error: "Catatan alasan penolakan minimal 5 karakter wajib diisi." };
    }
    commitStore((prev) => ({
      ...prev,
      reports: prev.reports.map((r) =>
        r.id === id
          ? {
            ...r,
            verificationStatus: status,
            verifiedBy: currentUserRef.current.fullName,
            verifiedAt: formatDateMinuteNow(),
            revisionNote,
          }
          : r
      ),
    }));
    enqueueServerAction("VERIFY_REPORT", { reportId: id, status, note: revisionNote });
    return { ok: true };
  };

  const deleteReport = (id: number): ActionResult => {
    const denied = requirePermission("manage_reports", "Izin ditolak.");
    if (denied) return denied;
    const target = storeRef.current.reports.find((r) => r.id === id);
    if (
      target?.verificationStatus === "Approved" &&
      !hasPermission(currentUserRef.current.role, "delete_approved_report")
    ) {
      return { ok: false, error: "Laporan Approved hanya boleh dihapus oleh Kepala Admin." };
    }
    commitStore((prev) => ({
      ...prev,
      reports: prev.reports.filter((r) => r.id !== id),
    }));
    enqueueServerAction("DELETE_REPORT", { reportId: id });
    return { ok: true };
  };

  const generateReportsFromUserData = (): number => {
    if (!hasPermission(currentUserRef.current.role, "manage_reports")) return 0;
    const groups = new Set(
      storeRef.current.enrollments
        .filter((e) => e.status !== "Cancelled")
        .map((e) => `${e.moduleId}::${e.scheduleId || 0}::${e.method}::${e.placementId}::${e.jobPositionId}`)
    );
    enqueueServerAction("GENERATE_REPORTS_FROM_USER_DATA", {});
    return groups.size;
  };

  // ==================== HELPERS ====================

  const getCompanyName = useCallback(
    (id?: number | null) => {
      if (!id || id <= 0) return "Belum Diisi";
      return store.companies.find((c) => c.id === id)?.companyName || "Belum Diisi";
    },
    [store.companies]
  );
  const getPlacementName = useCallback(
    (id?: number | null) => {
      if (!id || id <= 0) return "Belum Diisi";
      return store.placements.find((p) => p.id === id)?.placementName || "Belum Diisi";
    },
    [store.placements]
  );
  const getPositionName = useCallback(
    (id?: number | null) => {
      if (!id || id <= 0) return "Belum Diisi";
      return store.jobPositions.find((jp) => jp.id === id)?.positionName || "Belum Diisi";
    },
    [store.jobPositions]
  );
  const getPositionDepartment = useCallback(
    (id?: number | null) => {
      if (!id || id <= 0) return "Belum Diisi";
      return store.jobPositions.find((jp) => jp.id === id)?.department || "Belum Diisi";
    },
    [store.jobPositions]
  );
  const getLevelName = useCallback(
    (id?: number | null) => {
      if (!id || id <= 0) return "Belum Diisi";
      return store.jobLevels.find((jl) => jl.id === id)?.levelName || "Belum Diisi";
    },
    [store.jobLevels]
  );
  const getUserDivision = useCallback(
    (user?: Pick<UserAccount, "division" | "jobPositionId"> | null) => {
      const explicit = user?.division?.trim();
      if (explicit) return explicit;
      if (user?.jobPositionId && user.jobPositionId > 0) {
        return (
          store.jobPositions.find((jp) => jp.id === user.jobPositionId)?.department ||
          "Belum Diisi"
        );
      }
      return "Belum Diisi";
    },
    [store.jobPositions]
  );
  const getTrainingTitle = useCallback(
    (id: number) => store.trainingNames.find((t) => t.id === id)?.trainingTitle || "Pelatihan Terstruktur",
    [store.trainingNames]
  );
  const getModuleTitle = useCallback(
    (id: number) => store.modules.find((m) => m.id === id)?.moduleTitle || "Modul Standar",
    [store.modules]
  );
  const getUserName = useCallback(
    (id: string) => store.users.find((u) => u.id === id)?.fullName || "System User",
    [store.users]
  );

  const trainers = useMemo(
    () => store.users.filter((u) => u.role === "trainer"),
    [store.users]
  );

  const contextValue = useMemo<LMSContextType>(
    () => ({
      isStoreHydrated,
      sessionCheckError,
      retrySessionHydration,
      storageError,
      clearStorageError,
      actionNotice,
      clearActionNotice,
      refreshStateFromServer,
      currentUser,
      isAuthenticated,
      sessionExpiresAtUnix,
      sessionRemainingSeconds,
      can,
      loginWithRole,
      logout,
      applyAuthenticatedUserAndSnapshot,
      updateOwnProfile,
      companies: store.companies,
      placements: store.placements,
      jobPositions: store.jobPositions,
      jobLevels: store.jobLevels,
      trainingNames: store.trainingNames,
      users: store.users,
      trainers,
      modules: store.modules,
      materials: store.materials,
      moduleEnabledCategories: store.moduleEnabledCategories,
      moduleWeights: store.moduleWeights,
      moduleWeightModes: store.moduleWeightModes,
      schedules: store.schedules,
      quizPackages: store.quizPackages,
      mcQuestions: store.mcQuestions,
      essayPrompts: store.essayPrompts,
      caseTasks: store.caseTasks,
      crosswordClues: store.crosswordClues,
      sopGames: store.sopGames,
      assessmentSubmissions: store.assessmentSubmissions,
      quizAttemptSessions: store.quizAttemptSessions || [],
      enrollments: store.enrollments,
      reports: store.reports,
      auditLogs: store.auditLogs,
      tieredPrograms: store.tieredPrograms || [],
      personalNotesByUserMaterial: store.personalNotesByUserMaterial || {},
      approvalHistories: store.approvalHistories || [],
      assessmentDistributions: store.assessmentDistributions || [],
      trainerCertifications: store.trainerCertifications || [],
      learningAssignments: store.learningAssignments || [],
      materialProgressLogs: store.materialProgressLogs || [],
      serverNotifications,
      unreadServerNotificationCount: serverNotifications.filter((n) => !n.isRead).length,
      refreshServerNotifications,
      markServerNotificationsRead,
      submitForApproval,
      startApprovalReview,
      decideApproval,
      restoreToDraft,
      addMasterCompany,
      updateMasterCompany,
      toggleMasterCompanyStatus,
      addMasterPlacement,
      updateMasterPlacement,
      toggleMasterPlacementStatus,
      addMasterJobPosition,
      updateMasterJobPosition,
      toggleMasterJobPositionStatus,
      addMasterJobLevel,
      updateMasterJobLevel,
      toggleMasterJobLevelStatus,
      addMasterTrainingName,
      updateMasterTrainingName,
      toggleMasterTrainingNameStatus,
      deleteMasterItem,
      bulkDeleteMasterItems,
      bulkToggleMasterStatus,
      importMasterBatch,
      addUserAccount,
      addUserWithAssignment,
      assignLearningModules,
      anonymizeUserPdp,
      importUsersBatch,
      updateUserAccount,
      updateUserAccountDirect,
      toggleUserStatus,
      toggleUserStatusDirect,
      bulkUpdateUserStatus,
      deleteUserAccount,
      bulkDeleteUsers,
      addModule,
      updateModule,
      deleteModule,
      verifyModule,
      addMaterial,
      updateMaterial,
      deleteMaterial,
      reorderMaterials,
      insertQuizAsMaterial,
      toggleMaterialQuizLock,
      insertExamAsMaterial,
      updateMaterialExamGating,
      toggleModuleTaskLock,
      addTieredProgram,
      updateTieredProgram,
      deleteTieredProgram,
      addTieredProgramSession,
      updateTieredProgramSession,
      deleteTieredProgramSession,
      reorderTieredProgramSessions,
      updateModuleAudience,
      updateTieredProgramAudience,
      addTieredSyllabusComponent,
      updateTieredSyllabusComponent,
      deleteTieredSyllabusComponent,
      reorderTieredSyllabusComponents,
      getQuizPackagesForModule,
      createQuizPackage,
      updateQuizPackageModules,
      deleteQuizPackage,
      duplicateQuizPackage,
      getModuleActiveCategories,
      enableModuleCategory,
      removeModuleCategory,
      updateModuleWeights,
      setModuleWeightMode,
      getCategoryQuestionCounts,
      addMcQuestion,
      updateMcQuestion,
      deleteMcQuestion,
      updateMcQuestionWeight,
      equalizeMcQuestionWeights,
      addEssayPrompt,
      updateEssayPrompt,
      deleteEssayPrompt,
      addCaseTask,
      updateCaseTask,
      deleteCaseTask,
      addCrosswordClue,
      deleteCrosswordClue,
      updateCrosswordClueWeight,
      equalizeCrosswordClueWeights,
      cloneCrosswordCluesToModule,
      createSopGameChallenge,
      cloneSopGameToModule,
      updateSopGameStepWeight,
      addSopGameStep,
      deleteSopGameStep,
      equalizeSopGameWeights,
      startQuizAttempt,
      submitQuizAttempt,
      submitExamAttempt,
      updateEnrollmentQuizScore,
      recordAssessmentSubmission,
      updateAssessmentSubmissionScore,
      deleteAssessmentSubmission,
      deleteAssessmentSubmissionsBulk,
      updateAllEnrollmentQuizScores,
      updateTranscriptCategoryLabel,
      upsertManualTranscriptEntry,
      deleteManualTranscriptEntry,
      addSchedule,
      updateSchedule,
      deleteSchedule,
      assignEnrollmentToSchedule,
      removeEnrollmentFromSchedule,
      markBatchAttendance,
      markBulkBatchAttendance,
      hasVerifiedVirtualAttendance,
      selfEnrollInModule,
      addEnrollment,
      importEnrollmentsBatch,
      updateEnrollment,
      deleteEnrollment,
      bulkUpdateEnrollmentStatus,
      revokeCertificate,
      reissueCertificate,
      toggleMaterialComplete,
      recordMaterialProgress,
      saveMaterialNote,
      recordProctoringViolation,
      clearProctoringViolations,
      evaluateEnrollmentEligibility,
      getMaterialLockState,
      getParticipantAttemptCount,
      addReport,
      verifyReport,
      deleteReport,
      generateReportsFromUserData,
      getCompanyName,
      getPlacementName,
      getPositionName,
      getPositionDepartment,
      getLevelName,
      getUserDivision,
      getTrainingTitle,
      getModuleTitle,
      getUserName,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      isStoreHydrated,
      serverNotifications,
      sessionCheckError,
      retrySessionHydration,
      storageError,
      actionNotice,
      currentUser,
      isAuthenticated,
      sessionExpiresAtUnix,
      sessionRemainingSeconds,
      store,
      trainers,
      refreshStateFromServer,
      loginWithRole,
      logout,
      startQuizAttempt,
      submitQuizAttempt,
      submitExamAttempt,
    ]
  );

  return <LMSContext.Provider value={contextValue}>{children}</LMSContext.Provider>;
};

export const useLMS = () => {
  const ctx = useContext(LMSContext);
  if (!ctx) throw new Error("useLMS must be used within an LMSProvider");
  return ctx;
};


