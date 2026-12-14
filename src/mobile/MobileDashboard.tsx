import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Compass,
  Eye,
  EyeOff,
  Images,
  Key,
  Library,
  Loader2,
  MessageSquarePlus,
  PackageOpen,
  PenTool,
  Play,
  RefreshCw,
} from "lucide-react";
import { useMangaStore, type MangaPage } from "@/store/useMangaStore";
import { dbService, resolveAssetUrl, type DBProject } from "@/services/dbService";
import {
  discardStagedProject,
  extractCbzStaging,
  finalizeCbzStaging,
  importImagesBatchToNewProject,
  importMangaiPackage,
  pickCbzArchiveSource,
  pickImageSources,
  pickMangaiPackageSource,
} from "@/services/archiveService";
import {
  getAvailableOpenAiCompatibleProviders,
  getAvailableTranslationEngines,
} from "@/services/platformService";
import { GEMINI_MODEL_OPTIONS, getGeminiModelOption } from "@/config/geminiModels";
import { OLLAMA_MODEL_OPTIONS, getOllamaModelOption } from "@/config/ollamaModels";
import {
  getDefaultOpenAiCompatibleModelForProvider,
  getOpenAiCompatibleProvider,
  OPENROUTER_AUTO_FREE_MODEL_ID,
} from "@/config/openAiCompatibleProviders";
import { Badge } from "@/components/ui/badge";
import ChapterNameModal from "@/components/ChapterNameModal";
import StatusModal, { type StatusType } from "@/components/StatusModal";

interface MobileDashboardProps {
  isAndroid: boolean;
  recentProjects: DBProject[];
  isCheckingUpdates: boolean;
  hasAvailableUpdate: boolean;
  availableUpdateVersion?: string;
  onCheckUpdates: () => void;
  onOpenProject: (projectId: string) => Promise<void>;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  onOpenGuide: () => void;
  onOpenFeedback: () => void;
  onCreatedAndOpenEditor: () => void;
}

type PendingMobileImport =
  | {
      kind: "images";
      sources: string[];
      suggestedName: string;
    }
  | {
      kind: "cbz";
      projectId: string;
      pages: MangaPage[];
      suggestedName: string;
    };

const getEngineShortLabel = (
  engine: string,
  openAiProviderLabel: string
): string => {
  if (engine === "gemini") return "Gemini";
  if (engine === "chatgpt") return "ChatGPT";
  if (engine === "ollama") return "Ollama";
  return openAiProviderLabel;
};

const MobileDashboard: React.FC<MobileDashboardProps> = ({
  isAndroid,
  recentProjects,
  isCheckingUpdates,
  hasAvailableUpdate,
  availableUpdateVersion,
  onCheckUpdates,
  onOpenProject,
  onOpenLibrary,
  onOpenSettings,
  onOpenGuide,
  onOpenFeedback,
  onCreatedAndOpenEditor,
}) => {
  const {
    translationEngine,
    setTranslationEngine,
    geminiModel,
    setGeminiModel,
    chatGptModel,
    setChatGptModel,
    chatGptModels,
    chatGptSession,
    ollamaModel,
    setOllamaModel,
    openAiCompatibleProvider,
    setOpenAiCompatibleProvider,
    openAiCompatibleModel,
    setOpenAiCompatibleModel,
    setOpenRouterModelMode,
    apiKey,
    setApiKey,
    openRouterApiKey,
    setOpenRouterApiKey,
    groqApiKey,
    setGroqApiKey,
    customApiKey,
    setCustomApiKey,
    setProjectId,
    setPages,
    setGlossary,
    setPageIndex,
  } = useMangaStore();

  const [isEngineExpanded, setIsEngineExpanded] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingMobileImport | null>(null);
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

  const allowedEngines = useMemo(
    () => getAvailableTranslationEngines(isAndroid),
    [isAndroid]
  );
  const allowedOpenAiProviders = useMemo(
    () => getAvailableOpenAiCompatibleProviders(isAndroid),
    [isAndroid]
  );
  const selectedOpenAiProvider = useMemo(() => {
    const found = getOpenAiCompatibleProvider(openAiCompatibleProvider);
    if (isAndroid && found.id === "lmstudio") {
      return allowedOpenAiProviders[0];
    }
    return found;
  }, [allowedOpenAiProviders, isAndroid, openAiCompatibleProvider]);

  const activeModelLabel = useMemo(() => {
    if (translationEngine === "gemini") {
      return getGeminiModelOption(geminiModel).label.replace(/^Gemini\s+/i, "");
    }
    if (translationEngine === "chatgpt") {
      return (
        chatGptModels.find((m) => m.slug === chatGptModel)?.displayName ||
        chatGptModel ||
        (chatGptSession.status === "connected" ? "Conectado" : "Offline")
      );
    }
    if (translationEngine === "ollama") {
      return getOllamaModelOption(ollamaModel).label;
    }
    return (
      selectedOpenAiProvider.models.find((m) => m.id === openAiCompatibleModel)?.label ||
      openAiCompatibleModel
    );
  }, [
    chatGptModel,
    chatGptModels,
    chatGptSession.status,
    geminiModel,
    ollamaModel,
    openAiCompatibleModel,
    selectedOpenAiProvider,
    translationEngine,
  ]);

  const activeKeyValue =
    translationEngine === "gemini"
      ? apiKey
      : selectedOpenAiProvider.id === "openrouter"
        ? openRouterApiKey
        : selectedOpenAiProvider.id === "groq"
          ? groqApiKey
          : customApiKey;

  const isEngineReady =
    translationEngine === "chatgpt"
      ? chatGptSession.status === "connected" && Boolean(chatGptSession.sharing)
      : translationEngine === "ollama"
        ? true
        : !selectedOpenAiProvider.requiresApiKey && translationEngine === "openaiCompatible"
          ? true
          : Boolean(activeKeyValue.trim());

  const setActiveKeyValue = (val: string) => {
    if (translationEngine === "gemini") {
      setApiKey(val);
    } else if (selectedOpenAiProvider.id === "openrouter") {
      setOpenRouterApiKey(val);
    } else if (selectedOpenAiProvider.id === "groq") {
      setGroqApiKey(val);
    } else {
      setCustomApiKey(val);
    }
  };

  const handleImportMultiImage = async () => {
    try {
      const sources = await pickImageSources();
      if (sources.length === 0) return;

      const firstSegment = sources[0].split(/[\\/]/).filter(Boolean);
      const suggested =
        firstSegment.length > 1 && !sources[0].startsWith("content://")
          ? firstSegment[firstSegment.length - 2]
          : `Capítulo ${new Date().toLocaleDateString("pt-BR")}`;

      setPendingImport({
        kind: "images",
        sources,
        suggestedName: suggested,
      });
    } catch (error) {
      setStatusModal({
        isOpen: true,
        title: "Falha ao selecionar imagens",
        description:
          error instanceof Error ? error.message : "Não foi possível abrir o seletor.",
        type: "error",
      });
    }
  };

  const handleImportCbz = async () => {
    try {
      const source = await pickCbzArchiveSource();
      if (!source) return;

      setIsImporting(true);
      const staged = await extractCbzStaging(source);
      setPendingImport({
        kind: "cbz",
        projectId: staged.projectId,
        pages: staged.pages,
        suggestedName: staged.suggestedName,
      });
    } catch (error) {
      setStatusModal({
        isOpen: true,
        title: "Falha ao abrir .cbz / .zip",
        description:
          error instanceof Error
            ? error.message
            : "Verifique se o arquivo contém imagens válidas.",
        type: "error",
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportMangai = async () => {
    try {
      const source = await pickMangaiPackageSource();
      if (!source) return;

      setIsImporting(true);
      const result = await importMangaiPackage(source);
      const [pages, glossary] = await Promise.all([
        dbService.getProjectPages(result.projectId),
        dbService.getProjectGlossary(result.projectId),
      ]);

      setPages(pages);
      setProjectId(result.projectId);
      setGlossary(glossary);
      const firstPending = pages.findIndex((p) => p.status !== "completed");
      setPageIndex(firstPending !== -1 ? firstPending : 0);
      onCreatedAndOpenEditor();
    } catch (error) {
      setStatusModal({
        isOpen: true,
        title: "Falha ao importar .mangai",
        description:
          error instanceof Error ? error.message : "Pacote .mangai inválido ou corrompido.",
        type: "error",
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleConfirmChapterName = async (chapterName: string) => {
    const current = pendingImport;
    setPendingImport(null);
    if (!current) return;

    setIsImporting(true);
    try {
      if (current.kind === "images") {
        const { projectId, pages } = await importImagesBatchToNewProject(
          current.sources,
          chapterName
        );
        setProjectId(projectId);
        setGlossary([]);
        setPages(pages);
        onCreatedAndOpenEditor();
      } else {
        await finalizeCbzStaging(current.projectId, chapterName, current.pages);
        setProjectId(current.projectId);
        setGlossary([]);
        setPages(current.pages);
        onCreatedAndOpenEditor();
      }
    } catch (error) {
      if (current.kind === "cbz") {
        await discardStagedProject(current.projectId);
      }
      setStatusModal({
        isOpen: true,
        title: "Erro ao criar capítulo",
        description:
          error instanceof Error ? error.message : "Não foi possível salvar o capítulo.",
        type: "error",
      });
    } finally {
      setIsImporting(false);
    }
  };

  const heroProject = recentProjects[0] ?? null;
  const heroProgress = heroProject ? Math.round(heroProject.progress || 0) : 0;
  const heroThumbUrl = heroProject ? resolveAssetUrl(heroProject.thumbnail_path) : null;
  const heroCompleted = heroProject?.status === "completed";
  const completedProjectsCount = useMemo(
    () => recentProjects.filter((p) => p.status === "completed").length,
    [recentProjects]
  );

  return (
    <div className="relative flex-1 overflow-y-auto overflow-x-hidden">
      {/* Layered Atmospheric Studio Backdrop (Zero flat dead void!) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[340px] overflow-hidden">
        <div
          className="absolute -left-20 -top-24 h-72 w-72 rounded-full opacity-35 blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgb(var(--app-accent) / 0.55) 0%, transparent 72%)",
          }}
        />
        <div
          className="absolute -right-24 top-10 h-64 w-64 rounded-full opacity-25 blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgb(var(--app-success) / 0.45) 0%, transparent 72%)",
          }}
        />
        <div className="halftone-paper absolute inset-0 opacity-60" />
        <span
          aria-hidden="true"
          className="absolute -right-4 top-6 select-none font-brush text-[150px] font-black leading-none text-app-text-primary/[0.04]"
        >
          漫
        </span>
      </div>

      <div className="relative z-10 space-y-5 px-4 pt-3.5 pb-28">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-app-accent/35 bg-app-surface shadow-sm">
              <PenTool size={16} strokeWidth={2.2} className="text-app-accent" />
              <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-md bg-app-accent font-brush text-[9px] font-black text-white">
                漫
              </span>
            </div>
            <div className="min-w-0 leading-tight">
              <span className="block truncate text-[17px] font-extrabold tracking-tight text-app-text-primary">
                Mang<span className="text-app-accent">AI</span>
              </span>
              <span className="block text-[10px] font-semibold text-app-text-secondary">
                Mesa de bolso
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => setIsEngineExpanded((prev) => !prev)}
              className="inline-flex max-w-[155px] items-center gap-1.5 rounded-full border border-app-border/80 bg-app-surface/90 px-2.5 py-1.5 text-xs font-semibold text-app-text-primary shadow-sm backdrop-blur-md"
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isEngineReady ? "bg-app-success" : "bg-app-accent"
                }`}
              />
              <span className="truncate">
                {getEngineShortLabel(translationEngine, selectedOpenAiProvider.label)}
              </span>
              <ChevronDown
                size={13}
                className={`shrink-0 text-app-text-secondary transition-transform duration-200 ${
                  isEngineExpanded ? "rotate-180" : ""
                }`}
              />
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={onCheckUpdates}
              disabled={isCheckingUpdates}
              aria-label={
                hasAvailableUpdate
                  ? `Atualizar para v${availableUpdateVersion}`
                  : "Verificar atualizações"
              }
              className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                hasAvailableUpdate
                  ? "border-app-accent bg-app-accent/15 text-app-accent"
                  : "border-app-border/80 bg-app-surface/90 text-app-text-secondary"
              }`}
            >
              <RefreshCw
                size={14}
                className={isCheckingUpdates ? "animate-spin text-app-accent" : ""}
              />
              {hasAvailableUpdate && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-app-accent" />
              )}
            </motion.button>
          </div>
        </header>

        {/* Expandable Quick Engine Switcher */}
        <AnimatePresence initial={false}>
          {isEngineExpanded && (
            <motion.section
              initial={{ opacity: 0, height: 0, y: -6 }}
              animate={{ opacity: 1, height: "auto", y: 0 }}
              exit={{ opacity: 0, height: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="space-y-3 rounded-2xl border border-app-border/80 bg-app-surface/95 p-3.5 shadow-md backdrop-blur-md">
                <div className="flex flex-wrap gap-1.5">
                  {allowedEngines.includes("gemini") && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setTranslationEngine("gemini")}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        translationEngine === "gemini"
                          ? "border-app-accent bg-app-accent text-white"
                          : "border-app-border/70 bg-app-bg text-app-text-secondary"
                      }`}
                    >
                      Gemini
                    </motion.button>
                  )}

                  {allowedEngines.includes("chatgpt") && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setTranslationEngine("chatgpt")}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        translationEngine === "chatgpt"
                          ? "border-app-accent bg-app-accent text-white"
                          : "border-app-border/70 bg-app-bg text-app-text-secondary"
                      }`}
                    >
                      ChatGPT
                    </motion.button>
                  )}

                  {allowedEngines.includes("openaiCompatible") &&
                    allowedOpenAiProviders.map((provider) => {
                      const selected =
                        translationEngine === "openaiCompatible" &&
                        selectedOpenAiProvider.id === provider.id;
                      return (
                        <motion.button
                          key={provider.id}
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          onClick={() => {
                            setOpenAiCompatibleProvider(provider.id);
                            setOpenAiCompatibleModel(
                              getDefaultOpenAiCompatibleModelForProvider(provider.id)
                            );
                            setOpenRouterModelMode(
                              provider.id === "openrouter" ? "auto-free" : "manual"
                            );
                            setTranslationEngine("openaiCompatible");
                          }}
                          className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                            selected
                              ? "border-app-accent bg-app-accent text-white"
                              : "border-app-border/70 bg-app-bg text-app-text-secondary"
                          }`}
                        >
                          {provider.label}
                        </motion.button>
                      );
                    })}

                  {!isAndroid && allowedEngines.includes("ollama") && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setTranslationEngine("ollama")}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        translationEngine === "ollama"
                          ? "border-app-accent bg-app-accent text-white"
                          : "border-app-border/70 bg-app-bg text-app-text-secondary"
                      }`}
                    >
                      Ollama
                    </motion.button>
                  )}
                </div>

                <div className="space-y-2">
                  {translationEngine === "gemini" && (
                    <select
                      value={geminiModel}
                      onChange={(e) => setGeminiModel(e.target.value)}
                      aria-label="Modelo Gemini"
                      className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3 py-2 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
                    >
                      {GEMINI_MODEL_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {translationEngine === "chatgpt" &&
                    (chatGptModels.length > 0 ? (
                      <select
                        value={chatGptModel || chatGptModels[0]?.slug || ""}
                        onChange={(e) => setChatGptModel(e.target.value)}
                        aria-label="Modelo ChatGPT"
                        className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3 py-2 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
                      >
                        {chatGptModels.map((m) => (
                          <option key={m.slug} value={m.slug}>
                            {m.displayName}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="flex w-full items-center justify-between rounded-xl border border-app-success/40 bg-app-success/10 px-3 py-2 text-xs font-semibold text-app-success"
                      >
                        <span>Conectar ChatGPT em Ajustes</span>
                        <ChevronRight size={14} />
                      </button>
                    ))}

                  {translationEngine === "openaiCompatible" && (
                    <select
                      value={openAiCompatibleModel}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setOpenAiCompatibleModel(nextId);
                        setOpenRouterModelMode(
                          selectedOpenAiProvider.id === "openrouter" &&
                            nextId === OPENROUTER_AUTO_FREE_MODEL_ID
                            ? "auto-free"
                            : "manual"
                        );
                      }}
                      aria-label="Modelo selecionado"
                      className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3 py-2 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
                    >
                      {selectedOpenAiProvider.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {!isAndroid && translationEngine === "ollama" && (
                    <select
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      aria-label="Modelo Ollama"
                      className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3 py-2 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
                    >
                      {OLLAMA_MODEL_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {(translationEngine === "gemini" ||
                    (translationEngine === "openaiCompatible" &&
                      selectedOpenAiProvider.requiresApiKey)) && (
                    <div className="flex items-center gap-2 rounded-xl border border-app-border/80 bg-app-bg px-3 py-2 focus-within:border-app-accent">
                      <Key size={13} className="shrink-0 text-app-accent" />
                      <input
                        type={showKey ? "text" : "password"}
                        value={activeKeyValue}
                        onChange={(e) => setActiveKeyValue(e.target.value)}
                        placeholder={
                          translationEngine === "gemini"
                            ? "Gemini API Key"
                            : selectedOpenAiProvider.apiKeyLabel
                        }
                        className="w-full bg-transparent text-xs text-app-text-primary outline-none placeholder:text-app-text-secondary/55"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((prev) => !prev)}
                        aria-label={showKey ? "Ocultar chave" : "Mostrar chave"}
                        className="text-app-text-secondary"
                      >
                        {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-0.5 text-[11px] text-app-text-secondary">
                    <span className="truncate">{activeModelLabel}</span>
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="shrink-0 font-semibold text-app-accent"
                    >
                      Ajustes →
                    </button>
                  </div>
                </div>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Hero Stage: Ambient Cover Card (with project) OR Editorial Studio Welcome (empty) */}
        {heroProject ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            onClick={() => void onOpenProject(heroProject.id)}
            className="relative flex w-full items-center gap-3.5 overflow-hidden rounded-[26px] border border-app-accent/30 bg-app-surface p-4 text-left shadow-[0_14px_34px_rgba(0,0,0,0.28)]"
          >
            {/* Soft blurred cover art atmosphere behind card */}
            {heroThumbUrl && (
              <img
                src={heroThumbUrl}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-[0.16] blur-xl"
              />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-app-surface/95 via-app-surface/85 to-app-surface/70" />

            <div className="relative z-10 h-[112px] w-[82px] shrink-0 overflow-hidden rounded-2xl border border-app-border/80 bg-app-bg shadow-md">
              {heroThumbUrl ? (
                <img
                  src={heroThumbUrl}
                  alt={heroProject.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-app-text-secondary/45">
                  <Images size={22} />
                </div>
              )}
            </div>

            <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-between self-stretch py-0.5">
              <div>
                <div className="flex items-center gap-1.5">
                  <Badge variant={heroCompleted ? "success" : "default"}>
                    {heroCompleted ? "Concluído" : "Continuar"}
                  </Badge>
                </div>
                <h2 className="mt-1.5 line-clamp-2 text-[15px] font-extrabold leading-snug text-app-text-primary">
                  {heroProject.name}
                </h2>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-app-bg/90">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${heroProgress}%` }}
                      transition={{ duration: 0.45, ease: "easeOut" }}
                      className={`h-full rounded-full ${
                        heroCompleted ? "bg-app-success" : "bg-app-accent"
                      }`}
                    />
                  </div>
                  <span className="font-mono text-[11px] font-bold text-app-text-secondary">
                    {heroProgress}%
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5 rounded-full bg-app-accent px-4 py-1.5 text-xs font-bold text-white shadow-[0_6px_16px_rgb(var(--app-accent)/0.38)]">
                  <Play size={11} className="fill-current" />
                  <span>Abrir capítulo</span>
                </div>
              </div>
            </div>
          </motion.button>
        ) : (
          <div className="relative overflow-hidden rounded-[26px] border border-app-accent/35 bg-gradient-to-br from-app-surface via-app-surface to-app-accent/15 p-4 shadow-[0_14px_34px_rgba(0,0,0,0.22)]">
            <div className="halftone-paper pointer-events-none absolute inset-0 opacity-45" />
            <div className="relative z-10 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Badge variant="default">Comece por aqui</Badge>
                  <h2 className="mt-1.5 text-lg font-extrabold leading-tight tracking-tight text-app-text-primary">
                    Traduza mangás direto do celular
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-app-text-secondary">
                    Abra imagens da galeria, um arquivo .CBZ ou importe um projeto .MANGAI do PC.
                  </p>
                </div>
                <div className="flex h-11 w-11 shrink-0 -rotate-3 items-center justify-center rounded-2xl bg-app-accent font-brush text-xl font-black text-white shadow-md">
                  巻
                </div>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={isImporting}
                  onClick={() => void handleImportMultiImage()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-app-accent px-4 py-2.5 text-xs font-bold text-white shadow-[0_6px_18px_rgb(var(--app-accent)/0.36)]"
                >
                  <Images size={14} />
                  <span>Importar Imagens</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={onOpenGuide}
                  className="inline-flex items-center gap-1.5 rounded-full border border-app-border/80 bg-app-bg/90 px-3.5 py-2.5 text-xs font-bold text-app-text-primary"
                >
                  <Compass size={14} className="text-app-accent" />
                  <span>Guia</span>
                </motion.button>
              </div>
            </div>
          </div>
        )}

        {/* Inspicado-style Compact Studio Telemetry & Quick Guide Strip */}
        <section className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onOpenLibrary}
            className="flex flex-col items-start rounded-2xl border border-app-border/75 bg-app-surface/90 px-3 py-2.5 text-left backdrop-blur-sm active:scale-95 transition-transform"
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-app-text-secondary">
              Acervo
            </span>
            <span className="mt-0.5 font-mono text-base font-extrabold text-app-text-primary">
              {recentProjects.length}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenLibrary}
            className="flex flex-col items-start rounded-2xl border border-app-border/75 bg-app-surface/90 px-3 py-2.5 text-left backdrop-blur-sm active:scale-95 transition-transform"
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-app-text-secondary">
              Prontos
            </span>
            <span className="mt-0.5 font-mono text-base font-extrabold text-app-success">
              {completedProjectsCount}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenGuide}
            className="flex flex-col items-start justify-between rounded-2xl border border-app-accent/35 bg-app-accent/10 px-3 py-2.5 text-left active:scale-95 transition-transform"
          >
            <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-app-accent">
              <Compass size={11} />
              <span>Como usar</span>
            </span>
            <span className="mt-0.5 text-xs font-extrabold text-app-text-primary">
              Guia 4 passos
            </span>
          </button>
        </section>

        {/* Studio Import Hub Card */}
        <section className="rounded-[24px] border border-app-border/75 bg-app-surface/92 p-3.5 shadow-sm backdrop-blur-sm space-y-2.5">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-app-text-secondary">
              Novo Capítulo
            </h2>
            {isImporting ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-app-accent">
                <Loader2 size={13} className="animate-spin" />
                Importando...
              </span>
            ) : (
              <span className="font-mono text-[10px] font-semibold text-app-text-secondary/80">
                {activeModelLabel}
              </span>
            )}
          </div>

          {/* Primary Featured Images Button */}
          <motion.button
            type="button"
            disabled={isImporting}
            whileTap={{ scale: 0.97 }}
            onClick={() => void handleImportMultiImage()}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-app-accent/40 bg-gradient-to-r from-app-accent/15 via-app-bg/75 to-app-bg/75 px-3.5 py-3 text-left disabled:opacity-50"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-app-accent text-white shadow-[0_6px_14px_rgb(var(--app-accent)/0.34)]">
                <Images size={19} />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-app-text-primary">
                  Imagens da Galeria
                </div>
                <div className="text-[11px] text-app-text-secondary">
                  PNG, JPG ou WEBP em lote
                </div>
              </div>
            </div>
            <ChevronRight size={17} className="shrink-0 text-app-accent" />
          </motion.button>

          {/* Secondary 2-col Archive / MangAI */}
          <div className="grid grid-cols-2 gap-2.5">
            <motion.button
              type="button"
              disabled={isImporting}
              whileTap={{ scale: 0.95 }}
              onClick={() => void handleImportCbz()}
              className="flex items-center gap-2.5 rounded-2xl border border-app-border/75 bg-app-bg/85 px-3 py-3 text-left disabled:opacity-50"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-app-accent/15 text-app-accent">
                <Archive size={17} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-app-text-primary">
                  .CBZ / .ZIP
                </div>
                <div className="truncate text-[10px] text-app-text-secondary">
                  Arquivo compacto
                </div>
              </div>
            </motion.button>

            <motion.button
              type="button"
              disabled={isImporting}
              whileTap={{ scale: 0.95 }}
              onClick={() => void handleImportMangai()}
              className="flex items-center gap-2.5 rounded-2xl border border-app-border/75 bg-app-bg/85 px-3 py-3 text-left disabled:opacity-50"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-app-success/15 text-app-success">
                <PackageOpen size={17} />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-app-text-primary">
                  .MANGAI
                </div>
                <div className="truncate text-[10px] text-app-text-secondary">
                  Projeto do PC
                </div>
              </div>
            </motion.button>
          </div>
        </section>

        {/* Recentes — Smart Layout (zero awkward empty gap with 1 chapter!) */}
        {recentProjects.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-app-text-secondary">
                Seus Capítulos
              </h2>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={onOpenLibrary}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-app-accent"
              >
                <span>Ver acervo</span>
                <ChevronRight size={14} />
              </motion.button>
            </div>

            {recentProjects.length === 1 ? (
              <div className="grid grid-cols-2 gap-2.5">
                {(() => {
                  const project = recentProjects[0];
                  const isCompleted = project.status === "completed";
                  const progressVal = Math.round(project.progress || 0);
                  const thumbUrl = resolveAssetUrl(project.thumbnail_path);
                  return (
                    <motion.button
                      key={project.id}
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={() => void onOpenProject(project.id)}
                      className="relative aspect-[4/5] overflow-hidden rounded-2xl border border-app-border/75 bg-app-surface text-left shadow-sm"
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={project.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-app-bg text-app-text-secondary/40">
                          <Images size={24} />
                        </div>
                      )}
                      <span
                        className={`absolute right-2 top-2 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold text-white backdrop-blur-md ${
                          isCompleted ? "bg-app-success/90" : "bg-app-accent/90"
                        }`}
                      >
                        {progressVal}%
                      </span>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/90 via-black/55 to-transparent" />
                      <div className="absolute inset-x-2.5 bottom-2.5 truncate text-xs font-bold text-[#F5EFE6]">
                        {project.name}
                      </div>
                    </motion.button>
                  );
                })()}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={onOpenLibrary}
                  className="flex aspect-[4/5] flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-app-border/80 bg-app-surface/65 p-4 text-center"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-app-accent/14 text-app-accent">
                    <Library size={20} />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-app-text-primary">
                      Acervo completo
                    </div>
                    <div className="mt-0.5 text-[10px] text-app-text-secondary">
                      Exportar .mangai e organizar capítulos
                    </div>
                  </div>
                </motion.button>
              </div>
            ) : (
              <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 no-scrollbar">
                {recentProjects.map((project) => {
                  const isCompleted = project.status === "completed";
                  const progressVal = Math.round(project.progress || 0);
                  const thumbUrl = resolveAssetUrl(project.thumbnail_path);

                  return (
                    <motion.button
                      key={project.id}
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => void onOpenProject(project.id)}
                      className="group relative w-[126px] shrink-0 snap-start overflow-hidden rounded-2xl border border-app-border/75 bg-app-surface text-left shadow-sm"
                    >
                      <div className="relative aspect-[3/4] w-full overflow-hidden bg-app-bg">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={project.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-app-text-secondary/40">
                            <BookOpen size={22} />
                          </div>
                        )}

                        <span
                          className={`absolute right-2 top-2 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold text-white shadow-sm backdrop-blur-md ${
                            isCompleted ? "bg-app-success/90" : "bg-app-accent/90"
                          }`}
                        >
                          {progressVal}%
                        </span>

                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />
                        <div className="absolute inset-x-2 bottom-2 truncate text-xs font-bold text-[#F5EFE6]">
                          {project.name}
                        </div>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Quick Feedback / Bug Strip */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onOpenFeedback}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-app-border/75 bg-app-surface/90 px-3.5 py-3 text-left shadow-sm backdrop-blur-sm"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-app-accent/14 text-app-accent">
              <MessageSquarePlus size={17} />
            </span>
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-app-text-primary">
                Achou um bug ou tem uma ideia?
              </div>
              <div className="truncate text-[10px] text-app-text-secondary">
                Mande seu feedback direto por aqui (sem login)
              </div>
            </div>
          </div>
          <ChevronRight size={16} className="shrink-0 text-app-text-secondary" />
        </motion.button>
      </div>

      <ChapterNameModal
        isOpen={Boolean(pendingImport)}
        defaultName={pendingImport?.suggestedName || ""}
        onClose={() => {
          if (pendingImport?.kind === "cbz") {
            void discardStagedProject(pendingImport.projectId);
          }
          setPendingImport(null);
        }}
        onConfirm={(name) => {
          void handleConfirmChapterName(name);
        }}
      />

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

export default MobileDashboard;
