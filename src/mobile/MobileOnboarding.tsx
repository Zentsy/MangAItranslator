import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive,
  ArrowRight,
  Check,
  Key,
  Layers,
  Sparkles,
  X,
} from "lucide-react";
import { useMangaStore } from "@/store/useMangaStore";

interface MobileOnboardingProps {
  forceOpen?: boolean;
  onCloseForce?: () => void;
  onGoToSettings: () => void;
}

const STEPS = [
  {
    id: "ai",
    kanji: "鍵",
    badge: "Passo 1 de 4",
    title: "Conecte sua IA em segundos",
    description:
      "Vá em Ajustes e cole uma chave do Gemini (tem plano grátis), OpenRouter, Groq ou entre com sua conta ChatGPT.",
    tip: "Dica: Gemini já lê japonês, coreano e inglês direto dos balões.",
    icon: Key,
    accentGlow: "from-app-accent/30 via-app-accent/10 to-transparent",
  },
  {
    id: "import",
    kanji: "巻",
    badge: "Passo 2 de 4",
    title: "Importe qualquer capítulo",
    description:
      "Na tela inicial, abra várias imagens da galeria, arquivos .CBZ / .ZIP ou um projeto .MANGAI vindo do seu PC.",
    tip: "As páginas entram já organizadas na ordem certinha.",
    icon: Archive,
    accentGlow: "from-amber-500/25 via-app-accent/10 to-transparent",
  },
  {
    id: "read",
    kanji: "読",
    badge: "Passo 3 de 4",
    title: "Deslize, dê zoom e traduza",
    description:
      "Arraste pro lado pra trocar de página, toque no meio pra esconder os menus e use AI Draft ou ULTRA pro capítulo inteiro.",
    tip: "O slider lá embaixo pula direto pra qualquer página com prévia.",
    icon: Sparkles,
    accentGlow: "from-app-accent/30 via-rose-500/10 to-transparent",
  },
  {
    id: "edit",
    kanji: "筆",
    badge: "Passo 4 de 4",
    title: "Revise falas e exporte",
    description:
      "Puxe a aba Blocos pra editar, copiar ou juntar falas. Quando terminar, salve em .TXT, .DOCX ou .MANGAI.",
    tip: "Tudo fica salvo automaticamente no seu celular.",
    icon: Layers,
    accentGlow: "from-app-success/30 via-app-accent/10 to-transparent",
  },
] as const;

const MobileOnboarding: React.FC<MobileOnboardingProps> = ({
  forceOpen = false,
  onCloseForce,
  onGoToSettings,
}) => {
  const {
    hasFinishedOnboarding,
    setHasFinishedOnboarding,
    apiKey,
    openRouterApiKey,
    groqApiKey,
    customApiKey,
    chatGptSession,
  } = useMangaStore();

  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);

  const isOpen = forceOpen || !hasFinishedOnboarding;
  const hasAnyProviderReady = Boolean(
    apiKey.trim() ||
      openRouterApiKey.trim() ||
      groqApiKey.trim() ||
      customApiKey.trim() ||
      chatGptSession.status === "connected"
  );

  const handleDismiss = () => {
    setHasFinishedOnboarding(true);
    setStepIndex(0);
    onCloseForce?.();
  };

  const handleNext = () => {
    if (stepIndex < STEPS.length - 1) {
      setDirection(1);
      setStepIndex((prev) => prev + 1);
    } else {
      handleDismiss();
    }
  };

  const handlePrev = () => {
    if (stepIndex > 0) {
      setDirection(-1);
      setStepIndex((prev) => prev - 1);
    }
  };

  const current = STEPS[stepIndex];
  const Icon = current.icon;
  const isLast = stepIndex === STEPS.length - 1;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Guia rápido do MangAI"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 px-3 pb-4 pt-12 backdrop-blur-sm"
        >
          {/* Tap outside to dismiss */}
          <button
            type="button"
            aria-label="Fechar guia rápido"
            onClick={handleDismiss}
            className="absolute inset-0 cursor-default"
          />

          <motion.div
            initial={{ y: 48, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 36, opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 360, damping: 32 }}
            className="relative z-10 w-full max-w-[390px] overflow-hidden rounded-[28px] border border-app-border/80 bg-app-surface shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
          >
            {/* Inspicado-style Top Soft Radial Glow */}
            <div
              className={`pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b ${current.accentGlow} transition-colors duration-300`}
            />
            <div className="halftone pointer-events-none absolute inset-x-0 top-0 h-32 opacity-[0.07]" />

            {/* Top bar: step badge + close */}
            <div className="relative z-10 flex items-center justify-between px-5 pt-4">
              <span className="rounded-full border border-app-border/75 bg-app-bg/85 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-app-accent backdrop-blur-md">
                {current.badge}
              </span>
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Pular guia"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-app-border/75 bg-app-bg/85 text-app-text-secondary active:scale-90"
              >
                <X size={15} />
              </button>
            </div>

            {/* Animated Step Content */}
            <div className="relative z-10 px-5 pt-4 pb-5">
              <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                <motion.div
                  key={current.id}
                  custom={direction}
                  initial={{ opacity: 0, x: direction * 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -24 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-4"
                >
                  {/* Visual Emblem */}
                  <div className="flex items-center gap-3.5">
                    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-app-accent/35 bg-app-bg shadow-sm">
                      <Icon size={26} className="text-app-accent" strokeWidth={2} />
                      <span className="absolute -right-1.5 -top-1.5 flex h-6 w-6 -rotate-6 items-center justify-center rounded-lg bg-app-accent font-brush text-xs font-black text-white shadow-sm">
                        {current.kanji}
                      </span>
                    </div>
                    <h2 className="text-lg font-extrabold leading-snug tracking-tight text-app-text-primary">
                      {current.title}
                    </h2>
                  </div>

                  <p className="text-sm leading-relaxed text-app-text-secondary">
                    {current.description}
                  </p>

                  <div className="rounded-2xl border border-app-border/70 bg-app-bg/75 px-3.5 py-2.5 text-xs font-medium text-app-text-primary">
                    {current.tip}
                  </div>
                </motion.div>
              </AnimatePresence>

              {/* Step Progress Dots */}
              <div className="mt-5 flex items-center justify-center gap-1.5">
                {STEPS.map((s, idx) => {
                  const active = idx === stepIndex;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={`Ir para passo ${idx + 1}`}
                      onClick={() => {
                        setDirection(idx > stepIndex ? 1 : -1);
                        setStepIndex(idx);
                      }}
                      className={`h-1.5 rounded-full transition-all duration-200 ${
                        active
                          ? "w-6 bg-app-accent"
                          : "w-1.5 bg-app-border"
                      }`}
                    />
                  );
                })}
              </div>

              {/* Footer Actions */}
              <div className="mt-5 flex items-center gap-2">
                {stepIndex > 0 ? (
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="rounded-full border border-app-border/80 bg-app-bg px-4 py-2.5 text-xs font-bold text-app-text-secondary active:scale-95"
                  >
                    Voltar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="rounded-full border border-app-border/80 bg-app-bg px-4 py-2.5 text-xs font-bold text-app-text-secondary active:scale-95"
                  >
                    Pular
                  </button>
                )}

                {isLast && !hasAnyProviderReady ? (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => {
                      handleDismiss();
                      onGoToSettings();
                    }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-app-accent py-2.5 text-xs font-bold text-white shadow-[0_6px_18px_rgb(var(--app-accent)/0.38)]"
                  >
                    <Key size={14} />
                    <span>Configurar IA agora</span>
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={handleNext}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-app-accent py-2.5 text-xs font-bold text-white shadow-[0_6px_18px_rgb(var(--app-accent)/0.38)]"
                  >
                    {isLast ? (
                      <>
                        <Check size={14} />
                        <span>Começar agora</span>
                      </>
                    ) : (
                      <>
                        <span>Próximo</span>
                        <ArrowRight size={14} />
                      </>
                    )}
                  </motion.button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default MobileOnboarding;
