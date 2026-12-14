import React from "react";
import { motion } from "framer-motion";

export type MobileView = "dashboard" | "library" | "editor" | "settings";

interface MobileBottomNavProps {
  activeView: MobileView;
  hasActiveProject: boolean;
  onSelectView: (view: MobileView) => void;
}

/**
 * Keyline-inspired 24x24 unified icons:
 * - Inactive: crisp 2px stroke
 * - Active: two-tone translucent fill plate + bold stroke
 */
const KeylineNavIcon: React.FC<{ id: MobileView; active: boolean }> = ({
  id,
  active,
}) => {
  const plateOpacity = active ? 0.32 : 0;
  const strokeWidth = active ? 2.15 : 1.85;

  switch (id) {
    case "dashboard":
      return (
        <svg viewBox="0 0 24 24" fill="none" className="h-[19px] w-[19px]">
          <path
            d="M4 10.5L12 4L20 10.5V19C20 19.55 19.55 20 19 20H14.5V14.5C14.5 13.95 14.05 13.5 13.5 13.5H10.5C9.95 13.5 9.5 13.95 9.5 14.5V20H5C4.45 20 4 19.55 4 19V10.5Z"
            fill="currentColor"
            fillOpacity={plateOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "library":
      return (
        <svg viewBox="0 0 24 24" fill="none" className="h-[19px] w-[19px]">
          <rect
            x="4"
            y="4.5"
            width="4.5"
            height="15"
            rx="1.2"
            fill="currentColor"
            fillOpacity={plateOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <rect
            x="10.2"
            y="6.5"
            width="4.3"
            height="13"
            rx="1.2"
            fill="currentColor"
            fillOpacity={plateOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <path
            d="M16.4 5.5L20 19.2"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      );
    case "editor":
      return (
        <svg viewBox="0 0 24 24" fill="none" className="h-[19px] w-[19px]">
          <path
            d="M4 6.5C4 5.67 4.67 5 5.5 5H10C11.1 5 12 5.9 12 7V19C12 18.17 11.33 17.5 10.5 17.5H5.5C4.67 17.5 4 16.83 4 16V6.5Z"
            fill="currentColor"
            fillOpacity={plateOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
          <path
            d="M20 6.5C20 5.67 19.33 5 18.5 5H14C12.9 5 12 5.9 12 7V19C12 18.17 12.67 17.5 13.5 17.5H18.5C19.33 17.5 20 16.83 20 16V6.5Z"
            fill="currentColor"
            fillOpacity={plateOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        </svg>
      );
    case "settings":
      return (
        <svg viewBox="0 0 24 24" fill="none" className="h-[19px] w-[19px]">
          <path
            d="M12 8.75A3.25 3.25 0 1 0 12 15.25A3.25 3.25 0 1 0 12 8.75Z"
            fill="currentColor"
            fillOpacity={plateOpacity}
            stroke="currentColor"
            strokeWidth={strokeWidth}
          />
          <path
            d="M19.4 15A1.65 1.65 0 0 0 19.73 16.82L19.79 16.88A2 2 0 1 1 16.96 19.71L16.9 19.65A1.65 1.65 0 0 0 15.08 19.32A1.65 1.65 0 0 0 14.08 20.83V21A2 2 0 1 1 10.08 21V20.91A1.65 1.65 0 0 0 9 19.4A1.65 1.65 0 0 0 7.18 19.73L7.12 19.79A2 2 0 1 1 4.29 16.96L4.35 16.9A1.65 1.65 0 0 0 4.68 15.08A1.65 1.65 0 0 0 3.17 14.08H3A2 2 0 1 1 3 10.08H3.09A1.65 1.65 0 0 0 4.6 9A1.65 1.65 0 0 0 4.27 7.18L4.21 7.12A2 2 0 1 1 7.04 4.29L7.1 4.35A1.65 1.65 0 0 0 8.92 4.68H9A1.65 1.65 0 0 0 10 3.17V3A2 2 0 1 1 14 3V3.09A1.65 1.65 0 0 0 15 4.6A1.65 1.65 0 0 0 16.82 4.27L16.88 4.21A2 2 0 1 1 19.71 7.04L19.65 7.1A1.65 1.65 0 0 0 19.32 8.92V9A1.65 1.65 0 0 0 20.83 10H21A2 2 0 1 1 21 14H20.91A1.65 1.65 0 0 0 19.4 15Z"
            stroke="currentColor"
            strokeWidth={strokeWidth - 0.15}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};

const NAV_ITEMS: Array<{ id: MobileView; label: string }> = [
  { id: "dashboard", label: "Início" },
  { id: "library", label: "Acervo" },
  { id: "editor", label: "Editor" },
  { id: "settings", label: "Ajustes" },
];

const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeView,
  hasActiveProject,
  onSelectView,
}) => {
  return (
    <nav
      aria-label="Navegação mobile"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] pt-2"
    >
      <div className="pointer-events-auto grid w-full max-w-[380px] grid-cols-4 items-center gap-1 rounded-full border border-app-border/80 bg-app-surface/[0.97] p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.45)] backdrop-blur-xl">
        {NAV_ITEMS.map((item) => {
          const isDisabled = item.id === "editor" && !hasActiveProject;
          const isActive = activeView === item.id;

          return (
            <motion.button
              key={item.id}
              type="button"
              disabled={isDisabled}
              whileTap={isDisabled ? undefined : { scale: 0.91 }}
              onClick={() => {
                if (!isDisabled) {
                  onSelectView(item.id);
                }
              }}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex h-12 flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
                isDisabled
                  ? "cursor-not-allowed opacity-30 text-app-text-secondary"
                  : isActive
                    ? "text-white"
                    : "text-app-text-secondary"
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="mobile-nav-pill"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-app-accent shadow-[0_6px_16px_rgb(var(--app-accent)/0.38)]"
                />
              )}
              <motion.span
                animate={isActive ? { scale: 1.06, y: -0.5 } : { scale: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 24 }}
                className="relative z-10"
              >
                <KeylineNavIcon id={item.id} active={isActive} />
              </motion.span>
              <span className="relative z-10 text-[10px] font-bold tracking-tight leading-none">
                {item.label}
              </span>
            </motion.button>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileBottomNav;
