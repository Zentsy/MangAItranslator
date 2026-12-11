import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { TransformWrapper, TransformComponent, useControls, useTransformComponent } from "react-zoom-pan-pinch";
import { useTranslation } from "react-i18next";
import { useMangaStore, BlockType } from "@/store/useMangaStore";
import { translatePage } from "@/services/translationService";
import { dbService } from "@/services/dbService";
import TranslationProfileModal from "@/components/TranslationProfileModal";
import { exportProject } from "@/utils/exportUtils";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTheme } from "@/contexts/ThemeContext";
import { getOpenAiCompatibleProvider } from "@/config/openAiCompatibleProviders";
import { getGeminiModelOption } from "@/config/geminiModels";
import { getOllamaModelOption } from "@/config/ollamaModels";
import { CHATGPT_USAGE_URL } from "@/services/chatgptOAuthService";
import { preparePageImageForAi } from "@/services/imagePipelineService";
import { getProviderRateProfile } from "@/services/batchQueueService";
import { useBatchTranslation } from "@/hooks/useBatchTranslation";
import NanquimLoading from "@/components/NanquimLoading";
import ConfirmModal from "@/components/ConfirmModal";
import StatusModal, { StatusType } from "@/components/StatusModal";
import ExportModal from "@/components/ExportModal";
import GlossaryModal from "@/components/GlossaryModal";
import BatchPreflightModal from "@/components/BatchPreflightModal";
import BatchProgressDrawer from "@/components/BatchProgressDrawer";
import { ChatGptLogo } from "@/components/icons/EngineLogos";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  GPenIcon,
  RectBubbleIcon,
  ShoutBubbleIcon,
  ThoughtBubbleIcon,
  DoubleBubbleIcon,
  TonboZoomInIcon,
  TonboZoomOutIcon,
  TonboFitIcon,
  ScrollExportIcon,
  DialoguePolishIcon,
} from "@/components/icons/MangaIcons";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  RefreshCcw,
  Flag,
  Brain,
  Tags,
  Book,
  Zap,
  Crosshair,
  Eye,
  EyeOff,
  ChevronDown,
  Sliders,
  ExternalLink,
  AlertTriangle,
  Settings,
} from "lucide-react";

const ZoomControls = () => {
  const { zoomIn, zoomOut, resetTransform } = useControls();
  const zoomPercent = useTransformComponent(
    useCallback(({ state }) => Math.round(state.scale * 100), [])
  );
  return (
    <div className="absolute bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1.5 border-2 border-app-border bg-app-card/95 px-2 py-1 shadow-ink opacity-0 transition-all duration-200 group-hover:opacity-100 group-hover:-translate-y-1">
      <span className="font-pixel text-[9px] font-bold text-app-text-secondary/70 px-1 select-none">
        ZOOM {zoomPercent}%
      </span>
      <button
        type="button"
        title="Aumentar Zoom (+)"
        className="h-7 w-7 border border-app-border bg-app-surface text-app-text-primary hover:border-app-accent hover:text-app-accent flex items-center justify-center shadow-ink-sm transition-all"
        onClick={() => zoomIn()}
      >
        <TonboZoomInIcon size={14} />
      </button>
      <button
        type="button"
        title="Diminuir Zoom (-)"
        className="h-7 w-7 border border-app-border bg-app-surface text-app-text-primary hover:border-app-accent hover:text-app-accent flex items-center justify-center shadow-ink-sm transition-all"
        onClick={() => zoomOut()}
      >
        <TonboZoomOutIcon size={14} />
      </button>
      <div className="mx-0.5 h-4 w-px bg-app-border" />
      <button
        type="button"
        title="Ajustar à Tela (Reset)"
        className="h-7 w-7 border border-app-border bg-app-surface text-app-text-primary hover:border-app-accent hover:text-app-accent flex items-center justify-center shadow-ink-sm transition-all"
        onClick={() => resetTransform()}
      >
        <TonboFitIcon size={14} />
      </button>
    </div>
  );
};

interface EditorViewProps {
  onBack: () => void;
  onOpenSettings?: () => void;
  onBatchActiveChange?: (active: boolean) => void;
}

const EditorView: React.FC<EditorViewProps> = ({
  onBack,
  onOpenSettings,
  onBatchActiveChange,
}) => {
  const { t } = useTranslation();
  const {
    pages,
    currentPageIndex,
    nextPage,
    prevPage,
    updateBlock,
    reorderBlocks,
    addBlock,
    removeBlock,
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
    setAiThinkingEnabled,
    aiInferBlockTypesEnabled,
    setAiInferBlockTypesEnabled,
    aiSecondPassEnabled,
    setAiSecondPassEnabled,
    batchPaidTierOverride,
    setBatchPaidTierOverride,
    currentProjectId,
    clearStore,
    cancelPendingSaves,
    glossary,
    processingQueue,
    batchPageStatuses,
    translationProfile,
  } = useMangaStore();

  const { theme } = useTheme();
  const batch = useBatchTranslation();

  const currentPage = pages[currentPageIndex];
  const isLastPage = currentPageIndex === pages.length - 1;
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationStatus, setTranslationStatus] = useState("Preparando traducao...");
  const [translationStartedAt, setTranslationStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showGlossaryModal, setShowGlossaryModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showBatchPreflightModal, setShowBatchPreflightModal] = useState(false);
  const [showConfirmLeaveBatch, setShowConfirmLeaveBatch] = useState(false);
  const [chatGptLimitModal, setChatGptLimitModal] = useState<{
    open: boolean;
    message: string;
  }>({ open: false, message: "" });
  const [finishAfterExport, setFinishAfterExport] = useState(false);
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

  const [showBalloons, setShowBalloons] = useState(false);
  const [hoveredBlockId, setHoveredBlockId] = useState<string | null>(null);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<"ai" | "tools" | "export" | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const filmstripItemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [canvasElement, setCanvasElement] = useState<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [imageAspectRatio, setImageAspectRatio] = useState<number | null>(null);

  useEffect(() => {
    onBatchActiveChange?.(batch.isBatchActive);
  }, [batch.isBatchActive, onBatchActiveChange]);

  useEffect(() => {
    const activePage = pages[currentPageIndex];
    if (!activePage) return;
    const chipEl = filmstripItemRefs.current[activePage.id];
    chipEl?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, [currentPageIndex, pages]);

  useEffect(() => {
    if (!canvasElement) {
      return;
    }

    const updateSize = () => {
      setCanvasSize({
        width: canvasElement.clientWidth,
        height: canvasElement.clientHeight,
      });
    };

    updateSize();
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }

      const nextWidth = Math.round(entry.contentRect.width);
      const nextHeight = Math.round(entry.contentRect.height);
      setCanvasSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      );
    });

    observer.observe(canvasElement);
    return () => observer.disconnect();
  }, [canvasElement]);

  useEffect(() => {
    setImageAspectRatio(null);
  }, [currentPageIndex, currentPage?.id]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };

    if (openMenu) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [openMenu]);

  useEffect(() => {
    setHoveredBlockId(null);
    setSelectedBlockId(null);
    setOpenMenu(null);
  }, [currentPageIndex]);

  const textareaRefs = useRef<(HTMLTextAreaElement | null)[]>([]);

  useEffect(() => {
    if (!isTranslating || !translationStartedAt) {
      setElapsedSeconds(0);
      return;
    }

    const interval = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - translationStartedAt) / 1000));
    }, 1000);

    return () => window.clearInterval(interval);
  }, [isTranslating, translationStartedAt]);

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, index: number) => {
    // Prevent Ctrl+Enter from bubbling to global handler (which triggers AI)
    if (e.ctrlKey && e.key === 'Enter') {
      e.stopPropagation(); 
      e.preventDefault();
      
      if (index < (currentPage.blocks?.length || 0) - 1) {
        const nextTextarea = textareaRefs.current[index + 1];
        nextTextarea?.focus();
        nextTextarea?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        // Last block: go to next page
        if (currentPageIndex < pages.length - 1) {
          nextPage();
          setTimeout(() => {
            const first = textareaRefs.current[0];
            first?.focus();
            first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 150);
        }
      }
    }

    // Alt + 1-4 to change block type
    if (e.altKey) {
      const types: BlockType[] = ['rect', 'outside', 'thought', 'double'];
      const keyNum = parseInt(e.key);
      if (keyNum >= 1 && keyNum <= 4) {
        e.preventDefault();
        updateBlock(currentPage.id, currentPage.blocks[index].id, { type: types[keyNum - 1] });
      }
    }

    // Shortcut: M to merge with next
    if (e.altKey && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      const currentBlock = currentPage.blocks[index];
      const nextBlock = currentPage.blocks[index + 1];
      if (nextBlock) {
        updateBlock(currentPage.id, currentBlock.id, { text: `${currentBlock.text} ${nextBlock.text}`.trim() });
        removeBlock(currentPage.id, nextBlock.id);
      }
    }

    // Shortcut: S to swap with next
    if (e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (index < (currentPage.blocks?.length || 0) - 1) {
        reorderBlocks(currentPage.id, index, index + 1);
      }
    }
  };

  // Atalhos globais de teclado. Registrado antes do early return abaixo para
  // respeitar as Rules of Hooks (hooks nao podem ser condicionais).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;

      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        void handleTranslate();
      }

      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        if (currentPage) {
          void useMangaStore.getState().savePageToDb(currentPage.id);
        }
      }

      if (!isTyping) {
        if (event.key === 'ArrowRight' || event.key === 'd') nextPage();
        if (event.key === 'ArrowLeft' || event.key === 'a') prevPage();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPageIndex, currentPage?.id, isTranslating, apiKey, translationEngine, geminiModel, chatGptModel, chatGptSession.status]);

  const currentPageBlocks = currentPage?.blocks;
  const displayedBubbles = useMemo(() => {
    return (currentPageBlocks || [])
      .filter((b) => b.bbox != null)
      .map((b, idx) => ({
        id: b.id,
        blockId: b.id,
        orderIndex: idx + 1,
        x: b.bbox!.x,
        y: b.bbox!.y,
        width: b.bbox!.width,
        height: b.bbox!.height,
        text: b.text,
      }));
  }, [currentPageBlocks]);

  if (!currentPage) return null;

  const pageImageSrc = currentPage.url || "";
  const hasCanvasMeasurements = canvasSize.width > 0 && canvasSize.height > 0;
  const maxFitWidth = hasCanvasMeasurements ? Math.max(160, canvasSize.width - 36) : undefined;
  const maxFitHeight = hasCanvasMeasurements ? Math.max(160, canvasSize.height - 56) : undefined;
  const isLongVerticalStrip = imageAspectRatio !== null && imageAspectRatio > 2.6;
  const selectedOpenAiProvider = getOpenAiCompatibleProvider(openAiCompatibleProvider);
  const currentOpenAiApiKey =
    openAiCompatibleProvider === "openrouter"
      ? openRouterApiKey
      : openAiCompatibleProvider === "groq"
        ? groqApiKey
        : customApiKey;

  const handleBubbleClick = (bubble: { id: string; blockId?: string | null }) => {
    const targetBlockId = bubble.blockId || bubble.id;
    setSelectedBlockId(targetBlockId);

    const blockIndex = (currentPage?.blocks || []).findIndex((b) => b.id === targetBlockId);
    if (blockIndex !== -1) {
      const textarea = textareaRefs.current[blockIndex];
      textarea?.focus();
      textarea?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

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
          : selectedOpenAiProvider.models.find((m) => m.id === openAiCompatibleModel)?.label ??
            openAiCompatibleModel;

  const handleOpenChatGptUsage = async () => {
    try {
      await openUrl(CHATGPT_USAGE_URL);
    } catch (err) {
      console.error("Erro ao abrir pagina de uso do ChatGPT:", err);
    }
  };

  const handleBackRequest = () => {
    if (batch.isBatchActive) {
      setShowConfirmLeaveBatch(true);
      return;
    }
    onBack();
  };

  const handleTranslate = async () => {
    if (translationEngine === "gemini" && !apiKey) {
      setStatusModal({
        isOpen: true,
        title: "Erro de Configuracao",
        description: "A API Key do Gemini nao foi encontrada. Configure-a no Dashboard.",
        type: "error",
      });
      return;
    }

    if (translationEngine === "chatgpt") {
      if (chatGptSession.status !== "connected") {
        setStatusModal({
          isOpen: true,
          title: "ChatGPT Desconectado",
          description:
            chatGptSession.status === "reauth_required"
              ? "Sua sessão ChatGPT expirou. Reconecte sua conta em Configurações -> Motores de IA."
              : "Conecte sua conta ChatGPT (Plus/Pro/Go/Business) em Configurações -> Motores de IA antes de gerar o AI Draft.",
          type: "warning",
        });
        return;
      }
      if (!chatGptSession.sharing) {
        setStatusModal({
          isOpen: true,
          title: "Uso do Plano Não Autorizado",
          description:
            "Sua conta ChatGPT está logada, mas sem permissão de uso do plano. Ative o uso do plano nas Configurações.",
          type: "warning",
        });
        return;
      }
    }

    if (
      translationEngine === "openaiCompatible" &&
      selectedOpenAiProvider.requiresApiKey &&
      !currentOpenAiApiKey
    ) {
      setStatusModal({
        isOpen: true,
        title: "Erro de Configuracao",
        description: `A ${selectedOpenAiProvider.apiKeyLabel} nao foi encontrada. Configure-a em Ajustes.`,
        type: "error",
      });
      return;
    }

    setIsTranslating(true);
    setTranslationStartedAt(Date.now());
    setTranslationStatus(
      translationEngine === "chatgpt"
        ? `Preparando página para ${activeModelLabel} (plano ChatGPT)...`
        : translationEngine === "ollama"
          ? `Otimizando imagem para ${ollamaModel}...`
          : translationEngine === "openaiCompatible"
            ? `Preparando imagem para ${selectedOpenAiProvider.label}...`
            : "Preparando imagem para o Gemini..."
    );

    // Contexto da pagina anterior
    let previousContext: string | null = null;
    if (currentPageIndex > 0) {
      const prevPage = pages[currentPageIndex - 1];
      if (prevPage.blocks && prevPage.blocks.length > 0) {
        previousContext = prevPage.blocks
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
            `Webtoon longo detectado: traduzindo fatia ${idx + 1}/${prepared.slices.length}...`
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
          aggregated.slice(-3).map((b) => b.text.trim().toLowerCase().replace(/\s+/g, " "))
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
          title: "Resposta Vazia da IA",
          description:
            translationEngine === "ollama"
              ? "O modelo local respondeu, mas nao devolveu blocos utilizaveis. Isso e comum em modelos pequenos/CPU-only. Tente outra pagina ou use Gemini."
              : translationEngine === "chatgpt"
                ? "O ChatGPT respondeu, mas nao detectou textos utilizaveis nesta pagina."
                : translationEngine === "openaiCompatible"
                  ? "O provedor respondeu, mas nao devolveu blocos utilizaveis. Confira se o modelo selecionado suporta vision."
                  : "A IA respondeu sem blocos utilizaveis para esta pagina.",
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
      let friendlyMessage = "Ocorreu um erro inesperado ao processar a pagina.";
      const errorInfo = error as { message?: string; statusText?: string; code?: string } | null;
      const errorStr = [errorInfo?.message, errorInfo?.statusText, String(error)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const errorCode = typeof errorInfo?.code === "string" ? errorInfo.code : "";

      if (errorCode === "subscription_sharing_usage_limit_exceeded") {
        setChatGptLimitModal({
          open: true,
          message:
            errorInfo?.message ||
            "Você atingiu o limite de uso semanal por aplicativo ou a janela temporária do seu plano ChatGPT.",
        });
        return;
      }

      if (errorCode === "subscription_sharing_user_not_eligible") {
        friendlyMessage =
          "Esta conta ou workspace ChatGPT não é elegível para uso externo do plano (ex.: plano Free ou acesso externo desabilitado no workspace Business/Enterprise).";
      } else if (
        errorCode === "chatpass_v2_scope_not_authorized" ||
        errorCode === "chatpass_v2_invalid_authorization_context"
      ) {
        friendlyMessage =
          "A permissão de uso do plano ChatGPT precisa ser reautorizada. Abra Configurações -> ChatGPT (Plano) e clique em 'Ativar uso do plano'.";
      } else if (
        errorCode === "reauth_required" ||
        errorCode === "authentication_error" ||
        errorCode === "not_signed_in"
      ) {
        friendlyMessage =
          errorInfo?.message ??
          "Sua sessão ChatGPT precisa ser reconectada em Configurações -> Motores de IA.";
      } else if (errorCode === "GEMINI_INVALID_KEY" || errorStr.includes("api key not valid") || errorStr.includes("invalid api key")) {
        friendlyMessage = "Sua chave de API do Gemini e invalida. Verifique-a nas configuracoes.";
      } else if (errorCode === "GEMINI_RATE_LIMIT" || errorStr.includes("429") || errorStr.includes("quota") || errorStr.includes("too many requests")) {
        friendlyMessage = "O Google recusou a requisicao com 429. Isso normalmente significa quota, billing ou limite temporario no projeto do Gemini, e pode acontecer ate com chave nova.";
      } else if (errorCode === "GEMINI_FORBIDDEN" || errorStr.includes("permission denied") || errorStr.includes("forbidden")) {
        friendlyMessage = "A chave foi aceita, mas o projeto nao tem permissao para usar a Gemini API. Confira a chave, o projeto no AI Studio e se a API esta habilitada.";
      } else if (errorCode === "GEMINI_BAD_REQUEST") {
        friendlyMessage = "O Gemini recusou a requisicao. Confira se a chave pertence ao projeto certo e se esse projeto tem quota disponivel.";
      } else if (
        translationEngine === "ollama" &&
        (errorStr.includes("network") || errorStr.includes("fetch") || errorStr.includes("ollama nao encontrado"))
      ) {
        friendlyMessage = "Nao consegui falar com o Ollama. Verifique se ele esta aberto e rodando na sua maquina.";
      } else if (
        translationEngine === "openaiCompatible" &&
        (errorStr.includes("network") || errorStr.includes("fetch"))
      ) {
        friendlyMessage =
          selectedOpenAiProvider.id === "lmstudio"
            ? "Nao consegui falar com o LM Studio. Abra o servidor local na porta 1234 e confira se o modelo esta carregado."
            : `Nao consegui falar com ${selectedOpenAiProvider.label}. Verifique sua internet e tente novamente.`;
      } else if (
        translationEngine === "ollama" &&
        (errorStr.includes("tempo limite") || errorStr.includes("timeout"))
      ) {
        friendlyMessage = "O Ollama demorou demais para responder. Em CPU isso pode acontecer; tente uma pagina mais simples ou use Gemini.";
      } else if (errorStr.includes("modelo do ollama nao encontrado") || errorStr.includes("not found")) {
        friendlyMessage = `O modelo ${ollamaModel} ainda nao foi baixado. Rode "ollama pull ${ollamaModel}" no terminal.`;
      } else if (errorCode === "OPENAI_COMPATIBLE_MISSING_KEY" || errorCode === "OPENAI_COMPATIBLE_INVALID_KEY") {
        friendlyMessage = errorInfo?.message ?? `Confira a chave salva para ${selectedOpenAiProvider.label}.`;
      } else if (errorCode === "OPENAI_COMPATIBLE_RATE_LIMIT") {
        friendlyMessage = errorInfo?.message ?? `${selectedOpenAiProvider.label} retornou limite de uso. Tente novamente em alguns minutos.`;
      } else if (errorCode === "OPENAI_COMPATIBLE_FORBIDDEN") {
        friendlyMessage = errorInfo?.message ?? `${selectedOpenAiProvider.label} recusou a requisicao. Confira permissao, saldo e modelo.`;
      } else if (errorCode === "OPENAI_COMPATIBLE_BAD_REQUEST") {
        friendlyMessage = errorInfo?.message ?? `Confira se ${openAiCompatibleModel} suporta vision em ${selectedOpenAiProvider.label}.`;
      } else if (errorCode === "OPENAI_COMPATIBLE_TIMEOUT") {
        friendlyMessage = errorInfo?.message ?? `${selectedOpenAiProvider.label} demorou demais para responder. Tente uma página mais simples ou outro modelo.`;
      } else if (errorCode === "OPENAI_COMPATIBLE_UNKNOWN") {
        friendlyMessage = errorInfo?.message ?? `${selectedOpenAiProvider.label} retornou um erro inesperado.`;
      } else if (errorInfo?.message && translationEngine === "chatgpt") {
        friendlyMessage = errorInfo.message;
      } else if (errorStr.includes("network") || errorStr.includes("fetch")) {
        friendlyMessage = "Erro de conexao. Verifique sua internet ou o status dos servidores da IA.";
      }

      setStatusModal({
        isOpen: true,
        title: "Erro na IA",
        description: friendlyMessage,
        type: "error",
      });
    } finally {
      setIsTranslating(false);
      setTranslationStartedAt(null);
      setTranslationStatus("Preparando traducao...");
    }
  };

  const getBlockColor = (type: BlockType) => {
    const isLight = theme === 'paper-light';
    switch (type) {
      case 'rect': return isLight ? 'hsl(142 70% 35%)' : 'hsl(var(--block-rect))';
      case 'outside': return isLight ? 'hsl(217 91% 45%)' : 'hsl(var(--block-outside))';
      case 'thought': return isLight ? 'hsl(271 91% 50%)' : 'hsl(var(--block-thought))';
      case 'double': return isLight ? 'hsl(346 84% 45%)' : 'hsl(var(--block-double))';
      default: return isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.2)';
    }
  };

  const togglePageStatus = () => {
    const newStatus = currentPage.status === "completed" ? "pending" : "completed";
    updatePage(currentPage.id, { status: newStatus });
  };

  const handleExport = async (format: 'txt' | 'docx') => {
    try {
      const success = await exportProject(pages, format);
      if (success) {
        if (finishAfterExport && currentProjectId) {
          cancelPendingSaves();

          try {
            await dbService.deleteProject(currentProjectId);
            setFinishAfterExport(false);
            clearStore();
            onBack();
            return;
          } catch (error) {
            console.error("Erro ao finalizar projeto:", error);
            setFinishAfterExport(false);
            setStatusModal({
              isOpen: true,
              title: "Exportado, mas nao finalizado",
              description: "O arquivo foi salvo, mas nao consegui limpar o projeto deste computador.",
              type: "warning",
            });
            return;
          }
        }

        setStatusModal({
          isOpen: true,
          title: "Exportacao Concluida",
          description: `O arquivo .${format} foi salvo com sucesso no local escolhido.`,
          type: "success",
        });
      }
    } catch (error) {
      console.error("Erro na exportacao:", error);
      setStatusModal({
        isOpen: true,
        title: "Erro na Exportacao",
        description: error instanceof Error ? `Nao foi possivel salvar o arquivo: ${error.message}` : "Nao foi possivel salvar o arquivo.",
        type: "error",
      });
    }
  };

  const handleFinishProject = () => {
    setFinishAfterExport(true);
    setShowExportModal(true);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden border-2 border-app-border bg-app-surface shadow-ink relative">
      {/* Retícula de Nanquim e Papel Washi */}
      <div className="halftone absolute inset-0 opacity-[0.025] pointer-events-none" />

      {/* Central de Progresso do Lote (Modo ULTRA / 100+ Páginas) */}
      <BatchProgressDrawer
        snapshot={batch.snapshot}
        onPause={batch.pauseBatch}
        onResume={batch.resumeBatch}
        onCancel={batch.cancelBatch}
        onRetryFailed={batch.retryFailed}
        onSkipCooldown={batch.skipCooldown}
        onDismiss={batch.dismissBatch}
        onSelectPage={(pageIndex) => useMangaStore.getState().setPageIndex(pageIndex)}
        onOpenSettings={onOpenSettings}
        onOpenChatGptUsage={() => {
          void handleOpenChatGptUsage();
        }}
      />

      {/* Barra de Ferramentas Editorial Superior (Top Action Bar) */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-app-border bg-app-card/90 px-5 py-3 z-20 relative">
        {/* Esquerda: Voltar, Indicador de Página e Status da Página */}
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={handleBackRequest}
            className="btn border-2 border-app-border bg-app-surface px-3 py-1 font-bold text-xs uppercase tracking-wider text-app-text-primary shadow-ink-sm hover:border-app-accent hover:shadow-ink flex items-center gap-1.5 transition-all"
          >
            <ChevronLeft size={16} />
            <span>{t("common.back").toUpperCase()}</span>
          </button>

          {/* Selo Editorial de Página */}
          <div className="flex items-center gap-2 border-2 border-app-border bg-app-surface px-3 py-1 shadow-ink-sm">
            <span className="font-brush text-sm font-black text-app-accent">[頁]</span>
            <span className="font-display text-sm uppercase tracking-wide text-app-text-primary">
              PÁGINA <span className="font-black text-app-accent">{currentPageIndex + 1}</span> / {pages.length}
            </span>
            <span className="max-w-[140px] truncate font-mono text-[10px] text-app-text-secondary/70 border-l border-app-border pl-2">
              {currentPage.name}
            </span>
          </div>

          {/* Navegação Entre Páginas */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={prevPage}
              disabled={currentPageIndex === 0}
              className="btn h-7 w-7 border-2 border-app-border bg-app-surface text-app-text-primary hover:border-app-accent hover:text-app-accent flex items-center justify-center shadow-ink-sm disabled:opacity-30 disabled:pointer-events-none transition-all"
              title="Página Anterior (←)"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={nextPage}
              disabled={isLastPage}
              className="btn h-7 w-7 border-2 border-app-border bg-app-surface text-app-text-primary hover:border-app-accent hover:text-app-accent flex items-center justify-center shadow-ink-sm disabled:opacity-30 disabled:pointer-events-none transition-all"
              title="Próxima Página (→)"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {/* Toggle de Conclusão / Sem Texto */}
          <button
            type="button"
            onClick={togglePageStatus}
            className={`btn border-2 px-3 py-1 text-xs font-bold uppercase tracking-wider shadow-ink-sm flex items-center gap-1.5 transition-all ${
              currentPage.status === "completed"
                ? "border-emerald-600 bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25"
                : "border-app-border bg-app-surface text-app-text-secondary hover:border-app-accent hover:text-app-text-primary"
            }`}
          >
            {currentPage.status === "completed" ? (
              <>
                <span className="font-brush text-sm font-black">済</span>
                <span>CONCLUÍDA</span>
              </>
            ) : (
              <>
                <span className="font-brush text-sm font-black">未</span>
                <span>MARCAR SEM TEXTO</span>
              </>
            )}
          </button>
        </div>

        {/* Direita: Menus Organizados & Ação Principal */}
        <div ref={menuContainerRef} className="flex items-center gap-2 relative">
          {/* Indicador ativo de Plano ChatGPT (exigido pelas diretrizes SIWC) */}
          {translationEngine === "chatgpt" &&
            chatGptSession.status === "connected" &&
            chatGptSession.sharing && (
              <button
                type="button"
                onClick={() => {
                  void handleOpenChatGptUsage();
                }}
                title="Usando cota da sua assinatura ChatGPT — clique para gerenciar uso"
                className="hidden xl:flex items-center gap-1.5 border-2 border-emerald-600/50 bg-emerald-500/10 px-2.5 py-1 font-pixel text-[9px] font-bold uppercase tracking-wider text-emerald-500 hover:bg-emerald-500/20 shadow-ink-sm transition-all"
              >
                <ChatGptLogo className="h-3.5 w-3.5 text-emerald-500" />
                <span>Usando plano ChatGPT</span>
                <ExternalLink size={10} />
              </button>
            )}

          {/* Menu 1: IA & LOTE */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === "ai" ? null : "ai")}
              className={`btn border-2 px-3 py-1 text-xs font-bold uppercase tracking-wider shadow-ink-sm flex items-center gap-1.5 transition-all ${
                openMenu === "ai"
                  ? "border-app-accent bg-app-card text-app-accent"
                  : "border-app-border bg-app-surface text-app-text-primary hover:border-app-accent"
              }`}
            >
              <span className="font-brush text-sm text-app-accent">筆</span>
              <span>IA & LOTE</span>
              <ChevronDown size={13} className={`transition-transform duration-200 ${openMenu === "ai" ? "rotate-180" : ""}`} />
            </button>

            {openMenu === "ai" && (
              <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border-2 border-app-border bg-app-card p-2 shadow-ink-lg z-50 animate-in fade-in zoom-in-95">
                <div className="px-2.5 py-1.5 font-pixel text-[9px] font-bold uppercase tracking-widest text-app-text-secondary/70 border-b border-dashed border-app-border">
                  OPÇÕES DO MOTOR DE IA
                </div>

                <div className="mt-1.5 flex flex-col gap-1">
                  {/* Modo ULTRA / Lote 100+ */}
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setShowBatchPreflightModal(true);
                    }}
                    disabled={isTranslating || batch.isBatchActive}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-app-text-primary hover:bg-app-surface hover:text-amber-500 transition-colors disabled:opacity-40"
                  >
                    <div className="flex items-center gap-2">
                      <Zap size={14} className="text-amber-500" />
                      <span>Lote / Modo ULTRA...</span>
                    </div>
                    <span className="rounded border border-app-accent/40 bg-app-accent/15 px-1.5 py-0.5 font-pixel text-[8px] font-black text-app-accent">
                      100+
                    </span>
                  </button>

                  <div className="my-1 border-t border-dashed border-app-border" />

                  {/* Thinking Toggle */}
                  <button
                    type="button"
                    onClick={() => setAiThinkingEnabled(!aiThinkingEnabled)}
                    disabled={isTranslating}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-app-text-primary hover:bg-app-surface transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Brain size={14} className={aiThinkingEnabled ? "text-amber-500" : "text-app-text-secondary"} />
                      <span>Raciocínio Profundo</span>
                    </div>
                    <span className={`rounded border px-2 py-0.5 font-pixel text-[9px] font-bold ${
                      aiThinkingEnabled
                        ? "border-amber-500 bg-amber-500/15 text-amber-500"
                        : "border-app-border bg-app-surface text-app-text-secondary/60"
                    }`}>
                      {aiThinkingEnabled ? "ON" : "OFF"}
                    </span>
                  </button>

                  {/* Tipos Semânticos Toggle */}
                  <button
                    type="button"
                    onClick={() => setAiInferBlockTypesEnabled(!aiInferBlockTypesEnabled)}
                    disabled={isTranslating}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-app-text-primary hover:bg-app-surface transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Tags size={14} className={aiInferBlockTypesEnabled ? "text-cyan-400" : "text-app-text-secondary"} />
                      <span>Classificar Tipos de Balão</span>
                    </div>
                    <span className={`rounded border px-2 py-0.5 font-pixel text-[9px] font-bold ${
                      aiInferBlockTypesEnabled
                        ? "border-cyan-500 bg-cyan-500/15 text-cyan-400"
                        : "border-app-border bg-app-surface text-app-text-secondary/60"
                    }`}>
                      {aiInferBlockTypesEnabled ? "ON" : "OFF"}
                    </span>
                  </button>

                  {/* 2ª Passada de Naturalidade Toggle */}
                  <button
                    type="button"
                    onClick={() => setAiSecondPassEnabled(!aiSecondPassEnabled)}
                    disabled={isTranslating}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-app-text-primary hover:bg-app-surface transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <DialoguePolishIcon size={14} className={aiSecondPassEnabled ? "text-purple-400" : "text-app-text-secondary"} />
                      <span>2ª Passada: Naturalidade</span>
                    </div>
                    <span className={`rounded border px-2 py-0.5 font-pixel text-[9px] font-bold ${
                      aiSecondPassEnabled
                        ? "border-purple-500 bg-purple-500/15 text-purple-400"
                        : "border-app-border bg-app-surface text-app-text-secondary/60"
                    }`}>
                      {aiSecondPassEnabled ? "ON" : "OFF"}
                    </span>
                  </button>

                  <div className="my-1 border-t border-dashed border-app-border" />

                  {/* Perfil Editorial & Persona */}
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setShowProfileModal(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-app-text-primary hover:bg-app-surface hover:text-app-accent transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Sliders size={14} className="text-app-accent" />
                      <div className="flex flex-col text-left">
                        <span>Perfil Editorial</span>
                        <span className="font-pixel text-[8px] text-app-text-secondary/70">
                          {translationProfile.targetMedium.toUpperCase()} · {translationProfile.tone.toUpperCase()}
                        </span>
                      </div>
                    </div>
                    <span className="font-brush text-xs text-app-accent">調</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Menu 2: FERRAMENTAS & PRANCHETA */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === "tools" ? null : "tools")}
              className={`btn border-2 px-3 py-1 text-xs font-bold uppercase tracking-wider shadow-ink-sm flex items-center gap-1.5 transition-all ${
                openMenu === "tools"
                  ? "border-app-accent bg-app-card text-app-accent"
                  : "border-app-border bg-app-surface text-app-text-primary hover:border-app-accent"
              }`}
            >
              <span className="font-brush text-sm text-app-accent">器</span>
              <span>FERRAMENTAS</span>
              <ChevronDown size={13} className={`transition-transform duration-200 ${openMenu === "tools" ? "rotate-180" : ""}`} />
            </button>

            {openMenu === "tools" && (
              <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border-2 border-app-border bg-app-card p-2 shadow-ink-lg z-50 animate-in fade-in zoom-in-95">
                <div className="px-2.5 py-1.5 font-pixel text-[9px] font-bold uppercase tracking-widest text-app-text-secondary/70 border-b border-dashed border-app-border">
                  PRANCHETA & REGRAS
                </div>

                <div className="mt-1.5 flex flex-col gap-1">
                  {/* Glossário */}
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setShowGlossaryModal(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-app-text-primary hover:bg-app-surface hover:text-app-accent transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <Book size={14} className="text-app-accent" />
                      <span>Glossário do Projeto</span>
                    </div>
                    <span className="font-brush text-xs text-app-text-secondary">辞</span>
                  </button>

                  <div className="my-1 border-t border-dashed border-app-border" />

                  {/* Toggle Exibir Balões */}
                  <button
                    type="button"
                    onClick={() => setShowBalloons(!showBalloons)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-app-text-primary hover:bg-app-surface transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      {showBalloons ? <Eye size={14} className="text-hanko" /> : <EyeOff size={14} className="text-app-text-secondary" />}
                      <span>Caixas de Balões</span>
                    </div>
                    <span className={`rounded border px-2 py-0.5 font-pixel text-[9px] font-bold ${
                      showBalloons
                        ? "border-hanko bg-hanko/15 text-hanko"
                        : "border-app-border bg-app-surface text-app-text-secondary/60"
                    }`}>
                      {showBalloons ? "VISÍVEIS" : "OCULTAS"}
                    </span>
                  </button>

                  {/* Limpar Caixas */}
                  {displayedBubbles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const clearedBlocks = (currentPage.blocks || []).map((b) => ({ ...b, bbox: undefined }));
                        updatePage(currentPage.id, { blocks: clearedBlocks });
                        setOpenMenu(null);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-rose-500 hover:bg-rose-500/10 transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <Trash2 size={14} />
                        <span>Limpar Caixas da Imagem</span>
                      </div>
                      <span className="font-pixel text-[9px]">RESET</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Menu 3: EXPORTAR */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === "export" ? null : "export")}
              className={`btn border-2 px-3 py-1 text-xs font-bold uppercase tracking-wider shadow-ink-sm flex items-center gap-1.5 transition-all ${
                openMenu === "export"
                  ? "border-app-accent bg-app-card text-app-accent"
                  : "border-app-border bg-app-surface text-app-text-primary hover:border-app-accent"
              }`}
            >
              <span className="font-brush text-sm text-app-accent">出</span>
              <span>EXPORTAR</span>
              <ChevronDown size={13} className={`transition-transform duration-200 ${openMenu === "export" ? "rotate-180" : ""}`} />
            </button>

            {openMenu === "export" && (
              <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border-2 border-app-border bg-app-card p-2 shadow-ink-lg z-50 animate-in fade-in zoom-in-95">
                <div className="px-2.5 py-1.5 font-pixel text-[9px] font-bold uppercase tracking-widest text-app-text-secondary/70 border-b border-dashed border-app-border">
                  EXPORTAÇÃO & ENCADERNAÇÃO
                </div>

                <div className="mt-1.5 flex flex-col gap-1">
                  {/* Exportar Normal */}
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      setFinishAfterExport(false);
                      setShowExportModal(true);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-app-text-primary hover:bg-app-surface hover:text-app-accent transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <ScrollExportIcon size={15} className="text-app-accent" />
                      <span>Exportar Roteiro (.txt / .docx)</span>
                    </div>
                    <span className="font-pixel text-[8px] text-app-text-secondary/70">ARQUIVO</span>
                  </button>

                  {/* Finalizar Capítulo */}
                  {isLastPage && (
                    <>
                      <div className="my-1 border-t border-dashed border-app-border" />
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          setShowFinishModal(true);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <Flag size={14} />
                          <span>Finalizar Capítulo Completo</span>
                        </div>
                        <span className="font-brush text-xs font-black">済</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* AI DRAFT (Ação Principal Nanquim) */}
          <button
            type="button"
            onClick={handleTranslate}
            disabled={isTranslating}
            className="btn primary border-2 border-app-text-primary bg-app-accent text-white px-4 py-1 text-xs font-black uppercase tracking-wider shadow-ink hover:shadow-ink-hover hover:-translate-x-0.5 hover:-translate-y-0.5 flex items-center gap-2 disabled:opacity-50 transition-all ml-1"
          >
            {isTranslating ? <Loader2 className="animate-spin" size={14} /> : <GPenIcon size={15} />}
            <span>AI DRAFT</span>
          </button>
        </div>
      </header>

      {/* Mesa Central de Edição: Imagem + Painel de Blocos */}
      <div className="flex flex-1 min-h-0 overflow-hidden z-10 relative">
        {/* Canvas da Imagem (Prancheta Mangaka) */}
        <div
          ref={setCanvasElement}
          className="group relative flex-1 min-w-0 min-h-0 overflow-hidden border-r-2 border-app-border bg-app-bg/60"
        >
          {/* Marcas de Registro / Tonbo (Cantoneiras Editoriais) */}
          <div className="absolute top-2 left-2 text-app-border font-pixel text-xs pointer-events-none select-none z-10">┌</div>
          <div className="absolute top-2 right-2 text-app-border font-pixel text-xs pointer-events-none select-none z-10">┐</div>
          <div className="absolute bottom-2 left-2 text-app-border font-pixel text-xs pointer-events-none select-none z-10">└</div>
          <div className="absolute bottom-2 right-2 text-app-border font-pixel text-xs pointer-events-none select-none z-10">┘</div>

          <TransformWrapper
            initialScale={1}
            minScale={0.4}
            maxScale={8}
            centerOnInit
            centerZoomedOut={false}
            limitToBounds
            key={currentPage.id}
          >
            <React.Fragment>
              <ZoomControls />
              <TransformComponent
                wrapperStyle={{ width: "100%", height: "100%" }}
                contentStyle={{
                  width: "100%",
                  height: isLongVerticalStrip ? "auto" : "100%",
                  minHeight: "100%",
                  display: "flex",
                  alignItems: isLongVerticalStrip ? "flex-start" : "center",
                  justifyContent: "center",
                  padding: isLongVerticalStrip ? "24px 18px 64px" : undefined,
                }}
              >
                {pageImageSrc ? (
                  <div className="relative inline-block select-none">
                    <img
                      src={pageImageSrc}
                      onLoad={(event) => {
                        const { naturalWidth, naturalHeight } = event.currentTarget;
                        if (naturalWidth > 0 && naturalHeight > 0) {
                          setImageAspectRatio(naturalHeight / naturalWidth);
                        }
                      }}
                      style={
                        maxFitWidth && maxFitHeight
                          ? isLongVerticalStrip
                            ? { maxWidth: `${maxFitWidth}px` }
                            : { maxWidth: `${maxFitWidth}px`, maxHeight: `${maxFitHeight}px` }
                          : { maxWidth: "100%", maxHeight: "100%" }
                      }
                      className="block h-auto w-auto select-none border-2 border-app-border shadow-ink-lg"
                      alt="Página de mangá sob edição"
                      draggable={false}
                    />

                    {/* Overlay de Bounding Boxes de Balões */}
                    {showBalloons && displayedBubbles.length > 0 && (
                      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
                        {displayedBubbles.map((bubble, idx) => {
                          const isHovered =
                            hoveredBlockId === bubble.id || (bubble.blockId && hoveredBlockId === bubble.blockId);
                          const isSelected =
                            selectedBlockId === bubble.id || (bubble.blockId && selectedBlockId === bubble.blockId);

                          return (
                            <div
                              key={bubble.id}
                              style={{
                                left: `${bubble.x}%`,
                                top: `${bubble.y}%`,
                                width: `${bubble.width}%`,
                                height: `${bubble.height}%`,
                              }}
                              className={`pointer-events-auto absolute border-2 transition-all cursor-pointer ${
                                isHovered || isSelected
                                  ? "border-hanko bg-hanko/25 shadow-hanko z-30 scale-[1.01]"
                                  : "border-app-accent/80 bg-app-accent/10 hover:border-hanko hover:bg-hanko/20 z-20"
                              }`}
                              onClick={() => handleBubbleClick(bubble)}
                              onMouseEnter={() => setHoveredBlockId(bubble.blockId || bubble.id)}
                              onMouseLeave={() => setHoveredBlockId(null)}
                              title={`Balão #${String(bubble.orderIndex || idx + 1).padStart(2, "0")}`}
                            >
                              {/* Selo Hanko numerado no canto superior direito */}
                              <div className="absolute -top-3 -right-2 flex h-5 min-w-[20px] items-center justify-center rounded-sm border border-app-border bg-hanko px-1 font-pixel text-[9px] font-bold text-white shadow-[1px_1px_0px_#000]">
                                #{String(bubble.orderIndex || idx + 1).padStart(2, "0")}
                              </div>

                              {bubble.text ? (
                                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-nanquim-deep/90 px-1.5 py-0.5 text-[9px] font-body text-washi opacity-0 transition-opacity hover:opacity-100 line-clamp-2">
                                  {bubble.text}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 text-xs font-mono uppercase text-app-text-secondary/40">
                    <NanquimLoading compact text="Carregando Imagem..." />
                  </div>
                )}
              </TransformComponent>
            </React.Fragment>
          </TransformWrapper>

          {/* Overlay de Tradução Ativa */}
          {isTranslating && (
            <div className="absolute inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-app-bg/85 backdrop-blur-sm">
              <NanquimLoading compact={false} text={translationStatus || "Processando Tradução"} subtitle="執筆中 • ANALISANDO PÁGINA COM IA" />
              <div className="flex max-w-md flex-col items-center gap-2 text-center">
                <span className="font-pixel text-[11px] uppercase tracking-[0.2em] text-app-text-secondary">
                  {elapsedSeconds}s decorridos
                </span>
                {translationEngine === "ollama" && (
                  <span className="text-[10px] text-app-text-secondary/60 font-body">
                    Ollama local em CPU pode levar 1-5 minutos por página.
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Barra Lateral Editorial: Roteiro & Blocos (550px) */}
        <aside className="flex w-[550px] flex-col bg-app-card border-l-2 border-app-border shadow-ink">
          {/* Header do Roteiro */}
          <div className="flex items-center justify-between border-b-2 border-app-border bg-app-surface p-3.5">
            <div className="flex items-center gap-2">
              <span className="font-brush text-base font-black text-app-accent">[台詞]</span>
              <h4 className="font-display text-sm uppercase tracking-wider text-app-text-primary">
                ROTEIRO & BLOCOS DE DIÁLOGO
              </h4>
            </div>
            <button
              type="button"
              className="font-pixel text-[10px] font-bold text-rose-500 hover:text-rose-600 flex items-center gap-1 border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 shadow-ink-sm hover:border-rose-500 transition-all"
              onClick={() => updatePage(currentPage.id, { blocks: [] })}
            >
              <RefreshCcw size={10} className="mr-0.5" />
              <span>LIMPAR PÁGINA</span>
            </button>
          </div>

          {/* Lista de Blocos Editáveis */}
          <div className="no-scrollbar flex-1 overflow-y-auto p-4 flex flex-col gap-3.5">
            {(!currentPage.blocks || currentPage.blocks.length === 0) && !isTranslating && (
              <div className="flex h-full flex-col items-center justify-center border-2 border-dashed border-app-border/60 bg-app-surface/40 p-8 text-center my-auto">
                <div className="inline-grid h-12 w-12 place-items-center border-2 border-app-border bg-app-card text-app-text-secondary/40 shadow-ink-sm mb-3">
                  <span className="font-brush text-2xl">無</span>
                </div>
                <h4 className="font-display text-base uppercase tracking-wider text-app-text-primary mb-1">
                  FILA DE BALÕES VAZIA
                </h4>
                <p className="font-mono text-xs text-app-text-secondary/70 max-w-xs leading-relaxed mb-4">
                  Clique no botão vermelho <strong className="text-app-accent">AI DRAFT</strong> acima para extrair e traduzir com IA, ou crie blocos manualmente.
                </p>
                <button
                  type="button"
                  onClick={() => addBlock(currentPage.id)}
                  className="btn border-2 border-app-border bg-app-card px-3 py-1 font-bold text-xs uppercase shadow-ink-sm hover:border-app-accent"
                >
                  + Inserir Bloco Manual
                </button>
              </div>
            )}

            {currentPage.blocks?.map((block, index) => {
              const isHovered = hoveredBlockId === block.id;
              const isSelected = selectedBlockId === block.id;

              return (
                <div
                  key={block.id}
                  onMouseEnter={() => setHoveredBlockId(block.id)}
                  onMouseLeave={() => setHoveredBlockId(null)}
                  className={`group flex flex-col gap-2.5 border-2 p-3 shadow-ink-sm transition-all hover:shadow-ink ${
                    isHovered || isSelected
                      ? "border-hanko bg-app-card shadow-hanko"
                      : "border-app-border bg-app-surface hover:border-app-accent/80"
                  }`}
                  style={{ borderLeftWidth: "5px", borderLeftColor: getBlockColor(block.type) }}
                >
                  {/* Cabeçalho do Bloco: Tipo Semântico + Coordenadas + Reordenação */}
                  <div className="flex items-center justify-between gap-2 border-b border-dashed border-app-border pb-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-pixel text-[9px] font-bold text-app-accent mr-0.5 select-none">
                        #{String(index + 1).padStart(2, "0")}
                      </span>

                      {/* Badge de Coordenada Vinculada */}
                      {block.bbox && (
                        <span
                          className="inline-flex items-center gap-1 border border-app-accent/40 bg-app-accent/10 px-1.5 py-0.5 font-pixel text-[8px] text-app-accent hover:border-hanko hover:text-hanko cursor-pointer transition-colors"
                          title="Balão vinculado na imagem. Clique para destacar na prancheta."
                          onClick={() => {
                            setSelectedBlockId(block.id);
                            setHoveredBlockId(block.id);
                          }}
                        >
                          <Crosshair size={9} />
                          <span>X:{Math.round(block.bbox.x)}% Y:{Math.round(block.bbox.y)}%</span>
                        </span>
                      )}

                      <span className="font-pixel text-[9px] uppercase tracking-wider text-app-text-secondary/70 mr-1 select-none">
                        TIPO:
                      </span>
                    {[
                      { type: "rect", icon: <RectBubbleIcon size={13} />, title: "Narração / Caixa Retangular" },
                      { type: "outside", icon: <ShoutBubbleIcon size={13} />, title: "Texto Fora do Balão / Grito / SFX" },
                      { type: "thought", icon: <ThoughtBubbleIcon size={13} />, title: "Pensamento / Murmúrio" },
                      { type: "double", icon: <DoubleBubbleIcon size={13} />, title: "Balão Duplo / Sobreposto" },
                    ].map((button) => (
                      <button
                        key={button.type}
                        type="button"
                        title={button.title}
                        onClick={() =>
                          updateBlock(currentPage.id, block.id, {
                            type: block.type === button.type ? "none" : (button.type as BlockType),
                          })
                        }
                        className={`h-6 w-8 border-2 text-[10px] transition-all shadow-ink-sm flex items-center justify-center ${
                          block.type === button.type
                            ? "border-app-text-primary bg-app-text-primary text-app-bg shadow-ink -translate-y-0.5"
                            : "border-app-border bg-app-card text-app-text-secondary hover:border-app-accent hover:text-app-text-primary"
                        }`}
                      >
                        {button.icon}
                      </button>
                    ))}
                  </div>

                  {/* Ações de Reordenação e Exclusão */}
                  <div className="flex items-center gap-1 opacity-60 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      title="Mover para cima"
                      className="h-6 w-6 border border-app-border bg-app-card text-app-text-secondary hover:border-app-accent hover:text-app-text-primary flex items-center justify-center disabled:opacity-30 disabled:pointer-events-none"
                      onClick={() => reorderBlocks(currentPage.id, index, index - 1)}
                      disabled={index === 0}
                    >
                      <ArrowUp size={11} />
                    </button>
                    <button
                      type="button"
                      title="Mover para baixo"
                      className="h-6 w-6 border border-app-border bg-app-card text-app-text-secondary hover:border-app-accent hover:text-app-text-primary flex items-center justify-center disabled:opacity-30 disabled:pointer-events-none"
                      onClick={() => reorderBlocks(currentPage.id, index, index + 1)}
                      disabled={index === (currentPage.blocks?.length || 0) - 1}
                    >
                      <ArrowDown size={11} />
                    </button>
                    <button
                      type="button"
                      title="Remover este bloco"
                      className="h-6 w-6 border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:border-rose-500 hover:bg-rose-500/20 flex items-center justify-center"
                      onClick={() => removeBlock(currentPage.id, block.id)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                {/* Área de Texto da Tradução */}
                <textarea
                  ref={(el) => {
                    textareaRefs.current[index] = el;
                  }}
                  onKeyDown={(e) => handleTextareaKeyDown(e, index)}
                  className="min-h-[72px] resize-none border-2 border-app-border/40 bg-app-card/60 p-2.5 font-body text-sm font-bold outline-none transition-colors focus:border-app-accent focus:bg-app-card text-app-text-primary placeholder:text-app-text-secondary/30 placeholder:font-normal shadow-inner"
                  style={{ color: block.type !== "none" ? getBlockColor(block.type) : "inherit" }}
                  value={block.text}
                  onChange={(event) => updateBlock(currentPage.id, block.id, { text: event.target.value })}
                  placeholder="Digite ou edite o texto da tradução..."
                />
              </div>
            );
          })}

            {/* Botão de Adicionar Bloco Manual */}
            <button
              type="button"
              onClick={() => addBlock(currentPage.id)}
              className="btn h-12 border-2 border-dashed border-app-border bg-app-surface font-display text-xs uppercase tracking-wider text-app-text-secondary hover:border-app-accent hover:text-app-accent hover:bg-app-card shadow-ink-sm flex items-center justify-center gap-2 transition-all mt-1"
            >
              <Plus size={15} />
              <span>+ NOVO BLOCO DE DIÁLOGO MANUAL</span>
            </button>
          </div>

          {/* Lembrete de Atalhos & Legenda (Mangaka Margins) */}
          <div className="border-t-2 border-app-border bg-app-surface px-4 py-3">
            <div className="mb-3 border-b border-dashed border-app-border pb-2.5">
              <h5 className="font-pixel text-[9px] font-bold uppercase tracking-widest text-app-accent mb-1.5 flex items-center gap-1">
                <span>[速]</span> ATALHOS DE TECLADO RÁPIDOS
              </h5>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[9px] uppercase text-app-text-secondary">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-app-text-primary">Ctrl+Enter</span>
                  <span>Próximo Bloco</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-app-text-primary">Alt + S</span>
                  <span>Swap (Trocar)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-app-text-primary">Alt + M</span>
                  <span>Merge (Unir)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-app-text-primary">Alt + 1..4</span>
                  <span>Tipo Semântico</span>
                </div>
              </div>
            </div>

            {/* Legenda de Tipos */}
            <div className="flex items-center justify-between font-mono text-[9px] uppercase text-app-text-secondary">
              <span className="flex items-center gap-1">
                <strong className="text-emerald-500">[]</strong> Retângulo
              </span>
              <span className="flex items-center gap-1">
                <strong className="text-blue-500">{"{}"}</strong> Texto Fora
              </span>
              <span className="flex items-center gap-1">
                <strong className="text-violet-500">()</strong> Pensamento
              </span>
              <span className="flex items-center gap-1">
                <strong className="text-rose-500">//</strong> Balão Duplo
              </span>
            </div>
          </div>

          {/* Rodapé da Barra Lateral */}
          <footer className="flex justify-between border-t-2 border-app-border bg-app-card px-4 py-2 font-mono text-[9px] uppercase text-app-text-secondary/70">
            <span>{currentPage.blocks?.length || 0} blocos na página</span>
            <span className={currentPage.status === "completed" ? "text-emerald-500 font-bold" : "text-app-text-secondary/70"}>
              Status: {currentPage.status === "completed" ? "Concluída" : "Rascunho"}
            </span>
          </footer>
        </aside>
      </div>

      {/* Modais do Sistema */}
      <ConfirmModal
        isOpen={showFinishModal}
        onClose={() => setShowFinishModal(false)}
        onConfirm={handleFinishProject}
        title={t("editor.finishModal.title")}
        description={t("editor.finishModal.description")}
        confirmText={t("editor.finishModal.confirm")}
      />

      <StatusModal
        isOpen={statusModal.isOpen}
        onClose={() => setStatusModal({ ...statusModal, isOpen: false })}
        title={statusModal.title}
        description={statusModal.description}
        type={statusModal.type}
      />

      <ExportModal
        isOpen={showExportModal}
        onClose={() => {
          setShowExportModal(false);
          setFinishAfterExport(false);
        }}
        onExport={handleExport}
      />

      <GlossaryModal
        isOpen={showGlossaryModal}
        onClose={() => setShowGlossaryModal(false)}
      />

      <TranslationProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
      />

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
              description: result.error ?? "Verifique as configurações do motor selecionado.",
              type: "warning",
            });
          }
        }}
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
        description="As páginas já concluídas já estão salvas no banco SQLite local, mas as traduções em andamento serão canceladas ao sair do editor."
        confirmText="Cancelar lote e sair"
        variant="destructive"
      />

      {/* Modal customizado de limite de uso do plano ChatGPT (429 subscription_sharing_usage_limit_exceeded) */}
      <Dialog
        open={chatGptLimitModal.open}
        onOpenChange={(open) => setChatGptLimitModal((prev) => ({ ...prev, open }))}
      >
        <DialogContent className="max-w-lg border-2 border-app-text-primary bg-app-card p-6 shadow-ink-lg">
          <DialogHeader>
            <div className="mb-3 flex items-center gap-3">
              <div className="inline-grid h-11 w-11 place-items-center border-2 border-app-text-primary bg-amber-500 text-black shadow-ink-sm -rotate-2">
                <AlertTriangle size={20} />
              </div>
              <div>
                <div className="font-pixel text-[9px] font-bold uppercase tracking-widest text-amber-500">
                  CHATGPT PLAN USAGE // 429
                </div>
                <DialogTitle className="font-display text-2xl uppercase tracking-wider text-app-text-primary">
                  Limite de uso atingido
                </DialogTitle>
              </div>
            </div>
            <DialogDescription className="font-mono text-xs leading-relaxed text-app-text-secondary space-y-2">
              <p>{chatGptLimitModal.message}</p>
              <p>
                Isso pode refletir o teto semanal configurado para o MangAI Translator ou a janela de
                uso do seu plano — não significa necessariamente que toda a sua assinatura acabou.
              </p>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
            {onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  setChatGptLimitModal({ open: false, message: "" });
                  onOpenSettings();
                }}
                className="btn border-2 border-app-border bg-app-surface px-4 py-2 font-display text-xs uppercase tracking-wider text-app-text-primary hover:border-app-accent shadow-ink-sm flex items-center gap-1.5"
              >
                <Settings size={13} />
                <span>Trocar motor de IA</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void handleOpenChatGptUsage();
              }}
              className="btn primary border-2 border-emerald-500 bg-app-text-primary px-5 py-2 font-display text-sm font-normal uppercase tracking-wider text-app-bg shadow-ink hover:border-emerald-400 flex items-center gap-1.5"
            >
              <span>Gerenciar uso</span>
              <ExternalLink size={12} />
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tira de Contato Inferior (Filmstrip / Navegação por Páginas) */}
      <footer className="flex h-16 items-center justify-between border-t-2 border-app-border bg-app-card px-6 shadow-ink-sm z-20 relative">
        <button
          type="button"
          onClick={prevPage}
          disabled={currentPageIndex === 0}
          className="btn border-2 border-app-border bg-app-surface px-4 py-1.5 font-display text-xs font-black uppercase tracking-wider text-app-text-primary hover:border-app-accent hover:shadow-ink-sm disabled:opacity-40 disabled:pointer-events-none flex items-center gap-1.5 shadow-ink-sm transition-all"
        >
          <ChevronLeft size={16} />
          <span>ANTERIOR</span>
        </button>

        {/* Filmstrip / Contato de Páginas */}
        <div className="no-scrollbar flex max-w-[50%] items-center gap-2 overflow-x-auto px-4 py-2 border-x border-dashed border-app-border">
          {pages.map((page, index) => {
            const batchStatus = batchPageStatuses[page.id];
            const isProcessing =
              processingQueue.includes(page.id) ||
              batchStatus === "preparing" ||
              batchStatus === "translating" ||
              batchStatus === "saving";
            const isQueued = batchStatus === "queued";
            const isFailed = batchStatus === "failed";
            const isCurrent = index === currentPageIndex;
            const isCompleted = page.status === "completed";

            return (
              <div
                key={page.id}
                ref={(el) => {
                  filmstripItemRefs.current[page.id] = el;
                }}
                title={`Página ${index + 1}${isProcessing ? " (Traduzindo...)" : isFailed ? " (Falhou no lote)" : isQueued ? " (Na fila do lote)" : isCompleted ? " (Concluída)" : ""}`}
                className={`relative cursor-pointer flex-shrink-0 transition-all flex flex-col items-center justify-center font-pixel text-[9px] font-bold select-none ${
                  isCurrent
                    ? "h-8 w-9 border-2 border-app-accent bg-app-surface text-app-accent shadow-ink-sm -translate-y-0.5"
                    : isFailed
                      ? "h-7 w-7 border-2 border-rose-600 bg-rose-500/15 text-rose-500 hover:border-rose-500"
                      : isQueued
                        ? "h-7 w-7 border border-dashed border-amber-500/80 bg-amber-500/10 text-amber-500 hover:border-amber-500"
                        : isCompleted
                          ? "h-7 w-7 border border-emerald-600/60 bg-emerald-500/10 text-emerald-500 hover:border-emerald-600"
                          : "h-7 w-7 border border-app-border bg-app-surface/60 text-app-text-secondary/60 hover:border-app-text-primary hover:text-app-text-primary"
                }`}
                onClick={() => useMangaStore.getState().setPageIndex(index)}
              >
                <span>{index + 1}</span>
                {isFailed && (
                  <span className="font-brush text-[8px] leading-none absolute -bottom-1 -right-1 bg-rose-600 text-white rounded-full w-3.5 h-3.5 flex items-center justify-center">
                    誤
                  </span>
                )}
                {!isFailed && isCompleted && (
                  <span className="font-brush text-[8px] leading-none absolute -bottom-1 -right-1 bg-emerald-600 text-white rounded-full w-3 h-3 flex items-center justify-center">
                    済
                  </span>
                )}
                {isProcessing && (
                  <span className="absolute -top-1 left-0 right-0 h-1 animate-pulse bg-app-accent" />
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={nextPage}
          disabled={currentPageIndex === pages.length - 1}
          className="btn border-2 border-app-border bg-app-surface px-4 py-1.5 font-display text-xs font-black uppercase tracking-wider text-app-text-primary hover:border-app-accent hover:shadow-ink-sm disabled:opacity-40 disabled:pointer-events-none flex items-center gap-1.5 shadow-ink-sm transition-all"
        >
          <span>PRÓXIMA</span>
          <ChevronRight size={16} />
        </button>
      </footer>
    </div>
  );
};

export default EditorView;

