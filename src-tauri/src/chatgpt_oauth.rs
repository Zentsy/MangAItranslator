use crate::chatgpt_vault::{
    self, ChatGptProfileSummary, ChatGptSessionState, PendingRegistration, StoredCredentials,
    StoredIdentity, StoredProfile, VaultData,
};
use base64::engine::general_purpose::{STANDARD as BASE64_STANDARD, URL_SAFE_NO_PAD};
use base64::Engine as _;
use ring::digest::{digest, SHA256};
use ring::rand::{SecureRandom, SystemRandom};
use ring::signature::{RsaPublicKeyComponents, RSA_PKCS1_2048_8192_SHA256};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Mutex, Notify};
use url::Url;
use uuid::Uuid;

pub const OPENAI_ISSUER: &str = "https://auth.openai.com";
pub const OPENAI_DISCOVERY_URL: &str = "https://auth.openai.com/.well-known/openid-configuration";
pub const OPENAI_RESOURCE: &str = "https://api.openai.com/v1";
pub const OPENAI_SCOPES: &str =
    "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
pub const DYNAMIC_AGENT_CLIENT_ID: &str = "dynamic_agent_client";
pub const AGENT_NAME_HINT: &str = "MangAI Translator";
pub const DIRECT_USE_SCOPE: &str = "chatgpt.tokens.use.direct";

const OPENAI_AUTH_ORIGIN_PREFIX: &str = "https://auth.openai.com/";
const DEFAULT_REVOCATION_ENDPOINT: &str = "https://auth.openai.com/api/accounts/oauth/revoke";
const PREFERRED_LOOPBACK_PORT: u16 = 8787;
const DISCOVERY_CACHE_TTL: Duration = Duration::from_secs(3600);
const JWKS_CACHE_TTL: Duration = Duration::from_secs(3600);
const OAUTH_CALLBACK_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const HTTP_CONTROL_TIMEOUT: Duration = Duration::from_secs(25);
const CLOCK_SKEW_SECS: i64 = 5;
const ACCESS_TOKEN_REFRESH_MARGIN_SECS: i64 = 60;
const MAX_CALLBACK_REQUEST_BYTES: usize = 16 * 1024;
const CALLBACK_REPLACE_SCRIPT: &str = r#"history.replaceState(null, "", "/auth/complete");"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptErrorPayload {
    pub code: String,
    pub message: String,
    pub status: Option<u16>,
    pub param: Option<String>,
    pub request_id: Option<String>,
    pub retryable: bool,
}

impl ChatGptErrorPayload {
    pub fn new(
        code: impl Into<String>,
        message: impl Into<String>,
        status: Option<u16>,
        param: Option<String>,
        request_id: Option<String>,
        retryable: bool,
    ) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            status,
            param,
            request_id,
            retryable,
        }
    }

    pub fn internal(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::new(code, message, None, None, None, false)
    }

    pub fn to_json_string(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| {
            format!(
                r#"{{"code":"{}","message":"{}","status":null,"param":null,"requestId":null,"retryable":false}}"#,
                self.code,
                self.message.replace('"', "'")
            )
        })
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptSignInOptions {
    pub new_profile: Option<bool>,
    pub profile_id: Option<String>,
    pub reconsent: Option<bool>,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptDisconnectResponse {
    pub session: ChatGptSessionState,
    pub revoked_remotely: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OidcDiscovery {
    pub issuer: String,
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub revocation_endpoint: Option<String>,
    pub jwks_uri: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct JwkKey {
    pub kty: String,
    pub kid: Option<String>,
    pub alg: Option<String>,
    #[serde(rename = "use")]
    pub key_use: Option<String>,
    pub n: Option<String>,
    pub e: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct JwksDocument {
    keys: Vec<JwkKey>,
}

struct CachedDiscovery {
    doc: OidcDiscovery,
    fetched_at: Instant,
}

struct CachedJwks {
    keys: Vec<JwkKey>,
    fetched_at: Instant,
}

pub struct ChatGptOAuthState {
    http_client: reqwest::Client,
    discovery_cache: Mutex<Option<CachedDiscovery>>,
    jwks_cache: Mutex<Option<CachedJwks>>,
    refresh_mutex: Mutex<()>,
    sign_in_cancel: Mutex<Option<Arc<Notify>>>,
}

impl ChatGptOAuthState {
    pub fn new() -> Result<Self, String> {
        let http_client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .user_agent(concat!("MangAI-Translator/", env!("CARGO_PKG_VERSION")))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| format!("Falha ao inicializar cliente HTTP ChatGPT: {}", e))?;

        Ok(Self {
            http_client,
            discovery_cache: Mutex::new(None),
            jwks_cache: Mutex::new(None),
            refresh_mutex: Mutex::new(()),
            sign_in_cancel: Mutex::new(None),
        })
    }

    pub fn http_client(&self) -> &reqwest::Client {
        &self.http_client
    }

    pub async fn cancel_sign_in(&self) {
        let mut guard = self.sign_in_cancel.lock().await;
        if let Some(notify) = guard.take() {
            notify.notify_waiters();
        }
    }

    async fn begin_sign_in_cancel_handle(&self) -> Arc<Notify> {
        let mut guard = self.sign_in_cancel.lock().await;
        if let Some(previous) = guard.take() {
            previous.notify_waiters();
        }
        let notify = Arc::new(Notify::new());
        *guard = Some(Arc::clone(&notify));
        notify
    }

    async fn clear_sign_in_cancel_handle(&self, handle: &Arc<Notify>) {
        let mut guard = self.sign_in_cancel.lock().await;
        if let Some(current) = guard.as_ref() {
            if Arc::ptr_eq(current, handle) {
                *guard = None;
            }
        }
    }
}

#[derive(Debug, Clone)]
pub struct AuthorizeUrlParams<'a> {
    pub authorization_endpoint: &'a str,
    pub redirect_uri: &'a str,
    pub state: &'a str,
    pub nonce: &'a str,
    pub code_challenge: &'a str,
    pub host_id: Option<&'a str>,
    pub existing_client_id: Option<&'a str>,
    pub login_hint: Option<&'a str>,
    pub reconsent: bool,
}

#[derive(Debug, Clone)]
pub struct OAuthCallbackResult {
    pub code: String,
    pub client_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedIdToken {
    pub sub: String,
    pub name: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug)]
pub enum IdTokenVerifyError {
    UnknownKid(Option<String>),
    Invalid(String),
}

#[derive(Debug, Deserialize)]
struct JwtHeader {
    alg: String,
    kid: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum AudClaim {
    Single(String),
    Multiple(Vec<String>),
}

#[derive(Debug, Deserialize)]
struct IdTokenClaims {
    iss: Option<String>,
    sub: Option<String>,
    aud: Option<AudClaim>,
    azp: Option<String>,
    exp: Option<i64>,
    iat: Option<i64>,
    nonce: Option<String>,
    name: Option<String>,
    email: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenEndpointResponse {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
    expires_in: Option<i64>,
    scope: Option<String>,
    earliest_refresh_at: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct OAuthErrorBody {
    error: Option<serde_json::Value>,
    error_description: Option<String>,
    error_reason: Option<String>,
    message: Option<String>,
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn now_unix_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[allow(deprecated)]
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    ring::constant_time::verify_slices_are_equal(a, b).is_ok()
}

pub fn generate_random_url_safe(num_bytes: usize) -> Result<String, String> {
    let rng = SystemRandom::new();
    let mut bytes = vec![0u8; num_bytes];
    rng.fill(&mut bytes)
        .map_err(|_| "Falha ao gerar entropia criptográfica.".to_string())?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

pub fn compute_pkce_s256_challenge(verifier: &str) -> String {
    let hash = digest(&SHA256, verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(hash.as_ref())
}

pub fn validate_issued_client_id(client_id: &str) -> Result<(), String> {
    if client_id.is_empty() {
        return Err("client_id emitido pelo provedor está vazio.".to_string());
    }
    if client_id == DYNAMIC_AGENT_CLIENT_ID {
        return Err("Provedor retornou o identificador dinâmico placeholder em vez de um client_id emitido.".to_string());
    }
    if client_id.len() > 200 {
        return Err("client_id emitido excede o comprimento máximo de 200 caracteres.".to_string());
    }
    if !client_id
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("client_id emitido contém caracteres inválidos.".to_string());
    }
    Ok(())
}

pub fn validate_discovery_document(doc: &OidcDiscovery) -> Result<(), String> {
    if doc.issuer.trim_end_matches('/') != OPENAI_ISSUER {
        return Err(format!(
            "Issuer OIDC inesperado na descoberta OpenAI: {}",
            doc.issuer
        ));
    }

    let required_endpoints = [
        ("authorization_endpoint", doc.authorization_endpoint.as_str()),
        ("token_endpoint", doc.token_endpoint.as_str()),
        ("jwks_uri", doc.jwks_uri.as_str()),
    ];

    for (name, endpoint) in required_endpoints {
        if !endpoint.starts_with(OPENAI_AUTH_ORIGIN_PREFIX) {
            return Err(format!(
                "Endpoint OIDC '{}' fora da origem permitida ({}): {}",
                name, OPENAI_AUTH_ORIGIN_PREFIX, endpoint
            ));
        }
    }

    if let Some(ref revoke_url) = doc.revocation_endpoint {
        if !revoke_url.starts_with(OPENAI_AUTH_ORIGIN_PREFIX) {
            return Err(format!(
                "Endpoint OIDC 'revocation_endpoint' fora da origem permitida: {}",
                revoke_url
            ));
        }
    }

    Ok(())
}

pub async fn fetch_discovery_document(
    client: &reqwest::Client,
) -> Result<OidcDiscovery, ChatGptErrorPayload> {
    let response = client
        .get(OPENAI_DISCOVERY_URL)
        .header(reqwest::header::ACCEPT, "application/json")
        .timeout(HTTP_CONTROL_TIMEOUT)
        .send()
        .await
        .map_err(|e| {
            ChatGptErrorPayload::new(
                "discovery_network_error",
                format!("Falha de rede ao consultar OpenID Discovery da OpenAI: {}", e),
                None,
                None,
                None,
                true,
            )
        })?;

    let status = response.status().as_u16();
    if !response.status().is_success() {
        return Err(ChatGptErrorPayload::new(
            "discovery_http_error",
            format!("OpenID Discovery retornou HTTP {}.", status),
            Some(status),
            None,
            None,
            status >= 500,
        ));
    }

    let doc: OidcDiscovery = response.json().await.map_err(|e| {
        ChatGptErrorPayload::new(
            "discovery_parse_error",
            format!("Documento OpenID Discovery inválido: {}", e),
            Some(status),
            None,
            None,
            false,
        )
    })?;

    validate_discovery_document(&doc)
        .map_err(|msg| ChatGptErrorPayload::internal("discovery_invalid_origin", msg))?;

    Ok(doc)
}

pub async fn get_discovery(state: &ChatGptOAuthState) -> Result<OidcDiscovery, ChatGptErrorPayload> {
    {
        let cache = state.discovery_cache.lock().await;
        if let Some(entry) = cache.as_ref() {
            if entry.fetched_at.elapsed() < DISCOVERY_CACHE_TTL {
                return Ok(entry.doc.clone());
            }
        }
    }

    let doc = fetch_discovery_document(&state.http_client).await?;
    {
        let mut cache = state.discovery_cache.lock().await;
        *cache = Some(CachedDiscovery {
            doc: doc.clone(),
            fetched_at: Instant::now(),
        });
    }
    Ok(doc)
}

pub async fn fetch_jwks_keys(
    client: &reqwest::Client,
    jwks_uri: &str,
) -> Result<Vec<JwkKey>, ChatGptErrorPayload> {
    if !jwks_uri.starts_with(OPENAI_AUTH_ORIGIN_PREFIX) {
        return Err(ChatGptErrorPayload::internal(
            "jwks_invalid_origin",
            "JWKS URI fora da origem autorizada da OpenAI.",
        ));
    }

    let response = client
        .get(jwks_uri)
        .header(reqwest::header::ACCEPT, "application/json")
        .timeout(HTTP_CONTROL_TIMEOUT)
        .send()
        .await
        .map_err(|e| {
            ChatGptErrorPayload::new(
                "jwks_network_error",
                format!("Falha de rede ao obter chaves públicas JWKS da OpenAI: {}", e),
                None,
                None,
                None,
                true,
            )
        })?;

    let status = response.status().as_u16();
    if !response.status().is_success() {
        return Err(ChatGptErrorPayload::new(
            "jwks_http_error",
            format!("Endpoint JWKS retornou HTTP {}.", status),
            Some(status),
            None,
            None,
            status >= 500,
        ));
    }

    let doc: JwksDocument = response.json().await.map_err(|e| {
        ChatGptErrorPayload::new(
            "jwks_parse_error",
            format!("Documento JWKS inválido: {}", e),
            Some(status),
            None,
            None,
            false,
        )
    })?;

    let rsa_keys: Vec<JwkKey> = doc
        .keys
        .into_iter()
        .filter(|key| {
            key.kty == "RSA"
                && key.n.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
                && key.e.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
                && key
                    .alg
                    .as_deref()
                    .map(|a| a == "RS256")
                    .unwrap_or(true)
                && key
                    .key_use
                    .as_deref()
                    .map(|u| u == "sig")
                    .unwrap_or(true)
        })
        .collect();

    if rsa_keys.is_empty() {
        return Err(ChatGptErrorPayload::internal(
            "jwks_empty",
            "Nenhuma chave RSA de assinatura encontrada no JWKS da OpenAI.",
        ));
    }

    Ok(rsa_keys)
}

async fn get_jwks(
    state: &ChatGptOAuthState,
    jwks_uri: &str,
    force_refresh: bool,
) -> Result<Vec<JwkKey>, ChatGptErrorPayload> {
    if !force_refresh {
        let cache = state.jwks_cache.lock().await;
        if let Some(entry) = cache.as_ref() {
            if entry.fetched_at.elapsed() < JWKS_CACHE_TTL {
                return Ok(entry.keys.clone());
            }
        }
    }

    let keys = fetch_jwks_keys(&state.http_client, jwks_uri).await?;
    {
        let mut cache = state.jwks_cache.lock().await;
        *cache = Some(CachedJwks {
            keys: keys.clone(),
            fetched_at: Instant::now(),
        });
    }
    Ok(keys)
}

/// Pure RS256 OIDC ID token verifier using `ring`.
pub fn verify_id_token(
    id_token: &str,
    jwks: &[JwkKey],
    expected_client_id: &str,
    expected_nonce: Option<&str>,
    now_secs: i64,
) -> Result<VerifiedIdToken, IdTokenVerifyError> {
    let mut parts = id_token.split('.');
    let header_b64 = parts
        .next()
        .ok_or_else(|| IdTokenVerifyError::Invalid("ID token malformado (header ausente).".into()))?;
    let payload_b64 = parts
        .next()
        .ok_or_else(|| IdTokenVerifyError::Invalid("ID token malformado (payload ausente).".into()))?;
    let sig_b64 = parts.next().ok_or_else(|| {
        IdTokenVerifyError::Invalid("ID token malformado (assinatura ausente).".into())
    })?;
    if parts.next().is_some() {
        return Err(IdTokenVerifyError::Invalid(
            "ID token malformado (segmentos extras).".into(),
        ));
    }

    let header_bytes = URL_SAFE_NO_PAD
        .decode(header_b64)
        .map_err(|_| IdTokenVerifyError::Invalid("Header Base64URL inválido no ID token.".into()))?;
    let header: JwtHeader = serde_json::from_slice(&header_bytes)
        .map_err(|_| IdTokenVerifyError::Invalid("JSON de header inválido no ID token.".into()))?;

    if header.alg != "RS256" {
        return Err(IdTokenVerifyError::Invalid(format!(
            "Algoritmo de ID token não permitido: esperado RS256, recebido {}",
            header.alg
        )));
    }

    let selected_key = if let Some(ref kid) = header.kid {
        jwks.iter()
            .find(|k| k.kid.as_deref() == Some(kid.as_str()))
            .ok_or_else(|| IdTokenVerifyError::UnknownKid(Some(kid.clone())))?
    } else if jwks.len() == 1 {
        &jwks[0]
    } else {
        return Err(IdTokenVerifyError::UnknownKid(None));
    };

    let n_b64 = selected_key
        .n
        .as_deref()
        .ok_or_else(|| IdTokenVerifyError::Invalid("Chave JWK sem módulo RSA (n).".into()))?;
    let e_b64 = selected_key
        .e
        .as_deref()
        .ok_or_else(|| IdTokenVerifyError::Invalid("Chave JWK sem expoente RSA (e).".into()))?;

    let n_bytes = URL_SAFE_NO_PAD
        .decode(n_b64)
        .map_err(|_| IdTokenVerifyError::Invalid("Módulo RSA (n) inválido no JWK.".into()))?;
    let e_bytes = URL_SAFE_NO_PAD
        .decode(e_b64)
        .map_err(|_| IdTokenVerifyError::Invalid("Expoente RSA (e) inválido no JWK.".into()))?;
    let sig_bytes = URL_SAFE_NO_PAD
        .decode(sig_b64)
        .map_err(|_| IdTokenVerifyError::Invalid("Assinatura Base64URL inválida no ID token.".into()))?;

    let signing_input = format!("{}.{}", header_b64, payload_b64);
    let public_key = RsaPublicKeyComponents {
        n: &n_bytes,
        e: &e_bytes,
    };
    public_key
        .verify(
            &RSA_PKCS1_2048_8192_SHA256,
            signing_input.as_bytes(),
            &sig_bytes,
        )
        .map_err(|_| {
            IdTokenVerifyError::Invalid(
                "Assinatura criptográfica RS256 do ID token inválida.".into(),
            )
        })?;

    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_b64)
        .map_err(|_| IdTokenVerifyError::Invalid("Payload Base64URL inválido no ID token.".into()))?;
    let claims: IdTokenClaims = serde_json::from_slice(&payload_bytes)
        .map_err(|_| IdTokenVerifyError::Invalid("Claims JSON inválidas no ID token.".into()))?;

    match claims.iss.as_deref() {
        Some(iss) if iss.trim_end_matches('/') == OPENAI_ISSUER => {}
        other => {
            return Err(IdTokenVerifyError::Invalid(format!(
                "Claim 'iss' inválida no ID token: {:?}",
                other
            )));
        }
    }

    let aud_list: Vec<&str> = match &claims.aud {
        Some(AudClaim::Single(s)) => vec![s.as_str()],
        Some(AudClaim::Multiple(list)) => list.iter().map(String::as_str).collect(),
        None => {
            return Err(IdTokenVerifyError::Invalid(
                "Claim 'aud' ausente no ID token.".into(),
            ));
        }
    };

    if !aud_list.contains(&expected_client_id) {
        return Err(IdTokenVerifyError::Invalid(
            "Claim 'aud' do ID token não corresponde ao client_id esperado.".into(),
        ));
    }

    if aud_list.len() > 1 || claims.azp.is_some() {
        if claims.azp.as_deref() != Some(expected_client_id) {
            return Err(IdTokenVerifyError::Invalid(
                "Claim 'azp' do ID token não corresponde ao client_id esperado.".into(),
            ));
        }
    }

    let exp = claims
        .exp
        .ok_or_else(|| IdTokenVerifyError::Invalid("Claim 'exp' ausente no ID token.".into()))?;
    if exp + CLOCK_SKEW_SECS < now_secs {
        return Err(IdTokenVerifyError::Invalid(
            "ID token expirado.".into(),
        ));
    }

    let iat = claims
        .iat
        .ok_or_else(|| IdTokenVerifyError::Invalid("Claim 'iat' ausente no ID token.".into()))?;
    if iat > now_secs + CLOCK_SKEW_SECS {
        return Err(IdTokenVerifyError::Invalid(
            "Claim 'iat' do ID token está no futuro.".into(),
        ));
    }

    if let Some(expected_n) = expected_nonce {
        let actual_n = claims.nonce.as_deref().ok_or_else(|| {
            IdTokenVerifyError::Invalid("Claim 'nonce' ausente no ID token.".into())
        })?;
        if !constant_time_eq(actual_n.as_bytes(), expected_n.as_bytes()) {
            return Err(IdTokenVerifyError::Invalid(
                "Claim 'nonce' do ID token não confere.".into(),
            ));
        }
    }

    let sub = claims
        .sub
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| IdTokenVerifyError::Invalid("Claim 'sub' ausente ou vazia no ID token.".into()))?;

    Ok(VerifiedIdToken {
        sub,
        name: claims.name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        email: claims.email.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
    })
}

async fn verify_id_token_with_jwks_refresh(
    state: &ChatGptOAuthState,
    jwks_uri: &str,
    id_token: &str,
    expected_client_id: &str,
    expected_nonce: Option<&str>,
) -> Result<VerifiedIdToken, ChatGptErrorPayload> {
    let now = now_unix_secs();
    let jwks = get_jwks(state, jwks_uri, false).await?;

    match verify_id_token(id_token, &jwks, expected_client_id, expected_nonce, now) {
        Ok(verified) => Ok(verified),
        Err(IdTokenVerifyError::UnknownKid(_)) => {
            // Key rotation: refresh JWKS once and retry verification.
            let refreshed_jwks = get_jwks(state, jwks_uri, true).await?;
            verify_id_token(
                id_token,
                &refreshed_jwks,
                expected_client_id,
                expected_nonce,
                now_unix_secs(),
            )
            .map_err(|err| {
                let detail = match err {
                    IdTokenVerifyError::UnknownKid(kid) => {
                        format!("Chave pública JWKS não encontrada para kid={:?}.", kid)
                    }
                    IdTokenVerifyError::Invalid(msg) => msg,
                };
                ChatGptErrorPayload::internal("invalid_id_token", detail)
            })
        }
        Err(IdTokenVerifyError::Invalid(msg)) => {
            Err(ChatGptErrorPayload::internal("invalid_id_token", msg))
        }
    }
}

pub fn build_authorize_url(params: &AuthorizeUrlParams<'_>) -> Result<String, String> {
    let mut url = Url::parse(params.authorization_endpoint)
        .map_err(|e| format!("URL de autorização OIDC inválida: {}", e))?;

    {
        let mut query = url.query_pairs_mut();
        query.append_pair("response_type", "code");

        if let Some(existing_cid) = params.existing_client_id {
            query.append_pair("client_id", existing_cid);
        } else {
            query.append_pair("client_id", DYNAMIC_AGENT_CLIENT_ID);
            query.append_pair("agent_name_hint", AGENT_NAME_HINT);
        }

        if let Some(host_id) = params.host_id.map(str::trim).filter(|s| !s.is_empty()) {
            query.append_pair("ext_agent_host_id", host_id);
        }
        query.append_pair("redirect_uri", params.redirect_uri);
        query.append_pair("scope", OPENAI_SCOPES);
        query.append_pair("resource", OPENAI_RESOURCE);
        query.append_pair("state", params.state);
        query.append_pair("nonce", params.nonce);
        query.append_pair("code_challenge_method", "S256");
        query.append_pair("code_challenge", params.code_challenge);

        if let Some(email) = params.login_hint.map(str::trim).filter(|s| !s.is_empty()) {
            query.append_pair("login_hint", email);
        }

        if params.reconsent {
            query.append_pair("prompt", "consent");
        }
    }

    Ok(url.to_string())
}

pub async fn bind_loopback_listener() -> Result<(TcpListener, u16, String), ChatGptErrorPayload> {
    let listener = match TcpListener::bind(("127.0.0.1", PREFERRED_LOOPBACK_PORT)).await {
        Ok(l) => l,
        Err(_) => TcpListener::bind("127.0.0.1:0").await.map_err(|e| {
            ChatGptErrorPayload::internal(
                "loopback_bind_failed",
                format!("Falha ao abrir porta local 127.0.0.1 para callback OAuth: {}", e),
            )
        })?,
    };

    let port = listener
        .local_addr()
        .map_err(|e| {
            ChatGptErrorPayload::internal(
                "loopback_addr_failed",
                format!("Falha ao obter porta local do callback OAuth: {}", e),
            )
        })?
        .port();

    let redirect_uri = format!("http://127.0.0.1:{}/auth/callback", port);
    Ok((listener, port, redirect_uri))
}

fn callback_script_csp_hash() -> String {
    let hash = digest(&SHA256, CALLBACK_REPLACE_SCRIPT.as_bytes());
    format!("sha256-{}", BASE64_STANDARD.encode(hash.as_ref()))
}

fn render_callback_html(is_error: bool, title: &str, subtitle: &str) -> String {
    let accent = if is_error { "#B33125" } else { "#C4382B" };
    let stamp = if is_error { "FALHA" } else { "CONECTADO" };
    format!(
        r#"<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{title} — MangAI Translator</title>
<style>
  :root {{
    color-scheme: dark;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    background: #141210;
    background-image: radial-gradient(circle at 20% 20%, rgba(196, 56, 43, 0.08), transparent 45%),
      radial-gradient(circle at 80% 80%, rgba(243, 237, 226, 0.05), transparent 45%);
    color: #F3EDE2;
    font-family: Georgia, "Times New Roman", serif;
    padding: 24px;
  }}
  .sheet {{
    width: min(520px, 100%);
    background: #1C1916;
    border: 2px solid #F3EDE2;
    box-shadow: 8px 8px 0 #0B0A08;
    padding: 32px 28px;
    position: relative;
  }}
  .hanko {{
    display: inline-block;
    border: 2px solid {accent};
    color: {accent};
    font-family: "Courier New", monospace;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.22em;
    padding: 4px 10px;
    margin-bottom: 18px;
    text-transform: uppercase;
  }}
  h1 {{
    margin: 0 0 12px 0;
    font-size: 26px;
    line-height: 1.2;
    color: #F3EDE2;
  }}
  p {{
    margin: 0 0 16px 0;
    font-family: system-ui, -apple-system, Segoe UI, sans-serif;
    font-size: 15px;
    line-height: 1.55;
    color: #D2C8B8;
  }}
  .hint {{
    margin-top: 22px;
    padding-top: 14px;
    border-top: 1px dashed rgba(243, 237, 226, 0.25);
    font-family: system-ui, -apple-system, Segoe UI, sans-serif;
    font-size: 13px;
    color: #A89E8E;
  }}
</style>
</head>
<body>
  <main class="sheet">
    <div class="hanko">{stamp}</div>
    <h1>{title}</h1>
    <p>{subtitle}</p>
    <div class="hint">Você já pode fechar esta aba e voltar ao <strong>MangAI Translator</strong>.</div>
  </main>
  <script>{script}</script>
</body>
</html>"#,
        title = html_escape(title),
        subtitle = html_escape(subtitle),
        accent = accent,
        stamp = stamp,
        script = CALLBACK_REPLACE_SCRIPT,
    )
}

fn html_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

async fn write_http_response(
    stream: &mut TcpStream,
    status_line: &str,
    content_type: &str,
    body: &str,
    include_script_csp: bool,
) {
    let csp = if include_script_csp {
        format!(
            "default-src 'none'; style-src 'unsafe-inline'; script-src '{}'",
            callback_script_csp_hash()
        )
    } else {
        "default-src 'none'".to_string()
    };

    let response = format!(
        "HTTP/1.1 {status_line}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {len}\r\n\
         Cache-Control: no-store\r\n\
         Pragma: no-cache\r\n\
         Referrer-Policy: no-referrer\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Content-Security-Policy: {csp}\r\n\
         Connection: close\r\n\
         \r\n\
         {body}",
        status_line = status_line,
        content_type = content_type,
        len = body.len(),
        csp = csp,
        body = body,
    );

    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.flush().await;
    let _ = stream.shutdown().await;
}

async fn read_http_request_head(stream: &mut TcpStream) -> Result<String, ()> {
    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 1024];

    loop {
        let read_res = tokio::time::timeout(Duration::from_secs(5), stream.read(&mut chunk)).await;
        match read_res {
            Ok(Ok(0)) => break,
            Ok(Ok(n)) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
                if buf.len() >= MAX_CALLBACK_REQUEST_BYTES {
                    return Err(());
                }
            }
            _ => return Err(()),
        }
    }

    String::from_utf8(buf).map_err(|_| ())
}

pub async fn wait_for_oauth_callback(
    listener: TcpListener,
    expected_port: u16,
    expected_state: &str,
    timeout: Duration,
    cancel: Arc<Notify>,
) -> Result<OAuthCallbackResult, ChatGptErrorPayload> {
    let deadline = tokio::time::Instant::now() + timeout;
    let expected_host = format!("127.0.0.1:{}", expected_port);

    loop {
        let accept_result = tokio::select! {
            _ = cancel.notified() => {
                return Err(ChatGptErrorPayload::internal(
                    "sign_in_cancelled",
                    "Login com ChatGPT cancelado pelo usuário.",
                ));
            }
            _ = tokio::time::sleep_until(deadline) => {
                return Err(ChatGptErrorPayload::new(
                    "sign_in_timeout",
                    "Tempo limite de 10 minutos esgotado aguardando o retorno do navegador.",
                    None,
                    None,
                    None,
                    true,
                ));
            }
            res = listener.accept() => res,
        };

        let (mut stream, _) = match accept_result {
            Ok(pair) => pair,
            Err(_) => continue,
        };

        let raw_head = match read_http_request_head(&mut stream).await {
            Ok(head) => head,
            Err(_) => {
                write_http_response(&mut stream, "400 Bad Request", "text/plain; charset=utf-8", "Bad Request", false).await;
                continue;
            }
        };

        let mut lines = raw_head.split("\r\n");
        let request_line = match lines.next() {
            Some(line) if !line.is_empty() => line,
            _ => {
                write_http_response(&mut stream, "400 Bad Request", "text/plain; charset=utf-8", "Bad Request", false).await;
                continue;
            }
        };

        let mut parts = request_line.split_whitespace();
        let method = parts.next().unwrap_or("");
        let target = parts.next().unwrap_or("");

        let mut host_header: Option<String> = None;
        for line in lines {
            if line.is_empty() {
                break;
            }
            if let Some((name, value)) = line.split_once(':') {
                if name.trim().eq_ignore_ascii_case("host") {
                    host_header = Some(value.trim().to_string());
                }
            }
        }

        if host_header.as_deref() != Some(expected_host.as_str()) {
            write_http_response(
                &mut stream,
                "400 Bad Request",
                "text/plain; charset=utf-8",
                "Invalid Host header",
                false,
            )
            .await;
            continue;
        }

        if method != "GET" {
            write_http_response(
                &mut stream,
                "405 Method Not Allowed",
                "text/plain; charset=utf-8",
                "Method Not Allowed",
                false,
            )
            .await;
            continue;
        }

        let parsed_url = match Url::parse(&format!("http://{}{}", expected_host, target)) {
            Ok(u) => u,
            Err(_) => {
                write_http_response(
                    &mut stream,
                    "400 Bad Request",
                    "text/plain; charset=utf-8",
                    "Malformed callback URL",
                    false,
                )
                .await;
                continue;
            }
        };

        if parsed_url.path() != "/auth/callback" {
            write_http_response(
                &mut stream,
                "404 Not Found",
                "text/plain; charset=utf-8",
                "Not Found",
                false,
            )
            .await;
            continue;
        }

        let mut received_state: Option<String> = None;
        let mut code: Option<String> = None;
        let mut client_id: Option<String> = None;
        let mut error: Option<String> = None;
        let mut error_description: Option<String> = None;

        for (k, v) in parsed_url.query_pairs() {
            match k.as_ref() {
                "state" => received_state = Some(v.into_owned()),
                "code" => code = Some(v.into_owned()),
                "client_id" => client_id = Some(v.into_owned()),
                "error" => error = Some(v.into_owned()),
                "error_description" => error_description = Some(v.into_owned()),
                _ => {}
            }
        }

        let state_valid = received_state
            .as_deref()
            .map(|s| constant_time_eq(s.as_bytes(), expected_state.as_bytes()))
            .unwrap_or(false);

        if !state_valid {
            let html = render_callback_html(
                true,
                "Sessão de login inválida",
                "O parâmetro de segurança (state) não confere com esta tentativa. Volte ao MangAI Translator para continuar.",
            );
            write_http_response(
                &mut stream,
                "400 Bad Request",
                "text/html; charset=utf-8",
                &html,
                true,
            )
            .await;
            // Ignore mismatched/stale callback attempts and keep waiting for the genuine callback.
            continue;
        }

        if let Some(err_code) = error {
            let err_msg = error_description
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| format!("Autorização recusada pelo ChatGPT ({}).", err_code));
            let html = render_callback_html(
                true,
                "Autorização não concluída",
                &err_msg,
            );
            write_http_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                &html,
                true,
            )
            .await;
            return Err(ChatGptErrorPayload::internal(err_code, err_msg));
        }

        let auth_code = match code.filter(|c| !c.trim().is_empty()) {
            Some(c) => c,
            None => {
                let html = render_callback_html(
                    true,
                    "Código de autorização ausente",
                    "O retorno do navegador não trouxe um código de autorização válido.",
                );
                write_http_response(
                    &mut stream,
                    "400 Bad Request",
                    "text/html; charset=utf-8",
                    &html,
                    true,
                )
                .await;
                return Err(ChatGptErrorPayload::internal(
                    "missing_authorization_code",
                    "Callback OAuth sem código de autorização.",
                ));
            }
        };

        let html = render_callback_html(
            false,
            "Volte ao MangAI Translator",
            "Sua conta ChatGPT foi autorizada com segurança. Estamos finalizando a verificação da sessão no aplicativo.",
        );
        write_http_response(
            &mut stream,
            "200 OK",
            "text/html; charset=utf-8",
            &html,
            true,
        )
        .await;

        return Ok(OAuthCallbackResult {
            code: auth_code,
            client_id: client_id.filter(|s| !s.trim().is_empty()),
        });
    }
}

fn parse_scopes(scope_str: Option<&str>) -> Vec<String> {
    scope_str
        .map(|s| {
            s.split_whitespace()
                .map(str::to_string)
                .collect::<Vec<String>>()
        })
        .unwrap_or_default()
}

fn has_direct_sharing_scope(scopes: &[String]) -> bool {
    scopes.iter().any(|s| s == DIRECT_USE_SCOPE)
}

fn is_terminal_refresh_error(code: &str) -> bool {
    matches!(
        code,
        "invalid_grant"
            | "invalid_refresh_token"
            | "token_expired"
            | "refresh_token_expired"
            | "refresh_token_invalidated"
            | "refresh_token_reused"
            | "invalid_id_token"
            | "account_mismatch"
    )
}

fn parse_oauth_http_error(status: u16, body: &str, request_id: Option<String>) -> ChatGptErrorPayload {
    if let Ok(parsed) = serde_json::from_str::<OAuthErrorBody>(body) {
        let extracted_code = match parsed.error {
            Some(serde_json::Value::String(s)) if !s.trim().is_empty() => Some(s),
            Some(serde_json::Value::Object(map)) => map
                .get("code")
                .and_then(|v| v.as_str())
                .or_else(|| map.get("type").and_then(|v| v.as_str()))
                .map(str::to_string),
            _ => None,
        };

        if let Some(code) = extracted_code {
            let detail = parsed
                .error_description
                .filter(|s| !s.trim().is_empty())
                .or_else(|| parsed.error_reason.clone().filter(|s| !s.trim().is_empty()))
                .or_else(|| parsed.message.filter(|s| !s.trim().is_empty()));

            let reason_suffix = parsed
                .error_reason
                .filter(|s| !s.trim().is_empty())
                .map(|r| format!(" [reason: {}]", r))
                .unwrap_or_default();

            let req_suffix = request_id
                .as_deref()
                .map(|id| format!(" (req: {})", id))
                .unwrap_or_default();

            let message = match detail {
                Some(desc) => format!("Erro OAuth OpenAI ({}): {}{}{}", code, desc, reason_suffix, req_suffix),
                None => format!(
                    "Erro OAuth OpenAI ({}): HTTP {}{}{}",
                    code, status, reason_suffix, req_suffix
                ),
            };
            let retryable = status >= 500 || status == 408;
            return ChatGptErrorPayload::new(
                code,
                message,
                Some(status),
                None,
                request_id,
                retryable,
            );
        }
    }

    let retryable = status >= 500 || status == 408;
    ChatGptErrorPayload::new(
        format!("oauth_http_{}", status),
        if body.trim().is_empty() {
            format!("Servidor OAuth da OpenAI retornou HTTP {}.", status)
        } else {
            format!(
                "Servidor OAuth da OpenAI retornou HTTP {}: {}",
                status,
                body.trim().chars().take(300).collect::<String>()
            )
        },
        Some(status),
        None,
        request_id,
        retryable,
    )
}

fn extract_request_id(headers: &reqwest::header::HeaderMap) -> Option<String> {
    headers
        .get("x-request-id")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub fn get_session(app: &AppHandle) -> Result<ChatGptSessionState, ChatGptErrorPayload> {
    let vault = chatgpt_vault::load_vault(app)
        .map_err(|e| ChatGptErrorPayload::internal("vault_read_error", e))?;
    Ok(vault.to_session_state(None))
}

pub fn list_profiles(app: &AppHandle) -> Result<Vec<ChatGptProfileSummary>, ChatGptErrorPayload> {
    let vault = chatgpt_vault::load_vault(app)
        .map_err(|e| ChatGptErrorPayload::internal("vault_read_error", e))?;
    Ok(vault.to_profile_summaries())
}

pub fn select_profile(
    app: &AppHandle,
    profile_id: &str,
) -> Result<ChatGptSessionState, ChatGptErrorPayload> {
    let mut vault = chatgpt_vault::load_vault(app)
        .map_err(|e| ChatGptErrorPayload::internal("vault_read_error", e))?;

    if vault.find_profile(profile_id).is_none() {
        return Err(ChatGptErrorPayload::internal(
            "profile_not_found",
            "Perfil ChatGPT selecionado não foi encontrado no cofre.",
        ));
    }

    vault.active_profile_id = Some(profile_id.to_string());
    chatgpt_vault::save_vault(app, &vault)
        .map_err(|e| ChatGptErrorPayload::internal("vault_write_error", e))?;

    Ok(vault.to_session_state(None))
}

pub async fn sign_in(
    app: &AppHandle,
    state: &ChatGptOAuthState,
    options: ChatGptSignInOptions,
) -> Result<ChatGptSessionState, ChatGptErrorPayload> {
    let host_id = chatgpt_vault::get_or_create_host_id(app)
        .map_err(|e| ChatGptErrorPayload::internal("host_id_error", e))?;

    let mut vault = chatgpt_vault::load_vault(app)
        .map_err(|e| ChatGptErrorPayload::internal("vault_read_error", e))?;

    // Determine target profile (for reauth/reconsent) or reusable pending client_id.
    let new_profile_requested = options.new_profile.unwrap_or(false);
    let target_profile_id = if new_profile_requested {
        None
    } else if let Some(ref pid) = options.profile_id {
        if vault.find_profile(pid).is_none() {
            return Err(ChatGptErrorPayload::internal(
                "profile_not_found",
                "Perfil ChatGPT informado para reconexão não foi encontrado.",
            ));
        }
        Some(pid.clone())
    } else {
        vault.active_profile_id.clone().filter(|id| vault.find_profile(id).is_some())
    };

    let (existing_client_id, login_hint, expected_subject) = if let Some(ref pid) = target_profile_id {
        let profile = vault.find_profile(pid).unwrap();
        (
            Some(profile.client_id.clone()),
            profile.identity.email.clone(),
            Some(profile.subject.clone()),
        )
    } else if new_profile_requested {
        (None, None, None)
    } else {
        // Reuse any previously persisted pending dynamic client_id from an interrupted code exchange!
        let pending_cid = vault
            .pending_registrations
            .last()
            .map(|p| p.client_id.clone());
        (pending_cid, None, None)
    };

    let discovery = get_discovery(state).await?;
    let (listener, port, redirect_uri) = bind_loopback_listener().await?;

    let oauth_state = generate_random_url_safe(32)
        .map_err(|e| ChatGptErrorPayload::internal("rng_error", e))?;
    let nonce = generate_random_url_safe(32)
        .map_err(|e| ChatGptErrorPayload::internal("rng_error", e))?;
    let code_verifier = generate_random_url_safe(32)
        .map_err(|e| ChatGptErrorPayload::internal("rng_error", e))?;
    let code_challenge = compute_pkce_s256_challenge(&code_verifier);

    // Match OpenAI's official @siwc/local default (sendHostId = false) while keeping host_id persisted locally.
    let _persisted_host_id = host_id;
    let auth_url = build_authorize_url(&AuthorizeUrlParams {
        authorization_endpoint: &discovery.authorization_endpoint,
        redirect_uri: &redirect_uri,
        state: &oauth_state,
        nonce: &nonce,
        code_challenge: &code_challenge,
        host_id: None,
        existing_client_id: existing_client_id.as_deref(),
        login_hint: login_hint.as_deref(),
        reconsent: options.reconsent.unwrap_or(false),
    })
    .map_err(|e| ChatGptErrorPayload::internal("authorize_url_error", e))?;

    let cancel_handle = state.begin_sign_in_cancel_handle().await;

    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| {
            ChatGptErrorPayload::internal(
                "browser_open_failed",
                format!("Não foi possível abrir o navegador do sistema: {}", e),
            )
        })?;

    let callback_result = wait_for_oauth_callback(
        listener,
        port,
        &oauth_state,
        OAUTH_CALLBACK_TIMEOUT,
        Arc::clone(&cancel_handle),
    )
    .await;

    state.clear_sign_in_cancel_handle(&cancel_handle).await;

    let callback = callback_result?;

    // Resolve and validate issued client_id.
    let effective_client_id = match (callback.client_id.as_deref(), existing_client_id.as_deref()) {
        (Some(returned_cid), _) => {
            validate_issued_client_id(returned_cid)
                .map_err(|e| ChatGptErrorPayload::internal("invalid_client_id", e))?;
            returned_cid.to_string()
        }
        (None, Some(existing_cid)) => {
            validate_issued_client_id(existing_cid)
                .map_err(|e| ChatGptErrorPayload::internal("invalid_client_id", e))?;
            existing_cid.to_string()
        }
        (None, None) => {
            return Err(ChatGptErrorPayload::internal(
                "missing_client_id",
                "OpenAI não retornou o client_id dinâmico no callback OAuth.",
            ));
        }
    };

    // Persist pending registration BEFORE code exchange so an invalid_grant retry reuses this client_id!
    if target_profile_id.is_none() {
        let now_ms = now_unix_millis();
        vault.pending_registrations.retain(|entry| {
            entry.client_id != effective_client_id && (now_ms - entry.created_at) < 86_400_000
        });
        vault.pending_registrations.push(PendingRegistration {
            client_id: effective_client_id.clone(),
            label: options.label.clone(),
            created_at: now_ms,
        });
        chatgpt_vault::save_vault(app, &vault)
            .map_err(|e| ChatGptErrorPayload::internal("vault_write_error", e))?;
    }

    // Exchange authorization code for tokens (public PKCE client: NO client_secret).
    let form_params = [
        ("grant_type", "authorization_code"),
        ("code", callback.code.as_str()),
        ("redirect_uri", redirect_uri.as_str()),
        ("client_id", effective_client_id.as_str()),
        ("code_verifier", code_verifier.as_str()),
        ("resource", OPENAI_RESOURCE),
    ];

    let token_response = state
        .http_client
        .post(&discovery.token_endpoint)
        .header(reqwest::header::ACCEPT, "application/json")
        .form(&form_params)
        .timeout(HTTP_CONTROL_TIMEOUT)
        .send()
        .await
        .map_err(|e| {
            ChatGptErrorPayload::new(
                "token_exchange_network_error",
                format!("Falha de rede na troca do código OAuth: {}", e),
                None,
                None,
                None,
                true,
            )
        })?;

    let token_status = token_response.status().as_u16();
    let request_id = extract_request_id(token_response.headers());
    let token_body = token_response.text().await.unwrap_or_default();

    if !(200..300).contains(&token_status) {
        let cid_prefix: String = effective_client_id.chars().take(12).collect();
        eprintln!(
            "[ChatGPT OAuth] token exchange failed: status={}, req_id={:?}, redirect_uri={}, client_id_prefix={}..., code_len={}, body={}",
            token_status,
            request_id,
            redirect_uri,
            cid_prefix,
            callback.code.len(),
            token_body.trim().chars().take(400).collect::<String>()
        );
        let err = parse_oauth_http_error(token_status, &token_body, request_id);
        if err.code == "invalid_client" && target_profile_id.is_none() {
            vault
                .pending_registrations
                .retain(|entry| entry.client_id != effective_client_id);
            let _ = chatgpt_vault::save_vault(app, &vault);
        }
        return Err(err);
    }

    let parsed_tokens: TokenEndpointResponse = serde_json::from_str(&token_body).map_err(|e| {
        ChatGptErrorPayload::internal(
            "token_response_parse_error",
            format!("Resposta de token OAuth inválida: {}", e),
        )
    })?;

    let id_token = parsed_tokens
        .id_token
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            ChatGptErrorPayload::internal(
                "missing_id_token",
                "Resposta de autenticação ChatGPT não incluiu id_token OIDC.",
            )
        })?;

    let refresh_token = parsed_tokens
        .refresh_token
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            ChatGptErrorPayload::internal(
                "missing_refresh_token",
                "Resposta de autenticação ChatGPT não incluiu refresh_token (offline_access).",
            )
        })?;

    let verified = verify_id_token_with_jwks_refresh(
        state,
        &discovery.jwks_uri,
        id_token,
        &effective_client_id,
        Some(&nonce),
    )
    .await?;

    // Enforce account match on reauth of an existing profile without overwriting it.
    if let Some(ref expected_sub) = expected_subject {
        if verified.sub != *expected_sub {
            return Err(ChatGptErrorPayload::internal(
                "account_mismatch",
                "A conta ChatGPT autenticada no navegador é diferente da conta vinculada a este perfil. Selecione 'Adicionar nova conta' ou entre com a conta original.",
            ));
        }
    }

    let granted_scopes = parse_scopes(parsed_tokens.scope.as_deref());
    let sharing = has_direct_sharing_scope(&granted_scopes);

    let now_secs = now_unix_secs();
    let expires_in = parsed_tokens.expires_in.unwrap_or(3600).max(60);
    let credentials = StoredCredentials {
        access_token: parsed_tokens.access_token,
        refresh_token,
        id_token: Some(id_token.to_string()),
        expires_at: now_secs + expires_in,
        earliest_refresh_at: parsed_tokens.earliest_refresh_at,
    };

    // Re-load latest vault before persisting profile to avoid clobbering concurrent changes.
    let mut latest_vault = chatgpt_vault::load_vault(app)
        .map_err(|e| ChatGptErrorPayload::internal("vault_read_error", e))?;
    latest_vault
        .pending_registrations
        .retain(|entry| entry.client_id != effective_client_id);

    let saved_at = now_unix_millis();
    let custom_label = options
        .label
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty());

    let resolved_profile_id = if let Some(pid) = target_profile_id {
        if let Some(profile) = latest_vault.find_profile_mut(&pid) {
            profile.client_id = effective_client_id;
            profile.identity = StoredIdentity {
                name: verified.name.or_else(|| profile.identity.name.clone()),
                email: verified.email.or_else(|| profile.identity.email.clone()),
            };
            if let Some(lbl) = custom_label {
                profile.label = lbl;
            }
            profile.status = "connected".to_string();
            profile.scopes = granted_scopes;
            profile.sharing = sharing;
            profile.credentials = Some(credentials);
            profile.pending_refresh = None;
            profile.saved_at = saved_at;
        }
        pid
    } else if let Some(existing_same_sub) = latest_vault
        .profiles
        .iter_mut()
        .find(|p| p.subject == verified.sub)
    {
        existing_same_sub.client_id = effective_client_id;
        existing_same_sub.identity = StoredIdentity {
            name: verified
                .name
                .or_else(|| existing_same_sub.identity.name.clone()),
            email: verified
                .email
                .or_else(|| existing_same_sub.identity.email.clone()),
        };
        if let Some(lbl) = custom_label {
            existing_same_sub.label = lbl;
        }
        existing_same_sub.status = "connected".to_string();
        existing_same_sub.scopes = granted_scopes;
        existing_same_sub.sharing = sharing;
        existing_same_sub.credentials = Some(credentials);
        existing_same_sub.pending_refresh = None;
        existing_same_sub.saved_at = saved_at;
        existing_same_sub.id.clone()
    } else {
        let new_id = Uuid::new_v4().to_string();
        let label = custom_label
            .or_else(|| verified.name.clone())
            .or_else(|| verified.email.clone())
            .unwrap_or_else(|| "Conta ChatGPT".to_string());
        latest_vault.profiles.push(StoredProfile {
            id: new_id.clone(),
            label,
            client_id: effective_client_id,
            subject: verified.sub,
            identity: StoredIdentity {
                name: verified.name,
                email: verified.email,
            },
            status: "connected".to_string(),
            scopes: granted_scopes,
            sharing,
            credentials: Some(credentials),
            pending_refresh: None,
            saved_at,
        });
        new_id
    };

    latest_vault.active_profile_id = Some(resolved_profile_id);
    chatgpt_vault::save_vault(app, &latest_vault)
        .map_err(|e| ChatGptErrorPayload::internal("vault_write_error", e))?;

    Ok(latest_vault.to_session_state(None))
}

fn mark_profile_reauth_required(app: &AppHandle, vault: &mut VaultData, profile_id: &str) {
    if let Some(profile) = vault.find_profile_mut(profile_id) {
        profile.status = "reauth_required".to_string();
        profile.credentials = None;
        profile.pending_refresh = None;
        profile.saved_at = now_unix_millis();
    }
    let _ = chatgpt_vault::save_vault(app, vault);
}

/// Ensures the active profile has a valid, fresh access token.
/// Serializes rotating refresh requests via `refresh_mutex` and persists a crash-safe
/// `pending_refresh` checkpoint before JWKS verification.
pub async fn ensure_fresh_access_token(
    app: &AppHandle,
    state: &ChatGptOAuthState,
    force_refresh: bool,
) -> Result<String, ChatGptErrorPayload> {
    let _refresh_guard = state.refresh_mutex.lock().await;

    let mut vault = chatgpt_vault::load_vault(app)
        .map_err(|e| ChatGptErrorPayload::internal("vault_read_error", e))?;

    let active_id = vault.active_profile_id.clone().ok_or_else(|| {
        ChatGptErrorPayload::internal(
            "not_connected",
            "Nenhuma conta ChatGPT conectada. Conecte sua assinatura nas Configurações.",
        )
    })?;

    let (client_id, expected_subject, status, sharing, pending_refresh, current_creds) = {
        let profile = vault.find_profile(&active_id).ok_or_else(|| {
            ChatGptErrorPayload::internal(
                "not_connected",
                "Perfil ChatGPT ativo não encontrado. Reconecte sua conta nas Configurações.",
            )
        })?;
        (
            profile.client_id.clone(),
            profile.subject.clone(),
            profile.status.clone(),
            profile.sharing,
            profile.pending_refresh.clone(),
            profile.credentials.clone(),
        )
    };

    if status == "disconnected" {
        return Err(ChatGptErrorPayload::internal(
            "not_connected",
            "Conta ChatGPT desconectada. Clique em Conectar nas Configurações.",
        ));
    }

    if status == "reauth_required" {
        return Err(ChatGptErrorPayload::internal(
            "reauth_required",
            "Sua sessão ChatGPT expirou ou foi revogada. Reconecte sua conta nas Configurações.",
        ));
    }

    if !sharing {
        return Err(ChatGptErrorPayload::internal(
            "subscription_sharing_not_enabled",
            "O compartilhamento de assinatura ChatGPT (chatgpt.tokens.use.direct) não foi concedido. Clique em 'Reconectar com consentimento' nas Configurações.",
        ));
    }

    // Crash recovery: if a previous refresh persisted `pending_refresh` right before process exit,
    // verify and promote it before using or refreshing again!
    let mut effective_creds = if let Some(pending) = pending_refresh {
        let discovery = get_discovery(state).await?;
        if let Some(ref id_token) = pending.id_token {
            match verify_id_token_with_jwks_refresh(
                state,
                &discovery.jwks_uri,
                id_token,
                &client_id,
                None,
            )
            .await
            {
                Ok(verified) => {
                    if verified.sub != expected_subject {
                        mark_profile_reauth_required(app, &mut vault, &active_id);
                        return Err(ChatGptErrorPayload::internal(
                            "account_mismatch",
                            "ID token de renovação pertence a outra conta ChatGPT. Reconecte sua conta.",
                        ));
                    }
                    if let Some(profile) = vault.find_profile_mut(&active_id) {
                        profile.identity = StoredIdentity {
                            name: verified.name.or_else(|| profile.identity.name.clone()),
                            email: verified.email.or_else(|| profile.identity.email.clone()),
                        };
                        profile.credentials = Some(pending.clone());
                        profile.pending_refresh = None;
                        profile.status = "connected".to_string();
                        profile.saved_at = now_unix_millis();
                    }
                    chatgpt_vault::save_vault(app, &vault)
                        .map_err(|e| ChatGptErrorPayload::internal("vault_write_error", e))?;
                    pending
                }
                Err(err) => {
                    if is_terminal_refresh_error(&err.code) {
                        mark_profile_reauth_required(app, &mut vault, &active_id);
                    }
                    return Err(err);
                }
            }
        } else {
            if let Some(profile) = vault.find_profile_mut(&active_id) {
                profile.credentials = Some(pending.clone());
                profile.pending_refresh = None;
                profile.saved_at = now_unix_millis();
            }
            chatgpt_vault::save_vault(app, &vault)
                .map_err(|e| ChatGptErrorPayload::internal("vault_write_error", e))?;
            pending
        }
    } else {
        match current_creds {
            Some(c) => c,
            None => {
                mark_profile_reauth_required(app, &mut vault, &active_id);
                return Err(ChatGptErrorPayload::internal(
                    "reauth_required",
                    "Credenciais ChatGPT ausentes. Reconecte sua conta nas Configurações.",
                ));
            }
        }
    };

    let now = now_unix_secs();
    if !force_refresh && effective_creds.expires_at > now + ACCESS_TOKEN_REFRESH_MARGIN_SECS {
        return Ok(effective_creds.access_token);
    }

    // Respect earliest_refresh_at unless the token is already expired or server returned 401.
    if !force_refresh {
        if let Some(earliest) = effective_creds.earliest_refresh_at {
            if earliest > now && effective_creds.expires_at > now {
                return Ok(effective_creds.access_token);
            }
        }
    }

    let discovery = get_discovery(state).await?;

    // Refresh token request: OMIT `scope` per OpenAI SIWC spec.
    let form_params = [
        ("grant_type", "refresh_token"),
        ("client_id", client_id.as_str()),
        ("refresh_token", effective_creds.refresh_token.as_str()),
        ("resource", OPENAI_RESOURCE),
    ];

    let response = state
        .http_client
        .post(&discovery.token_endpoint)
        .header(reqwest::header::ACCEPT, "application/json")
        .form(&form_params)
        .timeout(HTTP_CONTROL_TIMEOUT)
        .send()
        .await
        .map_err(|e| {
            ChatGptErrorPayload::new(
                "refresh_network_error",
                format!("Falha de rede ao renovar sessão ChatGPT: {}", e),
                None,
                None,
                None,
                true,
            )
        })?;

    let status_code = response.status().as_u16();
    let request_id = extract_request_id(response.headers());
    let body = response.text().await.unwrap_or_default();

    if !(200..300).contains(&status_code) {
        let err = parse_oauth_http_error(status_code, &body, request_id);
        if is_terminal_refresh_error(&err.code) {
            mark_profile_reauth_required(app, &mut vault, &active_id);
        }
        return Err(err);
    }

    let parsed: TokenEndpointResponse = serde_json::from_str(&body).map_err(|e| {
        ChatGptErrorPayload::new(
            "refresh_parse_error",
            format!("Resposta de refresh OAuth inválida: {}", e),
            Some(status_code),
            None,
            request_id.clone(),
            false,
        )
    })?;

    let refresh_now = now_unix_secs();
    let next_expires_in = parsed.expires_in.unwrap_or(3600).max(60);
    let refreshed_id_token = parsed
        .id_token
        .clone()
        .filter(|s| !s.trim().is_empty());

    let next_creds = StoredCredentials {
        access_token: parsed.access_token,
        refresh_token: parsed
            .refresh_token
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| effective_creds.refresh_token.clone()),
        id_token: refreshed_id_token
            .clone()
            .or_else(|| effective_creds.id_token.clone()),
        expires_at: refresh_now + next_expires_in,
        earliest_refresh_at: parsed.earliest_refresh_at,
    };

    // CRITICAL: persist rotated refresh token checkpoint BEFORE verifying refreshed id_token via JWKS!
    if let Some(profile) = vault.find_profile_mut(&active_id) {
        profile.pending_refresh = Some(next_creds.clone());
    }
    chatgpt_vault::save_vault(app, &vault)
        .map_err(|e| ChatGptErrorPayload::internal("vault_write_error", e))?;

    let mut refreshed_identity: Option<VerifiedIdToken> = None;
    if let Some(ref id_token) = refreshed_id_token {
        match verify_id_token_with_jwks_refresh(
            state,
            &discovery.jwks_uri,
            id_token,
            &client_id,
            None,
        )
        .await
        {
            Ok(verified) => {
                if verified.sub != expected_subject {
                    mark_profile_reauth_required(app, &mut vault, &active_id);
                    return Err(ChatGptErrorPayload::internal(
                        "account_mismatch",
                        "ID token retornado na renovação pertence a outra conta ChatGPT.",
                    ));
                }
                refreshed_identity = Some(verified);
            }
            Err(err) => {
                if is_terminal_refresh_error(&err.code) {
                    mark_profile_reauth_required(app, &mut vault, &active_id);
                }
                return Err(err);
            }
        }
    }

    if let Some(profile) = vault.find_profile_mut(&active_id) {
        if let Some(verified) = refreshed_identity {
            profile.identity = StoredIdentity {
                name: verified.name.or_else(|| profile.identity.name.clone()),
                email: verified.email.or_else(|| profile.identity.email.clone()),
            };
        }
        if let Some(ref scope_str) = parsed.scope {
            let new_scopes = parse_scopes(Some(scope_str.as_str()));
            profile.sharing = has_direct_sharing_scope(&new_scopes);
            profile.scopes = new_scopes;
        }
        profile.credentials = Some(next_creds.clone());
        profile.pending_refresh = None;
        profile.status = "connected".to_string();
        profile.saved_at = now_unix_millis();
    }

    chatgpt_vault::save_vault(app, &vault)
        .map_err(|e| ChatGptErrorPayload::internal("vault_write_error", e))?;

    effective_creds = next_creds;
    Ok(effective_creds.access_token)
}

pub async fn disconnect_profile(
    app: &AppHandle,
    state: &ChatGptOAuthState,
    profile_id: Option<String>,
) -> Result<ChatGptDisconnectResponse, ChatGptErrorPayload> {
    let mut vault = chatgpt_vault::load_vault(app)
        .map_err(|e| ChatGptErrorPayload::internal("vault_read_error", e))?;

    let target_id = profile_id.or_else(|| vault.active_profile_id.clone());
    let Some(target_id) = target_id else {
        return Ok(ChatGptDisconnectResponse {
            session: vault.to_session_state(None),
            revoked_remotely: true,
        });
    };

    let revoke_info = vault.find_profile(&target_id).and_then(|profile| {
        let token = profile
            .pending_refresh
            .as_ref()
            .map(|c| c.refresh_token.clone())
            .or_else(|| profile.credentials.as_ref().map(|c| c.refresh_token.clone()));
        token.map(|rt| (profile.client_id.clone(), rt))
    });

    let mut revoked_remotely = true;
    if let Some((client_id, refresh_token)) = revoke_info {
        revoked_remotely = false;
        let revoke_url = match get_discovery(state).await {
            Ok(doc) => doc
                .revocation_endpoint
                .unwrap_or_else(|| DEFAULT_REVOCATION_ENDPOINT.to_string()),
            Err(_) => DEFAULT_REVOCATION_ENDPOINT.to_string(),
        };

        let form_params = [
            ("token", refresh_token.as_str()),
            ("token_type_hint", "refresh_token"),
            ("client_id", client_id.as_str()),
        ];

        for attempt in 0..2 {
            let res = state
                .http_client
                .post(&revoke_url)
                .header(reqwest::header::ACCEPT, "application/json")
                .form(&form_params)
                .timeout(HTTP_CONTROL_TIMEOUT)
                .send()
                .await;

            match res {
                Ok(resp) if resp.status().is_success() => {
                    revoked_remotely = true;
                    break;
                }
                Ok(resp) if resp.status().as_u16() >= 500 && attempt == 0 => {
                    tokio::time::sleep(Duration::from_millis(300)).await;
                }
                Err(_) if attempt == 0 => {
                    tokio::time::sleep(Duration::from_millis(300)).await;
                }
                _ => break,
            }
        }
    }

    // Clear tokens locally while RETAINING client_id, subject, identity, and label for seamless re-login!
    if let Some(profile) = vault.find_profile_mut(&target_id) {
        profile.credentials = None;
        profile.pending_refresh = None;
        profile.status = "disconnected".to_string();
        profile.saved_at = now_unix_millis();
    }

    chatgpt_vault::save_vault(app, &vault)
        .map_err(|e| ChatGptErrorPayload::internal("vault_write_error", e))?;

    Ok(ChatGptDisconnectResponse {
        session: vault.to_session_state(None),
        revoked_remotely,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_s256_matches_rfc7636_test_vector() {
        // RFC 7636 Appendix B official test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected_challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(compute_pkce_s256_challenge(verifier), expected_challenge);
    }

    #[test]
    fn authorize_url_builder_first_time_vs_returning() {
        let first_url = build_authorize_url(&AuthorizeUrlParams {
            authorization_endpoint: "https://auth.openai.com/oauth/authorize",
            redirect_uri: "http://127.0.0.1:45123/auth/callback",
            state: "state-123",
            nonce: "nonce-456",
            code_challenge: "challenge-789",
            host_id: Some("urn:uuid:11111111-2222-3333-4444-555555555555"),
            existing_client_id: None,
            login_hint: None,
            reconsent: false,
        })
        .expect("first-time authorize URL should build");

        let parsed_first = Url::parse(&first_url).unwrap();
        let params_first: std::collections::HashMap<_, _> =
            parsed_first.query_pairs().into_owned().collect();

        assert_eq!(
            params_first.get("client_id").map(String::as_str),
            Some(DYNAMIC_AGENT_CLIENT_ID)
        );
        assert_eq!(
            params_first.get("agent_name_hint").map(String::as_str),
            Some(AGENT_NAME_HINT)
        );
        assert_eq!(
            params_first.get("ext_agent_host_id").map(String::as_str),
            Some("urn:uuid:11111111-2222-3333-4444-555555555555")
        );
        assert_eq!(
            params_first.get("resource").map(String::as_str),
            Some(OPENAI_RESOURCE)
        );
        assert_eq!(
            params_first.get("code_challenge_method").map(String::as_str),
            Some("S256")
        );
        assert!(params_first
            .get("redirect_uri")
            .unwrap()
            .starts_with("http://127.0.0.1:"));
        assert!(!params_first.get("redirect_uri").unwrap().contains("localhost"));
        assert!(!params_first.contains_key("prompt"));

        // Returning / reauth with saved issued client_id + reconsent
        let returning_url = build_authorize_url(&AuthorizeUrlParams {
            authorization_endpoint: "https://auth.openai.com/oauth/authorize",
            redirect_uri: "http://127.0.0.1:45123/auth/callback",
            state: "state-abc",
            nonce: "nonce-def",
            code_challenge: "challenge-ghi",
            host_id: None,
            existing_client_id: Some("oaiapp_saved_client_42"),
            login_hint: Some("user@example.com"),
            reconsent: true,
        })
        .expect("returning authorize URL should build");

        let parsed_ret = Url::parse(&returning_url).unwrap();
        let params_ret: std::collections::HashMap<_, _> =
            parsed_ret.query_pairs().into_owned().collect();

        assert_eq!(
            params_ret.get("client_id").map(String::as_str),
            Some("oaiapp_saved_client_42")
        );
        assert!(
            !params_ret.contains_key("agent_name_hint"),
            "returning flow MUST omit agent_name_hint"
        );
        assert_eq!(
            params_ret.get("login_hint").map(String::as_str),
            Some("user@example.com")
        );
        assert_eq!(params_ret.get("prompt").map(String::as_str), Some("consent"));
    }

    #[test]
    fn validate_issued_client_id_rules() {
        assert!(validate_issued_client_id("oaiapp_test123-ABC").is_ok());
        assert!(validate_issued_client_id("").is_err());
        assert!(validate_issued_client_id(DYNAMIC_AGENT_CLIENT_ID).is_err());
        assert!(validate_issued_client_id("bad client id with spaces").is_err());
        assert!(validate_issued_client_id(&"a".repeat(201)).is_err());
    }

    #[tokio::test]
    async fn loopback_server_handles_favicon_bad_state_and_valid_callback() {
        let (listener, port, redirect_uri) = bind_loopback_listener()
            .await
            .expect("loopback listener should bind");
        assert!(redirect_uri.starts_with("http://127.0.0.1:"));
        assert!(!redirect_uri.contains("localhost"));

        let expected_state = "secret_state_value_999";
        let cancel = Arc::new(Notify::new());

        let server_task = tokio::spawn(wait_for_oauth_callback(
            listener,
            port,
            expected_state,
            Duration::from_secs(10),
            Arc::clone(&cancel),
        ));

        let send_raw = |request: String| async move {
            let mut stream = TcpStream::connect(format!("127.0.0.1:{}", port))
                .await
                .expect("client connect");
            stream.write_all(request.as_bytes()).await.unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).await.unwrap();
            resp
        };

        // 1. Unrelated /favicon.ico -> 404, server keeps listening
        let fav_resp = send_raw(format!(
            "GET /favicon.ico HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
            port
        ))
        .await;
        assert!(fav_resp.starts_with("HTTP/1.1 404 Not Found"));

        // 2. Mismatched state -> 400, server keeps listening
        let bad_state_resp = send_raw(format!(
            "GET /auth/callback?code=evil&state=wrong_state HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
            port
        ))
        .await;
        assert!(bad_state_resp.starts_with("HTTP/1.1 400 Bad Request"));

        // 3. Valid callback -> 200 HTML with security headers + history.replaceState
        let ok_resp = send_raw(format!(
            "GET /auth/callback?code=abc&state={}&client_id=oaiapp_test123 HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
            expected_state, port
        ))
        .await;
        assert!(ok_resp.starts_with("HTTP/1.1 200 OK"));
        assert!(ok_resp.contains("Cache-Control: no-store"));
        assert!(ok_resp.contains("Referrer-Policy: no-referrer"));
        assert!(ok_resp.contains(CALLBACK_REPLACE_SCRIPT));

        let callback = server_task
            .await
            .expect("task join")
            .expect("callback result");
        assert_eq!(callback.code, "abc");
        assert_eq!(callback.client_id.as_deref(), Some("oaiapp_test123"));
    }

    #[tokio::test]
    async fn live_openai_oidc_discovery_and_jwks_smoke_test() {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .build()
            .expect("http client");

        match fetch_discovery_document(&client).await {
            Ok(doc) => {
                assert_eq!(doc.issuer.trim_end_matches('/'), OPENAI_ISSUER);
                assert!(doc.authorization_endpoint.starts_with(OPENAI_AUTH_ORIGIN_PREFIX));
                assert!(doc.token_endpoint.starts_with(OPENAI_AUTH_ORIGIN_PREFIX));
                assert!(doc.jwks_uri.starts_with(OPENAI_AUTH_ORIGIN_PREFIX));

                let jwks = fetch_jwks_keys(&client, &doc.jwks_uri)
                    .await
                    .expect("JWKS fetch should succeed when discovery succeeded");
                assert!(!jwks.is_empty(), "OpenAI JWKS must expose at least one RSA key");
            }
            Err(err) if err.code == "discovery_network_error" => {
                // Gracefully skip if running offline/sandboxed without outbound internet access.
                eprintln!(
                    "Live OpenAI discovery skipped (offline environment): {}",
                    err.message
                );
            }
            Err(err) => {
                panic!(
                    "Unexpected OpenAI discovery error: code={} message={}",
                    err.code, err.message
                );
            }
        }
    }
}
