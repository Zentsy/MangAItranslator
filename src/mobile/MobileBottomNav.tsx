import React from "react";
import { FileImage, LayoutGrid, Library, Settings } from "lucide-react";

export type MobileView = "dashboard" | "library" | "editor" | "settings";

interface MobileBottomNavProps {
  activeView: MobileView;
  hasActiveProject: boolean;
  onSelectView: (view: MobileView) => void;
}

const NAV_ITEMS: Array<{
  id: MobileView;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: "dashboard", label: "Início", icon: LayoutGrid },
  { id: "library", label: "Acervo", icon: Library },
  { id: "editor", label: "Editor", icon: FileImage },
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
      className="relative z-30 shrink-0 border-t border-app-border bg-app-surface/95 backdrop-blur-md pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div className="grid h-16 grid-cols-4 items-center px-1.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isDisabled = item.id === "editor" && !hasActiveProject;
          const isActive = activeView === item.id;

          return (
            <button
              key={item.id}
              type="button"
              disabled={isDisabled}
              onClick={() => {
                if (!isDisabled) {
                  onSelectView(item.id);
                }
              }}
              aria-current={isActive ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 transition-colors ${
                isDisabled
                  ? "cursor-not-allowed opacity-35 text-app-text-secondary"
                  : isActive
                    ? "text-app-accent"
                    : "text-app-text-secondary active:bg-app-bg/50"
              }`}
            >
              <div
                className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                  isActive ? "bg-app-accent/15 text-app-accent" : ""
                }`}
              >
                <Icon size={18} strokeWidth={isActive ? 2.4 : 1.9} />
              </div>
              <span className="text-[11px] font-semibold tracking-tight leading-none">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileBottomNav;
