use crate::DbPool;
use serde::{Deserialize, Serialize};
use sqlx::{Row, SqlitePool};
use std::cmp::Ordering;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const MAX_SINGLE_ENTRY_BYTES: u64 = 50 * 1024 * 1024; // 50 MiB
pub const MAX_TOTAL_ARCHIVE_BYTES: u64 = 512 * 1024 * 1024; // 512 MiB
pub const MAX_ARCHIVE_ENTRIES: usize = 2000;
const STREAM_CHUNK_SIZE: usize = 64 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedPageAsset {
    pub cached_path: String,
    pub original_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedCbzResult {
    pub suggested_name: String,
    pub pages: Vec<ImportedPageAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedMangaiProjectResult {
    pub project_id: String,
    pub project_name: String,
    pub page_count: usize,
    pub glossary_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ManifestBbox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ManifestBlock {
    pub id: String,
    pub text: String,
    #[serde(rename = "type")]
    pub block_type: String,
    pub bbox: Option<ManifestBbox>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ManifestPage {
    pub id: String,
    pub order_index: usize,
    pub name: String,
    pub asset_path: String,
    pub status: String,
    #[serde(default)]
    pub blocks: Vec<ManifestBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ManifestProject {
    pub name: String,
    pub chapter: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ManifestGlossaryEntry {
    pub term: String,
    pub translation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MangaiPackageManifest {
    pub format_version: u32,
    pub app_version: String,
    pub exported_at: String,
    pub project: ManifestProject,
    pub pages: Vec<ManifestPage>,
    #[serde(default)]
    pub glossary: Vec<ManifestGlossaryEntry>,
}

pub struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

struct DirRollbackGuard {
    path: PathBuf,
    committed: bool,
}

impl DirRollbackGuard {
    fn new(path: PathBuf) -> Self {
        Self {
            path,
            committed: false,
        }
    }

    fn commit(&mut self) {
        self.committed = true;
    }
}

impl Drop for DirRollbackGuard {
    fn drop(&mut self) {
        if !self.committed && self.path.exists() {
            let _ = fs::remove_dir_all(&self.path);
        }
    }
}

pub fn to_file_path(raw: &str) -> FilePath {
    if raw.starts_with("content://") || raw.starts_with("file://") {
        if let Ok(url) = url::Url::parse(raw) {
            return FilePath::Url(url);
        }
    }
    FilePath::Path(PathBuf::from(raw))
}

fn normalize_forward_slashes(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn utc_now_iso8601() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let secs_of_day = secs.rem_euclid(86_400);
    let hour = secs_of_day / 3600;
    let minute = (secs_of_day % 3600) / 60;
    let second = secs_of_day % 60;

    // Howard Hinnant civil_from_days
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };

    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year, m, d, hour, minute, second
    )
}

pub fn validate_zip_entry_name(name: &str) -> Result<(), String> {
    if name.is_empty() {
        return Err("Entrada ZIP com nome vazio rejeitada.".to_string());
    }
    if name.contains('\0') {
        return Err("Entrada ZIP contém byte nulo inválido.".to_string());
    }
    if name.starts_with('/') || name.starts_with('\\') {
        return Err(format!("Caminho absoluto rejeitado no arquivo ZIP: {}", name));
    }

    let bytes = name.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(format!(
            "Prefixo de drive Windows rejeitado no arquivo ZIP: {}",
            name
        ));
    }

    for segment in name.split(['/', '\\']) {
        if segment == ".." {
            return Err(format!(
                "Tentativa de path traversal (Zip-Slip) rejeitada: {}",
                name
            ));
        }
    }

    Ok(())
}

pub fn detect_image_magic(header: &[u8]) -> Option<&'static str> {
    if header.len() >= 8 && header[..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] {
        return Some("png");
    }
    if header.len() >= 3 && header[..3] == [0xFF, 0xD8, 0xFF] {
        return Some("jpg");
    }
    if header.len() >= 12 && &header[..4] == b"RIFF" && &header[8..12] == b"WEBP" {
        return Some("webp");
    }
    None
}

pub fn extension_from_filename(name: &str) -> Option<&'static str> {
    let ext = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())?
        .to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("png"),
        "jpg" | "jpeg" => Some("jpg"),
        "webp" => Some("webp"),
        _ => None,
    }
}

pub fn detect_image_extension(filename_hint: Option<&str>, header: &[u8]) -> Option<&'static str> {
    if let Some(magic) = detect_image_magic(header) {
        return Some(magic);
    }
    filename_hint.and_then(extension_from_filename)
}

pub fn sanitize_stem(raw_name: &str) -> String {
    let path = Path::new(raw_name);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(raw_name);

    let mut sanitized = String::with_capacity(stem.len().min(48));
    let mut last_underscore = false;

    for ch in stem.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' {
            sanitized.push(ch);
            last_underscore = false;
        } else if !last_underscore && !sanitized.is_empty() {
            sanitized.push('_');
            last_underscore = true;
        }
        if sanitized.len() >= 48 {
            break;
        }
    }

    let trimmed = sanitized.trim_matches('_').to_string();
    if trimmed.is_empty() {
        "page".to_string()
    } else {
        trimmed
    }
}

fn extract_display_name(raw_source: &str, fallback_index: usize) -> String {
    if raw_source.starts_with("content://") || raw_source.starts_with("file://") {
        if let Ok(url) = url::Url::parse(raw_source) {
            if let Some(last) = url.path_segments().and_then(|mut segs| segs.next_back()) {
                let decoded = decode_percent_segment(last);
                let trimmed = decoded.trim();
                if !trimmed.is_empty() && trimmed != "/" {
                    return trimmed.to_string();
                }
            }
        }
        return format!("page_{:04}", fallback_index + 1);
    }

    Path::new(raw_source)
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("page_{:04}", fallback_index + 1))
}

fn decode_percent_segment(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let a_bytes = a.as_bytes();
    let b_bytes = b.as_bytes();
    let mut i = 0;
    let mut j = 0;

    while i < a_bytes.len() && j < b_bytes.len() {
        let a_digit = a_bytes[i].is_ascii_digit();
        let b_digit = b_bytes[j].is_ascii_digit();

        if a_digit && b_digit {
            let a_start = i;
            while i < a_bytes.len() && a_bytes[i].is_ascii_digit() {
                i += 1;
            }
            let b_start = j;
            while j < b_bytes.len() && b_bytes[j].is_ascii_digit() {
                j += 1;
            }

            let a_num = &a[a_start..i];
            let b_num = &b[b_start..j];
            let a_trim = a_num.trim_start_matches('0');
            let b_trim = b_num.trim_start_matches('0');

            match a_trim.len().cmp(&b_trim.len()) {
                Ordering::Equal => match a_trim.cmp(b_trim) {
                    Ordering::Equal => match a_num.len().cmp(&b_num.len()) {
                        Ordering::Equal => {}
                        ord => return ord,
                    },
                    ord => return ord,
                },
                ord => return ord,
            }
        } else {
            let ac = a_bytes[i].to_ascii_lowercase();
            let bc = b_bytes[j].to_ascii_lowercase();
            match ac.cmp(&bc) {
                Ordering::Equal => {
                    i += 1;
                    j += 1;
                }
                ord => return ord,
            }
        }
    }

    a_bytes.len().cmp(&b_bytes.len()).then_with(|| a.cmp(b))
}

fn copy_bounded<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    max_bytes: u64,
    context_label: &str,
) -> Result<u64, String> {
    let mut buf = [0u8; STREAM_CHUNK_SIZE];
    let mut total: u64 = 0;
    loop {
        let read_n = reader
            .read(&mut buf)
            .map_err(|e| format!("Falha ao ler {}: {}", context_label, e))?;
        if read_n == 0 {
            break;
        }
        total = total.saturating_add(read_n as u64);
        if total > max_bytes {
            return Err(format!(
                "{} excede o limite máximo permitido de {} bytes.",
                context_label, max_bytes
            ));
        }
        writer
            .write_all(&buf[..read_n])
            .map_err(|e| format!("Falha ao gravar {}: {}", context_label, e))?;
    }
    Ok(total)
}

fn read_bounded_bytes<R: Read>(
    reader: &mut R,
    max_bytes: u64,
    context_label: &str,
) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let total = copy_bounded(reader, &mut out, max_bytes, context_label)?;
    let _ = total;
    Ok(out)
}

fn spool_file_to_temp(
    app: &AppHandle,
    source: &str,
    temp_dir: &Path,
    ext: &str,
) -> Result<TempFileGuard, String> {
    fs::create_dir_all(temp_dir)
        .map_err(|e| format!("Falha ao criar diretório temporário: {}", e))?;
    let temp_path = temp_dir.join(format!("{}.{}", Uuid::new_v4(), ext));
    let guard = TempFileGuard(temp_path.clone());

    let mut open_opts = OpenOptions::new();
    open_opts.read(true);
    let mut src_file = app
        .fs()
        .open(to_file_path(source), open_opts)
        .map_err(|e| format!("Falha ao abrir arquivo de origem '{}': {}", source, e))?;

    let mut dst_file = File::create(&temp_path)
        .map_err(|e| format!("Falha ao criar arquivo temporário de spool: {}", e))?;
    copy_bounded(
        &mut src_file,
        &mut dst_file,
        MAX_TOTAL_ARCHIVE_BYTES,
        "arquivo compactado",
    )?;
    dst_file
        .flush()
        .map_err(|e| format!("Falha ao finalizar spool temporário: {}", e))?;

    Ok(guard)
}

fn write_reader_to_destination<R: Read>(
    app: &AppHandle,
    dest_path: &str,
    reader: &mut R,
) -> Result<(), String> {
    let is_content_uri = dest_path.starts_with("content://");
    let mut opts = OpenOptions::new();
    opts.write(true).truncate(true);
    if !is_content_uri {
        opts.create(true);
        if !dest_path.starts_with("file://") {
            if let Some(parent) = Path::new(dest_path).parent() {
                if !parent.as_os_str().is_empty() {
                    fs::create_dir_all(parent).map_err(|e| {
                        format!("Falha ao criar diretório de destino para exportação: {}", e)
                    })?;
                }
            }
        }
    }

    let mut dest_file = app
        .fs()
        .open(to_file_path(dest_path), opts)
        .map_err(|e| format!("Falha ao abrir destino '{}' para escrita: {}", dest_path, e))?;

    std::io::copy(reader, &mut dest_file)
        .map_err(|e| format!("Falha ao gravar arquivo de exportação: {}", e))?;
    dest_file
        .flush()
        .map_err(|e| format!("Falha ao finalizar escrita de exportação: {}", e))?;
    Ok(())
}

pub fn extract_cbz_from_archive_path(
    zip_path: &Path,
    project_cache_dir: &Path,
    suggested_name_hint: &str,
) -> Result<ImportedCbzResult, String> {
    let file = File::open(zip_path)
        .map_err(|e| format!("Falha ao abrir arquivo CBZ/ZIP: {}", e))?;
    let mut archive = ZipArchive::new(BufReader::new(file))
        .map_err(|e| format!("Arquivo CBZ/ZIP inválido ou corrompido: {}", e))?;

    if archive.len() > MAX_ARCHIVE_ENTRIES {
        return Err(format!(
            "Arquivo contém {} entradas, acima do limite máximo de {}.",
            archive.len(),
            MAX_ARCHIVE_ENTRIES
        ));
    }

    #[derive(Clone)]
    struct CandidateEntry {
        index: usize,
        zip_name: String,
        display_name: String,
        ext: &'static str,
    }

    let mut candidates: Vec<CandidateEntry> = Vec::new();
    let mut total_uncompressed: u64 = 0;

    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|e| format!("Falha ao ler entrada #{} do arquivo ZIP: {}", idx, e))?;
        let raw_name = entry
            .name()
            .map_err(|e| format!("Nome de entrada ZIP inválido: {}", e))?
            .into_owned();
        validate_zip_entry_name(&raw_name)?;

        if entry.enclosed_name().is_none() {
            return Err(format!("Caminho ZIP inseguro rejeitado: {}", raw_name));
        }

        if entry.is_dir() {
            continue;
        }

        let normalized_name = raw_name.replace('\\', "/");
        if normalized_name.starts_with("__MACOSX/")
            || normalized_name
                .rsplit('/')
                .next()
                .map(|f| f.starts_with('.'))
                .unwrap_or(false)
        {
            continue;
        }

        if entry.size() > MAX_SINGLE_ENTRY_BYTES {
            return Err(format!(
                "Entrada '{}' excede o limite de {} MiB por arquivo.",
                raw_name,
                MAX_SINGLE_ENTRY_BYTES / (1024 * 1024)
            ));
        }

        let mut header = [0u8; 16];
        let header_len = entry
            .read(&mut header)
            .map_err(|e| format!("Falha ao inspecionar entrada '{}': {}", raw_name, e))?;

        let Some(ext) = detect_image_extension(Some(&normalized_name), &header[..header_len])
        else {
            continue;
        };

        total_uncompressed = total_uncompressed.saturating_add(entry.size());
        if total_uncompressed > MAX_TOTAL_ARCHIVE_BYTES {
            return Err(format!(
                "Tamanho total descompactado excede o limite de {} MiB.",
                MAX_TOTAL_ARCHIVE_BYTES / (1024 * 1024)
            ));
        }

        let display_name = Path::new(&normalized_name)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&normalized_name)
            .to_string();

        candidates.push(CandidateEntry {
            index: idx,
            zip_name: normalized_name,
            display_name,
            ext,
        });
    }

    if candidates.is_empty() {
        return Err("Nenhuma imagem suportada (PNG, JPG, WEBP) encontrada no arquivo.".to_string());
    }

    candidates.sort_by(|a, b| natural_cmp(&a.zip_name, &b.zip_name));

    fs::create_dir_all(project_cache_dir)
        .map_err(|e| format!("Falha ao criar diretório de cache do projeto: {}", e))?;

    let mut actual_total: u64 = 0;
    let mut pages = Vec::with_capacity(candidates.len());

    for (order_index, candidate) in candidates.into_iter().enumerate() {
        let mut entry = archive
            .by_index(candidate.index)
            .map_err(|e| format!("Falha ao reabrir entrada '{}': {}", candidate.zip_name, e))?;

        let stem = sanitize_stem(&candidate.display_name);
        let target_filename = format!("{:04}_{}.{}", order_index, stem, candidate.ext);
        let target_path = project_cache_dir.join(target_filename);

        let mut out_file = File::create(&target_path)
            .map_err(|e| format!("Falha ao criar imagem em cache: {}", e))?;
        let written = copy_bounded(
            &mut entry,
            &mut out_file,
            MAX_SINGLE_ENTRY_BYTES,
            &candidate.zip_name,
        )?;
        out_file
            .flush()
            .map_err(|e| format!("Falha ao finalizar imagem em cache: {}", e))?;

        actual_total = actual_total.saturating_add(written);
        if actual_total > MAX_TOTAL_ARCHIVE_BYTES {
            return Err(format!(
                "Tamanho total extraído excede o limite de {} MiB.",
                MAX_TOTAL_ARCHIVE_BYTES / (1024 * 1024)
            ));
        }

        pages.push(ImportedPageAsset {
            cached_path: normalize_forward_slashes(&target_path),
            original_name: candidate.display_name,
        });
    }

    let suggested_name = sanitize_project_title_hint(suggested_name_hint);

    Ok(ImportedCbzResult {
        suggested_name,
        pages,
    })
}

fn sanitize_project_title_hint(hint: &str) -> String {
    let raw = extract_display_name(hint, 0);
    let stem = Path::new(&raw)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(&raw)
        .trim();
    if stem.is_empty() || stem.starts_with("page_") {
        "Mangá Importado".to_string()
    } else {
        stem.replace(['_', '-'], " ").trim().to_string()
    }
}

pub async fn export_mangai_package_with_pool(
    pool: &SqlitePool,
    temp_dir: &Path,
    project_id: &str,
    app_version: &str,
) -> Result<(PathBuf, TempFileGuard), String> {
    let project_row = sqlx::query("SELECT name, chapter, status FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| format!("Falha ao consultar projeto para exportação: {}", e))?
        .ok_or_else(|| format!("Projeto '{}' não encontrado para exportação.", project_id))?;

    let project_name: String = project_row.get("name");
    let chapter: Option<String> = project_row.get("chapter");
    let project_status: String = project_row.get("status");

    let page_rows = sqlx::query(
        "SELECT id, path, name, status, order_index FROM pages WHERE project_id = ? ORDER BY order_index ASC",
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Falha ao consultar páginas do projeto: {}", e))?;

    let block_rows = sqlx::query(
        "SELECT b.id, b.page_id, b.text, b.type, b.bbox_x, b.bbox_y, b.bbox_w, b.bbox_h
         FROM blocks b
         INNER JOIN pages p ON p.id = b.page_id
         WHERE p.project_id = ?
         ORDER BY p.order_index ASC, b.order_index ASC",
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Falha ao consultar blocos do projeto: {}", e))?;

    let glossary_rows = sqlx::query(
        "SELECT term, translation FROM glossary WHERE project_id = ? ORDER BY term ASC",
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Falha ao consultar glossário do projeto: {}", e))?;

    let mut blocks_by_page: std::collections::HashMap<String, Vec<ManifestBlock>> =
        std::collections::HashMap::new();
    for row in block_rows {
        let page_id: String = row.get("page_id");
        let bbox_x: Option<f64> = row.get("bbox_x");
        let bbox_y: Option<f64> = row.get("bbox_y");
        let bbox_w: Option<f64> = row.get("bbox_w");
        let bbox_h: Option<f64> = row.get("bbox_h");

        let bbox = match (bbox_x, bbox_y, bbox_w, bbox_h) {
            (Some(x), Some(y), Some(width), Some(height)) => Some(ManifestBbox {
                x,
                y,
                width,
                height,
            }),
            _ => None,
        };

        blocks_by_page
            .entry(page_id)
            .or_default()
            .push(ManifestBlock {
                id: row.get("id"),
                text: row.get("text"),
                block_type: row.get("type"),
                bbox,
            });
    }

    let glossary: Vec<ManifestGlossaryEntry> = glossary_rows
        .into_iter()
        .map(|row| ManifestGlossaryEntry {
            term: row.get("term"),
            translation: row.get("translation"),
        })
        .collect();

    fs::create_dir_all(temp_dir)
        .map_err(|e| format!("Falha ao criar pasta temporária de exportação: {}", e))?;
    let temp_zip_path = temp_dir.join(format!("{}.mangai", Uuid::new_v4()));
    let guard = TempFileGuard(temp_zip_path.clone());

    let zip_file = File::create(&temp_zip_path)
        .map_err(|e| format!("Falha ao criar arquivo temporário .mangai: {}", e))?;
    let mut writer = ZipWriter::new(zip_file);
    let file_options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut manifest_pages = Vec::with_capacity(page_rows.len());
    let mut used_asset_paths = HashSet::new();

    for (idx, row) in page_rows.into_iter().enumerate() {
        let page_id: String = row.get("id");
        let page_path: String = row.get("path");
        let page_name: String = row.get("name");
        let page_status: String = row.get("status");

        let image_bytes = fs::read(&page_path).map_err(|e| {
            format!(
                "Imagem da página '{}' não encontrada em '{}': {}",
                page_name, page_path, e
            )
        })?;

        let header_slice = &image_bytes[..image_bytes.len().min(16)];
        let ext = detect_image_extension(Some(&page_path), header_slice)
            .or_else(|| detect_image_extension(Some(&page_name), header_slice))
            .unwrap_or("png");
        let stem = sanitize_stem(&page_name);

        let mut asset_path = format!("pages/{:03}_{}.{}", idx, stem, ext);
        if !used_asset_paths.insert(asset_path.clone()) {
            asset_path = format!("pages/{:03}_{}_{}.{}", idx, stem, idx, ext);
            used_asset_paths.insert(asset_path.clone());
        }

        writer
            .start_file(&asset_path, file_options)
            .map_err(|e| format!("Falha ao adicionar página '{}' ao pacote .mangai: {}", asset_path, e))?;
        writer
            .write_all(&image_bytes)
            .map_err(|e| format!("Falha ao gravar bytes da página '{}': {}", asset_path, e))?;

        manifest_pages.push(ManifestPage {
            id: page_id.clone(),
            order_index: idx,
            name: page_name,
            asset_path,
            status: page_status,
            blocks: blocks_by_page.remove(&page_id).unwrap_or_default(),
        });
    }

    let manifest = MangaiPackageManifest {
        format_version: 1,
        app_version: app_version.to_string(),
        exported_at: utc_now_iso8601(),
        project: ManifestProject {
            name: project_name,
            chapter: chapter.unwrap_or_default(),
            status: project_status,
        },
        pages: manifest_pages,
        glossary,
    };

    let manifest_json = serde_json::to_vec_pretty(&manifest)
        .map_err(|e| format!("Falha ao serializar manifest.json: {}", e))?;
    writer
        .start_file("manifest.json", file_options)
        .map_err(|e| format!("Falha ao iniciar manifest.json no pacote .mangai: {}", e))?;
    writer
        .write_all(&manifest_json)
        .map_err(|e| format!("Falha ao gravar manifest.json no pacote .mangai: {}", e))?;

    let finished_file = writer
        .finish()
        .map_err(|e| format!("Falha ao finalizar pacote .mangai: {}", e))?;
    let archive_len = finished_file
        .metadata()
        .map(|m| m.len())
        .unwrap_or(0);
    if archive_len > MAX_TOTAL_ARCHIVE_BYTES {
        return Err(format!(
            "Pacote .mangai gerado ({} bytes) excede o limite de {} MiB.",
            archive_len,
            MAX_TOTAL_ARCHIVE_BYTES / (1024 * 1024)
        ));
    }

    Ok((temp_zip_path, guard))
}

pub async fn import_mangai_package_with_pool(
    pool: &SqlitePool,
    cache_base_dir: &Path,
    zip_path: &Path,
) -> Result<ImportedMangaiProjectResult, String> {
    let file = File::open(zip_path)
        .map_err(|e| format!("Falha ao abrir pacote .mangai: {}", e))?;
    let mut archive = ZipArchive::new(BufReader::new(file))
        .map_err(|e| format!("Pacote .mangai inválido ou corrompido: {}", e))?;

    if archive.len() > MAX_ARCHIVE_ENTRIES {
        return Err(format!(
            "Pacote .mangai contém {} entradas, acima do limite de {}.",
            archive.len(),
            MAX_ARCHIVE_ENTRIES
        ));
    }

    for idx in 0..archive.len() {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("Falha ao inspecionar entrada #{} do .mangai: {}", idx, e))?;
        let raw_name = entry
            .name()
            .map_err(|e| format!("Nome de entrada ZIP inválido no .mangai: {}", e))?
            .into_owned();
        validate_zip_entry_name(&raw_name)?;
        if entry.enclosed_name().is_none() {
            return Err(format!("Caminho inseguro no pacote .mangai: {}", raw_name));
        }
        if entry.size() > MAX_SINGLE_ENTRY_BYTES {
            return Err(format!(
                "Entrada '{}' no .mangai excede {} MiB.",
                raw_name,
                MAX_SINGLE_ENTRY_BYTES / (1024 * 1024)
            ));
        }
    }

    let manifest: MangaiPackageManifest = {
        let mut manifest_entry = archive
            .by_name("manifest.json")
            .map_err(|_| "Pacote .mangai inválido: manifest.json não encontrado.".to_string())?;
        let bytes = read_bounded_bytes(
            &mut manifest_entry,
            MAX_SINGLE_ENTRY_BYTES,
            "manifest.json",
        )?;
        serde_json::from_slice(&bytes)
            .map_err(|e| format!("manifest.json inválido no pacote .mangai: {}", e))?
    };

    if manifest.format_version != 1 {
        return Err(format!(
            "Versão de pacote .mangai não suportada: v{} (esperado v1).",
            manifest.format_version
        ));
    }

    let new_project_id = Uuid::new_v4().to_string();
    let project_cache_dir = cache_base_dir.join(&new_project_id);
    fs::create_dir_all(&project_cache_dir)
        .map_err(|e| format!("Falha ao criar diretório de cache para projeto importado: {}", e))?;
    let mut cache_guard = DirRollbackGuard::new(project_cache_dir.clone());

    struct PreparedPage {
        id: String,
        cached_path: String,
        name: String,
        status: String,
        order_index: i64,
        blocks: Vec<ManifestBlock>,
    }

    let mut pages = manifest.pages;
    pages.sort_by_key(|p| p.order_index);

    let mut prepared_pages = Vec::with_capacity(pages.len());
    let mut total_extracted: u64 = 0;

    for (seq_idx, page) in pages.into_iter().enumerate() {
        validate_zip_entry_name(&page.asset_path)?;
        let normalized_asset_path = page.asset_path.replace('\\', "/");

        let mut entry = archive.by_name(&normalized_asset_path).map_err(|_| {
            format!(
                "Imagem '{}' referenciada no manifest.json está ausente no pacote .mangai.",
                normalized_asset_path
            )
        })?;

        let image_bytes = read_bounded_bytes(
            &mut entry,
            MAX_SINGLE_ENTRY_BYTES,
            &normalized_asset_path,
        )?;
        total_extracted = total_extracted.saturating_add(image_bytes.len() as u64);
        if total_extracted > MAX_TOTAL_ARCHIVE_BYTES {
            return Err(format!(
                "Conteúdo do pacote .mangai excede o limite de {} MiB.",
                MAX_TOTAL_ARCHIVE_BYTES / (1024 * 1024)
            ));
        }

        let header = &image_bytes[..image_bytes.len().min(16)];
        let ext = detect_image_extension(Some(&normalized_asset_path), header)
            .or_else(|| detect_image_extension(Some(&page.name), header))
            .ok_or_else(|| {
                format!(
                    "Formato de imagem não suportado em '{}'.",
                    normalized_asset_path
                )
            })?;

        let stem = sanitize_stem(&page.name);
        let cached_file = project_cache_dir.join(format!("{:04}_{}.{}", seq_idx, stem, ext));
        fs::write(&cached_file, &image_bytes)
            .map_err(|e| format!("Falha ao gravar imagem extraída do .mangai: {}", e))?;

        let status = if page.status == "completed" {
            "completed".to_string()
        } else {
            "pending".to_string()
        };

        prepared_pages.push(PreparedPage {
            id: Uuid::new_v4().to_string(),
            cached_path: normalize_forward_slashes(&cached_file),
            name: page.name,
            status,
            order_index: seq_idx as i64,
            blocks: page.blocks,
        });
    }

    let project_name = if manifest.project.name.trim().is_empty() {
        "Mangá Importado".to_string()
    } else {
        manifest.project.name.trim().to_string()
    };
    let project_chapter = manifest.project.chapter;
    let project_status = if manifest.project.status == "completed" {
        "completed".to_string()
    } else {
        "in_progress".to_string()
    };

    let mut conn = pool.acquire().await.map_err(|e| e.to_string())?;
    sqlx::query("BEGIN IMMEDIATE")
        .execute(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;

    let tx_res: Result<(), String> = async {
        sqlx::query("INSERT INTO projects (id, name, chapter, status) VALUES (?, ?, ?, ?)")
            .bind(&new_project_id)
            .bind(&project_name)
            .bind(&project_chapter)
            .bind(&project_status)
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

        for page in &prepared_pages {
            sqlx::query(
                "INSERT INTO pages (id, project_id, path, name, status, order_index) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(&page.id)
            .bind(&new_project_id)
            .bind(&page.cached_path)
            .bind(&page.name)
            .bind(&page.status)
            .bind(page.order_index)
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;

            for (block_idx, block) in page.blocks.iter().enumerate() {
                let new_block_id = Uuid::new_v4().to_string();
                let block_type = match block.block_type.as_str() {
                    "rect" | "outside" | "thought" | "double" | "none" => block.block_type.as_str(),
                    _ => "none",
                };
                let (bx, by, bw, bh) = match &block.bbox {
                    Some(b) => (Some(b.x), Some(b.y), Some(b.width), Some(b.height)),
                    None => (None, None, None, None),
                };

                sqlx::query(
                    "INSERT INTO blocks (id, page_id, text, type, order_index, bbox_x, bbox_y, bbox_w, bbox_h) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(&new_block_id)
                .bind(&page.id)
                .bind(&block.text)
                .bind(block_type)
                .bind(block_idx as i64)
                .bind(bx)
                .bind(by)
                .bind(bw)
                .bind(bh)
                .execute(&mut *conn)
                .await
                .map_err(|e| e.to_string())?;
            }
        }

        for glossary in &manifest.glossary {
            let term = glossary.term.trim();
            if term.is_empty() {
                continue;
            }
            let term_id = Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT INTO glossary (id, project_id, term, translation) VALUES (?, ?, ?, ?)",
            )
            .bind(&term_id)
            .bind(&new_project_id)
            .bind(term)
            .bind(&glossary.translation)
            .execute(&mut *conn)
            .await
            .map_err(|e| e.to_string())?;
        }

        Ok(())
    }
    .await;

    match tx_res {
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

    cache_guard.commit();

    let glossary_count = manifest
        .glossary
        .iter()
        .filter(|g| !g.term.trim().is_empty())
        .count();

    Ok(ImportedMangaiProjectResult {
        project_id: new_project_id,
        project_name,
        page_count: prepared_pages.len(),
        glossary_count,
    })
}

#[tauri::command]
pub async fn import_images_to_project(
    app: AppHandle,
    project_id: String,
    sources: Vec<String>,
) -> Result<Vec<ImportedPageAsset>, String> {
    if sources.is_empty() {
        return Ok(Vec::new());
    }

    let app_data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let project_cache_dir = app_data_dir.join("cache").join(&project_id);

    tokio::task::spawn_blocking(move || {
        fs::create_dir_all(&project_cache_dir)
            .map_err(|e| format!("Falha ao criar diretório de cache: {}", e))?;

        let mut results = Vec::with_capacity(sources.len());
        let mut total_bytes: u64 = 0;

        for (order_index, source) in sources.into_iter().enumerate() {
            let original_name = extract_display_name(&source, order_index);
            let mut open_opts = OpenOptions::new();
            open_opts.read(true);
            let mut src_file = app
                .fs()
                .open(to_file_path(&source), open_opts)
                .map_err(|e| format!("Falha ao abrir imagem '{}': {}", source, e))?;

            let bytes = read_bounded_bytes(
                &mut src_file,
                MAX_SINGLE_ENTRY_BYTES,
                &original_name,
            )?;
            total_bytes = total_bytes.saturating_add(bytes.len() as u64);
            if total_bytes > MAX_TOTAL_ARCHIVE_BYTES {
                return Err(format!(
                    "Total de imagens importadas excede o limite de {} MiB.",
                    MAX_TOTAL_ARCHIVE_BYTES / (1024 * 1024)
                ));
            }

            let header = &bytes[..bytes.len().min(16)];
            let ext = detect_image_extension(Some(&original_name), header).ok_or_else(|| {
                format!(
                    "Arquivo '{}' não é uma imagem PNG, JPG ou WEBP válida.",
                    original_name
                )
            })?;

            let stem = sanitize_stem(&original_name);
            let target_path =
                project_cache_dir.join(format!("{:04}_{}.{}", order_index, stem, ext));
            fs::write(&target_path, &bytes)
                .map_err(|e| format!("Falha ao salvar imagem em cache: {}", e))?;

            results.push(ImportedPageAsset {
                cached_path: normalize_forward_slashes(&target_path),
                original_name,
            });
        }

        Ok(results)
    })
    .await
    .map_err(|e| format!("Erro interno na tarefa de importação de imagens: {}", e))?
}

#[tauri::command]
pub async fn import_cbz_archive(
    app: AppHandle,
    project_id: String,
    source: String,
) -> Result<ImportedCbzResult, String> {
    let app_data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let app_cache_dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let project_cache_dir = app_data_dir.join("cache").join(&project_id);
    let temp_dir = app_cache_dir.join("tmp");

    tokio::task::spawn_blocking(move || {
        let guard = spool_file_to_temp(&app, &source, &temp_dir, "cbz")?;
        extract_cbz_from_archive_path(&guard.0, &project_cache_dir, &source)
    })
    .await
    .map_err(|e| format!("Erro interno ao extrair arquivo CBZ/ZIP: {}", e))?
}

#[tauri::command]
pub async fn export_mangai_package(
    app: AppHandle,
    db_pool: State<'_, DbPool>,
    project_id: String,
    dest_path: String,
) -> Result<(), String> {
    let app_cache_dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let temp_dir = app_cache_dir.join("tmp");
    let pool = db_pool.0.clone();
    let app_version = env!("CARGO_PKG_VERSION");

    let (temp_zip_path, guard) =
        export_mangai_package_with_pool(&pool, &temp_dir, &project_id, app_version).await?;

    tokio::task::spawn_blocking(move || {
        let _keep_guard = guard;
        let mut src = File::open(&temp_zip_path)
            .map_err(|e| format!("Falha ao reabrir pacote .mangai temporário: {}", e))?;
        write_reader_to_destination(&app, &dest_path, &mut src)
    })
    .await
    .map_err(|e| format!("Erro interno ao exportar pacote .mangai: {}", e))?
}

#[tauri::command]
pub async fn import_mangai_package(
    app: AppHandle,
    db_pool: State<'_, DbPool>,
    source: String,
) -> Result<ImportedMangaiProjectResult, String> {
    let app_data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let app_cache_dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let cache_base_dir = app_data_dir.join("cache");
    let temp_dir = app_cache_dir.join("tmp");
    let pool = db_pool.0.clone();

    let guard = tokio::task::spawn_blocking(move || spool_file_to_temp(&app, &source, &temp_dir, "mangai"))
        .await
        .map_err(|e| format!("Erro interno ao ler pacote .mangai: {}", e))??;

    let result = import_mangai_package_with_pool(&pool, &cache_base_dir, &guard.0).await;
    drop(guard);
    result
}

#[tauri::command]
pub async fn write_export_file(
    app: AppHandle,
    dest_path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let mut cursor = std::io::Cursor::new(bytes);
        write_reader_to_destination(&app, &dest_path, &mut cursor)
    })
    .await
    .map_err(|e| format!("Erro interno ao gravar arquivo exportado: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{init_db_pool, save_page_atomic_with_pool, PersistedBlockInput, PersistedPageInput};

    const TINY_PNG: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, // PNG sig
        0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, // IHDR
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00,
    ];
    const TINY_JPG: &[u8] = &[0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F', 0x00];
    const TINY_WEBP: &[u8] = &[
        b'R', b'I', b'F', b'F', 0x14, 0x00, 0x00, 0x00, b'W', b'E', b'B', b'P', b'V', b'P', b'8',
        b' ',
    ];

    async fn create_test_schema(pool: &SqlitePool) {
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
        .execute(pool)
        .await
        .unwrap();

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
        .execute(pool)
        .await
        .unwrap();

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
        .execute(pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE glossary (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                term TEXT NOT NULL,
                translation TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )",
        )
        .execute(pool)
        .await
        .unwrap();
    }

    #[test]
    fn natural_sorting_and_cbz_extraction_with_magic_bytes() {
        let temp_dir =
            std::env::temp_dir().join(format!("mangai-cbz-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).unwrap();
        let cbz_path = temp_dir.join("Capitulo_01_Teste.cbz");
        let cache_dir = temp_dir.join("cache").join("proj-1");

        {
            let file = File::create(&cbz_path).unwrap();
            let mut zip = ZipWriter::new(file);
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

            // Out-of-order entries across subfolders + non-image XML + macOS junk + extensionless magic image
            zip.start_file("ComicInfo.xml", opts).unwrap();
            zip.write_all(b"<ComicInfo><Series>Test</Series></ComicInfo>")
                .unwrap();

            zip.start_file("__MACOSX/._page1.png", opts).unwrap();
            zip.write_all(TINY_PNG).unwrap();

            zip.start_file("ch1/page10.png", opts).unwrap();
            zip.write_all(TINY_PNG).unwrap();

            zip.start_file("ch1/page2.jpg", opts).unwrap();
            zip.write_all(TINY_JPG).unwrap();

            zip.start_file("ch1/page1_cover", opts).unwrap();
            zip.write_all(TINY_WEBP).unwrap();

            zip.finish().unwrap();
        }

        let extracted =
            extract_cbz_from_archive_path(&cbz_path, &cache_dir, &cbz_path.to_string_lossy())
                .expect("CBZ extraction should succeed");

        assert_eq!(extracted.suggested_name, "Capitulo 01 Teste");
        assert_eq!(extracted.pages.len(), 3);
        assert_eq!(extracted.pages[0].original_name, "page1_cover");
        assert_eq!(extracted.pages[1].original_name, "page2.jpg");
        assert_eq!(extracted.pages[2].original_name, "page10.png");

        assert!(extracted.pages[0].cached_path.ends_with("/0000_page1_cover.webp"));
        assert!(extracted.pages[1].cached_path.ends_with("/0001_page2.jpg"));
        assert!(extracted.pages[2].cached_path.ends_with("/0002_page10.png"));

        assert_eq!(fs::read(&extracted.pages[0].cached_path).unwrap(), TINY_WEBP);
        assert_eq!(fs::read(&extracted.pages[1].cached_path).unwrap(), TINY_JPG);
        assert_eq!(fs::read(&extracted.pages[2].cached_path).unwrap(), TINY_PNG);

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn zip_slip_entries_are_rejected() {
        assert!(validate_zip_entry_name("../evil.png").is_err());
        assert!(validate_zip_entry_name("pages/../../evil.png").is_err());
        assert!(validate_zip_entry_name("/etc/passwd").is_err());
        assert!(validate_zip_entry_name("\\Windows\\System32\\evil.png").is_err());
        assert!(validate_zip_entry_name("C:\\evil.png").is_err());
        assert!(validate_zip_entry_name("pages/ok\0.png").is_err());
        assert!(validate_zip_entry_name("pages/000_page1.png").is_ok());
    }

    #[tokio::test]
    async fn mangai_package_export_and_import_roundtrip_preserves_images_blocks_and_glossary() {
        let temp_dir =
            std::env::temp_dir().join(format!("mangai-pkg-roundtrip-{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).unwrap();
        let db_path = temp_dir.join("mangai.db");
        let cache_base = temp_dir.join("cache");
        let orig_cache = cache_base.join("orig-proj");
        fs::create_dir_all(&orig_cache).unwrap();

        let pool = init_db_pool(&db_path).await.unwrap();
        create_test_schema(&pool).await;

        let p1_path = orig_cache.join("0000_p01.png");
        let p2_path = orig_cache.join("0001_p02.jpg");
        fs::write(&p1_path, TINY_PNG).unwrap();
        fs::write(&p2_path, TINY_JPG).unwrap();

        sqlx::query("INSERT INTO projects (id, name, chapter, status) VALUES (?, ?, ?, ?)")
            .bind("orig-proj")
            .bind("Vagabond")
            .bind("Cap. 42")
            .bind("completed")
            .execute(&pool)
            .await
            .unwrap();

        let page1 = PersistedPageInput {
            id: "orig-page-1".to_string(),
            path: normalize_forward_slashes(&p1_path),
            name: "01.png".to_string(),
            status: "completed".to_string(),
            blocks: vec![
                PersistedBlockInput {
                    id: "b1".to_string(),
                    text: "Você está pronto, Musashi?".to_string(),
                    block_type: "rect".to_string(),
                    bbox_x: Some(12.5),
                    bbox_y: Some(24.0),
                    bbox_w: Some(30.5),
                    bbox_h: Some(15.25),
                },
                PersistedBlockInput {
                    id: "b2".to_string(),
                    text: "O caminho da espada.".to_string(),
                    block_type: "thought".to_string(),
                    bbox_x: None,
                    bbox_y: None,
                    bbox_w: None,
                    bbox_h: None,
                },
            ],
        };
        let page2 = PersistedPageInput {
            id: "orig-page-2".to_string(),
            path: normalize_forward_slashes(&p2_path),
            name: "02.jpg".to_string(),
            status: "pending".to_string(),
            blocks: vec![PersistedBlockInput {
                id: "b3".to_string(),
                text: "ZAAAASH!".to_string(),
                block_type: "outside".to_string(),
                bbox_x: Some(50.0),
                bbox_y: Some(60.0),
                bbox_w: Some(20.0),
                bbox_h: Some(10.0),
            }],
        };

        save_page_atomic_with_pool(&pool, "orig-proj", &page1, 0)
            .await
            .unwrap();
        save_page_atomic_with_pool(&pool, "orig-proj", &page2, 1)
            .await
            .unwrap();

        sqlx::query("INSERT INTO glossary (id, project_id, term, translation) VALUES (?, ?, ?, ?)")
            .bind("g1")
            .bind("orig-proj")
            .bind("武蔵")
            .bind("Musashi")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO glossary (id, project_id, term, translation) VALUES (?, ?, ?, ?)")
            .bind("g2")
            .bind("orig-proj")
            .bind("剣")
            .bind("Espada")
            .execute(&pool)
            .await
            .unwrap();

        let (exported_path, guard) =
            export_mangai_package_with_pool(&pool, &temp_dir.join("tmp"), "orig-proj", "0.5.0")
                .await
                .expect("export should succeed");

        // Verify manifest.json inside archive
        {
            let file = File::open(&exported_path).unwrap();
            let mut zip = ZipArchive::new(file).unwrap();
            let mut mf = zip.by_name("manifest.json").unwrap();
            let mut raw = String::new();
            mf.read_to_string(&mut raw).unwrap();
            let parsed: MangaiPackageManifest = serde_json::from_str(&raw).unwrap();
            assert_eq!(parsed.format_version, 1);
            assert_eq!(parsed.app_version, "0.5.0");
            assert_eq!(parsed.project.name, "Vagabond");
            assert_eq!(parsed.project.chapter, "Cap. 42");
            assert_eq!(parsed.project.status, "completed");
            assert_eq!(parsed.pages.len(), 2);
            assert_eq!(parsed.glossary.len(), 2);
        }

        // Import into the same DB (verifying fresh UUIDs + zero collision + full fidelity)
        let imported = import_mangai_package_with_pool(&pool, &cache_base, &exported_path)
            .await
            .expect("import should succeed");
        drop(guard);

        assert_ne!(imported.project_id, "orig-proj");
        assert_eq!(imported.project_name, "Vagabond");
        assert_eq!(imported.page_count, 2);
        assert_eq!(imported.glossary_count, 2);

        let imported_pages = sqlx::query(
            "SELECT id, path, name, status, order_index FROM pages WHERE project_id = ? ORDER BY order_index ASC",
        )
        .bind(&imported.project_id)
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(imported_pages.len(), 2);

        let imp_p1_id: String = imported_pages[0].get("id");
        let imp_p1_path: String = imported_pages[0].get("path");
        let imp_p2_id: String = imported_pages[1].get("id");
        let imp_p2_path: String = imported_pages[1].get("path");
        assert_ne!(imp_p1_id, "orig-page-1");
        assert_eq!(fs::read(&imp_p1_path).unwrap(), TINY_PNG);
        assert_eq!(fs::read(&imp_p2_path).unwrap(), TINY_JPG);

        let p1_blocks = sqlx::query(
            "SELECT text, type, bbox_x, bbox_y, bbox_w, bbox_h FROM blocks WHERE page_id = ? ORDER BY order_index ASC",
        )
        .bind(&imp_p1_id)
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(p1_blocks.len(), 2);
        assert_eq!(p1_blocks[0].get::<String, _>("text"), "Você está pronto, Musashi?");
        assert_eq!(p1_blocks[0].get::<String, _>("type"), "rect");
        assert_eq!(p1_blocks[0].get::<Option<f64>, _>("bbox_x"), Some(12.5));
        assert_eq!(p1_blocks[0].get::<Option<f64>, _>("bbox_y"), Some(24.0));
        assert_eq!(p1_blocks[0].get::<Option<f64>, _>("bbox_w"), Some(30.5));
        assert_eq!(p1_blocks[0].get::<Option<f64>, _>("bbox_h"), Some(15.25));
        assert_eq!(p1_blocks[1].get::<Option<f64>, _>("bbox_x"), None);

        let p2_blocks = sqlx::query("SELECT text, type FROM blocks WHERE page_id = ?")
            .bind(&imp_p2_id)
            .fetch_all(&pool)
            .await
            .unwrap();
        assert_eq!(p2_blocks.len(), 1);
        assert_eq!(p2_blocks[0].get::<String, _>("text"), "ZAAAASH!");
        assert_eq!(p2_blocks[0].get::<String, _>("type"), "outside");

        let imported_glossary = sqlx::query(
            "SELECT term, translation FROM glossary WHERE project_id = ? ORDER BY term ASC",
        )
        .bind(&imported.project_id)
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(imported_glossary.len(), 2);
        assert_eq!(imported_glossary[0].get::<String, _>("term"), "剣");
        assert_eq!(imported_glossary[0].get::<String, _>("translation"), "Espada");
        assert_eq!(imported_glossary[1].get::<String, _>("term"), "武蔵");
        assert_eq!(imported_glossary[1].get::<String, _>("translation"), "Musashi");

        pool.close().await;
        let _ = fs::remove_dir_all(&temp_dir);
    }
}
