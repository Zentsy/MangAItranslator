import React, { useEffect, useState } from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import {
  AlertTriangle,
  Book,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  ExternalLink,
  Loader2,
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

  if (!currentPage) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm font-semibold text-app-text-primary">
          Nenhum projeto aberto no editor.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl bg-app-accent px-4 py-2 text-xs font-bold text-white"
        >
          Voltar para Biblioteca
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
          description: "A IA não retornou blocos utilizáveis para esta página.",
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
          description: "Projeto exportado com imagens, blocos traduzidos e glossário.",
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
      {/* Compact Top Bar */}
      <header className="shrink-0 space-y-1.5 border-b border-app-border bg-app-surface/95 px-2.5 py-2 backdrop-blur-md z-20">
        {/* Row 1: Back, Page X/N, Prev/Next, Status, AI DRAFT */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={handleBackRequest}
              aria-label="Voltar"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-app-border bg-app-bg text-app-text-primary active:border-app-accent"
            >
              <ChevronLeft size={16} />
            </button>

            <div className="flex items-center rounded-lg border border-app-border bg-app-bg">
              <button
                type="button"
                onClick={prevPage}
                disabled={currentPageIndex === 0}
                aria-label="Página anterior"
                className="flex h-8 w-7 items-center justify-center text-app-text-primary disabled:opacity-30"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="px-1 font-mono text-[11px] font-bold text-app-text-primary">
                {currentPageIndex + 1}/{pages.length}
              </span>
              <button
                type="button"
                onClick={nextPage}
                disabled={isLastPage}
                aria-label="Próxima página"
                className="flex h-8 w-7 items-center justify-center text-app-text-primary disabled:opacity-30"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            <button
              type="button"
              onClick={togglePageStatus}
              title={isCompleted ? "Marcar como pendente" : "Marcar como concluída"}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold ${
                isCompleted
                  ? "border-app-success/50 bg-app-success/15 text-app-success"
                  : "border-app-border bg-app-bg text-app-text-secondary"
              }`}
            >
              {isCompleted ? <CheckCircle2 size={13} /> : <Circle size={13} />}
              <span>{isCompleted ? "OK" : "Pend."}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleTranslate()}
            disabled={isTranslating}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-app-accent px-2.5 text-[11px] font-bold uppercase tracking-wide text-white shadow-sm disabled:opacity-50"
          >
            {isTranslating ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Sparkles size={13} />
            )}
            <span>AI DRAFT</span>
          </button>
        </div>

        {/* Row 2: ULTRA, Glossário, Perfil, Exportar */}
        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => setShowBatchPreflightModal(true)}
            disabled={isTranslating || batch.isBatchActive}
            className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-app-accent/40 bg-app-accent/10 px-1.5 text-[11px] font-bold text-app-accent disabled:opacity-40"
          >
            <Zap size={12} />
            <span>ULTRA</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGlossaryModal(true)}
            className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-app-border bg-app-bg px-1.5 text-[11px] font-semibold text-app-text-primary active:border-app-accent"
          >
            <Book size={12} className="text-app-accent" />
            <span>Glossário</span>
          </button>

          <button
            type="button"
            onClick={() => setShowProfileModal(true)}
            className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-app-border bg-app-bg px-1.5 text-[11px] font-semibold text-app-text-primary active:border-app-accent"
          >
            <Sliders size={12} className="text-app-accent" />
            <span>Perfil</span>
          </button>

          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="inline-flex h-7 items-center justify-center gap-1 rounded-lg border border-app-border bg-app-bg px-1.5 text-[11px] font-semibold text-app-text-primary active:border-app-accent"
          >
            <Download size={12} className="text-app-accent" />
            <span>Exportar</span>
          </button>
        </div>
      </header>

      {/* Fullscreen Standard Manga Reading Canvas (Pan + Pinch Zoom ONLY) */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-app-bg">
        <TransformWrapper
          initialScale={1}
          minScale={0.5}
          maxScale={6}
          centerOnInit
          limitToBounds
          key={currentPage.id}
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

      {/* Draggable / Snap Bottom Sheet for Blocks */}
      <MobileBlocksSheet
        pageId={currentPage.id}
        blocks={currentPage.blocks || []}
        isBatchActive={batch.isBatchActive}
        onOpenUltra={() => setShowBatchPreflightModal(true)}
      />

      {/* Batch Progress Drawer positioned cleanly above MobileBottomNav & MobileBlocksSheet */}
      <BatchProgressDrawer
        snapshot={batch.snapshot}
        onPause={batch.pauseBatch}
        onResume={batch.resumeBatch}
        onCancel={batch.cancelBatch}
        onRetryFailed={batch.retryFailed}
        onSkipCooldown={batch.skipCooldown}
        onDismiss={batch.dismissBatch}
        onSelectPage={(idx) => setPageIndex(idx)}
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
      />

      <ConfirmModal
        isOpen={showConfirmLeaveBatch}
        onClose={() => setShowConfirmLeaveBatch(false)}
        onConfirm={() => {
          batch.cancelBatch();
          setShowConfirmLeaveBatch(false);
          onBack();
        }}
        title="Sair enquanto o lote está ativo?"
        description="As páginas concluídas já estão salvas no banco SQLite local, mas as restantes serão canceladas ao sair do editor."
        confirmText="Cancelar lote e sair"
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
