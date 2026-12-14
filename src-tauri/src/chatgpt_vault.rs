use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use keyring::Entry;
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
const KEYRING_SERVICE: &str = "MangAI Translator";
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const KEYRING_MASTER_KEY_ACCOUNT: &str = "chatgpt_oauth_master_key";
const HOST_ID_FILE_NAME: &str = "chatgpt-host.json";
const VAULT_FILE_NAME: &str = "chatgpt-auth.enc.json";
pub(crate) const VAULT_ENVELOPE_VERSION: u32 = 1;
pub(crate) const VAULT_ALGORITHM: &str = "AES-256-GCM";
const HOST_FILE_VERSION: u32 = 1;

static VAULT_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn vault_io_lock() -> &'static Mutex<()> {
    VAULT_IO_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct HostIdFile {
    version: u32,
    id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct EncryptedVaultEnvelope {
    pub version: u32,
    pub alg: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct StoredIdentity {
    pub name: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredCredentials {
    pub access_token: String,
    pub refresh_token: String,
    pub id_token: Option<String>,
    /// Unix timestamp in seconds when the access token expires.
    pub expires_at: i64,
    /// Optional earliest Unix timestamp (seconds) before proactive refresh should occur.
    pub earliest_refresh_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredProfile {
    pub id: String,
    pub label: String,
    pub client_id: String,
    pub subject: String,
    pub identity: StoredIdentity,
    /// "connected" | "disconnected" | "reauth_required"
    pub status: String,
    pub scopes: Vec<String>,
    pub sharing: bool,
    pub credentials: Option<StoredCredentials>,
    /// Crash-safe refresh checkpoint persisted BEFORE verifying refreshed id_token against JWKS.
    pub pending_refresh: Option<StoredCredentials>,
    /// Unix timestamp in milliseconds when the profile was last updated.
    pub saved_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingRegistration {
    pub client_id: String,
    pub label: Option<String>,
    /// Unix timestamp in milliseconds.
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct VaultData {
    pub active_profile_id: Option<String>,
    #[serde(default)]
    pub profiles: Vec<StoredProfile>,
    #[serde(default)]
    pub pending_registrations: Vec<PendingRegistration>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptIdentity {
    pub name: Option<String>,
    pub email: Option<String>,
}

impl From<&StoredIdentity> for ChatGptIdentity {
    fn from(value: &StoredIdentity) -> Self {
        Self {
            name: value.name.clone(),
            email: value.email.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptProfileSummary {
    pub id: String,
    pub label: String,
    pub client_id: String,
    pub subject: String,
    pub identity: ChatGptIdentity,
    pub status: String,
    pub sharing: bool,
    pub scopes: Vec<String>,
    pub saved_at: i64,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatGptSessionState {
    pub status: String,
    pub active_profile_id: Option<String>,
    pub sharing: bool,
    pub identity: Option<ChatGptIdentity>,
    pub client_id: Option<String>,
    pub subject: Option<String>,
    pub scopes: Vec<String>,
    pub last_error: Option<String>,
}

impl VaultData {
    pub fn active_profile(&self) -> Option<&StoredProfile> {
        let active_id = self.active_profile_id.as_deref()?;
        self.profiles.iter().find(|p| p.id == active_id)
    }

    pub fn find_profile(&self, profile_id: &str) -> Option<&StoredProfile> {
        self.profiles.iter().find(|p| p.id == profile_id)
    }

    pub fn find_profile_mut(&mut self, profile_id: &str) -> Option<&mut StoredProfile> {
        self.profiles.iter_mut().find(|p| p.id == profile_id)
    }

    /// Converts the vault into the sanitized frontend session state.
    /// Raw OAuth tokens are never serialized or exposed.
    pub fn to_session_state(&self, last_error: Option<String>) -> ChatGptSessionState {
        match self.active_profile() {
            Some(profile) => ChatGptSessionState {
                status: profile.status.clone(),
                active_profile_id: Some(profile.id.clone()),
                sharing: profile.sharing,
                identity: Some(ChatGptIdentity::from(&profile.identity)),
                client_id: Some(profile.client_id.clone()),
                subject: Some(profile.subject.clone()),
                scopes: profile.scopes.clone(),
                last_error,
            },
            None => ChatGptSessionState {
                status: "disconnected".to_string(),
                active_profile_id: None,
                sharing: false,
                identity: None,
                client_id: None,
                subject: None,
                scopes: Vec::new(),
                last_error,
            },
        }
    }

    /// Converts all stored profiles into sanitized summaries without tokens.
    pub fn to_profile_summaries(&self) -> Vec<ChatGptProfileSummary> {
        self.profiles
            .iter()
            .map(|profile| ChatGptProfileSummary {
                id: profile.id.clone(),
                label: profile.label.clone(),
                client_id: profile.client_id.clone(),
                subject: profile.subject.clone(),
                identity: ChatGptIdentity::from(&profile.identity),
                status: profile.status.clone(),
                sharing: profile.sharing,
                scopes: profile.scopes.clone(),
                saved_at: profile.saved_at,
                is_active: self.active_profile_id.as_deref() == Some(profile.id.as_str()),
            })
            .collect()
    }
}

pub(crate) fn encode_hex_lower(bytes: &[u8]) -> String {
    const HEX_CHARS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        out.push(HEX_CHARS[(byte >> 4) as usize] as char);
        out.push(HEX_CHARS[(byte & 0x0f) as usize] as char);
    }
    out
}

pub(crate) fn decode_hex_32(hex: &str) -> Result<[u8; 32], String> {
    let trimmed = hex.trim();
    if trimmed.len() != 64 {
        return Err(format!(
            "Chave mestra do cofre inválida: esperado 64 caracteres hex, encontrado {}",
            trimmed.len()
        ));
    }

    let mut out = [0u8; 32];
    let bytes = trimmed.as_bytes();
    for index in 0..32 {
        let hi = hex_nibble(bytes[index * 2])?;
        let lo = hex_nibble(bytes[index * 2 + 1])?;
        out[index] = (hi << 4) | lo;
    }
    Ok(out)
}

fn hex_nibble(byte: u8) -> Result<u8, String> {
    match byte {
        b'0'..=b'9' => Ok(byte - b'0'),
        b'a'..=b'f' => Ok(byte - b'a' + 10),
        b'A'..=b'F' => Ok(byte - b'A' + 10),
        _ => Err("Caractere hexadecimal inválido na chave mestra do cofre.".to_string()),
    }
}

fn write_file_atomic(target: &Path, content: &[u8]) -> Result<(), String> {
    write_file_atomic_with_mode(target, content, false)
}

pub(crate) fn write_file_atomic_secure(target: &Path, content: &[u8]) -> Result<(), String> {
    write_file_atomic_with_mode(target, content, true)
}

fn write_file_atomic_with_mode(target: &Path, content: &[u8], restrict_permissions: bool) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Falha ao criar diretório de configuração: {}", e))?;
    }

    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Nome de arquivo de destino inválido.".to_string())?;
    let tmp_path = target.with_file_name(format!("{}.{}.tmp", file_name, Uuid::new_v4()));

    {
        #[cfg(unix)]
        let mut file = {
            use std::os::unix::fs::OpenOptionsExt;
            let mut opts = fs::OpenOptions::new();
            opts.write(true).create(true).truncate(true);
            if restrict_permissions {
                opts.mode(0o600);
            }
            opts.open(&tmp_path)
                .map_err(|e| format!("Falha ao criar arquivo temporário do cofre: {}", e))?
        };
        #[cfg(not(unix))]
        let mut file = {
            let _ = restrict_permissions;
            fs::File::create(&tmp_path)
                .map_err(|e| format!("Falha ao criar arquivo temporário do cofre: {}", e))?
        };
        file.write_all(content)
            .map_err(|e| format!("Falha ao gravar dados temporários do cofre: {}", e))?;
        #[cfg(unix)]
        if restrict_permissions {
            use std::os::unix::fs::PermissionsExt;
            file.set_permissions(fs::Permissions::from_mode(0o600))
                .map_err(|e| format!("Falha ao aplicar permissões 0600 no cofre: {}", e))?;
        }
        file.sync_all()
            .map_err(|e| format!("Falha ao sincronizar arquivo temporário do cofre: {}", e))?;
    }

    if let Err(rename_err) = fs::rename(&tmp_path, target) {
        if target.exists() {
            let _ = fs::remove_file(target);
            if let Err(retry_err) = fs::rename(&tmp_path, target) {
                let _ = fs::remove_file(&tmp_path);
                return Err(format!(
                    "Falha ao substituir arquivo do cofre atomicamente: {} (tentativa inicial: {})",
                    retry_err, rename_err
                ));
            }
        } else {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!(
                "Falha ao mover arquivo temporário do cofre: {}",
                rename_err
            ));
        }
    }

    Ok(())
}

/// Encrypts plaintext using AES-256-GCM with a random 12-byte nonce prepended to the output.
pub fn encrypt_vault_bytes(key: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>, String> {
    let rng = SystemRandom::new();
    let mut nonce_bytes = [0u8; NONCE_LEN];
    rng.fill(&mut nonce_bytes)
        .map_err(|_| "Falha ao gerar nonce aleatório para o cofre.".to_string())?;

    let unbound_key = UnboundKey::new(&AES_256_GCM, key)
        .map_err(|_| "Falha ao inicializar chave AES-256-GCM.".to_string())?;
    let sealing_key = LessSafeKey::new(unbound_key);
    let nonce = Nonce::assume_unique_for_key(nonce_bytes);

    let mut in_out = plaintext.to_vec();
    sealing_key
        .seal_in_place_append_tag(nonce, Aad::empty(), &mut in_out)
        .map_err(|_| "Falha ao criptografar o cofre ChatGPT.".to_string())?;

    let mut result = Vec::with_capacity(NONCE_LEN + in_out.len());
    result.extend_from_slice(&nonce_bytes);
    result.extend_from_slice(&in_out);
    Ok(result)
}

/// Decrypts bytes produced by `encrypt_vault_bytes`, failing if ciphertext or tag is tampered with.
pub fn decrypt_vault_bytes(key: &[u8; 32], ciphertext: &[u8]) -> Result<Vec<u8>, String> {
    let min_len = NONCE_LEN + AES_256_GCM.tag_len();
    if ciphertext.len() < min_len {
        return Err("Conteúdo criptografado do cofre está corrompido ou truncado.".to_string());
    }

    let (nonce_slice, body) = ciphertext.split_at(NONCE_LEN);
    let mut nonce_bytes = [0u8; NONCE_LEN];
    nonce_bytes.copy_from_slice(nonce_slice);

    let unbound_key = UnboundKey::new(&AES_256_GCM, key)
        .map_err(|_| "Falha ao inicializar chave AES-256-GCM.".to_string())?;
    let opening_key = LessSafeKey::new(unbound_key);
    let nonce = Nonce::assume_unique_for_key(nonce_bytes);

    let mut buf = body.to_vec();
    let plaintext = opening_key
        .open_in_place(nonce, Aad::empty(), &mut buf)
        .map_err(|_| "Falha ao autenticar/descriptografar o cofre ChatGPT.".to_string())?;

    Ok(plaintext.to_vec())
}

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn vault_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(config_dir(app)?.join(VAULT_FILE_NAME))
}

fn host_id_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(config_dir(app)?.join(HOST_ID_FILE_NAME))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn keyring_master_key_entry() -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, KEYRING_MASTER_KEY_ACCOUNT)
        .map_err(|e| format!("Falha ao acessar chaveiro do sistema: {}", e))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn get_existing_master_key(_app: &AppHandle) -> Result<Option<[u8; 32]>, String> {
    let entry = keyring_master_key_entry()?;
    match entry.get_password() {
        Ok(hex) => Ok(Some(decode_hex_32(&hex)?)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Falha ao ler chave mestra do chaveiro: {}", e)),
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn get_or_create_master_key(app: &AppHandle) -> Result<[u8; 32], String> {
    if let Some(existing) = get_existing_master_key(app)? {
        return Ok(existing);
    }

    let rng = SystemRandom::new();
    let mut raw_key = [0u8; 32];
    rng.fill(&mut raw_key)
        .map_err(|_| "Falha ao gerar chave mestra criptográfica.".to_string())?;

    let hex = encode_hex_lower(&raw_key);
    let entry = keyring_master_key_entry()?;
    entry
        .set_password(&hex)
        .map_err(|e| format!("Falha ao gravar chave mestra no chaveiro do sistema: {}", e))?;

    Ok(raw_key)
}

#[cfg(target_os = "android")]
fn get_existing_master_key(app: &AppHandle) -> Result<Option<[u8; 32]>, String> {
    crate::android_vault::get_existing_master_key(app)
}

#[cfg(target_os = "android")]
fn get_or_create_master_key(app: &AppHandle) -> Result<[u8; 32], String> {
    crate::android_vault::get_or_create_master_key(app)
}

/// Loads or creates the stable per-installation host ID (`urn:uuid:<v4>`).
/// Generated once and never regenerated on sign-out or restart.
pub fn get_or_create_host_id(app: &AppHandle) -> Result<String, String> {
    let _lock = vault_io_lock()
        .lock()
        .map_err(|_| "Falha ao adquirir bloqueio do cofre.".to_string())?;
    let path = host_id_file_path(app)?;
    get_or_create_host_id_at_path(&path)
}

pub fn get_or_create_host_id_at_path(path: &Path) -> Result<String, String> {
    if path.exists() {
        let raw = fs::read_to_string(path)
            .map_err(|e| format!("Falha ao ler arquivo de host ID: {}", e))?;
        if let Ok(parsed) = serde_json::from_str::<HostIdFile>(&raw) {
            if parsed.id.starts_with("urn:uuid:") && parsed.id.len() > 16 {
                return Ok(parsed.id);
            }
        }
    }

    let host_file = HostIdFile {
        version: HOST_FILE_VERSION,
        id: format!("urn:uuid:{}", Uuid::new_v4()),
    };
    let serialized = serde_json::to_vec_pretty(&host_file)
        .map_err(|e| format!("Falha ao serializar host ID: {}", e))?;
    write_file_atomic(path, &serialized)?;
    Ok(host_file.id)
}

pub fn load_vault(app: &AppHandle) -> Result<VaultData, String> {
    let _lock = vault_io_lock()
        .lock()
        .map_err(|_| "Falha ao adquirir bloqueio do cofre.".to_string())?;
    let path = vault_file_path(app)?;
    if !path.exists() {
        return Ok(VaultData::default());
    }

    let key = get_existing_master_key(app)?.ok_or_else(|| {
        "Chave mestra do cofre ChatGPT ausente. Reconecte sua conta ChatGPT.".to_string()
    })?;

    load_vault_from_path(&path, &key)
}

pub fn load_vault_from_path(path: &Path, key: &[u8; 32]) -> Result<VaultData, String> {
    if !path.exists() {
        return Ok(VaultData::default());
    }

    let raw = fs::read(path).map_err(|e| format!("Falha ao ler arquivo do cofre ChatGPT: {}", e))?;
    let envelope: EncryptedVaultEnvelope = serde_json::from_slice(&raw)
        .map_err(|e| format!("Envelope JSON do cofre ChatGPT inválido: {}", e))?;

    if envelope.version != VAULT_ENVELOPE_VERSION || envelope.alg != VAULT_ALGORITHM {
        return Err(format!(
            "Versão ou algoritmo de cofre não suportado (v{}, {}).",
            envelope.version, envelope.alg
        ));
    }

    let ciphertext = BASE64_STANDARD
        .decode(envelope.data.trim())
        .map_err(|e| format!("Dados Base64 do cofre ChatGPT inválidos: {}", e))?;
    let plaintext = decrypt_vault_bytes(key, &ciphertext)?;

    serde_json::from_slice::<VaultData>(&plaintext)
        .map_err(|e| format!("Payload descriptografado do cofre ChatGPT inválido: {}", e))
}

pub fn save_vault(app: &AppHandle, vault: &VaultData) -> Result<(), String> {
    let _lock = vault_io_lock()
        .lock()
        .map_err(|_| "Falha ao adquirir bloqueio do cofre.".to_string())?;
    let path = vault_file_path(app)?;
    let key = get_or_create_master_key(app)?;
    save_vault_to_path(&path, &key, vault)
}

pub fn save_vault_to_path(path: &Path, key: &[u8; 32], vault: &VaultData) -> Result<(), String> {
    let plaintext = serde_json::to_vec(vault)
        .map_err(|e| format!("Falha ao serializar dados do cofre ChatGPT: {}", e))?;
    let ciphertext = encrypt_vault_bytes(key, &plaintext)?;
    let envelope = EncryptedVaultEnvelope {
        version: VAULT_ENVELOPE_VERSION,
        alg: VAULT_ALGORITHM.to_string(),
        data: BASE64_STANDARD.encode(&ciphertext),
    };
    let serialized = serde_json::to_vec_pretty(&envelope)
        .map_err(|e| format!("Falha ao serializar envelope do cofre ChatGPT: {}", e))?;
    write_file_atomic_secure(path, &serialized)
}

/// Clears the encrypted ChatGPT auth vault file and (on desktop) deletes its OS keyring master key.
/// On Android, preserves `.mangai_vault.key` so API keys in `api-secrets.enc.json` stay readable.
/// Preserves `chatgpt-host.json` so the stable installation host ID is never regenerated.
pub fn wipe_vault(app: &AppHandle) -> Result<(), String> {
    let _lock = vault_io_lock()
        .lock()
        .map_err(|_| "Falha ao adquirir bloqueio do cofre.".to_string())?;
    let path = vault_file_path(app)?;
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|e| format!("Falha ao remover arquivo do cofre ChatGPT: {}", e))?;
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if let Ok(entry) = keyring_master_key_entry() {
        match entry.delete_credential() {
            Ok(_) | Err(keyring::Error::NoEntry) => {}
            Err(e) => {
                return Err(format!(
                    "Falha ao remover chave mestra do cofre ChatGPT: {}",
                    e
                ));
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes_256_gcm_roundtrip_and_tamper_detection() {
        let key = [0x42u8; 32];
        let payload = br#"{"active_profile_id":"prof-1","profiles":[{"access_token":"eyJhbGciOiJSUzI1NiJ9.large-jwt-payload"}]}"#;

        let encrypted = encrypt_vault_bytes(&key, payload).expect("encryption should succeed");
        assert!(encrypted.len() > payload.len() + NONCE_LEN);

        let decrypted = decrypt_vault_bytes(&key, &encrypted).expect("decryption should succeed");
        assert_eq!(decrypted, payload);

        // Flip a byte inside the ciphertext body -> authentication tag MUST fail
        let mut tampered_body = encrypted.clone();
        let mid = NONCE_LEN + 5;
        tampered_body[mid] ^= 0x01;
        assert!(
            decrypt_vault_bytes(&key, &tampered_body).is_err(),
            "flipped ciphertext byte must fail GCM authentication"
        );

        // Flip a byte inside the nonce -> authentication tag MUST fail
        let mut tampered_nonce = encrypted.clone();
        tampered_nonce[0] ^= 0x80;
        assert!(
            decrypt_vault_bytes(&key, &tampered_nonce).is_err(),
            "flipped nonce byte must fail GCM authentication"
        );

        // Wrong key -> authentication tag MUST fail
        let wrong_key = [0x24u8; 32];
        assert!(
            decrypt_vault_bytes(&wrong_key, &encrypted).is_err(),
            "wrong key must fail decryption"
        );
    }

    #[test]
    fn vault_file_roundtrip_and_sanitized_session_hides_tokens() {
        let temp_dir = std::env::temp_dir().join(format!("mangai-vault-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).unwrap();
        let vault_path = temp_dir.join(VAULT_FILE_NAME);
        let host_path = temp_dir.join(HOST_ID_FILE_NAME);

        let host1 = get_or_create_host_id_at_path(&host_path).unwrap();
        let host2 = get_or_create_host_id_at_path(&host_path).unwrap();
        assert!(host1.starts_with("urn:uuid:"));
        assert_eq!(host1, host2, "host ID must persist identically across loads");

        let key = [0xABu8; 32];
        let vault = VaultData {
            active_profile_id: Some("p1".to_string()),
            profiles: vec![StoredProfile {
                id: "p1".to_string(),
                label: "Conta Principal".to_string(),
                client_id: "oaiapp_abc123".to_string(),
                subject: "user-sub-1".to_string(),
                identity: StoredIdentity {
                    name: Some("Levi".to_string()),
                    email: Some("levi@example.com".to_string()),
                },
                status: "connected".to_string(),
                scopes: vec![
                    "openid".to_string(),
                    "chatgpt.tokens.use.direct".to_string(),
                ],
                sharing: true,
                credentials: Some(StoredCredentials {
                    access_token: "SECRET_ACCESS_TOKEN_DO_NOT_LEAK".to_string(),
                    refresh_token: "SECRET_REFRESH_TOKEN_DO_NOT_LEAK".to_string(),
                    id_token: Some("SECRET_ID_TOKEN_DO_NOT_LEAK".to_string()),
                    expires_at: 2_000_000_000,
                    earliest_refresh_at: None,
                }),
                pending_refresh: None,
                saved_at: 1_700_000_000_000,
            }],
            pending_registrations: vec![],
        };

        save_vault_to_path(&vault_path, &key, &vault).unwrap();
        let raw_file = fs::read_to_string(&vault_path).unwrap();
        assert!(!raw_file.contains("SECRET_ACCESS_TOKEN_DO_NOT_LEAK"));
        assert!(!raw_file.contains("SECRET_REFRESH_TOKEN_DO_NOT_LEAK"));

        let loaded = load_vault_from_path(&vault_path, &key).unwrap();
        assert_eq!(loaded.profiles.len(), 1);
        assert_eq!(
            loaded.profiles[0]
                .credentials
                .as_ref()
                .unwrap()
                .access_token,
            "SECRET_ACCESS_TOKEN_DO_NOT_LEAK"
        );

        let session_json = serde_json::to_string(&loaded.to_session_state(None)).unwrap();
        assert!(!session_json.contains("SECRET_ACCESS_TOKEN"));
        assert!(!session_json.contains("SECRET_REFRESH_TOKEN"));
        assert!(session_json.contains("\"activeProfileId\":\"p1\""));
        assert!(session_json.contains("\"sharing\":true"));

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn hex_key_encoding_is_within_windows_credential_limit() {
        let key = [0xEFu8; 32];
        let hex = encode_hex_lower(&key);
        assert_eq!(hex.len(), 64);
        assert!(hex.len() * 2 < 2560); // UTF-16LE bytes well under Windows 2560-byte limit
        assert_eq!(decode_hex_32(&hex).unwrap(), key);
    }
}
