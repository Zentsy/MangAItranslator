import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { exit, onBackButtonPress } from "@tauri-apps/api/app";
import MobileBottomNav, { type MobileView } from "@/mobile/MobileBottomNav";
import MobileDashboard from "@/mobile/MobileDashboard";
import MobileLibrary from "@/mobile/MobileLibrary";
import MobileEditor from "@/mobile/MobileEditor";
import MobileSettings from "@/mobile/MobileSettings";
import ConfirmModal from "@/components/ConfirmModal";
import StatusModal, { type StatusType } from "@/components/StatusModal";
import UpdateModal from "@/components/UpdateModal";
import type { DBProject } from "@/services/dbService";
import type { AvailableUpdateInfo, UpdateCheckResult } from "@/hooks/useAppUpdater";
import { isTauriRuntime } from "@/services/platformService";
import { useMangaStore } from "@/store/useMangaStore";

interface MobileShellProps {
  isAndroid: boolean;
  currentView: MobileView;
  setCurrentView: (view: MobileView) => void;
  recentProjects: DBProject[];
  onRefreshProjects: () => void;
  onOpenProject: (projectId: string) => Promise<void>;
  updater: {
    appVersion: string;
    availableUpdate: AvailableUpdateInfo | null;
    isChecking: boolean;
    isInstalling: boolean;
    progressPercent: number | null;
    statusMessage: string | null;
    lastError: string | null;
    androidPermissionRequired: boolean;
    pendingApkInstall: boolean;
    openAndroidInstallSettings: () => Promise<void>;
    checkForUpdates: (opts?: { silent?: boolean }) => Promise<UpdateCheckResult>;
    installUpdate: () => Promise<boolean>;
  };
  isUpdateModalOpen: boolean;
  setIsUpdateModalOpen: (open: boolean) => void;
  onManualUpdateCheck: () => Promise<UpdateCheckResult>;
}

const MobileShell: React.FC<MobileShellProps> = ({
  isAndroid,
  currentView,
  setCurrentView,
  recentProjects,
  onRefreshProjects,
  onOpenProject,
  updater,
  isUpdateModalOpen,
  setIsUpdateModalOpen,
  onManualUpdateCheck,
}) => {
  const { currentProjectId } = useMangaStore();
  const [isEditorBatchActive, setIsEditorBatchActive] = useState(false);
  const [pendingNavView, setPendingNavView] = useState<MobileView | null>(null);
  const [showExitHint, setShowExitHint] = useState(false);
  const lastBackPressRef = useRef(0);
  const exitHintTimerRef = useRef<number | null>(null);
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

  const currentViewRef = useRef(currentView);
  const isBatchActiveRef = useRef(isEditorBatchActive);
  const pendingNavRef = useRef(pendingNavView);
  const isUpdateOpenRef = useRef(isUpdateModalOpen);
  const statusOpenRef = useRef(statusModal.isOpen);

  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  useEffect(() => {
    isBatchActiveRef.current = isEditorBatchActive;
  }, [isEditorBatchActive]);

  useEffect(() => {
    pendingNavRef.current = pendingNavView;
  }, [pendingNavView]);

  useEffect(() => {
    isUpdateOpenRef.current = isUpdateModalOpen;
  }, [isUpdateModalOpen]);

  useEffect(() => {
    statusOpenRef.current = statusModal.isOpen;
  }, [statusModal.isOpen]);

  useEffect(() => {
    if (!isAndroid || !isTauriRuntime()) {
      return;
    }

    let isDisposed = false;
    let unregister: (() => Promise<void>) | null = null;

    const handleAndroidBack = () => {
      // 1. Fecha modais controlados pelo shell primeiro
      if (pendingNavRef.current !== null) {
        setPendingNavView(null);
        return;
      }
      if (statusOpenRef.current) {
        setStatusModal((prev) => ({ ...prev, isOpen: false }));
        return;
      }
      if (isUpdateOpenRef.current) {
        setIsUpdateModalOpen(false);
        return;
      }

      // 2. Fecha qualquer diálogo aberto (Batch, Export, Glossário, Perfil, etc.)
      const openDialog = document.querySelector('[role="dialog"]');
      if (openDialog) {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
        );
        return;
      }

      // 3. Navegação interna sem matar o app
      const view = currentViewRef.current;
      if (view === "editor") {
        if (isBatchActiveRef.current) {
          setPendingNavView("library");
          return;
        }
        onRefreshProjects();
        setCurrentView("library");
        return;
      }

      if (view === "library" || view === "settings") {
        setCurrentView("dashboard");
        return;
      }

      // 4. Na tela inicial, exige duplo toque para sair
      const now = Date.now();
      if (now - lastBackPressRef.current < 2200) {
        void exit(0).catch(console.error);
        return;
      }

      lastBackPressRef.current = now;
      setShowExitHint(true);
      if (exitHintTimerRef.current !== null) {
        window.clearTimeout(exitHintTimerRef.current);
      }
      exitHintTimerRef.current = window.setTimeout(() => {
        setShowExitHint(false);
      }, 2200);
    };

    void onBackButtonPress(() => {
      handleAndroidBack();
    })
      .then((listener) => {
        if (isDisposed) {
          void listener.unregister().catch(() => undefined);
          return;
        }
        unregister = () => listener.unregister();
      })
      .catch((error) => {
        console.warn("[MobileShell] Falha ao registrar botão Voltar:", error);
      });

    return () => {
      isDisposed = true;
      if (exitHintTimerRef.current !== null) {
        window.clearTimeout(exitHintTimerRef.current);
      }
      if (unregister) {
        void unregister().catch(() => undefined);
      }
    };
  }, [isAndroid, onRefreshProjects, setCurrentView, setIsUpdateModalOpen]);

  const handleSelectView = (targetView: MobileView) => {
    if (targetView === currentView) {
      return;
    }
    if (targetView === "editor" && !currentProjectId) {
      return;
    }
    if (currentView === "editor" && isEditorBatchActive) {
      setPendingNavView(targetView);
      return;
    }
    setCurrentView(targetView);
  };

  return (
    <div className="mobile-shell relative flex h-[100dvh] w-full flex-col overflow-hidden bg-app-bg text-app-text-primary">
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentView}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {currentView === "dashboard" && (
              <MobileDashboard
                isAndroid={isAndroid}
                recentProjects={recentProjects}
                isCheckingUpdates={updater.isChecking}
                hasAvailableUpdate={Boolean(updater.availableUpdate)}
                availableUpdateVersion={updater.availableUpdate?.version}
                onCheckUpdates={() => void onManualUpdateCheck()}
                onOpenProject={onOpenProject}
                onOpenLibrary={() => handleSelectView("library")}
                onOpenSettings={() => handleSelectView("settings")}
                onCreatedAndOpenEditor={() => {
                  onRefreshProjects();
                  setCurrentView("editor");
                }}
              />
            )}

            {currentView === "library" && (
              <MobileLibrary
                onOpenProject={onOpenProject}
                onProjectsChanged={onRefreshProjects}
              />
            )}

            {currentView === "editor" && (
              <MobileEditor
                onBack={() => {
                  setIsEditorBatchActive(false);
                  onRefreshProjects();
                  setCurrentView("library");
                }}
                onOpenSettings={() => {
                  setIsEditorBatchActive(false);
                  setCurrentView("settings");
                }}
                onBatchActiveChange={setIsEditorBatchActive}
              />
            )}

            {currentView === "settings" && (
              <MobileSettings
                isAndroid={isAndroid}
                appVersion={updater.appVersion}
                availableUpdate={updater.availableUpdate}
                isCheckingUpdates={updater.isChecking}
                isInstallingUpdate={updater.isInstalling}
                updateProgressPercent={updater.progressPercent}
                updateStatusMessage={updater.statusMessage}
                updateError={updater.lastError}
                onCheckForUpdates={updater.checkForUpdates}
                onOpenUpdateModal={() => setIsUpdateModalOpen(true)}
                onInstallUpdate={updater.installUpdate}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Double-back exit hint toast */}
      <AnimatePresence>
        {showExitHint && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4"
          >
            <div className="rounded-full border border-app-border/80 bg-app-surface/95 px-4 py-2 text-xs font-semibold text-app-text-primary shadow-xl backdrop-blur-md">
              Toque novamente para sair
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {currentView !== "editor" && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <MobileBottomNav
              activeView={currentView}
              hasActiveProject={Boolean(currentProjectId)}
              onSelectView={handleSelectView}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={pendingNavView !== null}
        onClose={() => setPendingNavView(null)}
        onConfirm={() => {
          const target = pendingNavView;
          setPendingNavView(null);
          setIsEditorBatchActive(false);
          if (target) {
            setCurrentView(target);
          }
        }}
        title="Sair do editor com lote rodando?"
        description="O que já foi traduzido está salvo, mas sair agora interrompe as páginas restantes."
        confirmText="Parar lote e sair"
        variant="destructive"
      />

      <StatusModal
        isOpen={statusModal.isOpen}
        onClose={() => setStatusModal({ ...statusModal, isOpen: false })}
        title={statusModal.title}
        description={statusModal.description}
        type={statusModal.type}
      />

      <UpdateModal
        isOpen={isUpdateModalOpen}
        onClose={() => setIsUpdateModalOpen(false)}
        update={updater.availableUpdate}
        isInstalling={updater.isInstalling}
        progressPercent={updater.progressPercent}
        statusMessage={updater.statusMessage}
        onInstall={updater.installUpdate}
        isAndroid={isAndroid}
        androidPermissionRequired={updater.androidPermissionRequired}
        pendingApkInstall={updater.pendingApkInstall}
        onOpenAndroidInstallSettings={updater.openAndroidInstallSettings}
        errorMessage={updater.lastError}
      />
    </div>
  );
};

export default MobileShell;
