//! Engine calls for the app, one function per view. No Tauri types in here: every function takes an opened
//! `Engine` and returns JSON the UI reads, so this file compiles and tests without a webview.

use gifbox_core::edit::{self, Op};
use gifbox_core::{clip, Dirs, Engine, Gif, Result, SearchOpts};
use serde::Serialize;
use serde_json::{json, Value};
use std::path::Path;

/// The four folders of definition files under the config dir, in the order the UI lists them.
pub const DEF_FOLDERS: [&str; 4] = ["providers.d", "ai.d", "generators.d", "templates.d"];

fn to<T: Serialize>(t: &T) -> Result<Value> {
    Ok(serde_json::to_value(t)?)
}

/// One engine per call: opening is cheap and keeps the SQLite connection on the thread that uses it.
pub fn open() -> Result<Engine> {
    Engine::open(Dirs::from_env())
}

fn made(g: &Gif, path: &Path, copied: bool, note: Option<String>) -> Value {
    json!({"gif": g, "path": path, "copied": copied, "note": note})
}

/// Put a finished file on the clipboard. A missing clipboard tool is a note, never a failure: the file exists.
fn copy_note(path: &Path) -> (bool, Option<String>) {
    match clip::copy_file(path) {
        Ok(_) => (true, None),
        Err(e) => (false, Some(e.to_string())),
    }
}

pub fn search(e: &Engine, query: &str, via: Option<String>, reason: Option<String>) -> Result<Value> {
    to(&e.search(
        query,
        &SearchOpts {
            via,
            reason,
            ..Default::default()
        },
    )?)
}

pub fn fresh(e: &Engine) -> Result<Value> {
    to(&e.fresh(&SearchOpts::default())?)
}

/// Weighted random pick, copied. `null` when there is nothing to pick from.
pub fn surprise(e: &Engine, query: &str) -> Result<Value> {
    match e.surprise(query, &SearchOpts::default())? {
        Some(h) => copy_or_pick(e, &h.gif.id, "surprise pick", None),
        None => Ok(Value::Null),
    }
}

fn copy_or_pick(e: &Engine, id: &str, reason: &str, via: Option<&str>) -> Result<Value> {
    match e.copy(id, reason, via) {
        Ok((g, p)) => Ok(made(&g, &p, true, None)),
        Err(err) => {
            // `copy` records the pick before it touches the clipboard: if the file is cached, the pick stands.
            let g = e.resolve(id)?;
            match g.path.as_deref().map(Path::new) {
                Some(p) if p.is_file() => Ok(made(&g, p, false, Some(err.to_string()))),
                _ => Err(err),
            }
        }
    }
}

pub fn pick(e: &Engine, id: &str, copy: bool, via: Option<String>, reason: Option<String>) -> Result<Value> {
    let reason = reason.unwrap_or_else(|| "picked from results".into());
    if copy {
        copy_or_pick(e, id, &reason, via.as_deref())
    } else {
        let (g, p) = e.pick(id, &reason, via.as_deref())?;
        Ok(made(&g, &p, false, None))
    }
}

pub fn skip(e: &Engine, id: &str, reason: Option<String>) -> Result<Value> {
    e.skip(id, &reason.unwrap_or_else(|| "not what I meant".into()))?;
    Ok(Value::Null)
}

pub fn favorite(e: &Engine, id: &str, on: bool, reason: Option<String>) -> Result<Value> {
    e.favorite(id, on, &reason.unwrap_or_else(|| "kept for later".into()))?;
    Ok(Value::Null)
}

pub fn favorites(e: &Engine) -> Result<Value> {
    to(&e.favorites()?)
}

/// Saved favorites, things made here, and anything sorted into a collection.
pub fn library(e: &Engine, find: Option<String>) -> Result<Value> {
    to(&e.library(find.as_deref())?)
}

pub fn collections(e: &Engine) -> Result<Value> {
    to(&e.collections()?)
}

pub fn create_collection(e: &Engine, name: &str, reason: Option<String>) -> Result<Value> {
    to(&e.create_collection(
        name,
        &reason.unwrap_or_else(|| format!("created collection \"{}\"", name.trim())),
    )?)
}

pub fn rename_collection(
    e: &Engine,
    id: &str,
    name: &str,
    reason: Option<String>,
) -> Result<Value> {
    to(&e.rename_collection(
        id,
        name,
        &reason.unwrap_or_else(|| format!("renamed collection to \"{}\"", name.trim())),
    )?)
}

pub fn delete_collection(e: &Engine, id: &str, reason: Option<String>) -> Result<Value> {
    e.delete_collection(
        id,
        &reason.unwrap_or_else(|| format!("deleted collection {id}")),
    )?;
    Ok(Value::Null)
}

pub fn set_collection_item(
    e: &Engine,
    collection: &str,
    gif: &str,
    on: bool,
    reason: Option<String>,
) -> Result<Value> {
    e.set_collection_item(
        collection,
        gif,
        on,
        &reason.unwrap_or_else(|| {
            if on {
                "filed into a collection".into()
            } else {
                "removed from a collection".into()
            }
        }),
    )?;
    Ok(Value::Null)
}

/// Copy a kept item into Downloads; returns where it landed.
pub fn export(e: &Engine, id: &str, reason: Option<String>) -> Result<Value> {
    let (g, path) = e.export(id, &reason.unwrap_or_else(|| "exported a copy".into()))?;
    Ok(json!({"gif": g, "path": path, "copied": false, "note": null}))
}

pub fn ignored_notices(e: &Engine) -> Result<Value> {
    to(&e.ignored_notices()?)
}

pub fn ignore_notice(e: &Engine, id: &str, on: bool, reason: Option<String>) -> Result<Value> {
    let ids = e.ignore_notice(
        id,
        on,
        &reason.unwrap_or_else(|| {
            if on {
                "dismissed forever".into()
            } else {
                "showed a dismissed notice again".into()
            }
        }),
    )?;
    to(&ids)
}

pub fn ideas(e: &Engine, query: &str, reason: Option<String>) -> Result<Value> {
    to(&e.ideas(
        query,
        None,
        &reason.unwrap_or_else(|| "asked for other ways to say it".into()),
    )?)
}

/// `preview` renders into the cache and records nothing, so dragging a slider does not write history.
/// Without it the edit is recorded (and copied when asked).
pub fn edit(e: &Engine, gif: &str, ops: Vec<Op>, copy: bool, preview: bool, reason: Option<String>) -> Result<Value> {
    if preview {
        let g = e.resolve(gif)?;
        let src = e.fetch(&g)?;
        let out = edit::process(&std::fs::read(src)?, &ops)?;
        let path = e.save_bytes(&out)?;
        let a = edit::decode(&out)?;
        return Ok(json!({"path": path, "width": a.w, "height": a.h}));
    }
    let (g, p) = e.edit(gif, &ops, &reason.unwrap_or_else(|| "edited".into()))?;
    let (copied, note) = if copy { copy_note(&p) } else { (false, None) };
    Ok(made(&g, &p, copied, note))
}

pub fn meme(
    e: &Engine,
    template: &str,
    top: Option<String>,
    bottom: Option<String>,
    copy: bool,
    reason: Option<String>,
) -> Result<Value> {
    let (g, p) = e.meme(
        template,
        top.as_deref(),
        bottom.as_deref(),
        &reason.unwrap_or_else(|| "made a meme".into()),
    )?;
    let (copied, note) = if copy { copy_note(&p) } else { (false, None) };
    Ok(made(&g, &p, copied, note))
}

pub fn templates(e: &Engine) -> Result<Value> {
    to(&e.defs.templates)
}

pub fn generate(
    e: &Engine,
    prompt: &str,
    generator: Option<String>,
    enhance: bool,
    copy: bool,
    reason: Option<String>,
) -> Result<Value> {
    let (g, p) = e.generate(
        prompt,
        generator.as_deref(),
        enhance,
        &reason.unwrap_or_else(|| "generated because nothing found fit".into()),
    )?;
    let (copied, note) = if copy { copy_note(&p) } else { (false, None) };
    Ok(made(&g, &p, copied, note))
}

pub fn history(e: &Engine, kind: Option<String>, find: Option<String>) -> Result<Value> {
    to(&e.history_matching(kind.as_deref(), find.as_deref(), None)?)
}

/// Drop the newest recorded step and say what it was; `null` when there is nothing to undo.
pub fn undo(e: &Engine, reason: Option<String>) -> Result<Value> {
    to(&e.undo(&reason.unwrap_or_else(|| "undid the last step".into()))?)
}

/// GIF records for ids the history mentions; an id that no longer resolves is left out.
pub fn gifs(e: &Engine, ids: Vec<String>) -> Result<Value> {
    let found: Vec<Gif> = ids.iter().filter_map(|i| e.store.resolve(i).ok()).collect();
    to(&found)
}

pub fn taste(e: &Engine) -> Result<Value> {
    to(&e.profile(usize::MAX)?)
}

pub fn lab(e: &Engine) -> Result<Value> {
    to(&e.lab()?)
}

pub fn spend(e: &Engine) -> Result<Value> {
    to(&e.spend()?)
}

pub fn doctor(e: &Engine) -> Result<Value> {
    to(&e.doctor())
}

/// What is installed and where the definition files live, for the settings screen.
pub fn defs(e: &Engine) -> Result<Value> {
    let d = &e.defs;
    let folders: Vec<Value> = DEF_FOLDERS
        .iter()
        .map(|n| json!({"name": n, "path": e.dirs.config.join(n)}))
        .collect();
    Ok(json!({
        "config": e.dirs.config,
        "data": e.dirs.data,
        "folders": folders,
        "providers": d.providers.iter().map(|p| json!({"id": p.id, "name": p.name, "free": p.free, "enabled": p.enabled})).collect::<Vec<_>>(),
        "ais": d.ais.iter().map(|a| json!({"id": a.id, "free": a.free, "enabled": a.enabled})).collect::<Vec<_>>(),
        "generators": d.generators.iter().map(|g| json!({"id": g.id, "free": g.free, "enabled": g.enabled, "cost_per_call": g.cost_per_call})).collect::<Vec<_>>(),
        "templates": d.templates,
        "env": e.env.field_status().into_iter().collect::<std::collections::BTreeMap<_, _>>(),
    }))
}

/// Save editable environment values to `<config>/env`; values are write-only from the UI's side.
pub fn save_env(e: &Engine, entries: &[(String, String)]) -> Result<Value> {
    gifbox_core::Env::set_fields(&e.dirs.config.join("env"), entries)?;
    Ok(Value::Null)
}

/// Remove editable environment names from `<config>/env`.
pub fn clear_env(e: &Engine, names: &[String]) -> Result<Value> {
    gifbox_core::Env::clear_fields(&e.dirs.config.join("env"), names)?;
    Ok(Value::Null)
}

/// Create the local GIF folder (the given path, `GIFBOX_FOLDER`, or `~/Pictures/gifs`) and save it.
pub fn prepare_folder(e: &Engine, requested: Option<&str>) -> Result<Value> {
    let raw = requested
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| e.env.get("GIFBOX_FOLDER"))
        .unwrap_or_else(|| "~/Pictures/gifs".into());
    let path = gifbox_core::sources::expand_path(&raw, &e.env)?;
    if !path.is_absolute() {
        return Err(gifbox_core::Error::Msg(format!(
            "folder path must be absolute or start with ~/: {raw}"
        )));
    }
    std::fs::create_dir_all(&path)?;
    let saved = path.to_string_lossy().to_string();
    gifbox_core::Env::set_fields(
        &e.dirs.config.join("env"),
        &[("GIFBOX_FOLDER".to_string(), saved.clone())],
    )?;
    Ok(json!({"path": saved}))
}

/// A folder the UI may open: one of the four definition folders, or the config or data root.
pub fn folder(name: &str) -> Option<std::path::PathBuf> {
    let dirs = Dirs::from_env();
    match name {
        "config" => Some(dirs.config),
        "data" => Some(dirs.data),
        n if DEF_FOLDERS.contains(&n) => Some(dirs.config.join(n)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_view_answers_on_an_empty_home() {
        let d = tempfile::tempdir().unwrap();
        let e = Engine::open(Dirs::at(d.path())).unwrap();
        assert_eq!(taste(&e).unwrap()["events_seen"], 0);
        assert!(lab(&e).unwrap().as_array().unwrap().is_empty());
        assert!(spend(&e).unwrap().as_array().unwrap().is_empty());
        assert!(history(&e, None, None).unwrap().as_array().unwrap().is_empty());
        assert!(undo(&e, None).unwrap().is_null());
        assert!(doctor(&e).unwrap().is_array());
        assert!(!templates(&e).unwrap().as_array().unwrap().is_empty());
        assert_eq!(defs(&e).unwrap()["folders"].as_array().unwrap().len(), 4);
        assert_eq!(defs(&e).unwrap()["env"]["GIPHY_API_KEY"], false);
        assert!(favorites(&e).unwrap().is_array());
        assert!(library(&e, None).unwrap().as_array().unwrap().is_empty());
        assert!(collections(&e).unwrap().as_array().unwrap().is_empty());
        assert!(ignored_notices(&e).unwrap().as_array().unwrap().is_empty());
        assert_eq!(ignore_notice(&e, "setup", true, None).unwrap()[0], "setup");
        assert_eq!(ignored_notices(&e).unwrap()[0], "setup");
        assert!(gifs(&e, vec!["nope".into()]).unwrap().as_array().unwrap().is_empty());
        assert!(surprise(&e, "").unwrap().is_null());
    }

    #[test]
    fn save_env_marks_fields_set_without_returning_values() {
        let d = tempfile::tempdir().unwrap();
        let e = Engine::open(Dirs::at(d.path())).unwrap();
        save_env(
            &e,
            &[("GIPHY_API_KEY".into(), "secret-ui-value".into())],
        )
        .unwrap();
        let e = Engine::open(Dirs::at(d.path())).unwrap();
        let out = defs(&e).unwrap();
        assert_eq!(out["env"]["GIPHY_API_KEY"], true);
        assert!(!out.to_string().contains("secret-ui-value"));
        assert!(doctor(&e).unwrap().to_string().contains("provider giphy: ready"));
    }

    #[test]
    fn clear_env_and_prepare_folder_manage_the_env_file() {
        let d = tempfile::tempdir().unwrap();
        let e = Engine::open(Dirs::at(d.path())).unwrap();
        save_env(&e, &[("GIPHY_API_KEY".into(), "secret-ui-value".into())]).unwrap();
        clear_env(&e, &["GIPHY_API_KEY".into()]).unwrap();
        let e = Engine::open(Dirs::at(d.path())).unwrap();
        assert_eq!(defs(&e).unwrap()["env"]["GIPHY_API_KEY"], false);
        let target = d.path().join("my gifs");
        let made = prepare_folder(&e, Some(target.to_string_lossy().as_ref())).unwrap();
        assert!(target.is_dir());
        assert_eq!(made["path"], target.to_string_lossy().as_ref());
        let e = Engine::open(Dirs::at(d.path())).unwrap();
        assert_eq!(
            e.env.get("GIFBOX_FOLDER").as_deref(),
            Some(target.to_string_lossy().as_ref())
        );
        assert!(prepare_folder(&e, Some("relative/path".into())).is_err());
    }

    #[test]
    fn folder_names_are_a_closed_set() {
        assert!(folder("providers.d").is_some());
        assert!(folder("../etc").is_none());
    }
}
