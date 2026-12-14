import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  TransformComponent,
  TransformWrapper,
  type ReactZoomPanPinchRef,
} from "react-zoom-pan-pinch";
import {
  AlertTriangle,
  Book,
  ChevronLeft,
  Download,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Settings,
  Sliders,
  Sparkles,
  Zap,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useMangaStore, type BlockType } from "@/store/useMangaStore";
import { translatePage } from "@/services/translationService";
import { preparePageImageForAi } from "@/services/imagePipelineService";
import { getProviderRateProfile } from "@/services/batchQueueService";
import { CHATGPT_USAGE_URL } from "@/services/chatgptOAuthService";
import { exportMangaiPackage } from "@/services/archiveService";
import { dbService } from "@/services/dbService";
import { exportProject } from "@/utils/exportUtils";
import { getGeminiModelOption } from "@/config/geminiModels";
import { getOllamaModelOption } from "@/config/ollamaModels";
import { getOpenAiCompatibleProvider } from "@/config/openAiCompatibleProviders";
import { useBatchTranslation } from "@/hooks/useBatchTranslation";
import MobileBlocksSheet from "@/mobile/MobileBlocksSheet";
import BatchPreflightModal from "@/components/BatchPreflightModal";
import BatchProgressDrawer from "@/components/BatchProgressDrawer";
import GlossaryModal from "@/components/GlossaryModal";
import ExportModal from "@/components/ExportModal";
import TranslationProfileModal from "@/components/TranslationProfileModal";
import ConfirmModal from "@/components/ConfirmModal";
import StatusModal, { type StatusType } from "@/components/StatusModal";
import NanquimLoading from "@/components/NanquimLoading";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface MobileEditorProps {
  onBack: () => void;
  onOpenSettings: () => void;
  onBatchActiveChange?: (active: boolean) => void;
}

const MobileEditor: React.FC<MobileEditorProps> = ({
  onBack,
  onOpenSettings,
  onBatchActiveChange,
}) => {
  const {
    pages,
    currentPageIndex,
    nextPage,
    prevPage,
    setPageIndex,
    updatePage,
    apiKey,
    openRouterApiKey,
    groqApiKey,
    customApiKey,
    translationEngine,
    geminiModel,
    chatGptModel,
    chatGptSession,
    chatGptModels,
    ollamaModel,
    openAiCompatibleProvider,
    openAiCompatibleModel,
    openRouterModelMode,
    aiThinkingEnabled,
    aiInferBlockTypesEnabled,
    aiSecondPassEnabled,
    batchPaidTierOverride,
    setBatchPaidTierOverride,
    currentProjectId,
    glossary,
    translationProfile,
  } = useMangaStore();

  const batch = useBatchTranslation();
  const currentPage = pages[currentPageIndex];
  const isLastPage = currentPageIndex >= pages.length - 1;

  const [isTranslating, setIsTranslating] = useState(false);
  const [translationStatus, setTranslationStatus] = useState("Preparando...");
  const [isZoomed, setIsZoomed] = useState(false);
  const [isHudVisible, setIsHudVisible] = useState(true);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [pageDirection, setPageDirection] = useState<1 | -1>(1);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const zoomScaleRef = useRef(1);
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const touchSwipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    lockedAxis: "x" | "y" | null;
    multiTouch: boolean;
    moved: boolean;
  } | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showGlossaryModal, setShowGlossaryModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showBatchPreflightModal, setShowBatchPreflightModal] = useState(false);
  const [showConfirmLeaveBatch, setShowConfirmLeaveBatch] = useState(false);
  const [chatGptLimitModal, setChatGptLimitModal] = useState<{
    open: boolean;
    message: string;
  }>({ open: false, message: "" });
  const [statusModal, setStatusModal] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    type: StatusType;
  }>({
    isOpen: false,
    title: "",
    description: "",
    type: "info",
  });

  useEffect(() => {
    onBatchActiveChange?.(batch.isBatchActive);
  }, [batch.isBatchActive, onBatchActiveChange]);

  useEffect(() => {
    zoomScaleRef.current = 1;
    setIsZoomed(false);
    setSwipeOffsetX(0);
    setIsMenuOpen(false);
    touchSwipeRef.current = null;
  }, [currentPage?.id]);

  // Preload adjacent pages silently for instant zero-flash swipes
  useEffect(() => {
    const urlsToPreload = [
      pages[currentPageIndex - 1]?.url,
      pages[currentPageIndex + 1]?.url,
      pages[currentPageIndex + 2]?.url,
    ].filter((u): u is string => Boolean(u));

    urlsToPreload.forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  }, [currentPageIndex, pages]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  const handleGoNextPage = () => {
    if (isLastPage) return;
    setPageDirection(1);
    nextPage();
  };

  const handleGoPrevPage = () => {
    if (currentPageIndex <= 0) return;
    setPageDirection(-1);
    prevPage();
  };

  const handleSelectPageFromScrubber = (targetIdx: number) => {
    setPageDirection(targetIdx >= currentPageIndex ? 1 : -1);
    setPageIndex(targetIdx);
  };

  const handleCanvasTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) {
      touchSwipeRef.current = null;
      setSwipeOffsetX(0);
      return;
    }
    const touch = event.touches[0];
    touchSwipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      lockedAxis: null,
      multiTouch: false,
      moved: false,
    };
  };

  const handleCanvasTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const gesture = touchSwipeRef.current;
    if (!gesture) return;
    if (event.touches.length > 1) {
      gesture.multiTouch = true;
      gesture.moved = true;
      setSwipeOffsetX(0);
      return;
    }

    const touch = event.touches[0];
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      gesture.moved = true;
    }

    if (zoomScaleRef.current > 1.03) return;

    if (!gesture.lockedAxis) {
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        gesture.lockedAxis = Math.abs(dx) > Math.abs(dy) * 1.15 ? "x" : "y";
      }
    }

    if (gesture.lockedAxis === "x") {
      const atBoundary =
        (dx < 0 && isLastPage) || (dx > 0 && currentPageIndex <= 0);
      const damped = atBoundary ? dx * 0.24 : Math.max(-140, Math.min(140, dx * 0.72));
      setSwipeOffsetX(damped);
    }
  };

  const handleCanvasTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const gesture = touchSwipeRef.current;
    touchSwipeRef.current = null;
    if (!gesture || gesture.multiTouch) {
      setSwipeOffsetX(0);
      return;
    }

    const touch = event.changedTouches[0];
    const dx = touch.clientX - gesture.startX;
    const elapsed = Math.max(1, Date.now() - gesture.startTime);

    // Single tap detection for immersive HUD toggle (waits 230ms so double-tap zoom wins)
    if (!gesture.moved && elapsed < 260) {
      const now = Date.now();
      if (now - lastTapRef.current < 240) {
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = 0;
      } else {
        lastTapRef.current = now;
        singleTapTimerRef.current = window.setTimeout(() => {
          setIsHudVisible((prev) => !prev);
          setIsMenuOpen(false);
          singleTapTimerRef.current = null;
        }, 235);
      }
      setSwipeOffsetX(0);
      return;
    }

    if (zoomScaleRef.current > 1.03 || gesture.lockedAxis !== "x") {
      setSwipeOffsetX(0);
      return;
    }

    const velocity = dx / elapsed;
    setSwipeOffsetX(0);

    if ((dx <= -52 || (velocity <= -0.35 && dx <= -24)) && !isLastPage) {
      handleGoNextPage();
    } else if ((dx >= 52 || (velocity >= 0.35 && dx >= 24)) && currentPageIndex > 0) {
      handleGoPrevPage();
    }
  };

  if (!currentPage) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm font-semibold text-app-text-primary">
          Nenhum capítulo aberto no editor.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="rounded-full bg-app-accent px-5 py-2 text-xs font-bold text-white"
        >
          Voltar para o Acervo
        </button>
      </div>
    );
  }

  const selectedOpenAiProvider = getOpenAiCompatibleProvider(openAiCompatibleProvider);
  const currentOpenAiApiKey =
    openAiCompatibleProvider === "openrouter"
      ? openRouterApiKey
      : openAiCompatibleProvider === "groq"
        ? groqApiKey
        : customApiKey;

  const resolvedChatGptModel =
    chatGptModel || chatGptModels[0]?.slug || "gpt-6.2-sol";
  const activeModelId =
    translationEngine === "gemini"
      ? geminiModel
      : translationEngine === "chatgpt"
        ? resolvedChatGptModel
        : translationEngine === "ollama"
          ? ollamaModel
          : openAiCompatibleModel;
  const activeModelLabel =
    translationEngine === "gemini"
      ? getGeminiModelOption(geminiModel).label
      : translationEngine === "chatgpt"
        ? chatGptModels.find((m) => m.slug === resolvedChatGptModel)?.displayName ??
          resolvedChatGptModel
        : translationEngine === "ollama"
          ? getOllamaModelOption(ollamaModel).label
          : selectedOpenAiProvider.models.find((m) => m.id === openAiCompatibleModel)
              ?.label ?? openAiCompatibleModel;

  const handleBackRequest = () => {
    if (batch.isBatchActive) {
      setShowConfirmLeaveBatch(true);
      return;
    }
    onBack();
  };

  const togglePageStatus = () => {
    updatePage(currentPage.id, {
      status: currentPage.status === "completed" ? "pending" : "completed",
    });
  };

  const handleTranslate = async () => {
    if (translationEngine === "gemini" && !apiKey.trim()) {
      setStatusModal({
        isOpen: true,
        title: "Chave Gemini ausente",
        description: "Configure sua Gemini API Key em Ajustes antes de traduzir.",
        type: "warning",
      });
      return;
    }

    if (translationEngine === "chatgpt") {
      if (chatGptSession.status !== "connected") {
        setStatusModal({
          isOpen: true,
          title: "ChatGPT desconectado",
          description: "Conecte sua conta ChatGPT em Ajustes para traduzir.",
          type: "warning",
        });
        return;
      }
      if (!chatGptSession.sharing) {
        setStatusModal({
          isOpen: true,
          title: "Uso do plano não autorizado",
          description: "Ative o uso do plano ChatGPT em Ajustes.",
          type: "warning",
        });
        return;
      }
    }

    if (
      translationEngine === "openaiCompatible" &&
      selectedOpenAiProvider.requiresApiKey &&
      !currentOpenAiApiKey.trim()
    ) {
      setStatusModal({
        isOpen: true,
        title: "Chave de API ausente",
        description: `Configure a ${selectedOpenAiProvider.apiKeyLabel} em Ajustes.`,
        type: "warning",
      });
      return;
    }

    setIsTranslating(true);
    setTranslationStatus("Preparando imagem...");

    let previousContext: string | null = null;
    if (currentPageIndex > 0) {
      const prev = pages[currentPageIndex - 1];
      if (prev.blocks && prev.blocks.length > 0) {
        previousContext = prev.blocks
          .map((b) => `[${b.type}] ${b.text}`)
          .join("\n");
      }
    }

    try {
      const rateProfile = getProviderRateProfile({
        engine: translationEngine,
        openAiProvider: openAiCompatibleProvider,
        openRouterModelMode,
        modelId: activeModelId,
        paidTierOverride: batchPaidTierOverride,
      });

      const prepared = await preparePageImageForAi(currentPage.path, {
        maxWidth: 1600,
        maxHeight: 2400,
        maxBase64Bytes: rateProfile.maxBase64Bytes,
        sliceWebtoons: true,
      });

      const aggregated: Array<{ text: string; type?: BlockType }> = [];
      let rollingContext = previousContext;

      for (let idx = 0; idx < prepared.slices.length; idx += 1) {
        const slice = prepared.slices[idx];
        if (prepared.isWebtoonSliced) {
          setTranslationStatus(
            `Traduzindo fatia ${idx + 1}/${prepared.slices.length}...`
          );
        }

        let sliceResults: Array<{ text: string; type?: BlockType }> = [];
        await translatePage(
          translationEngine,
          apiKey,
          openRouterApiKey,
          groqApiKey,
          customApiKey,
          geminiModel,
          ollamaModel,
          openAiCompatibleProvider,
          openAiCompatibleModel,
          openRouterModelMode,
          aiThinkingEnabled,
          aiInferBlockTypesEnabled,
          slice.base64,
          glossary,
          rollingContext,
          (results) => {
            sliceResults = results;
          },
          undefined,
          (status) => {
            setTranslationStatus(status.message);
          },
          translationProfile,
          aiSecondPassEnabled,
          { chatGptModel: resolvedChatGptModel }
        );

        const tailSet = new Set(
          aggregated
            .slice(-3)
            .map((b) => b.text.trim().toLowerCase().replace(/\s+/g, " "))
        );
        let skipped = 0;
        for (const item of sliceResults) {
          const norm = item.text.trim().toLowerCase().replace(/\s+/g, " ");
          if (prepared.isWebtoonSliced && idx > 0 && skipped < 2 && tailSet.has(norm)) {
            skipped += 1;
            continue;
          }
          aggregated.push(item);
        }

        if (sliceResults.length > 0) {
          rollingContext = sliceResults
            .map((b) => `[${b.type ?? "none"}] ${b.text}`)
            .join("\n");
        }
      }

      if (aggregated.length === 0) {
        setStatusModal({
          isOpen: true,
          title: "Nenhum texto detectado",
          description: "A IA não retornou falas utilizáveis nesta página.",
          type: "warning",
        });
      } else {
        const newBlocks = aggregated.map((res) => ({
          id: crypto.randomUUID(),
          text: res.text,
          type: (res.type ?? "none") as BlockType,
        }));
        updatePage(currentPage.id, {
          blocks: [...(currentPage.blocks || []), ...newBlocks],
          status: "completed",
        });
      }
    } catch (error) {
      const errorInfo = error as { message?: string; code?: string } | null;
      if (errorInfo?.code === "subscription_sharing_usage_limit_exceeded") {
        setChatGptLimitModal({
          open: true,
          message:
            errorInfo.message ||
            "Você atingiu o limite de uso do seu plano ChatGPT.",
        });
        return;
      }

      setStatusModal({
        isOpen: true,
        title: "Erro na tradução",
        description:
          errorInfo?.message ||
          "Não foi possível traduzir esta página agora. Verifique sua conexão e chave.",
        type: "error",
      });
    } finally {
      setIsTranslating(false);
      setTranslationStatus("Preparando...");
    }
  };

  const handleExport = async (format: "txt" | "docx") => {
    try {
      const success = await exportProject(pages, format);
      if (success) {
        setStatusModal({
          isOpen: true,
          title: "Exportação concluída",
          description: `Arquivo .${format} salvo com sucesso.`,
          type: "success",
        });
      }
    } catch (error) {
      setStatusModal({
        isOpen: true,
        title: "Erro na exportação",
        description:
          error instanceof Error ? error.message : "Não foi possível salvar o arquivo.",
        type: "error",
      });
    }
  };

  const handleExportMangai = async () => {
    if (!currentProjectId) return;
    try {
      const projects = await dbService.getProjects().catch(() => []);
      const projectName =
        projects.find((p) => p.id === currentProjectId)?.name ||
        pages[0]?.name ||
        "capitulo_mangai";
      const ok = await exportMangaiPackage(currentProjectId, projectName);
      if (ok) {
        setStatusModal({
          isOpen: true,
          title: "Pacote .mangai salvo",
          description: "Capítulo exportado com imagens, falas traduzidas e glossário.",
          type: "success",
        });
      }
    } catch (error) {
      setStatusModal({
        isOpen: true,
        title: "Erro ao exportar .mangai",
        description:
          error instanceof Error ? error.message : "Falha ao salvar pacote .mangai.",
        type: "error",
      });
    }
  };

  const isCompleted = currentPage.status === "completed";

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-app-bg">
      {/* Full-Bleed Manga Reading Canvas (Single Tap = Toggle HUD, Swipe = Flip Page, Pinch = Free Zoom/Pan) */}
      <div
        className="relative min-h-0 flex-1 overflow-hidden bg-app-bg touch-pan-y"
        onTouchStart={handleCanvasTouchStart}
        onTouchMove={handleCanvasTouchMove}
        onTouchEnd={handleCanvasTouchEnd}
        onTouchCancel={() => {
          touchSwipeRef.current = null;
          setSwipeOffsetX(0);
        }}
      >
        {/* Floating Translucent Gradient Top HUD (Tachiyomi / Inspicado Reader Pattern) */}
        <AnimatePresence initial={false}>
          {isHudVisible && (
            <motion.header
              initial={{ opacity: 0, y: -18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -18 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-1.5 bg-gradient-to-b from-black/80 via-black/45 to-transparent px-3 pt-2.5 pb-5"
            >
              {/* Left: Back + Compact Status & Page Pill */}
              <div className="flex min-w-0 items-center gap-1.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={handleBackRequest}
                  aria-label="Voltar"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-app-surface/85 text-app-text-primary shadow-md backdrop-blur-xl"
                >
                  <ChevronLeft size={17} />
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.93 }}
                  onClick={togglePageStatus}
                  title={isCompleted ? "Marcar como pendente" : "Marcar como concluída"}
                  className="flex h-9 items-center gap-2 rounded-full border border-white/15 bg-app-surface/85 px-3 shadow-md backdrop-blur-xl"
                >
                  <span
                    className={`h-2 w-2 rounded-full transition-colors ${
                      isCompleted ? "bg-app-success" : "bg-app-accent"
                    }`}
                  />
                  <span className="font-mono text-xs font-bold text-app-text-primary">
                    {currentPageIndex + 1}/{pages.length}
                  </span>
                </motion.button>
              </div>

              {/* Right: AI Draft + ULTRA + Overflow Menu */}
              <div className="flex shrink-0 items-center gap-1.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.93 }}
                  onClick={() => void handleTranslate()}
                  disabled={isTranslating}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-app-accent px-3.5 text-xs font-bold text-white shadow-[0_6px_16px_rgb(var(--app-accent)/0.45)] disabled:opacity-50"
                >
                  {isTranslating ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Sparkles size={13} />
                  )}
                  <span>AI Draft</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={() => setShowBatchPreflightModal(true)}
                  disabled={isTranslating || batch.isBatchActive}
                  aria-label="Tradução em lote ULTRA"
                  className="inline-flex h-9 items-center gap-1 rounded-full border border-app-accent/55 bg-app-surface/85 px-2.5 text-xs font-bold text-app-accent shadow-md backdrop-blur-xl disabled:opacity-40"
                >
                  <Zap size={12} />
                  <span>ULTRA</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => setIsMenuOpen((prev) => !prev)}
                  aria-label="Mais opções"
                  aria-expanded={isMenuOpen}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-app-surface/85 text-app-text-primary shadow-md backdrop-blur-xl"
                >
                  <MoreHorizontal size={17} />
                </motion.button>
              </div>

              {/* Animated Overflow Popover Menu */}
              <AnimatePresence>
                {isMenuOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Fechar menu"
                      onClick={() => setIsMenuOpen(false)}
                      className="fixed inset-0 z-30 bg-black/25"
                    />
                    <motion.div
                      initial={{ opacity: 0, scale: 0.92, y: -6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.92, y: -6 }}
                      transition={{ duration: 0.14 }}
                      className="absolute right-3 top-14 z-40 w-48 overflow-hidden rounded-2xl border border-app-border/80 bg-app-surface/98 p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.5)] backdrop-blur-xl"
                    >
                      {[
                        {
                          label: "Glossário",
                          icon: Book,
                          onClick: () => {
                            setIsMenuOpen(false);
                            setShowGlossaryModal(true);
                          },
                        },
                        {
                          label: "Perfil de Tradução",
                          icon: Sliders,
                          onClick: () => {
                            setIsMenuOpen(false);
                            setShowProfileModal(true);
                          },
                        },
                        {
                          label: "Exportar",
                          icon: Download,
                          onClick: () => {
                            setIsMenuOpen(false);
                            setShowExportModal(true);
                          },
                        },
                        {
                          label: "Ajustes de IA",
                          icon: Settings,
                          onClick: () => {
                            setIsMenuOpen(false);
                            onOpenSettings();
                          },
                        },
                      ].map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.label}
                            type="button"
                            onClick={item.onClick}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-app-text-primary active:bg-app-bg"
                          >
                            <Icon size={14} className="text-app-accent" />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </motion.header>
          )}
        </AnimatePresence>

        {/* Page Artwork */}
        <AnimatePresence mode="popLayout" initial={false} custom={pageDirection}>
          <motion.div
            key={currentPage.id}
            custom={pageDirection}
            initial={{ opacity: 0.4, x: pageDirection * 32 }}
            animate={{ opacity: 1, x: swipeOffsetX }}
            exit={{ opacity: 0.25, x: pageDirection * -32 }}
            transition={
              swipeOffsetX !== 0
                ? { duration: 0 }
                : { type: "spring", stiffness: 420, damping: 36, mass: 0.75 }
            }
            className="h-full w-full"
          >
            <TransformWrapper
              ref={transformRef}
              initialScale={1}
              minScale={1}
              maxScale={6}
              centerOnInit
              centerZoomedOut
              limitToBounds={false}
              alignmentAnimation={{ disabled: true }}
              doubleClick={{ mode: "toggle", step: 1.5 }}
              panning={{ disabled: !isZoomed }}
              onTransformed={(_ref, state) => {
                zoomScaleRef.current = state.scale;
              }}
              onZoomStop={() => {
                const zoomedNow = zoomScaleRef.current > 1.03;
                setIsZoomed((prev) => (prev === zoomedNow ? prev : zoomedNow));
              }}
              onPinchingStop={() => {
                const zoomedNow = zoomScaleRef.current > 1.03;
                setIsZoomed((prev) => (prev === zoomedNow ? prev : zoomedNow));
              }}
            >
              <TransformComponent
                wrapperStyle={{ width: "100%", height: "100%" }}
                contentStyle={{
                  width: "100%",
                  height: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {currentPage.url ? (
                  <img
                    src={currentPage.url}
                    alt={currentPage.name}
                    draggable={false}
                    className="max-h-full max-w-full select-none object-contain"
                  />
                ) : (
                  <NanquimLoading compact text="Carregando página..." />
                )}
              </TransformComponent>
            </TransformWrapper>
          </motion.div>
        </AnimatePresence>

        {/* Floating Reset Zoom Pill when zoomed in */}
        <AnimatePresence>
          {isZoomed && (
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.85, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.85, y: 8 }}
              transition={{ duration: 0.16 }}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onClick={() => {
                transformRef.current?.resetTransform(180);
                zoomScaleRef.current = 1;
                setIsZoomed(false);
              }}
              className="absolute bottom-3 right-3 z-20 rounded-full border border-app-accent/60 bg-app-surface/92 px-3 py-1.5 text-[11px] font-bold text-app-accent shadow-lg backdrop-blur-md active:scale-95"
            >
              1× Ajustar
            </motion.button>
          )}
        </AnimatePresence>

        {/* Live Swipe Edge Hint */}
        {Math.abs(swipeOffsetX) > 22 && (
          <div
            className={`pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 rounded-full border border-app-border bg-app-surface/92 px-3 py-1.5 text-[11px] font-bold text-app-text-primary shadow-md backdrop-blur-sm ${
              swipeOffsetX < 0 ? "right-3" : "left-3"
            }`}
          >
            {swipeOffsetX < 0
              ? isLastPage
                ? "Última página"
                : `Pág. ${currentPageIndex + 2} →`
              : currentPageIndex <= 0
                ? "Primeira página"
                : `← Pág. ${currentPageIndex}`}
          </div>
        )}

        {/* Active Single-Page Translation Overlay */}
        {isTranslating && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-app-bg/85 px-6 text-center backdrop-blur-sm">
            <NanquimLoading
              compact={false}
              text={translationStatus}
              subtitle="TRADUZINDO PÁGINA"
            />
          </div>
        )}
      </div>

      {/* Draggable / Snap Bottom Sheet with Page Scrubber & Live Preview */}
      <MobileBlocksSheet
        pageId={currentPage.id}
        blocks={currentPage.blocks || []}
        pages={pages}
        currentPageIndex={currentPageIndex}
        onSelectPage={handleSelectPageFromScrubber}
        isBatchActive={batch.isBatchActive}
        onOpenUltra={() => setShowBatchPreflightModal(true)}
      />

      {/* Batch Progress Drawer positioned cleanly above MobileBlocksSheet */}
      <BatchProgressDrawer
        snapshot={batch.snapshot}
        onPause={batch.pauseBatch}
        onResume={batch.resumeBatch}
        onCancel={batch.cancelBatch}
        onRetryFailed={batch.retryFailed}
        onSkipCooldown={batch.skipCooldown}
        onDismiss={batch.dismissBatch}
        onSelectPage={handleSelectPageFromScrubber}
        onOpenSettings={onOpenSettings}
        onOpenChatGptUsage={() => {
          void openUrl(CHATGPT_USAGE_URL).catch(console.error);
        }}
        mobileBottomOffset
      />

      {/* Modals */}
      <BatchPreflightModal
        open={showBatchPreflightModal}
        onOpenChange={setShowBatchPreflightModal}
        pages={pages}
        currentPageIndex={currentPageIndex}
        engine={translationEngine}
        openAiProvider={openAiCompatibleProvider}
        openRouterModelMode={openRouterModelMode}
        modelLabel={activeModelLabel}
        modelId={activeModelId}
        aiSecondPassEnabled={aiSecondPassEnabled}
        aiThinkingEnabled={aiThinkingEnabled}
        paidTierOverride={batchPaidTierOverride}
        onChangePaidTierOverride={setBatchPaidTierOverride}
        onConfirm={(config) => {
          const result = batch.startBatch(config);
          if (result.started) {
            setShowBatchPreflightModal(false);
          } else {
            setStatusModal({
              isOpen: true,
              title: "Não foi possível iniciar o lote",
              description:
                result.error ?? "Verifique as configurações do motor selecionado.",
              type: "warning",
            });
          }
        }}
      />

      <ExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        onExport={handleExport}
        onExportMangai={handleExportMangai}
      />

      <GlossaryModal
        isOpen={showGlossaryModal}
        onClose={() => setShowGlossaryModal(false)}
      />

      <TranslationProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        compact
      />

      <ConfirmModal
        isOpen={showConfirmLeaveBatch}
        onClose={() => setShowConfirmLeaveBatch(false)}
        onConfirm={() => {
          batch.cancelBatch();
          setShowConfirmLeaveBatch(false);
          onBack();
        }}
        title="Sair enquanto o lote está rodando?"
        description="O que já foi traduzido está salvo, mas sair agora interrompe as páginas restantes."
        confirmText="Parar lote e sair"
        variant="destructive"
      />

      <Dialog
        open={chatGptLimitModal.open}
        onOpenChange={(open) => setChatGptLimitModal((prev) => ({ ...prev, open }))}
      >
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md border-2 border-app-border bg-app-card p-5 shadow-ink-lg">
          <DialogHeader className="text-left">
            <div className="flex items-center gap-2.5">
              <AlertTriangle size={18} className="text-amber-500 shrink-0" />
              <DialogTitle className="text-base font-bold text-app-text-primary">
                Limite de uso do ChatGPT
              </DialogTitle>
            </div>
            <DialogDescription className="pt-2 text-xs leading-relaxed text-app-text-secondary">
              {chatGptLimitModal.message}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                setChatGptLimitModal({ open: false, message: "" });
                onOpenSettings();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-app-border bg-app-surface px-4 py-2 text-xs font-semibold text-app-text-primary"
            >
              <Settings size={13} />
              <span>Trocar motor de IA</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void openUrl(CHATGPT_USAGE_URL).catch(console.error);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-app-accent px-4 py-2 text-xs font-bold text-white"
            >
              <span>Gerenciar uso</span>
              <ExternalLink size={12} />
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <StatusModal
        isOpen={statusModal.isOpen}
        onClose={() => setStatusModal({ ...statusModal, isOpen: false })}
        title={statusModal.title}
        description={statusModal.description}
        type={statusModal.type}
      />
    </div>
  );
};

export default MobileEditor;
