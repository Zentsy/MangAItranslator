import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ChevronDown,
  ChevronRight,
  Coffee,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Github,
  Heart,
  Key,
  LogOut,
  MessageSquarePlus,
  Moon,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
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
  onOpenFeedback?: () => void;
}

const GITHUB_URL = "https://github.com/Zentsy/MangAItranslator";
const SUPPORT_URL = "https://ko-fi.com/zentsy";
const YOUTUBE_URL = "https://www.youtube.com/@zentsy";

const SHORT_LANG: Record<string, string> = {
  auto: "AUTO",
  ja: "JP",
  en: "EN",
  ko: "KO",
  zh: "ZH",
  "pt-BR": "PT-BR",
  es: "ES",
  fr: "FR",
};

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
  onOpenFeedback,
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
    translationProfile,
    resetOnboarding,
    clearStore,
  } = useMangaStore();

  const { theme, setTheme } = useTheme();
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [showProfilePanel, setShowProfilePanel] = useState(false);
  const [showKey, setShowKey] = useState(false);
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

  const profileSummary = useMemo(() => {
    const src =
      SHORT_LANG[translationProfile.sourceLanguage] ??
      translationProfile.sourceLanguage.toUpperCase();
    const tgt =
      SHORT_LANG[translationProfile.targetLanguage] ??
      translationProfile.targetLanguage.toUpperCase();
    return `${src} → ${tgt}`;
  }, [translationProfile.sourceLanguage, translationProfile.targetLanguage]);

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
        description: "Capítulos, imagens em cache e chaves locais foram apagados.",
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
            ? "Sem nova versão ainda"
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

  const activeOpenAiKey =
    selectedOpenAiProvider.id === "openrouter"
      ? openRouterApiKey
      : selectedOpenAiProvider.id === "groq"
        ? groqApiKey
        : customApiKey;

  const activeProviderReady =
    translationEngine === "gemini"
      ? Boolean(apiKey.trim())
      : translationEngine === "chatgpt"
        ? chatGptSession.status === "connected" && Boolean(chatGptSession.sharing)
        : translationEngine === "ollama"
          ? true
          : !selectedOpenAiProvider.requiresApiKey || Boolean(activeOpenAiKey.trim());

  return (
    <div className="flex-1 overflow-y-auto px-4 pt-3.5 pb-28 space-y-6">
      {/* Header */}
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold tracking-tight text-app-text-primary">
          Ajustes
        </h1>
        <span className="rounded-full border border-app-border/75 bg-app-surface px-2.5 py-0.5 font-mono text-[11px] font-semibold text-app-text-secondary">
          v{appVersion}
        </span>
      </header>

      {/* 1. Motor de IA */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-app-text-secondary">
            Motor de IA
          </h2>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
              activeProviderReady
                ? "bg-app-success/15 text-app-success"
                : "bg-app-accent/15 text-app-accent"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                activeProviderReady ? "bg-app-success" : "bg-app-accent"
              }`}
            />
            {activeProviderReady ? "Pronto para traduzir" : "Falta configurar"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {allowedEngines.includes("gemini") && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => setTranslationEngine("gemini")}
              className={`relative flex items-center justify-between gap-2 rounded-2xl border p-3 text-left transition-colors ${
                translationEngine === "gemini"
                  ? "border-app-accent bg-app-accent/12 text-app-text-primary shadow-sm"
                  : "border-app-border/75 bg-app-surface text-app-text-secondary"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-app-bg">
                  <GeminiLogo className="h-4 w-4" />
                </span>
                <span className="truncate text-xs font-bold">Gemini</span>
              </div>
              {translationEngine === "gemini" && (
                <span className="h-2 w-2 shrink-0 rounded-full bg-app-accent shadow-[0_0_8px_rgb(var(--app-accent))]" />
              )}
            </motion.button>
          )}

          {allowedEngines.includes("chatgpt") && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => setTranslationEngine("chatgpt")}
              className={`relative flex items-center justify-between gap-2 rounded-2xl border p-3 text-left transition-colors ${
                translationEngine === "chatgpt"
                  ? "border-app-accent bg-app-accent/12 text-app-text-primary shadow-sm"
                  : "border-app-border/75 bg-app-surface text-app-text-secondary"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-app-bg">
                  <ChatGptLogo className="h-4 w-4 text-app-success" />
                </span>
                <span className="truncate text-xs font-bold">ChatGPT</span>
              </div>
              {translationEngine === "chatgpt" && (
                <span className="h-2 w-2 shrink-0 rounded-full bg-app-accent shadow-[0_0_8px_rgb(var(--app-accent))]" />
              )}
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
                  className={`relative flex items-center justify-between gap-2 rounded-2xl border p-3 text-left transition-colors ${
                    selected
                      ? "border-app-accent bg-app-accent/12 text-app-text-primary shadow-sm"
                      : "border-app-border/75 bg-app-surface text-app-text-secondary"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-app-bg">
                      {getProviderLogo(provider.id, "h-4 w-4 text-app-accent")}
                    </span>
                    <span className="truncate text-xs font-bold">{provider.label}</span>
                  </div>
                  {selected && (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-app-accent shadow-[0_0_8px_rgb(var(--app-accent))]" />
                  )}
                </motion.button>
              );
            })}

          {!isAndroid && allowedEngines.includes("ollama") && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => setTranslationEngine("ollama")}
              className={`relative flex items-center justify-between gap-2 rounded-2xl border p-3 text-left transition-colors ${
                translationEngine === "ollama"
                  ? "border-app-accent bg-app-accent/12 text-app-text-primary shadow-sm"
                  : "border-app-border/75 bg-app-surface text-app-text-secondary"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-app-bg">
                  <OllamaLogo className="h-4 w-4" />
                </span>
                <span className="truncate text-xs font-bold">Ollama</span>
              </div>
              {translationEngine === "ollama" && (
                <span className="h-2 w-2 shrink-0 rounded-full bg-app-accent shadow-[0_0_8px_rgb(var(--app-accent))]" />
              )}
            </motion.button>
          )}
        </div>

        {/* Active Provider Config Card */}
        <div className="space-y-3 rounded-2xl border border-app-border/75 bg-app-surface p-3.5 shadow-sm">
          {translationEngine === "gemini" && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 rounded-xl border border-app-border/80 bg-app-bg px-3 py-2.5 focus-within:border-app-accent">
                <Key size={14} className="shrink-0 text-app-accent" />
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Cole sua Gemini API Key"
                  className="w-full bg-transparent text-xs text-app-text-primary outline-none placeholder:text-app-text-secondary/55"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? "Ocultar chave" : "Mostrar chave"}
                  className="text-app-text-secondary"
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>

              <select
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                aria-label="Modelo Gemini"
                className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3 py-2.5 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
              >
                {GEMINI_MODEL_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {translationEngine === "chatgpt" && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-app-text-primary">
                  {chatGptSession.status === "connected"
                    ? chatGptSession.identity?.email ||
                      chatGptSession.identity?.name ||
                      "Conta conectada"
                    : "Conta desconectada"}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    chatGptSession.status === "connected" && chatGptSession.sharing
                      ? "bg-app-success/15 text-app-success"
                      : "bg-app-bg text-app-text-secondary"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      chatGptSession.status === "connected" && chatGptSession.sharing
                        ? "bg-app-success"
                        : "bg-app-text-secondary"
                    }`}
                  />
                  {chatGptSession.status === "connected" ? "Ativa" : "Offline"}
                </span>
              </div>

              {chatGptSession.status !== "connected" ? (
                isChatGptSigningIn ? (
                  <button
                    type="button"
                    onClick={() => void cancelChatGptSignIn()}
                    className="w-full rounded-xl border border-app-border bg-app-bg py-2.5 text-xs font-semibold text-app-text-secondary"
                  >
                    Cancelar autorização...
                  </button>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => void handleChatGptSignIn()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-app-accent py-2.5 text-xs font-bold text-white"
                  >
                    <ChatGptLogo className="h-4 w-4" />
                    <span>Continuar com ChatGPT</span>
                  </motion.button>
                )
              ) : (
                <div className="space-y-2">
                  {chatGptModels.length > 0 && (
                    <select
                      value={chatGptModel || chatGptModels[0]?.slug || ""}
                      onChange={(e) => setChatGptModel(e.target.value)}
                      aria-label="Modelo ChatGPT"
                      className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3 py-2.5 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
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
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-500"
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
            <div className="space-y-2.5">
              {selectedOpenAiProvider.requiresApiKey && (
                <div className="flex items-center gap-2 rounded-xl border border-app-border/80 bg-app-bg px-3 py-2.5 focus-within:border-app-accent">
                  <Key size={14} className="shrink-0 text-app-accent" />
                  <input
                    type={showKey ? "text" : "password"}
                    value={activeOpenAiKey}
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
                    className="w-full bg-transparent text-xs text-app-text-primary outline-none placeholder:text-app-text-secondary/55"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={showKey ? "Ocultar chave" : "Mostrar chave"}
                    className="text-app-text-secondary"
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              )}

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
                aria-label="Modelo selecionado"
                className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3 py-2.5 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
              >
                {selectedOpenAiProvider.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isAndroid && translationEngine === "ollama" && (
            <select
              value={ollamaModel}
              onChange={(e) => setOllamaModel(e.target.value)}
              aria-label="Modelo Ollama"
              className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3 py-2.5 text-xs font-medium text-app-text-primary outline-none focus:border-app-accent"
            >
              {OLLAMA_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          )}

          {/* AI Flags */}
          <div className="grid grid-cols-3 gap-1.5 pt-0.5">
            {[
              {
                label: "Raciocínio",
                active: aiThinkingEnabled,
                toggle: () => setAiThinkingEnabled(!aiThinkingEnabled),
              },
              {
                label: "Balões",
                active: aiInferBlockTypesEnabled,
                toggle: () => setAiInferBlockTypesEnabled(!aiInferBlockTypesEnabled),
              },
              {
                label: "2ª Passada",
                active: aiSecondPassEnabled,
                toggle: () => setAiSecondPassEnabled(!aiSecondPassEnabled),
              },
            ].map((flag) => (
              <motion.button
                key={flag.label}
                type="button"
                whileTap={{ scale: 0.93 }}
                onClick={flag.toggle}
                className={`flex items-center justify-center gap-1.5 rounded-full border px-2 py-2 text-[11px] font-semibold transition-colors ${
                  flag.active
                    ? "border-app-accent/65 bg-app-accent/15 text-app-text-primary"
                    : "border-app-border/75 bg-app-bg text-app-text-secondary"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-colors ${
                    flag.active ? "bg-app-accent" : "bg-app-text-secondary/45"
                  }`}
                />
                <span>{flag.label}</span>
              </motion.button>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Tradução & Aparência */}
      <section className="space-y-2.5">
        <h2 className="px-0.5 text-xs font-bold uppercase tracking-[0.12em] text-app-text-secondary">
          Tradução & Visual
        </h2>

        <div className="overflow-hidden rounded-2xl border border-app-border/75 bg-app-surface divide-y divide-app-border/60 shadow-sm">
          {/* Perfil de Tradução */}
          <div>
            <button
              type="button"
              onClick={() => setShowProfilePanel((prev) => !prev)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-app-accent/12 text-app-accent">
                  <Sliders size={15} />
                </span>
                <div>
                  <div className="text-sm font-semibold text-app-text-primary">
                    Perfil de Tradução
                  </div>
                  <div className="text-[11px] text-app-text-secondary">
                    Idiomas, tom e estilo dos diálogos
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-app-bg px-2.5 py-0.5 font-mono text-[10px] font-semibold text-app-text-secondary">
                  {profileSummary}
                </span>
                <ChevronDown
                  size={15}
                  className={`text-app-text-secondary transition-transform duration-200 ${
                    showProfilePanel ? "rotate-180" : ""
                  }`}
                />
              </div>
            </button>

            <AnimatePresence initial={false}>
              {showProfilePanel && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div className="border-t border-app-border/60 bg-app-bg/45 px-3.5 py-3">
                    <TranslationProfilePanel compact />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Aparência */}
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div>
              <div className="text-sm font-semibold text-app-text-primary">
                Aparência
              </div>
              <div className="text-[11px] text-app-text-secondary">
                {theme === "dark-organic" ? "Kissa Noturno" : "Papel Claro"}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-full border border-app-border/75 bg-app-bg p-0.5">
              {(
                [
                  { id: "dark-organic" as const, label: "Escuro", icon: Moon },
                  { id: "paper-light" as const, label: "Claro", icon: Sun },
                ]
              ).map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className={`relative flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors ${
                      active ? "text-white" : "text-app-text-secondary"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="settings-theme-pill"
                        transition={{ type: "spring", stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-full bg-app-accent"
                      />
                    )}
                    <Icon size={12} className="relative z-10" />
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Apoie o MangAI & Canal Zentsy (Destaque!) */}
      <section className="space-y-2.5">
        <h2 className="px-0.5 text-xs font-bold uppercase tracking-[0.12em] text-app-text-secondary">
          Comunidade & Apoio
        </h2>

        <div className="relative overflow-hidden rounded-3xl border border-app-accent/35 bg-gradient-to-br from-app-surface via-app-surface to-app-accent/12 p-4 shadow-[0_12px_30px_rgba(0,0,0,0.22)] space-y-3.5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-app-accent/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-app-accent">
                <Heart size={11} className="fill-current" />
                <span>Projeto Gratuito & Indie</span>
              </div>
              <h3 className="text-base font-bold tracking-tight text-app-text-primary">
                Apoie o MangAI e o Zentsy
              </h3>
              <p className="text-xs leading-relaxed text-app-text-secondary">
                Sem anúncios e feito por um dev só. Seu apoio mantém as atualizações vivas no PC e no Android.
              </p>
            </div>
            <div className="flex h-11 w-11 shrink-0 -rotate-3 items-center justify-center rounded-2xl bg-app-accent font-brush text-xl font-black text-white shadow-[0_6px_16px_rgb(var(--app-accent)/0.38)]">
              漫
            </div>
          </div>

          {/* Primary Donation CTA */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => void openUrl(SUPPORT_URL).catch(console.error)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl bg-app-accent px-4 py-3 text-left text-white shadow-[0_8px_20px_rgb(var(--app-accent)/0.34)]"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/18">
                <Coffee size={17} />
              </span>
              <div>
                <div className="text-sm font-bold leading-tight">
                  Pagar um café no Ko-fi
                </div>
                <div className="text-[11px] text-white/85">
                  ko-fi.com/zentsy
                </div>
              </div>
            </div>
            <ExternalLink size={16} className="shrink-0 opacity-90" />
          </motion.button>

          {onOpenFeedback && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onOpenFeedback}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-app-border/80 bg-app-bg/90 px-4 py-2.5 text-left"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-app-accent/15 text-app-accent">
                  <MessageSquarePlus size={16} />
                </span>
                <div>
                  <div className="text-xs font-bold text-app-text-primary">
                    Enviar Feedback ou Bug
                  </div>
                  <div className="text-[10px] text-app-text-secondary">
                    Sem login · cai direto no projeto
                  </div>
                </div>
              </div>
              <ChevronRight size={15} className="shrink-0 text-app-text-secondary" />
            </motion.button>
          )}

          {/* YouTube Channel Zentsy + GitHub */}
          <div className="grid grid-cols-2 gap-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => void openUrl(YOUTUBE_URL).catch(console.error)}
              className="flex items-center gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-left"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-500 text-white">
                <PlayCircle size={17} />
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-app-text-primary">
                  Canal Zentsy
                </div>
                <div className="truncate text-[10px] text-app-text-secondary">
                  @zentsy
                </div>
              </div>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => void openUrl(GITHUB_URL).catch(console.error)}
              className="flex items-center gap-2.5 rounded-2xl border border-app-border/80 bg-app-bg/85 px-3 py-2.5 text-left"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-app-surface text-app-text-primary">
                <Github size={16} />
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-app-text-primary">
                  GitHub
                </div>
                <div className="truncate text-[10px] text-app-text-secondary">
                  Código & Releases
                </div>
              </div>
            </motion.button>
          </div>
        </div>
      </section>

      {/* 4. App & Dados */}
      <section className="space-y-2.5">
        <h2 className="px-0.5 text-xs font-bold uppercase tracking-[0.12em] text-app-text-secondary">
          App & Armazenamento
        </h2>

        <div className="overflow-hidden rounded-2xl border border-app-border/75 bg-app-surface divide-y divide-app-border/60 shadow-sm">
          {/* Atualizações */}
          <div className="px-4 py-3.5 space-y-2.5">
            <button
              type="button"
              disabled={isCheckingUpdates || isInstallingUpdate}
              onClick={() => {
                if (availableUpdate) {
                  onOpenUpdateModal();
                  void onInstallUpdate();
                } else {
                  void handleCheckUpdates();
                }
              }}
              className="flex w-full items-center justify-between gap-3 text-left disabled:opacity-60"
            >
              <div className="flex items-center gap-2.5">
                {availableUpdate ? (
                  <Download size={15} className="text-app-accent" />
                ) : (
                  <RefreshCw
                    size={15}
                    className={
                      isCheckingUpdates
                        ? "animate-spin text-app-accent"
                        : "text-app-success"
                    }
                  />
                )}
                <span className="text-sm font-semibold text-app-text-primary">
                  Atualizações
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                    availableUpdate
                      ? "bg-app-accent/15 text-app-accent"
                      : "bg-app-success/15 text-app-success"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      availableUpdate ? "bg-app-accent" : "bg-app-success"
                    }`}
                  />
                  {availableUpdate
                    ? `Nova v${availableUpdate.version}`
                    : isCheckingUpdates
                      ? "Verificando"
                      : `v${appVersion}`}
                </span>
                <ChevronRight size={15} className="text-app-text-secondary" />
              </div>
            </button>

            {(updateStatusMessage || updateError) && (
              <div className="rounded-xl bg-app-bg px-3 py-2 text-[11px] text-app-text-secondary">
                {updateError || updateStatusMessage}
              </div>
            )}

            {isInstallingUpdate && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-app-bg">
                <motion.div
                  animate={{ width: `${updateProgressPercent ?? 0}%` }}
                  className="h-full rounded-full bg-app-accent"
                />
              </div>
            )}
          </div>

          {/* Reativar Tutorial */}
          <button
            type="button"
            onClick={() => {
              resetOnboarding();
              setStatusModal({
                isOpen: true,
                title: "Tutorial reativado",
                description: "As dicas iniciais voltarão a aparecer.",
                type: "success",
              });
            }}
            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <RotateCcw size={15} className="text-app-text-secondary" />
              <span className="text-sm font-semibold text-app-text-primary">
                Reativar dicas iniciais
              </span>
            </div>
            <ChevronRight size={15} className="text-app-text-secondary" />
          </button>

          {/* Privacidade local */}
          <div className="flex items-center gap-2.5 px-4 py-3 text-xs text-app-text-secondary">
            <ShieldCheck size={15} className="shrink-0 text-app-success" />
            <span>Suas chaves e capítulos ficam salvos só neste aparelho.</span>
          </div>

          {/* Limpar dados */}
          <button
            type="button"
            onClick={() => setConfirmWipe(true)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5 text-rose-500">
              <Trash2 size={15} />
              <span className="text-sm font-semibold">Apagar todos os dados</span>
            </div>
            <ChevronRight size={15} className="text-rose-500/75" />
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
        description="Remove todos os capítulos, imagens salvas, glossários e chaves deste aparelho."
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
