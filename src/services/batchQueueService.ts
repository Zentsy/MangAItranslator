import type {
  BatchMode,
  BatchPageItemState,
  BatchPageStatus,
  BatchRunSnapshot,
  BatchRunStatus,
  BatchSelectionScope,
} from "../types/batch";
import { classifyUnknownTranslationError } from "./translationErrors";

export type BatchEngineId = "gemini" | "chatgpt" | "ollama" | "openaiCompatible";
export type BatchOpenAiProviderId = "openrouter" | "lmstudio" | "groq";
export type BatchOpenRouterMode = "auto-free" | "manual";

export interface ProviderRateProfile {
  defaultConcurrency: number;
  maxConcurrency: number;
  minIntervalMs: number;
  modeConcurrency: Record<BatchMode, number>;
  modeIntervalMs: Record<BatchMode, number>;
  supportsUltra: boolean;
  rpdWarningThreshold?: number;
  maxBase64Bytes?: number;
  notes: string[];
}

export interface ProviderRateProfileParams {
  engine: BatchEngineId;
  openAiProvider?: BatchOpenAiProviderId;
  openRouterModelMode?: BatchOpenRouterMode;
  modelId?: string;
  paidTierOverride?: boolean;
}

export function getProviderRateProfile(params: ProviderRateProfileParams): ProviderRateProfile {
  const { engine, openAiProvider, openRouterModelMode, modelId, paidTierOverride = false } = params;
  const normalizedModelId = (modelId ?? "").toLowerCase();

  if (engine === "gemini") {
    if (paidTierOverride) {
      return {
        defaultConcurrency: 3,
        maxConcurrency: 5,
        minIntervalMs: 150,
        modeConcurrency: { safe: 1, fast: 3, ultra: 5 },
        modeIntervalMs: { safe: 350, fast: 200, ultra: 150 },
        supportsUltra: true,
        notes: [
          "Modo Tier Pago (Tier 1+) ativo: libera até 5 workers simultâneos com controle AIMD automático.",
        ],
      };
    }

    return {
      defaultConcurrency: 1,
      maxConcurrency: 3,
      minIntervalMs: 500,
      modeConcurrency: { safe: 1, fast: 2, ultra: 3 },
      modeIntervalMs: { safe: 1500, fast: 900, ultra: 500 },
      supportsUltra: true,
      notes: [
        "Gemini Free Tier possui limites de RPM/RPD mais curtos. Se houver 429, o motor reduz a concorrência automaticamente (AIMD).",
      ],
    };
  }

  if (engine === "chatgpt") {
    return {
      defaultConcurrency: 1,
      maxConcurrency: 3,
      minIntervalMs: 500,
      modeConcurrency: { safe: 1, fast: 2, ultra: 3 },
      modeIntervalMs: { safe: 1200, fast: 800, ultra: 500 },
      supportsUltra: true,
      notes: [
        "O uso via conta ChatGPT compartilha a janela de 5 horas do plano Plus/Pro e o teto semanal de apps conectados.",
        "Se atingir USAGE_LIMIT_EXCEEDED, o lote pausa imediatamente preservando todas as páginas já traduzidas.",
      ],
    };
  }

  if (engine === "ollama" || (engine === "openaiCompatible" && openAiProvider === "lmstudio")) {
    const providerLabel = engine === "ollama" ? "Ollama" : "LM Studio";
    return {
      defaultConcurrency: 1,
      maxConcurrency: 1,
      minIntervalMs: 0,
      modeConcurrency: { safe: 1, fast: 1, ultra: 1 },
      modeIntervalMs: { safe: 0, fast: 0, ultra: 0 },
      supportsUltra: false,
      notes: [
        `${providerLabel} roda na sua GPU/VRAM local: requisições paralelas competem pela mesma memória de vídeo e reduzem o throughput.`,
        "A concorrência permanece travada em 1× para máxima estabilidade e continuidade narrativa exata.",
      ],
    };
  }

  if (engine === "openaiCompatible" && openAiProvider === "groq") {
    return {
      defaultConcurrency: 1,
      maxConcurrency: 3,
      minIntervalMs: 1500,
      modeConcurrency: { safe: 1, fast: 2, ultra: 3 },
      modeIntervalMs: { safe: 4000, fast: 2500, ultra: 1500 },
      supportsUltra: true,
      maxBase64Bytes: 3_600_000,
      notes: [
        "Groq possui limite rigoroso de TPM (tokens por minuto) e payload máximo de imagem (~4 MB; compressão adaptativa para 3,6 MB ativa).",
      ],
    };
  }

  // OpenRouter (Free vs Paid)
  const isOpenRouterFree =
    openRouterModelMode === "auto-free" ||
    normalizedModelId === "openrouter:auto-free-vision" ||
    normalizedModelId === "openrouter/free" ||
    normalizedModelId.endsWith(":free");

  if (isOpenRouterFree && !paidTierOverride) {
    return {
      defaultConcurrency: 1,
      maxConcurrency: 2,
      minIntervalMs: 2500,
      modeConcurrency: { safe: 1, fast: 2, ultra: 2 },
      modeIntervalMs: { safe: 3500, fast: 2500, ultra: 2500 },
      supportsUltra: false,
      rpdWarningThreshold: 50,
      notes: [
        "Modelos gratuitos do OpenRouter (:free / Auto Grátis) costumam limitar a ~20 RPM e ~50 requisições por dia (RPD).",
        "Concorrência máxima limitada a 2× para evitar esgotar a fila pública gratuita.",
      ],
    };
  }

  return {
    defaultConcurrency: 3,
    maxConcurrency: 5,
    minIntervalMs: 150,
    modeConcurrency: { safe: 1, fast: 3, ultra: 5 },
    modeIntervalMs: { safe: 400, fast: 250, ultra: 150 },
    supportsUltra: true,
    notes: [
      "OpenRouter (modelo pago/manual): suporta paralelismo ULTRA de até 5× com adaptação AIMD a limites de provedor.",
    ],
  };
}

export interface BatchTargetPageInput {
  id: string;
  name: string;
  status: "pending" | "completed";
}

export interface ResolvedBatchTargets {
  queued: BatchPageItemState[];
  skipped: BatchPageItemState[];
  all: BatchPageItemState[];
}

export function resolveTargetPages(
  pages: BatchTargetPageInput[],
  scope: BatchSelectionScope
): ResolvedBatchTargets {
  if (pages.length === 0) {
    return { queued: [], skipped: [], all: [] };
  }

  const queued: BatchPageItemState[] = [];
  const skipped: BatchPageItemState[] = [];
  const all: BatchPageItemState[] = [];

  const pushPage = (page: BatchTargetPageInput, pageIndex: number, shouldQueue: boolean) => {
    const item: BatchPageItemState = {
      pageId: page.id,
      pageIndex,
      pageName: page.name,
      status: shouldQueue ? "queued" : "skipped",
      attempts: 0,
    };

    all.push(item);
    if (shouldQueue) {
      queued.push(item);
    } else {
      skipped.push(item);
    }
  };

  if (scope.kind === "untranslated") {
    pages.forEach((page, index) => {
      pushPage(page, index, page.status !== "completed");
    });
    return { queued, skipped, all };
  }

  if (scope.kind === "all") {
    pages.forEach((page, index) => {
      const shouldQueue = scope.overwriteCompleted || page.status !== "completed";
      pushPage(page, index, shouldQueue);
    });
    return { queued, skipped, all };
  }

  if (scope.kind === "range") {
    const rawStart = Math.min(scope.startPage, scope.endPage);
    const rawEnd = Math.max(scope.startPage, scope.endPage);
    const clampedStart = Math.max(1, Math.min(pages.length, Math.trunc(rawStart)));
    const clampedEnd = Math.max(1, Math.min(pages.length, Math.trunc(rawEnd)));

    if (rawEnd < 1 || rawStart > pages.length) {
      return { queued: [], skipped: [], all: [] };
    }

    for (let index = clampedStart - 1; index <= clampedEnd - 1; index += 1) {
      const page = pages[index];
      const shouldQueue = scope.overwriteCompleted || page.status !== "completed";
      pushPage(page, index, shouldQueue);
    }
    return { queued, skipped, all };
  }

  // scope.kind === "nextN"
  const safeFrom = Math.max(0, Math.min(pages.length, Math.trunc(scope.fromIndex)));
  const safeCount = Math.max(0, Math.trunc(scope.count));
  const endExclusive = Math.min(pages.length, safeFrom + safeCount);
  const overwrite = scope.overwriteCompleted ?? true;

  for (let index = safeFrom; index < endExclusive; index += 1) {
    const page = pages[index];
    const shouldQueue = overwrite || page.status !== "completed";
    pushPage(page, index, shouldQueue);
  }

  return { queued, skipped, all };
}

export interface BatchRunEstimateOptions {
  secondPassEnabled: boolean;
  thinkingEnabled: boolean;
}

export interface BatchRunEstimate {
  targetConcurrency: number;
  minIntervalMs: number;
  estimatedRequests: number;
  estimatedSecondsMin: number;
  estimatedSecondsMax: number;
  warnings: string[];
}

export function estimateBatchRun(
  pageCount: number,
  profile: ProviderRateProfile,
  mode: BatchMode,
  options: BatchRunEstimateOptions
): BatchRunEstimate {
  const safePageCount = Math.max(0, Math.trunc(pageCount));
  const targetConcurrency = Math.max(
    1,
    Math.min(profile.maxConcurrency, profile.modeConcurrency[mode] ?? profile.defaultConcurrency)
  );
  const minIntervalMs = Math.max(0, profile.modeIntervalMs[mode] ?? profile.minIntervalMs);
  const requestsPerPage = options.secondPassEnabled ? 2 : 1;
  const estimatedRequests = safePageCount * requestsPerPage;

  const isLocal = !profile.supportsUltra && profile.maxConcurrency === 1 && profile.minIntervalMs === 0;
  const singleReqMinSec = isLocal
    ? options.thinkingEnabled
      ? 14
      : 8
    : options.thinkingEnabled
      ? 6.5
      : 3.5;
  const singleReqMaxSec = isLocal
    ? options.thinkingEnabled
      ? 35
      : 20
    : options.thinkingEnabled
      ? 16
      : 9;

  const perPageMinSec = Math.max(
    (minIntervalMs * requestsPerPage) / 1000,
    (singleReqMinSec * requestsPerPage) / targetConcurrency
  );
  const perPageMaxSec = Math.max(
    (minIntervalMs * requestsPerPage) / 1000,
    (singleReqMaxSec * requestsPerPage) / targetConcurrency
  );

  const estimatedSecondsMin =
    safePageCount === 0 ? 0 : Math.max(1, Math.round(safePageCount * perPageMinSec));
  const estimatedSecondsMax =
    safePageCount === 0
      ? 0
      : Math.max(estimatedSecondsMin + 1, Math.round(safePageCount * perPageMaxSec));

  const warnings: string[] = [];

  if (options.secondPassEnabled) {
    warnings.push(
      `2ª Passada ativada: este lote consumirá ${estimatedRequests} requisições (2× por página).`
    );
  }

  if (
    profile.rpdWarningThreshold !== undefined &&
    estimatedRequests > profile.rpdWarningThreshold
  ) {
    warnings.push(
      `Estimativa de ${estimatedRequests} requisições excede o limite diário aproximado de ${profile.rpdWarningThreshold} RPD deste provedor gratuito.`
    );
  }

  if (!profile.supportsUltra && mode === "ultra") {
    warnings.push(
      `Este provedor limita a concorrência máxima a ${targetConcurrency}× mesmo no modo ULTRA.`
    );
  }

  if (safePageCount >= 50) {
    warnings.push(
      `Lote extenso (${safePageCount} páginas): cada página é salva individualmente em SQLite assim que conclui; você pode minimizar o painel e revisar páginas prontas enquanto o lote roda.`
    );
  }

  return {
    targetConcurrency,
    minIntervalMs,
    estimatedRequests,
    estimatedSecondsMin,
    estimatedSecondsMax,
    warnings,
  };
}

export interface AdaptiveRateControllerOptions {
  targetConcurrency: number;
  minIntervalMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  recoveryThreshold?: number;
  rpdPauseCycleThreshold?: number;
  random?: () => number;
}

export interface RateLimitDecision {
  shouldAutoPauseRpd: boolean;
  waitMs: number;
  isNewCycle: boolean;
}

export class AdaptiveRateController {
  readonly targetConcurrency: number;
  currentConcurrency: number;
  readonly minIntervalMs: number;
  cooldownUntil: number | null = null;
  consecutiveSuccesses = 0;
  consecutiveRateLimitCycles = 0;
  lastCycleCooldownAt: number | null = null;

  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly recoveryThreshold: number;
  private readonly rpdPauseCycleThreshold: number;
  private readonly random: () => number;

  constructor(options: AdaptiveRateControllerOptions) {
    this.targetConcurrency = Math.max(1, Math.trunc(options.targetConcurrency));
    this.currentConcurrency = this.targetConcurrency;
    this.minIntervalMs = Math.max(0, options.minIntervalMs ?? 0);
    this.baseBackoffMs = Math.max(0, options.baseBackoffMs ?? 1500);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options.maxBackoffMs ?? 90_000);
    this.recoveryThreshold = Math.max(1, options.recoveryThreshold ?? 6);
    this.rpdPauseCycleThreshold = Math.max(1, options.rpdPauseCycleThreshold ?? 3);
    this.random = options.random ?? Math.random;
  }

  onSuccess(): void {
    this.consecutiveSuccesses += 1;
    this.consecutiveRateLimitCycles = 0;
    this.lastCycleCooldownAt = null;

    if (this.consecutiveSuccesses >= this.recoveryThreshold) {
      this.consecutiveSuccesses = 0;
      if (this.currentConcurrency < this.targetConcurrency) {
        this.currentConcurrency = Math.min(
          this.targetConcurrency,
          this.currentConcurrency + 1
        );
      }
    }
  }

  onRateLimit(now: number, retryAfterMs?: number): RateLimitDecision {
    // Multiplicative decrease (AIMD)
    this.currentConcurrency = Math.max(1, Math.floor(this.currentConcurrency / 2));
    this.consecutiveSuccesses = 0;

    // Only count as a new RPD cooldown cycle if we are outside the active cooldown window
    // (prevents concurrent in-flight thundering herd 429s from triggering false RPD auto-pause).
    const isNewCycle = this.lastCycleCooldownAt === null || now >= this.lastCycleCooldownAt;
    if (isNewCycle) {
      this.consecutiveRateLimitCycles += 1;
    }

    const exponent = Math.max(0, this.consecutiveRateLimitCycles - 1);
    const exponentialBackoff = this.baseBackoffMs * Math.pow(2, exponent);
    const jitterCap = Math.min(500, Math.max(0, this.baseBackoffMs * 0.25));
    const jitter = Math.round(this.random() * jitterCap);
    const waitMs = Math.min(
      this.maxBackoffMs,
      Math.max(0, Math.round(Math.max(retryAfterMs ?? 0, exponentialBackoff + jitter)))
    );

    const nextCooldownUntil = now + waitMs;
    this.cooldownUntil = Math.max(this.cooldownUntil ?? 0, nextCooldownUntil);

    if (isNewCycle || this.lastCycleCooldownAt === null) {
      this.lastCycleCooldownAt = this.cooldownUntil;
    } else {
      this.lastCycleCooldownAt = Math.max(this.lastCycleCooldownAt, this.cooldownUntil);
    }

    const shouldAutoPauseRpd =
      isNewCycle && this.consecutiveRateLimitCycles >= this.rpdPauseCycleThreshold;

    return {
      shouldAutoPauseRpd,
      waitMs,
      isNewCycle,
    };
  }

  resetCooldown(): void {
    this.cooldownUntil = null;
  }

  resetCycles(): void {
    this.consecutiveRateLimitCycles = 0;
    this.lastCycleCooldownAt = null;
    this.cooldownUntil = null;
  }
}

export interface BatchQueueDeps<TPrepared, TResult> {
  preparePage: (pageId: string, pageIndex: number, signal: AbortSignal) => Promise<TPrepared>;
  translatePage: (
    pageId: string,
    pageIndex: number,
    prepared: TPrepared,
    ancestorContext: string | null,
    signal: AbortSignal
  ) => Promise<TResult>;
  checkpointPage: (
    pageId: string,
    pageIndex: number,
    result: TResult
  ) => Promise<{ blocksCount: number }>;
  getAncestorContext: (pageIndex: number) => string | null;
  onPageStatusChange?: (pageId: string, status: BatchPageStatus, error?: string) => void;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
}

export interface BatchQueueEngineConfig {
  runId?: string;
  projectId: string;
  mode: BatchMode;
  items: BatchPageItemState[];
  targetConcurrency: number;
  minIntervalMs?: number;
  maxPageRateLimitRetries?: number;
  maxTransientRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  recoveryThreshold?: number;
  rpdPauseCycleThreshold?: number;
  snapshotThrottleMs?: number;
}

const defaultSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (ms <= 0 || signal?.aborted) {
      resolve();
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal?.addEventListener("abort", onAbort, { once: true });
  });

const RPD_AUTO_PAUSE_MESSAGE =
  "Possível limite diário (RPD) ou cota do provedor atingida após 3 ciclos de 429. Troque o motor/chave ou aguarde antes de retomar.";

export class BatchQueueEngine<TPrepared = unknown, TResult = unknown> {
  private readonly runId: string;
  private readonly projectId: string;
  private readonly mode: BatchMode;
  private readonly deps: BatchQueueDeps<TPrepared, TResult>;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly rateController: AdaptiveRateController;
  private readonly maxPageRateLimitRetries: number;
  private readonly maxTransientRetries: number;
  private readonly snapshotThrottleMs: number;

  private status: BatchRunStatus = "idle";
  private items: BatchPageItemState[];
  private itemById: Map<string, BatchPageItemState>;
  private queuedPageIds: string[] = [];
  private activeControllers = new Map<string, AbortController>();
  private pageRateLimitRetries = new Map<string, number>();
  private pageTransientRetries = new Map<string, number>();

  private cooldownReason: string | null = null;
  private pauseReason: string | null = null;
  private fatalError: { code: string; message: string } | null = null;
  private startedAt: number | null = null;
  private finishedAt: number | null = null;
  private lastDispatchAt = 0;

  // Throughput EWMA tracking
  private lastThroughputMarkAt: number | null = null;
  private ewmaMsPerPage: number | null = null;
  private completedSamples = 0;

  // Event-driven wake control (no polling loop)
  private wakeController: AbortController | null = null;
  private wakeTargetTime: number | null = null;

  // Listeners & snapshot throttling
  private listeners = new Set<(snapshot: BatchRunSnapshot) => void>();
  private lastEmitAt = 0;
  private pendingEmitTimer: ReturnType<typeof setTimeout> | null = null;

  // Idle completion resolvers
  private idleResolvers: Array<(snapshot: BatchRunSnapshot) => void> = [];

  constructor(config: BatchQueueEngineConfig, deps: BatchQueueDeps<TPrepared, TResult>) {
    this.runId =
      config.runId ??
      `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.projectId = config.projectId;
    this.mode = config.mode;
    this.deps = deps;
    this.now = deps.now ?? (() => Date.now());
    this.sleep = deps.sleep ?? defaultSleep;
    this.maxPageRateLimitRetries = Math.max(0, config.maxPageRateLimitRetries ?? 4);
    this.maxTransientRetries = Math.max(0, config.maxTransientRetries ?? 1);
    this.snapshotThrottleMs = Math.max(0, config.snapshotThrottleMs ?? 50);

    this.rateController = new AdaptiveRateController({
      targetConcurrency: config.targetConcurrency,
      minIntervalMs: config.minIntervalMs ?? 0,
      baseBackoffMs: config.baseBackoffMs ?? 1500,
      maxBackoffMs: config.maxBackoffMs ?? 90_000,
      recoveryThreshold: config.recoveryThreshold ?? 6,
      rpdPauseCycleThreshold: config.rpdPauseCycleThreshold ?? 3,
      random: deps.random,
    });

    this.items = config.items
      .map((item) => ({ ...item }))
      .sort((a, b) => a.pageIndex - b.pageIndex);
    this.itemById = new Map(this.items.map((item) => [item.pageId, item]));
    this.queuedPageIds = this.items
      .filter((item) => item.status === "queued")
      .map((item) => item.pageId);
  }

  subscribe(listener: (snapshot: BatchRunSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): BatchRunSnapshot {
    let queuedCount = 0;
    let completedCount = 0;
    let completedEmptyCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let cancelledCount = 0;

    for (const item of this.items) {
      switch (item.status) {
        case "queued":
          queuedCount += 1;
          break;
        case "completed":
          completedCount += 1;
          break;
        case "completed_empty":
          completedEmptyCount += 1;
          break;
        case "failed":
          failedCount += 1;
          break;
        case "skipped":
          skippedCount += 1;
          break;
        case "cancelled":
          cancelledCount += 1;
          break;
        default:
          break;
      }
    }

    const activeWorkers = this.activeControllers.size;
    const totalSelected = this.items.length - skippedCount;
    const remainingWork = queuedCount + activeWorkers;

    const pagesPerMinute =
      this.ewmaMsPerPage !== null && this.ewmaMsPerPage > 0 && this.completedSamples > 0
        ? Number((60_000 / this.ewmaMsPerPage).toFixed(1))
        : 0;

    let etaSeconds: number | null = null;
    if (remainingWork === 0) {
      etaSeconds = 0;
    } else if (pagesPerMinute > 0) {
      etaSeconds = Math.max(1, Math.round((remainingWork / pagesPerMinute) * 60));
    }

    return {
      runId: this.runId,
      projectId: this.projectId,
      status: this.status,
      mode: this.mode,
      targetConcurrency: this.rateController.targetConcurrency,
      currentConcurrency: this.rateController.currentConcurrency,
      activeWorkers,
      totalSelected,
      queuedCount,
      completedCount,
      completedEmptyCount,
      failedCount,
      skippedCount,
      cancelledCount,
      cooldownUntil: this.rateController.cooldownUntil,
      cooldownReason: this.cooldownReason,
      pauseReason: this.pauseReason,
      fatalError: this.fatalError ? { ...this.fatalError } : null,
      pagesPerMinute,
      etaSeconds,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      items: this.items.map((item) => ({ ...item })),
    };
  }

  start(): Promise<BatchRunSnapshot> {
    if (this.status === "running" || this.status === "cooldown") {
      return this.waitForIdle();
    }

    if (this.status === "paused") {
      return this.resume();
    }

    const startTime = this.now();
    this.startedAt = this.startedAt ?? startTime;
    this.lastThroughputMarkAt = startTime;
    this.finishedAt = null;
    this.pauseReason = null;
    this.cooldownReason = null;
    this.fatalError = null;
    this.status = "running";

    const idlePromise = this.waitForIdle();
    this.emitSnapshot(true);
    this.pump();
    return idlePromise;
  }

  waitForIdle(): Promise<BatchRunSnapshot> {
    const isIdleState =
      this.status === "idle" ||
      this.status === "completed" ||
      this.status === "completed_with_errors" ||
      this.status === "cancelled" ||
      this.status === "paused";

    if (isIdleState && this.activeControllers.size === 0) {
      return Promise.resolve(this.getSnapshot());
    }

    return new Promise<BatchRunSnapshot>((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  pause(reason?: string): void {
    if (this.status !== "running" && this.status !== "cooldown") {
      return;
    }

    this.cancelWakeTimer();
    this.status = "paused";
    this.pauseReason = reason ?? "Lote pausado pelo usuário.";
    this.cooldownReason = null;
    this.rateController.resetCooldown();
    this.emitSnapshot(true);

    if (this.activeControllers.size === 0) {
      this.resolveIdle();
    }
  }

  resume(): Promise<BatchRunSnapshot> {
    if (this.status !== "paused" && this.status !== "cooldown") {
      return this.waitForIdle();
    }

    this.cancelWakeTimer();
    this.pauseReason = null;
    this.fatalError = null;
    this.cooldownReason = null;
    this.rateController.resetCycles();
    this.lastThroughputMarkAt = this.now();
    this.status = "running";

    const idlePromise = this.waitForIdle();
    this.emitSnapshot(true);
    this.pump();
    return idlePromise;
  }

  cancel(): void {
    if (this.status === "cancelled" && this.activeControllers.size === 0) {
      return;
    }

    this.cancelWakeTimer();
    const cancelTime = this.now();
    this.status = "cancelled";
    this.pauseReason = null;
    this.cooldownReason = null;
    this.rateController.resetCooldown();
    this.finishedAt = cancelTime;

    for (const pageId of this.queuedPageIds) {
      const item = this.itemById.get(pageId);
      if (item && item.status === "queued") {
        item.status = "cancelled";
        item.finishedAt = cancelTime;
        this.deps.onPageStatusChange?.(pageId, "cancelled");
      }
    }
    this.queuedPageIds = [];

    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }

    this.emitSnapshot(true);
    if (this.activeControllers.size === 0) {
      this.resolveIdle();
    }
  }

  retryFailed(): Promise<BatchRunSnapshot> {
    if (this.status === "running" || this.status === "cooldown") {
      return this.waitForIdle();
    }

    const failedItems = this.items.filter((item) => item.status === "failed");
    if (failedItems.length === 0) {
      return Promise.resolve(this.getSnapshot());
    }

    this.cancelWakeTimer();

    for (const item of failedItems) {
      item.status = "queued";
      item.attempts = 0;
      item.errorMessage = undefined;
      item.errorCode = undefined;
      item.startedAt = undefined;
      item.finishedAt = undefined;
      this.pageRateLimitRetries.delete(item.pageId);
      this.pageTransientRetries.delete(item.pageId);
      this.enqueueOrdered(item.pageId);
      this.deps.onPageStatusChange?.(item.pageId, "queued");
    }

    this.fatalError = null;
    this.pauseReason = null;
    this.cooldownReason = null;
    this.finishedAt = null;
    this.rateController.resetCycles();
    this.lastThroughputMarkAt = this.now();
    this.status = "running";

    const idlePromise = this.waitForIdle();
    this.emitSnapshot(true);
    this.pump();
    return idlePromise;
  }

  skipCooldown(): void {
    if (this.status !== "cooldown" && this.rateController.cooldownUntil === null) {
      return;
    }

    this.cancelWakeTimer();
    this.rateController.resetCooldown();
    this.cooldownReason = null;
    this.lastThroughputMarkAt = this.now();

    if (this.status === "cooldown") {
      this.status = "running";
    }

    this.emitSnapshot(true);
    this.pump();
  }

  private enqueueOrdered(pageId: string): void {
    if (this.queuedPageIds.includes(pageId)) {
      return;
    }

    const target = this.itemById.get(pageId);
    if (!target) {
      return;
    }

    const insertIdx = this.queuedPageIds.findIndex((existingId) => {
      const existing = this.itemById.get(existingId);
      return existing ? existing.pageIndex > target.pageIndex : false;
    });

    if (insertIdx === -1) {
      this.queuedPageIds.push(pageId);
    } else {
      this.queuedPageIds.splice(insertIdx, 0, pageId);
    }
  }

  private cancelWakeTimer(): void {
    if (this.wakeController) {
      this.wakeController.abort();
      this.wakeController = null;
      this.wakeTargetTime = null;
    }
  }

  private scheduleWake(delayMs: number, targetTime: number): void {
    const safeDelay = Math.max(0, Math.round(delayMs));
    if (
      this.wakeController &&
      this.wakeTargetTime !== null &&
      this.wakeTargetTime >= targetTime
    ) {
      // Already scheduled at or after this target time.
      return;
    }

    this.cancelWakeTimer();
    const controller = new AbortController();
    this.wakeController = controller;
    this.wakeTargetTime = targetTime;

    void this.sleep(safeDelay, controller.signal).then(() => {
      if (this.wakeController !== controller || controller.signal.aborted) {
        return;
      }

      this.wakeController = null;
      this.wakeTargetTime = null;

      if (this.status === "cooldown") {
        const currentTime = this.now();
        if (
          this.rateController.cooldownUntil !== null &&
          currentTime < this.rateController.cooldownUntil
        ) {
          this.scheduleWake(
            this.rateController.cooldownUntil - currentTime,
            this.rateController.cooldownUntil
          );
          return;
        }

        this.rateController.resetCooldown();
        this.cooldownReason = null;
        this.lastThroughputMarkAt = currentTime;
        this.status = "running";
        this.emitSnapshot(true);
      }

      if (this.status === "running") {
        this.pump();
      }
    });
  }

  private pump(): void {
    if (this.status !== "running" && this.status !== "cooldown") {
      return;
    }

    if (this.queuedPageIds.length === 0 && this.activeControllers.size === 0) {
      this.cancelWakeTimer();
      const hasFailures = this.items.some((item) => item.status === "failed");
      this.status = hasFailures ? "completed_with_errors" : "completed";
      this.cooldownReason = null;
      this.rateController.resetCooldown();
      this.finishedAt = this.now();
      this.emitSnapshot(true);
      this.resolveIdle();
      return;
    }

    if (this.queuedPageIds.length === 0) {
      return;
    }

    const currentTime = this.now();

    // Enforce global 429 cooldown before dispatching ANY worker
    if (
      this.rateController.cooldownUntil !== null &&
      currentTime < this.rateController.cooldownUntil
    ) {
      const waitMs = this.rateController.cooldownUntil - currentTime;
      if (this.status !== "cooldown") {
        this.status = "cooldown";
        this.emitSnapshot(true);
      }
      this.scheduleWake(waitMs, this.rateController.cooldownUntil);
      return;
    }

    if (this.status === "cooldown") {
      this.rateController.resetCooldown();
      this.cooldownReason = null;
      this.lastThroughputMarkAt = currentTime;
      this.status = "running";
      this.emitSnapshot(true);
    }

    while (
      this.status === "running" &&
      this.activeControllers.size < this.rateController.currentConcurrency &&
      this.queuedPageIds.length > 0
    ) {
      const nowTime = this.now();

      // Re-check cooldown inside dispatch loop
      if (
        this.rateController.cooldownUntil !== null &&
        nowTime < this.rateController.cooldownUntil
      ) {
        this.status = "cooldown";
        this.emitSnapshot(true);
        this.scheduleWake(
          this.rateController.cooldownUntil - nowTime,
          this.rateController.cooldownUntil
        );
        return;
      }

      // Enforce minIntervalMs dispatch spacing
      if (this.lastDispatchAt > 0 && this.rateController.minIntervalMs > 0) {
        const elapsed = nowTime - this.lastDispatchAt;
        if (elapsed < this.rateController.minIntervalMs) {
          const remainingInterval = this.rateController.minIntervalMs - elapsed;
          this.scheduleWake(remainingInterval, nowTime + remainingInterval);
          return;
        }
      }

      const nextPageId = this.queuedPageIds.shift();
      if (!nextPageId) {
        break;
      }

      this.lastDispatchAt = nowTime;
      void this.runWorker(nextPageId);
    }
  }

  private recordThroughputSample(completedAt: number): void {
    const base = this.lastThroughputMarkAt ?? this.startedAt ?? completedAt;
    const deltaMs = Math.max(10, completedAt - base);
    this.lastThroughputMarkAt = completedAt;
    this.completedSamples += 1;

    if (this.ewmaMsPerPage === null) {
      this.ewmaMsPerPage = deltaMs;
    } else {
      this.ewmaMsPerPage = 0.3 * deltaMs + 0.7 * this.ewmaMsPerPage;
    }
  }

  private async runWorker(pageId: string): Promise<void> {
    const item = this.itemById.get(pageId);
    if (!item) {
      return;
    }

    const controller = new AbortController();
    this.activeControllers.set(pageId, controller);

    // Payload holder scoped strictly to this worker frame and cleared immediately after translation!
    const preparedRef: { current: TPrepared | undefined } = { current: undefined };

    try {
      item.status = "preparing";
      item.attempts += 1;
      item.startedAt = item.startedAt ?? this.now();
      item.errorMessage = undefined;
      item.errorCode = undefined;
      this.deps.onPageStatusChange?.(pageId, "preparing");
      this.emitSnapshot(false);

      preparedRef.current = await this.deps.preparePage(item.pageId, item.pageIndex, controller.signal);

      if (controller.signal.aborted) {
        throw classifyUnknownTranslationError(
          Object.assign(new Error("Tradução cancelada."), { name: "AbortError" })
        );
      }

      item.status = "translating";
      this.deps.onPageStatusChange?.(pageId, "translating");
      this.emitSnapshot(false);

      // Dynamically fetch latest completed ancestor context right before API call (no stale closure!)
      const ancestorContext = this.deps.getAncestorContext(item.pageIndex);

      let result: TResult;
      try {
        result = await this.deps.translatePage(
          item.pageId,
          item.pageIndex,
          preparedRef.current,
          ancestorContext,
          controller.signal
        );
      } finally {
        // Release prepared image payload immediately after API call settles!
        preparedRef.current = undefined;
      }

      if (controller.signal.aborted) {
        throw classifyUnknownTranslationError(
          Object.assign(new Error("Tradução cancelada."), { name: "AbortError" })
        );
      }

      item.status = "saving";
      this.deps.onPageStatusChange?.(pageId, "saving");
      this.emitSnapshot(false);

      const checkpoint = await this.deps.checkpointPage(item.pageId, item.pageIndex, result);
      const finishedTime = this.now();
      const blocksCount = Math.max(0, checkpoint.blocksCount);

      item.blocksCount = blocksCount;
      item.finishedAt = finishedTime;
      item.status = blocksCount === 0 ? "completed_empty" : "completed";

      this.recordThroughputSample(finishedTime);
      this.rateController.onSuccess();
      this.deps.onPageStatusChange?.(pageId, item.status);
      this.emitSnapshot(false);
    } catch (rawError) {
      preparedRef.current = undefined;
      const classified = classifyUnknownTranslationError(rawError);
      const nowTime = this.now();

      if (classified.code === "ABORTED") {
        if (this.status === "cancelled") {
          item.status = "cancelled";
          item.finishedAt = nowTime;
          this.deps.onPageStatusChange?.(pageId, "cancelled");
        } else if (this.fatalError) {
          // Aborted due to sibling worker fatal error: keep page queued for safe resume later
          item.status = "queued";
          item.attempts = Math.max(0, item.attempts - 1);
          this.enqueueOrdered(pageId);
          this.deps.onPageStatusChange?.(pageId, "queued");
        } else {
          item.status = "cancelled";
          item.finishedAt = nowTime;
          this.deps.onPageStatusChange?.(pageId, "cancelled");
        }
        this.emitSnapshot(true);
      } else if (classified.code === "EMPTY_RESPONSE") {
        item.status = "completed_empty";
        item.blocksCount = 0;
        item.finishedAt = nowTime;
        this.recordThroughputSample(nowTime);
        this.rateController.onSuccess();
        this.deps.onPageStatusChange?.(pageId, "completed_empty");
        this.emitSnapshot(false);
      } else if (classified.fatalForBatch) {
        item.status = "failed";
        item.errorCode = classified.code;
        item.errorMessage = classified.message;
        item.finishedAt = nowTime;
        this.deps.onPageStatusChange?.(pageId, "failed", classified.message);

        this.cancelWakeTimer();
        this.fatalError = {
          code: classified.code,
          message: classified.message,
        };
        this.pauseReason = classified.message;
        this.cooldownReason = null;
        this.rateController.resetCooldown();
        this.status = "paused";

        // Abort all other in-flight workers immediately to prevent wasted quota
        for (const [otherId, otherController] of this.activeControllers.entries()) {
          if (otherId !== pageId) {
            otherController.abort();
          }
        }

        this.emitSnapshot(true);
      } else if (classified.code === "RATE_LIMIT") {
        const decision = this.rateController.onRateLimit(nowTime, classified.retryAfterMs);
        const retriesSoFar = this.pageRateLimitRetries.get(pageId) ?? 0;

        if (decision.shouldAutoPauseRpd) {
          this.cancelWakeTimer();
          item.status = "queued";
          item.errorCode = classified.code;
          item.errorMessage = classified.message;
          this.enqueueOrdered(pageId);
          this.deps.onPageStatusChange?.(pageId, "queued", classified.message);

          this.status = "paused";
          this.pauseReason = RPD_AUTO_PAUSE_MESSAGE;
          this.cooldownReason = null;
          this.rateController.resetCooldown();
          this.emitSnapshot(true);
        } else if (retriesSoFar < this.maxPageRateLimitRetries) {
          this.pageRateLimitRetries.set(pageId, retriesSoFar + 1);
          item.status = "queued";
          item.errorCode = classified.code;
          item.errorMessage = classified.message;
          this.enqueueOrdered(pageId);
          this.deps.onPageStatusChange?.(pageId, "queued", classified.message);

          this.cooldownReason =
            classified.message || "Limite temporário (429) detectado. Aguardando cooldown global.";

          if (this.status === "running" || this.status === "cooldown") {
            this.status = "cooldown";
            this.emitSnapshot(true);
            if (this.rateController.cooldownUntil !== null) {
              this.scheduleWake(
                Math.max(0, this.rateController.cooldownUntil - nowTime),
                this.rateController.cooldownUntil
              );
            }
          }
        } else {
          item.status = "failed";
          item.errorCode = classified.code;
          item.errorMessage = classified.message;
          item.finishedAt = nowTime;
          this.deps.onPageStatusChange?.(pageId, "failed", classified.message);
          this.emitSnapshot(true);
        }
      } else if (classified.retryable) {
        const transientSoFar = this.pageTransientRetries.get(pageId) ?? 0;
        if (transientSoFar < this.maxTransientRetries && this.status === "running") {
          this.pageTransientRetries.set(pageId, transientSoFar + 1);
          item.status = "queued";
          item.errorCode = classified.code;
          item.errorMessage = classified.message;
          this.enqueueOrdered(pageId);
          this.deps.onPageStatusChange?.(pageId, "queued", classified.message);
          this.emitSnapshot(false);
        } else {
          item.status = "failed";
          item.errorCode = classified.code;
          item.errorMessage = classified.message;
          item.finishedAt = nowTime;
          this.deps.onPageStatusChange?.(pageId, "failed", classified.message);
          this.emitSnapshot(true);
        }
      } else {
        item.status = "failed";
        item.errorCode = classified.code;
        item.errorMessage = classified.message;
        item.finishedAt = nowTime;
        this.deps.onPageStatusChange?.(pageId, "failed", classified.message);
        this.emitSnapshot(true);
      }
    } finally {
      preparedRef.current = undefined;
      this.activeControllers.delete(pageId);

      if (this.status === "paused" || this.status === "cancelled") {
        if (this.activeControllers.size === 0) {
          this.emitSnapshot(true);
          this.resolveIdle();
        }
      } else if (this.status === "running" || this.status === "cooldown") {
        this.pump();
      }
    }
  }

  private emitSnapshot(immediate: boolean): void {
    if (this.listeners.size === 0) {
      return;
    }

    const nowTime = this.now();
    if (
      immediate ||
      this.snapshotThrottleMs === 0 ||
      nowTime - this.lastEmitAt >= this.snapshotThrottleMs
    ) {
      if (this.pendingEmitTimer !== null) {
        clearTimeout(this.pendingEmitTimer);
        this.pendingEmitTimer = null;
      }

      this.lastEmitAt = nowTime;
      const snapshot = this.getSnapshot();
      for (const listener of this.listeners) {
        listener(snapshot);
      }
      return;
    }

    if (this.pendingEmitTimer === null) {
      const wait = Math.max(1, this.snapshotThrottleMs - (nowTime - this.lastEmitAt));
      this.pendingEmitTimer = setTimeout(() => {
        this.pendingEmitTimer = null;
        this.lastEmitAt = this.now();
        const snapshot = this.getSnapshot();
        for (const listener of this.listeners) {
          listener(snapshot);
        }
      }, wait);
    }
  }

  private resolveIdle(): void {
    if (this.pendingEmitTimer !== null) {
      clearTimeout(this.pendingEmitTimer);
      this.pendingEmitTimer = null;
    }

    if (this.idleResolvers.length === 0) {
      return;
    }

    const snapshot = this.getSnapshot();
    const resolvers = this.idleResolvers.splice(0, this.idleResolvers.length);
    for (const resolve of resolvers) {
      resolve(snapshot);
    }
  }
}
