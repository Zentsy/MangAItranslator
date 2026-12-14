import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleSlash,
  Clock,
  ExternalLink,
  FastForward,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Square,
  X,
  XCircle,
} from "lucide-react";
import type { BatchPageItemState, BatchRunSnapshot, BatchRunStatus } from "@/types/batch";

export interface BatchProgressDrawerProps {
  snapshot: BatchRunSnapshot | null;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onRetryFailed: () => void;
  onSkipCooldown: () => void;
  onDismiss: () => void;
  onSelectPage: (pageIndex: number) => void;
  onOpenSettings?: () => void;
  onOpenChatGptUsage?: () => void;
  mobileBottomOffset?: boolean;
}

type ChipFilter = "all" | "active" | "completed" | "empty" | "failed";

interface StatusStampMeta {
  kanji: string;
  label: string;
  sealClass: string;
  barClass: string;
  pulse: boolean;
}

const getStatusStamp = (status: BatchRunStatus): StatusStampMeta => {
  switch (status) {
    case "running":
      return {
        kanji: "進",
        label: "進 EXECUTANDO",
        sealClass: "bg-app-accent text-white border-app-text-primary",
        barClass: "bg-app-accent",
        pulse: true,
      };
    case "paused":
      return {
        kanji: "休",
        label: "休 PAUSADO",
        sealClass: "bg-amber-500 text-black border-amber-800",
        barClass: "bg-amber-500",
        pulse: false,
      };
    case "cooldown":
      return {
        kanji: "待",
        label: "待 COOLDOWN 429",
        sealClass: "bg-amber-600 text-white border-amber-900",
        barClass: "bg-amber-500",
        pulse: true,
      };
    case "completed":
      return {
        kanji: "済",
        label: "済 CONCLUÍDO",
        sealClass: "bg-emerald-600 text-white border-emerald-900",
        barClass: "bg-emerald-600",
        pulse: false,
      };
    case "completed_with_errors":
      return {
        kanji: "誤",
        label: "誤 COM FALHAS",
        sealClass: "bg-rose-600 text-white border-rose-900",
        barClass: "bg-rose-600",
        pulse: false,
      };
    case "cancelled":
    default:
      return {
        kanji: "止",
        label: "止 CANCELADO",
        sealClass: "bg-app-surface text-app-text-secondary border-app-border",
        barClass: "bg-app-text-secondary",
        pulse: false,
      };
  }
};

const formatEta = (etaSeconds: number | null): string => {
  if (etaSeconds === null) return "—";
  if (etaSeconds <= 0) return "0s";
  if (etaSeconds < 60) return `${etaSeconds}s`;
  const hours = Math.floor(etaSeconds / 3600);
  const mins = Math.floor((etaSeconds % 3600) / 60);
  const secs = etaSeconds % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
};

const formatCountdown = (remainingSec: number): string => {
  const safe = Math.max(0, remainingSec);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
};

const isActiveItem = (item: BatchPageItemState) =>
  item.status === "preparing" || item.status === "translating" || item.status === "saving";

const getItemChipClasses = (item: BatchPageItemState): string => {
  switch (item.status) {
    case "preparing":
    case "translating":
    case "saving":
      return "border-app-accent bg-app-accent/15 text-app-text-primary shadow-hanko";
    case "completed":
      return "border-emerald-700/70 bg-emerald-600/15 text-app-text-primary hover:border-emerald-500";
    case "completed_empty":
      return "border-amber-600/70 bg-amber-500/10 text-app-text-primary hover:border-amber-400";
    case "failed":
      return "border-rose-600 bg-rose-600/15 text-app-text-primary hover:border-rose-400";
    case "cancelled":
      return "border-app-border/70 bg-app-surface/40 text-app-text-secondary opacity-70";
    case "skipped":
      return "border-dashed border-app-border/60 bg-app-surface/30 text-app-text-secondary opacity-60";
    case "queued":
    default:
      return "border-app-border bg-app-surface text-app-text-secondary hover:border-app-accent hover:text-app-text-primary";
  }
};

const getItemStatusLabel = (status: BatchPageItemState["status"]): string => {
  switch (status) {
    case "preparing":
      return "Imagem";
    case "translating":
      return "IA";
    case "saving":
      return "Salvando";
    case "completed":
      return "OK";
    case "completed_empty":
      return "Vazia";
    case "failed":
      return "Falha";
    case "skipped":
      return "Pulada";
    case "cancelled":
      return "Cancel.";
    case "queued":
    default:
      return "Fila";
  }
};

export const BatchProgressDrawer: React.FC<BatchProgressDrawerProps> = ({
  snapshot,
  onPause,
  onResume,
  onCancel,
  onRetryFailed,
  onSkipCooldown,
  onDismiss,
  onSelectPage,
  onOpenSettings,
  onOpenChatGptUsage,
  mobileBottomOffset = false,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const [filterTab, setFilterTab] = useState<ChipFilter>("all");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [lastRunId, setLastRunId] = useState<string | null>(null);

  useEffect(() => {
    if (snapshot && snapshot.runId !== lastRunId) {
      setLastRunId(snapshot.runId);
      setIsExpanded(true);
      setFilterTab("all");
    }
  }, [snapshot, lastRunId]);

  // Live 1s countdown ticker while cooldown is active
  const cooldownUntil = snapshot?.cooldownUntil ?? null;
  const isInCooldown = snapshot?.status === "cooldown" && cooldownUntil !== null;

  useEffect(() => {
    if (!isInCooldown) {
      return;
    }

    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => clearInterval(interval);
  }, [isInCooldown, cooldownUntil]);

  const activeItems = useMemo(
    () => (snapshot ? snapshot.items.filter(isActiveItem) : []),
    [snapshot]
  );

  const filteredItems = useMemo(() => {
    if (!snapshot) return [];
    switch (filterTab) {
      case "active":
        return snapshot.items.filter(isActiveItem);
      case "completed":
        return snapshot.items.filter((i) => i.status === "completed");
      case "empty":
        return snapshot.items.filter((i) => i.status === "completed_empty");
      case "failed":
        return snapshot.items.filter((i) => i.status === "failed");
      case "all":
      default:
        return snapshot.items.filter((i) => i.status !== "skipped");
    }
  }, [snapshot, filterTab]);

  if (!snapshot || snapshot.status === "idle") {
    return null;
  }

  const stamp = getStatusStamp(snapshot.status);
  const doneCount =
    snapshot.completedCount + snapshot.completedEmptyCount + snapshot.failedCount;
  const totalSelected = Math.max(0, snapshot.totalSelected);
  const progressPercent =
    totalSelected > 0 ? Math.min(100, Math.round((doneCount / totalSelected) * 100)) : 100;
  const isTerminal =
    snapshot.status === "completed" ||
    snapshot.status === "completed_with_errors" ||
    snapshot.status === "cancelled";
  const isRunningOrCooldown =
    snapshot.status === "running" || snapshot.status === "cooldown";
  const cooldownRemainingSec =
    cooldownUntil !== null ? Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000)) : 0;

  // MINIMIZED FLOATING PILL MODE
  if (!isExpanded) {
    return (
      <div
        role="region"
        aria-label="Progresso da tradução em lote"
        className={`fixed z-40 flex items-center justify-between gap-2.5 overflow-hidden border-2 border-app-border bg-app-card px-3 py-2 text-app-text-primary shadow-ink-lg ${
          mobileBottomOffset
            ? "bottom-[84px] left-3 right-3 max-w-none rounded-2xl"
            : "bottom-20 left-3 right-3 max-w-none md:bottom-5 md:left-auto md:right-5 md:max-w-[92vw]"
        }`}
      >
        <div className="halftone pointer-events-none absolute inset-0 opacity-[0.04]" />

        {/* Selo Hanko compacto */}
        <button
          type="button"
          onClick={() => setIsExpanded(true)}
          title="Expandir painel do lote"
          className={`relative z-10 inline-grid h-9 w-9 shrink-0 -rotate-2 place-items-center border-2 font-brush text-xl font-black leading-none shadow-ink ${
            stamp.sealClass
          } ${stamp.pulse ? "animate-pulse" : ""}`}
        >
          {stamp.kanji}
        </button>

          {/* Barra e telemetria */}
        <button
          type="button"
          onClick={() => setIsExpanded(true)}
          className="relative z-10 min-w-0 flex-1 sm:min-w-[165px] text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-pixel text-[10px] font-bold uppercase tracking-wider text-app-text-primary">
              {doneCount}/{totalSelected} PÁG.
            </span>
            <span className="font-mono text-[10px] font-bold text-app-accent">
              {isInCooldown
                ? `待 ${formatCountdown(cooldownRemainingSec)}`
                : snapshot.pagesPerMinute > 0
                  ? `${snapshot.pagesPerMinute.toFixed(1)}/min · ${formatEta(snapshot.etaSeconds)}`
                  : `${progressPercent}%`}
            </span>
          </div>
          <div className="mt-1.5 h-2.5 w-full overflow-hidden border border-app-border bg-app-surface">
            <div
              className={`bar-stripes h-full transition-all duration-300 ${stamp.barClass}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </button>

        {/* Controles rápidos na pílula */}
        <div className="relative z-10 flex items-center gap-1.5">
          {isRunningOrCooldown && (
            <button
              type="button"
              onClick={onPause}
              title="Pausar lote"
              className="flex h-8 w-8 items-center justify-center border-2 border-app-border bg-app-surface text-app-text-primary hover:border-app-accent hover:text-app-accent"
            >
              <Pause className="h-3.5 w-3.5" />
            </button>
          )}
          {snapshot.status === "paused" && (
            <button
              type="button"
              onClick={onResume}
              title="Retomar lote"
              className="flex h-8 w-8 items-center justify-center border-2 border-app-text-primary bg-app-accent text-white"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            title="Expandir painel"
            className="flex h-8 w-8 items-center justify-center border-2 border-app-border bg-app-surface text-app-text-secondary hover:border-app-accent hover:text-app-text-primary"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          {isTerminal && (
            <button
              type="button"
              onClick={onDismiss}
              title="Fechar"
              className="flex h-8 w-8 items-center justify-center border-2 border-app-border bg-app-surface text-app-text-secondary hover:border-rose-500 hover:text-rose-500"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // EXPANDED EDITORIAL DRAWER MODE
  const completedPct =
    totalSelected > 0 ? (snapshot.completedCount / totalSelected) * 100 : 0;
  const emptyPct =
    totalSelected > 0 ? (snapshot.completedEmptyCount / totalSelected) * 100 : 0;
  const failedPct =
    totalSelected > 0 ? (snapshot.failedCount / totalSelected) * 100 : 0;

  return (
    <div
      role="region"
      aria-label="Monitor de tradução em lote"
      className={`fixed z-40 flex flex-col overflow-hidden border-2 border-app-border bg-app-card text-app-text-primary shadow-ink-lg ${
        mobileBottomOffset
          ? "bottom-[18px] left-2 right-2 max-h-[76dvh] rounded-2xl"
          : "bottom-20 left-2 right-2 max-h-[75dvh] md:bottom-5 md:left-auto md:right-5 md:max-h-[82vh] md:w-[min(94vw,660px)]"
      }`}
    >
      {/* Cantoneiras Tonbo */}
      <div className="pointer-events-none absolute left-1.5 top-1 select-none font-pixel text-[11px] text-app-border">
        ┌
      </div>
      <div className="pointer-events-none absolute right-1.5 top-1 select-none font-pixel text-[11px] text-app-border">
        ┐
      </div>
      <div className="pointer-events-none absolute bottom-1 left-1.5 select-none font-pixel text-[11px] text-app-border">
        └
      </div>
      <div className="pointer-events-none absolute bottom-1 right-1.5 select-none font-pixel text-[11px] text-app-border">
        ┘
      </div>
      <div className="halftone pointer-events-none absolute inset-0 opacity-[0.04]" />

      {/* CABEÇALHO DO DRAWER */}
      <div className="relative z-10 flex items-center justify-between gap-3 border-b-2 border-dashed border-app-border bg-app-surface/80 px-4 py-3">
        <div className="flex items-center gap-3">
          <div
            className={`inline-grid h-11 w-11 shrink-0 -rotate-2 select-none place-items-center border-2 font-brush text-2xl font-black leading-none shadow-ink ${
              stamp.sealClass
            } ${stamp.pulse ? "animate-pulse" : ""}`}
          >
            {stamp.kanji}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="border border-app-border bg-app-card px-2 py-0.5 font-pixel text-[10px] font-bold uppercase tracking-widest text-app-text-primary">
                {stamp.label}
              </span>
              <span className="border border-app-accent/60 bg-app-accent/10 px-1.5 py-0.5 font-pixel text-[9px] font-bold uppercase tracking-widest text-app-accent">
                MODO {snapshot.mode.toUpperCase()}
              </span>
            </div>
            <div className="mt-1 font-mono text-xs text-app-text-secondary">
              Progresso:{" "}
              <strong className="text-app-text-primary">
                {doneCount}/{totalSelected}
              </strong>{" "}
              páginas ({progressPercent}%)
              {snapshot.skippedCount > 0 && ` · ${snapshot.skippedCount} puladas`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsExpanded(false)}
            title="Minimizar para revisar páginas"
            className="flex items-center gap-1 border-2 border-app-border bg-app-card px-2.5 py-1.5 font-pixel text-[10px] uppercase tracking-wider text-app-text-secondary hover:border-app-accent hover:text-app-text-primary"
          >
            <ChevronDown className="h-3.5 w-3.5" />
            Minimizar
          </button>
          {isTerminal && (
            <button
              type="button"
              onClick={onDismiss}
              title="Fechar painel"
              className="flex h-8 w-8 items-center justify-center border-2 border-app-border bg-app-card text-app-text-secondary hover:border-rose-500 hover:text-rose-500"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* CORPO PRINCIPAL */}
      <div className="relative z-10 flex-1 space-y-3.5 overflow-y-auto p-4">
        {/* Barra de Progresso Segmentada Estilo Mangá */}
        <div className="space-y-1">
          <div className="flex h-4 w-full overflow-hidden border-2 border-app-border bg-app-surface shadow-inner">
            {completedPct > 0 && (
              <div
                className="bar-stripes h-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${completedPct}%` }}
                title={`Concluídas: ${snapshot.completedCount}`}
              />
            )}
            {emptyPct > 0 && (
              <div
                className="bar-stripes h-full bg-amber-500 transition-all duration-300"
                style={{ width: `${emptyPct}%` }}
                title={`Sem texto: ${snapshot.completedEmptyCount}`}
              />
            )}
            {failedPct > 0 && (
              <div
                className="bar-stripes h-full bg-rose-600 transition-all duration-300"
                style={{ width: `${failedPct}%` }}
                title={`Falhas: ${snapshot.failedCount}`}
              />
            )}
          </div>
        </div>

        {/* BANNER DE COOLDOWN 429 AO VIVO */}
        {isInCooldown && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-amber-500 bg-amber-500/15 p-3 shadow-ink">
            <div className="flex min-w-0 items-start gap-2.5">
              <div className="inline-grid h-9 w-9 shrink-0 place-items-center border-2 border-amber-700 bg-amber-500 font-brush text-lg font-black text-black">
                待
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-display text-xs uppercase tracking-wider text-amber-300">
                  <span>Cooldown Global 429</span>
                  <span className="border border-amber-500/80 bg-nanquim px-1.5 py-0.5 font-mono text-xs font-bold text-amber-400">
                    {formatCountdown(cooldownRemainingSec)}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] leading-snug text-app-text-primary">
                  {snapshot.cooldownReason ||
                    "Limite temporário detectado. A fila aguarda automaticamente antes de disparar novas páginas."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSkipCooldown}
              className="inline-flex shrink-0 items-center gap-1.5 border-2 border-amber-700 bg-amber-500 px-3 py-1.5 font-display text-xs uppercase tracking-wider text-black shadow-ink transition-transform hover:-translate-y-0.5"
            >
              <FastForward className="h-3.5 w-3.5" />
              Tentar Agora
            </button>
          </div>
        )}

        {/* BANNER DE ERRO FATAL OU PAUSA RPD */}
        {(snapshot.fatalError || (snapshot.status === "paused" && snapshot.pauseReason)) && (
          <div
            className={`space-y-2.5 border-2 border-dashed p-3.5 ${
              snapshot.fatalError
                ? "border-rose-500 bg-rose-600/15"
                : "border-amber-500 bg-amber-500/10"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  snapshot.fatalError ? "text-rose-400" : "text-amber-400"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="font-pixel text-[10px] font-bold uppercase tracking-widest text-app-text-primary">
                  {snapshot.fatalError
                    ? `INTERRUPÇÃO DE SEGURANÇA // ${snapshot.fatalError.code}`
                    : "LOTE PAUSADO // CHECKPOINTS PRESERVADOS"}
                </div>
                <p className="mt-1 font-mono text-xs leading-relaxed text-app-text-primary">
                  {snapshot.fatalError?.message || snapshot.pauseReason}
                </p>
              </div>
            </div>

            {(snapshot.fatalError?.code === "USAGE_LIMIT_EXCEEDED" || onOpenSettings) && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                {snapshot.fatalError?.code === "USAGE_LIMIT_EXCEEDED" && onOpenChatGptUsage && (
                  <button
                    type="button"
                    onClick={onOpenChatGptUsage}
                    className="inline-flex items-center gap-1.5 border-2 border-app-text-primary bg-app-accent px-3 py-1.5 font-display text-xs uppercase tracking-wider text-white shadow-ink hover:-translate-y-0.5"
                  >
                    Gerenciar uso ↗
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1.5 border-2 border-app-border bg-app-surface px-3 py-1.5 font-display text-xs uppercase tracking-wider text-app-text-primary shadow-ink hover:border-app-accent"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    Abrir Configurações
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* FAIXA DE TELEMETRIA */}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-7">
          <div className="border border-app-border bg-app-surface p-2 text-center">
            <span className="block font-pixel text-[8px] uppercase text-app-text-secondary">
              Concluídas
            </span>
            <span className="mt-0.5 block font-display text-lg leading-none text-emerald-400">
              {snapshot.completedCount}
            </span>
          </div>
          <div className="border border-app-border bg-app-surface p-2 text-center">
            <span className="block font-pixel text-[8px] uppercase text-app-text-secondary">
              Vazias
            </span>
            <span className="mt-0.5 block font-display text-lg leading-none text-amber-400">
              {snapshot.completedEmptyCount}
            </span>
          </div>
          <div className="border border-app-border bg-app-surface p-2 text-center">
            <span className="block font-pixel text-[8px] uppercase text-app-text-secondary">
              Falhas
            </span>
            <span className="mt-0.5 block font-display text-lg leading-none text-rose-400">
              {snapshot.failedCount}
            </span>
          </div>
          <div className="border border-app-border bg-app-surface p-2 text-center">
            <span className="block font-pixel text-[8px] uppercase text-app-text-secondary">
              Na Fila
            </span>
            <span className="mt-0.5 block font-display text-lg leading-none text-app-text-primary">
              {snapshot.queuedCount}
            </span>
          </div>
          <div
            className="border border-app-border bg-app-surface p-2 text-center"
            title="Workers ativos / limite adaptativo AIMD atual vs alvo"
          >
            <span className="flex items-center justify-center gap-0.5 font-pixel text-[8px] uppercase text-app-text-secondary">
              <Activity className="h-2.5 w-2.5 text-app-accent" />
              Workers
            </span>
            <span className="mt-0.5 block font-mono text-xs font-bold leading-tight text-app-text-primary">
              {snapshot.currentConcurrency}/{snapshot.targetConcurrency}×
            </span>
            <span className="block font-pixel text-[8px] text-app-text-secondary">
              ({snapshot.activeWorkers} atv)
            </span>
          </div>
          <div className="border border-app-border bg-app-surface p-2 text-center">
            <span className="block font-pixel text-[8px] uppercase text-app-text-secondary">
              Velocidade
            </span>
            <span className="mt-0.5 block font-mono text-xs font-bold text-app-accent">
              {snapshot.pagesPerMinute > 0 ? `${snapshot.pagesPerMinute.toFixed(1)}/m` : "—"}
            </span>
          </div>
          <div className="border border-app-border bg-app-surface p-2 text-center">
            <span className="flex items-center justify-center gap-0.5 font-pixel text-[8px] uppercase text-app-text-secondary">
              <Clock className="h-2.5 w-2.5 text-app-accent" />
              ETA
            </span>
            <span className="mt-0.5 block font-mono text-xs font-bold text-app-text-primary">
              {formatEta(snapshot.etaSeconds)}
            </span>
          </div>
        </div>

        {/* BARRA DE AÇÕES DO LOTE */}
        <div className="flex flex-wrap items-center gap-2">
          {isRunningOrCooldown && (
            <button
              type="button"
              onClick={onPause}
              className="inline-flex items-center gap-1.5 border-2 border-app-border bg-app-surface px-3.5 py-2 font-display text-xs uppercase tracking-wider text-app-text-primary shadow-ink hover:border-amber-500 hover:text-amber-400"
            >
              <Pause className="h-3.5 w-3.5" />
              Pausar
            </button>
          )}

          {snapshot.status === "paused" && (
            <button
              type="button"
              onClick={onResume}
              className="inline-flex items-center gap-1.5 border-2 border-app-text-primary bg-app-accent px-4 py-2 font-display text-xs uppercase tracking-wider text-white shadow-ink hover:-translate-y-0.5"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Retomar Lote
            </button>
          )}

          {!isTerminal && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 border-2 border-rose-700/80 bg-rose-600/15 px-3.5 py-2 font-display text-xs uppercase tracking-wider text-rose-400 shadow-ink hover:bg-rose-600 hover:text-white"
            >
              <Square className="h-3 w-3 fill-current" />
              Cancelar Lote
            </button>
          )}

          {!isRunningOrCooldown && snapshot.failedCount > 0 && (
            <button
              type="button"
              onClick={onRetryFailed}
              className="inline-flex items-center gap-1.5 border-2 border-app-text-primary bg-app-accent px-3.5 py-2 font-display text-xs uppercase tracking-wider text-white shadow-ink hover:-translate-y-0.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reprocessar Falhas ({snapshot.failedCount})
            </button>
          )}

          {isTerminal && (
            <button
              type="button"
              onClick={onDismiss}
              className="ml-auto inline-flex items-center gap-1.5 border-2 border-app-border bg-app-surface px-4 py-2 font-display text-xs uppercase tracking-wider text-app-text-secondary shadow-ink hover:border-app-accent hover:text-app-text-primary"
            >
              Fechar
            </button>
          )}
        </div>

        {/* FILTROS & GRADE DE CHIPS DE PÁGINAS */}
        <div className="space-y-2 border-t-2 border-dashed border-app-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all" as ChipFilter, label: "Todas", count: totalSelected },
                  { id: "active" as ChipFilter, label: "Ativas", count: activeItems.length },
                  {
                    id: "completed" as ChipFilter,
                    label: "Concluídas",
                    count: snapshot.completedCount,
                  },
                  {
                    id: "empty" as ChipFilter,
                    label: "Vazias",
                    count: snapshot.completedEmptyCount,
                  },
                  { id: "failed" as ChipFilter, label: "Falhas", count: snapshot.failedCount },
                ]
              ).map((tab) => {
                const active = filterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`border px-2 py-1 font-pixel text-[10px] uppercase tracking-wider transition-colors ${
                      active
                        ? "border-app-text-primary bg-app-accent text-white"
                        : "border-app-border bg-app-surface text-app-text-secondary hover:border-app-accent hover:text-app-text-primary"
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-[10px] text-app-text-secondary">
              Clique para abrir a página
            </span>
          </div>

          <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
            {filteredItems.length === 0 ? (
              <div className="border border-dashed border-app-border bg-app-surface/50 py-5 text-center font-mono text-xs text-app-text-secondary">
                Nenhuma página neste filtro.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {filteredItems.map((item) => (
                  <button
                    key={item.pageId}
                    type="button"
                    onClick={() => onSelectPage(item.pageIndex)}
                    className={`flex flex-col items-start gap-1 border px-2.5 py-2 text-left transition-all ${getItemChipClasses(
                      item
                    )}`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {isActiveItem(item) && (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-app-accent" />
                        )}
                        {item.status === "completed" && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        )}
                        {item.status === "completed_empty" && (
                          <CircleSlash className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                        {item.status === "failed" && (
                          <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                        )}
                        <span className="font-pixel text-[11px] font-bold">
                          #{String(item.pageIndex + 1).padStart(2, "0")}
                        </span>
                        <span className="truncate font-mono text-[10px] opacity-85">
                          {item.pageName}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {typeof item.blocksCount === "number" && item.status === "completed" && (
                          <span className="border border-app-border bg-app-card px-1 py-0.5 font-mono text-[9px] text-app-text-secondary">
                            {item.blocksCount} bl.
                          </span>
                        )}
                        {item.attempts > 1 && (
                          <span className="border border-app-border bg-app-card px-1 py-0.5 font-pixel text-[9px] text-amber-400">
                            {item.attempts}×
                          </span>
                        )}
                        <span className="font-pixel text-[9px] uppercase">
                          {getItemStatusLabel(item.status)}
                        </span>
                      </div>
                    </div>

                    {item.status === "failed" && item.errorMessage && (
                      <p className="line-clamp-2 w-full border-t border-dashed border-rose-500/40 pt-1 font-mono text-[10px] leading-snug text-rose-300">
                        {item.errorCode ? `[${item.errorCode}] ` : ""}
                        {item.errorMessage}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BatchProgressDrawer;
