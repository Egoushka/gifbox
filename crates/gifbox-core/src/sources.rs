//! Running a provider definition: an HTTP search mapped through dotted paths, or a folder walk.

use crate::defs::{Provider, ProviderKind, Search};
use crate::env::Env;
use crate::error::{msg, Result};
use crate::store::{Gif, MediaKind};
use crate::tmpl::{self, Mode, Vars};
use crate::{http, id_of};
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Which {
    Search,
    Trending,
}

pub fn run(
    p: &Provider,
    which: Which,
    query: &str,
    limit: Option<u32>,
    env: &Env,
) -> Result<Vec<Gif>> {
    match p.kind {
        ProviderKind::Folder => folder(p, which, query, env),
        ProviderKind::Http => {
            let s = match which {
                Which::Search => p.search.as_ref(),
                Which::Trending => p.trending.as_ref(),
            }
            .ok_or_else(|| {
                msg(format!(
                    "{} has no {} section",
                    p.id,
                    if which == Which::Search {
                        "[search]"
                    } else {
                        "[trending]"
                    }
                ))
            })?;
            let mut vars = Vars::new();
            vars.insert("query".into(), query.to_string());
            if let Some(l) = limit.or(p.page_size) {
                vars.insert("limit".into(), l.to_string());
            }
            let resp = http::call(&s.http, &vars, env)?;
            map_results(&p.id, s, &resp.json()?, p.media)
        }
    }
}

pub fn map_results(source: &str, s: &Search, json: &Value, media: MediaKind) -> Result<Vec<Gif>> {
    let items = match tmpl::get(json, &s.results) {
        Some(Value::Array(a)) => a,
        Some(_) => {
            return Err(msg(format!(
                "{source}: `results = \"{}\"` is not an array in the response",
                s.results
            )))
        }
        None => return Ok(vec![]),
    };
    let f = &s.fields;
    let mut out = Vec::new();
    for it in items {
        let (Some(raw_id), Some(url)) = (tmpl::get_string(it, &f.id), tmpl::get_string(it, &f.url))
        else {
            continue;
        };
        let title = f
            .title
            .as_deref()
            .and_then(|p| tmpl::get_string(it, p))
            .unwrap_or_default();
        out.push(Gif {
            id: id_of(&[source, &raw_id]),
            source: source.to_string(),
            title,
            preview: f
                .preview
                .as_deref()
                .and_then(|p| tmpl::get_string(it, p))
                .unwrap_or_else(|| url.clone()),
            url,
            width: f
                .width
                .as_deref()
                .and_then(|p| tmpl::get_u32(it, p))
                .unwrap_or(0),
            height: f
                .height
                .as_deref()
                .and_then(|p| tmpl::get_u32(it, p))
                .unwrap_or(0),
            tags: f
                .tags
                .as_deref()
                .map(|p| tmpl::get_list(it, p))
                .unwrap_or_default(),
            path: None,
            parent: None,
            kind: media,
        });
    }
    Ok(out)
}

pub fn expand_path(p: &str, env: &Env) -> Result<PathBuf> {
    let r = tmpl::render(p, &Vars::new(), env, Mode::Raw)?;
    let t = r.text;
    if let Some(rest) = t.strip_prefix("~/") {
        if let Some(h) = dirs::home_dir() {
            return Ok(h.join(rest));
        }
    }
    Ok(PathBuf::from(t))
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            walk(&p, out);
        } else if p.extension().and_then(|x| x.to_str()).is_some_and(|x| {
            matches!(
                x.to_lowercase().as_str(),
                "gif" | "png" | "jpg" | "jpeg" | "webp"
            )
        }) {
            out.push(p);
        }
    }
}

fn folder(p: &Provider, which: Which, query: &str, env: &Env) -> Result<Vec<Gif>> {
    let dir = expand_path(p.path.as_deref().unwrap_or(""), env)?;
    if !dir.is_dir() {
        return Ok(vec![]);
    }
    let mut files = Vec::new();
    walk(&dir, &mut files);
    let words: Vec<String> = query
        .to_lowercase()
        .split_whitespace()
        .map(str::to_string)
        .collect();
    let mut hits: Vec<(PathBuf, std::time::SystemTime)> = files
        .into_iter()
        .filter(|f| {
            let name = f
                .strip_prefix(&dir)
                .unwrap_or(f)
                .to_string_lossy()
                .to_lowercase();
            words.iter().all(|w| name.contains(w.as_str()))
        })
        .map(|f| {
            let m = std::fs::metadata(&f)
                .and_then(|m| m.modified())
                .unwrap_or(std::time::UNIX_EPOCH);
            (f, m)
        })
        .collect();
    // Newest first: for trending that is "what you added lately", for search a stable order.
    hits.sort_by_key(|h| std::cmp::Reverse(h.1));
    let limit = p.page_size.map(|l| l as usize).unwrap_or(usize::MAX);
    let _ = which;
    Ok(hits
        .into_iter()
        .take(limit)
        .map(|(f, _)| {
            let abs = f.to_string_lossy().to_string();
            let title = f
                .file_stem()
                .map(|s| s.to_string_lossy().replace(['-', '_'], " "))
                .unwrap_or_default();
            let kind = if f
                .extension()
                .and_then(|x| x.to_str())
                .is_some_and(|x| x.eq_ignore_ascii_case("gif"))
            {
                MediaKind::Gif
            } else {
                MediaKind::Image
            };
            Gif {
                id: id_of(&[&p.id, &abs]),
                source: p.id.clone(),
                title,
                url: format!("file://{abs}"),
                preview: format!("file://{abs}"),
                path: Some(abs),
                kind,
                ..Default::default()
            }
        })
        .collect())
}
