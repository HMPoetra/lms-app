export type UserRole =
  | "kepala_admin"
  | "admin"
  | "trainer"
  | "trainee";

export type GenderType = "Male" | "Female";
export type TrainingMethod = "Online" | "Offline" | "Hybrid";
export type EnrollmentStatus =
  | "Pending"
  | "On Progress"
  | "Completed"
  | "Suspended"
  | "Failed"
  | "Cancelled";
export type DurationUnitType = "Hour" | "Day" | "Month";
export type QuizCategory =
  | "Pilihan Ganda"
  | "Esay"
  | "Tugas"
  | "Games"
  | "Teka Teki Silang";
export type ApprovalStatus =
  | "Draft"
  | "Pending Approval"
  | "Under Review"
  | "Revision Required"
  | "Approved"
  | "Rejected"
  | "Archived"
  | "Pending Verification"
  | "Done";

export type ApprovalEntityType =
  | "module"
  | "program"
  | "quiz"
  | "library"
  | "material";

export type AssessmentDifficulty = "Mudah" | "Sedang" | "Sulit";

export type LearningActivityType =
  | "quiz_pg"
  | "essay_tts"
  | "assignment_tts"
  | "crossword"
  | "sop_ordering"
  | "matching"
  | "drag_drop"
  | "quiz_challenge"
  | "memory"
  | "scenario_case"
  | "problem_solving";

export interface RubricCriterion {
  id: string;
  title: string;
  description?: string;
  maxPoints: number;
  weight?: number;
}

export interface LearningActivityPair {
  id: string;
  left: string;
  right: string;
  explanation?: string;
}

export interface LearningActivityBucketItem {
  id: string;
  label: string;
  category: string;
}

export interface LearningActivityConfig {
  activityType: LearningActivityType;
  difficulty: AssessmentDifficulty;
  scoringRule?: "exact" | "proportional" | "rubric";
  pairs?: LearningActivityPair[];
  categories?: string[];
  bucketItems?: LearningActivityBucketItem[];
  prompt?: string;
  instructions?: string;
  rubricCriteria?: RubricCriterion[];
  evaluationChecklist?: string[];
  expectedApproach?: string;
  allowRetry?: boolean;
}

export interface MasterCompany {
  id: number;
  companyCode: string;
  companyName: string;
  isActive: boolean;
}

export interface MasterPlacement {
  id: number;
  placementName: string;
  region: string;
  isActive: boolean;
}

export interface MasterJobPosition {
  id: number;
  positionName: string;
  department: string;
  isActive: boolean;
}

export interface MasterJobLevel {
  id: number;
  levelName: string;
  levelRank: number;
  isActive: boolean;
}

export interface MasterTrainingName {
  id: number;
  trainingCode: string;
  trainingTitle: string;
  defaultMethod: TrainingMethod;
  isActive: boolean;
}

export type AccountOnboardingStatus =
  | "Pending Profile Completion"
  | "Active"
  | "Suspended";

export type ProfileCompletionStatus = "Incomplete" | "Complete";

export type MaterialPrerequisiteMode =
  | "sequential"
  | "none"
  | "specific_materials"
  | "quiz_pass"
  | "task_approved"
  | "attendance"
  | "evaluation_pass";

export type LearningAssignmentPriority = "Low" | "Normal" | "High" | "Urgent";

export interface LearningAssignmentRecord {
  id: string;
  userId: string;
  moduleId: number;
  enrollmentId?: number;
  sequenceOrder: number;
  startDate?: string;
  dueDate?: string;
  assignedTrainerId?: string;
  priority: LearningAssignmentPriority;
  notes?: string;
  assignmentMode: "initial_onboarding" | "manual_assignment";
  assignedBy: string;
  assignedAt: string;
}

export interface InitialLearningAssignmentModuleInput {
  moduleId: number;
  sequenceOrder: number;
}

export interface InitialLearningAssignmentConfig {
  enabled: boolean;
  modules: InitialLearningAssignmentModuleInput[];
  startDate?: string;
  dueDate?: string;
  assignedTrainerId?: string;
  priority?: LearningAssignmentPriority;
  notes?: string;
}

export interface MaterialProgressLogItem {
  id: number;
  enrollmentId: number;
  userId: string;
  moduleId: number;
  materialId: number;
  eventType:
    | "viewed"
    | "media_heartbeat"
    | "completed"
    | "uncompleted"
    | "blocked_attempt"
    | "unlocked";
  watchedSeconds: number;
  progressPercent: number;
  detail?: string;
  createdAt: string;
}

export interface UserAccount {
  id: string;
  username?: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  role: UserRole;
  gender?: GenderType | null;
  companyId?: number | null;
  placementId?: number | null;
  jobPositionId?: number | null;
  jobLevelId?: number | null;
  division?: string;
  profilePhotoUrl?: string;
  isActive: boolean;
  accountStatus?: AccountOnboardingStatus;
  profileStatus?: ProfileCompletionStatus;
  lastLoginAt?: string;
  nikMasked?: string;
  nikVerified?: boolean;
  profileCompletedAt?: string;
  hasLocalPassword?: boolean;
  pdpConsentAt?: string;
  pdpConsentVersion?: string;
  dataRetentionUntil?: string;
  anonymizedAt?: string;
  password?: string;
  createdAt: string;
}

export type MaterialContentType =
  | "PDF"
  | "Video"
  | "Audio"
  | "Slide"
  | "Text"
  | "Praktik"
  | "Checkpoint"
  | "Kelas Online"
  | "Virtual Meeting"
  | "Quiz"
  | "Exam";

export interface ModuleMaterial {
  id: number;
  moduleId: number;
  materialTitle: string;
  contentType: MaterialContentType;
  contentUrl: string;
  description?: string;
  contentBody?: string;
  sequenceOrder: number;
  estimatedMinutes: number;
  isMandatory?: boolean;
  quizId?: number | string;
  isExam?: boolean;
  requiresAllPriorCompleted?: boolean;
  quizLockType?: "none" | "material" | "virtual_session" | "manual";
  quizIsManuallyUnlocked?: boolean;
  requiredMaterialTitle?: string;
  zoomMeetingTitle?: string;
  examGatingMode?: "all" | "checkpoint" | "none";
  requiredCheckpointOrder?: number;
  requiredCheckpointTitle?: string;
  passingGrade?: number;
  prerequisiteMode?: MaterialPrerequisiteMode;
  prerequisiteMaterialIds?: number[];
  requireQuizPass?: boolean;
  requireTaskApproval?: boolean;
  requireAttendance?: boolean;
  requireEvaluation?: boolean;
  scheduleDate?: string;
  scheduleStartTime?: string;
  scheduleEndTime?: string;
  scheduleId?: number;
}

export interface ParticipantInvitationRule {
  mode: "all" | "targeted";
  matchLogic?: "any" | "all";
  departments: string[];
  jobLevelIds: number[];
  jobPositionIds?: number[];
  companyIds?: number[];
  programIds?: number[];
  scheduleIds?: number[];
  userIds: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface ModuleItem {
  id: number;
  moduleCode: string;
  trainingNameId: number;
  moduleTitle: string;
  syllabusSummary: string;
  learningObjectives?: string;
  category?: string;
  level?: string;
  version?: number;
  ownerTrainerId?: string;
  prerequisiteModuleIds?: number[];
  totalMaterials: number;
  standardHours: number;
  passingGrade: number;
  createdBy: string;
  verificationStatus: ApprovalStatus;
  submittedBy?: string;
  submittedForReviewAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  approvalNotes?: string;
  approvedSnapshotHash?: string;
  createdAt: string;
  lockTaskUntilMaterialsCompleted?: boolean;
  requireSequentialMaterials?: boolean;
  transcriptCategoryLabels?: Partial<Record<QuizCategory, string>>;
  invitedAudience?: ParticipantInvitationRule;
}

export type GradingWeightsMap = Record<QuizCategory, number>;

export type AttendanceStatus = "Hadir" | "Izin" | "Alpha" | "Belum Dicatat";

export interface BatchAttendanceEntry {
  enrollmentId: number;
  status: AttendanceStatus;
  note?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface AttendanceHistoryEntry {
  id: number;
  enrollmentId: number;
  previousStatus: AttendanceStatus;
  newStatus: AttendanceStatus;
  note?: string;
  changedAt: string;
  changedBy: string;
  changedByName: string;
}

export interface TrainingSchedule {
  id: number;
  batchCode: string;
  trainingNameId: number;
  moduleId: number;
  trainerId: string;
  placementId: number;
  method: TrainingMethod;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  durationValue: number;
  durationUnit: DurationUnitType;
  totalHours: number;
  roomOrLink: string;
  maxQuota: number;
  scheduleStatus: EnrollmentStatus;
  participantEnrollmentIds?: number[];
  attendanceMap?: Record<number, BatchAttendanceEntry>;
  attendanceByDate?: Record<string, Record<number, BatchAttendanceEntry>>;
  attendanceHistory?: AttendanceHistoryEntry[];
  overrideUnapprovedReason?: string;
  overrideApprovedBy?: string;
}

export interface MultipleChoiceQuestion {
  id: number;
  moduleId: number;
  quizPackageId?: string;
  question: string;
  options: string[]; // default A - D, dynamic min 2..max 26 (A - Z)
  correctIndex: number;
  weight?: number;
}

export interface EssayPrompt {
  id: number;
  moduleId: number;
  quizPackageId?: string;
  title: string;
  prompt: string;
  rubricKeywords: string[];
}

export interface CaseStudyTask {
  id: number;
  moduleId: number;
  quizPackageId?: string;
  title: string;
  scenario: string;
  deliverables: string[];
}

export interface CrosswordClueItem {
  id: number;
  moduleId: number;
  quizPackageId?: string;
  number: number;
  direction: "ACROSS" | "DOWN";
  word: string;
  wordLength?: number;
  clue: string;
  row: number;
  col: number;
  weight?: number;
}

export interface SopGameChallenge {
  id: number;
  moduleId: number;
  quizPackageId?: string;
  title: string;
  description: string;
  orderedSteps: string[];
  stepWeights?: number[];
}

export interface ModuleQuizPackage {
  id: string;
  moduleId: number;
  linkedModuleIds: number[];
  category: QuizCategory;
  title: string;
  description?: string;
  instructions?: string;
  estimatedMinutes: number;
  passingGrade: number;
  attemptLimit?: number; // undefined or 0 = unlimited
  shareCode?: string;
  createdBy: string;
  createdAt: string;
  approvalStatus?: ApprovalStatus;
  submittedBy?: string;
  submittedForReviewAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  approvalNotes?: string;
  difficulty?: AssessmentDifficulty;
  questionCount?: number;
  startAt?: string;
  endAt?: string;
  activityType?: LearningActivityType;
  rubricCriteria?: RubricCriterion[];
  attachmentUrl?: string;
  submissionFormat?: "file" | "link" | "text" | "file_or_link" | "mixed";
  dueAt?: string;
  invitedAudience?: ParticipantInvitationRule;
  gamesConfig?: LearningActivityConfig;
}

export type WeightingMode = "manual" | "auto";

export interface ModuleArenaWeightConfig {
  categoryMode: WeightingMode;
  quizMode: WeightingMode;
  ttsMode: WeightingMode;
  gamesMode: WeightingMode;
}

export interface AssessmentSubmissionAnswerItem {
  itemNumber?: number;
  label: string;
  userAnswer: string;
  correctAnswer?: string;
  isCorrect: boolean;
}

export interface AssessmentSubmissionRecord {
  id: number;
  moduleId: number;
  quizPackageId?: string;
  category: QuizCategory;
  enrollmentId?: number;
  participantName: string;
  participantUnit: string;
  score: number;
  rawScore?: number;
  weightingMode: WeightingMode;
  detailSummary: string;
  durationSeconds?: number;
  submittedAt: string;
  answers?: AssessmentSubmissionAnswerItem[];
  entrySource?: "form" | "manual_trainer";
  reviewStatus?: "auto" | "pending_review" | "graded";
  suggestedScore?: number;
  gradedBy?: string;
  gradedByName?: string;
  gradedAt?: string;
  isExam?: boolean;
  examMaterialId?: number;
  isRemedial?: boolean;
  remedialNumber?: number;
  attemptNumber?: number;
  scoreBefore?: number;
  scoreAfter?: number;
  previousSubmissionId?: number;
  trainerNote?: string;
}

export interface ManualTranscriptEntry {
  id: number;
  title: string;
  category: QuizCategory | "Manual Lainnya";
  weight: number;
  score: number;
  note?: string;
  addedBy?: string;
  addedByName?: string;
  addedAt: string;
}

export interface CertificateEventEntry {
  id: number;
  serial: string;
  eventType: "issued" | "revoked" | "reissued";
  actorId: string;
  actorName: string;
  reason?: string;
  timestamp: string;
}

export interface QuizAttemptSession {
  id: string;
  enrollmentId: number;
  traineeId: string;
  moduleId: number;
  quizPackageId?: string;
  examMaterialId?: number;
  isExam: boolean;
  startedAt: string;
  expiresAt: string;
  submittedAt?: string;
  status: "active" | "submitted" | "expired";
}

export interface UserTrainingEnrollment {
  id: number;
  traineeId: string;
  scheduleId?: number;
  // 15 Explicit Attributes for /users-data Matrix:
  fullName: string; // 1. Nama
  phoneNumber: string; // 2. Nomor Hp
  jobPositionId?: number | null; // 3. Job Position
  jobLevelId?: number | null; // 4. Job Level
  placementId?: number | null; // 5. Placement
  gender?: GenderType | null; // 6. Gender
  companyId?: number | null; // 7. Company
  trainingNameId: number; // 8. Training Name
  method: TrainingMethod; // 9. Metode
  status: EnrollmentStatus; // 10. Status
  trainerId: string; // 11. Trainer
  durationValue: number; // 12. Duration (angka)
  durationUnit: DurationUnitType; // 12b. Duration Satuan (Hour | Day | Month)
  hours: number; // 13. Hours
  moduleId: number; // 14. Modul
  finalGrade: number; // 15. Penilaian (Auto-calculated)
  quizScores: Record<QuizCategory, number>;
  customCategoryTitles?: Partial<Record<QuizCategory, string>>;
  manualTranscriptEntries?: ManualTranscriptEntry[];
  essayAnswerText?: string;
  taskSubmissionUrl?: string;
  trainerFeedback?: string;
  completedMaterialIds?: number[];
  materialNotes?: Record<number, string>;
  proctoringViolations?: { id: number; type: string; timestamp: string }[];
  finalExamScore?: number;
  finalExamPassed?: boolean;
  finalExamTitle?: string;
  isPassed: boolean;
  certificateNumber?: string;
  certificateStatus?: "valid" | "revoked";
  certificateIssuedAt?: string;
  certificateRevokedAt?: string;
  certificateRevokedReason?: string;
  certificateHistory?: CertificateEventEntry[];
  enrolledAt: string;
}

export interface ReportModuleAccessor {
  key: string;
  name: string;
  unit: string;
  positionName?: string;
  source: "Terdaftar & Materi" | "Quiz / Evaluasi" | "Terdaftar & Evaluasi";
  status: string;
  hours: number;
  score?: number;
  attendanceStatus?: AttendanceStatus;
  enrollmentId?: number;
  accessedCategories?: string[];
}

export interface TrainingReport {
  id: number;
  reportTitle: string;
  reportDate: string;
  method: TrainingMethod;
  placementId: number;
  jobPositionId: number;
  totalParticipants: number;
  totalHours: number;
  totalMaterials: number;
  remarks: string;
  isWeeklyTcReport: boolean;
  documentationUrls: string[];
  verificationStatus: ApprovalStatus;
  createdBy: string;
  verifiedBy?: string;
  verifiedAt?: string;
  revisionNote?: string;
  createdAt: string;
  moduleId?: number;
  moduleCode?: string;
  moduleTitle?: string;
  scheduleId?: number;
  batchCode?: string;
  attendanceRate?: number;
  passRate?: number;
  accessedParticipants?: ReportModuleAccessor[];
}

export interface AuditLogItem {
  id: number;
  userId: string;
  userName: string;
  userRole: UserRole;
  actionType: string;
  targetTable: string;
  entityId?: string;
  oldValues: string;
  newValues: string;
  reason?: string;
  createdAt: string;
}

export interface TieredSessionCaseStudy {
  id: string;
  sourceCaseTaskId?: number;
  title: string;
  scenario: string;
  deliverables: string[];
  isMandatory: boolean;
  passingScore?: number;
}

export type TieredSessionUnlockRule =
  | "open"
  | "previous_session_completed"
  | "scheduled_release";

export interface TieredSessionTrainerProvisions {
  requireModules: boolean;
  requireQuizOrGames: boolean;
  requireCaseStudies: boolean;
  unlockRule: TieredSessionUnlockRule;
  minimumScore?: number;
  releasePeriodLabel?: string;
  trainerNotes?: string;
}

export interface TieredSessionSyllabusComponent {
  id: string;
  kind: "material" | "meeting" | "quiz" | "exam";
  title: string;
  contentType: MaterialContentType;
  contentUrl?: string;
  description?: string;
  contentBody?: string;
  sequenceOrder: number;
  estimatedMinutes: number;
  isMandatory?: boolean;
  moduleId?: number;
  materialId?: number;
  quizId?: string;
  passingGrade?: number;
  examGatingMode?: "all" | "checkpoint" | "none";
  requiredCheckpointOrder?: number;
  requiredCheckpointTitle?: string;
  quizLockType?: "none" | "material" | "virtual_session" | "manual";
  quizIsManuallyUnlocked?: boolean;
  requiredMaterialTitle?: string;
  zoomMeetingTitle?: string;
  scheduleDate?: string;
  scheduleEndDate?: string;
  scheduleStartTime?: string;
  scheduleEndTime?: string;
  scheduleMethod?: TrainingMethod;
  scheduleId?: number;
}

export interface TieredProgramSession {
  id: string;
  sessionNumber: number;
  title: string;
  description?: string;
  estimatedHours: number;
  status: "Draft" | "Published" | "Archived";
  releasedAt?: string;
  moduleIds: number[];
  quizPackageIds: string[];
  caseStudies: TieredSessionCaseStudy[];
  provisions: TieredSessionTrainerProvisions;
  syllabusComponents?: TieredSessionSyllabusComponent[];
  invitedAudience?: ParticipantInvitationRule;
}

export interface TieredSchoolProgram {
  id: number;
  programCode: string;
  title: string;
  description: string;
  targetLevel?: string;
  category?: string;
  ownerTrainerId: string;
  status: "Draft" | "Active" | "Archived";
  approvalStatus?: ApprovalStatus;
  submittedBy?: string;
  submittedForReviewAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  approvalNotes?: string;
  allowPeriodicSessionAdd: boolean;
  sessions: TieredProgramSession[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  invitedAudience?: ParticipantInvitationRule;
  linkedModuleId?: number;
}

export interface ApprovalHistoryEntry {
  id: number;
  entityType: ApprovalEntityType;
  entityId: string;
  entityTitle: string;
  fromStatus: ApprovalStatus;
  toStatus: ApprovalStatus;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  reason?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface PersistentNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: string;
  type: "info" | "success" | "warning" | "error";
  entityType?: string;
  entityId?: string;
  actionUrl?: string;
  isRead: boolean;
  createdAt: string;
  readAt?: string;
}

export interface TrainerCertificationActivitySummary {
  approvedModules: number;
  completedSchedules: number;
  completedMeetings: number;
  recordedHistories: number;
  totalHoursDelivered: number;
}

export interface TrainerCertificateGroupRecord {
  id: string;
  title: string;
  category: string;
  description?: string;
  defaultProgramTitle?: string;
  defaultSubtitle?: string;
  defaultOrganizationName?: string;
  defaultOrganizerText?: string;
  defaultRoleStatement?: string;
  defaultSignerName?: string;
  defaultSignerTitle?: string;
  defaultShowQr?: boolean;
  createdBy: string;
  createdByName?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrainerCertificationRecord {
  id: string;
  groupId?: string;
  certificateNumber: string;
  verificationCode: string;
  trainerId: string;
  trainerName: string;
  positionTitle: string;
  isCustomSpeaker?: boolean;
  programId?: number;
  moduleId?: number;
  category?: string;
  programTitle: string;
  programUrl?: string;
  materialTitle: string;
  trainingDate: string;
  durationHours: number;
  issuerId: string;
  issuerName: string;
  issuedAt: string;
  certificateSubtitle?: string;
  organizationName?: string;
  organizerText?: string;
  roleStatement?: string;
  signerName?: string;
  signerTitle?: string;
  certificateImageMime?: string;
  certificateImageUrl?: string;
  certificateImageUpdatedAt?: string;
  showQrCode?: boolean;
  status: "valid" | "revoked";
  revokedAt?: string;
  revokedBy?: string;
  revokedByName?: string;
  revokedReason?: string;
  activitySummary?: TrainerCertificationActivitySummary;
  createdAt: string;
}

export interface AssessmentDistributionSnapshot {
  id: string;
  quizPackageId: string;
  moduleId: number;
  title: string;
  category: QuizCategory;
  activityType?: LearningActivityType;
  targetConfig: ParticipantInvitationRule;
  matchedUserIds: string[];
  matchedCount: number;
  status: "published" | "superseded" | "archived";
  publishedBy: string;
  publishedByName: string;
  publishedAt: string;
  notes?: string;
}

export interface LMSStoreSnapshot {
  schemaVersion: number;
  users: UserAccount[];
  companies: MasterCompany[];
  placements: MasterPlacement[];
  jobPositions: MasterJobPosition[];
  jobLevels: MasterJobLevel[];
  trainingNames: MasterTrainingName[];
  modules: ModuleItem[];
  materials: ModuleMaterial[];
  moduleEnabledCategories: Record<number, QuizCategory[]>;
  moduleWeights: Record<number, GradingWeightsMap>;
  moduleWeightModes: Record<number, ModuleArenaWeightConfig>;
  schedules: TrainingSchedule[];
  quizPackages: ModuleQuizPackage[];
  mcQuestions: MultipleChoiceQuestion[];
  essayPrompts: EssayPrompt[];
  caseTasks: CaseStudyTask[];
  crosswordClues: CrosswordClueItem[];
  sopGames: SopGameChallenge[];
  assessmentSubmissions: AssessmentSubmissionRecord[];
  quizAttemptSessions?: QuizAttemptSession[];
  enrollments: UserTrainingEnrollment[];
  reports: TrainingReport[];
  auditLogs: AuditLogItem[];
  tieredPrograms?: TieredSchoolProgram[];
  personalNotesByUserMaterial?: Record<string, Record<number, string>>;
  approvalHistories?: ApprovalHistoryEntry[];
  assessmentDistributions?: AssessmentDistributionSnapshot[];
  trainerCertifications?: TrainerCertificationRecord[];
  learningAssignments?: LearningAssignmentRecord[];
  materialProgressLogs?: MaterialProgressLogItem[];
}

