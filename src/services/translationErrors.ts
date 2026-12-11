export type TranslationErrorCode =
  | "RATE_LIMIT"
  | "USAGE_LIMIT_EXCEEDED"
  | "AUTH_INVALID"
  | "FORBIDDEN"
  | "BAD_REQUEST"
  | "TIMEOUT"
  | "NETWORK"
  | "ABORTED"
  | "EMPTY_RESPONSE"
  | "UNKNOWN";

export interface TranslationServiceErrorOptions {
  retryable?: boolean;
  fatalForBatch?: boolean;
  retryAfterMs?: number;
  httpStatus?: number;
  requestId?: string;
  cause?: unknown;
}

const DEFAULT_ERROR_MESSAGES: Record<TranslationErrorCode, string> = {
  RATE_LIMIT: "Limite temporário de requisições atingido (429). Aguarde o cooldown.",
  USAGE_LIMIT_EXCEEDED: "Cota ou limite de uso do plano foi excedido.",
  AUTH_INVALID: "Credenciais ou chave de API inválidas.",
  FORBIDDEN: "Acesso negado pelo provedor (403).",
  BAD_REQUEST: "A requisição ou imagem foi recusada pelo provedor (400).",
  TIMEOUT: "Tempo limite excedido ao aguardar resposta do provedor.",
  NETWORK: "Falha de conexão ou indisponibilidade temporária do provedor.",
  ABORTED: "Tradução cancelada.",
  EMPTY_RESPONSE: "O modelo retornou uma página sem blocos traduzíveis.",
  UNKNOWN: "Erro inesperado durante a tradução.",
};

const FATAL_BATCH_CODES = new Set<TranslationErrorCode>([
  "AUTH_INVALID",
  "FORBIDDEN",
  "USAGE_LIMIT_EXCEEDED",
]);

const RETRYABLE_CODES = new Set<TranslationErrorCode>([
  "RATE_LIMIT",
  "TIMEOUT",
  "NETWORK",
]);

export class TranslationServiceError extends Error {
  readonly code: TranslationErrorCode;
  readonly retryable: boolean;
  readonly fatalForBatch: boolean;
  readonly retryAfterMs?: number;
  readonly httpStatus?: number;
  readonly requestId?: string;

  constructor(
    code: TranslationErrorCode,
    message?: string,
    options: TranslationServiceErrorOptions = {}
  ) {
    super(
      message && message.trim().length > 0 ? message : DEFAULT_ERROR_MESSAGES[code],
      options.cause !== undefined ? { cause: options.cause } : undefined
    );
    this.name = "TranslationServiceError";
    this.code = code;
    this.fatalForBatch = options.fatalForBatch ?? FATAL_BATCH_CODES.has(code);
    this.retryable = options.retryable ?? RETRYABLE_CODES.has(code);
    this.retryAfterMs =
      typeof options.retryAfterMs === "number" &&
      Number.isFinite(options.retryAfterMs) &&
      options.retryAfterMs >= 0
        ? Math.round(options.retryAfterMs)
        : undefined;
    this.httpStatus = options.httpStatus;
    this.requestId = options.requestId;
  }
}

/**
 * Parses human/API duration strings such as:
 * - "34s" -> 34000
 * - "1m12.5s" -> 72500
 * - "840ms" -> 840
 * - "2h1m3s" -> 7263000
 * - "15" -> 15000 (plain numeric seconds)
 */
export function parseDurationStringMs(raw: string): number | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }

  // Plain numeric seconds (e.g. "15" or "12.5")
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.round(seconds * 1000);
    }
    return undefined;
  }

  // Compound Go/Groq/Protobuf duration strings: "1m12.5s", "840ms", "2h1m3s", "34s"
  if (!/^(?:\s*\d+(?:\.\d+)?\s*(?:ms|h|m|s)\s*)+$/i.test(trimmed)) {
    return undefined;
  }

  let totalMs = 0;
  let matchedAny = false;
  const tokenPattern = /(\d+(?:\.\d+)?)\s*(ms|h|m|s)/gi;

  for (const match of trimmed.matchAll(tokenPattern)) {
    const value = Number(match[1]);
    const unit = match[2].toLowerCase();

    if (!Number.isFinite(value) || value < 0) {
      return undefined;
    }

    matchedAny = true;
    switch (unit) {
      case "ms":
        totalMs += value;
        break;
      case "s":
        totalMs += value * 1000;
        break;
      case "m":
        totalMs += value * 60_000;
        break;
      case "h":
        totalMs += value * 3_600_000;
        break;
    }
  }

  if (!matchedAny || !Number.isFinite(totalMs)) {
    return undefined;
  }

  return Math.max(0, Math.round(totalMs));
}

type HeaderLike = Headers | Record<string, string | null | undefined>;

const readHeaderCaseInsensitive = (
  headers: HeaderLike | undefined,
  headerName: string
): string | undefined => {
  if (!headers) {
    return undefined;
  }

  if (typeof (headers as Headers).get === "function") {
    const value = (headers as Headers).get(headerName);
    return value === null ? undefined : value;
  }

  const target = headerName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && typeof value === "string") {
      return value;
    }
  }

  return undefined;
};

const parseHttpRetryAfterHeader = (raw: string, nowMs: number): number | undefined => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }

  const durationMs = parseDurationStringMs(trimmed);
  if (durationMs !== undefined) {
    return durationMs;
  }

  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, Math.round(dateMs - nowMs));
  }

  return undefined;
};

const extractRetryDelayFromDetail = (detail: unknown): number | undefined => {
  if (!detail || typeof detail !== "object") {
    return undefined;
  }

  const record = detail as Record<string, unknown>;
  const typeTag = typeof record["@type"] === "string" ? record["@type"] : "";
  const hasRetryDelay = record.retryDelay !== undefined && record.retryDelay !== null;

  if (!hasRetryDelay && !typeTag.toLowerCase().includes("retryinfo")) {
    // Also support wrapped { error: { details: [...] } }
    if (record.details && Array.isArray(record.details)) {
      for (const nested of record.details) {
        const parsed = extractRetryDelayFromDetail(nested);
        if (parsed !== undefined) {
          return parsed;
        }
      }
    }
    if (record.error && typeof record.error === "object") {
      return extractRetryDelayFromDetail(record.error);
    }
    return undefined;
  }

  const retryDelay = record.retryDelay;
  if (typeof retryDelay === "string") {
    return parseDurationStringMs(retryDelay);
  }

  if (typeof retryDelay === "number" && Number.isFinite(retryDelay) && retryDelay >= 0) {
    return Math.round(retryDelay * 1000);
  }

  if (retryDelay && typeof retryDelay === "object") {
    const protoDuration = retryDelay as { seconds?: number | string; nanos?: number | string };
    const seconds = protoDuration.seconds !== undefined ? Number(protoDuration.seconds) : 0;
    const nanos = protoDuration.nanos !== undefined ? Number(protoDuration.nanos) : 0;

    if (Number.isFinite(seconds) && Number.isFinite(nanos)) {
      return Math.max(0, Math.round(seconds * 1000 + nanos / 1_000_000));
    }
  }

  return undefined;
};

/**
 * Extracts retry wait duration in milliseconds from:
 * 1. HTTP `Retry-After` (numeric seconds or HTTP-date)
 * 2. Groq / OpenAI-style `x-ratelimit-reset-requests` & `x-ratelimit-reset-tokens`
 * 3. Gemini `errorDetails` (`google.rpc.RetryInfo` -> `retryDelay: "34s"` or `{ seconds, nanos }`)
 */
export function parseRetryAfterMs(
  headers?: HeaderLike,
  geminiErrorDetails?: unknown,
  nowMs: number = Date.now()
): number | undefined {
  if (headers) {
    const retryAfterRaw = readHeaderCaseInsensitive(headers, "retry-after");
    if (retryAfterRaw !== undefined) {
      const parsed = parseHttpRetryAfterHeader(retryAfterRaw, nowMs);
      if (parsed !== undefined) {
        return parsed;
      }
    }

    const resetRequestsRaw = readHeaderCaseInsensitive(headers, "x-ratelimit-reset-requests");
    const resetTokensRaw = readHeaderCaseInsensitive(headers, "x-ratelimit-reset-tokens");
    const parsedRequests = resetRequestsRaw ? parseDurationStringMs(resetRequestsRaw) : undefined;
    const parsedTokens = resetTokensRaw ? parseDurationStringMs(resetTokensRaw) : undefined;

    if (parsedRequests !== undefined && parsedTokens !== undefined) {
      return Math.max(parsedRequests, parsedTokens);
    }
    if (parsedRequests !== undefined) {
      return parsedRequests;
    }
    if (parsedTokens !== undefined) {
      return parsedTokens;
    }
  }

  if (geminiErrorDetails !== undefined && geminiErrorDetails !== null) {
    if (Array.isArray(geminiErrorDetails)) {
      for (const detail of geminiErrorDetails) {
        const parsed = extractRetryDelayFromDetail(detail);
        if (parsed !== undefined) {
          return parsed;
        }
      }
    } else {
      const parsed = extractRetryDelayFromDetail(geminiErrorDetails);
      if (parsed !== undefined) {
        return parsed;
      }
    }
  }

  return undefined;
}

interface DuckTypedError {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  httpStatus?: unknown;
  statusCode?: unknown;
  retryAfterMs?: unknown;
  requestId?: unknown;
  message?: unknown;
  headers?: HeaderLike;
  errorDetails?: unknown;
  response?: {
    status?: unknown;
    headers?: HeaderLike;
  };
}

const asOptionalNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const asOptionalString = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;

export function classifyUnknownTranslationError(error: unknown): TranslationServiceError {
  if (error instanceof TranslationServiceError) {
    return error;
  }

  const candidate: DuckTypedError =
    typeof error === "object" && error !== null ? (error as DuckTypedError) : {};

  const name = asOptionalString(candidate.name) ?? "";
  const rawCode = (asOptionalString(candidate.code) ?? "").toUpperCase();
  const httpStatus =
    asOptionalNumber(candidate.httpStatus) ??
    asOptionalNumber(candidate.status) ??
    asOptionalNumber(candidate.statusCode) ??
    asOptionalNumber(candidate.response?.status);
  const requestId = asOptionalString(candidate.requestId);
  const directRetryAfterMs = asOptionalNumber(candidate.retryAfterMs);
  const headers = candidate.headers ?? candidate.response?.headers;
  const parsedRetryAfterMs =
    directRetryAfterMs !== undefined && directRetryAfterMs >= 0
      ? Math.round(directRetryAfterMs)
      : parseRetryAfterMs(headers, candidate.errorDetails);

  const message =
    error instanceof Error
      ? error.message
      : asOptionalString(candidate.message) ??
        (typeof error === "string" && error.trim().length > 0
          ? error.trim()
          : DEFAULT_ERROR_MESSAGES.UNKNOWN);
  const lowerMessage = message.toLowerCase();

  // 1. Timeout check (must precede generic AbortError when timeout triggered an abort)
  const isTimeout =
    rawCode === "TIMEOUT" ||
    rawCode === "REQUEST_TIMEOUT" ||
    rawCode === "STREAM_TIMEOUT" ||
    rawCode === "SIGN_IN_TIMEOUT" ||
    rawCode === "OPENAI_COMPATIBLE_TIMEOUT" ||
    rawCode === "CHATGPT_TIMEOUT" ||
    rawCode === "ETIMEDOUT" ||
    httpStatus === 408 ||
    httpStatus === 504 ||
    lowerMessage.includes("tempo limite") ||
    lowerMessage.includes("demorou demais") ||
    lowerMessage.includes("timed out") ||
    lowerMessage.includes("timeout");

  if (isTimeout) {
    return new TranslationServiceError("TIMEOUT", message, {
      httpStatus,
      requestId,
      retryAfterMs: parsedRetryAfterMs,
      cause: error,
    });
  }

  // 2. Abort check
  const isAbort =
    name === "AbortError" ||
    name === "GoogleGenerativeAIAbortError" ||
    rawCode === "ABORTED" ||
    rawCode === "ERR_CANCELED" ||
    rawCode === "CANCELLED" ||
    rawCode === "CHATGPT_ABORTED";

  if (isAbort) {
    return new TranslationServiceError("ABORTED", message || DEFAULT_ERROR_MESSAGES.ABORTED, {
      httpStatus,
      requestId,
      cause: error,
    });
  }

  // 3. Usage limit / hard billing cap (fatal for batch)
  const isUsageLimitExceeded =
    rawCode === "USAGE_LIMIT_EXCEEDED" ||
    rawCode === "SUBSCRIPTION_SHARING_USAGE_LIMIT_EXCEEDED" ||
    rawCode === "CHATGPT_USAGE_LIMIT_EXCEEDED" ||
    rawCode === "INSUFFICIENT_QUOTA" ||
    rawCode === "BILLING_HARD_LIMIT" ||
    httpStatus === 402 ||
    lowerMessage.includes("subscription_sharing_usage_limit_exceeded") ||
    lowerMessage.includes("usage_limit_exceeded") ||
    lowerMessage.includes("usage limit exceeded") ||
    lowerMessage.includes("insufficient_quota") ||
    lowerMessage.includes("limite de uso do plano") ||
    lowerMessage.includes("credit balance is too low") ||
    lowerMessage.includes("exceeded your current quota");

  if (isUsageLimitExceeded) {
    return new TranslationServiceError("USAGE_LIMIT_EXCEEDED", message, {
      httpStatus,
      requestId,
      retryAfterMs: parsedRetryAfterMs,
      cause: error,
    });
  }

  // 4. Authentication / missing or invalid key (fatal for batch)
  const isAuthInvalid =
    rawCode === "AUTH_INVALID" ||
    rawCode === "AUTHENTICATION_ERROR" ||
    rawCode === "INVALID_API_KEY" ||
    rawCode === "INVALID_GRANT" ||
    rawCode === "REAUTH_REQUIRED" ||
    rawCode === "NOT_CONNECTED" ||
    rawCode === "GEMINI_INVALID_KEY" ||
    rawCode === "OPENAI_COMPATIBLE_INVALID_KEY" ||
    rawCode === "OPENAI_COMPATIBLE_MISSING_KEY" ||
    rawCode === "CHATGPT_AUTH_INVALID" ||
    rawCode === "CHATGPT_REAUTH_REQUIRED" ||
    rawCode === "CHATGPT_UNAUTHENTICATED" ||
    httpStatus === 401 ||
    lowerMessage.includes("api key not valid") ||
    lowerMessage.includes("invalid api key") ||
    lowerMessage.includes("api key do gemini nao configurada") ||
    lowerMessage.includes("configure sua") ||
    lowerMessage.includes("unauthorized") ||
    lowerMessage.includes("reauth");

  if (isAuthInvalid) {
    return new TranslationServiceError("AUTH_INVALID", message, {
      httpStatus: httpStatus ?? 401,
      requestId,
      cause: error,
    });
  }

  // 5. Forbidden (fatal for batch)
  const isForbidden =
    rawCode === "FORBIDDEN" ||
    rawCode === "PERMISSION_ERROR" ||
    rawCode === "SUBSCRIPTION_SHARING_UNSUPPORTED_CAPABILITY" ||
    rawCode === "GEMINI_FORBIDDEN" ||
    rawCode === "OPENAI_COMPATIBLE_FORBIDDEN" ||
    rawCode === "CHATGPT_FORBIDDEN" ||
    httpStatus === 403 ||
    lowerMessage.includes("permission denied") ||
    lowerMessage.includes("forbidden");

  if (isForbidden) {
    return new TranslationServiceError("FORBIDDEN", message, {
      httpStatus: httpStatus ?? 403,
      requestId,
      cause: error,
    });
  }

  // 6. Rate limit (429 / temporary quota)
  const isRateLimit =
    rawCode === "RATE_LIMIT" ||
    rawCode === "RATE_LIMIT_EXCEEDED" ||
    rawCode === "GEMINI_RATE_LIMIT" ||
    rawCode === "OPENAI_COMPATIBLE_RATE_LIMIT" ||
    rawCode === "CHATGPT_RATE_LIMIT" ||
    httpStatus === 429 ||
    lowerMessage.includes("too many requests") ||
    lowerMessage.includes("rate limit") ||
    lowerMessage.includes("rate_limit") ||
    lowerMessage.includes("resource_exhausted") ||
    lowerMessage.includes("muitas requisicoes") ||
    lowerMessage.includes(" 429") ||
    lowerMessage.startsWith("429");

  if (isRateLimit) {
    return new TranslationServiceError("RATE_LIMIT", message, {
      httpStatus: httpStatus ?? 429,
      requestId,
      retryAfterMs: parsedRetryAfterMs,
      cause: error,
    });
  }

  // 7. Empty response
  if (rawCode === "EMPTY_RESPONSE") {
    return new TranslationServiceError("EMPTY_RESPONSE", message, {
      httpStatus,
      requestId,
      cause: error,
    });
  }

  // 8. Bad request / payload issues (non-retryable for this page)
  const isBadRequest =
    rawCode === "BAD_REQUEST" ||
    rawCode === "INVALID_REQUEST_ERROR" ||
    rawCode === "GEMINI_BAD_REQUEST" ||
    rawCode === "OPENAI_COMPATIBLE_BAD_REQUEST" ||
    rawCode === "CHATGPT_BAD_REQUEST" ||
    httpStatus === 400 ||
    httpStatus === 413 ||
    httpStatus === 422;

  if (isBadRequest) {
    return new TranslationServiceError("BAD_REQUEST", message, {
      httpStatus,
      requestId,
      cause: error,
    });
  }

  // 9. Network / transient 5xx
  const isNetworkOrTransient =
    rawCode === "NETWORK" ||
    rawCode === "RESPONSES_NETWORK_ERROR" ||
    rawCode === "STREAM_INTERRUPTED" ||
    rawCode === "STREAM_READ_ERROR" ||
    rawCode === "RESPONSE_INCOMPLETE" ||
    rawCode === "SUBSCRIPTION_SHARING_USAGE_UNAVAILABLE" ||
    rawCode === "SERVER_ERROR" ||
    rawCode === "ECONNREFUSED" ||
    rawCode === "ECONNRESET" ||
    rawCode === "ENOTFOUND" ||
    httpStatus === 500 ||
    httpStatus === 502 ||
    httpStatus === 503 ||
    lowerMessage.includes("failed to fetch") ||
    lowerMessage.includes("fetch failed") ||
    lowerMessage.includes("networkerror") ||
    lowerMessage.includes("network error") ||
    lowerMessage.includes("econnrefused") ||
    lowerMessage.includes("connection refused") ||
    lowerMessage.includes("service unavailable");

  if (isNetworkOrTransient) {
    return new TranslationServiceError("NETWORK", message, {
      httpStatus,
      requestId,
      retryAfterMs: parsedRetryAfterMs,
      cause: error,
    });
  }

  return new TranslationServiceError("UNKNOWN", message, {
    httpStatus,
    requestId,
    retryAfterMs: parsedRetryAfterMs,
    cause: error,
  });
}
