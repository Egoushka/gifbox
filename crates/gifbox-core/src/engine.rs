//! The engine: search, pick, ideas, edit, meme, generate, doctor. Every state change is recorded with a reason.

use crate::defs::{missing_env, Ai, Defs, Generator, Issue, Provider, ProviderKind};
use crate::edit::{self, Op};
use crate::env::Env;
use crate::error::{msg, Result};
use crate::sources::{self, Which};
use crate::store::{
    now_ms, Collection, Event, Gif, LabRow, LedgerRow, LibraryItem, MediaKind, Store, Variant,
};
use crate::taste::{Profile, Taste};
use crate::{clip, generate, http, id_of};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug)]
pub struct Dirs {
    pub config: PathBuf,
    pub data: PathBuf,
}

impl Dirs {
    /// `GIFBOX_HOME` puts both under one root (tests, portable use); otherwise the OS config and data dirs.
    pub fn from_env() -> Dirs {
        if let Some(h) = std::env::var_os("GIFBOX_HOME") {
            return Dirs::at(Path::new(&h));
        }
        Dirs {
            config: dirs::config_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join("gifbox"),
            data: dirs::data_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join("gifbox"),
        }
    }
    pub fn at(root: &Path) -> Dirs {
        Dirs {
            config: root.join("config"),
            data: root.join("data"),
        }
    }
    pub fn cache(&self) -> PathBuf {
        self.data.join("cache")
    }
    pub fn db(&self) -> PathBuf {
        self.data.join("gifbox.db")
    }
}

#[derive(Clone, Debug, Default)]
pub struct SearchOpts {
    pub limit: Option<u32>,
    /// Variant id when this search runs an idea variant.
    pub via: Option<String>,
    pub reason: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Hit {
    #[serde(flatten)]
    pub gif: Gif,
    pub score: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Skipped {
    pub provider: String,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SearchOut {
    pub hits: Vec<Hit>,
    pub skipped: Vec<Skipped>,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Ok,
    Warn,
    Error,
}

#[derive(Clone, Debug, Serialize)]
pub struct Check {
    pub level: Level,
    pub what: String,
    pub msg: String,
}

pub struct Engine {
    pub dirs: Dirs,
    pub defs: Defs,
    pub env: Env,
    pub issues: Vec<Issue>,
    pub store: Store,
}

fn ready_provider(p: &Provider, env: &Env) -> std::result::Result<(), String> {
    if !p.enabled {
        return Err("disabled".into());
    }
    let m = missing_env(&p.required_env(), env);
    if m.is_empty() {
        Ok(())
    } else {
        Err(format!("needs {}", m.join(", ")))
    }
}

impl Engine {
    pub fn open(dirs: Dirs) -> Result<Engine> {
        std::fs::create_dir_all(dirs.cache())?;
        let env = Env::load(&dirs.config.join("env"));
        let (defs, issues) = Defs::load(Some(&dirs.config));
        let store = Store::open(&dirs.db())?;
        Ok(Engine {
            dirs,
            defs,
            env,
            issues,
            store,
        })
    }

    pub fn taste(&self) -> Result<Taste> {
        Taste::from_store(&self.store, now_ms())
    }

    pub fn profile(&self, n: usize) -> Result<Profile> {
        Ok(self.taste()?.profile(n))
    }

    // ---- search -------------------------------------------------------------------------------------------------

    fn ordered_providers(&self) -> Vec<&Provider> {
        let mut v: Vec<&Provider> = self.defs.providers.iter().collect();
        v.sort_by(|a, b| {
            a.cost_per_call
                .partial_cmp(&b.cost_per_call)
                .unwrap()
                .then(a.id.cmp(&b.id))
        });
        v
    }

    pub fn search(&self, query: &str, o: &SearchOpts) -> Result<SearchOut> {
        self.run_sources(Which::Search, query, o, "search")
    }

    /// What is new right now on every source that has a trending section, plus your folders' newest files.
    pub fn fresh(&self, o: &SearchOpts) -> Result<SearchOut> {
        self.run_sources(Which::Trending, "", o, "fresh")
    }

    fn run_sources(
        &self,
        which: Which,
        query: &str,
        o: &SearchOpts,
        kind: &str,
    ) -> Result<SearchOut> {
        let taste = self.taste()?;
        let mut skipped = Vec::new();
        let mut runnable = Vec::new();
        for p in self.ordered_providers() {
            if let Err(why) = ready_provider(p, &self.env) {
                if p.enabled {
                    skipped.push(Skipped {
                        provider: p.id.clone(),
                        reason: why,
                    });
                }
                continue;
            }
            if which == Which::Trending && p.kind == ProviderKind::Http && p.trending.is_none() {
                continue;
            }
            runnable.push(p);
        }
        let results: Vec<(&Provider, Result<Vec<Gif>>)> = std::thread::scope(|s| {
            let env = &self.env;
            let handles: Vec<_> = runnable
                .iter()
                .map(|p| {
                    (
                        *p,
                        s.spawn(move || sources::run(p, which, query, o.limit, env)),
                    )
                })
                .collect();
            handles
                .into_iter()
                .map(|(p, h)| {
                    (
                        p,
                        h.join()
                            .unwrap_or_else(|_| Err(msg("source thread panicked"))),
                    )
                })
                .collect()
        });

        let mut lists: Vec<Vec<Gif>> = Vec::new();
        for (p, r) in results {
            if p.kind == ProviderKind::Http {
                self.store
                    .ledger_add("source-call", &p.id, 1.0, p.cost_per_call, kind)?;
            }
            match r {
                Ok(v) => lists.push(v),
                Err(e) => skipped.push(Skipped {
                    provider: p.id.clone(),
                    reason: e.to_string(),
                }),
            }
        }
        // Round-robin so one source cannot bury the others, then drop repeated URLs.
        let mut merged: Vec<Gif> = Vec::new();
        let longest = lists.iter().map(Vec::len).max().unwrap_or(0);
        for i in 0..longest {
            for l in &lists {
                if let Some(g) = l.get(i) {
                    if !merged.iter().any(|m| m.url == g.url) {
                        merged.push(g.clone());
                    }
                }
            }
        }
        let mut hits: Vec<Hit> = merged
            .into_iter()
            .map(|g| {
                let tags = g.tags.join(" ");
                let score = taste.score(&[&g.title, &tags]);
                Hit { gif: g, score }
            })
            .collect();
        hits.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
        }); // stable: ties keep round-robin order
        for h in &hits {
            self.store.upsert_gif(&h.gif)?;
        }
        let reason = o.reason.clone().unwrap_or_else(|| {
            if kind == "fresh" {
                "looked at what is new".into()
            } else {
                "searched".into()
            }
        });
        self.store.record(
            kind,
            None,
            if query.is_empty() { None } else { Some(query) },
            o.via.as_deref(),
            &reason,
            &json!({"results": hits.len(), "skipped": skipped.iter().map(|s| &s.provider).collect::<Vec<_>>()}),
        )?;
        Ok(SearchOut { hits, skipped })
    }

    // ---- using a gif ---------------------------------------------------------------------------------------------

    /// Download once (content-addressed), convert video if ffmpeg is there, remember the path.
    pub fn fetch(&self, g: &Gif) -> Result<PathBuf> {
        if let Some(p) = &g.path {
            if Path::new(p).is_file() {
                return Ok(PathBuf::from(p));
            }
        }
        if let Some(p) = self.store.blob(&g.url)? {
            if Path::new(&p).is_file() {
                self.store.set_path(&g.id, &p)?;
                return Ok(PathBuf::from(p));
            }
        }
        if let Some(p) = g.url.strip_prefix("file://") {
            self.store.set_path(&g.id, p)?;
            return Ok(PathBuf::from(p));
        }
        let bytes = http::fetch(&g.url)?;
        let path = self.save_bytes(&bytes)?;
        self.store
            .put_blob(&g.url, &file_sha(&path), &path.to_string_lossy())?;
        self.store.set_path(&g.id, &path.to_string_lossy())?;
        Ok(path)
    }

    /// Write bytes into the cache named by their SHA-256. Video becomes GIF when ffmpeg can do it.
    pub fn save_bytes(&self, bytes: &[u8]) -> Result<PathBuf> {
        let converted = clip::video_to_gif(bytes);
        let bytes = converted.as_deref().unwrap_or(bytes);
        let sha = crate::sha_hex(bytes);
        let path = self.dirs.cache().join(format!("{sha}.{}", ext_of(bytes)));
        if !path.is_file() {
            std::fs::create_dir_all(self.dirs.cache())?;
            std::fs::write(&path, bytes)?;
        }
        Ok(path)
    }

    pub fn resolve(&self, id_or_path: &str) -> Result<Gif> {
        let p = Path::new(id_or_path);
        if p.is_file() {
            let abs = std::fs::canonicalize(p)?;
            let abs = abs.to_string_lossy().to_string();
            let ext = p
                .extension()
                .and_then(|x| x.to_str())
                .unwrap_or("")
                .to_lowercase();
            let kind = if ext == "gif" {
                MediaKind::Gif
            } else {
                MediaKind::Image
            };
            let g = Gif {
                id: id_of(&["file", &abs]),
                source: "file".into(),
                title: p
                    .file_stem()
                    .map(|s| s.to_string_lossy().replace(['-', '_'], " "))
                    .unwrap_or_default(),
                url: format!("file://{abs}"),
                preview: format!("file://{abs}"),
                path: Some(abs),
                kind,
                ..Default::default()
            };
            self.store.upsert_gif(&g)?;
            return Ok(g);
        }
        self.store.resolve(id_or_path)
    }

    /// Pick: fetch into the cache and record that you wanted it. `via` credits an idea variant.
    pub fn pick(&self, id: &str, reason: &str, via: Option<&str>) -> Result<(Gif, PathBuf)> {
        let g = self.resolve(id)?;
        let path = self.fetch(&g)?;
        self.store.record(
            "pick",
            Some(&g.id),
            None,
            via,
            reason,
            &json!({"path": path}),
        )?;
        Ok((g, path))
    }

    /// Pick and put the file on the clipboard.
    pub fn copy(&self, id: &str, reason: &str, via: Option<&str>) -> Result<(Gif, PathBuf)> {
        let (g, path) = self.pick(id, reason, via)?;
        let tool = clip::copy_file(&path)?;
        self.store.record(
            "copy",
            Some(&g.id),
            None,
            via,
            reason,
            &json!({"tool": tool}),
        )?;
        Ok((g, path))
    }

    pub fn save_as(&self, id: &str, dest: &Path, reason: &str) -> Result<Gif> {
        let (g, path) = self.pick(id, reason, None)?;
        std::fs::copy(&path, dest)?;
        self.store.record(
            "save",
            Some(&g.id),
            None,
            None,
            reason,
            &json!({"to": dest}),
        )?;
        Ok(g)
    }

    pub fn skip(&self, id: &str, reason: &str) -> Result<()> {
        let g = self.resolve(id)?;
        self.store
            .record("skip", Some(&g.id), None, None, reason, &json!({}))?;
        Ok(())
    }

    pub fn favorite(&self, id: &str, on: bool, reason: &str) -> Result<()> {
        let g = self.resolve(id)?;
        self.store.record(
            if on { "favorite" } else { "unfavorite" },
            Some(&g.id),
            None,
            None,
            reason,
            &json!({}),
        )?;
        Ok(())
    }

    /// Weighted draw from a search or the fresh feed: taste decides the odds, not the order.
    pub fn surprise(&self, query: &str, o: &SearchOpts) -> Result<Option<Hit>> {
        let out = if query.trim().is_empty() {
            self.fresh(o)?
        } else {
            self.search(query, o)?
        };
        if out.hits.is_empty() {
            return Ok(None);
        }
        let max = out.hits.iter().map(|h| h.score).fold(f64::MIN, f64::max);
        let weights: Vec<f64> = out.hits.iter().map(|h| (h.score - max).exp()).collect();
        let total: f64 = weights.iter().sum();
        let mut r = rand_unit() * total;
        let mut idx = 0;
        for (i, w) in weights.iter().enumerate() {
            if r < *w {
                idx = i;
                break;
            }
            r -= w;
        }
        let h = out.hits[idx].clone();
        self.store.record(
            "surprise",
            Some(&h.gif.id),
            Some(query).filter(|q| !q.is_empty()),
            o.via.as_deref(),
            "asked to be surprised",
            &json!({}),
        )?;
        Ok(Some(h))
    }

    // ---- ideas ---------------------------------------------------------------------------------------------------

    fn ready_ais(&self) -> Vec<&Ai> {
        let mut v: Vec<&Ai> = self
            .defs
            .ais
            .iter()
            .filter(|a| a.enabled && missing_env(&a.http.required_env(), &self.env).is_empty())
            .collect();
        v.sort_by(|a, b| {
            a.cost_per_call
                .partial_cmp(&b.cost_per_call)
                .unwrap()
                .then(a.id.cmp(&b.id))
        });
        v
    }

    /// Change the idea. One variant per source plus one wildcard by default; AI first when a helper is ready.
    pub fn ideas(&self, query: &str, n: Option<usize>, reason: &str) -> Result<Vec<Variant>> {
        let taste = self.taste()?;
        let n = n.unwrap_or_else(|| {
            self.defs
                .providers
                .iter()
                .filter(|p| ready_provider(p, &self.env).is_ok())
                .count()
                + 1
        });
        let mut found: Vec<(String, String)> = Vec::new();
        let prompt = crate::ideas::ai_prompt(query, &taste, n);
        for ai in self.ready_ais() {
            match generate::ask(ai, &prompt, &self.env) {
                Ok(reply) => {
                    self.store
                        .ledger_add("ai-call", &ai.id, 1.0, ai.cost_per_call, "ideas")?;
                    let parsed = crate::ideas::parse_lines(&reply, query, n);
                    if !parsed.is_empty() {
                        found.extend(parsed.into_iter().map(|t| (t, format!("ai:{}", ai.id))));
                        break;
                    }
                }
                Err(e) => {
                    self.store.record(
                        "ai-error",
                        None,
                        Some(query),
                        None,
                        "the AI helper failed, trying the next helper or local ideas",
                        &json!({"ai": ai.id, "error": e.to_string()}),
                    )?;
                }
            }
        }
        if found.len() < n {
            for (t, how) in crate::ideas::local(query, &taste, n) {
                if found.len() >= n {
                    break;
                }
                if !found.iter().any(|(x, _)| x.eq_ignore_ascii_case(&t)) {
                    found.push((t, how));
                }
            }
        }
        let ts = now_ms();
        let variants: Vec<Variant> = found
            .into_iter()
            .map(|(text, how)| Variant {
                id: id_of(&[query, &text])[..8].to_string(),
                ts,
                parent_query: query.to_string(),
                text,
                how,
            })
            .collect();
        for v in &variants {
            self.store.add_variant(v)?;
        }
        self.store.record(
            "mutate",
            None,
            Some(query),
            None,
            reason,
            &json!({"variants": variants.iter().map(|v| &v.id).collect::<Vec<_>>()}),
        )?;
        Ok(variants)
    }

    // ---- edit, meme, generate -----------------------------------------------------------------------------------

    pub fn edit(&self, id_or_path: &str, ops: &[Op], reason: &str) -> Result<(Gif, PathBuf)> {
        let parent = self.resolve(id_or_path)?;
        let src = self.fetch(&parent)?;
        let out = edit::process(&std::fs::read(&src)?, ops)?;
        let path = self.save_bytes(&out)?;
        let sha = file_sha(&path);
        let a = edit::decode(&out)?;
        let caption: Vec<String> = ops
            .iter()
            .filter_map(|o| {
                if let Op::Caption { top, bottom } = o {
                    Some([top.clone(), bottom.clone()])
                } else {
                    None
                }
            })
            .flatten()
            .flatten()
            .collect();
        let title = if caption.is_empty() {
            parent.title.clone()
        } else {
            format!("{} {}", parent.title, caption.join(" "))
                .trim()
                .to_string()
        };
        let g = Gif {
            id: id_of(&["edit", &parent.id, &sha]),
            source: "edit".into(),
            title,
            url: format!("edit://{sha}"),
            preview: format!("edit://{sha}"),
            width: a.w,
            height: a.h,
            tags: parent.tags.clone(),
            path: Some(path.to_string_lossy().to_string()),
            parent: Some(parent.id.clone()),
            kind: if out.starts_with(b"GIF8") {
                MediaKind::Gif
            } else {
                MediaKind::Image
            },
        };
        self.store.upsert_gif(&g)?;
        self.store.record(
            "edit",
            Some(&g.id),
            None,
            None,
            reason,
            &json!({"parent": parent.id, "ops": ops}),
        )?;
        Ok((g, path))
    }

    /// A template's base (fixed or searched through your sources) with its caption, or the caption you give.
    pub fn meme(
        &self,
        template: &str,
        top: Option<&str>,
        bottom: Option<&str>,
        reason: &str,
    ) -> Result<(Gif, PathBuf)> {
        let t = self
            .defs
            .templates
            .iter()
            .find(|t| t.id == template)
            .ok_or_else(|| msg(format!("no template {template}; see `gifbox templates`")))?;
        let base = match (&t.base, &t.query) {
            (Some(b), _) => b.clone(),
            (None, Some(q)) => {
                let out = self.search(
                    q,
                    &SearchOpts {
                        reason: Some(format!("base GIF for meme template {template}")),
                        ..Default::default()
                    },
                )?;
                out.hits
                    .first()
                    .ok_or_else(|| {
                        msg(format!(
                            "no GIF found for template {template} ({q}); check `gifbox doctor`"
                        ))
                    })?
                    .gif
                    .id
                    .clone()
            }
            _ => unreachable!("validated on load"),
        };
        let ops = [Op::Caption {
            top: top.map(str::to_string).or(t.top.clone()),
            bottom: bottom.map(str::to_string).or(t.bottom.clone()),
        }];
        let (g, path) = self.edit(&base, &ops, reason)?;
        self.store.record(
            "meme",
            Some(&g.id),
            None,
            None,
            reason,
            &json!({"template": template}),
        )?;
        Ok((g, path))
    }

    pub fn generate(
        &self,
        prompt: &str,
        generator: Option<&str>,
        enhance: bool,
        reason: &str,
    ) -> Result<(Gif, PathBuf)> {
        let gen = self.pick_generator(generator)?;
        let mut prompt = prompt.to_string();
        if enhance {
            let taste = self.taste()?;
            let (likes, _) = taste.top(6);
            let l: Vec<_> = likes.iter().map(|x| x.0.as_str()).collect();
            let ask = format!(
                "Rewrite this as one vivid image-generation prompt for a looping reaction GIF, under 40 words, no quotes. {}Idea: {prompt}",
                if l.is_empty() { String::new() } else { format!("Taste: {}. ", l.join(", ")) }
            );
            let mut last_error = None;
            for ai in self.ready_ais() {
                match generate::ask(ai, &ask, &self.env) {
                    Ok(better) => {
                        self.store.ledger_add(
                            "ai-call",
                            &ai.id,
                            1.0,
                            ai.cost_per_call,
                            "enhance prompt",
                        )?;
                        prompt = better.trim().trim_matches('"').to_string();
                        last_error = None;
                        break;
                    }
                    Err(e) => {
                        self.store.record(
                            "ai-error",
                            None,
                            Some(&prompt),
                            None,
                            "the AI helper failed, trying the next helper",
                            &json!({"ai": ai.id, "error": e.to_string()}),
                        )?;
                        last_error = Some(e);
                    }
                }
            }
            if let Some(e) = last_error {
                return Err(e);
            }
        }
        let bytes = generate::run(gen, &prompt, &self.env)?;
        self.store
            .ledger_add("generation", &gen.id, 1.0, gen.cost_per_call, &prompt)?;
        let path = self.save_bytes(&bytes)?;
        let sha = file_sha(&path);
        let kind = if path.extension().and_then(|x| x.to_str()) == Some("gif") {
            MediaKind::Gif
        } else {
            MediaKind::Image
        };
        let g = Gif {
            id: id_of(&["gen", &gen.id, &sha]),
            source: format!("gen:{}", gen.id),
            title: prompt.clone(),
            url: format!("gen://{sha}"),
            preview: format!("gen://{sha}"),
            path: Some(path.to_string_lossy().to_string()),
            kind,
            ..Default::default()
        };
        self.store.upsert_gif(&g)?;
        self.store.record(
            "generate",
            Some(&g.id),
            Some(&prompt),
            None,
            reason,
            &json!({"generator": gen.id, "cost": gen.cost_per_call}),
        )?;
        Ok((g, path))
    }

    fn pick_generator(&self, id: Option<&str>) -> Result<&Generator> {
        if let Some(id) = id {
            return self
                .defs
                .generators
                .iter()
                .find(|g| g.id == id)
                .ok_or_else(|| msg(format!("no generator {id}; see `gifbox generators`")));
        }
        let mut v: Vec<&Generator> = self
            .defs
            .generators
            .iter()
            .filter(|g| g.enabled && missing_env(&g.submit.required_env(), &self.env).is_empty())
            .collect();
        v.sort_by(|a, b| {
            a.cost_per_call
                .partial_cmp(&b.cost_per_call)
                .unwrap()
                .then(a.id.cmp(&b.id))
        });
        v.first()
            .copied()
            .ok_or_else(|| msg("no generator is ready; run `gifbox doctor`"))
    }

    // ---- views ---------------------------------------------------------------------------------------------------

    pub fn history(&self, kind: Option<&str>, limit: Option<usize>) -> Result<Vec<Event>> {
        self.store.events(kind, limit)
    }
    /// History with a word filter over the event and its GIF. See `Store::events_matching`.
    pub fn history_matching(
        &self,
        kind: Option<&str>,
        find: Option<&str>,
        limit: Option<usize>,
    ) -> Result<Vec<Event>> {
        self.store.events_matching(kind, find, limit)
    }
    /// Drop the newest recorded step (not an earlier undo) and record that undo with `reason`.
    /// Spent money stays in the ledger; the cache and variant rows stay too.
    pub fn undo(&self, reason: &str) -> Result<Option<Event>> {
        let Some(removed) = self.store.remove_latest_event()? else {
            return Ok(None);
        };
        self.store.record(
            "undo",
            removed.gif.as_deref(),
            removed.query.as_deref(),
            None,
            reason,
            &json!({
                "undid": removed.id,
                "kind": removed.kind,
                "reason": removed.reason,
                "detail": removed.detail,
            }),
        )?;
        Ok(Some(removed))
    }
    pub fn lab(&self) -> Result<Vec<LabRow>> {
        self.store.lab()
    }
    pub fn spend(&self) -> Result<Vec<LedgerRow>> {
        self.store.ledger()
    }
    pub fn favorites(&self) -> Result<Vec<Gif>> {
        self.store.favorites()
    }

    // ---- personal library, collections, notices ----------------------------------------------------------------

    /// Everything kept: favorites, things made here, and anything sorted into a collection.
    pub fn library(&self, find: Option<&str>) -> Result<Vec<LibraryItem>> {
        self.store.library(find)
    }

    pub fn collections(&self) -> Result<Vec<Collection>> {
        self.store.collections()
    }

    pub fn create_collection(&self, name: &str, reason: &str) -> Result<Collection> {
        let c = self.store.create_collection(name)?;
        self.store.record(
            "collection-new",
            None,
            None,
            None,
            reason,
            &json!({"collection": c.id, "name": c.name}),
        )?;
        Ok(c)
    }

    pub fn rename_collection(&self, id: &str, name: &str, reason: &str) -> Result<Collection> {
        let c = self.store.rename_collection(id, name)?;
        self.store.record(
            "collection-rename",
            None,
            None,
            None,
            reason,
            &json!({"collection": c.id, "name": c.name}),
        )?;
        Ok(c)
    }

    pub fn delete_collection(&self, id: &str, reason: &str) -> Result<()> {
        self.store.delete_collection(id)?;
        self.store.record(
            "collection-delete",
            None,
            None,
            None,
            reason,
            &json!({"collection": id}),
        )?;
        Ok(())
    }

    pub fn set_collection_item(
        &self,
        collection_id: &str,
        gif_id: &str,
        on: bool,
        reason: &str,
    ) -> Result<()> {
        let g = self.resolve(gif_id)?;
        self.store.set_collection_item(collection_id, &g.id, on)?;
        self.store.record(
            if on {
                "collection-add"
            } else {
                "collection-remove"
            },
            Some(&g.id),
            None,
            None,
            reason,
            &json!({"collection": collection_id}),
        )?;
        Ok(())
    }

    /// Copy a kept file somewhere the person chooses (Downloads, a chat drop folder).
    pub fn export_item(&self, id: &str, dest: &Path, reason: &str) -> Result<Gif> {
        self.save_as(id, dest, reason)
    }

    /// Save a copy into Downloads with a readable name, adding a number if that name is taken.
    pub fn export(&self, id: &str, reason: &str) -> Result<(Gif, PathBuf)> {
        let (g, src) = self.pick(id, reason, None)?;
        let ext = src
            .extension()
            .and_then(|x| x.to_str())
            .unwrap_or("bin")
            .to_lowercase();
        let dir = dirs::download_dir()
            .or_else(|| dirs::home_dir().map(|h| h.join("Downloads")))
            .ok_or_else(|| msg("no Downloads folder found"))?;
        std::fs::create_dir_all(&dir)?;
        let raw = if g.title.trim().is_empty() {
            "memebox".to_string()
        } else {
            g.title.trim().to_string()
        };
        let mut stem: String = raw
            .chars()
            .map(|c| {
                if c.is_alphanumeric() || c == '-' || c == '_' {
                    c
                } else {
                    '-'
                }
            })
            .collect();
        while stem.contains("--") {
            stem = stem.replace("--", "-");
        }
        let stem = stem.trim_matches('-').to_lowercase();
        let stem = if stem.is_empty() {
            "memebox".to_string()
        } else {
            stem.chars().take(80).collect()
        };
        let mut dest = dir.join(format!("{stem}.{ext}"));
        let mut n = 2;
        while dest.exists() {
            dest = dir.join(format!("{stem}-{n}.{ext}"));
            n += 1;
        }
        std::fs::copy(&src, &dest)?;
        self.store.record(
            "export",
            Some(&g.id),
            None,
            None,
            reason,
            &json!({"to": dest.to_string_lossy()}),
        )?;
        Ok((g, dest))
    }

    /// Notices the person told the app to stop showing, forever.
    pub fn ignored_notices(&self) -> Result<Vec<String>> {
        let Some(raw) = self.store.pref("ignored_notices")? else {
            return Ok(Vec::new());
        };
        Ok(serde_json::from_str(&raw).unwrap_or_default())
    }

    pub fn ignore_notice(&self, id: &str, on: bool, reason: &str) -> Result<Vec<String>> {
        let mut ids = self.ignored_notices()?;
        if on {
            if !ids.iter().any(|x| x == id) {
                ids.push(id.to_string());
            }
        } else {
            ids.retain(|x| x != id);
        }
        self.store
            .set_pref("ignored_notices", &json!(ids).to_string())?;
        self.store.record(
            if on {
                "notice-ignore"
            } else {
                "notice-restore"
            },
            None,
            Some(id),
            None,
            reason,
            &json!({"notice": id}),
        )?;
        Ok(ids)
    }

    // ---- doctor --------------------------------------------------------------------------------------------------

    pub fn doctor(&self) -> Vec<Check> {
        let mut c = Vec::new();
        let mut push = |level, what: &str, m: String| {
            c.push(Check {
                level,
                what: what.to_string(),
                msg: m,
            })
        };
        for i in &self.issues {
            push(
                Level::Error,
                &format!("{}/{}", i.kind.dir(), i.file),
                i.msg.clone(),
            );
        }
        for i in self.env.issues() {
            push(Level::Error, "env", i.clone());
        }
        for p in &self.defs.providers {
            let what = format!("provider {}", p.id);
            let mut bad = false;
            for s in [&p.search, &p.trending].into_iter().flatten() {
                let known: Vec<&str> = vec!["query", "limit"];
                for v in s.http.unknown_vars(&known) {
                    push(Level::Error, &what, format!("unknown placeholder {{{v}}}"));
                    bad = true;
                }
                let uses_limit = [&s.http.url]
                    .into_iter()
                    .chain(s.http.query.values())
                    .any(|x| x.contains("{limit}"));
                if uses_limit && p.page_size.is_none() {
                    push(
                        Level::Error,
                        &what,
                        "uses {limit} but the file sets no page_size".into(),
                    );
                    bad = true;
                }
            }
            if p.kind == ProviderKind::Folder {
                match p
                    .path
                    .as_deref()
                    .map(|p| sources::expand_path(p, &self.env))
                {
                    Some(Ok(d)) if d.is_dir() => {}
                    Some(Ok(d)) => {
                        push(
                            Level::Warn,
                            &what,
                            format!(
                                "folder {} does not exist yet; nothing to search",
                                d.display()
                            ),
                        );
                        bad = true;
                    }
                    Some(Err(e)) => {
                        push(Level::Warn, &what, e.to_string());
                        bad = true;
                    }
                    None => {}
                }
            }
            if !p.enabled {
                push(Level::Ok, &what, "disabled".into());
            } else if let Err(why) = ready_provider(p, &self.env) {
                push(
                    Level::Warn,
                    &what,
                    format!("skipped: {why} (set the variable to enable)"),
                );
            } else if !bad {
                push(
                    Level::Ok,
                    &what,
                    if p.free {
                        "ready, free".into()
                    } else {
                        format!("ready, about {} per call", p.cost_per_call)
                    },
                );
            }
        }
        for a in &self.defs.ais {
            let what = format!("ai {}", a.id);
            let unknown = a.http.unknown_vars(&["prompt"]);
            if !unknown.is_empty() {
                push(
                    Level::Error,
                    &what,
                    format!("unknown placeholder {{{}}}", unknown.join("}, {")),
                );
                continue;
            }
            let m = missing_env(&a.http.required_env(), &self.env);
            if m.is_empty() {
                push(Level::Ok, &what, "ready".into())
            } else {
                push(
                    Level::Warn,
                    &what,
                    format!("skipped: needs {}", m.join(", ")),
                )
            }
        }
        for g in &self.defs.generators {
            let what = format!("generator {}", g.id);
            let unknown = g.submit.unknown_vars(&["prompt"]);
            if !unknown.is_empty() {
                push(
                    Level::Error,
                    &what,
                    format!("unknown placeholder {{{}}}", unknown.join("}, {")),
                );
                continue;
            }
            let m = missing_env(&g.submit.required_env(), &self.env);
            if m.is_empty() {
                push(Level::Ok, &what, "ready".into())
            } else {
                push(
                    Level::Warn,
                    &what,
                    format!("skipped: needs {}", m.join(", ")),
                )
            }
        }
        for t in &self.defs.templates {
            push(
                Level::Ok,
                &format!("template {}", t.id),
                t.name.clone().unwrap_or_else(|| "ok".into()),
            );
        }
        match clip::tool() {
            Some(t) => push(Level::Ok, "clipboard", t.to_string()),
            None => push(
                Level::Warn,
                "clipboard",
                "no tool found: pick still saves to the cache and prints the path".into(),
            ),
        }
        c
    }
}

fn file_sha(p: &Path) -> String {
    p.file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default()
}

fn ext_of(b: &[u8]) -> &'static str {
    if b.starts_with(b"GIF8") {
        "gif"
    } else if b.starts_with(&[0x89, b'P', b'N', b'G']) {
        "png"
    } else if b.starts_with(&[0xFF, 0xD8]) {
        "jpg"
    } else if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        "webp"
    } else if b.len() > 12 && &b[4..8] == b"ftyp" {
        "mp4"
    } else if b.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        "webm"
    } else {
        "bin"
    }
}

fn rand_unit() -> f64 {
    let mut x =
        now_ms() as u64 ^ 0x9E37_79B9_7F4A_7C15 ^ (std::process::id() as u64).rotate_left(32);
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    (x >> 11) as f64 / (1u64 << 53) as f64
}
