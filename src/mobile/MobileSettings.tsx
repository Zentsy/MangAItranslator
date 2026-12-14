import React, { useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Check,
  Database,
  Download,
  ExternalLink,
  Github,
  Heart,
  Key,
  LogOut,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sun,
  Trash2,
} from "lucide-react";
import { useMangaStore } from "@/store/useMangaStore";
import { useTheme } from "@/contexts/ThemeContext";
import { dbService } from "@/services/dbService";
import {
  getAvailableOpenAiCompatibleProviders,
  getAvailableTranslationEngines,
} from "@/services/platformService";
import { GEMINI_MODEL_OPTIONS } from "@/config/geminiModels";
import { OLLAMA_MODEL_OPTIONS } from "@/config/ollamaModels";
import {
  getDefaultOpenAiCompatibleModelForProvider,
  getOpenAiCompatibleProvider,
  OPENROUTER_AUTO_FREE_MODEL_ID,
} from "@/config/openAiCompatibleProviders";
import {
  CHATGPT_USAGE_URL,
  cancelChatGptSignIn,
  disconnectChatGpt,
  getChatGptSession,
  listChatGptModels,
  listChatGptProfiles,
  signInWithChatGpt,
} from "@/services/chatgptOAuthService";
import type { AvailableUpdateInfo, UpdateCheckResult } from "@/hooks/useAppUpdater";
import TranslationProfilePanel from "@/components/TranslationProfilePanel";
import ConfirmModal from "@/components/ConfirmModal";
import StatusModal, { type StatusType } from "@/components/StatusModal";
import {
  ChatGptLogo,
  GeminiLogo,
  OllamaLogo,
  getProviderLogo,
} from "@/components/icons/EngineLogos";

interface MobileSettingsProps {
  isAndroid: boolean;
  appVersion: string;
  availableUpdate: AvailableUpdateInfo | null;
  isCheckingUpdates: boolean;
  isInstallingUpdate: boolean;
  updateProgressPercent: number | null;
  updateStatusMessage: string | null;
  updateError: string | null;
  onCheckForUpdates: () => Promise<UpdateCheckResult>;
  onOpenUpdateModal: () => void;
  onInstallUpdate: () => Promise<boolean>;
}

const GITHUB_URL = "https://github.com/Zentsy/MangAItranslator";
const SUPPORT_URL = "https://ko-fi.com/zentsy";

const MobileSettings: React.FC<MobileSettingsProps> = ({
  isAndroid,
  appVersion,
  availableUpdate,
  isCheckingUpdates,
  isInstallingUpdate,
  updateProgressPercent,
  updateStatusMessage,
  updateError,
  onCheckForUpdates,
  onOpenUpdateModal,
  onInstallUpdate,
}) => {
  const {
    translationEngine,
    setTranslationEngine,
    apiKey,
    setApiKey,
    geminiModel,
    setGeminiModel,
    chatGptModel,
    setChatGptModel,
    chatGptSession,
    setChatGptSession,
    setChatGptProfiles,
    chatGptModels,
    setChatGptModels,
    ollamaModel,
    setOllamaModel,
    openAiCompatibleProvider,
    setOpenAiCompatibleProvider,
    openAiCompatibleModel,
    setOpenAiCompatibleModel,
    setOpenRouterModelMode,
    openRouterApiKey,
    setOpenRouterApiKey,
    groqApiKey,
    setGroqApiKey,
    customApiKey,
    setCustomApiKey,
    aiThinkingEnabled,
    setAiThinkingEnabled,
    aiInferBlockTypesEnabled,
    setAiInferBlockTypesEnabled,
    aiSecondPassEnabled,
    setAiSecondPassEnabled,
    resetOnboarding,
    clearStore,
  } = useMangaStore();

  const { theme, setTheme } = useTheme();
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [showProfilePanel, setShowProfilePanel] = useState(false);
  const [isChatGptSigningIn, setIsChatGptSigningIn] = useState(false);
  const [isDisconnectingChatGpt, setIsDisconnectingChatGpt] = useState(false);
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
    const provider = getOpenAiCompatibleProvider(openAiCompatibleProvider);
    if (isAndroid && provider.id === "lmstudio") {
      return allowedOpenAiProviders[0];
    }
    return provider;
  }, [allowedOpenAiProviders, isAndroid, openAiCompatibleProvider]);

  const handleChatGptSignIn = async () => {
    setIsChatGptSigningIn(true);
    try {
      const session = await signInWithChatGpt();
      const profiles = await listChatGptProfiles();
      setChatGptSession(session);
      setChatGptProfiles(profiles);
      setTranslationEngine("chatgpt");
      if (session.status === "connected" && session.sharing) {
        const models = await listChatGptModels().catch(() => []);
        setChatGptModels(models);
        if (models.length > 0 && !chatGptModel) {
          setChatGptModel(models[0].slug);
        }
      }
    } catch (error) {
      const refreshed = await getChatGptSession().catch(() => chatGptSession);
      setChatGptSession(refreshed);
      setStatusModal({
        isOpen: true,
        title: "Falha ao conectar ChatGPT",
        description:
          error instanceof Error ? error.message : "Não foi possível concluir o login.",
        type: "error",
      });
    } finally {
      setIsChatGptSigningIn(false);
    }
  };

  const handleDisconnectChatGpt = async () => {
    setIsDisconnectingChatGpt(true);
    try {
      const res = await disconnectChatGpt(chatGptSession.activeProfileId ?? undefined);
      const profiles = await listChatGptProfiles();
      setChatGptSession(res.session);
      setChatGptProfiles(profiles);
      setChatGptModels([]);
    } catch (error) {
      setStatusModal({
        isOpen: true,
        title: "Erro ao desconectar",
        description:
          error instanceof Error ? error.message : "Falha ao encerrar sessão.",
        type: "error",
      });
    } finally {
      setIsDisconnectingChatGpt(false);
    }
  };

  const handleWipeAll = async () => {
    try {
      await dbService.wipeAllData();
      clearStore();
      setConfirmWipe(false);
      setStatusModal({
        isOpen: true,
        title: "Dados removidos",
        description: "Projetos, cache de páginas e chaves locais foram apagados.",
        type: "success",
      });
    } catch (error) {
      setStatusModal({
        isOpen: true,
        title: "Falha ao limpar dados",
        description:
          error instanceof Error ? error.message : "Tente novamente em instantes.",
        type: "error",
      });
    }
  };

  const handleCheckUpdates = async () => {
    const result = await onCheckForUpdates();
    if (result.status === "available") {
      onOpenUpdateModal();
      return;
    }

    setStatusModal({
      isOpen: true,
      title:
        result.status === "none"
          ? "App atualizado"
          : result.status === "channel_unavailable"
            ? "Canal ainda não publicado"
            : "Erro ao verificar",
      description: result.message,
      type:
        result.status === "none"
          ? "info"
          : result.status === "channel_unavailable"
            ? "warning"
            : "error",
    });
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 pb-6">
      <header>
        <h1 className="text-lg font-bold tracking-tight text-app-text-primary">
          Ajustes
        </h1>
        <p className="text-xs text-app-text-secondary">
          Motores de IA, perfil editorial, aparência e atualizações
        </p>
      </header>

      {/* 1. Motores de IA (Nuvem apenas no Android) */}
      <section className="rounded-2xl border border-app-border bg-app-surface p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-app-text-primary">
            Motores de Tradução
          </h2>
          {isAndroid && (
            <span className="rounded-md border border-app-accent/40 bg-app-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase text-app-accent">
              Somente Nuvem
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {allowedEngines.includes("gemini") && (
            <button
              type="button"
              onClick={() => setTranslationEngine("gemini")}
              className={`flex items-center gap-2 rounded-xl border p-2.5 text-left text-xs font-bold transition-colors ${
                translationEngine === "gemini"
                  ? "border-app-accent bg-app-accent/15 text-app-text-primary"
                  : "border-app-border bg-app-bg text-app-text-secondary"
              }`}
            >
              <GeminiLogo className="h-4 w-4 shrink-0" />
              <span className="truncate">Gemini</span>
            </button>
          )}

          {allowedEngines.includes("chatgpt") && (
            <button
              type="button"
              onClick={() => setTranslationEngine("chatgpt")}
              className={`flex items-center gap-2 rounded-xl border p-2.5 text-left text-xs font-bold transition-colors ${
                translationEngine === "chatgpt"
                  ? "border-app-accent bg-app-accent/15 text-app-text-primary"
                  : "border-app-border bg-app-bg text-app-text-secondary"
              }`}
            >
              <ChatGptLogo className="h-4 w-4 shrink-0 text-app-success" />
              <span className="truncate">ChatGPT OAuth</span>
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
                  className={`flex items-center gap-2 rounded-xl border p-2.5 text-left text-xs font-bold transition-colors ${
                    selected
                      ? "border-app-accent bg-app-accent/15 text-app-text-primary"
                      : "border-app-border bg-app-bg text-app-text-secondary"
                  }`}
                >
                  {getProviderLogo(provider.id, "h-4 w-4 shrink-0 text-app-accent")}
                  <span className="truncate">{provider.label}</span>
                </button>
              );
            })}

          {!isAndroid && allowedEngines.includes("ollama") && (
            <button
              type="button"
              onClick={() => setTranslationEngine("ollama")}
              className={`flex items-center gap-2 rounded-xl border p-2.5 text-left text-xs font-bold transition-colors ${
                translationEngine === "ollama"
                  ? "border-app-accent bg-app-accent/15 text-app-text-primary"
                  : "border-app-border bg-app-bg text-app-text-secondary"
              }`}
            >
              <OllamaLogo className="h-4 w-4 shrink-0" />
              <span className="truncate">Ollama</span>
            </button>
          )}
        </div>

        {/* Configuração do Motor Selecionado */}
        {translationEngine === "gemini" && (
          <div className="space-y-2.5 border-t border-app-border pt-3">
            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-app-text-secondary">
                <Key size={12} className="text-app-accent" />
                Gemini API Key
              </span>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Cole sua chave do Google AI Studio"
                className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs text-app-text-primary outline-none focus:border-app-accent"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-app-text-secondary">
                Modelo Gemini
              </span>
              <select
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs text-app-text-primary outline-none focus:border-app-accent"
              >
                {GEMINI_MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {translationEngine === "chatgpt" && (
          <div className="space-y-2.5 border-t border-app-border pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-app-text-primary">
                {chatGptSession.status === "connected"
                  ? chatGptSession.identity?.email ||
                    chatGptSession.identity?.name ||
                    "Conectado"
                  : "Conta ChatGPT desconectada"}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                  chatGptSession.status === "connected" && chatGptSession.sharing
                    ? "bg-app-success/15 text-app-success"
                    : "bg-app-bg text-app-text-secondary"
                }`}
              >
                {chatGptSession.status === "connected" ? "Conectado" : "Offline"}
              </span>
            </div>

            {chatGptSession.status !== "connected" ? (
              isChatGptSigningIn ? (
                <button
                  type="button"
                  onClick={() => void cancelChatGptSignIn()}
                  className="w-full rounded-xl border border-app-border bg-app-bg py-2 text-xs font-semibold text-app-text-secondary"
                >
                  Cancelar autorização...
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleChatGptSignIn()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-app-accent py-2.5 text-xs font-bold text-white"
                >
                  <ChatGptLogo className="h-4 w-4" />
                  <span>Continuar com ChatGPT</span>
                </button>
              )
            ) : (
              <div className="space-y-2">
                {chatGptModels.length > 0 && (
                  <select
                    value={chatGptModel || chatGptModels[0]?.slug || ""}
                    onChange={(e) => setChatGptModel(e.target.value)}
                    className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs text-app-text-primary outline-none focus:border-app-accent"
                  >
                    {chatGptModels.map((m) => (
                      <option key={m.slug} value={m.slug}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void openUrl(CHATGPT_USAGE_URL).catch(console.error)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-app-border bg-app-bg py-2 text-xs font-semibold text-app-text-primary"
                  >
                    <span>Gerenciar uso</span>
                    <ExternalLink size={12} />
                  </button>
                  <button
                    type="button"
                    disabled={isDisconnectingChatGpt}
                    onClick={() => void handleDisconnectChatGpt()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-400"
                  >
                    <LogOut size={12} />
                    <span>Sair</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {translationEngine === "openaiCompatible" && (
          <div className="space-y-2.5 border-t border-app-border pt-3">
            {selectedOpenAiProvider.requiresApiKey && (
              <label className="block space-y-1">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-app-text-secondary">
                  <Key size={12} className="text-app-accent" />
                  {selectedOpenAiProvider.apiKeyLabel}
                </span>
                <input
                  type="password"
                  value={
                    selectedOpenAiProvider.id === "openrouter"
                      ? openRouterApiKey
                      : selectedOpenAiProvider.id === "groq"
                        ? groqApiKey
                        : customApiKey
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (selectedOpenAiProvider.id === "openrouter") {
                      setOpenRouterApiKey(val);
                    } else if (selectedOpenAiProvider.id === "groq") {
                      setGroqApiKey(val);
                    } else {
                      setCustomApiKey(val);
                    }
                  }}
                  placeholder={selectedOpenAiProvider.apiKeyLabel}
                  className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs text-app-text-primary outline-none focus:border-app-accent"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-app-text-secondary">
                Modelo ({selectedOpenAiProvider.label})
              </span>
              <select
                value={openAiCompatibleModel}
                onChange={(e) => {
                  const id = e.target.value;
                  setOpenAiCompatibleModel(id);
                  setOpenRouterModelMode(
                    selectedOpenAiProvider.id === "openrouter" &&
                      id === OPENROUTER_AUTO_FREE_MODEL_ID
                      ? "auto-free"
                      : "manual"
                  );
                }}
                className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs text-app-text-primary outline-none focus:border-app-accent"
              >
                {selectedOpenAiProvider.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {!isAndroid && translationEngine === "ollama" && (
          <div className="space-y-2 border-t border-app-border pt-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-app-text-secondary">
                Modelo Ollama
              </span>
              <select
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                className="w-full rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs text-app-text-primary outline-none focus:border-app-accent"
              >
                {OLLAMA_MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {/* Quick AI Flags */}
        <div className="grid grid-cols-3 gap-1.5 border-t border-app-border pt-3">
          <button
            type="button"
            onClick={() => setAiThinkingEnabled(!aiThinkingEnabled)}
            className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
              aiThinkingEnabled
                ? "border-app-accent bg-app-accent/15 text-app-accent"
                : "border-app-border bg-app-bg text-app-text-secondary"
            }`}
          >
            Thinking {aiThinkingEnabled ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={() => setAiInferBlockTypesEnabled(!aiInferBlockTypesEnabled)}
            className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
              aiInferBlockTypesEnabled
                ? "border-app-accent bg-app-accent/15 text-app-accent"
                : "border-app-border bg-app-bg text-app-text-secondary"
            }`}
          >
            Balões {aiInferBlockTypesEnabled ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={() => setAiSecondPassEnabled(!aiSecondPassEnabled)}
            className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
              aiSecondPassEnabled
                ? "border-app-accent bg-app-accent/15 text-app-accent"
                : "border-app-border bg-app-bg text-app-text-secondary"
            }`}
          >
            2ª Pass. {aiSecondPassEnabled ? "ON" : "OFF"}
          </button>
        </div>
      </section>

      {/* 2. Perfil Editorial */}
      <section className="rounded-2xl border border-app-border bg-app-surface p-4 space-y-3">
        <button
          type="button"
          onClick={() => setShowProfilePanel((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2.5">
            <Sliders size={16} className="text-app-accent" />
            <div>
              <div className="text-sm font-bold text-app-text-primary">
                Perfil de Tradução
              </div>
              <div className="text-[11px] text-app-text-secondary">
                Idioma, mídia, tom de voz e diretrizes da IA
              </div>
            </div>
          </div>
          <span className="rounded-lg border border-app-border bg-app-bg px-2.5 py-1 text-[11px] font-semibold text-app-accent">
            {showProfilePanel ? "Ocultar" : "Abrir"}
          </span>
        </button>

        {showProfilePanel && (
          <div className="border-t border-app-border pt-3">
            <TranslationProfilePanel compact />
          </div>
        )}
      </section>

      {/* 3. Tema (Kissa Noturno Dark / Paper Light) */}
      <section className="rounded-2xl border border-app-border bg-app-surface p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Palette size={16} className="text-app-accent" />
          <h2 className="text-sm font-bold text-app-text-primary">Aparência</h2>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setTheme("dark-organic")}
            className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors ${
              theme === "dark-organic"
                ? "border-app-accent bg-app-accent/15"
                : "border-app-border bg-app-bg"
            }`}
          >
            <div className="flex w-full items-center justify-between">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#181A22] text-[#E06D3B] border border-[#38364A]">
                <Moon size={14} />
              </div>
              {theme === "dark-organic" && (
                <Check size={14} className="text-app-accent" />
              )}
            </div>
            <div>
              <div className="text-xs font-bold text-app-text-primary">
                Kissa Noturno
              </div>
              <div className="text-[10px] text-app-text-secondary">
                Escuro principal
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTheme("paper-light")}
            className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors ${
              theme === "paper-light"
                ? "border-app-accent bg-app-accent/15"
                : "border-app-border bg-app-bg"
            }`}
          >
            <div className="flex w-full items-center justify-between">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F3EFE3] text-[#1B181D] border border-[#D4CBBA]">
                <Sun size={14} />
              </div>
              {theme === "paper-light" && (
                <Check size={14} className="text-app-accent" />
              )}
            </div>
            <div>
              <div className="text-xs font-bold text-app-text-primary">
                Papel Claro
              </div>
              <div className="text-[10px] text-app-text-secondary">
                Washi diurno
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* 4. Atualizações In-App & Sobre */}
      <section className="rounded-2xl border border-app-border bg-app-surface p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-app-text-primary">
              Atualizações & Versão
            </h2>
            <p className="text-xs text-app-text-secondary">
              MangAI Translator v{appVersion}
            </p>
          </div>
          {availableUpdate && (
            <span className="rounded-md bg-app-accent/15 px-2 py-0.5 text-[10px] font-bold text-app-accent">
              Nova v{availableUpdate.version}
            </span>
          )}
        </div>

        {(updateStatusMessage || updateError) && (
          <div className="rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs text-app-text-secondary">
            {updateError || updateStatusMessage}
          </div>
        )}

        {isInstallingUpdate && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-app-bg">
            <div
              className="h-full bg-app-accent transition-all duration-300"
              style={{ width: `${updateProgressPercent ?? 0}%` }}
            />
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            disabled={isCheckingUpdates || isInstallingUpdate}
            onClick={() => void handleCheckUpdates()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-app-border bg-app-bg py-2.5 text-xs font-semibold text-app-text-primary disabled:opacity-50"
          >
            <RefreshCw
              size={13}
              className={isCheckingUpdates ? "animate-spin text-app-accent" : ""}
            />
            <span>{isCheckingUpdates ? "Verificando..." : "Verificar"}</span>
          </button>

          {availableUpdate && (
            <button
              type="button"
              disabled={isInstallingUpdate}
              onClick={() => {
                onOpenUpdateModal();
                void onInstallUpdate();
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-app-accent py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              <Download size={13} />
              <span>Atualizar</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-app-border pt-3">
          <button
            type="button"
            onClick={() => void openUrl(GITHUB_URL).catch(console.error)}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-app-border bg-app-bg py-2 text-xs font-semibold text-app-text-secondary"
          >
            <Github size={13} />
            <span>GitHub</span>
          </button>
          <button
            type="button"
            onClick={() => void openUrl(SUPPORT_URL).catch(console.error)}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-app-accent/40 bg-app-accent/10 py-2 text-xs font-semibold text-app-accent"
          >
            <Heart size={13} />
            <span>Apoiar</span>
          </button>
        </div>
      </section>

      {/* 5. Dados & Limpeza */}
      <section className="rounded-2xl border border-app-border bg-app-surface p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Database size={16} className="text-app-accent" />
          <h2 className="text-sm font-bold text-app-text-primary">
            Dados Locais & Cofre
          </h2>
        </div>

        <p className="text-xs leading-relaxed text-app-text-secondary">
          {isAndroid
            ? "Suas chaves e sessão ChatGPT são criptografadas com AES-256-GCM no armazenamento privado do aplicativo."
            : "Suas chaves ficam protegidas no cofre de credenciais do sistema."}
        </p>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              resetOnboarding();
              setStatusModal({
                isOpen: true,
                title: "Tutorial reativado",
                description: "As dicas iniciais voltarão a aparecer no painel.",
                type: "success",
              });
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-app-border bg-app-bg py-2.5 text-xs font-semibold text-app-text-primary"
          >
            <RotateCcw size={13} />
            <span>Reativar Tutorial</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmWipe(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 py-2.5 text-xs font-bold text-rose-400"
          >
            <Trash2 size={13} />
            <span>Apagar Todos os Dados</span>
          </button>
        </div>
      </section>

      <ConfirmModal
        isOpen={confirmWipe}
        onClose={() => setConfirmWipe(false)}
        onConfirm={() => {
          void handleWipeAll();
        }}
        title="Apagar todos os dados?"
        description="Esta ação remove todos os projetos, cache de imagens, glossários e chaves de API salvos neste dispositivo."
        confirmText="Apagar Tudo"
        variant="destructive"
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

export default MobileSettings;
