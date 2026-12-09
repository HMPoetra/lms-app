import type { QuizCategory } from "./lms-types";
import type { VirtualRoomStatus } from "./meeting-types";

export interface HistoryMeetingSnapshot {
  roomCode: string;
  roomName: string;
  roomStatus: VirtualRoomStatus;
  hostName: string;
  startedAt: string | null;
  endedAt: string | null;
  joinedParticipantCount: number;
  participantNames: string[];
  messageCount: number;
}

export interface HistoryQuizSnapshot {
  quizPackageId: string;
  title: string;
  category: QuizCategory;
  passingGrade: number;
  submissionCount: number;
  uniqueParticipantCount: number;
  averageScore: number | null;
}

export type HistoryResourceCategory =
  | "video"
  | "pdf"
  | "modul_kerja"
  | "tutorial"
  | "slide"
  | "text"
  | "praktik"
  | "lainnya";

export interface HistoryResourceSnapshot {
  id: string;
  sourceType: "library" | "material" | "custom";
  libraryItemId?: number | null;
  resourceId?: string | null;
  materialId?: number | null;
  category: HistoryResourceCategory;
  title: string;
  parentTitle?: string;
  division?: string;
  contentUrl: string;
  fileName: string | null;
  contentBody: string;
  usageCount?: number;
}

export interface ModuleTrainingHistoryRecord {
  id: number;
  moduleId: number;
  moduleCode?: string;
  moduleTitle?: string;
  sessionTitle: string;
  trainingDate: string;
  scheduleId: number | null;
  batchCode: string | null;
  instructorName: string;
  summaryNotes: string;
  meetings: HistoryMeetingSnapshot[];
  quizzes: HistoryQuizSnapshot[];
  resources: HistoryResourceSnapshot[];
  participantCount: number;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  canEdit?: boolean;
  canDelete?: boolean;
}

export interface HistoryMeetingSourceItem extends HistoryMeetingSnapshot {
  id: string;
  roomDescription: string;
  createdAt: string;
}

export interface HistoryQuizSourceItem extends HistoryQuizSnapshot {
  linkedModuleIds: number[];
  isUsed: boolean;
}

export interface HistoryMaterialSourceItem {
  id: string;
  materialId: number;
  moduleId: number;
  moduleCode: string;
  moduleTitle: string;
  title: string;
  contentType: string;
  category: HistoryResourceCategory;
  contentUrl: string;
  contentBody: string;
  completedByCount: number;
  isUsed: boolean;
}

export interface HistoryLibrarySourceItem {
  id: string;
  libraryItemId: number;
  resourceId: string;
  parentTitle: string;
  division: string;
  title: string;
  category: "video" | "pdf" | "modul_kerja" | "tutorial";
  contentUrl: string;
  fileName: string | null;
  contentBody: string;
  viewCount: number;
  isUsed: boolean;
  updatedAt: string;
}

export interface HistoryScheduleSourceItem {
  id: number;
  moduleId: number;
  batchCode: string;
  startDate: string;
  endDate: string;
  method: string;
  participantCount: number;
  scheduleStatus: string;
}

export interface ModuleHistorySourcesPayload {
  meetings: HistoryMeetingSourceItem[];
  quizzes: HistoryQuizSourceItem[];
  materials: HistoryMaterialSourceItem[];
  libraryResources: HistoryLibrarySourceItem[];
  schedules: HistoryScheduleSourceItem[];
}
