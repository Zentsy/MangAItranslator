import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface AppSplashIntroProps {
  durationMs?: number;
}

const AppSplashIntro: React.FC<AppSplashIntroProps> = ({ durationMs = 1050 }) => {
  const prefersReducedMotion = useReducedMotion();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const delay = prefersReducedMotion ? 260 : durationMs;
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [durationMs, prefersReducedMotion]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="mangai-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.03 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-app-bg px-6 select-none"
          aria-hidden="true"
        >
          {/* Ambient radial glow */}
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.55, ease: "easeOut" }}
            className="pointer-events-none absolute h-64 w-64 rounded-full bg-app-accent/14 blur-3xl"
          />

          {/* Animated Logo Mark */}
          <div className="relative flex flex-col items-center">
            <motion.div
              initial={{ scale: 0.78, rotate: -6, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 320, damping: 22 }}
              className="relative flex h-24 w-24 items-center justify-center rounded-[28px] border border-app-border/80 bg-app-surface shadow-[0_18px_46px_rgba(0,0,0,0.42)]"
            >
              {/* Animated SVG G-Pen Nib */}
              <svg
                viewBox="0 0 64 64"
                fill="none"
                className="h-14 w-14"
                xmlns="http://www.w3.org/2000/svg"
              >
                {/* Soft two-tone backdrop plate */}
                <motion.path
                  d="M32 10L46 32L39 50H25L18 32L32 10Z"
                  fill="rgb(var(--app-accent) / 0.18)"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: 0.18, duration: 0.3 }}
                />
                {/* Outer nib keyline stroke */}
                <motion.path
                  d="M32 10L46 32L39 50H25L18 32L32 10Z"
                  stroke="rgb(var(--app-text-primary))"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                />
                {/* Center ink slit */}
                <motion.path
                  d="M32 10V31"
                  stroke="rgb(var(--app-accent))"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: 0.22, duration: 0.35, ease: "easeOut" }}
                />
                {/* Breather hole */}
                <motion.circle
                  cx="32"
                  cy="34"
                  r="3.2"
                  fill="rgb(var(--app-accent))"
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 0.36, type: "spring", stiffness: 500, damping: 20 }}
                />
                {/* Base collar */}
                <motion.path
                  d="M23 54H41"
                  stroke="rgb(var(--app-accent))"
                  strokeWidth="3"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ delay: 0.34, duration: 0.3 }}
                />
              </svg>

              {/* Hanko Stamp Accent */}
              <motion.span
                initial={{ scale: 0, rotate: -22 }}
                animate={{ scale: 1, rotate: -8 }}
                transition={{ delay: 0.32, type: "spring", stiffness: 460, damping: 20 }}
                className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-lg bg-app-accent font-brush text-sm font-black text-white shadow-[0_6px_16px_rgb(var(--app-accent)/0.45)]"
              >
                漫
              </motion.span>
            </motion.div>

            {/* Wordmark Reveal */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.24, duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 flex flex-col items-center"
            >
              <div className="flex items-baseline gap-1 text-2xl font-extrabold tracking-tight text-app-text-primary">
                <span>Mang</span>
                <span className="text-app-accent">AI</span>
              </div>
              <span className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.26em] text-app-text-secondary">
                Translator
              </span>
            </motion.div>

            {/* Slim Ink Sweep Loader */}
            <div className="mt-6 h-1 w-28 overflow-hidden rounded-full bg-app-surface">
              <motion.div
                initial={{ x: "-100%" }}
                animate={{ x: "0%" }}
                transition={{ duration: 0.78, ease: [0.22, 1, 0.36, 1] }}
                className="h-full w-full rounded-full bg-app-accent"
              />
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default AppSplashIntro;
