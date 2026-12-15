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
  | "Pending Verification"
  | "Approved"
  | "Done"
  | "Rejected"
  | "Archived";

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

export interface UserAccount {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  role: UserRole;
  gender: GenderType;
  companyId: number;
  placementId: number;
  jobPositionId: number;
  jobLevelId: number;
  division?: string;
  profilePhotoUrl?: string;
  isActive: boolean;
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
  scheduleDate?: string;
  scheduleStartTime?: string;
  scheduleEndTime?: string;
  scheduleId?: number;
}

export interface ParticipantInvitationRule {
  mode: "all" | "targeted";
  departments: string[];
  jobLevelIds: number[];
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
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  lockTaskUntilMaterialsCompleted?: boolean;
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
  jobPositionId: number; // 3. Job Position
  jobLevelId: number; // 4. Job Level
  placementId: number; // 5. Placement
  gender: GenderType; // 6. Gender
  companyId: number; // 7. Company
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
  allowPeriodicSessionAdd: boolean;
  sessions: TieredProgramSession[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  invitedAudience?: ParticipantInvitationRule;
  linkedModuleId?: number;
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
}

