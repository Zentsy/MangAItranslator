import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Bug,
  CheckCircle2,
  ExternalLink,
  Heart,
  Lightbulb,
  Loader2,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { useMangaStore } from "@/store/useMangaStore";
import { APP_VERSION_LABEL } from "@/config/version";
import { getGeminiModelOption } from "@/config/geminiModels";
import { getOllamaModelOption } from "@/config/ollamaModels";
import { getOpenAiCompatibleProvider } from "@/config/openAiCompatibleProviders";
import { Switch } from "@/components/ui/switch";
import {
  buildGitHubIssueFallbackUrl,
  submitFeedback,
  type FeedbackCategory,
} from "@/services/feedbackService";

interface MobileFeedbackSheetProps {
  isOpen: boolean;
  isAndroid: boolean;
  onClose: () => void;
}

const CATEGORIES: Array<{
  id: FeedbackCategory;
  label: string;
  icon: typeof Bug;
  titlePlaceholder: string;
  messagePlaceholder: string;
}> = [
  {
    id: "bug",
    label: "Bug",
    icon: Bug,
    titlePlaceholder: "Ex: Travou ao importar .cbz",
    messagePlaceholder: "O que você tentou fazer e o que deu errado?",
  },
  {
    id: "suggestion",
    label: "Ideia",
    icon: Lightbulb,
    titlePlaceholder: "Ex: Modo leitura vertical",
    messagePlaceholder: "Como essa ideia deixaria o app melhor?",
  },
  {
    id: "praise",
    label: "Salve",
    icon: Heart,
    titlePlaceholder: "Ex: Curti demais a versão Android",
    messagePlaceholder: "Manda seu feedback sincero pro projeto!",
  },
];

const MobileFeedbackSheet: React.FC<MobileFeedbackSheetProps> = ({
  isOpen,
  isAndroid,
  onClose,
}) => {
  const {
    translationEngine,
    geminiModel,
    chatGptModel,
    ollamaModel,
    openAiCompatibleProvider,
    openAiCompatibleModel,
  } = useMangaStore();

  const [category, setCategory] = useState<FeedbackCategory>("bug");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentResult, setSentResult] = useState<{
    issueNumber: number | null;
    issueUrl: string | null;
  } | null>(null);

  const selected = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];

  const diagnostics = useMemo(() => {
    const providerLabel =
      translationEngine === "gemini"
        ? "Gemini"
        : translationEngine === "chatgpt"
          ? "ChatGPT OAuth"
          : translationEngine === "ollama"
            ? "Ollama"
            : getOpenAiCompatibleProvider(openAiCompatibleProvider).label;

    const modelLabel =
      translationEngine === "gemini"
        ? getGeminiModelOption(geminiModel).label
        : translationEngine === "chatgpt"
          ? chatGptModel || "ChatGPT"
          : translationEngine === "ollama"
            ? getOllamaModelOption(ollamaModel).label
            : openAiCompatibleModel;

    return {
      appVersion: APP_VERSION_LABEL,
      platform: isAndroid ? "Android" : "Mobile Web",
      engine: providerLabel,
      model: modelLabel,
    };
  }, [
    chatGptModel,
    geminiModel,
    isAndroid,
    ollamaModel,
    openAiCompatibleModel,
    openAiCompatibleProvider,
    translationEngine,
  ]);

  const handleClose = () => {
    setErrorMsg(null);
    setSentResult(null);
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    setIsSending(true);

    const result = await submitFeedback({
      category,
      title,
      message,
      contact,
      includeDiagnostics,
      diagnostics,
    });

    setIsSending(false);

    if (!result.ok) {
      setErrorMsg(result.error || "Não foi possível enviar agora.");
      return;
    }

    setSentResult({
      issueNumber: result.issueNumber ?? null,
      issueUrl: result.issueUrl ?? null,
    });
    setTitle("");
    setMessage("");
    setContact("");
  };

  const handleOpenGitHub = () => {
    const url = buildGitHubIssueFallbackUrl({
      category,
      title,
      message,
      contact,
      includeDiagnostics,
      diagnostics,
    });
    void openUrl(url).catch(console.error);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Enviar feedback"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 px-3 pb-3 pt-10 backdrop-blur-sm"
        >
          <button
            type="button"
            aria-label="Fechar feedback"
            onClick={handleClose}
            className="absolute inset-0 cursor-default"
          />

          <motion.div
            initial={{ y: 44, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 36, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className="relative z-10 max-h-[86dvh] w-full max-w-[400px] overflow-y-auto rounded-[28px] border border-app-border/80 bg-app-surface p-4 shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
          >
            {/* Header */}
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold tracking-tight text-app-text-primary">
                  Enviar Feedback
                </h2>
                <p className="text-[11px] text-app-text-secondary">
                  Sem login — cai direto no projeto.
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Fechar"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-app-border/75 bg-app-bg text-app-text-secondary"
              >
                <X size={15} />
              </button>
            </div>

            {sentResult ? (
              <div className="space-y-3.5 py-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-app-success/15 text-app-success">
                  <CheckCircle2 size={24} />
                </div>
                <div>
                  <div className="text-base font-extrabold text-app-text-primary">
                    Valeu pelo feedback!
                  </div>
                  <p className="mt-1 text-xs text-app-text-secondary">
                    {sentResult.issueNumber
                      ? `Registrado como Issue #${sentResult.issueNumber}.`
                      : "Sua mensagem foi registrada com sucesso."}
                  </p>
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  {sentResult.issueUrl && (
                    <button
                      type="button"
                      onClick={() => void openUrl(sentResult.issueUrl!).catch(console.error)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-full border border-app-border/80 bg-app-bg py-2.5 text-xs font-bold text-app-text-primary"
                    >
                      <span>Ver no GitHub</span>
                      <ExternalLink size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleClose}
                    className="w-full rounded-full bg-app-accent py-2.5 text-xs font-bold text-white"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                {/* Category Pills */}
                <div className="grid grid-cols-3 gap-1.5 rounded-full border border-app-border/75 bg-app-bg p-1">
                  {CATEGORIES.map((item) => {
                    const Icon = item.icon;
                    const active = category === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCategory(item.id)}
                        className={`flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-bold transition-colors ${
                          active
                            ? "bg-app-accent text-white shadow-sm"
                            : "text-app-text-secondary"
                        }`}
                      >
                        <Icon size={13} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={selected.titlePlaceholder}
                  required
                  className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3.5 py-2.5 text-xs text-app-text-primary outline-none placeholder:text-app-text-secondary/50 focus:border-app-accent"
                />

                <textarea
                  rows={4}
                  maxLength={4000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={selected.messagePlaceholder}
                  required
                  className="w-full resize-none rounded-xl border border-app-border/80 bg-app-bg px-3.5 py-2.5 text-xs leading-relaxed text-app-text-primary outline-none placeholder:text-app-text-secondary/50 focus:border-app-accent"
                />

                <input
                  type="text"
                  maxLength={100}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="Seu @ ou contato (opcional)"
                  className="w-full rounded-xl border border-app-border/80 bg-app-bg px-3.5 py-2 text-xs text-app-text-primary outline-none placeholder:text-app-text-secondary/50 focus:border-app-accent"
                />

                {/* Opt-in diagnostics */}
                <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-app-border/70 bg-app-bg/75 px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <ShieldCheck size={14} className="shrink-0 text-app-success" />
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-bold text-app-text-primary">
                        Enviar versão e motor ativo
                      </div>
                      <div className="truncate font-mono text-[10px] text-app-text-secondary">
                        {diagnostics.appVersion} · {diagnostics.platform} · {diagnostics.engine}
                      </div>
                    </div>
                  </div>
                  <Switch
                    checked={includeDiagnostics}
                    onCheckedChange={setIncludeDiagnostics}
                    aria-label="Enviar versão e motor ativo"
                  />
                </div>

                {errorMsg && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] font-semibold text-rose-500">
                    {errorMsg}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleOpenGitHub}
                    className="inline-flex items-center gap-1 rounded-full border border-app-border/80 bg-app-bg px-3.5 py-2.5 text-[11px] font-bold text-app-text-secondary"
                  >
                    <span>GitHub</span>
                    <ExternalLink size={11} />
                  </button>

                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.96 }}
                    disabled={isSending}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-app-accent py-2.5 text-xs font-bold text-white shadow-[0_6px_18px_rgb(var(--app-accent)/0.38)] disabled:opacity-50"
                  >
                    {isSending ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Send size={13} />
                    )}
                    <span>{isSending ? "Enviando..." : "Enviar"}</span>
                  </motion.button>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default MobileFeedbackSheet;
