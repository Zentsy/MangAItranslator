import React from "react";
import { motion } from "framer-motion";
import { BookOpen, Home, Library, Settings } from "lucide-react";

export type MobileView = "dashboard" | "library" | "editor" | "settings";

interface MobileBottomNavProps {
  activeView: MobileView;
  hasActiveProject: boolean;
  onSelectView: (view: MobileView) => void;
}

const NAV_ITEMS: Array<{
  id: MobileView;
  label: string;
  icon: typeof Home;
}> = [
  { id: "dashboard", label: "Início", icon: Home },
  { id: "library", label: "Acervo", icon: Library },
  { id: "editor", label: "Editor", icon: BookOpen },
  { id: "settings", label: "Ajustes", icon: Settings },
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
      <div className="pointer-events-auto grid w-full max-w-[380px] grid-cols-4 items-center gap-1 rounded-full border border-app-border/75 bg-app-surface/92 p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.42)] backdrop-blur-xl">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isDisabled = item.id === "editor" && !hasActiveProject;
          const isActive = activeView === item.id;

          return (
            <motion.button
              key={item.id}
              type="button"
              disabled={isDisabled}
              whileTap={isDisabled ? undefined : { scale: 0.92 }}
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
              <Icon
                size={18}
                strokeWidth={isActive ? 2.4 : 1.9}
                className="relative z-10"
              />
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
