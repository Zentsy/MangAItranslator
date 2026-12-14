export interface Env {
  GITHUB_TOKEN: string;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  RATE_LIMIT_MAX_PER_HOUR?: string;
}

type FeedbackCategory = "bug" | "suggestion" | "praise";

interface FeedbackPayload {
  category: FeedbackCategory;
  title: string;
  message: string;
  contact?: string;
  website?: string; // Honeypot field (must stay empty)
  diagnostics?: {
    appVersion?: string;
    platform?: string;
    engine?: string;
    model?: string;
  };
}

const MAX_BODY_BYTES = 16 * 1024; // 16 KB hard limit to avoid unbounded buffering

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/\r\n/g, "\n")
    .replace(/\0/g, "")
    .trim()
    .slice(0, maxLen);
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return null;
  }

  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(combined);
}

async function checkRateLimit(
  request: Request,
  maxPerHour: number
): Promise<{ allowed: boolean; remaining: number }> {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const cache = caches.default;
  const hourBucket = Math.floor(Date.now() / (60 * 60 * 1000));
  const cacheKey = new Request(`https://rate-limit.mangai.internal/v1/${encodeURIComponent(ip)}/${hourBucket}`);

  const existing = await cache.match(cacheKey);
  const currentCount = existing ? Number(await existing.text()) || 0 : 0;

  if (currentCount >= maxPerHour) {
    return { allowed: false, remaining: 0 };
  }

  const nextCount = currentCount + 1;
  await cache.put(
    cacheKey,
    new Response(String(nextCount), {
      headers: { "Cache-Control": "max-age=3600" },
    })
  );

  return { allowed: true, remaining: Math.max(0, maxPerHour - nextCount) };
}

function buildIssueContent(payload: FeedbackPayload): {
  title: string;
  body: string;
  labels: string[];
} {
  const categoryMeta: Record<
    FeedbackCategory,
    { prefix: string; label: string; emoji: string }
  > = {
    bug: { prefix: "[Bug]", label: "bug", emoji: "🐛" },
    suggestion: { prefix: "[Ideia]", label: "enhancement", emoji: "💡" },
    praise: { prefix: "[Feedback]", label: "feedback", emoji: "💬" },
  };

  const meta = categoryMeta[payload.category];
  const issueTitle = `${meta.prefix} ${payload.title}`;

  const lines: string[] = [
    `### ${meta.emoji} Enviado direto pelo MangAI Translator`,
    "",
    payload.message,
    "",
  ];

  if (payload.contact) {
    lines.push(`**Contato opcional:** \`${payload.contact}\``, "");
  }

  const diag = payload.diagnostics;
  if (diag && (diag.appVersion || diag.platform || diag.engine || diag.model)) {
    lines.push(
      "---",
      "#### Contexto do app (enviado pelo usuário)",
      `- **Versão:** \`${diag.appVersion || "desconhecida"}\``,
      `- **Plataforma:** \`${diag.platform || "desconhecida"}\``,
      `- **Motor ativo:** \`${diag.engine || "não informado"}\``,
      `- **Modelo:** \`${diag.model || "não informado"}\``
    );
  } else {
    lines.push("---", "_Usuário optou por enviar sem dados do sistema._");
  }

  const labels = ["user-feedback", meta.label];
  const platformLower = (diag?.platform || "").toLowerCase();
  if (platformLower.includes("android")) {
    labels.push("android");
  } else if (platformLower.includes("win") || platformLower.includes("desktop")) {
    labels.push("desktop");
  }

  return {
    title: issueTitle,
    body: lines.join("\n"),
    labels,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse({ ok: true, service: "mangai-feedback" });
    }

    if (request.method !== "POST" || (url.pathname !== "/" && url.pathname !== "/api/feedback")) {
      return jsonResponse({ ok: false, error: "Rota não encontrada." }, 404);
    }

    if (!env.GITHUB_TOKEN) {
      console.error(JSON.stringify({ event: "missing_github_token" }));
      return jsonResponse(
        { ok: false, error: "Serviço de feedback temporariamente indisponível." },
        503
      );
    }

    const rawText = await readBoundedText(request, MAX_BODY_BYTES);
    if (rawText === null) {
      return jsonResponse({ ok: false, error: "Mensagem grande demais." }, 413);
    }

    let rawJson: Record<string, unknown>;
    try {
      rawJson = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return jsonResponse({ ok: false, error: "Formato inválido." }, 400);
    }

    // Honeypot anti-bot: silently pretend success
    if (typeof rawJson.website === "string" && rawJson.website.trim().length > 0) {
      return jsonResponse({ ok: true, issueNumber: 0 });
    }

    const categoryRaw = rawJson.category;
    const category: FeedbackCategory =
      categoryRaw === "bug" || categoryRaw === "suggestion" || categoryRaw === "praise"
        ? categoryRaw
        : "bug";

    const title = sanitizeText(rawJson.title, 120);
    const message = sanitizeText(rawJson.message, 4000);
    const contact = sanitizeText(rawJson.contact, 100);

    if (title.length < 4 || message.length < 10) {
      return jsonResponse(
        { ok: false, error: "Escreva um título e uma descrição um pouco mais detalhados." },
        400
      );
    }

    const maxPerHour = Math.max(1, Number(env.RATE_LIMIT_MAX_PER_HOUR || "4") || 4);
    const rate = await checkRateLimit(request, maxPerHour);
    if (!rate.allowed) {
      return jsonResponse(
        { ok: false, error: "Muitos envios seguidos. Aguarde um pouco antes de mandar outro." },
        429
      );
    }

    const rawDiag =
      rawJson.diagnostics && typeof rawJson.diagnostics === "object"
        ? (rawJson.diagnostics as Record<string, unknown>)
        : undefined;

    const payload: FeedbackPayload = {
      category,
      title,
      message,
      contact: contact || undefined,
      diagnostics: rawDiag
        ? {
            appVersion: sanitizeText(rawDiag.appVersion, 32),
            platform: sanitizeText(rawDiag.platform, 48),
            engine: sanitizeText(rawDiag.engine, 48),
            model: sanitizeText(rawDiag.model, 80),
          }
        : undefined,
    };

    const { title: issueTitle, body: issueBody, labels } = buildIssueContent(payload);
    const owner = env.GITHUB_OWNER || "Zentsy";
    const repo = env.GITHUB_REPO || "MangAItranslator";

    const ghResponse = await fetch(`https://api.github.com/repos/${owner}/${repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "MangAI-Feedback-Worker/1.0",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: issueTitle,
        body: issueBody,
        labels,
      }),
    });

    if (!ghResponse.ok) {
      const errText = await ghResponse.text().catch(() => "");
      console.error(
        JSON.stringify({
          event: "github_issue_error",
          status: ghResponse.status,
          detail: errText.slice(0, 300),
        })
      );
      return jsonResponse(
        { ok: false, error: "Não foi possível registrar seu feedback agora. Tente novamente em instantes." },
        502
      );
    }

    const created = (await ghResponse.json()) as { number?: number; html_url?: string };
    console.log(
      JSON.stringify({
        event: "feedback_created",
        category,
        issueNumber: created.number,
      })
    );

    return jsonResponse(
      {
        ok: true,
        issueNumber: created.number ?? null,
        issueUrl: created.html_url ?? null,
      },
      201
    );
  },
};
