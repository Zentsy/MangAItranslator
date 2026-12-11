export type BatchMode = "safe" | "fast" | "ultra";

export type BatchPageStatus =
  | "queued"
  | "preparing"
  | "translating"
  | "saving"
  | "completed"
  | "completed_empty"
  | "failed"
  | "skipped"
  | "cancelled";

export type BatchRunStatus =
  | "idle"
  | "running"
  | "paused"
  | "cooldown"
  | "completed"
  | "completed_with_errors"
  | "cancelled";

export type BatchSelectionScope =
  | { kind: "untranslated" }
  | { kind: "all"; overwriteCompleted: boolean }
  | { kind: "range"; startPage: number; endPage: number; overwriteCompleted: boolean }
  | { kind: "nextN"; fromIndex: number; count: number; overwriteCompleted?: boolean };

export interface BatchPageItemState {
  pageId: string;
  pageIndex: number;
  pageName: string;
  status: BatchPageStatus;
  attempts: number;
  errorMessage?: string;
  errorCode?: string;
  blocksCount?: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface BatchRunSnapshot {
  runId: string;
  projectId: string;
  status: BatchRunStatus;
  mode: BatchMode;
  targetConcurrency: number;
  currentConcurrency: number;
  activeWorkers: number;
  totalSelected: number;
  queuedCount: number;
  completedCount: number;
  completedEmptyCount: number;
  failedCount: number;
  skippedCount: number;
  cancelledCount: number;
  cooldownUntil: number | null;
  cooldownReason: string | null;
  pauseReason: string | null;
  fatalError: { code: string; message: string } | null;
  pagesPerMinute: number;
  etaSeconds: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  items: BatchPageItemState[];
}
