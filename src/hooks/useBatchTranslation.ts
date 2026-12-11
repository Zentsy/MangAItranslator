import { useCallback, useEffect, useRef, useState } from "react";
import { useMangaStore, type BlockType, type TranslationBlock } from "@/store/useMangaStore";
import { dbService } from "@/services/dbService";
import {
  preparePageImageForAi,
  type PreparedPageImage,
} from "@/services/imagePipelineService";
import {
  BatchQueueEngine,
  getProviderRateProfile,
  resolveTargetPages,
} from "@/services/batchQueueService";
import { translatePage, type TranslationResult } from "@/services/translationService";
import { TranslationServiceError } from "@/services/translationErrors";
import type { BatchPreflightConfirmConfig } from "@/components/BatchPreflightModal";
import type { BatchPageStatus, BatchRunSnapshot } from "@/types/batch";

const normalizeDedupKey = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

/**
 * Deduplica blocos repetidos na zona de sobreposição entre fatias consecutivas
 * de uma tira longa de Webtoon.
 */
const mergeWebtoonSliceBlocks = (
  accumulated: TranslationResult[],
  incoming: TranslationResult[]
): TranslationResult[] => {
  if (accumulated.length === 0) {
    return [...incoming];
  }

  const tailWindow = new Set(
    accumulated.slice(-3).map((item) => normalizeDedupKey(item.text))
  );

  const next = [...accumulated];
  let skippedAtBoundary = 0;

  for (const item of incoming) {
    const key = normalizeDedupKey(item.text);
    if (!key) continue;

    if (skippedAtBoundary < 2 && tailWindow.has(key)) {
      skippedAtBoundary += 1;
      continue;
    }

    next.push(item);
  }

  return next;
};

const formatBlocksAsContext = (blocks: Array<{ text: string; type?: string }>): string | null => {
  const lines = blocks
    .filter((block) => block.text && block.text.trim().length > 0)
    .map((block) => `[${block.type || "none"}] ${block.text.trim()}`);
  return lines.length > 0 ? lines.join("\n") : null;
};

export interface UseBatchTranslationResult {
  snapshot: BatchRunSnapshot | null;
  isBatchActive: boolean;
  startBatch: (config: BatchPreflightConfirmConfig) => { started: boolean; error?: string };
  pauseBatch: () => void;
  resumeBatch: () => void;
  cancelBatch: () => void;
  retryFailed: () => void;
  skipCooldown: () => void;
  dismissBatch: () => void;
}

export function useBatchTranslation(): UseBatchTranslationResult {
  const engineRef = useRef<BatchQueueEngine<PreparedPageImage, TranslationResult[]> | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const activeProjectIdRef = useRef<string | null>(null);
  const [snapshot, setSnapshot] = useState<BatchRunSnapshot | null>(null);

  const cleanupEngine = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    engineRef.current = null;
    activeProjectIdRef.current = null;
  }, []);

  // Cancela graciosamente caso o componente seja desmontado (ex: usuário saiu do editor)
  useEffect(() => {
    return () => {
      if (engineRef.current) {
        const current = engineRef.current.getSnapshot();
        if (
          current.status === "running" ||
          current.status === "paused" ||
          current.status === "cooldown"
        ) {
          engineRef.current.cancel();
        }
      }
      cleanupEngine();
      useMangaStore.getState().clearBatchPageStatuses();
    };
  }, [cleanupEngine]);

  const startBatch = useCallback(
    (config: BatchPreflightConfirmConfig): { started: boolean; error?: string } => {
      const store = useMangaStore.getState();
      const projectId = store.currentProjectId;

      if (!projectId) {
        return { started: false, error: "Nenhum projeto ativo para iniciar o lote." };
      }

      // Validação prévia de credenciais do motor selecionado
      if (store.translationEngine === "gemini" && !store.apiKey.trim()) {
        return {
          started: false,
          error: "Configure sua API Key do Gemini antes de iniciar a tradução em lote.",
        };
      }

      if (store.translationEngine === "chatgpt") {
        if (store.chatGptSession.status !== "connected") {
          return {
            started: false,
            error: "Conecte sua conta ChatGPT nas Configurações antes de rodar o lote.",
          };
        }
        if (!store.chatGptSession.sharing) {
          return {
            started: false,
            error:
              "O uso do plano ChatGPT não está habilitado nesta conta. Ative o compartilhamento nas Configurações.",
          };
        }
      }

      if (store.translationEngine === "openaiCompatible") {
        if (store.openAiCompatibleProvider === "openrouter" && !store.openRouterApiKey.trim()) {
          return {
            started: false,
            error: "Configure sua API Key do OpenRouter antes de iniciar o lote.",
          };
        }
        if (store.openAiCompatibleProvider === "groq" && !store.groqApiKey.trim()) {
          return {
            started: false,
            error: "Configure sua API Key do Groq antes de iniciar o lote.",
          };
        }
      }

      const resolved = resolveTargetPages(store.pages, config.scope);
      if (resolved.queued.length === 0) {
        return {
          started: false,
          error: "Nenhuma página pendente selecionada neste escopo.",
        };
      }

      // Se havia um lote anterior encerrado, limpa listeners antes de criar novo
      if (engineRef.current) {
        const prev = engineRef.current.getSnapshot();
        if (
          prev.status === "running" ||
          prev.status === "paused" ||
          prev.status === "cooldown"
        ) {
          return {
            started: false,
            error: "Já existe um lote em andamento. Pause ou cancele antes de iniciar outro.",
          };
        }
        cleanupEngine();
      }

      const activeModelId =
        store.translationEngine === "gemini"
          ? store.geminiModel
          : store.translationEngine === "chatgpt"
            ? store.chatGptModel || store.chatGptModels[0]?.slug || "gpt-6.2-sol"
            : store.translationEngine === "ollama"
              ? store.ollamaModel
              : store.openAiCompatibleModel;

      const rateProfile = getProviderRateProfile({
        engine: store.translationEngine,
        openAiProvider: store.openAiCompatibleProvider,
        openRouterModelMode: store.openRouterModelMode,
        modelId: activeModelId,
        paidTierOverride: config.paidTierOverride,
      });

      activeProjectIdRef.current = projectId;

      const initialStatuses: Record<string, BatchPageStatus> = {};
      for (const item of resolved.all) {
        initialStatuses[item.pageId] = item.status;
      }
      store.setBatchPageStatuses(initialStatuses);

      const engine = new BatchQueueEngine<PreparedPageImage, TranslationResult[]>(
        {
          runId: crypto.randomUUID(),
          projectId,
          mode: config.mode,
          targetConcurrency: config.targetConcurrency,
          minIntervalMs: config.minIntervalMs,
          items: resolved.all,
          maxPageRateLimitRetries: 4,
          snapshotThrottleMs: 100,
        },
        {
          preparePage: async (pageId, _pageIndex, signal) => {
            const state = useMangaStore.getState();
            const page = state.pages.find((p) => p.id === pageId);
            if (!page) {
              throw new TranslationServiceError("BAD_REQUEST", "Página não encontrada no projeto.", {
                retryable: false,
              });
            }

            return await preparePageImageForAi(page.path, {
              maxWidth: 1600,
              maxHeight: 2400,
              maxBase64Bytes: rateProfile.maxBase64Bytes,
              sliceWebtoons: config.sliceWebtoons,
              signal,
            });
          },

          translatePage: async (_pageId, _pageIndex, prepared, ancestorContext, signal) => {
            const state = useMangaStore.getState();
            const resolvedChatGptModel =
              state.chatGptModel || state.chatGptModels[0]?.slug || "gpt-6.2-sol";

            let combined: TranslationResult[] = [];
            let rollingContext = ancestorContext;

            for (const slice of prepared.slices) {
              if (signal.aborted) {
                throw new TranslationServiceError("ABORTED", "Lote cancelado pelo usuário.", {
                  retryable: false,
                });
              }

              let sliceBlocks: TranslationResult[] = [];
              await translatePage(
                state.translationEngine,
                state.apiKey,
                state.openRouterApiKey,
                state.groqApiKey,
                state.customApiKey,
                state.geminiModel,
                state.ollamaModel,
                state.openAiCompatibleProvider,
                state.openAiCompatibleModel,
                state.openRouterModelMode,
                config.useThinking,
                state.aiInferBlockTypesEnabled,
                slice.base64,
                state.glossary,
                rollingContext,
                (results) => {
                  sliceBlocks = results;
                },
                undefined,
                undefined,
                state.translationProfile,
                config.useSecondPass,
                {
                  signal,
                  chatGptModel: resolvedChatGptModel,
                  maxGeminiRetries: 0, // Gerenciado pelo AIMD + Cooldown global do BatchQueueEngine
                  maxOpenRouterFallbacks:
                    state.translationEngine === "openaiCompatible" &&
                    state.openAiCompatibleProvider === "openrouter" &&
                    state.openRouterModelMode === "auto-free"
                      ? 2
                      : undefined,
                }
              );

              combined = prepared.isWebtoonSliced
                ? mergeWebtoonSliceBlocks(combined, sliceBlocks)
                : sliceBlocks;

              const sliceContext = formatBlocksAsContext(sliceBlocks);
              if (sliceContext) {
                rollingContext = sliceContext;
              }
            }

            if (combined.length === 0) {
              throw new TranslationServiceError(
                "EMPTY_RESPONSE",
                "Nenhum texto detectado nesta página.",
                { retryable: false }
              );
            }

            return combined;
          },

          checkpointPage: async (pageId, pageIndex, results) => {
            const state = useMangaStore.getState();
            if (state.currentProjectId !== activeProjectIdRef.current) {
              throw new TranslationServiceError(
                "ABORTED",
                "Projeto alterado durante o lote; checkpoint cancelado.",
                { retryable: false }
              );
            }

            const existingPage = state.pages.find((p) => p.id === pageId);
            if (!existingPage) {
              return { blocksCount: 0 };
            }

            const newBlocks: TranslationBlock[] = results.map((res) => ({
              id: crypto.randomUUID(),
              text: res.text,
              type: (res.type ?? "none") as BlockType,
            }));

            const updatedPage = {
              ...existingPage,
              blocks: newBlocks,
              status: "completed" as const,
            };

            // Checkpoint atômico imediato no SQLite WAL (sem esperar debounce de 450ms)
            await dbService.savePage(projectId, updatedPage, pageIndex);

            // Atualiza Zustand sem disparar debounce duplicado
            useMangaStore.getState().applyPageFromBatch(pageId, newBlocks, "completed");

            return { blocksCount: newBlocks.length };
          },

          getAncestorContext: (pageIndex) => {
            const currentPages = useMangaStore.getState().pages;
            // Busca dinamicamente a página concluída mais recente na janela [i-3 .. i-1]
            for (let idx = pageIndex - 1; idx >= Math.max(0, pageIndex - 3); idx -= 1) {
              const candidate = currentPages[idx];
              if (candidate && candidate.blocks && candidate.blocks.length > 0) {
                const formatted = formatBlocksAsContext(candidate.blocks);
                if (formatted) {
                  return formatted;
                }
              }
            }
            return null;
          },

          onPageStatusChange: (pageId, status) => {
            const s = useMangaStore.getState();
            if (s.currentProjectId !== activeProjectIdRef.current) {
              return;
            }
            s.setBatchPageStatus(pageId, status);
            if (status === "preparing" || status === "translating" || status === "saving") {
              s.addToProcessingQueue(pageId);
            } else {
              s.removeFromProcessingQueue(pageId);
            }
          },
        }
      );

      engineRef.current = engine;
      unsubscribeRef.current = engine.subscribe((nextSnap) => {
        setSnapshot(nextSnap);
      });
      setSnapshot(engine.getSnapshot());
      engine.start();

      return { started: true };
    },
    [cleanupEngine]
  );

  const pauseBatch = useCallback(() => {
    engineRef.current?.pause();
  }, []);

  const resumeBatch = useCallback(() => {
    engineRef.current?.resume();
  }, []);

  const cancelBatch = useCallback(() => {
    engineRef.current?.cancel();
  }, []);

  const retryFailed = useCallback(() => {
    engineRef.current?.retryFailed();
  }, []);

  const skipCooldown = useCallback(() => {
    engineRef.current?.skipCooldown();
  }, []);

  const dismissBatch = useCallback(() => {
    if (engineRef.current) {
      const current = engineRef.current.getSnapshot();
      if (
        current.status === "running" ||
        current.status === "paused" ||
        current.status === "cooldown"
      ) {
        engineRef.current.cancel();
      }
    }
    cleanupEngine();
    setSnapshot(null);
    useMangaStore.getState().clearBatchPageStatuses();
  }, [cleanupEngine]);

  const isBatchActive =
    snapshot !== null &&
    (snapshot.status === "running" ||
      snapshot.status === "paused" ||
      snapshot.status === "cooldown");

  return {
    snapshot,
    isBatchActive,
    startBatch,
    pauseBatch,
    resumeBatch,
    cancelBatch,
    retryFailed,
    skipCooldown,
    dismissBatch,
  };
}
