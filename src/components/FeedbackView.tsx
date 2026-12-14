import React, { useMemo, useState } from "react";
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

interface FeedbackViewProps {
  onBack?: () => void;
}

const CATEGORIES: Array<{
  id: FeedbackCategory;
  kanji: string;
  label: string;
  hint: string;
  titlePlaceholder: string;
  messagePlaceholder: string;
  icon: typeof Bug;
  accentClass: string;
}> = [
  {
    id: "bug",
    kanji: "虫",
    label: "Relatar Bug",
    hint: "Algo travou, fechou ou saiu errado",
    titlePlaceholder: "Ex: Erro ao importar arquivo .cbz com nomes em japonês",
    messagePlaceholder:
      "Conte o que você tentou fazer e o que aconteceu na tela. Se souber como repetir o problema, melhor ainda.",
    icon: Bug,
    accentClass: "border-rose-500/70 bg-rose-500/10 text-rose-400",
  },
  {
    id: "suggestion",
    kanji: "案",
    label: "Sugerir Ideia",
    hint: "Função nova ou melhoria que faria diferença",
    titlePlaceholder: "Ex: Atalho pra copiar todos os balões da página de uma vez",
    messagePlaceholder:
      "Como essa ideia ajudaria no seu dia a dia traduzindo ou lendo mangá?",
    icon: Lightbulb,
    accentClass: "border-amber-500/70 bg-amber-500/10 text-amber-400",
  },
  {
    id: "praise",
    kanji: "声",
    label: "Mandar um Salve",
    hint: "Conta o que tá curtindo ou o que melhorar",
    titlePlaceholder: "Ex: O modo ULTRA salvou minha vida no capítulo de 60 páginas",
    messagePlaceholder:
      "Manda teu feedback sincero — ajuda demais a saber o que tá funcionando bem.",
    icon: Heart,
    accentClass: "border-emerald-500/70 bg-emerald-500/10 text-emerald-400",
  },
];

const FeedbackView: React.FC<FeedbackViewProps> = () => {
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

  const selectedCategory =
    CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];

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
      platform: "Windows (Desktop)",
      engine: providerLabel,
      model: modelLabel,
    };
  }, [
    chatGptModel,
    geminiModel,
    ollamaModel,
    openAiCompatibleModel,
    openAiCompatibleProvider,
    translationEngine,
  ]);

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

  const handleOpenGitHubFallback = () => {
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
    <div className="h-full overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Editorial Header */}
        <header className="relative overflow-hidden rounded-2xl border-2 border-app-border bg-app-card p-6 shadow-ink-lg">
          <div className="pointer-events-none absolute left-2 top-2 select-none font-pixel text-xs text-app-border">
            ┌
          </div>
          <div className="pointer-events-none absolute right-2 top-2 select-none font-pixel text-xs text-app-border">
            ┐
          </div>
          <div className="pointer-events-none absolute bottom-2 left-2 select-none font-pixel text-xs text-app-border">
            └
          </div>
          <div className="pointer-events-none absolute bottom-2 right-2 select-none font-pixel text-xs text-app-border">
            ┘
          </div>
          <div className="halftone pointer-events-none absolute inset-0 opacity-[0.04]" />

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="inline-grid h-14 w-14 shrink-0 -rotate-2 select-none place-items-center border-2 border-app-text-primary bg-app-accent font-brush text-3xl font-black text-white shadow-hanko">
                声
              </div>
              <div>
                <span className="block font-pixel text-[10px] font-bold uppercase tracking-[0.18em] text-app-accent">
                  CANAL DIRETO · SEM LOGIN
                </span>
                <h1 className="mt-0.5 font-display text-3xl uppercase tracking-wider text-app-text-primary">
                  Feedback & Relato de Bugs
                </h1>
                <p className="mt-1 text-xs text-app-text-secondary">
                  Mande bugs, ideias ou sugestões direto daqui — cai organizado no GitHub do projeto sem você precisar criar conta.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenGitHubFallback}
              className="inline-flex items-center gap-1.5 rounded-xl border-2 border-app-border bg-app-surface px-3.5 py-2 text-xs font-semibold text-app-text-secondary transition-colors hover:border-app-accent hover:text-app-text-primary"
            >
              <span>Abrir no GitHub</span>
              <ExternalLink size={13} />
            </button>
          </div>
        </header>

        {/* Success Card */}
        {sentResult ? (
          <div className="rounded-2xl border-2 border-emerald-500/60 bg-app-card p-8 text-center shadow-ink-lg space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 border-2 border-emerald-500/40">
              <CheckCircle2 size={28} />
            </div>
            <div>
              <h2 className="font-display text-2xl uppercase tracking-wider text-app-text-primary">
                Feedback enviado!
              </h2>
              <p className="mt-1.5 text-sm text-app-text-secondary">
                Valeu por ajudar a melhorar o MangAI Translator.
                {sentResult.issueNumber
                  ? ` Registrado como Issue #${sentResult.issueNumber}.`
                  : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {sentResult.issueUrl && (
                <button
                  type="button"
                  onClick={() => void openUrl(sentResult.issueUrl!).catch(console.error)}
                  className="inline-flex items-center gap-1.5 rounded-xl border-2 border-app-border bg-app-surface px-4 py-2.5 text-xs font-bold text-app-text-primary hover:border-app-accent"
                >
                  <span>Acompanhar no GitHub</span>
                  <ExternalLink size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSentResult(null)}
                className="inline-flex items-center gap-1.5 rounded-xl border-2 border-app-text-primary bg-app-accent px-5 py-2.5 font-display text-xs uppercase tracking-wider text-white shadow-ink"
              >
                Enviar outro feedback
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
            {/* Category Picker */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {CATEGORIES.map((item) => {
                const Icon = item.icon;
                const active = category === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCategory(item.id)}
                    className={`flex items-start gap-3 rounded-2xl border-2 p-4 text-left transition-all ${
                      active
                        ? "-translate-y-0.5 border-app-accent bg-app-card shadow-hanko"
                        : "border-app-border bg-app-surface/80 hover:border-app-text-secondary/60"
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                        active
                          ? "border-app-accent bg-app-accent text-white"
                          : "border-app-border bg-app-bg text-app-text-secondary"
                      }`}
                    >
                      <Icon size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display text-sm uppercase tracking-wider text-app-text-primary">
                        {item.label}
                      </div>
                      <p className="mt-0.5 text-xs text-app-text-secondary">
                        {item.hint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Form Card */}
            <div className="rounded-2xl border-2 border-app-border bg-app-card p-6 shadow-ink space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-app-text-secondary">
                  Resumo
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={selectedCategory.titlePlaceholder}
                  required
                  className="w-full rounded-xl border-2 border-app-border bg-app-surface px-4 py-2.5 text-sm text-app-text-primary outline-none placeholder:text-app-text-secondary/45 focus:border-app-accent"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold uppercase tracking-wider text-app-text-secondary">
                    Detalhes
                  </label>
                  <span className="font-mono text-[11px] text-app-text-secondary">
                    {message.length} / 4000
                  </span>
                </div>
                <textarea
                  rows={5}
                  maxLength={4000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={selectedCategory.messagePlaceholder}
                  required
                  className="w-full resize-y rounded-xl border-2 border-app-border bg-app-surface px-4 py-3 text-sm leading-relaxed text-app-text-primary outline-none placeholder:text-app-text-secondary/45 focus:border-app-accent"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-app-text-secondary">
                  Seu @ ou contato (opcional)
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="Ex: @seu_youtube ou Discord (caso queira retorno)"
                  className="w-full rounded-xl border-2 border-app-border bg-app-surface px-4 py-2.5 text-sm text-app-text-primary outline-none placeholder:text-app-text-secondary/45 focus:border-app-accent"
                />
              </div>

              {/* Transparent Opt-In System Info Box */}
              <div className="rounded-xl border border-app-border bg-app-surface/75 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck size={16} className="shrink-0 text-emerald-400" />
                    <div>
                      <div className="text-xs font-bold text-app-text-primary">
                        Incluir dados básicos do app (ajuda a achar o bug)
                      </div>
                      <div className="text-[11px] text-app-text-secondary">
                        Nenhuma chave de API, imagem ou texto de mangá é enviado.
                      </div>
                    </div>
                  </div>
                  <Switch
                    checked={includeDiagnostics}
                    onCheckedChange={setIncludeDiagnostics}
                    aria-label="Incluir dados básicos do app"
                  />
                </div>

                {includeDiagnostics && (
                  <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px] text-app-text-secondary">
                    <span className="rounded-md border border-app-border bg-app-bg px-2 py-0.5">
                      {diagnostics.appVersion}
                    </span>
                    <span className="rounded-md border border-app-border bg-app-bg px-2 py-0.5">
                      {diagnostics.platform}
                    </span>
                    <span className="rounded-md border border-app-border bg-app-bg px-2 py-0.5">
                      {diagnostics.engine} · {diagnostics.model}
                    </span>
                  </div>
                )}
              </div>

              {errorMsg && (
                <div className="rounded-xl border-2 border-rose-500/50 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-400">
                  {errorMsg}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                <button
                  type="submit"
                  disabled={isSending}
                  className="inline-flex items-center gap-2 rounded-xl border-2 border-app-text-primary bg-app-accent px-6 py-3 font-display text-sm uppercase tracking-wider text-white shadow-ink transition-transform hover:-translate-y-0.5 disabled:opacity-50"
                >
                  {isSending ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Send size={15} />
                  )}
                  <span>{isSending ? "Enviando..." : "Enviar Feedback"}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default FeedbackView;
