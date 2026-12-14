import React, { useMemo, useState } from "react";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Clock3,
  Cpu,
  Images,
  Key,
  Loader2,
  PackageOpen,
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
import BrandMark from "@/components/BrandMark";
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

const getEngineLabel = (
  engine: string,
  openAiProviderLabel: string
): string => {
  if (engine === "gemini") return "Gemini";
  if (engine === "chatgpt") return "ChatGPT";
  if (engine === "ollama") return "Ollama";
  return openAiProviderLabel;
};

const formatDateShort = (value: string) => {
  const parsed = new Date(value.includes("T") ? value : value.replace(" ", "T"));
  if (Number.isNaN(parsed.getTime())) return "Recente";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
  }).format(parsed);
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
      return getGeminiModelOption(geminiModel).label;
    }
    if (translationEngine === "chatgpt") {
      return (
        chatGptModels.find((m) => m.slug === chatGptModel)?.displayName ||
        chatGptModel ||
        (chatGptSession.status === "connected" ? "Selecionar modelo" : "Desconectado")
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

  const activeKeyValue =
    translationEngine === "gemini"
      ? apiKey
      : selectedOpenAiProvider.id === "openrouter"
        ? openRouterApiKey
        : selectedOpenAiProvider.id === "groq"
          ? groqApiKey
          : customApiKey;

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

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <BrandMark compact />
        </div>

        <button
          type="button"
          onClick={onCheckUpdates}
          disabled={isCheckingUpdates}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
            hasAvailableUpdate
              ? "border-app-accent bg-app-accent/15 text-app-accent"
              : "border-app-border bg-app-surface text-app-text-secondary"
          }`}
        >
          <RefreshCw size={13} className={isCheckingUpdates ? "animate-spin text-app-accent" : ""} />
          <span>
            {hasAvailableUpdate ? `v${availableUpdateVersion}` : "Atualizar"}
          </span>
        </button>
      </header>

      {/* Active Cloud Engine Pill + Model Selector */}
      <section className="rounded-2xl border border-app-border bg-app-surface p-3.5 space-y-3">
        <button
          type="button"
          onClick={() => setIsEngineExpanded((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-app-accent/15 text-app-accent">
              <Cpu size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wider text-app-text-secondary">
                Motor Ativo
              </div>
              <div className="flex items-center gap-1.5 truncate text-sm font-bold text-app-text-primary">
                <span>{getEngineLabel(translationEngine, selectedOpenAiProvider.label)}</span>
                <span className="text-app-text-secondary">·</span>
                <span className="truncate text-app-accent">{activeModelLabel}</span>
              </div>
            </div>
          </div>
          <ChevronDown
            size={18}
            className={`shrink-0 text-app-text-secondary transition-transform ${
              isEngineExpanded ? "rotate-180" : ""
            }`}
          />
        </button>

        {isEngineExpanded && (
          <div className="space-y-3 border-t border-app-border pt-3">
            {/* Engine Pills */}
            <div className="flex flex-wrap gap-1.5">
              {allowedEngines.includes("gemini") && (
                <button
                  type="button"
                  onClick={() => setTranslationEngine("gemini")}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    translationEngine === "gemini"
                      ? "border-app-accent bg-app-accent text-white"
                      : "border-app-border bg-app-bg text-app-text-secondary"
                  }`}
                >
                  Gemini
                </button>
              )}

              {allowedEngines.includes("chatgpt") && (
                <button
                  type="button"
                  onClick={() => setTranslationEngine("chatgpt")}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    translationEngine === "chatgpt"
                      ? "border-app-accent bg-app-accent text-white"
                      : "border-app-border bg-app-bg text-app-text-secondary"
                  }`}
                >
                  ChatGPT OAuth
                </button>
              )}

              {allowedEngines.includes("openaiCompatible") &&
                allowedOpenAiProviders.map((provider) => {
                  const selected =
                    translationEngine === "openaiCompatible" &&
                    selectedOpenAiProvider.id === provider.id;
                  return (
                    <button
                      key={provider.id}
                      type="button"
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
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                        selected
                          ? "border-app-accent bg-app-accent text-white"
                          : "border-app-border bg-app-bg text-app-text-secondary"
                      }`}
                    >
                      {provider.label}
                    </button>
                  );
                })}

              {!isAndroid && allowedEngines.includes("ollama") && (
                <button
                  type="button"
                  onClick={() => setTranslationEngine("ollama")}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    translationEngine === "ollama"
                      ? "border-app-accent bg-app-accent text-white"
                      : "border-app-border bg-app-bg text-app-text-secondary"
                  }`}
                >
                  Ollama
                </button>
              )}
            </div>

            {/* Model Picker */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-app-text-secondary">
                Modelo
              </label>
              {translationEngine === "gemini" && (
                <select
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
                >
                  {GEMINI_MODEL_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}

              {translationEngine === "chatgpt" && (
                chatGptModels.length > 0 ? (
                  <select
                    value={chatGptModel || chatGptModels[0]?.slug || ""}
                    onChange={(e) => setChatGptModel(e.target.value)}
                    className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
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
                    <span>
                      {chatGptSession.status === "connected"
                        ? "Atualizar modelos em Ajustes"
                        : "Conectar conta ChatGPT em Ajustes"}
                    </span>
                    <ChevronRight size={14} />
                  </button>
                )
              )}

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
                  className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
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
                  className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
                >
                  {OLLAMA_MODEL_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Quick API Key Input */}
            {(translationEngine === "gemini" ||
              (translationEngine === "openaiCompatible" &&
                selectedOpenAiProvider.requiresApiKey)) && (
              <div className="flex items-center gap-2 rounded-xl border border-app-border bg-app-bg px-3 py-2">
                <Key size={14} className="shrink-0 text-app-accent" />
                <input
                  type="password"
                  value={activeKeyValue}
                  onChange={(e) => setActiveKeyValue(e.target.value)}
                  placeholder={
                    translationEngine === "gemini"
                      ? "Gemini API Key"
                      : selectedOpenAiProvider.apiKeyLabel
                  }
                  className="w-full bg-transparent text-xs text-app-text-primary outline-none placeholder:text-app-text-secondary/50"
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Import Actions */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-app-text-secondary">
            Novo Capítulo
          </h2>
          {isImporting && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-app-accent">
              <Loader2 size={13} className="animate-spin" />
              Importando...
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={isImporting}
          onClick={() => void handleImportMultiImage()}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-app-accent/50 bg-app-surface p-4 text-left transition-colors active:bg-app-accent/10 disabled:opacity-50"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-app-accent text-white">
              <Images size={20} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-app-text-primary">
                Importar Múltiplas Imagens
              </div>
              <div className="text-xs text-app-text-secondary">
                PNG, JPG ou WEBP direto da galeria ou arquivos
              </div>
            </div>
          </div>
          <ChevronRight size={18} className="shrink-0 text-app-text-secondary" />
        </button>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isImporting}
            onClick={() => void handleImportCbz()}
            className="flex flex-col items-start gap-2 rounded-2xl border border-app-border bg-app-surface p-3.5 text-left transition-colors active:border-app-accent disabled:opacity-50"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-app-accent/15 text-app-accent">
              <Archive size={18} />
            </div>
            <div>
              <div className="text-sm font-bold text-app-text-primary">
                .CBZ / .ZIP
              </div>
              <div className="text-[11px] leading-snug text-app-text-secondary">
                Descompacta capítulo em ordem natural
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={isImporting}
            onClick={() => void handleImportMangai()}
            className="flex flex-col items-start gap-2 rounded-2xl border border-app-border bg-app-surface p-3.5 text-left transition-colors active:border-app-accent disabled:opacity-50"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-app-success/15 text-app-success">
              <PackageOpen size={18} />
            </div>
            <div>
              <div className="text-sm font-bold text-app-text-primary">
                Pacote .MANGAI
              </div>
              <div className="text-[11px] leading-snug text-app-text-secondary">
                Projeto completo com traduções e glossário
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Recent Projects */}
      <section className="space-y-2.5 pb-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-app-text-secondary">
            Retomar Recentes
          </h2>
          {recentProjects.length > 0 && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="text-xs font-semibold text-app-accent"
            >
              Ver todos
            </button>
          )}
        </div>

        {recentProjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-app-border bg-app-surface/60 p-5 text-center">
            <Clock3 size={22} className="mx-auto mb-2 text-app-text-secondary/60" />
            <div className="text-sm font-semibold text-app-text-primary">
              Nenhum capítulo salvo ainda
            </div>
            <p className="mt-1 text-xs text-app-text-secondary">
              Importe imagens, um .cbz ou um pacote .mangai acima para começar.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {recentProjects.map((project) => {
              const isCompleted = project.status === "completed";
              const progressVal = Math.round(project.progress || 0);
              const thumbUrl = resolveAssetUrl(project.thumbnail_path);

              return (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => void onOpenProject(project.id)}
                  className="flex w-full items-center gap-3 rounded-2xl border border-app-border bg-app-surface p-3 text-left transition-colors active:border-app-accent"
                >
                  <div className="h-14 w-11 shrink-0 overflow-hidden rounded-lg border border-app-border bg-app-bg">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={project.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-app-text-secondary/50">
                        <Images size={16} />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          isCompleted
                            ? "bg-app-success/15 text-app-success"
                            : "bg-app-accent/15 text-app-accent"
                        }`}
                      >
                        {isCompleted ? "Concluído" : "Em andamento"}
                      </span>
                      <span className="text-[11px] text-app-text-secondary">
                        {formatDateShort(project.updated_at)}
                      </span>
                    </div>

                    <div className="truncate text-sm font-bold text-app-text-primary">
                      {project.name}
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-app-bg">
                        <div
                          className={`h-full rounded-full ${
                            isCompleted ? "bg-app-success" : "bg-app-accent"
                          }`}
                          style={{ width: `${progressVal}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-app-text-secondary">
                        {progressVal}%
                      </span>
                    </div>
                  </div>

                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-app-bg text-app-accent">
                    <Play size={13} className="fill-current" />
                  </div>
                </button>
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
