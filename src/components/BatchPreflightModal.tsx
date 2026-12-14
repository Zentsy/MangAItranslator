import React, { useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertTriangle,
  Brain,
  Clock,
  Crown,
  FileStack,
  Gauge,
  Info,
  Layers,
  Play,
  Scissors,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type {
  OpenAiCompatibleProviderId,
  OpenRouterModelMode,
} from "@/config/openAiCompatibleProviders";
import { useMangaStore, type TranslationEngine } from "@/store/useMangaStore";
import type { BatchMode, BatchSelectionScope } from "@/types/batch";
import {
  estimateBatchRun,
  getProviderRateProfile,
  resolveTargetPages,
} from "@/services/batchQueueService";

export interface BatchPreflightConfirmConfig {
  scope: BatchSelectionScope;
  mode: BatchMode;
  overwriteCompleted: boolean;
  useSecondPass: boolean;
  useThinking: boolean;
  sliceWebtoons: boolean;
  paidTierOverride: boolean;
  targetConcurrency: number;
  minIntervalMs: number;
}

export interface BatchPreflightModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: Array<{ id: string; name: string; status: "pending" | "completed" }>;
  currentPageIndex: number;
  engine: TranslationEngine;
  openAiProvider: OpenAiCompatibleProviderId;
  openRouterModelMode: OpenRouterModelMode;
  modelLabel: string;
  modelId: string;
  aiSecondPassEnabled: boolean;
  aiThinkingEnabled: boolean;
  paidTierOverride: boolean;
  onChangePaidTierOverride: (value: boolean) => void;
  onConfirm: (config: BatchPreflightConfirmConfig) => void;
}

type ScopeKind = BatchSelectionScope["kind"];

const NEXT_N_PRESETS = [5, 10, 25, 50] as const;

const formatEstimatedDuration = (minSeconds: number, maxSeconds: number): string => {
  if (minSeconds <= 0 && maxSeconds <= 0) {
    return "0s";
  }

  const fmt = (totalSec: number) => {
    if (totalSec < 60) {
      return `${totalSec}s`;
    }
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    if (hours > 0) {
      return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    }
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  };

  return `~${fmt(minSeconds)} – ${fmt(maxSeconds)}`;
};

const getEngineDisplayName = (
  engine: TranslationEngine,
  openAiProvider: OpenAiCompatibleProviderId
): string => {
  if (engine === "gemini") return "Google Gemini";
  if (engine === "chatgpt") return "ChatGPT OAuth";
  if (engine === "ollama") return "Ollama Local";
  if (openAiProvider === "groq") return "Groq LPU";
  if (openAiProvider === "lmstudio") return "LM Studio Local";
  return "OpenRouter";
};

interface TactileToggleProps {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  badge?: string;
  icon: React.ReactNode;
  onChange: (checked: boolean) => void;
}

const TactileToggle: React.FC<TactileToggleProps> = ({
  label,
  description,
  checked,
  disabled = false,
  badge,
  icon,
  onChange,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`group flex w-full items-center justify-between gap-3 border-2 px-3 py-2.5 text-left transition-all ${
      disabled
        ? "cursor-not-allowed border-app-border/50 bg-app-surface/40 opacity-50"
        : checked
          ? "border-app-accent bg-app-accent/10 shadow-ink"
          : "border-app-border bg-app-surface hover:border-app-text-secondary/70"
    }`}
  >
    <div className="flex min-w-0 items-start gap-2.5">
      <div
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center border ${
          checked
            ? "border-app-accent bg-app-accent text-white"
            : "border-app-border bg-app-card text-app-text-secondary"
        }`}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-display text-xs uppercase tracking-wider text-app-text-primary">
            {label}
          </span>
          {badge && (
            <span className="border border-app-border bg-app-card px-1.5 py-0.5 font-pixel text-[9px] uppercase tracking-wider text-app-accent">
              {badge}
            </span>
          )}
        </div>
        <p className="mt-0.5 font-mono text-[10px] leading-snug text-app-text-secondary">
          {description}
        </p>
      </div>
    </div>

    <div
      className={`relative h-5 w-10 shrink-0 border-2 transition-colors ${
        checked
          ? "border-app-text-primary bg-app-accent"
          : "border-app-border bg-app-bg"
      }`}
    >
      <span
        className={`absolute top-0.5 h-3 w-3 border border-nanquim bg-washi transition-transform ${
          checked ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </div>
  </button>
);

export const BatchPreflightModal: React.FC<BatchPreflightModalProps> = ({
  open,
  onOpenChange,
  pages,
  currentPageIndex,
  engine,
  openAiProvider,
  openRouterModelMode,
  modelLabel,
  modelId,
  aiSecondPassEnabled,
  aiThinkingEnabled,
  paidTierOverride,
  onChangePaidTierOverride,
  onConfirm,
}) => {
  const totalPages = pages.length;
  const untranslatedCount = useMemo(
    () => pages.filter((p) => p.status !== "completed").length,
    [pages]
  );

  const profile = useMemo(
    () =>
      getProviderRateProfile({
        engine,
        openAiProvider,
        openRouterModelMode,
        modelId,
        paidTierOverride,
      }),
    [engine, openAiProvider, openRouterModelMode, modelId, paidTierOverride]
  );

  const showPaidTierToggle = useMemo(() => {
    if (engine === "gemini") {
      return true;
    }
    if (
      engine === "openaiCompatible" &&
      openAiProvider === "openrouter" &&
      openRouterModelMode === "manual" &&
      !modelId.toLowerCase().includes(":free") &&
      modelId.toLowerCase() !== "openrouter/free"
    ) {
      return true;
    }
    return false;
  }, [engine, openAiProvider, openRouterModelMode, modelId]);

  const batchPreferences = useMangaStore((state) => state.batchPreferences);
  const setBatchPreferences = useMangaStore((state) => state.setBatchPreferences);

  const scopeKind: ScopeKind = batchPreferences.scopeKind;
  const maxPage = Math.max(1, totalPages);
  const rangeStart = Math.max(1, Math.min(maxPage, batchPreferences.rangeStart || 1));
  const rawRangeEnd = batchPreferences.rangeEnd > 0 ? batchPreferences.rangeEnd : maxPage;
  const rangeEnd = Math.max(rangeStart, Math.min(maxPage, rawRangeEnd));
  const nextNCount = Math.max(1, batchPreferences.nextNCount || 10);
  const mode: BatchMode =
    batchPreferences.mode ?? (profile.defaultConcurrency >= 2 ? "fast" : "safe");
  const overwriteCompleted = batchPreferences.overwriteCompleted;
  const useSecondPass = batchPreferences.useSecondPass ?? aiSecondPassEnabled;
  const useThinking = batchPreferences.useThinking ?? aiThinkingEnabled;
  const sliceWebtoons = batchPreferences.sliceWebtoons;

  const setScopeKind = (value: ScopeKind) => setBatchPreferences({ scopeKind: value });
  const setRangeStart = (value: number) =>
    setBatchPreferences({ rangeStart: Math.max(1, value || 1) });
  const setRangeEnd = (value: number) =>
    setBatchPreferences({ rangeEnd: Math.max(1, value || 1) });
  const setNextNCount = (value: number) =>
    setBatchPreferences({ nextNCount: Math.max(1, value || 1) });
  const setMode = (value: BatchMode) => setBatchPreferences({ mode: value });
  const setOverwriteCompleted = (value: boolean) =>
    setBatchPreferences({ overwriteCompleted: value });
  const setUseSecondPass = (value: boolean) =>
    setBatchPreferences({ useSecondPass: value });
  const setUseThinking = (value: boolean) =>
    setBatchPreferences({ useThinking: value });
  const setSliceWebtoons = (value: boolean) =>
    setBatchPreferences({ sliceWebtoons: value });

  const scope: BatchSelectionScope = useMemo(() => {
    switch (scopeKind) {
      case "untranslated":
        return { kind: "untranslated" };
      case "all":
        return { kind: "all", overwriteCompleted };
      case "range":
        return {
          kind: "range",
          startPage: Math.max(1, Math.min(totalPages || 1, rangeStart)),
          endPage: Math.max(1, Math.min(totalPages || 1, rangeEnd)),
          overwriteCompleted,
        };
      case "nextN":
        return {
          kind: "nextN",
          fromIndex: Math.max(0, Math.min(Math.max(0, totalPages - 1), currentPageIndex)),
          count: Math.max(1, nextNCount),
          overwriteCompleted,
        };
    }
  }, [scopeKind, overwriteCompleted, rangeStart, rangeEnd, totalPages, currentPageIndex, nextNCount]);

  const resolvedTargets = useMemo(() => resolveTargetPages(pages, scope), [pages, scope]);

  const estimate = useMemo(
    () =>
      estimateBatchRun(resolvedTargets.queued.length, profile, mode, {
        secondPassEnabled: useSecondPass,
        thinkingEnabled: useThinking,
      }),
    [resolvedTargets.queued.length, profile, mode, useSecondPass, useThinking]
  );

  const headerStamp = mode === "ultra" ? "雷" : mode === "fast" ? "速" : "括";
  const engineDisplayName = getEngineDisplayName(engine, openAiProvider);

  const speedCards: Array<{
    id: BatchMode;
    kanji: string;
    title: string;
    subtitle: string;
    continuityLabel: string;
    icon: React.ReactNode;
    badge?: string;
    capped: boolean;
  }> = [
    {
      id: "safe",
      kanji: "静",
      title: "SEGURO",
      subtitle: `${profile.modeConcurrency.safe}× sequencial`,
      continuityLabel: "Contexto página-a-página exato",
      icon: <ShieldCheck className="h-4 w-4" />,
      badge: !profile.supportsUltra ? "RECOMENDADO" : undefined,
      capped: false,
    },
    {
      id: "fast",
      kanji: "速",
      title: "RÁPIDO",
      subtitle: `${profile.modeConcurrency.fast}× paralelo`,
      continuityLabel:
        profile.modeConcurrency.fast > 1
          ? "Equilíbrio + AIMD adaptativo"
          : "Limitado a 1× neste motor",
      icon: <Gauge className="h-4 w-4" />,
      badge: profile.supportsUltra ? "EQUILIBRADO" : profile.modeConcurrency.fast === 1 ? "CAP 1×" : undefined,
      capped: profile.modeConcurrency.fast === 1,
    },
    {
      id: "ultra",
      kanji: "雷",
      title: "ULTRA",
      subtitle: `${profile.modeConcurrency.ultra}× rajada`,
      continuityLabel: profile.supportsUltra
        ? "Máxima cadência + cooldown 429"
        : `Teto do provedor: ${profile.modeConcurrency.ultra}×`,
      icon: <Zap className="h-4 w-4" />,
      badge: profile.supportsUltra ? `ATÉ ${profile.maxConcurrency}×` : `CAP ${profile.modeConcurrency.ultra}×`,
      capped: !profile.supportsUltra,
    },
  ];

  const handleConfirm = () => {
    if (resolvedTargets.queued.length === 0) {
      return;
    }

    onConfirm({
      scope,
      mode,
      overwriteCompleted: scopeKind === "untranslated" ? false : overwriteCompleted,
      useSecondPass,
      useThinking,
      sliceWebtoons,
      paidTierOverride,
      targetConcurrency: estimate.targetConcurrency,
      minIntervalMs: estimate.minIntervalMs,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="relative max-h-[90dvh] w-[calc(100vw-1rem)] max-w-3xl overflow-y-auto border-2 border-app-border bg-app-card p-4 text-app-text-primary shadow-ink-lg sm:p-6">
        {/* Cantoneiras Tonbo de Corte Editorial */}
        <div className="pointer-events-none absolute left-2 top-2 select-none font-pixel text-xs text-app-border">
          ┌
        </div>
        <div className="pointer-events-none absolute right-2 top-2 select-none font-pixel text-xs text-app-border">
          ┐
        </div>
        <div className="pointer-events-none absolute bottom-2 left-2 select-none font-pixel text-xs text-app-border">
          └
        </div>
        <div className="pointer-events-none absolute bottom-2 right-2 select-none font-pixel text-xs text-app-border">
          ┘
        </div>

        {/* Retícula editorial & linhas de ação sutis */}
        <div className="halftone pointer-events-none absolute inset-0 opacity-[0.04]" />
        <div className="speedlines pointer-events-none absolute inset-x-0 top-0 h-28 opacity-40" />

        <div className="relative z-10 space-y-5">
          {/* HEADER EDITORIAL */}
          <DialogHeader className="border-b-2 border-dashed border-app-border pb-4 pt-1 text-left">
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-start justify-between gap-3 pr-8">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`inline-grid h-11 w-11 sm:h-14 sm:w-14 shrink-0 -rotate-2 select-none place-items-center border-2 border-app-text-primary text-white shadow-hanko transition-colors ${
                    mode === "ultra" ? "bg-app-accent" : "bg-hanko-dark"
                  }`}
                >
                  <span className="font-brush text-2xl sm:text-3xl font-black leading-none">
                    {headerStamp}
                  </span>
                </div>

                <div className="min-w-0">
                  <span className="block font-pixel text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.16em] text-app-accent truncate">
                    DESPACHO EM LOTE // BATCH ULTRA
                  </span>
                  <DialogTitle className="mt-0.5 font-display text-xl sm:text-2xl uppercase tracking-wider text-app-text-primary">
                    Configurar Tradução em Lote
                  </DialogTitle>
                  <DialogDescription className="mt-0.5 font-mono text-[11px] text-app-text-secondary">
                    Checkpoint imediato página-a-página em SQLite com proteção adaptativa contra 429.
                  </DialogDescription>
                </div>
              </div>

              <div className="w-full sm:w-auto border-2 border-app-border bg-app-surface px-3 py-1.5 text-left sm:text-right shadow-ink">
                <span className="block font-pixel text-[9px] uppercase tracking-widest text-app-text-secondary">
                  MOTOR ATIVO
                </span>
                <span className="block font-display text-xs uppercase tracking-wider text-app-text-primary">
                  {engineDisplayName}
                </span>
                <span className="block max-w-full sm:max-w-[200px] truncate font-mono text-[10px] text-app-accent">
                  {modelLabel || modelId}
                </span>
              </div>
            </div>
          </DialogHeader>

          {/* SEÇÃO 1: ESCOPO DE PÁGINAS */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-display text-sm uppercase tracking-wider text-app-text-primary">
                <span className="inline-grid h-5 w-5 place-items-center border border-app-border bg-app-surface font-pixel text-[10px] text-app-accent">
                  01
                </span>
                Escopo das Páginas
              </h3>
              <span className="font-pixel text-[10px] uppercase tracking-wider text-app-text-secondary">
                CAPÍTULO: {totalPages} PÁG. · PENDENTES: {untranslatedCount}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  {
                    id: "untranslated" as ScopeKind,
                    label: "Não Traduzidas",
                    count: `${untranslatedCount}`,
                  },
                  {
                    id: "all" as ScopeKind,
                    label: "Todas",
                    count: `${totalPages}`,
                  },
                  {
                    id: "range" as ScopeKind,
                    label: "Intervalo",
                    count: "De–Até",
                  },
                  {
                    id: "nextN" as ScopeKind,
                    label: "Próximas N",
                    count: `Pág. ${Math.min(totalPages, currentPageIndex + 1)}+`,
                  },
                ]
              ).map((tab) => {
                const active = scopeKind === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setScopeKind(tab.id)}
                    className={`flex flex-col items-start border-2 px-3 py-2 text-left transition-all ${
                      active
                        ? "-translate-y-0.5 border-app-accent bg-app-accent/15 shadow-hanko"
                        : "border-app-border bg-app-surface hover:border-app-text-secondary"
                    }`}
                  >
                    <span className="font-display text-xs uppercase tracking-wider text-app-text-primary">
                      {tab.label}
                    </span>
                    <span
                      className={`mt-0.5 font-pixel text-[10px] ${
                        active ? "text-app-accent" : "text-app-text-secondary"
                      }`}
                    >
                      [{tab.count}]
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Controles contextuais para Intervalo ou Próximas N */}
            {scopeKind === "range" && (
              <div className="flex flex-wrap items-center gap-3 border-2 border-dashed border-app-border bg-app-surface/70 p-3">
                <label className="flex items-center gap-2 font-mono text-xs text-app-text-secondary">
                  <span>De:</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, totalPages)}
                    value={rangeStart}
                    onChange={(e) => setRangeStart(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 border-2 border-app-border bg-app-bg px-2 py-1 font-mono text-xs font-bold text-app-text-primary focus:border-app-accent focus:outline-none"
                  />
                </label>
                <span className="font-pixel text-xs text-app-text-secondary">──▶</span>
                <label className="flex items-center gap-2 font-mono text-xs text-app-text-secondary">
                  <span>Até:</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, totalPages)}
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 border-2 border-app-border bg-app-bg px-2 py-1 font-mono text-xs font-bold text-app-text-primary focus:border-app-accent focus:outline-none"
                  />
                </label>
                <span className="font-pixel text-[10px] text-app-text-secondary">
                  (1 a {totalPages}, inclusivo)
                </span>
              </div>
            )}

            {scopeKind === "nextN" && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-dashed border-app-border bg-app-surface/70 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-app-text-secondary">
                    A partir da Pág.{" "}
                    <strong className="text-app-text-primary">
                      {Math.min(totalPages, currentPageIndex + 1)}
                    </strong>
                    :
                  </span>
                  {NEXT_N_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNextNCount(preset)}
                      className={`border-2 px-2.5 py-1 font-pixel text-xs transition-all ${
                        nextNCount === preset
                          ? "border-app-text-primary bg-app-accent text-white shadow-ink"
                          : "border-app-border bg-app-card text-app-text-secondary hover:border-app-accent hover:text-app-text-primary"
                      }`}
                    >
                      +{preset}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-1.5 font-mono text-xs text-app-text-secondary">
                  <span>Personalizado:</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, totalPages)}
                    value={nextNCount}
                    onChange={(e) => setNextNCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 border-2 border-app-border bg-app-bg px-2 py-1 font-mono text-xs font-bold text-app-text-primary focus:border-app-accent focus:outline-none"
                  />
                </label>
              </div>
            )}
          </section>

          {/* SEÇÃO 2: MODO DE CADÊNCIA / SPEED CARDS */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-display text-sm uppercase tracking-wider text-app-text-primary">
                <span className="inline-grid h-5 w-5 place-items-center border border-app-border bg-app-surface font-pixel text-[10px] text-app-accent">
                  02
                </span>
                Cadência & Paralelismo (AIMD)
              </h3>
              <span className="font-pixel text-[10px] uppercase tracking-wider text-app-text-secondary">
                INTERVALO MÍN.: {estimate.minIntervalMs}MS
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {speedCards.map((card) => {
                const selected = mode === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setMode(card.id)}
                    className={`group relative flex flex-col justify-between overflow-hidden border-2 p-3.5 text-left transition-all ${
                      selected
                        ? "-translate-y-0.5 border-app-accent bg-app-accent/10 shadow-hanko"
                        : "border-app-border bg-app-surface hover:-translate-y-0.5 hover:border-app-text-secondary hover:shadow-ink"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={`inline-grid h-9 w-9 shrink-0 -rotate-2 place-items-center border-2 font-brush text-xl font-black leading-none ${
                            selected
                              ? "border-app-text-primary bg-app-accent text-white"
                              : "border-app-border bg-app-card text-app-text-primary"
                          }`}
                        >
                          {card.kanji}
                        </div>
                        <div>
                          <div className="flex items-center gap-1 font-display text-base uppercase tracking-wider text-app-text-primary">
                            {card.title}
                          </div>
                          <div className="font-pixel text-[10px] font-bold text-app-accent">
                            {card.subtitle}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`flex h-6 w-6 items-center justify-center border ${
                          selected
                            ? "border-app-accent bg-app-accent text-white"
                            : "border-app-border bg-app-card text-app-text-secondary"
                        }`}
                      >
                        {card.icon}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-1 border-t border-dashed border-app-border pt-2">
                      <span className="font-mono text-[10px] leading-tight text-app-text-secondary">
                        {card.continuityLabel}
                      </span>
                      {card.badge && (
                        <span
                          className={`shrink-0 border px-1.5 py-0.5 font-pixel text-[9px] uppercase ${
                            card.capped
                              ? "border-amber-600/70 bg-amber-500/15 text-amber-400"
                              : "border-app-border bg-app-card text-app-text-secondary"
                          }`}
                        >
                          {card.badge}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* SEÇÃO 3: SEGURANÇA DE COTA & PIPELINE */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 font-display text-sm uppercase tracking-wider text-app-text-primary">
              <span className="inline-grid h-5 w-5 place-items-center border border-app-border bg-app-surface font-pixel text-[10px] text-app-accent">
                03
              </span>
              Proteção de Cota & Pipeline de Imagem
            </h3>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <TactileToggle
                label="Sobrescrever concluídas"
                description={
                  scopeKind === "untranslated"
                    ? "Inativo no escopo 'Não Traduzidas'."
                    : "Reprocessa páginas que já têm tradução salva."
                }
                checked={scopeKind === "untranslated" ? false : overwriteCompleted}
                disabled={scopeKind === "untranslated"}
                icon={<Layers className="h-3.5 w-3.5" />}
                onChange={setOverwriteCompleted}
              />

              <TactileToggle
                label="Usar 2ª Passada neste lote"
                description="Refina fluidez editorial com segunda chamada por página."
                checked={useSecondPass}
                badge="2× REQ"
                icon={<Sparkles className="h-3.5 w-3.5" />}
                onChange={setUseSecondPass}
              />

              <TactileToggle
                label="Raciocínio Profundo"
                description="Ativa thinking/reasoning nos modelos compatíveis."
                checked={useThinking}
                icon={<Brain className="h-3.5 w-3.5" />}
                onChange={setUseThinking}
              />

              <TactileToggle
                label="Auto-fatiar Webtoons longos"
                description="Divide tiras verticais (>3200px) com sobreposição de 120px."
                checked={sliceWebtoons}
                badge="WEBTOON"
                icon={<Scissors className="h-3.5 w-3.5" />}
                onChange={setSliceWebtoons}
              />

              {showPaidTierToggle && (
                <div className="sm:col-span-2">
                  <TactileToggle
                    label="Conta paga / Tier 1+"
                    description="Libera paralelismo ULTRA de até 5× (intervalo de 150ms) para chaves com faturamento ativo."
                    checked={paidTierOverride}
                    badge="ATÉ 5×"
                    icon={<Crown className="h-3.5 w-3.5" />}
                    onChange={onChangePaidTierOverride}
                  />
                </div>
              )}
            </div>
          </section>

          {/* SEÇÃO 4: RESUMO PRÉ-VOO E ALERTAS DO PROVEDOR */}
          <section className="space-y-3 border-2 border-app-border bg-app-surface p-4 shadow-ink">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="border border-app-border bg-app-card p-2.5">
                <span className="flex items-center gap-1 font-pixel text-[9px] uppercase tracking-wider text-app-text-secondary">
                  <FileStack className="h-3 w-3 text-app-accent" />
                  Na Fila
                </span>
                <span className="mt-1 block font-display text-2xl leading-none text-app-text-primary">
                  {resolvedTargets.queued.length}
                </span>
              </div>

              <div className="border border-app-border bg-app-card p-2.5">
                <span className="font-pixel text-[9px] uppercase tracking-wider text-app-text-secondary">
                  Puladas
                </span>
                <span className="mt-1 block font-display text-2xl leading-none text-app-text-secondary">
                  {resolvedTargets.skipped.length}
                </span>
              </div>

              <div className="border border-app-border bg-app-card p-2.5">
                <span className="font-pixel text-[9px] uppercase tracking-wider text-app-text-secondary">
                  Req. Estimadas
                </span>
                <span className="mt-1 block font-display text-2xl leading-none text-app-accent">
                  {estimate.estimatedRequests}
                </span>
              </div>

              <div className="border border-app-border bg-app-card p-2.5">
                <span className="flex items-center gap-1 font-pixel text-[9px] uppercase tracking-wider text-app-text-secondary">
                  <Clock className="h-3 w-3 text-app-accent" />
                  Tempo Est.
                </span>
                <span className="mt-1 block font-mono text-xs font-bold leading-snug text-app-text-primary">
                  {formatEstimatedDuration(
                    estimate.estimatedSecondsMin,
                    estimate.estimatedSecondsMax
                  )}
                </span>
              </div>
            </div>

            {/* Avisos críticos do pré-voo */}
            {estimate.warnings.length > 0 && (
              <div className="space-y-1.5 border-2 border-dashed border-amber-500/70 bg-amber-500/10 p-3">
                <div className="flex items-center gap-1.5 font-pixel text-[10px] font-bold uppercase tracking-wider text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Atenção de Cota & Cadência
                </div>
                <ul className="space-y-1 font-mono text-[11px] leading-relaxed text-app-text-primary">
                  {estimate.warnings.map((warning, idx) => (
                    <li key={idx}>• {warning}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Notas informativas do provedor */}
            {profile.notes.length > 0 && (
              <div className="space-y-1 border border-dashed border-app-border bg-app-card/70 p-2.5">
                <div className="flex items-center gap-1.5 font-pixel text-[9px] uppercase tracking-wider text-app-text-secondary">
                  <Info className="h-3 w-3 text-app-accent" />
                  Perfil do Provedor ({estimate.targetConcurrency}× máx.)
                </div>
                {profile.notes.map((note, idx) => (
                  <p
                    key={idx}
                    className="font-mono text-[10px] leading-relaxed text-app-text-secondary"
                  >
                    {note}
                  </p>
                ))}
              </div>
            )}
          </section>

          {/* FOOTER DE AÇÕES */}
          <DialogFooter className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 border-t-2 border-dashed border-app-border pt-4">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="border-2 border-app-border bg-app-surface px-4 py-2.5 font-display text-xs uppercase tracking-wider text-app-text-secondary shadow-ink transition-all hover:border-app-text-primary hover:text-app-text-primary"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={resolvedTargets.queued.length === 0}
              onClick={handleConfirm}
              className="inline-flex items-center justify-center gap-2 border-2 border-app-text-primary bg-app-accent px-5 py-2.5 font-display text-sm uppercase tracking-wider text-white shadow-ink transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-ink-lg disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-x-0 disabled:hover:translate-y-0"
            >
              <Play className="h-4 w-4 fill-current" />
              {resolvedTargets.queued.length === 0
                ? "Nenhuma Página Selecionada"
                : `Iniciar Lote (${resolvedTargets.queued.length} pág.)`}
            </button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default BatchPreflightModal;
