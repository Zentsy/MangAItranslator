import { TranslationServiceError } from "./translationErrors";

const ASSET_LOCALHOST_PREFIX = /^(?:https?:\/\/asset\.localhost|asset:\/\/localhost)\//i;
const MAX_SAFE_CANVAS_DIMENSION = 4096;
const WEBTOON_MIN_HEIGHT = 3200;
const WEBTOON_MIN_ASPECT_RATIO = 2.8;
const DEFAULT_MAX_WIDTH = 1600;
const DEFAULT_MAX_HEIGHT = 2400;
const DEFAULT_SLICE_OVERLAP = 120;
const DEFAULT_INITIAL_QUALITY = 0.84;
const QUALITY_LADDER = [0.84, 0.72, 0.6, 0.48] as const;

export interface WebtoonSliceRect {
  index: number;
  y: number;
  height: number;
  width: number;
}

export interface PreparedImageSlice {
  index: number;
  base64: string;
  mimeType: "image/jpeg";
  width: number;
  height: number;
  sourceY: number;
  sourceHeight: number;
}

export interface PreparedPageImage {
  slices: PreparedImageSlice[];
  isWebtoonSliced: boolean;
  originalWidth: number;
  originalHeight: number;
}

export interface PreparePageImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  maxBase64Bytes?: number;
  sliceWebtoons?: boolean;
  initialQuality?: number;
  signal?: AbortSignal;
}

const safeDecodeUriComponent = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    // Decode only valid percent-encoded UTF-8 sequences; keep literal '%' intact.
    return value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  }
};

/**
 * Normalizes a Tauri asset URL or Windows/POSIX file path into a clean filesystem path.
 */
export function normalizeLocalFsPath(rawPath: string): string {
  if (!rawPath) {
    return "";
  }

  let cleaned = rawPath.trim();
  const hadAssetPrefix = ASSET_LOCALHOST_PREFIX.test(cleaned);
  if (hadAssetPrefix) {
    cleaned = cleaned.replace(ASSET_LOCALHOST_PREFIX, "");
  }

  cleaned = safeDecodeUriComponent(cleaned).replace(/\\/g, "/");

  if (hadAssetPrefix && /^\/[A-Za-z]:\//.test(cleaned)) {
    cleaned = cleaned.slice(1);
  }

  return cleaned;
}

/**
 * Pure geometry helper that decides whether a page is a long Webtoon strip and computes
 * overlapping vertical tiles with guaranteed full `[0..height]` coverage and no degenerate sliver.
 */
export function computeWebtoonSlices(
  width: number,
  height: number,
  maxSliceHeight = DEFAULT_MAX_HEIGHT,
  overlap = DEFAULT_SLICE_OVERLAP
): WebtoonSliceRect[] {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));

  if (safeHeight <= WEBTOON_MIN_HEIGHT || safeHeight / safeWidth <= WEBTOON_MIN_ASPECT_RATIO) {
    return [{ index: 0, y: 0, height: safeHeight, width: safeWidth }];
  }

  const sliceHeight = Math.max(64, Math.round(maxSliceHeight));
  const safeOverlap = Math.max(0, Math.min(Math.round(overlap), Math.floor(sliceHeight / 2)));
  const step = Math.max(1, sliceHeight - safeOverlap);
  const minTrailingHeight = Math.min(sliceHeight, Math.max(safeOverlap * 2, 320));

  const slices: WebtoonSliceRect[] = [];
  let currentY = 0;

  while (currentY < safeHeight) {
    const remaining = safeHeight - currentY;

    if (remaining <= sliceHeight) {
      let finalY = currentY;
      let finalHeight = remaining;

      // Avoid a degenerate tiny sliver at the very bottom by shifting the final window upward
      // (increasing overlap with the previous slice while keeping height <= sliceHeight).
      if (slices.length > 0 && finalHeight < minTrailingHeight) {
        const previous = slices[slices.length - 1];
        const desiredHeight = Math.min(sliceHeight, minTrailingHeight);
        finalY = Math.max(previous.y + 1, safeHeight - desiredHeight);
        finalHeight = safeHeight - finalY;
      }

      slices.push({
        index: slices.length,
        y: finalY,
        height: finalHeight,
        width: safeWidth,
      });
      break;
    }

    slices.push({
      index: slices.length,
      y: currentY,
      height: sliceHeight,
      width: safeWidth,
    });

    currentY += step;
  }

  return slices;
}

const inferSourceMimeType = (normalizedPath: string): string => {
  const lower = normalizedPath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".avif")) return "image/avif";
  return "image/jpeg";
};

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }

  return btoa(parts.join(""));
};

const checkAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw new TranslationServiceError("ABORTED", "Preparação da imagem cancelada.");
  }
};

const encodeCanvasRegionToJpegBase64 = async (
  bitmap: ImageBitmap,
  slice: WebtoonSliceRect,
  targetWidth: number,
  targetHeight: number,
  quality: number
): Promise<string> => {
  const safeW = Math.max(1, Math.min(MAX_SAFE_CANVAS_DIMENSION, Math.round(targetWidth)));
  const safeH = Math.max(1, Math.min(MAX_SAFE_CANVAS_DIMENSION, Math.round(targetHeight)));

  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(safeW, safeH);
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Contexto 2D indisponível em OffscreenCanvas.");
      }

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, safeW, safeH);
      ctx.drawImage(bitmap, 0, slice.y, slice.width, slice.height, 0, 0, safeW, safeH);

      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      const buffer = await blob.arrayBuffer();
      return arrayBufferToBase64(buffer);
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = safeW;
  canvas.height = safeH;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Contexto 2D indisponível no canvas temporário.");
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, safeW, safeH);
    ctx.drawImage(bitmap, 0, slice.y, slice.width, slice.height, 0, 0, safeW, safeH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) {
            resolve(result);
          } else {
            reject(new Error("Falha ao codificar fatia JPEG da imagem."));
          }
        },
        "image/jpeg",
        quality
      );
    });

    const buffer = await blob.arrayBuffer();
    return arrayBufferToBase64(buffer);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
};

/**
 * Memory-safe, Webtoon-ready lazy image preparation pipeline:
 * - Reads raw bytes directly from disk via Tauri FS
 * - Decodes with `createImageBitmap` and ALWAYS releases GPU/RAM surfaces in `finally`
 * - Enforces <= 4096px per canvas dimension (prevents WebView2 16384px crash)
 * - Slices tall Webtoons into overlapping tiles
 * - Adaptively steps down JPEG quality and dimensions when `maxBase64Bytes` is specified (e.g. Groq)
 */
export async function preparePageImageForAi(
  rawPath: string,
  options: PreparePageImageOptions = {}
): Promise<PreparedPageImage> {
  const {
    maxWidth = DEFAULT_MAX_WIDTH,
    maxHeight = DEFAULT_MAX_HEIGHT,
    maxBase64Bytes,
    sliceWebtoons = true,
    initialQuality = DEFAULT_INITIAL_QUALITY,
    signal,
  } = options;

  checkAborted(signal);

  const normalizedPath = normalizeLocalFsPath(rawPath);
  if (!normalizedPath) {
    throw new TranslationServiceError("BAD_REQUEST", "Caminho da imagem inválido ou vazio.");
  }

  const { readFile } = await import("@tauri-apps/plugin-fs");
  checkAborted(signal);

  const rawBytes = await readFile(normalizedPath);
  checkAborted(signal);

  const sourceMime = inferSourceMimeType(normalizedPath);
  const blob = new Blob([rawBytes], { type: sourceMime });
  const bitmap = await createImageBitmap(blob);

  try {
    checkAborted(signal);

    const originalWidth = bitmap.width;
    const originalHeight = bitmap.height;
    const boundedMaxWidth = Math.max(64, Math.min(MAX_SAFE_CANVAS_DIMENSION, Math.round(maxWidth)));
    const boundedMaxHeight = Math.max(64, Math.min(MAX_SAFE_CANVAS_DIMENSION, Math.round(maxHeight)));

    const rawSlices = sliceWebtoons
      ? computeWebtoonSlices(originalWidth, originalHeight, boundedMaxHeight, DEFAULT_SLICE_OVERLAP)
      : [{ index: 0, y: 0, height: originalHeight, width: originalWidth }];

    const qualitySteps = Array.from(
      new Set([
        Math.max(0.4, Math.min(0.95, initialQuality)),
        ...QUALITY_LADDER.filter((q) => q < initialQuality),
      ])
    ).sort((a, b) => b - a);

    const preparedSlices: PreparedImageSlice[] = [];

    for (const slice of rawSlices) {
      checkAborted(signal);

      const scaleW = slice.width > boundedMaxWidth ? boundedMaxWidth / slice.width : 1;
      const scaleH = slice.height > boundedMaxHeight ? boundedMaxHeight / slice.height : 1;
      const safeCapScale = Math.min(
        MAX_SAFE_CANVAS_DIMENSION / Math.max(slice.width, 1),
        MAX_SAFE_CANVAS_DIMENSION / Math.max(slice.height, 1)
      );
      const initialScale = Math.min(scaleW, scaleH, safeCapScale);

      let drawW = Math.max(1, Math.min(MAX_SAFE_CANVAS_DIMENSION, Math.round(slice.width * initialScale)));
      let drawH = Math.max(1, Math.min(MAX_SAFE_CANVAS_DIMENSION, Math.round(slice.height * initialScale)));

      let bestBase64 = "";
      let withinBudget = !maxBase64Bytes;

      // Pass 1: Step down JPEG quality at target resolution
      for (const quality of qualitySteps) {
        checkAborted(signal);
        bestBase64 = await encodeCanvasRegionToJpegBase64(bitmap, slice, drawW, drawH, quality);
        if (!maxBase64Bytes || bestBase64.length <= maxBase64Bytes) {
          withinBudget = true;
          break;
        }
      }

      // Pass 2: If still above payload budget (e.g. Groq 3.6MB limit), progressively shrink by 0.85x
      let shrinkRound = 0;
      while (!withinBudget && maxBase64Bytes && shrinkRound < 4 && drawW > 320 && drawH > 320) {
        shrinkRound += 1;
        drawW = Math.max(320, Math.round(drawW * 0.85));
        drawH = Math.max(320, Math.round(drawH * 0.85));

        for (const quality of [0.6, 0.48]) {
          checkAborted(signal);
          bestBase64 = await encodeCanvasRegionToJpegBase64(bitmap, slice, drawW, drawH, quality);
          if (bestBase64.length <= maxBase64Bytes) {
            withinBudget = true;
            break;
          }
        }
      }

      preparedSlices.push({
        index: slice.index,
        base64: bestBase64,
        mimeType: "image/jpeg",
        width: drawW,
        height: drawH,
        sourceY: slice.y,
        sourceHeight: slice.height,
      });
    }

    return {
      slices: preparedSlices,
      isWebtoonSliced: rawSlices.length > 1,
      originalWidth,
      originalHeight,
    };
  } finally {
    bitmap.close();
  }
}
