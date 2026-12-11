import { GoogleGenerativeAI, SchemaType, type ResponseSchema } from "@google/generative-ai";
import { GlossaryTerm } from "./dbService";
import {
  buildEditorialRepairPrompt,
  buildEditorialRepairUserPrompt,
  buildEditorialSystemPrompt,
  buildEditorialUserPrompt,
  getTargetLanguageLabel,
  hasUntranslatedEnglishBlocks,
} from "./promptBuilderService";
import { parseRetryAfterMs, TranslationServiceError } from "./translationErrors";
import type { TargetLanguage, TranslationProfile } from "@/store/useMangaStore";

const MAX_RETRIES = 2;
const NON_RETRYABLE_GEMINI_CODES = new Set([
  "GEMINI_INVALID_KEY",
  "GEMINI_RATE_LIMIT",
  "GEMINI_FORBIDDEN",
  "GEMINI_BAD_REQUEST",
]);

const buildTranslationResponseSchema = (targetLanguage: TargetLanguage = "pt-BR"): ResponseSchema => {
  const targetLabel = getTargetLanguageLabel(targetLanguage);
  const noEnglishHint =
    targetLanguage !== "en"
      ? " Nunca devolva transcricao ou frases em ingles, exceto nomes proprios inevitaveis."
      : "";

  return {
    type: SchemaType.OBJECT,
    properties: {
      translations: {
        type: SchemaType.ARRAY,
        description: `Lista em ordem de leitura com as falas ja traduzidas para ${targetLabel}.`,
        items: {
          type: SchemaType.OBJECT,
          properties: {
            text: {
              type: SchemaType.STRING,
              description: `Traducao final em ${targetLabel}.${noEnglishHint}`,
            },
            type: {
              type: SchemaType.STRING,
              format: "enum",
              description:
                'Tipo visual do texto quando solicitado: "rect", "outside", "thought", "double" ou "none".',
              enum: ["rect", "outside", "thought", "double", "none"],
            },
          },
          required: ["text"],
        },
      },
    },
    required: ["translations"],
  };
};

type GeminiErrorCode =
  | "GEMINI_INVALID_KEY"
  | "GEMINI_RATE_LIMIT"
  | "GEMINI_FORBIDDEN"
  | "GEMINI_BAD_REQUEST"
  | "GEMINI_UNKNOWN";

export interface GeminiRuntimeOptions {
  signal?: AbortSignal;
  maxRetries?: number;
}

export class GeminiRequestError extends Error {
  code: GeminiErrorCode;
  status?: number;
  retryAfterMs?: number;

  constructor(code: GeminiErrorCode, message: string, status?: number, retryAfterMs?: number) {
    super(message);
    this.name = "GeminiRequestError";
    this.code = code;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const cleanJson = (text: string) => {
  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return jsonMatch[0];
    }
    return text;
  } catch {
    return text;
  }
};

const getGeminiThinkingConfig = (modelId: string, thinkingEnabled: boolean) => {
  const normalizedModel = modelId.toLowerCase();

  if (normalizedModel.includes("gemini-4") || normalizedModel.includes("gemini-3")) {
    return {
      thinkingLevel: thinkingEnabled ? "low" : "minimal",
    };
  }

  if (normalizedModel.includes("gemini-2.5-pro")) {
    return thinkingEnabled ? { thinkingBudget: -1 } : undefined;
  }

  if (normalizedModel.includes("gemini-2.5")) {
    return {
      thinkingBudget: thinkingEnabled ? -1 : 0,
    };
  }

  return undefined;
};

const stringifyGeminiDetails = (details: unknown) => {
  if (!Array.isArray(details)) {
    return "";
  }

  return details
    .map((detail) => {
      if (typeof detail === "string") {
        return detail;
      }

      try {
        return JSON.stringify(detail);
      } catch {
        return String(detail);
      }
    })
    .join(" | ");
};

type GeminiErrorShape = {
  status?: number;
  message?: string;
  statusText?: string;
  errorDetails?: unknown;
  code?: string;
};

const asGeminiErrorShape = (error: unknown): GeminiErrorShape =>
  typeof error === "object" && error !== null ? (error as GeminiErrorShape) : {};

const normalizeGeminiError = (error: unknown) => {
  const errorShape = asGeminiErrorShape(error);
  const status = typeof errorShape.status === "number" ? errorShape.status : undefined;
  const retryAfterMs = parseRetryAfterMs(undefined, errorShape.errorDetails);
  const rawMessage = [errorShape.message, errorShape.statusText, stringifyGeminiDetails(errorShape.errorDetails)]
    .filter(Boolean)
    .join(" | ");
  const message = rawMessage || "O Gemini retornou um erro inesperado.";
  const lowerMessage = message.toLowerCase();

  if (lowerMessage.includes("api key not valid") || lowerMessage.includes("invalid api key")) {
    return new GeminiRequestError(
      "GEMINI_INVALID_KEY",
      "Sua chave do Gemini parece invalida. Confira se ela pertence ao projeto certo no Google AI Studio.",
      status
    );
  }

  if (
    status === 429 ||
    lowerMessage.includes("resource_exhausted") ||
    lowerMessage.includes("quota") ||
    lowerMessage.includes("too many requests")
  ) {
    return new GeminiRequestError(
      "GEMINI_RATE_LIMIT",
      "O Google recusou a requisicao com 429. Isso costuma indicar quota, billing ou limite temporario no projeto do Gemini, e pode acontecer ate com uma chave nova.",
      status ?? 429,
      retryAfterMs
    );
  }

  if (
    status === 403 ||
    lowerMessage.includes("permission denied") ||
    lowerMessage.includes("forbidden")
  ) {
    return new GeminiRequestError(
      "GEMINI_FORBIDDEN",
      "A chave foi aceita, mas o projeto nao tem permissao para usar a Gemini API ou esta com restricoes ativas.",
      status ?? 403
    );
  }

  if (status === 400) {
    return new GeminiRequestError(
      "GEMINI_BAD_REQUEST",
      "O Gemini recusou a requisicao. Confira se a API esta habilitada, se a chave pertence ao projeto certo e se o projeto tem quota disponivel.",
      status
    );
  }

  return new GeminiRequestError("GEMINI_UNKNOWN", message, status, retryAfterMs);
};

const isAbortError = (error: unknown, signal?: AbortSignal): boolean => {
  if (signal?.aborted) {
    return true;
  }
  if (error instanceof TranslationServiceError && error.code === "ABORTED") {
    return true;
  }
  if (typeof error === "object" && error !== null) {
    const name = (error as { name?: unknown }).name;
    if (name === "AbortError" || name === "GoogleGenerativeAIAbortError") {
      return true;
    }
  }
  return false;
};

export const translateWithGemini = async (
  apiKey: string,
  geminiModel: string,
  base64Image: string,
  aiThinkingEnabled: boolean,
  aiInferBlockTypesEnabled: boolean,
  glossary: GlossaryTerm[],
  previousContext: string | null,
  onResult: (blocks: { text: string; type?: "rect" | "outside" | "thought" | "double" | "none" }[]) => void,
  retryCount = 0,
  profile?: TranslationProfile,
  runtimeOptions?: GeminiRuntimeOptions
): Promise<void> => {
  const signal = runtimeOptions?.signal;
  const maxRetries = Math.max(0, runtimeOptions?.maxRetries ?? MAX_RETRIES);
  const requestOptions = signal ? { signal } : undefined;

  if (signal?.aborted) {
    throw new TranslationServiceError("ABORTED", "Traducao no Gemini cancelada.");
  }

  const targetLanguage = profile?.targetLanguage ?? "pt-BR";
  const responseSchema = buildTranslationResponseSchema(targetLanguage);
  const systemPrompt = buildEditorialSystemPrompt({
    profile,
    thinkingEnabled: aiThinkingEnabled,
    inferBlockTypes: aiInferBlockTypesEnabled,
    glossary,
    previousContext,
  });

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: geminiModel,
    systemInstruction: systemPrompt,
  });

  const thinkingConfig = getGeminiThinkingConfig(geminiModel, aiThinkingEnabled);
  const generationConfig: Record<string, unknown> = {
    temperature: 0.2,
    responseMimeType: "application/json",
    responseSchema,
    ...(thinkingConfig ? { thinkingConfig } : {}),
  };

  try {
    const result = await model.generateContent(
      {
        contents: [
          {
            role: "user",
            parts: [
              {
                text: buildEditorialUserPrompt(aiInferBlockTypesEnabled, targetLanguage),
              },
              {
                inlineData: {
                  data: base64Image,
                  mimeType: "image/jpeg",
                },
              },
            ],
          },
        ],
        generationConfig,
      },
      requestOptions
    );

    if (signal?.aborted) {
      throw new TranslationServiceError("ABORTED", "Traducao no Gemini cancelada.");
    }

    const responseText = result.response.text();
    const cleaned = cleanJson(responseText);

    try {
      const json = JSON.parse(cleaned);
      if (json.translations && Array.isArray(json.translations)) {
        let finalBlocks = json.translations as Array<{
          text: string;
          type?: "rect" | "outside" | "thought" | "double" | "none";
        }>;

        if (hasUntranslatedEnglishBlocks(finalBlocks, targetLanguage)) {
          if (signal?.aborted) {
            throw new TranslationServiceError("ABORTED", "Traducao no Gemini cancelada.");
          }
          console.warn(
            `[gemini] Blocos em ingles detectados na resposta de ${geminiModel}; executando reparo automatico para ${targetLanguage}.`
          );
          try {
            const repairModel = genAI.getGenerativeModel({
              model: geminiModel,
              systemInstruction: buildEditorialRepairPrompt({
                profile,
                thinkingEnabled: aiThinkingEnabled,
                inferBlockTypes: aiInferBlockTypesEnabled,
                glossary,
                previousContext,
              }),
            });
            const repairResult = await repairModel.generateContent(
              {
                contents: [
                  {
                    role: "user",
                    parts: [
                      {
                        text: buildEditorialRepairUserPrompt(
                          finalBlocks,
                          aiInferBlockTypesEnabled,
                          targetLanguage
                        ),
                      },
                    ],
                  },
                ],
                generationConfig,
              },
              requestOptions
            );
            const repairedJson = JSON.parse(cleanJson(repairResult.response.text()));
            if (Array.isArray(repairedJson?.translations) && repairedJson.translations.length > 0) {
              finalBlocks = repairedJson.translations;
            }
          } catch (repairError) {
            if (isAbortError(repairError, signal)) {
              throw new TranslationServiceError("ABORTED", "Traducao no Gemini cancelada.", {
                cause: repairError,
              });
            }
            console.warn(
              "[gemini] Reparo pos-transcricao falhou; mantendo blocos originais.",
              repairError
            );
          }
        }

        if (signal?.aborted) {
          throw new TranslationServiceError("ABORTED", "Traducao no Gemini cancelada.");
        }

        onResult(finalBlocks);
      } else {
        throw new Error("Formato de JSON invalido: campo translations ausente.");
      }
    } catch (parseError) {
      if (isAbortError(parseError, signal)) {
        throw parseError instanceof TranslationServiceError
          ? parseError
          : new TranslationServiceError("ABORTED", "Traducao no Gemini cancelada.", {
              cause: parseError,
            });
      }
      if (retryCount < maxRetries) {
        console.warn(`Falha no parse (tentativa ${retryCount + 1}). Tentando novamente...`);
        return translateWithGemini(
          apiKey,
          geminiModel,
          base64Image,
          aiThinkingEnabled,
          aiInferBlockTypesEnabled,
          glossary,
          previousContext,
          onResult,
          retryCount + 1,
          profile,
          runtimeOptions
        );
      }
      throw parseError;
    }
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw error instanceof TranslationServiceError
        ? error
        : new TranslationServiceError("ABORTED", "Traducao no Gemini cancelada.", {
            cause: error,
          });
    }

    const normalizedError = normalizeGeminiError(error);

    if (retryCount < maxRetries && !NON_RETRYABLE_GEMINI_CODES.has(normalizedError.code)) {
      return translateWithGemini(
        apiKey,
        geminiModel,
        base64Image,
        aiThinkingEnabled,
        aiInferBlockTypesEnabled,
        glossary,
        previousContext,
        onResult,
        retryCount + 1,
        profile,
        runtimeOptions
      );
    }

    console.error("Erro na API do Gemini apos retries:", {
      code: normalizedError.code,
      status: normalizedError.status,
      retryAfterMs: normalizedError.retryAfterMs,
      message: normalizedError.message,
      rawError: error,
    });

    throw normalizedError;
  }
};
