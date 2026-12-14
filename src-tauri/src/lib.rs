mod android_updater;
mod android_vault;
mod archive_service;
mod chatgpt_api;
mod chatgpt_oauth;
mod chatgpt_vault;

use chatgpt_api::{ChatGptModelOption, ChatGptResponseRequest, ChatGptStreamResponseOutput};
use chatgpt_oauth::{ChatGptDisconnectResponse, ChatGptOAuthState, ChatGptSignInOptions};
use chatgpt_vault::{ChatGptProfileSummary, ChatGptSessionState};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use keyring::Entry;
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::SqlitePool;
use std::fs;
use std::net::{SocketAddr, TcpStream};
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct DbPool(pub SqlitePool);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimePlatformInfo {
    pub os: String,
    pub is_android: bool,
    pub is_mobile: bool,
}

#[tauri::command]
fn get_runtime_platform() -> RuntimePlatformInfo {
    RuntimePlatformInfo {
        os: std::env::consts::OS.to_string(),
        is_android: cfg!(target_os = "android"),
        is_mobile: cfg!(any(target_os = "android", target_os = "ios")),
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct PersistedBlockInput {
    pub id: String,
    pub text: String,
    #[serde(rename = "type")]
    pub block_type: String,
    pub bbox_x: Option<f64>,
    pub bbox_y: Option<f64>,
    pub bbox_w: Option<f64>,
    pub bbox_h: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PersistedPageInput {
    pub id: String,
    pub path: String,
    pub name: String,
    pub status: String,
    pub blocks: Vec<PersistedBlockInput>,
}

pub async fn init_db_pool(db_path: &Path) -> Result<SqlitePool, String> {
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let opts = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .busy_timeout(Duration::from_secs(10))
        .foreign_keys(true);

    SqlitePoolOptions::new()
        .max_connections(4)
        .connect_with(opts)
        .await
        .map_err(|e| e.to_string())
}

pub async fn save_page_atomic_with_pool(
    pool: &SqlitePool,
    project_id: &str,
    page: &PersistedPageInput,
    order_index: i64,
) -> Result<(), String> {
    let mut conn = pool.acquire().await.map_err(|e| e.to_string())?;

    sqlx::query("BEGIN IMMEDIATE")
        .execute(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;

    let tx_result: Result<(), String> = async {
        sqlx::query(
            "INSERT OR REPLACE INTO pages (id, project_id, path, name, status, order_index) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&page.id)
        .bind(project_id)
        .bind(&page.path)
        .bind(&page.name)
        .bind(&page.status)
        .bind(order_index)
        .execute(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM blocks WHERE page_id = ?")
            .bind(&page.id)
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

        for (index, block) in page.blocks.iter().enumerate() {
            sqlx::query(
                "INSERT INTO blocks (id, page_id, text, type, order_index, bbox_x, bbox_y, bbox_w, bbox_h) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&block.id)
            .bind(&page.id)
            .bind(&block.text)
            .bind(&block.block_type)
            .bind(index as i64)
            .bind(block.bbox_x)
            .bind(block.bbox_y)
            .bind(block.bbox_w)
            .bind(block.bbox_h)
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;
        }

        sqlx::query("UPDATE projects SET updated_at = CURRENT_TIMESTAMP WHERE id = ?")
            .bind(project_id)
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

        Ok(())
    }
    .await;

    match tx_result {
        Ok(()) => {
            if let Err(commit_err) = sqlx::query("COMMIT").execute(&mut *conn).await {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                return Err(commit_err.to_string());
            }
            Ok(())
        }
        Err(err) => {
            let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
            Err(err)
        }
    }
}

fn is_supported_image(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "webp"
            )
        })
        .unwrap_or(false)
}

#[tauri::command]
fn check_ollama_status() -> Result<bool, String> {
    if cfg!(target_os = "android") {
        return Ok(false);
    }

    let address: SocketAddr = "127.0.0.1:11434"
        .parse()
        .map_err(|e: std::net::AddrParseError| e.to_string())?;

    Ok(TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok())
}

#[tauri::command]
async fn start_ollama() -> Result<String, String> {
    if cfg!(target_os = "android") {
        return Err("Ollama local não é suportado no Android.".to_string());
    }

    if cfg!(target_os = "windows") {
        let mut command = Command::new("ollama");
        command
            .arg("serve")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        #[cfg(target_os = "windows")]
        command.creation_flags(CREATE_NO_WINDOW);

        command
            .spawn()
            .map_err(|e| format!("Falha ao iniciar Ollama: {}", e))?;
        Ok("Comando de inicialização enviado".to_string())
    } else {
        Command::new("ollama")
            .arg("serve")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Falha ao iniciar Ollama: {}", e))?;
        Ok("Comando de inicialização enviado".to_string())
    }
}

// Comandos para gerenciar o cache de imagens
#[tauri::command]
async fn cache_image(
    app: AppHandle,
    project_id: String,
    image_path: String,
) -> Result<String, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let cache_dir = app_dir.join("cache").join(&project_id);

    if !cache_dir.exists() {
        fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;
    }

    let file_name = Path::new(&image_path)
        .file_name()
        .ok_or("Caminho de arquivo inválido")?;

    let target_path = cache_dir.join(file_name);
    fs::copy(&image_path, &target_path).map_err(|e| e.to_string())?;

    // NORMALIZAÇÃO DO CAMINHO PARA O FRONTEND
    Ok(target_path.to_string_lossy().replace("\\", "/"))
}

#[tauri::command]
async fn clear_project_cache(app: AppHandle, project_id: String) -> Result<(), String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let cache_dir = app_dir.join("cache").join(&project_id);

    if cache_dir.exists() {
        fs::remove_dir_all(cache_dir).map_err(|e| e.to_string())?;
    }

    Ok(())
}

#[tauri::command]
fn list_chapter_images(source_path: String) -> Result<Vec<String>, String> {
    let source = Path::new(&source_path);
    let directory = if source.is_dir() {
        source
    } else {
        source
            .parent()
            .ok_or("Nao foi possivel localizar a pasta da pagina selecionada")?
    };

    let mut images = Vec::new();
    let entries = fs::read_dir(directory).map_err(|e| e.to_string())?;

    for entry in entries {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.is_file() && is_supported_image(&path) {
            images.push(path.to_string_lossy().replace("\\", "/"));
        }
    }

    Ok(images)
}

#[tauri::command]
async fn save_page_atomic(
    db_pool: State<'_, DbPool>,
    project_id: String,
    page: PersistedPageInput,
    order_index: i64,
) -> Result<(), String> {
    save_page_atomic_with_pool(&db_pool.0, &project_id, &page, order_index).await
}

#[tauri::command]
async fn delete_project_data(
    app: AppHandle,
    db_pool: State<'_, DbPool>,
    project_id: String,
) -> Result<(), String> {
    let mut conn = db_pool.0.acquire().await.map_err(|e| e.to_string())?;

    sqlx::query("BEGIN IMMEDIATE")
        .execute(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;

    let delete_res = sqlx::query("DELETE FROM projects WHERE id = ?")
        .bind(&project_id)
        .execute(&mut *conn)
        .await;

    match delete_res {
        Ok(_) => {
            if let Err(commit_err) = sqlx::query("COMMIT").execute(&mut *conn).await {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                return Err(commit_err.to_string());
            }
        }
        Err(err) => {
            let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
            return Err(err.to_string());
        }
    }

    drop(conn);
    clear_project_cache(app, project_id).await
}

#[tauri::command]
async fn wipe_all_data(app: AppHandle, db_pool: State<'_, DbPool>) -> Result<(), String> {
    let mut conn = db_pool.0.acquire().await.map_err(|e| e.to_string())?;

    sqlx::query("BEGIN IMMEDIATE")
        .execute(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;

    let wipe_res: Result<(), String> = async {
        sqlx::query("DELETE FROM blocks")
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM pages")
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query("DELETE FROM projects")
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

        Ok(())
    }
    .await;

    match wipe_res {
        Ok(()) => {
            if let Err(commit_err) = sqlx::query("COMMIT").execute(&mut *conn).await {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                return Err(commit_err.to_string());
            }
        }
        Err(err) => {
            let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
            return Err(err);
        }
    }

    drop(conn);

    let app_data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let cache_dir = app_data_dir.join("cache");
    if cache_dir.exists() {
        fs::remove_dir_all(cache_dir).map_err(|e| e.to_string())?;
    }

    chatgpt_vault::wipe_vault(&app)?;
    #[cfg(target_os = "android")]
    android_vault::wipe_all(&app)?;

    Ok(())
}

#[tauri::command]
fn get_secret(app: AppHandle, provider: String) -> Result<Option<String>, String> {
    #[cfg(target_os = "android")]
    {
        android_vault::get_secret(&app, &provider)
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let _ = app;
        let entry = Entry::new("MangAI Translator", &provider).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(password) => Ok(Some(password)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    #[cfg(target_os = "ios")]
    {
        let _ = (app, provider);
        Err("Armazenamento seguro não suportado no iOS.".to_string())
    }
}

#[tauri::command]
fn set_secret(app: AppHandle, provider: String, value: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_vault::set_secret(&app, &provider, &value)
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let _ = app;
        let entry = Entry::new("MangAI Translator", &provider).map_err(|e| e.to_string())?;
        if value.is_empty() {
            match entry.delete_credential() {
                Ok(_) => Ok(()),
                Err(keyring::Error::NoEntry) => Ok(()),
                Err(e) => Err(e.to_string()),
            }
        } else {
            entry.set_password(&value).map_err(|e| e.to_string())
        }
    }

    #[cfg(target_os = "ios")]
    {
        let _ = (app, provider, value);
        Err("Armazenamento seguro não suportado no iOS.".to_string())
    }
}

#[tauri::command]
fn chatgpt_get_session(app: AppHandle) -> Result<ChatGptSessionState, String> {
    chatgpt_oauth::get_session(&app).map_err(|e| e.to_json_string())
}

#[tauri::command]
fn chatgpt_list_profiles(app: AppHandle) -> Result<Vec<ChatGptProfileSummary>, String> {
    chatgpt_oauth::list_profiles(&app).map_err(|e| e.to_json_string())
}

#[tauri::command]
fn chatgpt_select_profile(
    app: AppHandle,
    profile_id: String,
) -> Result<ChatGptSessionState, String> {
    chatgpt_oauth::select_profile(&app, &profile_id).map_err(|e| e.to_json_string())
}

#[tauri::command]
async fn chatgpt_sign_in(
    app: AppHandle,
    state: State<'_, ChatGptOAuthState>,
    options: Option<ChatGptSignInOptions>,
) -> Result<ChatGptSessionState, String> {
    chatgpt_oauth::sign_in(&app, &state, options.unwrap_or_default())
        .await
        .map_err(|e| e.to_json_string())
}

#[tauri::command]
async fn chatgpt_cancel_sign_in(state: State<'_, ChatGptOAuthState>) -> Result<(), String> {
    state.cancel_sign_in().await;
    Ok(())
}

#[tauri::command]
async fn chatgpt_disconnect(
    app: AppHandle,
    state: State<'_, ChatGptOAuthState>,
    profile_id: Option<String>,
) -> Result<ChatGptDisconnectResponse, String> {
    chatgpt_oauth::disconnect_profile(&app, &state, profile_id)
        .await
        .map_err(|e| e.to_json_string())
}

#[tauri::command]
async fn chatgpt_list_models(
    app: AppHandle,
    state: State<'_, ChatGptOAuthState>,
) -> Result<Vec<ChatGptModelOption>, String> {
    chatgpt_api::list_models(&app, &state)
        .await
        .map_err(|e| e.to_json_string())
}

#[tauri::command]
async fn chatgpt_stream_response(
    app: AppHandle,
    state: State<'_, ChatGptOAuthState>,
    request: ChatGptResponseRequest,
) -> Result<ChatGptStreamResponseOutput, String> {
    chatgpt_api::stream_response(&app, &state, request)
        .await
        .map_err(|e| e.to_json_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_initial_tables",
            sql: "
                CREATE TABLE projects (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    chapter TEXT,
                    status TEXT NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE pages (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    path TEXT NOT NULL,
                    name TEXT NOT NULL,
                    status TEXT NOT NULL,
                    order_index INTEGER NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE blocks (
                    id TEXT PRIMARY KEY,
                    page_id TEXT NOT NULL,
                    text TEXT NOT NULL,
                    type TEXT NOT NULL,
                    order_index INTEGER NOT NULL,
                    FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
                );
            ",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_glossary_table",
            sql: "
                CREATE TABLE glossary (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    term TEXT NOT NULL,
                    translation TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );
            ",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "add_block_coordinates",
            sql: "
                ALTER TABLE blocks ADD COLUMN bbox_x REAL;
                ALTER TABLE blocks ADD COLUMN bbox_y REAL;
                ALTER TABLE blocks ADD COLUMN bbox_w REAL;
                ALTER TABLE blocks ADD COLUMN bbox_h REAL;
            ",
            kind: MigrationKind::Up,
        },
    ];

    #[cfg_attr(any(target_os = "android", target_os = "ios"), allow(unused_mut))]
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_android_updater::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:mangai.db", migrations)
                .build(),
        );

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .setup(|app| {
            let app_dir = app.path().app_config_dir()?;
            fs::create_dir_all(&app_dir)?;
            let db_path = app_dir.join("mangai.db");
            let pool = tauri::async_runtime::block_on(init_db_pool(&db_path))
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            app.manage(DbPool(pool));

            let oauth_state = ChatGptOAuthState::new()
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            app.manage(oauth_state);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_runtime_platform,
            check_ollama_status,
            start_ollama,
            cache_image,
            clear_project_cache,
            list_chapter_images,
            save_page_atomic,
            delete_project_data,
            wipe_all_data,
            get_secret,
            set_secret,
            chatgpt_get_session,
            chatgpt_list_profiles,
            chatgpt_select_profile,
            chatgpt_sign_in,
            chatgpt_cancel_sign_in,
            chatgpt_disconnect,
            chatgpt_list_models,
            chatgpt_stream_response,
            archive_service::import_images_to_project,
            archive_service::import_cbz_archive,
            archive_service::export_mangai_package,
            archive_service::import_mangai_package,
            archive_service::write_export_file,
            android_updater::android_check_for_update,
            android_updater::android_download_and_install_update,
            android_updater::android_install_apk,
            android_updater::android_open_install_permission_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[tokio::test]
    async fn sqlite_wal_concurrency_stress_test_120_pages_600_blocks() {
        let temp_dir = std::env::temp_dir().join(format!("mangai-wal-stress-{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).expect("create temp dir");
        let db_path = temp_dir.join("mangai-stress.db");

        let pool = init_db_pool(&db_path)
            .await
            .expect("WAL pool should initialize");

        // Verify WAL journal mode is active
        let journal_mode: (String,) = sqlx::query_as("PRAGMA journal_mode")
            .fetch_one(&pool)
            .await
            .expect("query journal_mode");
        assert_eq!(journal_mode.0.to_ascii_lowercase(), "wal");

        // Create schema matching production migrations v1 + v3
        sqlx::query(
            "CREATE TABLE projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                chapter TEXT,
                status TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )",
        )
        .execute(&pool)
        .await
        .expect("create projects table");

        sqlx::query(
            "CREATE TABLE pages (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                path TEXT NOT NULL,
                name TEXT NOT NULL,
                status TEXT NOT NULL,
                order_index INTEGER NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )",
        )
        .execute(&pool)
        .await
        .expect("create pages table");

        sqlx::query(
            "CREATE TABLE blocks (
                id TEXT PRIMARY KEY,
                page_id TEXT NOT NULL,
                text TEXT NOT NULL,
                type TEXT NOT NULL,
                order_index INTEGER NOT NULL,
                bbox_x REAL,
                bbox_y REAL,
                bbox_w REAL,
                bbox_h REAL,
                FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
            )",
        )
        .execute(&pool)
        .await
        .expect("create blocks table");

        let project_id = "proj-ultra-batch-1".to_string();
        sqlx::query("INSERT INTO projects (id, name, chapter, status) VALUES (?, ?, ?, ?)")
            .bind(&project_id)
            .bind("Mangá Stress Test")
            .bind("Cap. 120")
            .bind("in_progress")
            .execute(&pool)
            .await
            .expect("insert project");

        // Spawn 8 concurrent writers totaling 120 pages x 5 blocks = 600 blocks
        let worker_count = 8usize;
        let pages_per_worker = 15usize;
        let blocks_per_page = 5usize;

        let mut handles = Vec::with_capacity(worker_count);
        for worker_idx in 0..worker_count {
            let pool_clone = pool.clone();
            let proj_clone = project_id.clone();

            handles.push(tokio::spawn(async move {
                for local_idx in 0..pages_per_worker {
                    let global_page_num = worker_idx * pages_per_worker + local_idx;
                    let page_id = format!("page-{:03}", global_page_num);

                    let blocks = (0..blocks_per_page)
                        .map(|b| PersistedBlockInput {
                            id: format!("{}-blk-{}", page_id, b),
                            text: format!("Diálogo traduzido página {} bloco {}", global_page_num, b),
                            block_type: if b == 0 {
                                "rect".to_string()
                            } else {
                                "none".to_string()
                            },
                            bbox_x: Some(10.0 + b as f64),
                            bbox_y: Some(20.0 + b as f64),
                            bbox_w: Some(25.0),
                            bbox_h: Some(12.0),
                        })
                        .collect();

                    let page = PersistedPageInput {
                        id: page_id,
                        path: format!("C:/manga/cap120/page_{:03}.jpg", global_page_num),
                        name: format!("page_{:03}.jpg", global_page_num),
                        status: "completed".to_string(),
                        blocks,
                    };

                    save_page_atomic_with_pool(&pool_clone, &proj_clone, &page, global_page_num as i64)
                        .await?;
                }
                Ok::<(), String>(())
            }));
        }

        let mut errors = Vec::new();
        for handle in handles {
            match handle.await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => errors.push(e),
                Err(join_err) => errors.push(join_err.to_string()),
            }
        }

        assert!(
            errors.is_empty(),
            "Expected 0 SQLite errors under 8 concurrent writers, got: {:?}",
            errors
        );

        let (page_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM pages")
            .fetch_one(&pool)
            .await
            .expect("count pages");
        let (block_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM blocks")
            .fetch_one(&pool)
            .await
            .expect("count blocks");

        assert_eq!(page_count, 120);
        assert_eq!(block_count, 600);

        pool.close().await;
        let _ = fs::remove_dir_all(&temp_dir);
    }
}
