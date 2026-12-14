#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use crate::chatgpt_vault::{
    decode_hex_32, decrypt_vault_bytes, encode_hex_lower, encrypt_vault_bytes,
    write_file_atomic_secure, EncryptedVaultEnvelope, VAULT_ALGORITHM, VAULT_ENVELOPE_VERSION,
};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use ring::rand::{SecureRandom, SystemRandom};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

pub const MASTER_KEY_FILE_NAME: &str = ".mangai_vault.key";
pub const API_SECRETS_FILE_NAME: &str = "api-secrets.enc.json";
const CHATGPT_VAULT_FILE_NAME: &str = "chatgpt-auth.enc.json";

static ANDROID_VAULT_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn android_vault_lock() -> &'static Mutex<()> {
    ANDROID_VAULT_LOCK.get_or_init(|| Mutex::new(()))
}

#[allow(dead_code)]
fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[allow(dead_code)]
pub fn master_key_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(config_dir(app)?.join(MASTER_KEY_FILE_NAME))
}

#[allow(dead_code)]
pub fn api_secrets_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(config_dir(app)?.join(API_SECRETS_FILE_NAME))
}

pub fn get_existing_master_key_at_path(path: &Path) -> Result<Option<[u8; 32]>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Falha ao ler chave mestra do cofre local: {}", e))?;
    Ok(Some(decode_hex_32(&raw)?))
}

pub fn get_or_create_master_key_at_path(path: &Path) -> Result<[u8; 32], String> {
    if let Some(existing) = get_existing_master_key_at_path(path)? {
        return Ok(existing);
    }

    let rng = SystemRandom::new();
    let mut raw_key = [0u8; 32];
    rng.fill(&mut raw_key)
        .map_err(|_| "Falha ao gerar chave mestra do cofre local.".to_string())?;

    let hex = encode_hex_lower(&raw_key);
    write_file_atomic_secure(path, hex.as_bytes())?;
    Ok(raw_key)
}

#[cfg(target_os = "android")]
pub fn get_existing_master_key(app: &AppHandle) -> Result<Option<[u8; 32]>, String> {
    let path = master_key_path(app)?;
    get_existing_master_key_at_path(&path)
}

#[cfg(target_os = "android")]
pub fn get_or_create_master_key(app: &AppHandle) -> Result<[u8; 32], String> {
    let path = master_key_path(app)?;
    get_or_create_master_key_at_path(&path)
}

pub fn load_secrets_map_at_path(
    secrets_path: &Path,
    key: &[u8; 32],
) -> Result<BTreeMap<String, String>, String> {
    if !secrets_path.exists() {
        return Ok(BTreeMap::new());
    }

    let raw = fs::read(secrets_path)
        .map_err(|e| format!("Falha ao ler arquivo do cofre de chaves: {}", e))?;
    let envelope: EncryptedVaultEnvelope = serde_json::from_slice(&raw)
        .map_err(|e| format!("Envelope JSON do cofre de chaves inválido: {}", e))?;

    if envelope.version != VAULT_ENVELOPE_VERSION || envelope.alg != VAULT_ALGORITHM {
        return Err(format!(
            "Versão ou algoritmo de cofre não suportado (v{}, {}).",
            envelope.version, envelope.alg
        ));
    }

    let ciphertext = BASE64_STANDARD
        .decode(envelope.data.trim())
        .map_err(|e| format!("Dados Base64 do cofre de chaves inválidos: {}", e))?;
    let plaintext = decrypt_vault_bytes(key, &ciphertext)?;

    serde_json::from_slice::<BTreeMap<String, String>>(&plaintext)
        .map_err(|e| format!("Payload descriptografado do cofre de chaves inválido: {}", e))
}

pub fn save_secrets_map_at_path(
    secrets_path: &Path,
    key: &[u8; 32],
    map: &BTreeMap<String, String>,
) -> Result<(), String> {
    let plaintext = serde_json::to_vec(map)
        .map_err(|e| format!("Falha ao serializar cofre de chaves: {}", e))?;
    let ciphertext = encrypt_vault_bytes(key, &plaintext)?;
    let envelope = EncryptedVaultEnvelope {
        version: VAULT_ENVELOPE_VERSION,
        alg: VAULT_ALGORITHM.to_string(),
        data: BASE64_STANDARD.encode(&ciphertext),
    };
    let serialized = serde_json::to_vec_pretty(&envelope)
        .map_err(|e| format!("Falha ao serializar envelope do cofre de chaves: {}", e))?;
    write_file_atomic_secure(secrets_path, &serialized)
}

pub fn get_secret_at_paths(
    key_path: &Path,
    secrets_path: &Path,
    provider: &str,
) -> Result<Option<String>, String> {
    let _lock = android_vault_lock()
        .lock()
        .map_err(|_| "Falha ao adquirir bloqueio do cofre local.".to_string())?;
    if !secrets_path.exists() {
        return Ok(None);
    }

    let key = get_existing_master_key_at_path(key_path)?.ok_or_else(|| {
        "Chave mestra do cofre local ausente. Reconfigure suas chaves de API.".to_string()
    })?;
    let map = load_secrets_map_at_path(secrets_path, &key)?;
    Ok(map.get(provider).cloned())
}

pub fn set_secret_at_paths(
    key_path: &Path,
    secrets_path: &Path,
    provider: &str,
    value: &str,
) -> Result<(), String> {
    let _lock = android_vault_lock()
        .lock()
        .map_err(|_| "Falha ao adquirir bloqueio do cofre local.".to_string())?;

    if value.is_empty() {
        if !secrets_path.exists() {
            return Ok(());
        }
        let key = get_existing_master_key_at_path(key_path)?.ok_or_else(|| {
            "Chave mestra do cofre local ausente ao remover credencial.".to_string()
        })?;
        let mut map = load_secrets_map_at_path(secrets_path, &key)?;
        map.remove(provider);
        save_secrets_map_at_path(secrets_path, &key, &map)?;
        return Ok(());
    }

    let key = get_or_create_master_key_at_path(key_path)?;
    let mut map = if secrets_path.exists() {
        load_secrets_map_at_path(secrets_path, &key)?
    } else {
        BTreeMap::new()
    };
    map.insert(provider.to_string(), value.to_string());
    save_secrets_map_at_path(secrets_path, &key, &map)
}

pub fn wipe_all_at_dir(config_dir: &Path) -> Result<(), String> {
    let _lock = android_vault_lock()
        .lock()
        .map_err(|_| "Falha ao adquirir bloqueio do cofre local.".to_string())?;

    for file_name in [API_SECRETS_FILE_NAME, CHATGPT_VAULT_FILE_NAME, MASTER_KEY_FILE_NAME] {
        let path = config_dir.join(file_name);
        if path.exists() {
            fs::remove_file(&path)
                .map_err(|e| format!("Falha ao remover '{}': {}", file_name, e))?;
        }
    }

    Ok(())
}

#[cfg(target_os = "android")]
pub fn get_secret(app: &AppHandle, provider: &str) -> Result<Option<String>, String> {
    let key_path = master_key_path(app)?;
    let secrets_path = api_secrets_path(app)?;
    get_secret_at_paths(&key_path, &secrets_path, provider)
}

#[cfg(target_os = "android")]
pub fn set_secret(app: &AppHandle, provider: &str, value: &str) -> Result<(), String> {
    let key_path = master_key_path(app)?;
    let secrets_path = api_secrets_path(app)?;
    set_secret_at_paths(&key_path, &secrets_path, provider, value)
}

#[cfg(target_os = "android")]
pub fn wipe_all(app: &AppHandle) -> Result<(), String> {
    let dir = config_dir(app)?;
    wipe_all_at_dir(&dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chatgpt_vault::{load_vault_from_path, save_vault_to_path, VaultData};
    use uuid::Uuid;

    #[test]
    fn android_vault_roundtrip_update_and_delete() {
        let temp_dir =
            std::env::temp_dir().join(format!("mangai-android-vault-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).unwrap();
        let key_path = temp_dir.join(MASTER_KEY_FILE_NAME);
        let secrets_path = temp_dir.join(API_SECRETS_FILE_NAME);

        // Missing file returns None cleanly without creating key
        assert_eq!(
            get_secret_at_paths(&key_path, &secrets_path, "gemini").unwrap(),
            None
        );
        assert!(!key_path.exists());

        set_secret_at_paths(&key_path, &secrets_path, "gemini", "AIzaSy-secret-gemini").unwrap();
        set_secret_at_paths(&key_path, &secrets_path, "groq", "gsk_secret_groq").unwrap();
        assert!(key_path.exists());
        assert!(secrets_path.exists());

        // Plaintext secret must never appear on disk
        let raw_file = fs::read_to_string(&secrets_path).unwrap();
        assert!(!raw_file.contains("AIzaSy-secret-gemini"));
        assert!(!raw_file.contains("gsk_secret_groq"));

        assert_eq!(
            get_secret_at_paths(&key_path, &secrets_path, "gemini").unwrap(),
            Some("AIzaSy-secret-gemini".to_string())
        );
        assert_eq!(
            get_secret_at_paths(&key_path, &secrets_path, "groq").unwrap(),
            Some("gsk_secret_groq".to_string())
        );

        // Empty value deletes only that provider
        set_secret_at_paths(&key_path, &secrets_path, "gemini", "").unwrap();
        assert_eq!(
            get_secret_at_paths(&key_path, &secrets_path, "gemini").unwrap(),
            None
        );
        assert_eq!(
            get_secret_at_paths(&key_path, &secrets_path, "groq").unwrap(),
            Some("gsk_secret_groq".to_string())
        );

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn android_vault_rejects_tampered_ciphertext_and_preserves_key_on_chatgpt_wipe() {
        let temp_dir =
            std::env::temp_dir().join(format!("mangai-android-tamper-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).unwrap();
        let key_path = temp_dir.join(MASTER_KEY_FILE_NAME);
        let secrets_path = temp_dir.join(API_SECRETS_FILE_NAME);
        let chatgpt_path = temp_dir.join(CHATGPT_VAULT_FILE_NAME);

        set_secret_at_paths(&key_path, &secrets_path, "openrouter", "sk-or-v1-secret").unwrap();
        let key = get_existing_master_key_at_path(&key_path)
            .unwrap()
            .expect("master key should exist");

        // Save a ChatGPT vault using the shared master key
        let chatgpt_vault = VaultData {
            active_profile_id: Some("prof-android".to_string()),
            ..Default::default()
        };
        save_vault_to_path(&chatgpt_path, &key, &chatgpt_vault).unwrap();

        // Simulate chatgpt_vault::wipe_vault on Android: removes ONLY chatgpt-auth.enc.json
        fs::remove_file(&chatgpt_path).unwrap();
        assert!(key_path.exists(), "master key must remain after ChatGPT vault wipe");
        assert_eq!(
            get_secret_at_paths(&key_path, &secrets_path, "openrouter").unwrap(),
            Some("sk-or-v1-secret".to_string())
        );

        // Tamper with api-secrets.enc.json payload -> must fail GCM authentication
        let mut envelope: EncryptedVaultEnvelope =
            serde_json::from_slice(&fs::read(&secrets_path).unwrap()).unwrap();
        let mut bytes = BASE64_STANDARD.decode(envelope.data.trim()).unwrap();
        let last = bytes.len() - 1;
        bytes[last] ^= 0x55;
        envelope.data = BASE64_STANDARD.encode(&bytes);
        fs::write(&secrets_path, serde_json::to_vec(&envelope).unwrap()).unwrap();

        assert!(
            get_secret_at_paths(&key_path, &secrets_path, "openrouter").is_err(),
            "tampered android secrets vault must fail decryption"
        );

        // Full wipe removes secrets, chatgpt vault, and master key
        save_vault_to_path(&chatgpt_path, &key, &chatgpt_vault).unwrap();
        assert!(load_vault_from_path(&chatgpt_path, &key).is_ok());
        wipe_all_at_dir(&temp_dir).unwrap();
        assert!(!key_path.exists());
        assert!(!secrets_path.exists());
        assert!(!chatgpt_path.exists());

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
