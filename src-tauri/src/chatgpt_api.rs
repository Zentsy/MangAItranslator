use crate::chatgpt_oauth::{self, ChatGptErrorPayload, ChatGptOAuthState};
use futures_util::StreamExt;
use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::time::Duration;
use tauri::AppHandle;

pub const OPENAI_MODELS_ENDPOINT: &str = "https://api.openai.com/v1/models";
pub const OPENAI_RESPONSES_ENDPOINT: &str = "https://api.openai.com/v1/responses";

const MODELS_REQUEST_TIMEOUT: Duration = Duration::from_secs(25);
const RESPONSES_CONNECT_TIMEOUT: Duration = Duration::from_secs(60);
const SSE_CHUNK_IDLE_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_SSE_OUTPUT_BYTES: usize = 16 * 1024 * 1024; // 16 MiB cap

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptModelOption {
    pub slug: String,
    pub display_name: String,
    pub visibility: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptResponseRequest {
    pub model: String,
    pub instructions: String,
    pub input: Vec<Value>,
    pub text: Option<Value>,
    pub reasoning: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptStreamResponseOutput {
    pub text: String,
    pub request_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawModelsCatalog {
    #[serde(default)]
    models: Vec<RawModelEntry>,
}

#[derive(Debug, Deserialize)]
struct RawModelEntry {
    slug: Option<String>,
    display_name: Option<String>,
    visibility: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OpenAiErrorEnvelope {
    error: Option<OpenAiErrorInner>,
    detail: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct OpenAiErrorInner {
    code: Option<String>,
    message: Option<String>,
    param: Option<String>,
    #[serde(rename = "type")]
    error_type: Option<String>,
}

fn extract_request_id(headers: &reqwest::header::HeaderMap) -> Option<String> {
    headers
        .get("x-request-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn is_retryable_api_error(status: Option<u16>, code: &str) -> bool {
    if status == Some(429) {
        return false;
    }

    match code {
        "subscription_sharing_usage_limit_exceeded"
        | "subscription_sharing_unsupported_capability"
        | "invalid_request_error"
        | "invalid_api_key"
        | "authentication_error"
        | "permission_error"
        | "not_found_error" => false,
        "subscription_sharing_usage_unavailable"
        | "server_error"
        | "response_incomplete"
        | "stream_interrupted" => true,
        _ => matches!(status, Some(408 | 500 | 502 | 503 | 504)),
    }
}

pub fn parse_api_http_error(
    status: u16,
    body: &str,
    request_id: Option<String>,
) -> ChatGptErrorPayload {
    if let Ok(envelope) = serde_json::from_str::<OpenAiErrorEnvelope>(body) {
        if let Some(inner) = envelope.error {
            let code = inner
                .code
                .filter(|s| !s.trim().is_empty())
                .or_else(|| inner.error_type.filter(|s| !s.trim().is_empty()))
                .unwrap_or_else(|| format!("http_{}", status));
            let message = inner
                .message
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| format!("API OpenAI retornou HTTP {} ({}).", status, code));
            let retryable = is_retryable_api_error(Some(status), &code);
            return ChatGptErrorPayload::new(
                code,
                message,
                Some(status),
                inner.param.filter(|s| !s.trim().is_empty()),
                request_id,
                retryable,
            );
        }

        if let Some(detail) = envelope.detail {
            match detail {
                Value::String(msg) if !msg.trim().is_empty() => {
                    let code = if status == 429 {
                        "subscription_sharing_usage_limit_exceeded".to_string()
                    } else {
                        format!("http_{}", status)
                    };
                    let retryable = is_retryable_api_error(Some(status), &code);
                    return ChatGptErrorPayload::new(
                        code,
                        msg,
                        Some(status),
                        None,
                        request_id,
                        retryable,
                    );
                }
                Value::Object(map) => {
                    let code = map
                        .get("code")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(str::to_string)
                        .unwrap_or_else(|| format!("http_{}", status));
                    let message = map
                        .get("message")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(str::to_string)
                        .unwrap_or_else(|| {
                            format!("API OpenAI retornou HTTP {} ({}).", status, code)
                        });
                    let param = map
                        .get("param")
                        .and_then(|v| v.as_str())
                        .map(str::to_string);
                    let retryable = is_retryable_api_error(Some(status), &code);
                    return ChatGptErrorPayload::new(
                        code,
                        message,
                        Some(status),
                        param,
                        request_id,
                        retryable,
                    );
                }
                _ => {}
            }
        }
    }

    let code = format!("http_{}", status);
    let message = if body.trim().is_empty() {
        format!("API OpenAI retornou HTTP {}.", status)
    } else {
        format!(
            "API OpenAI retornou HTTP {}: {}",
            status,
            body.trim().chars().take(300).collect::<String>()
        )
    };
    let retryable = is_retryable_api_error(Some(status), &code);
    ChatGptErrorPayload::new(code, message, Some(status), None, request_id, retryable)
}

/// Parses OpenAI's `/v1/models` catalog for ChatGPT subscription-sharing tokens.
/// Filters strictly to `visibility == "list"` and preserves server ordering.
pub fn parse_models_catalog(json_bytes: &[u8]) -> Result<Vec<ChatGptModelOption>, ChatGptErrorPayload> {
    let catalog: RawModelsCatalog = serde_json::from_slice(json_bytes).map_err(|e| {
        ChatGptErrorPayload::internal(
            "models_parse_error",
            format!("Catálogo de modelos da OpenAI inválido: {}", e),
        )
    })?;

    let models = catalog
        .models
        .into_iter()
        .filter_map(|entry| {
            let slug = entry.slug?.trim().to_string();
            let visibility = entry.visibility?.trim().to_string();
            if slug.is_empty() || visibility != "list" {
                return None;
            }
            let display_name = entry
                .display_name
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| slug.clone());
            Some(ChatGptModelOption {
                slug,
                display_name,
                visibility,
            })
        })
        .collect();

    Ok(models)
}

/// Builds a sanitized OpenAI `/v1/responses` JSON body strictly honoring the SIWC token-sharing contract:
/// - `store: false` and `stream: true` are mandatory and hardcoded.
/// - Forbidden parameters (`temperature`, `top_p`, `max_output_tokens`, etc.) can never be injected.
/// - `role: "system"` messages inside `input` are rejected (system prompt MUST live in `instructions`).
pub fn build_responses_payload(req: &ChatGptResponseRequest) -> Result<Value, ChatGptErrorPayload> {
    let model = req.model.trim();
    if model.is_empty() {
        return Err(ChatGptErrorPayload::internal(
            "invalid_request_error",
            "Modelo ChatGPT não informado.",
        ));
    }

    if req.instructions.trim().is_empty() {
        return Err(ChatGptErrorPayload::internal(
            "invalid_request_error",
            "Campo 'instructions' é obrigatório para o endpoint /v1/responses.",
        ));
    }

    if req.input.is_empty() {
        return Err(ChatGptErrorPayload::internal(
            "invalid_request_error",
            "Campo 'input' não pode estar vazio.",
        ));
    }

    for item in &req.input {
        if let Some(role) = item.get("role").and_then(|v| v.as_str()) {
            if role.eq_ignore_ascii_case("system") {
                return Err(ChatGptErrorPayload::internal(
                    "invalid_request_error",
                    "Mensagens com role 'system' não são permitidas dentro de 'input'; utilize 'instructions'.",
                ));
            }
        }
    }

    let mut body = Map::new();
    body.insert("model".to_string(), Value::String(model.to_string()));
    body.insert(
        "instructions".to_string(),
        Value::String(req.instructions.clone()),
    );
    body.insert("input".to_string(), Value::Array(req.input.clone()));

    if let Some(ref text_cfg) = req.text {
        if !text_cfg.is_null() {
            body.insert("text".to_string(), text_cfg.clone());
        }
    }

    if let Some(ref reasoning_cfg) = req.reasoning {
        if !reasoning_cfg.is_null() {
            body.insert("reasoning".to_string(), reasoning_cfg.clone());
        }
    }

    // Mandatory contract flags for OpenAI SIWC Responses API
    body.insert("store".to_string(), Value::Bool(false));
    body.insert("stream".to_string(), Value::Bool(true));

    Ok(Value::Object(body))
}

/// Validates the HTTP Content-Type header for SSE responses.
/// Per OpenAI SIWC docs, an omitted Content-Type on a 200 response MUST be tolerated;
/// only reject when a Content-Type header IS present and does not contain `text/event-stream`.
pub fn validate_sse_content_type(content_type: Option<&str>) -> Result<(), ChatGptErrorPayload> {
    if let Some(ct) = content_type {
        let trimmed = ct.trim();
        if !trimmed.is_empty() && !trimmed.to_ascii_lowercase().contains("text/event-stream") {
            return Err(ChatGptErrorPayload::new(
                "unexpected_content_type",
                format!(
                    "Resposta inesperada do servidor OpenAI: esperado text/event-stream, recebido '{}'.",
                    trimmed
                ),
                Some(200),
                None,
                None,
                false,
            ));
        }
    }
    Ok(())
}

/// Incremental, chunk-boundary-safe SSE decoder for OpenAI `/v1/responses`.
pub struct SseStreamAccumulator {
    raw_buf: Vec<u8>,
    data_lines: Vec<String>,
    output_text: String,
    completed: bool,
    request_id: Option<String>,
}

impl SseStreamAccumulator {
    pub fn new(request_id: Option<String>) -> Self {
        Self {
            raw_buf: Vec::with_capacity(4096),
            data_lines: Vec::new(),
            output_text: String::new(),
            completed: false,
            request_id,
        }
    }

    /// Feeds raw bytes from the HTTP response stream into the accumulator.
    /// Returns `Ok(true)` once `response.completed` has been observed.
    pub fn push_bytes(&mut self, bytes: &[u8]) -> Result<bool, ChatGptErrorPayload> {
        self.raw_buf.extend_from_slice(bytes);

        let mut search_from = 0usize;
        while let Some(rel_pos) = self.raw_buf[search_from..].iter().position(|&b| b == b'\n') {
            let nl_pos = search_from + rel_pos;
            let mut line_slice = &self.raw_buf[search_from..nl_pos];
            if line_slice.ends_with(b"\r") {
                line_slice = &line_slice[..line_slice.len() - 1];
            }

            let line = String::from_utf8_lossy(line_slice).into_owned();
            search_from = nl_pos + 1;
            self.process_line(&line)?;
        }

        if search_from > 0 {
            self.raw_buf.drain(..search_from);
        }

        Ok(self.completed)
    }

    /// Flushes any trailing buffered data at stream EOF and verifies `response.completed` was received.
    pub fn finish(mut self) -> Result<String, ChatGptErrorPayload> {
        if !self.raw_buf.is_empty() {
            let mut trailing = std::mem::take(&mut self.raw_buf);
            if trailing.ends_with(b"\r") {
                trailing.pop();
            }
            let line = String::from_utf8_lossy(&trailing).into_owned();
            self.process_line(&line)?;
        }

        if !self.data_lines.is_empty() {
            self.flush_event_frame()?;
        }

        if !self.completed {
            return Err(ChatGptErrorPayload::new(
                "stream_interrupted",
                "A conexão SSE com o ChatGPT foi interrompida antes da conclusão da resposta.",
                None,
                None,
                self.request_id,
                true,
            ));
        }

        Ok(self.output_text)
    }

    fn process_line(&mut self, line: &str) -> Result<(), ChatGptErrorPayload> {
        if line.is_empty() {
            return self.flush_event_frame();
        }

        // SSE comment line
        if line.starts_with(':') {
            return Ok(());
        }

        if let Some(rest) = line.strip_prefix("data:") {
            let payload = rest.strip_prefix(' ').unwrap_or(rest);
            self.data_lines.push(payload.to_string());
        }

        Ok(())
    }

    fn flush_event_frame(&mut self) -> Result<(), ChatGptErrorPayload> {
        if self.data_lines.is_empty() {
            return Ok(());
        }

        let joined = self.data_lines.join("\n");
        self.data_lines.clear();

        let trimmed = joined.trim();
        if trimmed.is_empty() || trimmed == "[DONE]" {
            return Ok(());
        }

        let event: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(_) => {
                // Ignore non-JSON control frames safely
                return Ok(());
            }
        };

        let event_type = event.get("type").and_then(|v| v.as_str()).unwrap_or("");
        match event_type {
            "response.output_text.delta" => {
                if let Some(delta) = event.get("delta").and_then(|v| v.as_str()) {
                    if self.output_text.len() + delta.len() > MAX_SSE_OUTPUT_BYTES {
                        return Err(ChatGptErrorPayload::new(
                            "response_too_large",
                            "A resposta do ChatGPT excedeu o limite seguro de 16 MiB.",
                            Some(200),
                            None,
                            self.request_id.clone(),
                            false,
                        ));
                    }
                    self.output_text.push_str(delta);
                }
            }
            "response.completed" => {
                // Fallback if a model delivered text inside response.output without prior deltas
                if self.output_text.is_empty() {
                    if let Some(fallback) = extract_completed_output_text(&event) {
                        if fallback.len() <= MAX_SSE_OUTPUT_BYTES {
                            self.output_text.push_str(&fallback);
                        }
                    }
                }
                self.completed = true;
            }
            "response.failed" => {
                let err_obj = event
                    .get("response")
                    .and_then(|r| r.get("error"))
                    .or_else(|| event.get("error"));
                return Err(build_sse_error_payload(
                    err_obj,
                    "response_failed",
                    "A geração no ChatGPT falhou durante o streaming.",
                    self.request_id.clone(),
                ));
            }
            "error" => {
                let err_obj = event.get("error").or(Some(&event));
                return Err(build_sse_error_payload(
                    err_obj,
                    "stream_error",
                    "Erro retornado pelo servidor durante o streaming ChatGPT.",
                    self.request_id.clone(),
                ));
            }
            "response.incomplete" => {
                let reason = event
                    .get("response")
                    .and_then(|r| r.get("incomplete_details"))
                    .and_then(|d| d.get("reason"))
                    .and_then(|r| r.as_str())
                    .unwrap_or("unknown");
                return Err(ChatGptErrorPayload::new(
                    "response_incomplete",
                    format!("Resposta do ChatGPT ficou incompleta (motivo: {}).", reason),
                    Some(200),
                    None,
                    self.request_id.clone(),
                    true,
                ));
            }
            _ => {}
        }

        Ok(())
    }
}

fn extract_completed_output_text(event: &Value) -> Option<String> {
    let outputs = event.get("response")?.get("output")?.as_array()?;
    let mut parts = Vec::new();
    for item in outputs {
        if let Some(contents) = item.get("content").and_then(|c| c.as_array()) {
            for content in contents {
                if content.get("type").and_then(|t| t.as_str()) == Some("output_text") {
                    if let Some(text) = content.get("text").and_then(|t| t.as_str()) {
                        if !text.is_empty() {
                            parts.push(text);
                        }
                    }
                }
            }
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("\n"))
    }
}

fn build_sse_error_payload(
    err_obj: Option<&Value>,
    default_code: &str,
    default_msg: &str,
    request_id: Option<String>,
) -> ChatGptErrorPayload {
    let code = err_obj
        .and_then(|e| e.get("code"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| default_code.to_string());

    let message = err_obj
        .and_then(|e| e.get("message"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| default_msg.to_string());

    let param = err_obj
        .and_then(|e| e.get("param"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(str::to_string);

    let retryable = is_retryable_api_error(Some(200), &code);

    ChatGptErrorPayload::new(code, message, Some(200), param, request_id, retryable)
}

async fn fetch_models_once(
    client: &reqwest::Client,
    access_token: &str,
) -> Result<Vec<ChatGptModelOption>, ChatGptErrorPayload> {
    let response = client
        .get(OPENAI_MODELS_ENDPOINT)
        .header(AUTHORIZATION, format!("Bearer {}", access_token))
        .header(ACCEPT, "application/json")
        .timeout(MODELS_REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|e| {
            ChatGptErrorPayload::new(
                "models_network_error",
                format!("Falha de rede ao listar modelos do ChatGPT: {}", e),
                None,
                None,
                None,
                true,
            )
        })?;

    let status = response.status().as_u16();
    let request_id = extract_request_id(response.headers());
    let body_bytes = response.bytes().await.map_err(|e| {
        ChatGptErrorPayload::new(
            "models_read_error",
            format!("Falha ao ler resposta de modelos do ChatGPT: {}", e),
            Some(status),
            None,
            request_id.clone(),
            true,
        )
    })?;

    if !(200..300).contains(&status) {
        let body_str = String::from_utf8_lossy(&body_bytes);
        return Err(parse_api_http_error(status, &body_str, request_id));
    }

    parse_models_catalog(&body_bytes)
}

pub async fn list_models(
    app: &AppHandle,
    state: &ChatGptOAuthState,
) -> Result<Vec<ChatGptModelOption>, ChatGptErrorPayload> {
    let token = chatgpt_oauth::ensure_fresh_access_token(app, state, false).await?;
    match fetch_models_once(state.http_client(), &token).await {
        Ok(models) => Ok(models),
        Err(err) if err.status == Some(401) => {
            let refreshed = chatgpt_oauth::ensure_fresh_access_token(app, state, true).await?;
            fetch_models_once(state.http_client(), &refreshed).await
        }
        Err(err) => Err(err),
    }
}

async fn send_stream_response_once(
    client: &reqwest::Client,
    access_token: &str,
    payload: &Value,
) -> Result<ChatGptStreamResponseOutput, ChatGptErrorPayload> {
    let response = tokio::time::timeout(
        RESPONSES_CONNECT_TIMEOUT,
        client
            .post(OPENAI_RESPONSES_ENDPOINT)
            .header(AUTHORIZATION, format!("Bearer {}", access_token))
            .header(CONTENT_TYPE, "application/json")
            .header(ACCEPT, "text/event-stream")
            .json(payload)
            .send(),
    )
    .await
    .map_err(|_| {
        ChatGptErrorPayload::new(
            "request_timeout",
            "Tempo limite excedido aguardando resposta inicial da API OpenAI.",
            None,
            None,
            None,
            true,
        )
    })?
    .map_err(|e| {
        ChatGptErrorPayload::new(
            "responses_network_error",
            format!("Falha de rede ao enviar requisição ao ChatGPT: {}", e),
            None,
            None,
            None,
            true,
        )
    })?;

    let status = response.status().as_u16();
    let request_id = extract_request_id(response.headers());

    if !(200..300).contains(&status) {
        let body = response.text().await.unwrap_or_default();
        return Err(parse_api_http_error(status, &body, request_id));
    }

    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok());
    validate_sse_content_type(content_type)?;

    let mut accumulator = SseStreamAccumulator::new(request_id.clone());
    let mut byte_stream = response.bytes_stream();

    while let Some(next_chunk) = tokio::time::timeout(SSE_CHUNK_IDLE_TIMEOUT, byte_stream.next())
        .await
        .map_err(|_| {
            ChatGptErrorPayload::new(
                "stream_timeout",
                "Tempo limite de inatividade excedido durante o streaming SSE do ChatGPT.",
                None,
                None,
                request_id.clone(),
                true,
            )
        })?
    {
        let chunk = next_chunk.map_err(|e| {
            ChatGptErrorPayload::new(
                "stream_read_error",
                format!("Erro de transporte durante o streaming SSE: {}", e),
                None,
                None,
                request_id.clone(),
                true,
            )
        })?;

        if accumulator.push_bytes(&chunk)? {
            break;
        }
    }

    let text = accumulator.finish()?;
    Ok(ChatGptStreamResponseOutput { text, request_id })
}

pub async fn stream_response(
    app: &AppHandle,
    state: &ChatGptOAuthState,
    request: ChatGptResponseRequest,
) -> Result<ChatGptStreamResponseOutput, ChatGptErrorPayload> {
    let payload = build_responses_payload(&request)?;
    let token = chatgpt_oauth::ensure_fresh_access_token(app, state, false).await?;

    match send_stream_response_once(state.http_client(), &token, &payload).await {
        Ok(output) => Ok(output),
        Err(err) if err.status == Some(401) => {
            let refreshed = chatgpt_oauth::ensure_fresh_access_token(app, state, true).await?;
            send_stream_response_once(state.http_client(), &refreshed, &payload).await
        }
        Err(err) => Err(err),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn responses_payload_enforces_contract_and_excludes_forbidden_fields() {
        let req = ChatGptResponseRequest {
            model: "gpt-5.4-mini".to_string(),
            instructions: "Translate manga speech bubbles into PT-BR JSON.".to_string(),
            input: vec![json!({
                "role": "user",
                "content": [
                    { "type": "input_text", "text": "Translate this page." },
                    { "type": "input_image", "image_url": "data:image/jpeg;base64,/9j/4AAQ", "detail": "high" }
                ]
            })],
            text: Some(json!({
                "format": {
                    "type": "json_schema",
                    "name": "mangai_translation_blocks",
                    "strict": true,
                    "schema": { "type": "object", "properties": {}, "required": [], "additionalProperties": false }
                }
            })),
            reasoning: Some(json!({ "effort": "medium" })),
        };

        let payload = build_responses_payload(&req).expect("payload should build");
        let obj = payload.as_object().expect("JSON object");

        assert_eq!(obj.get("store"), Some(&json!(false)));
        assert_eq!(obj.get("stream"), Some(&json!(true)));
        assert_eq!(obj.get("model"), Some(&json!("gpt-5.4-mini")));
        assert_eq!(
            obj.get("instructions"),
            Some(&json!("Translate manga speech bubbles into PT-BR JSON."))
        );
        assert_eq!(
            obj["input"][0]["content"][1]["type"],
            json!("input_image")
        );
        assert_eq!(
            obj["input"][0]["content"][1]["detail"],
            json!("high")
        );

        let forbidden_keys = [
            "temperature",
            "top_p",
            "top_logprobs",
            "max_output_tokens",
            "max_tool_calls",
            "truncation",
            "user",
            "metadata",
            "background",
            "conversation",
            "previous_response_id",
            "moderation",
            "multi_agent",
            "prompt",
            "prompt_cache_retention",
            "safety_identifier",
        ];
        for key in forbidden_keys {
            assert!(
                !obj.contains_key(key),
                "forbidden parameter '{}' MUST NEVER appear in /v1/responses body",
                key
            );
        }

        // System role inside `input` must be rejected
        let bad_req = ChatGptResponseRequest {
            model: "gpt-5.4-mini".to_string(),
            instructions: "System prompt".to_string(),
            input: vec![json!({ "role": "system", "content": "Illegal system message" })],
            text: None,
            reasoning: None,
        };
        assert!(build_responses_payload(&bad_req).is_err());
    }

    #[test]
    fn model_catalog_parser_filters_visibility_list_and_preserves_order() {
        let raw = br#"{
            "models": [
                { "slug": "gpt-5.4", "display_name": "GPT-5.4", "visibility": "list" },
                { "slug": "internal-hidden", "display_name": "Hidden", "visibility": "hide" },
                { "slug": "gpt-5.4-mini", "display_name": "GPT-5.4 Mini", "visibility": "list" },
                { "slug": "legacy-model", "display_name": "Legacy", "visibility": "none" },
                { "slug": "gpt-4o", "display_name": "GPT-4o", "visibility": "list" }
            ]
        }"#;

        let parsed = parse_models_catalog(raw).expect("catalog should parse");
        let slugs: Vec<&str> = parsed.iter().map(|m| m.slug.as_str()).collect();
        assert_eq!(slugs, vec!["gpt-5.4", "gpt-5.4-mini", "gpt-4o"]);
        assert_eq!(parsed[1].display_name, "GPT-5.4 Mini");
        assert_eq!(parsed[1].visibility, "list");
    }

    #[test]
    fn sse_content_type_tolerates_omitted_and_rejects_json() {
        assert!(validate_sse_content_type(None).is_ok());
        assert!(validate_sse_content_type(Some("")).is_ok());
        assert!(validate_sse_content_type(Some("text/event-stream")).is_ok());
        assert!(validate_sse_content_type(Some("text/event-stream; charset=utf-8")).is_ok());
        assert!(validate_sse_content_type(Some("application/json")).is_err());
    }

    #[test]
    fn sse_parser_accumulates_chunked_deltas_and_completes() {
        let mut acc = SseStreamAccumulator::new(Some("req_123".to_string()));

        // Intentionally split across lines, CRLF, comments, and UTF-8 bytes
        let chunks: &[&[u8]] = &[
            b": keep-alive comment\r\n\r\n",
            b"event: response.output_text.delta\r\ndata: {\"type\":\"response.output_text.del",
            b"ta\",\"delta\":\"{\\\"translations\\\":[{\\\"text\\\":\\\"Ol\xC3",
            b"\xA1 mundo!\\\",\\\"type\\\":\\\"none\\\"}]}\"}\r\n\r\n",
            b"data: {\"type\":\"response.completed\",\"response\":{\"id\":\"resp_1\"}}\n\n",
            b"data: [DONE]\n\n",
        ];

        let mut saw_completed = false;
        for chunk in chunks {
            if acc.push_bytes(chunk).expect("chunk should parse") {
                saw_completed = true;
            }
        }
        assert!(saw_completed);

        let text = acc.finish().expect("completed stream should succeed");
        assert_eq!(
            text,
            r#"{"translations":[{"text":"Olá mundo!","type":"none"}]}"#
        );
    }

    #[test]
    fn sse_parser_surfaces_midstream_usage_limit_non_retryable() {
        let mut acc = SseStreamAccumulator::new(Some("req_limit".to_string()));

        let frame = concat!(
            "data: {\"type\":\"response.output_text.delta\",\"delta\":\"partial\"}\n\n",
            "data: {\"type\":\"response.failed\",\"response\":{\"error\":{\"code\":\"subscription_sharing_usage_limit_exceeded\",\"message\":\"Usage limit reached for your ChatGPT plan.\"}}}\n\n"
        );

        let err = acc
            .push_bytes(frame.as_bytes())
            .expect_err("response.failed must return typed error");
        assert_eq!(err.code, "subscription_sharing_usage_limit_exceeded");
        assert!(!err.retryable, "usage limit error MUST NOT be retryable");
        assert_eq!(err.request_id.as_deref(), Some("req_limit"));
    }

    #[test]
    fn sse_parser_rejects_eof_without_response_completed() {
        let mut acc = SseStreamAccumulator::new(Some("req_eof".to_string()));
        acc.push_bytes(
            b"data: {\"type\":\"response.output_text.delta\",\"delta\":\"truncated\"}\n\n",
        )
        .expect("delta parses");

        let err = acc
            .finish()
            .expect_err("EOF without response.completed MUST error");
        assert_eq!(err.code, "stream_interrupted");
        assert!(err.retryable);
    }

    #[test]
    fn http_429_is_never_retryable() {
        let err = parse_api_http_error(
            429,
            r#"{"error":{"code":"rate_limit_exceeded","message":"Too many requests"}}"#,
            Some("req_429".to_string()),
        );
        assert_eq!(err.status, Some(429));
        assert!(!err.retryable, "HTTP 429 MUST NEVER be marked retryable");
    }
}
