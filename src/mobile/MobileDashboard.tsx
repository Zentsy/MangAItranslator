import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Images,
  Key,
  Loader2,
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
        title: "Erro ao criar projeto",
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

  return (
    <div className="flex-1 overflow-y-auto px-4 pt-3.5 pb-28 space-y-6">
      {/* Minimal Top Bar */}
      <header className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-app-accent/15 text-app-accent border border-app-accent/25">
            <PenTool size={15} strokeWidth={2.2} />
          </div>
          <span className="truncate text-[17px] font-bold tracking-tight text-app-text-primary">
            MangAI
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => setIsEngineExpanded((prev) => !prev)}
            className="inline-flex max-w-[172px] items-center gap-1.5 rounded-full border border-app-border/80 bg-app-surface px-2.5 py-1.5 text-xs font-semibold text-app-text-primary shadow-sm"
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
            className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
              hasAvailableUpdate
                ? "border-app-accent bg-app-accent/15 text-app-accent"
                : "border-app-border/80 bg-app-surface text-app-text-secondary"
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
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-3 rounded-2xl border border-app-border/80 bg-app-surface p-3.5 shadow-sm">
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

      {/* Hero "Continuar" Card */}
      {heroProject && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => void onOpenProject(heroProject.id)}
            className="flex w-full items-center gap-3.5 rounded-3xl border border-app-border/75 bg-app-surface p-3.5 text-left shadow-[0_10px_28px_rgba(0,0,0,0.22)]"
          >
            <div className="h-[104px] w-[76px] shrink-0 overflow-hidden rounded-2xl border border-app-border/70 bg-app-bg">
              {heroThumbUrl ? (
                <img
                  src={heroThumbUrl}
                  alt={heroProject.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-app-text-secondary/45">
                  <Images size={20} />
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-1 flex-col justify-between self-stretch py-0.5">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-app-accent">
                  Continuar
                </span>
                <h2 className="mt-0.5 line-clamp-2 text-[15px] font-bold leading-snug text-app-text-primary">
                  {heroProject.name}
                </h2>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-app-bg">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${heroProgress}%` }}
                      transition={{ duration: 0.45, ease: "easeOut" }}
                      className={`h-full rounded-full ${
                        heroCompleted ? "bg-app-success" : "bg-app-accent"
                      }`}
                    />
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-app-text-secondary">
                    {heroProgress}%
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5 rounded-full bg-app-accent px-3.5 py-1.5 text-xs font-bold text-white shadow-[0_4px_14px_rgb(var(--app-accent)/0.34)]">
                  <Play size={11} className="fill-current" />
                  <span>Ler</span>
                </div>
              </div>
            </div>
          </motion.button>
        </motion.section>
      )}

      {/* Importar — 3 Clean Tiles in 1 Row */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-app-text-secondary">
            Importar
          </h2>
          {isImporting && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-app-accent">
              <Loader2 size={13} className="animate-spin" />
              Importando...
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          {[
            {
              id: "images",
              label: "Imagens",
              icon: Images,
              accentClass: "bg-app-accent/15 text-app-accent",
              onClick: () => void handleImportMultiImage(),
            },
            {
              id: "cbz",
              label: ".CBZ / .ZIP",
              icon: Archive,
              accentClass: "bg-app-accent/15 text-app-accent",
              onClick: () => void handleImportCbz(),
            },
            {
              id: "mangai",
              label: ".MANGAI",
              icon: PackageOpen,
              accentClass: "bg-app-success/15 text-app-success",
              onClick: () => void handleImportMangai(),
            },
          ].map((tile, idx) => {
            const Icon = tile.icon;
            return (
              <motion.button
                key={tile.id}
                type="button"
                disabled={isImporting}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.04 }}
                whileTap={{ scale: 0.93 }}
                onClick={tile.onClick}
                className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-app-border/75 bg-app-surface px-2 py-4 text-center shadow-sm transition-colors active:border-app-accent disabled:opacity-50"
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl ${tile.accentClass}`}
                >
                  <Icon size={19} strokeWidth={2.1} />
                </div>
                <span className="text-xs font-bold tracking-tight text-app-text-primary">
                  {tile.label}
                </span>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Recentes — Horizontal 3:4 Cover Carousel */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-app-text-secondary">
            Recentes
          </h2>
          {recentProjects.length > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={onOpenLibrary}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-app-accent"
            >
              <span>Acervo</span>
              <ChevronRight size={14} />
            </motion.button>
          )}
        </div>

        {recentProjects.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-app-border/80 bg-app-surface/55 px-6 py-9 text-center"
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-app-accent/12 text-app-accent">
              <Images size={20} />
            </div>
            <div className="text-sm font-bold text-app-text-primary">
              Acervo vazio
            </div>
            <p className="mt-1 text-xs text-app-text-secondary">
              Escolha um formato acima para abrir seu primeiro capítulo.
            </p>
          </motion.div>
        ) : (
          <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 no-scrollbar">
            {recentProjects.map((project, idx) => {
              const isCompleted = project.status === "completed";
              const progressVal = Math.round(project.progress || 0);
              const thumbUrl = resolveAssetUrl(project.thumbnail_path);

              return (
                <motion.button
                  key={project.id}
                  type="button"
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.22, delay: Math.min(idx * 0.05, 0.25) }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => void onOpenProject(project.id)}
                  className="group relative w-[124px] shrink-0 snap-start overflow-hidden rounded-2xl border border-app-border/75 bg-app-surface text-left shadow-sm"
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
                        <Images size={22} />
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
