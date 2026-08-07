//! MathTyper's desktop host.
//!
//! The Rust side is deliberately thin. Everything that decides what the user
//! sees — the parser, the classifier, the LaTeX emitter, the ranking of repair
//! suggestions — lives in TypeScript, because the compiler is the source of
//! truth and having one authority in one language is worth more than a marginal
//! speed-up from moving pieces of it here.
//!
//! What the host does provide is what a browser cannot: real files on disk, a
//! native title bar, and a place for local model inference to run off the UI
//! thread later. That is the whole remit.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// A document read from or written to disk.
#[derive(Debug, Serialize, Deserialize)]
pub struct DocumentFile {
    pub path: String,
    pub contents: String,
}

/// Reads a MathTyper document.
///
/// Returns the contents rather than streaming them: documents are prose and
/// equations, so they are kilobytes, and the simplicity is worth more than the
/// memory a chunked read would save.
#[tauri::command]
async fn read_document(path: String) -> Result<DocumentFile, String> {
    let contents = std::fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))?;
    Ok(DocumentFile { path, contents })
}

/// Writes a MathTyper document, creating parent directories as needed.
#[tauri::command]
async fn write_document(path: String, contents: String) -> Result<(), String> {
    if let Some(parent) = PathBuf::from(&path).parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
    }
    std::fs::write(&path, contents).map_err(|e| format!("{path}: {e}"))
}

/// Reports that the app is running as a desktop host.
///
/// The frontend uses this to decide whether native file dialogs and local
/// inference are available. It is a command rather than a build-time constant
/// because the same bundle is served in the browser during development.
#[tauri::command]
fn host_info() -> serde_json::Value {
    serde_json::json!({
        "desktop": true,
        "version": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            read_document,
            write_document,
            host_info
        ])
        .run(tauri::generate_context!())
        .expect("error while running MathTyper");
}
