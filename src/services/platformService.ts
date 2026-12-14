import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  OPENAI_COMPATIBLE_PROVIDERS,
  type OpenAiCompatibleProviderOption,
} from "@/config/openAiCompatibleProviders";
import type { TranslationEngine } from "@/store/useMangaStore";

export interface RuntimePlatformInfo {
  os: "windows" | "macos" | "linux" | "android" | "ios" | string;
  isAndroid: boolean;
  isMobile: boolean;
}

export const MOBILE_BREAKPOINT_PX = 768;

const CLOUD_ENGINES: TranslationEngine[] = ["gemini", "chatgpt", "openaiCompatible"];
const DESKTOP_ENGINES: TranslationEngine[] = [
  "gemini",
  "chatgpt",
  "ollama",
  "openaiCompatible",
];

let cachedPlatformPromise: Promise<RuntimePlatformInfo> | null = null;
let lastKnownPlatform: RuntimePlatformInfo | null = null;

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" &&
  ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);

const getQueryPlatformOverride = (): "android" | "desktop" | null => {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const param = new URLSearchParams(window.location.search).get("platform");
    if (param === "android") return "android";
    if (param === "desktop") return "desktop";
  } catch {
    // Ignore malformed search params
  }

  return null;
};

const detectBrowserFallbackPlatform = (): RuntimePlatformInfo => {
  const override = getQueryPlatformOverride();
  if (override === "android") {
    return { os: "android", isAndroid: true, isMobile: true };
  }
  if (override === "desktop") {
    return { os: "windows", isAndroid: false, isMobile: false };
  }

  if (typeof navigator !== "undefined" && /android/i.test(navigator.userAgent)) {
    return { os: "android", isAndroid: true, isMobile: true };
  }

  return { os: "windows", isAndroid: false, isMobile: false };
};

export const getCachedRuntimePlatform = (): RuntimePlatformInfo =>
  lastKnownPlatform ?? detectBrowserFallbackPlatform();

export const resetRuntimePlatformCache = () => {
  cachedPlatformPromise = null;
  lastKnownPlatform = null;
};

export const getRuntimePlatform = async (): Promise<RuntimePlatformInfo> => {
  if (cachedPlatformPromise) {
    return cachedPlatformPromise;
  }

  cachedPlatformPromise = (async () => {
    const queryOverride = getQueryPlatformOverride();
    if (queryOverride === "android") {
      const info: RuntimePlatformInfo = { os: "android", isAndroid: true, isMobile: true };
      lastKnownPlatform = info;
      return info;
    }

    if (isTauriRuntime()) {
      try {
        const info = await invoke<RuntimePlatformInfo>("get_runtime_platform");
        lastKnownPlatform = info;
        return info;
      } catch (error) {
        console.warn("Falha ao consultar get_runtime_platform; usando fallback.", error);
      }
    }

    const fallback = detectBrowserFallbackPlatform();
    lastKnownPlatform = fallback;
    return fallback;
  })();

  return cachedPlatformPromise;
};

export const useRuntimePlatform = (): RuntimePlatformInfo => {
  const [platform, setPlatform] = useState<RuntimePlatformInfo>(() =>
    getCachedRuntimePlatform()
  );

  useEffect(() => {
    let active = true;
    void getRuntimePlatform().then((resolved) => {
      if (active) {
        setPlatform(resolved);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return platform;
};

export const useIsMobileLayout = (): boolean => {
  const platform = useRuntimePlatform();
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleResize = () => {
      setViewportWidth(window.innerWidth);
    };

    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return platform.isAndroid || viewportWidth < MOBILE_BREAKPOINT_PX;
};

export const getAvailableTranslationEngines = (
  isAndroid: boolean
): TranslationEngine[] => (isAndroid ? [...CLOUD_ENGINES] : [...DESKTOP_ENGINES]);

export const getAvailableOpenAiCompatibleProviders = (
  isAndroid: boolean
): OpenAiCompatibleProviderOption[] =>
  isAndroid
    ? OPENAI_COMPATIBLE_PROVIDERS.filter((provider) => provider.id !== "lmstudio")
    : OPENAI_COMPATIBLE_PROVIDERS;
