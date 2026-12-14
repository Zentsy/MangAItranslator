import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { dbService, resolveAssetUrl } from "@/services/dbService";
import { getRuntimePlatform } from "@/services/platformService";
import type { MangaPage } from "@/store/useMangaStore";

export interface MangaiPackageManifest {
  formatVersion: 1;
  appVersion: string;
  exportedAt: string;
  project: {
    name: string;
    chapter: string;
    status: "in_progress" | "completed";
  };
  pages: Array<{
    id: string;
    orderIndex: number;
    name: string;
    assetPath: string;
    status: "pending" | "completed";
    blocks: Array<{
      id: string;
      text: string;
      type: "rect" | "outside" | "thought" | "double" | "none";
      bbox: { x: number; y: number; width: number; height: number } | null;
    }>;
  }>;
  glossary: Array<{
    term: string;
    translation: string;
  }>;
}

export interface ImportedPageAsset {
  cachedPath: string;
  originalName: string;
}

export interface ImportedCbzResult {
  suggestedName: string;
  pages: ImportedPageAsset[];
}

export interface ImportedMangaiProjectResult {
  projectId: string;
  projectName: string;
  pageCount: number;
  glossaryCount: number;
}

const normalizePath = (filePath: string) => filePath.replace(/\\/g, "/");

const sanitizeArchiveFilename = (value: string) =>
  value
    .trim()
    .split("")
    .map((ch) => (ch.charCodeAt(0) < 32 ? "_" : ch))
    .join("")
    .replace(/[<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 80) || "capitulo_mangai";

export const buildMangaPageFromAsset = (asset: ImportedPageAsset): MangaPage => ({
  id: crypto.randomUUID(),
  url: resolveAssetUrl(asset.cachedPath) || "",
  path: normalizePath(asset.cachedPath),
  name: asset.originalName || "page",
  translation: "",
  blocks: [],
  status: "pending",
});

export const sortSourceStrings = (sources: string[]) =>
  [...sources].sort((first, second) =>
    first.localeCompare(second, undefined, { numeric: true })
  );

export const pickImageSources = async (): Promise<string[]> => {
  const { isAndroid } = await getRuntimePlatform();
  const selected = await open({
    multiple: true,
    title: "Selecionar imagens do capítulo",
    ...(isAndroid
      ? {}
      : {
          filters: [
            {
              name: "Imagens de Mangá",
              extensions: ["png", "jpg", "jpeg", "webp"],
            },
          ],
        }),
  });

  if (!selected) {
    return [];
  }

  return Array.isArray(selected) ? selected : [selected];
};

export const pickCbzArchiveSource = async (): Promise<string | null> => {
  const { isAndroid } = await getRuntimePlatform();
  const selected = await open({
    multiple: false,
    title: "Selecionar arquivo .cbz ou .zip",
    ...(isAndroid
      ? {}
      : {
          filters: [
            {
              name: "Arquivos de Mangá (.cbz / .zip)",
              extensions: ["cbz", "zip"],
            },
          ],
        }),
  });

  if (!selected || Array.isArray(selected)) {
    return null;
  }

  return selected;
};

export const pickMangaiPackageSource = async (): Promise<string | null> => {
  const { isAndroid } = await getRuntimePlatform();
  const selected = await open({
    multiple: false,
    title: "Importar pacote .mangai",
    ...(isAndroid
      ? {}
      : {
          filters: [
            {
              name: "Pacote MangAI (.mangai)",
              extensions: ["mangai", "zip"],
            },
          ],
        }),
  });

  if (!selected || Array.isArray(selected)) {
    return null;
  }

  return selected;
};

export const importImagesToProject = async (
  projectId: string,
  sources: string[]
): Promise<ImportedPageAsset[]> => {
  return await invoke<ImportedPageAsset[]>("import_images_to_project", {
    projectId,
    sources,
  });
};

export const importCbzArchive = async (
  projectId: string,
  source: string
): Promise<ImportedCbzResult> => {
  return await invoke<ImportedCbzResult>("import_cbz_archive", {
    projectId,
    source,
  });
};

export const importImagesBatchToNewProject = async (
  sources: string[],
  projectName: string
): Promise<{ projectId: string; pages: MangaPage[] }> => {
  const sortedSources = sortSourceStrings(sources);
  const projectId = await dbService.createProject(projectName, projectName);

  try {
    const importedAssets = await importImagesToProject(projectId, sortedSources);
    const pages = importedAssets.map(buildMangaPageFromAsset);

    for (let index = 0; index < pages.length; index += 1) {
      await dbService.savePage(projectId, pages[index], index);
    }

    return { projectId, pages };
  } catch (error) {
    await dbService.deleteProject(projectId).catch(() => {});
    throw error;
  }
};

export const extractCbzStaging = async (
  source: string
): Promise<{
  projectId: string;
  suggestedName: string;
  pages: MangaPage[];
}> => {
  const tempName = `Importação ${new Date().toLocaleTimeString("pt-BR")}`;
  const projectId = await dbService.createProject(tempName, tempName);

  try {
    const result = await importCbzArchive(projectId, source);
    const pages = result.pages.map(buildMangaPageFromAsset);
    if (pages.length === 0) {
      throw new Error("Nenhuma imagem suportada (PNG/JPG/WEBP) foi encontrada no arquivo.");
    }
    return {
      projectId,
      suggestedName: result.suggestedName || "Capítulo CBZ",
      pages,
    };
  } catch (error) {
    await dbService.deleteProject(projectId).catch(() => {});
    throw error;
  }
};

export const finalizeCbzStaging = async (
  projectId: string,
  projectName: string,
  pages: MangaPage[]
): Promise<void> => {
  await dbService.updateProjectName(projectId, projectName);
  for (let index = 0; index < pages.length; index += 1) {
    await dbService.savePage(projectId, pages[index], index);
  }
};

export const discardStagedProject = async (projectId: string): Promise<void> => {
  await dbService.deleteProject(projectId).catch(() => {});
};

export const importMangaiPackage = async (
  source: string
): Promise<ImportedMangaiProjectResult> => {
  return await invoke<ImportedMangaiProjectResult>("import_mangai_package", {
    source,
  });
};

export const exportMangaiPackage = async (
  projectId: string,
  projectName: string
): Promise<boolean> => {
  const { isAndroid } = await getRuntimePlatform();
  const safeName = sanitizeArchiveFilename(projectName);

  const destPath = await save({
    defaultPath: `${safeName}.mangai`,
    title: "Exportar pacote .mangai",
    ...(isAndroid
      ? {}
      : {
          filters: [
            {
              name: "Pacote MangAI (.mangai)",
              extensions: ["mangai"],
            },
          ],
        }),
  });

  if (!destPath) {
    return false;
  }

  await invoke("export_mangai_package", {
    projectId,
    destPath,
  });

  return true;
};

export const writeExportFile = async (
  destPath: string,
  bytes: Uint8Array
): Promise<void> => {
  await invoke("write_export_file", {
    destPath,
    bytes: Array.from(bytes),
  });
};
