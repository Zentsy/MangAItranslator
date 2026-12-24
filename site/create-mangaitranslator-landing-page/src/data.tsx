import { createContext, useContext, useEffect, useState, type ComponentType, type ReactNode } from "react";
import {
  IconImport,
  IconQueue,
  IconGlossary,
  IconMemory,
  IconKeys,
  IconVault,
  IconEditor,
  IconExport,
} from "./icons";

declare const __APP_VERSION__: string;

export const APP_VERSION_RAW =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.5.0";
export const APP_VERSION = `v${APP_VERSION_RAW}`;

export const LINKS = {
  repo: "https://github.com/Zentsy/MangAItranslator",
  latest: "https://github.com/Zentsy/MangAItranslator/releases/latest",
  downloadDirect: `https://github.com/Zentsy/MangAItranslator/releases/download/${APP_VERSION}/MangAI.Translator_${APP_VERSION_RAW}_x64-setup.exe`,
  androidDownloadDirect: `https://github.com/Zentsy/MangAItranslator/releases/download/${APP_VERSION}/MangAI-Translator-android-arm64-v8a.apk`,
  currentRelease: `https://github.com/Zentsy/MangAItranslator/releases/tag/${APP_VERSION}`,
  v045: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.4.5",
  v042: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.4.2",
  v041: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.4.1",
  v040: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.4.0",
  v030: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.3.5",
  issues: "https://github.com/Zentsy/MangAItranslator/issues",
  license: "https://github.com/Zentsy/MangAItranslator/blob/master/LICENSE",
  kofi: "https://ko-fi.com/zentsy",
};

export type DownloadInfo = {
  downloadUrl: string;
  androidDownloadUrl: string;
  version: string;
};

export const DownloadContext = createContext<DownloadInfo>({
  downloadUrl: LINKS.downloadDirect,
  androidDownloadUrl: LINKS.androidDownloadDirect,
  version: APP_VERSION,
});

export function DownloadProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<DownloadInfo>({
    downloadUrl: LINKS.downloadDirect,
    androidDownloadUrl: LINKS.androidDownloadDirect,
    version: APP_VERSION,
  });

  useEffect(() => {
    fetch("https://api.github.com/repos/Zentsy/MangAItranslator/releases/latest")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        const exe = data.assets?.find(
          (a: { name?: string; browser_download_url?: string }) =>
            typeof a.name === "string" && a.name.endsWith(".exe") && !a.name.endsWith(".sig")
        );
        const apk = data.assets?.find(
          (a: { name?: string; browser_download_url?: string }) =>
            typeof a.name === "string" && a.name.endsWith(".apk")
        );
        setInfo((prev) => ({
          downloadUrl: exe?.browser_download_url || prev.downloadUrl,
          androidDownloadUrl: apk?.browser_download_url || prev.androidDownloadUrl,
          version: data.tag_name || prev.version,
        }));
      })
      .catch(() => {});
  }, []);

  return <DownloadContext.Provider value={info}>{children}</DownloadContext.Provider>;
}

export function useDownloadInfo() {
  return useContext(DownloadContext);
}

export const SHOT_URL = (f: string) =>
  `https://raw.githubusercontent.com/Zentsy/MangAItranslator/master/screenshots/${f}`;

export type ShotBase = {
  src: string;
  file: string;
  jp: string;
  wide?: boolean;
};

export const SHOT_BASES: ShotBase[] = [
  { src: SHOT_URL("editor.png"), file: "editor.png", jp: "編集", wide: true },
  { src: SHOT_URL("home.png"), file: "home.png", jp: "家" },
  { src: SHOT_URL("batch.png"), file: "batch.png", jp: "雷" },
  { src: SHOT_URL("glossario.png"), file: "glossario.png", jp: "用語集" },
  { src: SHOT_URL("exportar.png"), file: "exportar.png", jp: "出力" },
  { src: SHOT_URL("configs.png"), file: "configs.png", jp: "設定" },
  { src: SHOT_URL("tema%20branco%20-%20home.png"), file: "tema-claro.png", jp: "白" },
  { src: SHOT_URL("mobile_inicio.png"), file: "android-inicio.png", jp: "携帯" },
  { src: SHOT_URL("mobile_ajustes.png"), file: "android-ajustes.png", jp: "設定" },
  { src: SHOT_URL("feedback.png"), file: "feedback.png", jp: "声" },
];

export type FeatureBase = {
  n: string;
  Icon: ComponentType<{ className?: string }>;
};

export const FEATURE_BASES: FeatureBase[] = [
  { n: "01", Icon: IconImport },
  { n: "02", Icon: IconQueue },
  { n: "03", Icon: IconGlossary },
  { n: "04", Icon: IconMemory },
  { n: "05", Icon: IconKeys },
  { n: "06", Icon: IconVault },
  { n: "07", Icon: IconEditor },
  { n: "08", Icon: IconExport },
];

export type StepBase = {
  n: string;
  jp: string;
  sfx: string;
};

export const STEP_BASES: StepBase[] = [
  { n: "1", jp: "ステップ一", sfx: "スッ" },
  { n: "2", jp: "ステップ二", sfx: "タタタッ" },
  { n: "3", jp: "ステップ三", sfx: "ドン!" },
  { n: "4", jp: "ステップ四", sfx: "シュッ" },
  { n: "5", jp: "ステップ五", sfx: "完成!" },
];
