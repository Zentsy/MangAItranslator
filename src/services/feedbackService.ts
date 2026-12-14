import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { APP_VERSION_LABEL } from "@/config/version";
import { isTauriRuntime } from "@/services/platformService";

export type FeedbackCategory = "bug" | "suggestion" | "praise";

export interface FeedbackDiagnostics {
  appVersion: string;
  platform: string;
  engine: string;
  model: string;
}

export interface SubmitFeedbackInput {
  category: FeedbackCategory;
  title: string;
  message: string;
  contact?: string;
  includeDiagnostics: boolean;
  diagnostics: FeedbackDiagnostics;
}

export interface SubmitFeedbackResult {
  ok: boolean;
  issueNumber?: number | null;
  issueUrl?: string | null;
  error?: string;
}

export const DEFAULT_FEEDBACK_ENDPOINT =
  "https://mangai-feedback.zentsyastros.workers.dev/api/feedback";

export const GITHUB_ISSUES_NEW_URL =
  "https://github.com/Zentsy/MangAItranslator/issues/new";

const COOLDOWN_KEY = "mangai_last_feedback_ts";
const COOLDOWN_MS = 60_000;

export function getFeedbackEndpoint(): string {
  const envUrl = import.meta.env.VITE_FEEDBACK_API_URL as string | undefined;
  return envUrl && envUrl.trim().length > 0
    ? envUrl.trim()
    : DEFAULT_FEEDBACK_ENDPOINT;
}

export function getRemainingCooldownSeconds(): number {
  try {
    const raw = localStorage.getItem(COOLDOWN_KEY);
    if (!raw) return 0;
    const elapsed = Date.now() - Number(raw);
    if (!Number.isFinite(elapsed) || elapsed >= COOLDOWN_MS) return 0;
    return Math.ceil((COOLDOWN_MS - elapsed) / 1000);
  } catch {
    return 0;
  }
}

export function buildGitHubIssueFallbackUrl(input: SubmitFeedbackInput): string {
  const prefix =
    input.category === "bug"
      ? "[Bug]"
      : input.category === "suggestion"
        ? "[Ideia]"
        : "[Feedback]";
  const title = `${prefix} ${input.title.trim() || "Feedback do MangAI"}`;

  const bodyLines = [input.message.trim()];
  if (input.includeDiagnostics) {
    bodyLines.push(
      "",
      "---",
      `Versão: ${input.diagnostics.appVersion || APP_VERSION_LABEL}`,
      `Plataforma: ${input.diagnostics.platform}`,
      `Motor: ${input.diagnostics.engine} (${input.diagnostics.model})`
    );
  }

  const params = new URLSearchParams({
    title,
    body: bodyLines.join("\n"),
    labels:
      input.category === "bug"
        ? "user-feedback,bug"
        : input.category === "suggestion"
          ? "user-feedback,enhancement"
          : "user-feedback,feedback",
  });

  return `${GITHUB_ISSUES_NEW_URL}?${params.toString()}`;
}

export async function submitFeedback(
  input: SubmitFeedbackInput
): Promise<SubmitFeedbackResult> {
  const remaining = getRemainingCooldownSeconds();
  if (remaining > 0) {
    return {
      ok: false,
      error: `Aguarde ${remaining}s antes de enviar outro feedback.`,
    };
  }

  const title = input.title.trim();
  const message = input.message.trim();
  if (title.length < 4) {
    return { ok: false, error: "Escreva um título um pouco mais claro (mín. 4 letras)." };
  }
  if (message.length < 10) {
    return {
      ok: false,
      error: "Conte um pouco mais de detalhe na mensagem (mín. 10 letras).",
    };
  }

  const endpoint = getFeedbackEndpoint();
  const payload = {
    category: input.category,
    title,
    message,
    contact: input.contact?.trim() || undefined,
    website: "", // Honeypot
    diagnostics: input.includeDiagnostics ? input.diagnostics : undefined,
  };

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);

  try {
    const httpFetch = isTauriRuntime() ? tauriFetch : window.fetch;
    const response = await httpFetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      issueNumber?: number | null;
      issueUrl?: string | null;
      error?: string;
    };

    if (!response.ok || !data.ok) {
      return {
        ok: false,
        error:
          data.error ||
          "O servidor de feedback não respondeu como esperado. Você também pode abrir direto no GitHub.",
      };
    }

    try {
      localStorage.setItem(COOLDOWN_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }

    return {
      ok: true,
      issueNumber: data.issueNumber ?? null,
      issueUrl: data.issueUrl ?? null,
    };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      error: isAbort
        ? "Demorou demais pra enviar. Verifique sua internet ou tente de novo."
        : "Não consegui alcançar o servidor de feedback agora. Você pode tentar de novo ou abrir direto no GitHub.",
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
