// A release build on Windows should not open a console window.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod views;

use gifbox_core::edit::Op;
use gifbox_core::Engine;
use serde_json::Value;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;

type R = Result<Value, String>;

/// Run one engine call on a blocking thread with its own `Engine` (the SQLite connection stays on that thread).
async fn run<F>(f: F) -> R
where
    F: FnOnce(&Engine) -> gifbox_core::Result<Value> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        views::open().and_then(|e| f(&e)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn search(query: String, via: Option<String>, reason: Option<String>) -> R {
    run(move |e| views::search(e, &query, via, reason)).await
}

#[tauri::command]
async fn fresh() -> R {
    run(views::fresh).await
}

#[tauri::command]
async fn surprise(query: String) -> R {
    run(move |e| views::surprise(e, &query)).await
}

#[tauri::command]
async fn pick(id: String, copy: bool, via: Option<String>, reason: Option<String>) -> R {
    run(move |e| views::pick(e, &id, copy, via, reason)).await
}

#[tauri::command]
async fn skip(id: String, reason: Option<String>) -> R {
    run(move |e| views::skip(e, &id, reason)).await
}

#[tauri::command]
async fn favorite(id: String, on: bool, reason: Option<String>) -> R {
    run(move |e| views::favorite(e, &id, on, reason)).await
}

#[tauri::command]
async fn favorites() -> R {
    run(views::favorites).await
}

#[tauri::command]
async fn library(find: Option<String>) -> R {
    run(move |e| views::library(e, find)).await
}

#[tauri::command]
async fn collections() -> R {
    run(views::collections).await
}

#[tauri::command]
async fn create_collection(name: String, reason: Option<String>) -> R {
    run(move |e| views::create_collection(e, &name, reason)).await
}

#[tauri::command]
async fn rename_collection(id: String, name: String, reason: Option<String>) -> R {
    run(move |e| views::rename_collection(e, &id, &name, reason)).await
}

#[tauri::command]
async fn delete_collection(id: String, reason: Option<String>) -> R {
    run(move |e| views::delete_collection(e, &id, reason)).await
}

#[tauri::command]
async fn set_collection_item(collection: String, gif: String, on: bool, reason: Option<String>) -> R {
    run(move |e| views::set_collection_item(e, &collection, &gif, on, reason)).await
}

#[tauri::command]
async fn export_item(id: String, reason: Option<String>) -> R {
    run(move |e| views::export(e, &id, reason)).await
}

#[tauri::command]
async fn ignored_notices() -> R {
    run(views::ignored_notices).await
}

#[tauri::command]
async fn ignore_notice(id: String, on: bool, reason: Option<String>) -> R {
    run(move |e| views::ignore_notice(e, &id, on, reason)).await
}

#[tauri::command]
async fn ideas(query: String, reason: Option<String>) -> R {
    run(move |e| views::ideas(e, &query, reason)).await
}

#[tauri::command]
async fn edit(gif: String, steps: Vec<Op>, copy: bool, preview: bool, reason: Option<String>) -> R {
    run(move |e| views::edit(e, &gif, steps, copy, preview, reason)).await
}

#[tauri::command]
async fn meme(template: String, top: Option<String>, bottom: Option<String>, copy: bool, reason: Option<String>) -> R {
    run(move |e| views::meme(e, &template, top, bottom, copy, reason)).await
}

#[tauri::command]
async fn templates() -> R {
    run(views::templates).await
}

#[tauri::command]
async fn generate(prompt: String, generator: Option<String>, enhance: bool, copy: bool, reason: Option<String>) -> R {
    run(move |e| views::generate(e, &prompt, generator, enhance, copy, reason)).await
}

#[tauri::command]
async fn history(kind: Option<String>, find: Option<String>) -> R {
    run(move |e| views::history(e, kind, find)).await
}

#[tauri::command]
async fn undo(reason: Option<String>) -> R {
    run(move |e| views::undo(e, reason)).await
}

#[tauri::command]
async fn gifs(ids: Vec<String>) -> R {
    run(move |e| views::gifs(e, ids)).await
}

#[tauri::command]
async fn taste() -> R {
    run(views::taste).await
}

#[tauri::command]
async fn lab() -> R {
    run(views::lab).await
}

#[tauri::command]
async fn spend() -> R {
    run(views::spend).await
}

#[tauri::command]
async fn doctor() -> R {
    run(views::doctor).await
}

#[tauri::command]
async fn defs() -> R {
    run(views::defs).await
}

#[derive(serde::Deserialize)]
struct EnvEntry {
    name: String,
    value: String,
}

#[tauri::command]
async fn save_env(entries: Vec<EnvEntry>) -> R {
    let pairs: Vec<(String, String)> = entries.into_iter().map(|e| (e.name, e.value)).collect();
    run(move |e| views::save_env(e, &pairs)).await
}

#[tauri::command]
async fn clear_env(names: Vec<String>) -> R {
    run(move |e| views::clear_env(e, &names)).await
}

#[tauri::command]
async fn prepare_folder(path: Option<String>) -> R {
    run(move |e| views::prepare_folder(e, path.as_deref())).await
}

#[derive(Default)]
struct Hotkey(Mutex<String>);

fn desired_hotkey() -> String {
    let dirs = gifbox_core::Dirs::from_env();
    let env = gifbox_core::Env::load(&dirs.config.join("env"));
    env.get("GIFBOX_HOTKEY")
        .unwrap_or_else(|| "CommandOrControl+Shift+G".into())
}

/// Register the hotkey from config. The default runs at launch; Settings calls this after saving.
#[tauri::command]
fn reload_hotkey(app: tauri::AppHandle, state: State<Hotkey>) -> Result<String, String> {
    let key = desired_hotkey();
    let mut current = state.0.lock().map_err(|e| e.to_string())?;
    if *current == key && !key.is_empty() {
        return Ok(key);
    }
    app.global_shortcut()
        .register(key.as_str())
        .map_err(|e| format!("could not register hotkey {key}: {e}"))?;
    if !current.is_empty() {
        let _ = app.global_shortcut().unregister(current.as_str());
    }
    *current = key.clone();
    Ok(key)
}

/// Open one of the definition folders (or the config or data root) in the file manager.
#[tauri::command]
fn open_folder(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let path = views::folder(&name).ok_or_else(|| format!("no such folder: {name}"))?;
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn hide_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

fn summon(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    // The UI listens for this to go to Search and focus the box.
    let _ = app.emit("summon", ());
}

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        summon(app);
                    }
                })
                .build(),
        )
        .manage(Hotkey::default())
        .setup(|app| {
            // Cached GIFs live under the data dir, wherever `GIFBOX_HOME` puts it: let the UI load them.
            let dirs = gifbox_core::Dirs::from_env();
            let _ = app.asset_protocol_scope().allow_directory(&dirs.data, true);
            let key = desired_hotkey();
            match app.global_shortcut().register(key.as_str()) {
                Ok(_) => {
                    if let Ok(mut current) = app.state::<Hotkey>().0.lock() {
                        *current = key;
                    }
                }
                Err(e) => {
                    // Another app may own the combination: say so, keep running, the window still opens normally.
                    eprintln!("gifbox: could not register hotkey {key}: {e}. Set GIFBOX_HOTKEY to another combination.");
                }
            }
            Ok(())
        })
        // On macOS the red close button hides the window, as the dock icon and hotkey bring it back.
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            search, fresh, surprise, pick, skip, favorite, favorites, library, collections, create_collection,
            rename_collection, delete_collection, set_collection_item, export_item, ignored_notices, ignore_notice,
            ideas, edit, meme, templates, generate, history, undo, gifs, taste, lab, spend, doctor, defs, save_env,
            clear_env, prepare_folder, reload_hotkey, open_folder, hide_window
        ]);
    // Tauri supplies the macOS Edit menu (copy, paste, select all), so text fields work there.
    builder
        .build(tauri::generate_context!())
        .expect("error while building gifbox")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                summon(app);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
