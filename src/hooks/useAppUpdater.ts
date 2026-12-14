import { useCallback, useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { APP_VERSION } from "@/config/version";
import { getRuntimePlatform, isTauriRuntime } from "@/services/platformService";

const UPDATE_CHECK_TIMEOUT_MS = 15_000;
const UPDATE_DOWNLOAD_TIMEOUT_MS = 15 * 60_000;

export interface AvailableUpdateInfo {
  currentVersion: string;
  version: string;
  date?: string;
  body?: string;
}

export interface UpdateCheckResult {
  status: "available" | "none" | "channel_unavailable" | "error";
  message: string;
  update: AvailableUpdateInfo | null;
}

interface AndroidUpdateCheckPayload {
  available: boolean;
  currentVersion: string;
  version?: string;
  date?: string;
  body?: string;
  downloadUrl?: string;
  assetName?: string;
}

interface AndroidInstallResult {
  launched: boolean;
  permissionRequired: boolean;
  apkPath: string;
}

interface AndroidUpdateProgressEvent {
  stage: "downloading" | "verifying" | "installing";
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
}

const normalizeUpdaterError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (
    lower.includes("404") ||
    lower.includes("not found") ||
    lower.includes("valid release json")
  ) {
    return {
      status: "channel_unavailable",
      message: "O canal de atualizacao ainda nao foi publicado para este app.",
    } as const;
  }

  if (lower.includes("signature")) {
    return {
      status: "error",
      message: "A atualizacao encontrada nao passou na validacao de assinatura.",
    } as const;
  }

  if (lower.includes("timeout")) {
    return {
      status: "error",
      message: "A verificacao demorou demais. Tente novamente em alguns instantes.",
    } as const;
  }

  return {
    status: "error",
    message: "Nao foi possivel verificar atualizacoes agora.",
  } as const;
};

const closeUpdateResource = async (update: Update | null) => {
  if (!update) {
    return;
  }

  try {
    await update.close();
  } catch (error) {
    console.warn("Nao foi possivel liberar o recurso do updater:", error);
  }
};

export const useAppUpdater = () => {
  const pendingUpdateRef = useRef<Update | null>(null);
  const androidUpdateRef = useRef<{ downloadUrl: string; version: string } | null>(null);
  const pendingApkPathRef = useRef<string | null>(null);

  const [appVersion, setAppVersion] = useState(APP_VERSION);
  const [availableUpdate, setAvailableUpdate] = useState<AvailableUpdateInfo | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [progressPercent, setProgressPercent] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [androidPermissionRequired, setAndroidPermissionRequired] = useState(false);
  const [pendingApkInstall, setPendingApkInstall] = useState(false);

  const checkForUpdates = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!isTauriRuntime()) {
        return {
          status: "channel_unavailable",
          message: "Verificação automática disponível apenas no aplicativo instalado.",
          update: null,
        } satisfies UpdateCheckResult;
      }

      setIsChecking(true);
      setLastError(null);
      if (!silent) {
        setStatusMessage("Procurando uma nova versao...");
      }

      try {
        const platform = await getRuntimePlatform();

        if (platform.isAndroid) {
          const payload = await invoke<AndroidUpdateCheckPayload>(
            "android_check_for_update"
          );
          setLastCheckedAt(new Date().toISOString());

          if (!payload.available || !payload.version || !payload.downloadUrl) {
            androidUpdateRef.current = null;
            pendingApkPathRef.current = null;
            setPendingApkInstall(false);
            setAndroidPermissionRequired(false);
            setAvailableUpdate(null);

            const result: UpdateCheckResult = {
              status: "none",
              message: "Voce ja esta na versao mais recente.",
              update: null,
            };
            setStatusMessage(result.message);
            return result;
          }

          if (androidUpdateRef.current?.version !== payload.version) {
            pendingApkPathRef.current = null;
            setPendingApkInstall(false);
            setAndroidPermissionRequired(false);
          }

          androidUpdateRef.current = {
            downloadUrl: payload.downloadUrl,
            version: payload.version,
          };

          const nextUpdate: AvailableUpdateInfo = {
            currentVersion: payload.currentVersion || APP_VERSION,
            version: payload.version,
            date: payload.date,
            body: payload.body,
          };

          setAvailableUpdate(nextUpdate);
          const result: UpdateCheckResult = {
            status: "available",
            message: `Nova versao encontrada: ${payload.version}`,
            update: nextUpdate,
          };
          setStatusMessage(result.message);
          return result;
        }

        const update = await check({ timeout: UPDATE_CHECK_TIMEOUT_MS });
        setLastCheckedAt(new Date().toISOString());

        await closeUpdateResource(pendingUpdateRef.current);
        pendingUpdateRef.current = null;

        if (!update) {
          setAvailableUpdate(null);
          const result: UpdateCheckResult = {
            status: "none",
            message: "Voce ja esta na versao mais recente.",
            update: null,
          };
          setStatusMessage(result.message);
          return result;
        }

        pendingUpdateRef.current = update;
        const nextUpdate: AvailableUpdateInfo = {
          currentVersion: update.currentVersion,
          version: update.version,
          date: update.date,
          body: update.body,
        };

        setAvailableUpdate(nextUpdate);
        const result: UpdateCheckResult = {
          status: "available",
          message: `Nova versao encontrada: ${update.version}`,
          update: nextUpdate,
        };
        setStatusMessage(result.message);
        return result;
      } catch (error) {
        const friendlyError = normalizeUpdaterError(error);
        console.warn("Erro ao verificar atualizacoes:", error);
        setLastError(friendlyError.message);
        if (!silent) {
          setStatusMessage(friendlyError.message);
        }
        return {
          status: friendlyError.status,
          message: friendlyError.message,
          update: null,
        } satisfies UpdateCheckResult;
      } finally {
        setIsChecking(false);
      }
    },
    []
  );

  const openAndroidInstallSettings = useCallback(async () => {
    if (!isTauriRuntime()) {
      return;
    }

    try {
      await invoke("android_open_install_permission_settings");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Não foi possível abrir as permissões de instalação.";
      setLastError(message);
      setStatusMessage(message);
    }
  }, []);

  const installUpdate = useCallback(async () => {
    if (isInstalling) {
      return false;
    }

    const platform = await getRuntimePlatform();

    if (platform.isAndroid) {
      if (!pendingApkPathRef.current && !androidUpdateRef.current) {
        return false;
      }

      setIsInstalling(true);
      setLastError(null);
      setAndroidPermissionRequired(false);

      let unlisten: UnlistenFn | null = null;

      try {
        let result: AndroidInstallResult;

        if (pendingApkPathRef.current) {
          setProgressPercent(100);
          setStatusMessage("Abrindo instalador do Android...");
          result = await invoke<AndroidInstallResult>("android_install_apk", {
            apkPath: pendingApkPathRef.current,
          });
        } else if (androidUpdateRef.current) {
          setProgressPercent(0);
          setStatusMessage("Baixando APK da atualização...");

          unlisten = await listen<AndroidUpdateProgressEvent>(
            "android-update-progress",
            (event) => {
              const payload = event.payload;
              if (typeof payload.percent === "number") {
                setProgressPercent(Math.min(100, Math.max(0, Math.round(payload.percent))));
              }
              if (payload.stage === "downloading") {
                setStatusMessage("Baixando APK da atualização...");
              } else if (payload.stage === "verifying") {
                setProgressPercent(100);
                setStatusMessage("Verificando integridade do APK...");
              } else if (payload.stage === "installing") {
                setProgressPercent(100);
                setStatusMessage("Abrindo instalador do Android...");
              }
            }
          );

          result = await invoke<AndroidInstallResult>(
            "android_download_and_install_update",
            {
              downloadUrl: androidUpdateRef.current.downloadUrl,
              version: androidUpdateRef.current.version,
            }
          );
        } else {
          return false;
        }

        if (result.apkPath) {
          pendingApkPathRef.current = result.apkPath;
        }

        if (result.permissionRequired) {
          setAndroidPermissionRequired(true);
          setPendingApkInstall(Boolean(result.apkPath || pendingApkPathRef.current));
          setStatusMessage(
            "Autorize a instalação de apps pelo MangAI Translator nas configurações do Android e toque em Instalar novamente."
          );
          return false;
        }

        if (result.launched) {
          setAndroidPermissionRequired(false);
          setPendingApkInstall(Boolean(result.apkPath || pendingApkPathRef.current));
          setProgressPercent(100);
          setStatusMessage(
            "Instalador do Android aberto. Confirme a atualização na tela do sistema."
          );
          return true;
        }

        setPendingApkInstall(Boolean(result.apkPath));
        setStatusMessage("Não foi possível iniciar o instalador do APK.");
        return false;
      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : "Não foi possível baixar ou instalar o APK agora.";
        setLastError(message);
        setStatusMessage(message);
        return false;
      } finally {
        unlisten?.();
        setIsInstalling(false);
      }
    }

    if (!pendingUpdateRef.current) {
      return false;
    }

    setIsInstalling(true);
    setLastError(null);
    setProgressPercent(0);
    setStatusMessage("Baixando a atualizacao...");

    try {
      let downloaded = 0;
      let contentLength = 0;

      await pendingUpdateRef.current.downloadAndInstall(
        (event) => {
          switch (event.event) {
            case "Started":
              contentLength = event.data.contentLength ?? 0;
              setStatusMessage("Baixando a atualizacao...");
              break;
            case "Progress":
              downloaded += event.data.chunkLength;
              if (contentLength > 0) {
                setProgressPercent(
                  Math.min(100, Math.round((downloaded / contentLength) * 100))
                );
              }
              break;
            case "Finished":
              setProgressPercent(100);
              setStatusMessage("Download concluido. Preparando instalacao...");
              break;
          }
        },
        { timeout: UPDATE_DOWNLOAD_TIMEOUT_MS }
      );

      await closeUpdateResource(pendingUpdateRef.current);
      pendingUpdateRef.current = null;
      setAvailableUpdate(null);
      setStatusMessage("Atualizacao instalada. Reiniciando o app...");

      try {
        await relaunch();
      } catch (error) {
        console.warn("Relaunch nao foi concluido automaticamente:", error);
      }

      return true;
    } catch (error) {
      const friendlyError = normalizeUpdaterError(error);
      setLastError(friendlyError.message);
      setStatusMessage(friendlyError.message);
      return false;
    } finally {
      setIsInstalling(false);
    }
  }, [isInstalling]);

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }

    void getVersion()
      .then((version) => setAppVersion(version))
      .catch((error) => console.warn("Nao foi possivel ler a versao do app:", error));

    void checkForUpdates({ silent: true });

    return () => {
      void closeUpdateResource(pendingUpdateRef.current);
      pendingUpdateRef.current = null;
    };
  }, [checkForUpdates]);

  return {
    appVersion,
    availableUpdate,
    isChecking,
    isInstalling,
    progressPercent,
    statusMessage,
    lastCheckedAt,
    lastError,
    androidPermissionRequired,
    pendingApkInstall,
    openAndroidInstallSettings,
    checkForUpdates,
    installUpdate,
  };
};
