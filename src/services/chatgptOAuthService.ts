import { invoke } from "@tauri-apps/api/core";
import type {
  ChatGptModelOption,
  ChatGptProfileSummary,
  ChatGptSessionState,
} from "@/types/chatgpt";
import type { BlockType, TargetLanguage, TranslationProfile } from "@/store/useMangaStore";
import type { GlossaryTerm } from "./dbService";
import {
  buildEditorialRepairPrompt,
  buildEditorialRepairUserPrompt,
  buildEditorialSystemPrompt,
  buildEditorialUserPrompt,
  hasUntranslatedEnglishBlocks,
} from "./promptBuilderService";

export const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

const VALID_BLOCK_TYPES = new Set<BlockType>(["rect", "outside", "thought", "double", "none"]);
const VALID_BLOCK_TYPE_VALUES: readonly BlockType[] = [
  "rect",
  "outside",
  "thought",
  "double",
  "none",
];

const TRANSLATION_TEXT_FORMAT = {
  format: {
    type: "json_schema",
    name: "mangai_translation_blocks",
    strict: true,
    schema: {
      type: "object",
      properties: {
        translations: {
          type: "array",
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              type: {
                type: "string",
                enum: VALID_BLOCK_TYPE_VALUES,
              },
            },
            required: ["text", "type"],
            additionalProperties: false,
          },
        },
      },
      required: ["translations"],
      additionalProperties: false,
    },
  },
} as const;

export interface ChatGptSignInOptions {
  newProfile?: boolean;
  profileId?: string;
  reconsent?: boolean;
  label?: string;
}

export interface ChatGptDisconnectResult {
  session: ChatGptSessionState;
  revokedRemotely: boolean;
}

export interface ChatGptStatusUpdate {
  stage: "connecting" | "processing" | "parsing" | "repairing";
  message: string;
  model?: string;
}

export interface ChatGptTranslationBlock {
  text: string;
  type?: BlockType;
}

interface ChatGptResponseRequestPayload {
  model: string;
  instructions: string;
  input: Array<Record<string, unknown>>;
  text?: Record<string, unknown>;
  reasoning?: Record<string, unknown>;
}

interface ChatGptStreamResponseResult {
  text: string;
  requestId: string | null;
}

interface RawRustErrorPayload {
  code?: unknown;
  message?: unknown;
  status?: unknown;
  param?: unknown;
  requestId?: unknown;
  retryable?: unknown;
}

export class ChatGptRequestError extends Error {
  code: string;
  status?: number;
  param?: string;
  requestId?: string;
  retryable: boolean;

  constructor(
    code: string,
    message: string,
    options?: {
      status?: number;
      param?: string;
      requestId?: string;
      retryable?: boolean;
    }
  ) {
    super(message);
    this.name = "ChatGptRequestError";
    this.code = code;
    this.status = options?.status;
    this.param = options?.param;
    this.requestId = options?.requestId;
    this.retryable = options?.retryable ?? false;
  }

  static fromInvokeError(error: unknown): ChatGptRequestError {
    if (error instanceof ChatGptRequestError) {
      return error;
    }

    const rawMessage =
      typeof error === "string"
        ? error
        : error instanceof Error
          ? error.message
          : String(error ?? "Erro desconhecido na comunicação com o ChatGPT.");

    try {
      const parsed = JSON.parse(rawMessage) as RawRustErrorPayload;
      if (parsed && typeof parsed === "object" && (parsed.code || parsed.message)) {
        const code = typeof parsed.code === "string" ? parsed.code : "chatgpt_unknown_error";
        const message =
          typeof parsed.message === "string" && parsed.message.trim().length > 0
            ? parsed.message
            : rawMessage;
        const status = typeof parsed.status === "number" ? parsed.status : undefined;
        const param = typeof parsed.param === "string" ? parsed.param : undefined;
        const requestId = typeof parsed.requestId === "string" ? parsed.requestId : undefined;
        const retryable = typeof parsed.retryable === "boolean" ? parsed.retryable : false;

        return new ChatGptRequestError(code, message, {
          status,
          param,
          requestId,
          retryable,
        });
      }
    } catch {
      // Plain text error fallback
    }

    return new ChatGptRequestError("chatgpt_unknown_error", rawMessage, {
      retryable: false,
    });
  }
}

const createAbortError = (): Error => {
  const err = new Error("Operação ChatGPT cancelada pelo usuário.");
  err.name = "AbortError";
  return err;
};

const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === "AbortError";

const raceWithAbort = async <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) {
    return promise;
  }

  if (signal.aborted) {
    throw createAbortError();
  }

  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };

    signal.addEventListener("abort", onAbort, { once: true });

    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
};

const invokeChatGpt = async <T>(
  command: string,
  args?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> => {
  try {
    return await raceWithAbort(invoke<T>(command, args), signal);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw ChatGptRequestError.fromInvokeError(error);
  }
};

export const getChatGptSession = async (): Promise<ChatGptSessionState> =>
  await invokeChatGpt<ChatGptSessionState>("chatgpt_get_session");

export const listChatGptProfiles = async (): Promise<ChatGptProfileSummary[]> =>
  await invokeChatGpt<ChatGptProfileSummary[]>("chatgpt_list_profiles");

export const selectChatGptProfile = async (profileId: string): Promise<ChatGptSessionState> =>
  await invokeChatGpt<ChatGptSessionState>("chatgpt_select_profile", { profileId });

export const signInWithChatGpt = async (
  options: ChatGptSignInOptions = {}
): Promise<ChatGptSessionState> =>
  await invokeChatGpt<ChatGptSessionState>("chatgpt_sign_in", { options });

export const cancelChatGptSignIn = async (): Promise<void> =>
  await invokeChatGpt<void>("chatgpt_cancel_sign_in");

export const disconnectChatGpt = async (
  profileId?: string
): Promise<ChatGptDisconnectResult> =>
  await invokeChatGpt<ChatGptDisconnectResult>("chatgpt_disconnect", {
    profileId: profileId ?? null,
  });

export const listChatGptModels = async (): Promise<ChatGptModelOption[]> =>
  await invokeChatGpt<ChatGptModelOption[]>("chatgpt_list_models");

const cleanJson = (text: string): string => {
  let cleaned = text.trim();

  if (!cleaned) {
    return cleaned;
  }

  // 1. Remover blocos fechados de reasoning (<think>...</think>)
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // 2. Se houver tag <think> aberta sem fechamento, descartar até início do JSON
  if (cleaned.includes("<think>")) {
    const jsonStart = cleaned.search(/[{[]/);
    if (jsonStart !== -1) {
      cleaned = cleaned.slice(jsonStart).trim();
    } else {
      cleaned = cleaned.replace(/<think>[\s\S]*/gi, "").trim();
    }
  }

  // 3. Fenced block markdown (```json ... ```)
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }

  // 4. Extração balanceada do objeto ou array JSON principal
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }

  const firstBracket = cleaned.indexOf("[");
  const lastBracket = cleaned.lastIndexOf("]");
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    return cleaned.slice(firstBracket, lastBracket + 1);
  }

  return cleaned;
};

const normalizeBlock = (
  value: unknown,
  inferBlockTypes: boolean
): ChatGptTranslationBlock | null => {
  if (typeof value === "string") {
    const text = value.trim();
    return text ? { text, type: "none" } : null;
  }

  if (!value || typeof value !== "object") {
    return null;
  }

  const maybeBlock = value as { text?: unknown; type?: unknown };
  if (typeof maybeBlock.text !== "string") {
    return null;
  }

  const text = maybeBlock.text.trim();
  if (!text) {
    return null;
  }

  const parsedType =
    typeof maybeBlock.type === "string" && VALID_BLOCK_TYPES.has(maybeBlock.type as BlockType)
      ? (maybeBlock.type as BlockType)
      : "none";

  return {
    text,
    type: inferBlockTypes ? parsedType : "none",
  };
};

const getBlocksFromParsedJson = (
  parsed: { translations?: unknown[]; blocks?: unknown[] } | unknown[],
  inferBlockTypes: boolean
): ChatGptTranslationBlock[] => {
  const candidates = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.translations)
      ? parsed.translations
      : Array.isArray(parsed.blocks)
        ? parsed.blocks
        : [];

  return candidates
    .map((item) => normalizeBlock(item, inferBlockTypes))
    .filter((block): block is ChatGptTranslationBlock => Boolean(block));
};

const extractJsonObjects = (text: string): string[] => {
  const objects: string[] = [];
  let startIndex = -1;
  let depth = 0;
  let isInString = false;
  let isEscaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (isInString) {
      if (isEscaped) {
        isEscaped = false;
      } else if (char === "\\") {
        isEscaped = true;
      } else if (char === '"') {
        isInString = false;
      }
      continue;
    }

    if (char === '"') {
      isInString = true;
      continue;
    }

    if (char === "{") {
      if (depth === 0) {
        startIndex = index;
      }
      depth += 1;
      continue;
    }

    if (char === "}" && depth > 0) {
      depth -= 1;

      if (depth === 0 && startIndex >= 0) {
        objects.push(text.slice(startIndex, index + 1));
        startIndex = -1;
      }
    }
  }

  return objects;
};

const parseBlocksFromJsonText = (
  jsonText: string,
  inferBlockTypes: boolean
): ChatGptTranslationBlock[] => {
  try {
    const parsed = JSON.parse(jsonText) as
      | { translations?: unknown[]; blocks?: unknown[] }
      | unknown[];
    return getBlocksFromParsedJson(parsed, inferBlockTypes);
  } catch {
    return [];
  }
};

const parseTranslationResponse = (
  rawText: string,
  inferBlockTypes: boolean,
  targetLanguage: TargetLanguage = "pt-BR"
): ChatGptTranslationBlock[] => {
  const cleaned = cleanJson(rawText);
  if (!cleaned) {
    return [];
  }

  const parsedBlocks = parseBlocksFromJsonText(cleaned, inferBlockTypes);
  if (parsedBlocks.length > 0) {
    return parsedBlocks;
  }

  const jsonObjectBlocks = extractJsonObjects(cleaned)
    .map((obj) => parseBlocksFromJsonText(obj, inferBlockTypes))
    .filter((blocks) => blocks.length > 0);

  if (jsonObjectBlocks.length > 0) {
    for (let index = jsonObjectBlocks.length - 1; index >= 0; index -= 1) {
      if (!hasUntranslatedEnglishBlocks(jsonObjectBlocks[index], targetLanguage)) {
        return jsonObjectBlocks[index];
      }
    }

    return jsonObjectBlocks[jsonObjectBlocks.length - 1];
  }

  const recoveredBlocks = [
    ...rawText.matchAll(/"text"\s*:\s*"([^"]+)"(?:\s*,\s*"type"\s*:\s*"([^"]+)")?/g),
  ]
    .map((match) =>
      normalizeBlock(
        {
          text: match[1],
          type: match[2],
        },
        inferBlockTypes
      )
    )
    .filter((block): block is ChatGptTranslationBlock => Boolean(block));

  if (recoveredBlocks.length > 0) {
    return recoveredBlocks;
  }

  return rawText
    .split(/\n+/)
    .map((line) => line.trim().replace(/^[-*]\s*/, ""))
    .filter((line) => line && !/[{}[\]]/.test(line) && !line.includes('"translations"'))
    .map((text) => ({ text, type: "none" as BlockType }));
};

const shouldStripUnsupportedParameter = (
  error: ChatGptRequestError,
  payload: ChatGptResponseRequestPayload
): ChatGptResponseRequestPayload | null => {
  const isCapabilityRejection =
    error.status === 400 || error.code === "subscription_sharing_unsupported_capability";
  if (!isCapabilityRejection) {
    return null;
  }

  const param = (error.param ?? "").toLowerCase();
  const message = error.message.toLowerCase();

  if (
    payload.reasoning &&
    (param.includes("reasoning") || message.includes("reasoning"))
  ) {
    const { reasoning: _removed, ...rest } = payload;
    return rest;
  }

  if (
    payload.text &&
    (param.includes("text") ||
      message.includes("text.format") ||
      message.includes("json_schema") ||
      message.includes("structured output"))
  ) {
    const { text: _removed, ...rest } = payload;
    return rest;
  }

  if (
    error.code === "subscription_sharing_unsupported_capability" &&
    (payload.reasoning || payload.text)
  ) {
    const { reasoning: _removedReasoning, text: _removedText, ...rest } = payload;
    return rest;
  }

  return null;
};

const invokeStreamWithCapabilityFallback = async (
  initialPayload: ChatGptResponseRequestPayload,
  signal?: AbortSignal
): Promise<ChatGptStreamResponseResult> => {
  let currentPayload = initialPayload;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await invokeChatGpt<ChatGptStreamResponseResult>(
        "chatgpt_stream_response",
        { request: currentPayload },
        signal
      );
    } catch (error) {
      if (!(error instanceof ChatGptRequestError)) {
        throw error;
      }

      const stripped = shouldStripUnsupportedParameter(error, currentPayload);
      if (!stripped) {
        throw error;
      }

      console.warn(
        `[ChatGPT] Parâmetro rejeitado pelo modelo (${error.param ?? error.code}); reenviando sem o parâmetro.`,
        error.message
      );
      currentPayload = stripped;
    }
  }

  return await invokeChatGpt<ChatGptStreamResponseResult>(
    "chatgpt_stream_response",
    { request: currentPayload },
    signal
  );
};

export const translateWithChatGpt = async (
  model: string,
  base64Image: string,
  aiThinkingEnabled: boolean,
  aiInferBlockTypesEnabled: boolean,
  glossary: GlossaryTerm[],
  previousContext: string | null,
  onStatusChange?: (update: ChatGptStatusUpdate) => void,
  profile?: TranslationProfile,
  options?: { signal?: AbortSignal }
): Promise<ChatGptTranslationBlock[]> => {
  const targetModel = model.trim();
  if (!targetModel) {
    throw new ChatGptRequestError(
      "missing_model",
      "Nenhum modelo do ChatGPT foi selecionado. Escolha um modelo nas Configurações."
    );
  }

  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const targetLanguage: TargetLanguage = profile?.targetLanguage ?? "pt-BR";
  const imageUrl = base64Image.startsWith("data:")
    ? base64Image
    : `data:image/jpeg;base64,${base64Image}`;

  const instructions = buildEditorialSystemPrompt({
    profile,
    thinkingEnabled: aiThinkingEnabled,
    inferBlockTypes: aiInferBlockTypesEnabled,
    glossary,
    previousContext,
  });

  const userPrompt = buildEditorialUserPrompt(aiInferBlockTypesEnabled, targetLanguage);

  onStatusChange?.({
    stage: "connecting",
    model: targetModel,
    message: `Enviando página para ${targetModel} via ChatGPT...`,
  });

  const requestPayload: ChatGptResponseRequestPayload = {
    model: targetModel,
    instructions,
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: userPrompt,
          },
          {
            type: "input_image",
            image_url: imageUrl,
            detail: "high",
          },
        ],
      },
    ],
    text: TRANSLATION_TEXT_FORMAT as unknown as Record<string, unknown>,
    ...(aiThinkingEnabled ? { reasoning: { effort: "medium" } } : {}),
  };

  const response = await invokeStreamWithCapabilityFallback(requestPayload, signal);

  onStatusChange?.({
    stage: "parsing",
    model: targetModel,
    message: "Resposta recebida do ChatGPT. Validando blocos traduzidos...",
  });

  const parsedBlocks = parseTranslationResponse(
    response.text,
    aiInferBlockTypesEnabled,
    targetLanguage
  );

  if (parsedBlocks.length > 0 && hasUntranslatedEnglishBlocks(parsedBlocks, targetLanguage)) {
    if (signal?.aborted) {
      throw createAbortError();
    }

    onStatusChange?.({
      stage: "repairing",
      model: targetModel,
      message: "ChatGPT transcreveu trechos em inglês. Refinando a tradução...",
    });

    try {
      const repairResponse = await invokeStreamWithCapabilityFallback(
        {
          model: targetModel,
          instructions: buildEditorialRepairPrompt({
            profile,
            thinkingEnabled: false,
            inferBlockTypes: aiInferBlockTypesEnabled,
            glossary,
            previousContext,
          }),
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text: buildEditorialRepairUserPrompt(
                    parsedBlocks,
                    aiInferBlockTypesEnabled,
                    targetLanguage
                  ),
                },
              ],
            },
          ],
          text: TRANSLATION_TEXT_FORMAT as unknown as Record<string, unknown>,
        },
        signal
      );

      const repairedBlocks = parseTranslationResponse(
        repairResponse.text,
        aiInferBlockTypesEnabled,
        targetLanguage
      );
      if (repairedBlocks.length > 0) {
        return repairedBlocks;
      }
    } catch (repairErr) {
      if (isAbortError(repairErr)) {
        throw repairErr;
      }
      console.warn(
        "[ChatGPT] Falha no reparo pós-transcrição; mantendo blocos originais extraídos.",
        repairErr
      );
    }
  }

  return parsedBlocks;
};

export const refineSecondPassWithChatGpt = async (
  model: string,
  systemPrompt: string,
  userPrompt: string,
  options?: { signal?: AbortSignal }
): Promise<string> => {
  const targetModel = model.trim();
  if (!targetModel) {
    throw new ChatGptRequestError(
      "missing_model",
      "Nenhum modelo do ChatGPT selecionado para a 2ª passada."
    );
  }

  const response = await invokeStreamWithCapabilityFallback(
    {
      model: targetModel,
      instructions: systemPrompt,
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: userPrompt,
            },
          ],
        },
      ],
      text: TRANSLATION_TEXT_FORMAT as unknown as Record<string, unknown>,
    },
    options?.signal
  );

  return response.text;
};
