use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_android_updater::AndroidUpdaterExt;
use url::Url;

const LATEST_JSON_URL: &str =
    "https://github.com/Zentsy/MangAItranslator/releases/latest/download/latest.json";
const GITHUB_RELEASES_API_URL: &str =
    "https://api.github.com/repos/Zentsy/MangAItranslator/releases/latest";
const ANDROID_PLATFORM_KEY: &str = "android-aarch64";
const APK_MAGIC: [u8; 4] = [0x50, 0x4B, 0x03, 0x04]; // PK\x03\x04
const MAX_APK_BYTES: u64 = 512 * 1024 * 1024; // 512 MiB safety cap

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AndroidUpdateCheckPayload {
    pub available: bool,
    pub current_version: String,
    pub version: Option<String>,
    pub date: Option<String>,
    pub body: Option<String>,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AndroidInstallResult {
    pub launched: bool,
    pub permission_required: bool,
    pub apk_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidUpdateProgressEvent {
    pub stage: &'static str,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<u8>,
}

#[derive(Debug, Deserialize)]
struct LatestJsonManifest {
    version: String,
    pub_date: Option<String>,
    notes: Option<String>,
    #[serde(default)]
    platforms: HashMap<String, LatestJsonPlatform>,
}

#[derive(Debug, Deserialize)]
struct LatestJsonPlatform {
    url: String,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    published_at: Option<String>,
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedSemver {
    major: u64,
    minor: u64,
    patch: u64,
    pre: Option<String>,
}

fn parse_semver(raw: &str) -> Option<ParsedSemver> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let without_build = trimmed.split('+').next()?;
    let (core, pre) = match without_build.split_once('-') {
        Some((c, p)) => (c, Some(p.to_string())),
        None => (without_build, None),
    };

    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }

    Some(ParsedSemver {
        major,
        minor,
        patch,
        pre,
    })
}

pub fn is_version_newer(remote: &str, current: &str) -> bool {
    let (Some(r), Some(c)) = (parse_semver(remote), parse_semver(current)) else {
        return false;
    };

    match (r.major, r.minor, r.patch).cmp(&(c.major, c.minor, c.patch)) {
        std::cmp::Ordering::Greater => true,
        std::cmp::Ordering::Less => false,
        std::cmp::Ordering::Equal => match (&r.pre, &c.pre) {
            (None, Some(_)) => true,
            (Some(_), None) => false,
            (None, None) => false,
            (Some(rp), Some(cp)) => rp > cp,
        },
    }
}

fn build_updater_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(600))
        .user_agent(concat!("MangAI-Translator/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| format!("Falha ao inicializar cliente HTTP do atualizador: {}", e))
}

fn validate_download_url(raw_url: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw_url)
        .map_err(|e| format!("URL de download do APK inválida: {}", e))?;
    if parsed.scheme() != "https" {
        return Err("URL de atualização deve usar HTTPS.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL de atualização sem host válido.".to_string())?
        .to_ascii_lowercase();

    let allowed = host == "github.com"
        || host.ends_with(".github.com")
        || host == "objects.githubusercontent.com"
        || host == "release-assets.githubusercontent.com"
        || host.ends_with(".githubusercontent.com");

    if !allowed {
        return Err(format!(
            "Host de download '{}' não autorizado para atualização APK.",
            host
        ));
    }

    Ok(parsed)
}

fn sanitize_version_for_filename(version: &str) -> String {
    let clean: String = version
        .trim()
        .trim_start_matches(['v', 'V'])
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if clean.is_empty() {
        "latest".to_string()
    } else {
        clean
    }
}

fn verify_apk_magic_and_size(path: &Path, expected_len: Option<u64>) -> Result<(), String> {
    let metadata = fs::metadata(path)
        .map_err(|e| format!("Falha ao verificar arquivo APK baixado: {}", e))?;
    let actual_len = metadata.len();
    if actual_len < 4 {
        return Err("Arquivo APK baixado está vazio ou truncado.".to_string());
    }
    if let Some(expected) = expected_len {
        if expected > 0 && actual_len != expected {
            return Err(format!(
                "Tamanho do APK baixado ({} bytes) diverge do Content-Length esperado ({} bytes).",
                actual_len, expected
            ));
        }
    }

    let mut file = File::open(path)
        .map_err(|e| format!("Falha ao abrir APK para verificação de assinatura ZIP: {}", e))?;
    let mut magic = [0u8; 4];
    file.read_exact(&mut magic)
        .map_err(|e| format!("Falha ao ler cabeçalho do APK: {}", e))?;
    if magic != APK_MAGIC {
        return Err("Arquivo baixado não possui assinatura válida de pacote APK/ZIP.".to_string());
    }

    Ok(())
}

fn select_apk_asset(assets: &[GitHubAsset]) -> Option<&GitHubAsset> {
    let apks: Vec<&GitHubAsset> = assets
        .iter()
        .filter(|a| a.name.to_ascii_lowercase().ends_with(".apk"))
        .collect();

    if apks.is_empty() {
        return None;
    }

    apks.iter()
        .copied()
        .find(|a| {
            let lower = a.name.to_ascii_lowercase();
            lower.contains("arm64") || lower.contains("aarch64")
        })
        .or_else(|| Some(apks[0]))
}

fn resolve_from_latest_json(raw_json: &str, current_version: &str) -> Option<AndroidUpdateCheckPayload> {
    let manifest: LatestJsonManifest = serde_json::from_str(raw_json).ok()?;
    let platform = manifest.platforms.get(ANDROID_PLATFORM_KEY)?;
    let url = platform.url.trim();
    if url.is_empty() {
        return None;
    }

    let remote_version = manifest.version.trim().trim_start_matches(['v', 'V']).to_string();
    if !is_version_newer(&remote_version, current_version) {
        return Some(AndroidUpdateCheckPayload {
            available: false,
            current_version: current_version.to_string(),
            version: None,
            date: None,
            body: None,
            download_url: None,
            asset_name: None,
        });
    }

    let asset_name = Url::parse(url)
        .ok()
        .and_then(|u| {
            u.path_segments()
                .and_then(|mut s| s.next_back())
                .map(str::to_string)
        })
        .filter(|s| !s.is_empty());

    Some(AndroidUpdateCheckPayload {
        available: true,
        current_version: current_version.to_string(),
        version: Some(remote_version),
        date: manifest.pub_date,
        body: manifest.notes,
        download_url: Some(url.to_string()),
        asset_name,
    })
}

fn resolve_from_github_release(raw_json: &str, current_version: &str) -> Result<AndroidUpdateCheckPayload, String> {
    let release: GitHubRelease = serde_json::from_str(raw_json)
        .map_err(|e| format!("Resposta da API de releases do GitHub inválida: {}", e))?;

    let remote_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();

    if !is_version_newer(&remote_version, current_version) {
        return Ok(AndroidUpdateCheckPayload {
            available: false,
            current_version: current_version.to_string(),
            version: None,
            date: None,
            body: None,
            download_url: None,
            asset_name: None,
        });
    }

    let Some(asset) = select_apk_asset(&release.assets) else {
        return Ok(AndroidUpdateCheckPayload {
            available: false,
            current_version: current_version.to_string(),
            version: None,
            date: None,
            body: None,
            download_url: None,
            asset_name: None,
        });
    };

    Ok(AndroidUpdateCheckPayload {
        available: true,
        current_version: current_version.to_string(),
        version: Some(remote_version),
        date: release.published_at,
        body: release.body,
        download_url: Some(asset.browser_download_url.clone()),
        asset_name: Some(asset.name.clone()),
    })
}

fn updates_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let cache_dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let dir = cache_dir.join("updates");
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Falha ao criar diretório de atualizações: {}", e))?;
    Ok(dir)
}

#[tauri::command]
pub async fn android_check_for_update(_app: AppHandle) -> Result<AndroidUpdateCheckPayload, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = build_updater_http_client()?;

    if let Ok(resp) = client
        .get(LATEST_JSON_URL)
        .timeout(Duration::from_secs(20))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(body) = resp.text().await {
                if let Some(resolved) = resolve_from_latest_json(&body, &current_version) {
                    return Ok(resolved);
                }
            }
        }
    }

    let resp = client
        .get(GITHUB_RELEASES_API_URL)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| format!("Falha ao verificar atualizações no GitHub: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Verificação de atualização retornou HTTP {}.",
            resp.status().as_u16()
        ));
    }

    let raw = resp
        .text()
        .await
        .map_err(|e| format!("Falha ao ler resposta de atualização: {}", e))?;
    resolve_from_github_release(&raw, &current_version)
}

#[tauri::command]
pub async fn android_download_and_install_update(
    app: AppHandle,
    download_url: String,
    version: String,
) -> Result<AndroidInstallResult, String> {
    let validated_url = validate_download_url(&download_url)?;
    let updates = updates_dir(&app)?;
    let safe_version = sanitize_version_for_filename(&version);
    let final_path = updates.join(format!("mangai-{}.apk", safe_version));
    let part_path = updates.join(format!("mangai-{}.apk.part", safe_version));

    if part_path.exists() {
        let _ = fs::remove_file(&part_path);
    }

    let client = build_updater_http_client()?;
    let response = client
        .get(validated_url)
        .send()
        .await
        .map_err(|e| format!("Falha ao baixar APK de atualização: {}", e))?;

    if !response.status().is_success() {
        return Err(format!(
            "Download do APK retornou HTTP {}.",
            response.status().as_u16()
        ));
    }

    let total_bytes = response.content_length();
    if let Some(len) = total_bytes {
        if len > MAX_APK_BYTES {
            return Err("APK de atualização excede o limite máximo permitido.".to_string());
        }
    }

    let _ = app.emit(
        "android-update-progress",
        AndroidUpdateProgressEvent {
            stage: "downloading",
            downloaded_bytes: 0,
            total_bytes,
            percent: total_bytes.map(|_| 0),
        },
    );

    let download_result: Result<(), String> = async {
        let mut part_file = File::create(&part_path)
            .map_err(|e| format!("Falha ao criar arquivo temporário de download: {}", e))?;
        let mut stream = response.bytes_stream();
        let mut downloaded_bytes: u64 = 0;
        let mut last_emitted_bytes: u64 = 0;
        let mut last_emitted_pct: Option<u8> = Some(0);

        while let Some(chunk_res) = stream.next().await {
            let chunk = chunk_res
                .map_err(|e| format!("Conexão interrompida ao baixar APK: {}", e))?;
            downloaded_bytes = downloaded_bytes.saturating_add(chunk.len() as u64);
            if downloaded_bytes > MAX_APK_BYTES {
                return Err("Download do APK excedeu o tamanho máximo permitido.".to_string());
            }

            part_file
                .write_all(&chunk)
                .map_err(|e| format!("Falha ao gravar bytes do APK: {}", e))?;

            let pct = total_bytes.and_then(|t| {
                if t > 0 {
                    Some(((downloaded_bytes.saturating_mul(100)) / t).min(100) as u8)
                } else {
                    None
                }
            });

            let pct_changed = pct != last_emitted_pct;
            let bytes_delta = downloaded_bytes.saturating_sub(last_emitted_bytes) >= 64 * 1024;
            if pct_changed || bytes_delta {
                last_emitted_bytes = downloaded_bytes;
                last_emitted_pct = pct;
                let _ = app.emit(
                    "android-update-progress",
                    AndroidUpdateProgressEvent {
                        stage: "downloading",
                        downloaded_bytes,
                        total_bytes,
                        percent: pct,
                    },
                );
            }
        }

        part_file
            .flush()
            .map_err(|e| format!("Falha ao finalizar gravação do APK: {}", e))?;
        part_file
            .sync_all()
            .map_err(|e| format!("Falha ao sincronizar arquivo APK no disco: {}", e))?;

        let _ = app.emit(
            "android-update-progress",
            AndroidUpdateProgressEvent {
                stage: "verifying",
                downloaded_bytes,
                total_bytes,
                percent: Some(100),
            },
        );

        verify_apk_magic_and_size(&part_path, total_bytes)?;

        if final_path.exists() {
            let _ = fs::remove_file(&final_path);
        }
        fs::rename(&part_path, &final_path)
            .map_err(|e| format!("Falha ao finalizar arquivo APK baixado: {}", e))?;

        Ok(())
    }
    .await;

    if let Err(err) = download_result {
        let _ = fs::remove_file(&part_path);
        return Err(err);
    }

    let _ = app.emit(
        "android-update-progress",
        AndroidUpdateProgressEvent {
            stage: "installing",
            downloaded_bytes: total_bytes.unwrap_or(0),
            total_bytes,
            percent: Some(100),
        },
    );

    let apk_path_str = final_path.to_string_lossy().to_string();
    let native_res = app
        .android_updater()
        .install_apk(&apk_path_str)
        .map_err(|e| format!("Falha ao acionar instalador Android: {}", e))?;

    Ok(AndroidInstallResult {
        launched: native_res.launched,
        permission_required: native_res.permission_required,
        apk_path: apk_path_str,
    })
}

#[tauri::command]
pub async fn android_install_apk(
    app: AppHandle,
    apk_path: String,
) -> Result<AndroidInstallResult, String> {
    let updates = updates_dir(&app)?;
    let canonical_updates = fs::canonicalize(&updates)
        .map_err(|e| format!("Falha ao resolver diretório de atualizações: {}", e))?;
    let canonical_apk = fs::canonicalize(&apk_path)
        .map_err(|e| format!("Arquivo APK não encontrado: {}", e))?;

    if !canonical_apk.starts_with(&canonical_updates) {
        return Err("Caminho de APK fora do diretório de atualizações permitido.".to_string());
    }

    verify_apk_magic_and_size(&canonical_apk, None)?;

    let canonical_str = canonical_apk.to_string_lossy().to_string();
    let native_res = app
        .android_updater()
        .install_apk(&canonical_str)
        .map_err(|e| format!("Falha ao acionar instalador Android: {}", e))?;

    Ok(AndroidInstallResult {
        launched: native_res.launched,
        permission_required: native_res.permission_required,
        apk_path: canonical_str,
    })
}

#[tauri::command]
pub async fn android_open_install_permission_settings(app: AppHandle) -> Result<(), String> {
    app.android_updater()
        .open_install_permission_settings()
        .map_err(|e| format!("Falha ao abrir configurações de permissão: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_handles_v_prefix_and_prereleases() {
        assert!(is_version_newer("0.5.1", "0.5.0"));
        assert!(is_version_newer("v0.6.0", "0.5.0"));
        assert!(is_version_newer("1.0.0", "0.9.9"));
        assert!(is_version_newer("0.5.0", "0.5.0-beta.1"));
        assert!(!is_version_newer("0.5.0", "0.5.0"));
        assert!(!is_version_newer("0.4.5", "0.5.0"));
        assert!(!is_version_newer("0.5.0-rc.1", "0.5.0"));
    }

    #[test]
    fn latest_json_resolution_requires_android_platform_entry() {
        let desktop_only = r#"{
            "version": "0.6.0",
            "platforms": {
                "windows-x86_64": { "url": "https://github.com/Zentsy/MangAItranslator/releases/download/v0.6.0/setup.exe" }
            }
        }"#;
        assert!(resolve_from_latest_json(desktop_only, "0.5.0").is_none());

        let with_android = r#"{
            "version": "v0.6.0",
            "pub_date": "2026-12-20T00:00:00Z",
            "notes": "Notas",
            "platforms": {
                "android-aarch64": { "url": "https://github.com/Zentsy/MangAItranslator/releases/download/v0.6.0/MangAI-Translator-android-arm64-v8a.apk" }
            }
        }"#;
        let resolved = resolve_from_latest_json(with_android, "0.5.0").unwrap();
        assert!(resolved.available);
        assert_eq!(resolved.version.as_deref(), Some("0.6.0"));
        assert_eq!(
            resolved.asset_name.as_deref(),
            Some("MangAI-Translator-android-arm64-v8a.apk")
        );
    }

    #[test]
    fn github_release_prefers_arm64_apk_and_handles_missing_apk_cleanly() {
        let no_apk = r#"{
            "tag_name": "v0.6.0",
            "assets": [
                { "name": "MangAI-Translator_0.6.0_x64-setup.exe", "browser_download_url": "https://github.com/example/setup.exe" }
            ]
        }"#;
        let res_none = resolve_from_github_release(no_apk, "0.5.0").unwrap();
        assert!(!res_none.available);

        let with_apk = r#"{
            "tag_name": "v0.6.0",
            "body": "Melhorias Android",
            "assets": [
                { "name": "MangAI-Translator-universal.apk", "browser_download_url": "https://github.com/example/universal.apk" },
                { "name": "MangAI-Translator-arm64-v8a.apk", "browser_download_url": "https://github.com/example/arm64.apk" }
            ]
        }"#;
        let res_ok = resolve_from_github_release(with_apk, "0.5.0").unwrap();
        assert!(res_ok.available);
        assert_eq!(res_ok.asset_name.as_deref(), Some("MangAI-Translator-arm64-v8a.apk"));
    }

    #[test]
    fn download_url_allowlist_and_apk_magic_validation() {
        assert!(validate_download_url("https://github.com/Zentsy/MangAItranslator/releases/download/v0.6.0/app.apk").is_ok());
        assert!(validate_download_url("https://objects.githubusercontent.com/github-production-release-asset/123").is_ok());
        assert!(validate_download_url("http://github.com/insecure.apk").is_err());
        assert!(validate_download_url("https://evil.example.com/malware.apk").is_err());
    }
}
